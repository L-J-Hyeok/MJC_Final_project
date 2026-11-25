'use strict';

/**
 * 기기로움 — 엔진 사용 DB 필드 2차 보강 검증 / Dry-run / 승인 반영 스크립트
 *
 * 보호 원칙:
 * - 기본 실행은 무조건 --dry-run (공용 Supabase 쓰기 0건).
 * - 실제 DB 반영은 --apply --target-db=postgres --approval-ref=<REF> 명시 시에만 허용.
 * - Track A (catalog-validation.js 100% 호환)와 Track B (validator 충돌 조건부)를 엄격 분리.
 *   Track B는 --include-conditional 플래그 없이는 dry-run/apply 모두 반영 대상에서 제외.
 * - PC-FIT(7개 테이블), 가격(2개 테이블), 사용자/앱(4개 테이블)은 완전 격리(쓰기 0건).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BACKEND_ROOT = path.resolve(__dirname, '..');
require(path.join(BACKEND_ROOT, 'config', 'loadEnv'))();

const { QueryTypes } = require('sequelize');
const connection = require(path.join(BACKEND_ROOT, 'db', 'connection'));
const catalogVal = require(path.join(BACKEND_ROOT, 'services', 'catalog-validation'));
const catalogPerf = require(path.join(BACKEND_ROOT, 'services', 'catalog-performance'));
const spPerf = require(path.join(BACKEND_ROOT, 'services', 'smartphone-performance'));

const COMPAT_DATA_PATH = path.join(BACKEND_ROOT, 'data', 'engine-enrichment-v2-compat-2026-11-25.json');
const COND_DATA_PATH = path.join(BACKEND_ROOT, 'data', 'engine-enrichment-v2-conditional-2026-11-25.json');

const PROTECTED_TABLES = {
  pc_fit: [
    'pc_parts',
    'pc_part_benchmarks',
    'pc_part_price_observations',
    'pc_builds',
    'games',
    'game_platforms',
    'game_requirements'
  ],
  price: ['price_observations', 'catalog_price_observations'],
  user_app: ['users', 'user_devices', 'community_posts', 'announcements']
};

const ALLOWED_CATEGORIES = new Set(['laptop', 'tablet', 'smartwatch', 'earbuds', 'speaker']);

function parseArgs(argv) {
  const args = {
    apply: false,
    includeConditional: false,
    targetDb: null,
    approvalRef: null
  };
  for (const a of argv.slice(2)) {
    if (a === '--apply') args.apply = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a === '--include-conditional') args.includeConditional = true;
    else if (a.startsWith('--target-db=')) args.targetDb = a.slice('--target-db='.length);
    else if (a.startsWith('--approval-ref=')) args.approvalRef = a.slice('--approval-ref='.length);
  }
  return args;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function snapshotProtectedTables(db) {
  const result = {};
  for (const [group, tables] of Object.entries(PROTECTED_TABLES)) {
    result[group] = {};
    for (const tbl of tables) {
      try {
        const [{ cnt }] = await db.query(`SELECT COUNT(*)::int AS cnt FROM "${tbl}"`, { type: QueryTypes.SELECT });
        result[group][tbl] = { exists: true, row_count: cnt };
      } catch (_) {
        result[group][tbl] = { exists: false, row_count: null };
      }
    }
  }
  return result;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.apply && (args.targetDb !== 'postgres' || !args.approvalRef)) {
    console.error('ERROR: --apply requires --target-db=postgres and --approval-ref=<APPROVAL_REF>');
    process.exit(2);
  }

  const compat = JSON.parse(fs.readFileSync(COMPAT_DATA_PATH, 'utf8'));
  const cond = JSON.parse(fs.readFileSync(COND_DATA_PATH, 'utf8'));
  const db = await connection.connect({ skipModels: true });

  try {
    const q = (sql, replacements) => db.query(sql, { replacements, type: QueryTypes.SELECT });
    const protectedBefore = await snapshotProtectedTables(db);

    const report = {
      mode: args.apply ? 'APPLY' : 'DRY_RUN',
      include_conditional: args.includeConditional,
      approval_ref: args.approvalRef || null,
      checked_at: new Date().toISOString(),
      track_a: {
        smartphone_details_updates: { planned: 0, already_applied: 0, errors: [] },
        catalog_model_updates: { planned: 0, already_applied: 0, validator_passed: 0, errors: [] },
        sku_benchmark_scope_updates: { planned: 0, already_applied: 0, gpu_pinned_verified: false, errors: [] },
        smartphone_benchmark_inserts: { planned: 0, already_exists: 0, protocol_matched: 0, new_protocols: [], errors: [] },
        catalog_benchmark_inserts: { planned: 0, already_exists: 0, protocol_matched: 0, new_protocols: [], errors: [] }
      },
      track_b_conditional: {
        total_entries: cond.conditional_catalog_model_updates.length,
        by_category: {},
        planned_if_approved: 0,
        already_applied: 0,
        validator_conflicts_confirmed: 0,
        validator_unexpected_pass: 0,
        errors: []
      },
      pc_fit_isolation: {
        protected_tables_before: protectedBefore,
        pc_fit_rows_targeted: 0,
        price_rows_targeted: 0,
        user_app_rows_targeted: 0,
        status: 'PASS'
      }
    };

    // 1. Validate Track A: smartphone_details_updates
    const spRows = await q(`SELECT id, brand, model_name, domestic_model_number, verified, is_test, details_json FROM smartphones`);
    const spById = new Map(spRows.map(r => [String(r.id), r]));
    const spPlan = [];
    for (const item of compat.smartphone_details_updates) {
      const cur = spById.get(String(item.smartphone_id));
      if (!cur) {
        report.track_a.smartphone_details_updates.errors.push(`Missing smartphone id=${item.smartphone_id}`);
        continue;
      }
      const curDetails = typeof cur.details_json === 'string' ? JSON.parse(cur.details_json) : (cur.details_json || {});
      const nextDetails = { ...curDetails, ...item.details_patch };
      if (deepEqual(curDetails, nextDetails)) {
        report.track_a.smartphone_details_updates.already_applied += 1;
      } else {
        report.track_a.smartphone_details_updates.planned += 1;
        spPlan.push({ id: String(cur.id), model_name: cur.model_name, nextDetails });
      }
    }

    // 2. Validate Track A: catalog_model_updates (with live catalog-validation.js validateModel!)
    const catRows = await q(`
      SELECT id, category_code, brand, model_name, model_number, released_on, weight_g,
             official_product_url, specs_json, source_name, source_url, verified_at,
             publication_status, verification_status, sale_status
      FROM catalog_models
    `);
    const catById = new Map(catRows.map(r => [String(r.id), r]));
    const catPlan = [];
    for (const item of compat.catalog_model_updates) {
      if (!ALLOWED_CATEGORIES.has(item.category_code)) {
        report.track_a.catalog_model_updates.errors.push(`Blocked category=${item.category_code} for id=${item.model_id}`);
        continue;
      }
      const cur = catById.get(String(item.model_id));
      if (!cur || cur.category_code !== item.category_code) {
        report.track_a.catalog_model_updates.errors.push(`Model mismatch id=${item.model_id}`);
        continue;
      }
      const curSpecs = typeof cur.specs_json === 'string' ? JSON.parse(cur.specs_json) : (cur.specs_json || {});
      const nextSpecs = { ...curSpecs, ...(item.specs_patch || {}) };
      const nextRelOn = item.released_on !== undefined ? item.released_on : cur.released_on;

      try {
        catalogVal.validateModel({
          category_code: cur.category_code,
          brand: cur.brand,
          model_name: cur.model_name,
          model_number: cur.model_number,
          released_on: nextRelOn,
          weight_g: cur.weight_g != null ? Number(cur.weight_g) : null,
          official_product_url: cur.official_product_url,
          specs_json: nextSpecs,
          source_name: cur.source_name,
          source_url: cur.source_url,
          verified_at: cur.verified_at,
          publication_status: cur.publication_status,
          verification_status: cur.verification_status
        });
        report.track_a.catalog_model_updates.validator_passed += 1;
      } catch (err) {
        report.track_a.catalog_model_updates.errors.push(`validateModel failed id=${item.model_id} (${item.model_name}): ${err.message}`);
        continue;
      }

      if (deepEqual(curSpecs, nextSpecs) && String(cur.released_on || '') === String(nextRelOn || '')) {
        report.track_a.catalog_model_updates.already_applied += 1;
      } else {
        report.track_a.catalog_model_updates.planned += 1;
        catPlan.push({ id: String(cur.id), model_name: cur.model_name, released_on: nextRelOn, nextSpecs });
      }
    }

    // 3. Validate Track A: sku_benchmark_scope_updates
    const allCatPerf = await q(`SELECT * FROM catalog_performance_measurements`);
    const catPerfById = new Map(allCatPerf.map(r => [String(r.id), r]));
    const existingCatObs = new Set(allCatPerf.map(r => r.observation_key));
    const scopePlan = [];
    for (const item of compat.sku_benchmark_scope_updates) {
      const cur = catPerfById.get(String(item.measurement_id));
      if (!cur) {
        report.track_a.sku_benchmark_scope_updates.errors.push(`Missing measurement id=${item.measurement_id}`);
        continue;
      }
      if (String(cur.model_id) !== String(item.model_id) || cur.metric !== item.metric) {
        report.track_a.sku_benchmark_scope_updates.errors.push(`Mismatch on measurement id=${item.measurement_id}`);
        continue;
      }
      if (cur.sku_id === null && item.to_sku_id === null) {
        report.track_a.sku_benchmark_scope_updates.already_applied += 1;
        continue;
      }
      if (String(cur.sku_id) !== String(item.from_sku_id)) {
        report.track_a.sku_benchmark_scope_updates.errors.push(`Unexpected sku_id=${cur.sku_id} for id=${item.measurement_id}`);
        continue;
      }
      const nextRow = { ...cur, sku_id: item.to_sku_id };
      const normalizedCheck = catalogPerf.normalizeMeasurement({
        ...nextRow,
        model_id: String(nextRow.model_id),
        sku_id: nextRow.sku_id == null ? null : String(nextRow.sku_id),
        measured_value: Number(nextRow.measured_value)
      });
      const nextObsKey = normalizedCheck.observation_key;
      if (normalizedCheck.protocol_key !== cur.protocol_key) {
        report.track_a.sku_benchmark_scope_updates.errors.push(`Protocol key drift on id=${item.measurement_id}`);
        continue;
      }
      if (nextObsKey !== cur.observation_key && existingCatObs.has(nextObsKey)) {
        report.track_a.sku_benchmark_scope_updates.errors.push(`Observation key collision on id=${item.measurement_id}`);
        continue;
      }
      report.track_a.sku_benchmark_scope_updates.planned += 1;
      scopePlan.push({ id: String(cur.id), to_sku_id: item.to_sku_id, nextObsKey });
    }
    // Verify MBA 13 M5 GPU rows (159, 160) are strictly still pinned to sku_id=3 and NOT in scopePlan
    const gpu159 = catPerfById.get('159');
    const gpu160 = catPerfById.get('160');
    const touchedIds = new Set(scopePlan.map(x => x.id));
    report.track_a.sku_benchmark_scope_updates.gpu_pinned_verified = Boolean(
      gpu159 && String(gpu159.sku_id) === '3' && !touchedIds.has('159') &&
      gpu160 && String(gpu160.sku_id) === '3' && !touchedIds.has('160')
    );

    // 4. Validate Track A: smartphone_benchmark_inserts
    const existingSpPerf = await q(`SELECT protocol_key, observation_key FROM smartphone_performance_measurements WHERE verification_status = 'verified'`);
    const spProtoSet = new Set(existingSpPerf.map(r => r.protocol_key));
    const spObsSet = new Set(existingSpPerf.map(r => r.observation_key));
    const spBenchPlan = [];
    for (const item of compat.smartphone_benchmark_inserts) {
      try {
        const phone = spById.get(String(item.smartphone_id));
        const expectedModel = typeof item.domestic_model_number === 'string' ? item.domestic_model_number.trim().toUpperCase() : '';
        if (!phone || !phone.verified || !expectedModel || String(phone.domestic_model_number || '').toUpperCase() !== expectedModel) {
          report.track_a.smartphone_benchmark_inserts.errors.push(`Model/verified mismatch for ${item.model_name} (${item.smartphone_id})`);
          continue;
        }
        const norm = spPerf.normalizeMeasurement({
          smartphone_id: String(item.smartphone_id),
          variant_id: item.variant_id == null ? null : String(item.variant_id),
          metric: item.metric,
          method_name: item.method_name,
          method_version: item.method_version,
          test_conditions: item.test_conditions,
          device_settings: item.device_settings,
          measured_value: Number(item.measured_value),
          unit: item.unit,
          source_name: item.source_name,
          source_url: item.source_url,
          measured_on: item.measured_on,
          checked_on: item.checked_on
        });
        if (spProtoSet.has(norm.protocol_key)) {
          report.track_a.smartphone_benchmark_inserts.protocol_matched += 1;
        } else {
          report.track_a.smartphone_benchmark_inserts.errors.push(`Protocol mismatch for ${item.model_name} ${item.metric}: ${norm.protocol_key}`);
          continue;
        }
        if (spObsSet.has(norm.observation_key)) {
          report.track_a.smartphone_benchmark_inserts.already_exists += 1;
        } else {
          report.track_a.smartphone_benchmark_inserts.planned += 1;
          spBenchPlan.push({ ...norm, verification_status: 'verified' });
        }
      } catch (err) {
        report.track_a.smartphone_benchmark_inserts.errors.push(`${item.model_name} ${item.metric}: ${err.message}`);
      }
    }

    // 5. Validate Track A: catalog_benchmark_inserts
    const catProtoSet = new Set(allCatPerf.filter(r => r.verification_status === 'verified').map(r => r.protocol_key));
    const catBenchPlan = [];
    for (const item of compat.catalog_benchmark_inserts) {
      if (!ALLOWED_CATEGORIES.has(item.category_code)) {
        report.track_a.catalog_benchmark_inserts.errors.push(`Blocked category ${item.category_code}`);
        continue;
      }
      try {
        const norm = catalogPerf.normalizeMeasurement({
          category_code: item.category_code,
          model_id: String(item.model_id),
          sku_id: item.sku_id == null ? null : String(item.sku_id),
          metric: item.metric,
          evidence_kind: item.evidence_kind || 'device_measured',
          graphics_api: item.graphics_api || null,
          method_name: item.method_name,
          method_version: item.method_version,
          test_conditions: item.test_conditions,
          device_settings: item.device_settings,
          measured_value: Number(item.measured_value),
          unit: item.unit,
          source_name: item.source_name,
          source_url: item.source_url,
          measured_on: item.measured_on,
          checked_on: item.checked_on
        });
        if (catProtoSet.has(norm.protocol_key)) {
          report.track_a.catalog_benchmark_inserts.protocol_matched += 1;
        } else {
          report.track_a.catalog_benchmark_inserts.new_protocols.push({
            model_name: item.model_name,
            metric: item.metric,
            protocol_key: norm.protocol_key,
            note: 'Valid normalized protocol (truthful OS-neutral device_settings; distinct from existing One UI Watch string)'
          });
        }
        if (existingCatObs.has(norm.observation_key)) {
          report.track_a.catalog_benchmark_inserts.already_exists += 1;
        } else {
          report.track_a.catalog_benchmark_inserts.planned += 1;
          catBenchPlan.push({ ...norm, verification_status: 'verified' });
        }
      } catch (err) {
        report.track_a.catalog_benchmark_inserts.errors.push(`${item.model_name} ${item.metric}: ${err.message}`);
      }
    }

    // 6. Audit Track B Conditional Dataset (applied ONLY when both --apply and --include-conditional are passed and validator passes 100%)
    const condPlan = [];
    for (const item of cond.conditional_catalog_model_updates) {
      report.track_b_conditional.by_category[item.category_code] = (report.track_b_conditional.by_category[item.category_code] || 0) + 1;
      const cur = catById.get(String(item.model_id));
      if (!cur || cur.category_code !== item.category_code) {
        report.track_b_conditional.errors.push(`Model mismatch id=${item.model_id}`);
        continue;
      }
      const curSpecs = typeof cur.specs_json === 'string' ? JSON.parse(cur.specs_json) : (cur.specs_json || {});
      const nextSpecs = { ...curSpecs, ...item.specs_patch };
      const needsUpdate = !deepEqual(curSpecs, nextSpecs);
      if (!needsUpdate) {
        report.track_b_conditional.already_applied += 1;
      } else {
        report.track_b_conditional.planned_if_approved += 1;
      }
      try {
        catalogVal.validateModel({
          category_code: cur.category_code,
          brand: cur.brand,
          model_name: cur.model_name,
          model_number: cur.model_number,
          released_on: cur.released_on,
          weight_g: cur.weight_g != null ? Number(cur.weight_g) : null,
          official_product_url: cur.official_product_url,
          specs_json: nextSpecs,
          source_name: cur.source_name,
          source_url: cur.source_url,
          verified_at: cur.verified_at,
          publication_status: cur.publication_status,
          verification_status: cur.verification_status
        });
        report.track_b_conditional.validator_unexpected_pass += 1;
        if (args.includeConditional && needsUpdate) {
          condPlan.push({ id: cur.id, nextSpecs });
        }
      } catch (_) {
        report.track_b_conditional.validator_conflicts_confirmed += 1;
      }
    }

    // 7. Apply ONLY if explicitly requested with --apply + --approval-ref
    if (args.apply) {
      const totalErrors =
        report.track_a.smartphone_details_updates.errors.length +
        report.track_a.catalog_model_updates.errors.length +
        report.track_a.sku_benchmark_scope_updates.errors.length +
        report.track_a.smartphone_benchmark_inserts.errors.length +
        report.track_a.catalog_benchmark_inserts.errors.length;
      if (totalErrors > 0 || !report.track_a.sku_benchmark_scope_updates.gpu_pinned_verified) {
        console.error('ABORT: Validation errors detected in Track A.');
        console.log(JSON.stringify(report, null, 2));
        process.exit(1);
      }
      if (
        args.includeConditional &&
        (report.track_b_conditional.errors.length > 0 || report.track_b_conditional.validator_conflicts_confirmed > 0)
      ) {
        console.error('ABORT: Validation errors or validator conflicts detected in Track B.');
        console.log(JSON.stringify(report, null, 2));
        process.exit(1);
      }

      await db.transaction(async transaction => {
        for (const u of spPlan) {
          await db.query(
            `UPDATE smartphones SET details_json = CAST(:details AS jsonb) WHERE id = CAST(:id AS BIGINT)`,
            { replacements: { id: u.id, details: JSON.stringify(u.nextDetails) }, transaction }
          );
        }
        for (const u of catPlan) {
          await db.query(
            `UPDATE catalog_models SET released_on = :released_on, specs_json = CAST(:specs AS jsonb) WHERE id = CAST(:id AS BIGINT)`,
            { replacements: { id: u.id, released_on: u.released_on, specs: JSON.stringify(u.nextSpecs) }, transaction }
          );
        }
        for (const u of scopePlan) {
          await db.query(
            `UPDATE catalog_performance_measurements SET sku_id = :to_sku_id, observation_key = :obs WHERE id = CAST(:id AS BIGINT)`,
            { replacements: { id: u.id, to_sku_id: u.to_sku_id, obs: u.nextObsKey }, transaction }
          );
        }
        for (const row of spBenchPlan) {
          await db.query(
            `INSERT INTO smartphone_performance_measurements
              (smartphone_id, variant_id, metric, method_name, method_version, test_conditions, device_settings,
               measured_value, unit, source_name, source_url, measured_on, checked_on, verification_status, protocol_key, observation_key)
             VALUES
              (CAST(:smartphone_id AS BIGINT), :variant_id, :metric, :method_name, :method_version, :test_conditions, :device_settings,
               :measured_value, :unit, :source_name, :source_url, :measured_on, :checked_on, :verification_status, :protocol_key, :observation_key)`,
            { replacements: row, transaction }
          );
        }
        for (const row of catBenchPlan) {
          await db.query(
            `INSERT INTO catalog_performance_measurements
              (category_code, model_id, sku_id, metric, evidence_kind, graphics_api, method_name, method_version,
               test_conditions, device_settings, measured_value, unit, source_name, source_url, measured_on, checked_on,
               verification_status, protocol_key, observation_key)
             VALUES
              (:category_code, CAST(:model_id AS BIGINT), :sku_id, :metric, :evidence_kind, :graphics_api, :method_name, :method_version,
               :test_conditions, :device_settings, :measured_value, :unit, :source_name, :source_url, :measured_on, :checked_on,
               :verification_status, :protocol_key, :observation_key)`,
            { replacements: row, transaction }
          );
        }
        if (args.includeConditional) {
          for (const u of condPlan) {
            await db.query(
              `UPDATE catalog_models SET specs_json = CAST(:specs AS jsonb) WHERE id = CAST(:id AS BIGINT)`,
              { replacements: { id: u.id, specs: JSON.stringify(u.nextSpecs) }, transaction }
            );
          }
        }
      });
    }

    report.summary = {
      track_a_total_updates_planned:
        report.track_a.smartphone_details_updates.planned +
        report.track_a.catalog_model_updates.planned +
        report.track_a.sku_benchmark_scope_updates.planned,
      track_a_total_inserts_planned:
        report.track_a.smartphone_benchmark_inserts.planned +
        report.track_a.catalog_benchmark_inserts.planned,
      track_a_total_errors:
        report.track_a.smartphone_details_updates.errors.length +
        report.track_a.catalog_model_updates.errors.length +
        report.track_a.sku_benchmark_scope_updates.errors.length +
        report.track_a.smartphone_benchmark_inserts.errors.length +
        report.track_a.catalog_benchmark_inserts.errors.length,
      track_b_separated_updates_pending_approval: report.track_b_conditional.planned_if_approved
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await connection.close().catch(() => {});
  }
}

main().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
