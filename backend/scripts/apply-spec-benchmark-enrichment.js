'use strict';

/**
 * DB-only enrichment & correction script for existing 6-category models/SKUs/benchmarks.
 *
 * SAFETY POLICY:
 * - Default mode is strictly READ-ONLY Dry-run (0 DB writes).
 * - Never creates new models or SKUs, never touches price_observations / catalog_price_observations / users / recommendations.
 * - Never modifies verified / review_status on pending models.
 * - Actual writes require explicit `--apply --target-db=<DB_NAME> --approval-ref=<REF>` AFTER user approval.
 * - Tier flags (opt-in):
 *     default (always included): P0/P1/P3 verified spec fixes & enrichments + P0 benchmark correction (MBP 14 M4 Pro)
 *     --include-grade-b (or --include-conditional): Grade B1 device_measured (same model & core SoC/GPU, minor RAM/storage option diff)
 *     --include-grade-b-policy: Grade B2 device_measured (carrier derivative Quantum6/7, Watch8 LTE->BT)
 *     --include-grade-c: Grade C chipset_reference (Notebookcheck processor/GPU median/single reference for laptops & tablets ONLY)
 * - Every catalog model/SKU change is validated through `services/catalog-validation.js`,
 *   and every benchmark insert is validated through `services/catalog-performance.js` / `services/smartphone-performance.js`.
 */

const fs = require('node:fs');
const path = require('node:path');
const { QueryTypes } = require('sequelize');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const DEFAULT_DATA_FILE = path.join(BACKEND_ROOT, 'data', 'spec-benchmark-enrichment-2026-11-25.json');

// Strict 6-category consumer device allowlist (PC-FIT / PC parts explicitly excluded)
const ALLOWED_CATALOG_CATEGORIES = new Set(['laptop', 'tablet', 'smartwatch', 'earbuds', 'speaker']);
const PROTECTED_PC_FIT_TABLES = [
  'pc_parts',
  'pc_part_benchmarks',
  'pc_part_price_observations',
  'pc_builds',
  'games',
  'game_platforms',
  'game_requirements'
];
const PROTECTED_PRICE_TABLES = [
  'price_observations',
  'catalog_price_observations'
];

async function captureTableFingerprints(db, tableNames) {
  const out = {};
  for (const t of tableNames) {
    const [r] = await db.query(
      `SELECT COUNT(*)::int AS row_count,
              COALESCE(md5(string_agg(t::text, '' ORDER BY t::text)), md5('')) AS content_md5
       FROM public."${t}" AS t`,
      { type: QueryTypes.SELECT }
    );
    out[t] = { row_count: r.row_count, content_md5: r.content_md5 };
  }
  return out;
}

require(path.join(BACKEND_ROOT, 'config', 'loadEnv'))();
const connection = require(path.join(BACKEND_ROOT, 'db', 'connection'));
const catalogVal = require(path.join(BACKEND_ROOT, 'services', 'catalog-validation'));
const catPerf = require(path.join(BACKEND_ROOT, 'services', 'catalog-performance'));
const spPerf = require(path.join(BACKEND_ROOT, 'services', 'smartphone-performance'));

function parseArgs(argv) {
  const opts = {
    apply: false,
    dryRun: true,
    includeGradeB: false,
    includeGradeBPolicy: false,
    includeGradeC: false,
    targetDb: null,
    approvalRef: null,
    file: DEFAULT_DATA_FILE,
    json: false
  };
  for (const arg of argv) {
    if (arg === '--dry-run' || arg === '--plan') {
      opts.dryRun = true;
      opts.apply = false;
    } else if (arg === '--apply') {
      opts.apply = true;
      opts.dryRun = false;
    } else if (arg === '--include-grade-b' || arg === '--include-conditional') {
      opts.includeGradeB = true;
    } else if (arg === '--include-grade-b-policy') {
      opts.includeGradeBPolicy = true;
    } else if (arg === '--include-grade-c') {
      opts.includeGradeC = true;
    } else if (arg === '--include-all-tiers') {
      opts.includeGradeB = true;
      opts.includeGradeBPolicy = true;
      opts.includeGradeC = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg.startsWith('--target-db=')) {
      opts.targetDb = arg.slice('--target-db='.length).trim();
    } else if (arg.startsWith('--approval-ref=')) {
      opts.approvalRef = arg.slice('--approval-ref='.length).trim();
    } else if (arg.startsWith('--file=')) {
      const raw = arg.slice('--file='.length).trim();
      opts.file = path.isAbsolute(raw) ? raw : path.resolve(BACKEND_ROOT, raw);
    } else {
      throw new Error(`UNKNOWN_CLI_OPTION: ${arg}`);
    }
  }
  if (opts.apply) {
    if (!opts.targetDb) throw new Error('APPLY_REQUIRES_TARGET_DB');
    if (!opts.approvalRef || opts.approvalRef.length < 6) throw new Error('APPLY_REQUIRES_APPROVAL_REF');
  }
  return opts;
}

function isEqualJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isTierEnabled(item, opts) {
  const tier = item.tier || (item.conditional ? 'B1' : 'P0');
  if (tier === 'P0' || tier === 'A') return true;
  if (tier === 'B1') return opts.includeGradeB;
  if (tier === 'B2') return opts.includeGradeBPolicy;
  if (tier === 'C') return opts.includeGradeC;
  return false;
}

async function runEnrichment(opts) {
  const payload = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
  const db = connection.getDatabase();

  const summary = {
    mode: opts.apply ? 'APPLY' : 'DRY_RUN',
    tiers: {
      default_p0_specs: true,
      grade_b1: opts.includeGradeB,
      grade_b2_policy: opts.includeGradeBPolicy,
      grade_c_chipset_ref: opts.includeGradeC
    },
    data_file: path.relative(BACKEND_ROOT, opts.file),
    database: null,
    baseline_counts: {},
    pc_fit_isolation: {
      protected_tables_before: {},
      protected_tables_after: null,
      protected_price_tables_before: {},
      protected_price_tables_after: null,
      target_categories_breakdown: {},
      non_allowed_targets: 0,
      passed: false
    },
    planned_actions: {
      smartphone_details_updates: [],
      catalog_model_updates: [],
      catalog_sku_updates: [],
      benchmark_p0_rejections: [],
      catalog_benchmark_inserts: [],
      smartphone_benchmark_inserts: []
    },
    skipped: [],
    errors: [],
    counts: {
      total_updates: 0,
      total_inserts: 0,
      inserts_by_tier: {},
      skipped: 0,
      errors: 0
    }
  };

  try {
    const [dbInfo] = await db.query('SELECT current_database() AS db_name', { type: QueryTypes.SELECT });
    summary.database = dbInfo.db_name;
    if (opts.apply && dbInfo.db_name !== opts.targetDb) {
      throw new Error(`TARGET_DB_MISMATCH: expected=${opts.targetDb} actual=${dbInfo.db_name}`);
    }

    for (const t of ['smartphones', 'catalog_models', 'catalog_skus', 'price_observations', 'catalog_price_observations', 'smartphone_performance_measurements', 'catalog_performance_measurements']) {
      const [r] = await db.query(`SELECT COUNT(*)::int AS cnt FROM public.${t}`, { type: QueryTypes.SELECT });
      summary.baseline_counts[t] = r.cnt;
    }

    // Capture exact row_count + content_md5 fingerprints of ALL protected PC-FIT & price tables
    summary.pc_fit_isolation.protected_tables_before = await captureTableFingerprints(db, PROTECTED_PC_FIT_TABLES);
    summary.pc_fit_isolation.protected_price_tables_before = await captureTableFingerprints(db, PROTECTED_PRICE_TABLES);

    const existingCatProtoRows = await db.query(
      `SELECT DISTINCT protocol_key, category_code, metric, evidence_kind FROM catalog_performance_measurements WHERE verification_status = 'verified'`,
      { type: QueryTypes.SELECT }
    );
    const existingCatProtocols = new Set(existingCatProtoRows.map(r => r.protocol_key));
    const existingCatObsRows = await db.query(`SELECT observation_key FROM catalog_performance_measurements`, { type: QueryTypes.SELECT });
    const existingCatObs = new Set(existingCatObsRows.map(r => r.observation_key));

    const existingSpProtoRows = await db.query(
      `SELECT DISTINCT protocol_key, metric FROM smartphone_performance_measurements WHERE verification_status = 'verified'`,
      { type: QueryTypes.SELECT }
    );
    const existingSpProtocols = new Set(existingSpProtoRows.map(r => r.protocol_key));
    const existingSpObsRows = await db.query(`SELECT observation_key FROM smartphone_performance_measurements`, { type: QueryTypes.SELECT });
    const existingSpObs = new Set(existingSpObsRows.map(r => r.observation_key));

    // Track planned observation keys to catch intra-batch duplicates
    const plannedCatObs = new Set();
    const plannedSpObs = new Set();

    // 1. Validate smartphone_details_updates
    for (const item of payload.smartphone_details_updates || []) {
      const [row] = await db.query(`SELECT id, brand, model_name, verified, details_json FROM smartphones WHERE id = :id`, {
        replacements: { id: item.smartphone_id },
        type: QueryTypes.SELECT
      });
      if (!row) {
        summary.errors.push({ section: 'smartphone_details_updates', id: item.smartphone_id, error: 'SMARTPHONE_NOT_FOUND' });
        continue;
      }
      const current = row.details_json && typeof row.details_json === 'object' ? { ...row.details_json } : {};
      const next = { ...current };
      const changedFields = {};
      let itemErr = false;
      for (const [k, v] of Object.entries(item.patch)) {
        const expected = item.expected_details && Object.hasOwn(item.expected_details, k) ? item.expected_details[k] : null;
        if (current[k] !== undefined && current[k] !== null && !isEqualJson(current[k], v)) {
          if (expected === null || !isEqualJson(current[k], expected)) {
            summary.errors.push({
              section: 'smartphone_details_updates',
              id: item.smartphone_id,
              model_name: row.model_name,
              field: k,
              error: 'UNEXPECTED_NON_NULL_OVERWRITE',
              current: current[k],
              proposed: v
            });
            itemErr = true;
            continue;
          }
        }
        if (!isEqualJson(current[k], v)) {
          next[k] = v;
          changedFields[k] = { from: current[k] ?? null, to: v };
        }
      }
      if (itemErr) continue;
      if (Object.keys(changedFields).length === 0) {
        summary.skipped.push({ section: 'smartphone_details_updates', id: item.smartphone_id, model_name: row.model_name, reason: 'ALREADY_APPLIED' });
      } else {
        summary.planned_actions.smartphone_details_updates.push({
          priority: item.priority,
          id: String(row.id),
          verified: Boolean(row.verified),
          model_name: row.model_name,
          changed_fields: changedFields,
          next_details_json: next,
          source_url: item.source_url
        });
      }
    }

    // 2. Validate catalog_model_updates
    for (const item of payload.catalog_model_updates || []) {
      const [row] = await db.query(`SELECT * FROM catalog_models WHERE id = :id`, {
        replacements: { id: item.model_id },
        type: QueryTypes.SELECT
      });
      if (!row) {
        summary.errors.push({ section: 'catalog_model_updates', id: item.model_id, error: 'CATALOG_MODEL_NOT_FOUND' });
        continue;
      }
      if (!ALLOWED_CATALOG_CATEGORIES.has(row.category_code) || row.category_code !== item.category_code) {
        summary.errors.push({ section: 'catalog_model_updates', id: item.model_id, category_code: row.category_code, error: 'DISALLOWED_OR_MISMATCHED_CATEGORY' });
        continue;
      }
      const currentSpecs = row.specs_json && typeof row.specs_json === 'object' ? { ...row.specs_json } : {};
      const nextSpecs = { ...currentSpecs };
      const changedSpecs = {};
      const changedCols = {};

      let itemErr = false;
      for (const [k, v] of Object.entries(item.specs_patch || {})) {
        const expected = item.expected_specs && Object.hasOwn(item.expected_specs, k) ? item.expected_specs[k] : null;
        if (currentSpecs[k] !== undefined && currentSpecs[k] !== null && !isEqualJson(currentSpecs[k], v)) {
          if (expected === null || !isEqualJson(currentSpecs[k], expected)) {
            summary.errors.push({
              section: 'catalog_model_updates',
              id: item.model_id,
              model_name: row.model_name,
              field: `specs_json.${k}`,
              error: 'UNEXPECTED_CURRENT_VALUE',
              current: currentSpecs[k],
              expected,
              proposed: v
            });
            itemErr = true;
            continue;
          }
        }
        if (!isEqualJson(currentSpecs[k], v)) {
          nextSpecs[k] = v;
          changedSpecs[k] = { from: currentSpecs[k] ?? null, to: v };
        }
      }

      let nextReleasedOn = row.released_on;
      for (const [col, v] of Object.entries(item.column_patch || {})) {
        if (!['released_on'].includes(col)) {
          summary.errors.push({ section: 'catalog_model_updates', id: item.model_id, error: `UNSUPPORTED_COLUMN_PATCH:${col}` });
          itemErr = true;
          continue;
        }
        if (row[col] != null && String(row[col]) !== String(v)) {
          summary.errors.push({
            section: 'catalog_model_updates',
            id: item.model_id,
            model_name: row.model_name,
            field: col,
            error: 'UNEXPECTED_NON_NULL_OVERWRITE',
            current: row[col],
            proposed: v
          });
          itemErr = true;
          continue;
        }
        if (String(row[col] || '') !== String(v)) {
          nextReleasedOn = v;
          changedCols[col] = { from: row[col] ?? null, to: v };
        }
      }
      if (itemErr) continue;

      if (Object.keys(changedSpecs).length === 0 && Object.keys(changedCols).length === 0) {
        summary.skipped.push({ section: 'catalog_model_updates', id: item.model_id, model_name: row.model_name, reason: 'ALREADY_APPLIED' });
        continue;
      }

      try {
        catalogVal.validateModel({
          ...row,
          released_on: nextReleasedOn,
          weight_g: row.weight_g != null ? Number(row.weight_g) : null,
          specs_json: nextSpecs
        });
      } catch (valErr) {
        summary.errors.push({
          section: 'catalog_model_updates',
          id: item.model_id,
          model_name: row.model_name,
          error: 'CATALOG_MODEL_VALIDATION_FAILED',
          detail: valErr.detail || valErr.message
        });
        continue;
      }

      if (nextReleasedOn && nextSpecs.release_month && !String(nextReleasedOn).startsWith(nextSpecs.release_month)) {
        summary.errors.push({
          section: 'catalog_model_updates',
          id: item.model_id,
          model_name: row.model_name,
          error: 'POST_PATCH_DATE_MONTH_MISMATCH',
          released_on: nextReleasedOn,
          release_month: nextSpecs.release_month
        });
        continue;
      }

      summary.planned_actions.catalog_model_updates.push({
        priority: item.priority,
        id: String(row.id),
        category_code: row.category_code,
        model_name: row.model_name,
        changed_columns: changedCols,
        changed_specs: changedSpecs,
        next_released_on: nextReleasedOn,
        next_specs_json: nextSpecs,
        source_url: item.source_url
      });
    }

    // 3. Validate catalog_sku_updates
    for (const item of payload.catalog_sku_updates || []) {
      const [row] = await db.query(`SELECT * FROM catalog_skus WHERE id = :id`, {
        replacements: { id: item.sku_id },
        type: QueryTypes.SELECT
      });
      if (!row) {
        summary.errors.push({ section: 'catalog_sku_updates', sku_id: item.sku_id, error: 'CATALOG_SKU_NOT_FOUND' });
        continue;
      }
      if (!ALLOWED_CATALOG_CATEGORIES.has(row.category_code)) {
        summary.errors.push({ section: 'catalog_sku_updates', sku_id: item.sku_id, category_code: row.category_code, error: 'DISALLOWED_SKU_CATEGORY' });
        continue;
      }
      if (String(row.model_id) !== String(item.model_id)) {
        summary.errors.push({ section: 'catalog_sku_updates', sku_id: item.sku_id, error: 'SKU_MODEL_MISMATCH' });
        continue;
      }
      const currentOpts = row.options_json && typeof row.options_json === 'object' ? { ...row.options_json } : {};
      const nextOpts = { ...currentOpts };
      const changedOpts = {};
      let itemErr = false;
      for (const [k, v] of Object.entries(item.options_patch || {})) {
        const expected = item.expected_options && Object.hasOwn(item.expected_options, k) ? item.expected_options[k] : null;
        if (currentOpts[k] !== undefined && currentOpts[k] !== null && !isEqualJson(currentOpts[k], v)) {
          if (expected === null || !isEqualJson(currentOpts[k], expected)) {
            summary.errors.push({
              section: 'catalog_sku_updates',
              sku_id: item.sku_id,
              field: `options_json.${k}`,
              error: 'UNEXPECTED_NON_NULL_OVERWRITE',
              current: currentOpts[k],
              expected,
              proposed: v
            });
            itemErr = true;
            continue;
          }
        }
        if (!isEqualJson(currentOpts[k], v)) {
          nextOpts[k] = v;
          changedOpts[k] = { from: currentOpts[k] ?? null, to: v };
        }
      }
      if (itemErr) continue;
      if (Object.keys(changedOpts).length === 0) {
        summary.skipped.push({ section: 'catalog_sku_updates', sku_id: item.sku_id, reason: 'ALREADY_APPLIED' });
        continue;
      }
      try {
        catalogVal.validateSku({
          ...row,
          storage_gb: row.storage_gb != null ? Number(row.storage_gb) : null,
          ram_gb: row.ram_gb != null ? Number(row.ram_gb) : null,
          options_json: nextOpts
        });
      } catch (valErr) {
        summary.errors.push({
          section: 'catalog_sku_updates',
          sku_id: item.sku_id,
          error: 'CATALOG_SKU_VALIDATION_FAILED',
          detail: valErr.detail || valErr.message
        });
        continue;
      }
      summary.planned_actions.catalog_sku_updates.push({
        priority: item.priority,
        category_code: row.category_code,
        sku_id: String(row.id),
        model_id: String(row.model_id),
        model_name: item.model_name,
        sku_code: row.sku_code,
        changed_options: changedOpts,
        next_options_json: nextOpts,
        source_url: item.source_url
      });
    }

    // 4. Validate benchmark_p0_rejections
    for (const item of payload.benchmark_p0_rejections || []) {
      const [row] = await db.query(
        `SELECT id, category_code, model_id, metric, measured_value, verification_status, source_url FROM catalog_performance_measurements WHERE id = :id`,
        { replacements: { id: item.id }, type: QueryTypes.SELECT }
      );
      if (!row) {
        summary.errors.push({ section: 'benchmark_p0_rejections', id: item.id, error: 'BENCHMARK_ROW_NOT_FOUND' });
        continue;
      }
      if (!ALLOWED_CATALOG_CATEGORIES.has(row.category_code)) {
        summary.errors.push({ section: 'benchmark_p0_rejections', id: item.id, category_code: row.category_code, error: 'DISALLOWED_BENCHMARK_CATEGORY' });
        continue;
      }
      if (String(row.model_id) !== String(item.model_id)) {
        summary.errors.push({ section: 'benchmark_p0_rejections', id: item.id, error: 'MODEL_ID_MISMATCH' });
        continue;
      }
      if (row.verification_status === 'rejected') {
        summary.skipped.push({ section: 'benchmark_p0_rejections', id: item.id, reason: 'ALREADY_REJECTED' });
        continue;
      }
      summary.planned_actions.benchmark_p0_rejections.push({
        priority: item.priority,
        category_code: row.category_code,
        id: String(row.id),
        model_id: String(row.model_id),
        model_name: item.model_name,
        metric: row.metric,
        measured_value: Number(row.measured_value),
        from_status: row.verification_status,
        to_status: 'rejected',
        reason: item.reason
      });
    }

    // 5. Validate catalog_benchmark_inserts
    for (const item of payload.catalog_benchmark_inserts || []) {
      const tier = item.tier || (item.conditional ? 'B1' : 'P0');
      if (!isTierEnabled(item, opts)) {
        summary.skipped.push({
          section: 'catalog_benchmark_inserts',
          tier,
          model_id: item.model_id,
          model_name: item.model_name,
          metric: item.metric,
          reason: `TIER_${tier}_NOT_OPTED_IN`
        });
        continue;
      }
      const [m] = await db.query(`SELECT id, category_code, model_number, verification_status FROM catalog_models WHERE id = :id`, {
        replacements: { id: item.model_id },
        type: QueryTypes.SELECT
      });
      if (!m || !ALLOWED_CATALOG_CATEGORIES.has(m.category_code) || m.category_code !== item.category_code || m.model_number.toUpperCase() !== item.model_number.toUpperCase()) {
        summary.errors.push({ section: 'catalog_benchmark_inserts', tier, model_id: item.model_id, metric: item.metric, error: 'MODEL_NUMBER_OR_CATEGORY_MISMATCH' });
        continue;
      }
      let norm;
      try {
        norm = catPerf.normalizeMeasurement(item);
      } catch (e) {
        summary.errors.push({ section: 'catalog_benchmark_inserts', tier, model_id: item.model_id, metric: item.metric, error: e.code || e.message });
        continue;
      }
      if (existingCatObs.has(norm.observation_key) || plannedCatObs.has(norm.observation_key)) {
        summary.skipped.push({ section: 'catalog_benchmark_inserts', tier, model_id: item.model_id, metric: item.metric, reason: 'DUPLICATE_OBSERVATION_KEY' });
        continue;
      }
      plannedCatObs.add(norm.observation_key);
      summary.counts.inserts_by_tier[tier] = (summary.counts.inserts_by_tier[tier] || 0) + 1;
      summary.planned_actions.catalog_benchmark_inserts.push({
        priority: item.priority,
        tier,
        category_code: item.category_code,
        model_name: item.model_name,
        evidence_kind: norm.evidence_kind,
        matches_existing_protocol: existingCatProtocols.has(norm.protocol_key),
        protocol_key_prefix: norm.protocol_key.slice(0, 12),
        normalized_row: norm,
        evidence: item.evidence
      });
    }

    // 6. Validate smartphone_benchmark_inserts
    for (const item of payload.smartphone_benchmark_inserts || []) {
      const tier = item.tier || (item.conditional ? 'B1' : 'P0');
      if (!isTierEnabled(item, opts)) {
        summary.skipped.push({
          section: 'smartphone_benchmark_inserts',
          tier,
          smartphone_id: item.smartphone_id,
          model_name: item.model_name,
          metric: item.metric,
          reason: `TIER_${tier}_NOT_OPTED_IN`
        });
        continue;
      }
      const [s] = await db.query(`SELECT id, domestic_model_number, verified FROM smartphones WHERE id = :id`, {
        replacements: { id: item.smartphone_id },
        type: QueryTypes.SELECT
      });
      if (!s || !s.verified || s.domestic_model_number.toUpperCase() !== item.domestic_model_number.toUpperCase()) {
        summary.errors.push({ section: 'smartphone_benchmark_inserts', tier, smartphone_id: item.smartphone_id, metric: item.metric, error: 'SMARTPHONE_MODEL_MISMATCH' });
        continue;
      }
      let norm;
      try {
        norm = spPerf.normalizeMeasurement(item);
      } catch (e) {
        summary.errors.push({ section: 'smartphone_benchmark_inserts', tier, smartphone_id: item.smartphone_id, metric: item.metric, error: e.code || e.message });
        continue;
      }
      if (existingSpObs.has(norm.observation_key) || plannedSpObs.has(norm.observation_key)) {
        summary.skipped.push({ section: 'smartphone_benchmark_inserts', tier, smartphone_id: item.smartphone_id, metric: item.metric, reason: 'DUPLICATE_OBSERVATION_KEY' });
        continue;
      }
      plannedSpObs.add(norm.observation_key);
      summary.counts.inserts_by_tier[tier] = (summary.counts.inserts_by_tier[tier] || 0) + 1;
      summary.planned_actions.smartphone_benchmark_inserts.push({
        priority: item.priority,
        tier,
        model_name: item.model_name,
        matches_existing_protocol: existingSpProtocols.has(norm.protocol_key),
        protocol_key_prefix: norm.protocol_key.slice(0, 12),
        normalized_row: norm,
        evidence: item.evidence
      });
    }

    summary.counts.total_updates =
      summary.planned_actions.smartphone_details_updates.length +
      summary.planned_actions.catalog_model_updates.length +
      summary.planned_actions.catalog_sku_updates.length +
      summary.planned_actions.benchmark_p0_rejections.length;
    summary.counts.total_inserts =
      summary.planned_actions.catalog_benchmark_inserts.length +
      summary.planned_actions.smartphone_benchmark_inserts.length;
    summary.counts.skipped = summary.skipped.length;
    summary.counts.errors = summary.errors.length;

    // Verify 100% of planned actions strictly belong to the 6 approved consumer categories
    const catBreakdown = {};
    let nonAllowed = 0;
    const tally = (cat) => {
      if (cat !== 'smartphone' && !ALLOWED_CATALOG_CATEGORIES.has(cat)) nonAllowed++;
      catBreakdown[cat] = (catBreakdown[cat] || 0) + 1;
    };
    for (const _u of summary.planned_actions.smartphone_details_updates) tally('smartphone');
    for (const u of summary.planned_actions.catalog_model_updates) tally(u.category_code);
    for (const u of summary.planned_actions.catalog_sku_updates) tally(u.category_code);
    for (const u of summary.planned_actions.benchmark_p0_rejections) tally(u.category_code);
    for (const ins of summary.planned_actions.catalog_benchmark_inserts) tally(ins.category_code);
    for (const _ins of summary.planned_actions.smartphone_benchmark_inserts) tally('smartphone');
    summary.pc_fit_isolation.target_categories_breakdown = catBreakdown;
    summary.pc_fit_isolation.non_allowed_targets = nonAllowed;
    summary.pc_fit_isolation.passed = nonAllowed === 0 && summary.errors.length === 0;

    if (opts.apply) {
      if (summary.errors.length > 0 || nonAllowed > 0) {
        throw new Error(`ABORTED_APPLY_DUE_TO_VALIDATION_OR_ISOLATION_ERRORS: errors=${summary.errors.length} nonAllowed=${nonAllowed}`);
      }
      await db.transaction(async (transaction) => {
        for (const u of summary.planned_actions.smartphone_details_updates) {
          await db.query(`UPDATE smartphones SET details_json = :details::jsonb WHERE id = :id`, {
            replacements: { id: u.id, details: JSON.stringify(u.next_details_json) },
            transaction
          });
        }
        for (const u of summary.planned_actions.catalog_model_updates) {
          await db.query(
            `UPDATE catalog_models SET released_on = :released_on, specs_json = :specs::jsonb
             WHERE id = :id AND category_code = :category_code
               AND category_code IN ('laptop','tablet','smartwatch','earbuds','speaker')`,
            {
              replacements: { id: u.id, category_code: u.category_code, released_on: u.next_released_on, specs: JSON.stringify(u.next_specs_json) },
              transaction
            }
          );
        }
        for (const u of summary.planned_actions.catalog_sku_updates) {
          await db.query(
            `UPDATE catalog_skus SET options_json = :opts::jsonb
             WHERE id = :id AND model_id = :model_id AND category_code = :category_code
               AND category_code IN ('laptop','tablet','smartwatch','earbuds','speaker')`,
            {
              replacements: { id: u.sku_id, model_id: u.model_id, category_code: u.category_code, opts: JSON.stringify(u.next_options_json) },
              transaction
            }
          );
        }
        for (const u of summary.planned_actions.benchmark_p0_rejections) {
          await db.query(
            `UPDATE catalog_performance_measurements SET verification_status = 'rejected'
             WHERE id = :id AND model_id = :model_id AND category_code = :category_code
               AND category_code IN ('laptop','tablet','smartwatch','earbuds','speaker')`,
            { replacements: { id: u.id, model_id: u.model_id, category_code: u.category_code }, transaction }
          );
        }
        for (const ins of summary.planned_actions.catalog_benchmark_inserts) {
          const r = ins.normalized_row;
          await db.query(
            `INSERT INTO catalog_performance_measurements
              (category_code, model_id, sku_id, metric, unit, evidence_kind, graphics_api,
               method_name, method_version, test_conditions, device_settings, measured_value,
               source_name, source_url, measured_on, checked_on, verification_status, protocol_key, observation_key)
             VALUES
              (:category_code, :model_id, :sku_id, :metric, :unit, :evidence_kind, :graphics_api,
               :method_name, :method_version, :test_conditions, :device_settings, :measured_value,
               :source_name, :source_url, :measured_on, :checked_on, :verification_status, :protocol_key, :observation_key)`,
            { replacements: r, transaction }
          );
        }
        for (const ins of summary.planned_actions.smartphone_benchmark_inserts) {
          const r = ins.normalized_row;
          await db.query(
            `INSERT INTO smartphone_performance_measurements
              (smartphone_id, variant_id, metric, unit,
               method_name, method_version, test_conditions, device_settings, measured_value,
               source_name, source_url, measured_on, checked_on, verification_status, protocol_key, observation_key)
             VALUES
              (:smartphone_id, :variant_id, :metric, :unit,
               :method_name, :method_version, :test_conditions, :device_settings, :measured_value,
               :source_name, :source_url, :measured_on, :checked_on, :verification_status, :protocol_key, :observation_key)`,
            { replacements: r, transaction }
          );
        }
      });
      summary.pc_fit_isolation.protected_tables_after = await captureTableFingerprints(db, PROTECTED_PC_FIT_TABLES);
      summary.pc_fit_isolation.protected_price_tables_after = await captureTableFingerprints(db, PROTECTED_PRICE_TABLES);
      const pcFitUnchanged = isEqualJson(summary.pc_fit_isolation.protected_tables_before, summary.pc_fit_isolation.protected_tables_after);
      const priceUnchanged = isEqualJson(summary.pc_fit_isolation.protected_price_tables_before, summary.pc_fit_isolation.protected_price_tables_after);
      summary.pc_fit_isolation.post_apply_pc_fit_unchanged = pcFitUnchanged;
      summary.pc_fit_isolation.post_apply_price_unchanged = priceUnchanged;
      summary.pc_fit_isolation.passed = summary.pc_fit_isolation.passed && pcFitUnchanged && priceUnchanged;
      summary.applied = true;
      summary.approval_ref = opts.approvalRef;
    }

    return summary;
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  const opts = parseArgs(process.argv.slice(2));
  runEnrichment(opts)
    .then(res => {
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`MODE: ${res.mode} | TIERS:`, JSON.stringify(res.tiers));
        console.log(`BASELINE COUNTS:`, JSON.stringify(res.baseline_counts));
        console.log(`PC-FIT ISOLATION:`, JSON.stringify({
          passed: res.pc_fit_isolation.passed,
          non_allowed_targets: res.pc_fit_isolation.non_allowed_targets,
          target_categories_breakdown: res.pc_fit_isolation.target_categories_breakdown,
          protected_tables_before: res.pc_fit_isolation.protected_tables_before,
          protected_price_tables_before: res.pc_fit_isolation.protected_price_tables_before,
          ...(res.applied ? {
            post_apply_pc_fit_unchanged: res.pc_fit_isolation.post_apply_pc_fit_unchanged,
            post_apply_price_unchanged: res.pc_fit_isolation.post_apply_price_unchanged
          } : {})
        }, null, 2));
        console.log(`PLANNED COUNTS:`, JSON.stringify(res.counts));
        console.log(`  smartphone_details_updates: ${res.planned_actions.smartphone_details_updates.length}`);
        console.log(`  catalog_model_updates:      ${res.planned_actions.catalog_model_updates.length}`);
        console.log(`  catalog_sku_updates:        ${res.planned_actions.catalog_sku_updates.length}`);
        console.log(`  benchmark_p0_rejections:    ${res.planned_actions.benchmark_p0_rejections.length}`);
        console.log(`  catalog_benchmark_inserts:  ${res.planned_actions.catalog_benchmark_inserts.length}`);
        console.log(`  smartphone_benchmark_ins:   ${res.planned_actions.smartphone_benchmark_inserts.length}`);
        if (res.errors.length) {
          console.log('ERRORS:', JSON.stringify(res.errors, null, 2));
          process.exitCode = 1;
        }
        // Summarize protocol_key grouping for catalog & smartphone benchmarks
        const protoGroups = {};
        for (const b of res.planned_actions.catalog_benchmark_inserts) {
          const k = `[${b.tier}] ${b.category_code} ${b.normalized_row.metric} (${b.evidence_kind}) proto=${b.protocol_key_prefix} existing=${b.matches_existing_protocol}`;
          protoGroups[k] = (protoGroups[k] || 0) + 1;
        }
        for (const b of res.planned_actions.smartphone_benchmark_inserts) {
          const k = `[${b.tier}] smartphone ${b.normalized_row.metric} (device_measured) proto=${b.protocol_key_prefix} existing=${b.matches_existing_protocol}`;
          protoGroups[k] = (protoGroups[k] || 0) + 1;
        }
        if (Object.keys(protoGroups).length) {
          console.log('BENCHMARK PROTOCOL SUMMARY:');
          for (const [k, cnt] of Object.entries(protoGroups)) {
            console.log(`  ${k} => ${cnt} rows`);
          }
        }
      }
    })
    .catch(err => {
      console.error('ENRICHMENT FAILED:', err.message);
      process.exit(1);
    });
}

module.exports = { parseArgs, runEnrichment };
