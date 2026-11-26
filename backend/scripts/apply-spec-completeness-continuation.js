'use strict';

/**
 * 기기로움 — Codex 인계 후속 완제품 핵심 스펙 완성도 보강 스크립트
 *
 * 보호 원칙:
 * - 기본 실행은 --dry-run (READ ONLY 트랜잭션, 공용 Supabase 쓰기 0건).
 * - 실제 DB 반영은 --apply=<dry-run SHA-256 토큰> 명시 시에만 단일 REPEATABLE READ 트랜잭션으로 실행.
 * - 모든 변경은 누락(null) 필드 보강만 허용(기존 정상 값과 충돌 시 즉시 중단).
 * - catalog-validation.js 전체 행 검증 및 configuration_key 불변 검증 통과 필수.
 * - PC-FIT, 가격, 사용자, 벤치마크 등 17개 보호 테이블 행 수·MD5 지문을 트랜잭션 전후 검증.
 */

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');

const dataset = require('../data/spec-completeness-continuation-2026-11-26.json');
const catalog = require('../services/catalog-validation');
const { sql: salesChannelSql } = require('../services/smartphone-sales-channel');

const modelPublic = "m.publication_status = 'public' AND m.verification_status = 'verified' AND m.is_test IS FALSE";
const skuPublic = "k.publication_status = 'public' AND k.verification_status = 'verified'";
const phonePublic = `s.brand IN ('apple','samsung') AND s.verified IS TRUE AND s.is_test IS FALSE
  AND s.review_status IN ('legacy','approved') AND v.verified IS TRUE AND v.review_status IN ('legacy','approved')
  AND ${salesChannelSql('s', true, true)}`;
const phoneWithPublicSku = `EXISTS (SELECT 1 FROM public.smartphone_variants v WHERE v.smartphone_id = s.id AND ${phonePublic})`;

const protectedTables = [
  'users', 'profiles', 'sessions', 'owned_devices', 'recommendations',
  'price_observations', 'catalog_price_observations', 'catalog_price_groups',
  'smartphone_variants', 'smartphone_performance_measurements',
  'catalog_performance_measurements',
  'pc_parts', 'pc_part_benchmarks', 'pc_part_price_observations', 'pc_builds',
  'games', 'game_platforms', 'game_requirements'
];

const protectedSql = protectedTables.map(table => `'${table}', (SELECT jsonb_build_array(count(*),
  md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' ORDER BY md5(to_jsonb(r)::text)), '')))
  FROM public.${table} r)`).join(',');
const fingerprint = `SELECT jsonb_build_object(${protectedSql})`;

const snapshotSql = `SELECT jsonb_build_object(
  'phones', (SELECT jsonb_agg(to_jsonb(s) || jsonb_build_object('id', s.id::text) ORDER BY s.id)
    FROM public.smartphones s WHERE ${phoneWithPublicSku}),
  'phoneSkus', (SELECT jsonb_agg(to_jsonb(v) || jsonb_build_object('id', v.id::text, 'smartphone_id', v.smartphone_id::text) ORDER BY v.id)
    FROM public.smartphone_variants v JOIN public.smartphones s ON s.id = v.smartphone_id WHERE ${phonePublic}),
  'models', (SELECT jsonb_agg(to_jsonb(m) || jsonb_build_object('id', m.id::text) ORDER BY m.id)
    FROM public.catalog_models m WHERE m.category_code IN ('tablet', 'laptop') AND ${modelPublic}),
  'skus', (SELECT jsonb_agg(to_jsonb(k) || jsonb_build_object('id', k.id::text, 'model_id', k.model_id::text) ORDER BY k.id)
    FROM public.catalog_skus k JOIN public.catalog_models m ON m.id = k.model_id
    WHERE m.category_code IN ('tablet', 'laptop') AND ${modelPublic} AND ${skuPublic}),
  'protected', (${fingerprint})
)`;

const phoneValidators = {
  nfc: v => typeof v === 'boolean',
  ip_rating: v => typeof v === 'string' && /^IP[0-6X][0-9X]$/.test(v),
  wired_charging_w: v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 200,
  wireless_charging_w: v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 200
};

function sourceOK(url) {
  if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/i.test(url)) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
    !['example.com', 'example.invalid'].includes(parsed.hostname);
}

const present = v => typeof v === 'string' && v.trim() !== '' && !/^(unknown|n\/a|미확인|미공개|-)$/i.test(v.trim());
const pos = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
const resOk = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n > 0);
const exactDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const relMonth = v => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const jsonLiteral = value => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function computeMetrics(data) {
  const out = {};
  // Smartphone (44 public general-channel)
  {
    const models = data.phones;
    const skus = data.phoneSkus;
    let coreComplete = 0;
    let nfcCount = 0;
    let ipCount = 0;
    let wiredCount = 0;
    let wirelessSupported = 0;
    let wirelessWCount = 0;
    for (const m of models) {
      const d = m.details_json || {};
      const ok = present(m.brand) && present(m.model_name) && present(m.domestic_model_number) &&
        exactDate(m.released_on_kr) && pos(m.weight_g) && present(m.chipset) && present(m.os) &&
        pos(m.screen_inches) && pos(m.refresh_hz) && pos(m.battery_mah) &&
        typeof m.supports_5g === 'boolean' && typeof m.wireless_charging === 'boolean' &&
        pos(d.main_camera_mp) && pos(d.front_camera_mp) && typeof d.ois === 'boolean' &&
        present(d.display_type) && resOk(d.main_resolution_px) && present(d.wifi) && present(d.bluetooth);
      if (ok) coreComplete++;
      if (typeof d.nfc === 'boolean') nfcCount++;
      if (present(d.ip_rating)) ipCount++;
      if (pos(d.wired_charging_w)) wiredCount++;
      if (m.wireless_charging === true) {
        wirelessSupported++;
        if (pos(d.wireless_charging_w)) wirelessWCount++;
      }
    }
    let filled = 0, total = 0;
    for (const k of skus) {
      for (const ok of [pos(k.storage_gb), pos(k.ram_gb), present(k.color)]) {
        total++;
        if (ok) filled++;
      }
    }
    out.smartphone = {
      public_models: models.length,
      core_complete_models: coreComplete,
      core_completeness_pct: Number(((coreComplete / models.length) * 100).toFixed(2)),
      public_skus: skus.length,
      sku_fields_filled: filled,
      sku_fields_total: total,
      sku_completeness_pct: Number(((filled / total) * 100).toFixed(2)),
      extended_specs: {
        nfc: `${nfcCount}/${models.length}`,
        ip_rating: `${ipCount}/${models.length}`,
        wired_charging_w: `${wiredCount}/${models.length}`,
        wireless_charging_w_of_supported: `${wirelessWCount}/${wirelessSupported}`
      }
    };
  }
  // Tablet & Laptop
  for (const cat of ['tablet', 'laptop']) {
    const models = data.models.filter(m => m.category_code === cat);
    const skus = data.skus.filter(k => k.category_code === cat);
    let coreComplete = 0, exactRel = 0;
    for (const m of models) {
      const s = m.specs_json || {};
      if (exactDate(m.released_on)) exactRel++;
      let ok = present(m.brand) && present(m.model_name) && present(m.model_number) &&
        pos(m.weight_g) && (exactDate(m.released_on) || relMonth(s.release_month));
      if (cat === 'tablet') {
        ok = ok && present(s.chipset) && present(s.os) && pos(s.screen_inches) && present(s.display) &&
          pos(s.refresh_hz) && (pos(s.battery_mah) || pos(s.battery_wh)) &&
          typeof s.pen_supported === 'boolean' && typeof s.keyboard_supported === 'boolean' &&
          Array.isArray(s.ports) && s.ports.length > 0;
      } else {
        ok = ok && present(s.cpu) && present(s.gpu) && present(s.os) && pos(s.screen_inches) &&
          present(s.display) && pos(s.refresh_hz) && pos(s.battery_wh) &&
          Array.isArray(s.ports) && s.ports.length > 0;
      }
      if (ok) coreComplete++;
    }
    let filled = 0, total = 0, mpnFilled = 0;
    for (const k of skus) {
      const checks = [
        pos(k.storage_gb),
        pos(k.ram_gb),
        ['wifi', 'cellular'].includes(k.connectivity),
        present(k.manufacturer_part_number)
      ];
      if (present(k.manufacturer_part_number)) mpnFilled++;
      if (cat === 'tablet') checks.push(present(k.color));
      if (cat === 'laptop') {
        const opt = k.options_json || {};
        checks.push(present(opt.cpu), present(opt.gpu), present(opt.display), present(opt.storage_type));
      }
      for (const c of checks) {
        total++;
        if (c) filled++;
      }
    }
    out[cat] = {
      public_models: models.length,
      core_complete_models: coreComplete,
      core_completeness_pct: Number(((coreComplete / models.length) * 100).toFixed(2)),
      exact_released_on: `${exactRel}/${models.length}`,
      public_skus: skus.length,
      sku_fields_filled: filled,
      sku_fields_total: total,
      sku_completeness_pct: Number(((filled / total) * 100).toFixed(2)),
      sku_mpn_filled: `${mpnFilled}/${skus.length}`
    };
  }
  return out;
}

function buildPlan(data) {
  const after = structuredClone(data);
  const changes = [];
  const seen = new Set();

  for (const entry of dataset.specs) {
    if (!Array.isArray(entry.evidence) || !entry.evidence.length || !entry.evidence.every(sourceOK)) {
      throw Error(`Invalid evidence for ${entry.category}:${entry.id}`);
    }
    if (entry.category !== 'smartphone') throw Error(`Unsupported spec category: ${entry.category}`);
    const key = `smartphones:${entry.id}`;
    if (seen.has(key)) throw Error(`Duplicate target: ${key}`);
    seen.add(key);

    const row = after.phones.find(r => r.id === String(entry.id));
    if (!row || row.domestic_model_number !== entry.modelNumber) {
      throw Error(`Smartphone mismatch: ${entry.id} (${entry.modelNumber})`);
    }
    const previousDetails = structuredClone(row.details_json || {});
    const changedFields = [];
    for (const [field, value] of Object.entries(entry.fields)) {
      if (!Object.hasOwn(phoneValidators, field) || !phoneValidators[field](value)) {
        throw Error(`Invalid smartphone field ${entry.id}:${field}`);
      }
      if (field === 'wireless_charging_w' && row.wireless_charging !== true) {
        throw Error(`Wireless charging W set on non-wireless phone ${entry.id}`);
      }
      const existing = previousDetails[field] ?? null;
      if (isDeepStrictEqual(existing, value)) continue;
      if (existing !== null) {
        throw Error(`Conflict on existing non-null field ${entry.id}:${field} (existing=${JSON.stringify(existing)})`);
      }
      row.details_json[field] = value;
      changedFields.push(field);
    }
    if (changedFields.length) {
      changes.push({
        table: 'smartphones',
        id: row.id,
        modelNumber: row.domestic_model_number,
        previousDetails,
        nextDetails: row.details_json,
        changedFields
      });
    }
  }

  for (const entry of dataset.skus) {
    if (!Array.isArray(entry.evidence) || !entry.evidence.length || !entry.evidence.every(sourceOK)) {
      throw Error(`Invalid evidence for sku:${entry.id}`);
    }
    const key = `catalog_skus:${entry.id}`;
    if (seen.has(key)) throw Error(`Duplicate SKU target: ${key}`);
    seen.add(key);

    const row = after.skus.find(k => k.id === String(entry.id));
    const model = after.models.find(m => m.id === String(entry.modelId));
    if (!row || !model || row.model_id !== model.id || model.category_code !== entry.category ||
        model.model_number !== entry.modelNumber || row.storage_gb !== entry.storageGB || row.color !== entry.color) {
      throw Error(`SKU identity mismatch: ${entry.id}`);
    }
    const previousRow = structuredClone(row);
    const changedFields = [];
    for (const [field, value] of Object.entries(entry.fields)) {
      if (field !== 'manufacturer_part_number' || typeof value !== 'string' || value.trim() !== value || !value.length || value.length > 100) {
        throw Error(`Invalid SKU field ${entry.id}:${field}`);
      }
      const existing = row[field] ?? null;
      if (existing === value) continue;
      if (existing !== null) throw Error(`Conflict on SKU ${entry.id}:${field} (existing=${existing})`);
      row[field] = value;
      changedFields.push(field);
    }
    if (changedFields.length) {
      const configKey = catalog.validateSku({
        ...row,
        id: undefined,
        model_id: Number(row.model_id)
      });
      if (configKey !== null && configKey !== row.configuration_key) {
        throw Error(`SKU configuration_key would change for ${entry.id}`);
      }
      changes.push({
        table: 'catalog_skus',
        id: row.id,
        modelNumber: model.model_number,
        previousMpn: previousRow.manufacturer_part_number ?? null,
        nextMpn: row.manufacturer_part_number,
        changedFields
      });
    }
  }

  return {
    changes,
    before: computeMetrics(data),
    after: computeMetrics(after),
    token: digest(changes)
  };
}

function buildApplySql(changes) {
  const stmts = changes.map((c, idx) => {
    if (c.table === 'smartphones') {
      return `UPDATE public.smartphones s
        SET details_json = ${jsonLiteral(c.nextDetails)}
        WHERE s.id = ${c.id}::bigint
          AND s.details_json = ${jsonLiteral(c.previousDetails)}
          AND ${phoneWithPublicSku};
        IF NOT FOUND THEN RAISE EXCEPTION 'Row changed since dry-run at patch ${idx + 1}'; END IF;`;
    }
    return `UPDATE public.catalog_skus k
      SET manufacturer_part_number = '${c.nextMpn.replaceAll("'", "''")}'
      WHERE k.id = ${c.id}::bigint
        AND k.manufacturer_part_number IS NULL
        AND ${skuPublic};
      IF NOT FOUND THEN RAISE EXCEPTION 'SKU changed since dry-run at patch ${idx + 1}'; END IF;`;
  });

  return `BEGIN ISOLATION LEVEL REPEATABLE READ;
    SET LOCAL statement_timeout = '30s';
    SET LOCAL lock_timeout = '4s';
    SET LOCAL standard_conforming_strings = on;
    DO $spec_cont$
    DECLARE protected_before jsonb;
    BEGIN
      protected_before := (${fingerprint});
      ${stmts.join('\n')}
      IF protected_before IS DISTINCT FROM (${fingerprint}) THEN
        RAISE EXCEPTION 'Protected data changed';
      END IF;
    END $spec_cont$;
    COMMIT;`;
}

function connectPsql() {
  require('../config/loadEnv')();
  const { database, username, password, options } = require('../config/database').readConfig();
  if (options.dialect !== 'postgres' || !/\.(?:pooler\.supabase\.com|supabase\.co)\.?$/i.test(options.host) ||
      options.dialectOptions.ssl.rejectUnauthorized !== true) {
    throw Error('Verified Supabase TLS is required');
  }
  const caPath = resolve(__dirname, '../certs/prod-ca-2021.crt');
  return sql => {
    const res = spawnSync(process.env.CATALOG_PSQL_BIN || 'psql', [
      '--no-psqlrc', '--no-password', '--quiet', '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1'
    ], {
      input: sql,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: 45_000,
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        LANG: 'C.UTF-8',
        PGHOST: options.host,
        PGPORT: String(options.port),
        PGDATABASE: database,
        PGUSER: username,
        PGPASSWORD: password,
        PGSSLMODE: 'verify-full',
        PGSSLROOTCERT: caPath,
        PGCONNECT_TIMEOUT: '10'
      }
    });
    if (res.status !== 0) {
      throw Error((res.stderr || '').trim() || 'PostgreSQL command failed');
    }
    return res.stdout.trim();
  };
}

function readSnapshot(run) {
  return JSON.parse(run(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    SET LOCAL statement_timeout = '25s';
    ${snapshotSql};
    COMMIT;`));
}

function main() {
  const [arg = '--dry-run', extra] = process.argv.slice(2);
  if (extra || (arg !== '--dry-run' && !/^--apply=[a-f0-9]{64}$/.test(arg))) {
    throw Error('Use --dry-run or --apply=<dry-run token>');
  }
  const run = connectPsql();
  const beforeData = readSnapshot(run);
  const plan = buildPlan(beforeData);
  const apply = arg.startsWith('--apply=');
  if (apply && arg.slice(8) !== plan.token) {
    throw Error('Dry-run token mismatch (DB state changed)');
  }

  const updatesByTable = {};
  let fieldUpdates = 0;
  for (const c of plan.changes) {
    updatesByTable[c.table] = (updatesByTable[c.table] || 0) + 1;
    fieldUpdates += c.changedFields.length;
  }

  const report = {
    mode: apply ? 'apply' : 'dry-run',
    validationErrors: 0,
    planToken: plan.token,
    plannedUpdates: plan.changes.length,
    plannedInserts: 0,
    updatesByTable,
    fieldUpdates,
    before: plan.before,
    expectedAfter: plan.after,
    targets: plan.changes.map(c => ({ table: c.table, id: c.id, modelNumber: c.modelNumber, fields: c.changedFields }))
  };

  if (!apply || plan.changes.length === 0) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  run(buildApplySql(plan.changes));
  const afterData = readSnapshot(run);
  const protectedChanged = protectedTables.filter(t => !isDeepStrictEqual(beforeData.protected[t], afterData.protected[t]));
  const rerunPlan = buildPlan(afterData);

  console.log(JSON.stringify({
    ...report,
    actualUpdates: plan.changes.length,
    actualInserts: 0,
    actualAfter: computeMetrics(afterData),
    protectedTablesVerified: protectedTables.length,
    protectedTablesChanged: protectedChanged,
    replayPendingUpdates: rerunPlan.changes.length
  }, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
