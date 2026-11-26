'use strict';

/**
 * 기기로움 — 기기 비교(/compare) 상세 스펙 데이터 완성 보강 스크립트
 *
 * 보호 원칙:
 * - 기본 실행은 --dry-run (READ ONLY 트랜잭션, 공용 Supabase 쓰기 0건).
 * - 실제 DB 반영은 --apply=<dry-run SHA-256 토큰> 명시 시에만 단일 REPEATABLE READ 트랜잭션으로 실행.
 * - 누락(null) 필드 보강만 허용(기존 정상 값과 충돌 시 즉시 중단).
 * - catalog-validation.js 전체 행 검증 통과 필수.
 * - PC-FIT, 가격, 사용자, 벤치마크, SKU 등 19개 보호 테이블 행 수·MD5 지문을 트랜잭션 전후 검증.
 */

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');

const dataset = require('../data/compare-detail-specs-2026-11-26.json');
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
  'smartphone_variants', 'catalog_skus',
  'smartphone_performance_measurements', 'catalog_performance_measurements',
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
  'models', (SELECT jsonb_agg(to_jsonb(m) || jsonb_build_object('id', m.id::text) ORDER BY m.id)
    FROM public.catalog_models m WHERE ${modelPublic}),
  'skus', (SELECT jsonb_agg(to_jsonb(k) || jsonb_build_object('id', k.id::text, 'model_id', k.model_id::text) ORDER BY k.id)
    FROM public.catalog_skus k JOIN public.catalog_models m ON m.id = k.model_id
    WHERE ${modelPublic} AND ${skuPublic}),
  'protected', (${fingerprint})
)`;

const phoneValidators = {
  os_at_launch: value => typeof value === 'string' && /^(Android|iOS) \d+(\.\d+)?$/.test(value),
  os_update_generations: value => Number.isInteger(value) && value >= 1 && value <= 15,
  security_update_years: value => Number.isInteger(value) && value >= 1 && value <= 15,
  brightness_nits: value => Number.isInteger(value) && value >= 100 && value <= 10000,
  brightness_mode: value => ['HBM', 'peak', 'outdoor peak', 'HDR peak'].includes(value),
  cover_refresh_hz: value => Number.isInteger(value) && value >= 30 && value <= 240,
  cover_resolution_px: value => Array.isArray(value) && value.length === 2 &&
    value.every(px => Number.isInteger(px) && px >= 200 && px <= 6000),
  inner_front_camera_mp: value => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 200,
  reverse_wireless: value => typeof value === 'boolean'
};

function sourceOK(url) {
  if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/i.test(url)) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
    !['example.com', 'example.invalid'].includes(parsed.hostname);
}

const jsonLiteral = value => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function readEnvFile(path) {
  const fs = require('node:fs');
  const out = {};
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function buildPsqlEnv() {
  const backendDir = resolve(__dirname, '..');
  const envFromFile = readEnvFile(resolve(backendDir, '.env'));
  const merged = { ...envFromFile, ...process.env };
  const certPath = resolve(backendDir, 'certs', 'prod-ca-2021.crt');
  const host = merged.DB_HOST;
  const port = merged.DB_PORT || '5432';
  const database = merged.DB_NAME || 'postgres';
  const user = merged.DB_USER;
  const password = merged.DB_PASSWORD;
  if (!host || !user || !password) throw new Error('Missing DB connection env vars');
  return {
    env: {
      ...process.env,
      PGHOST: host,
      PGPORT: String(port),
      PGDATABASE: database,
      PGUSER: user,
      PGPASSWORD: password,
      PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: certPath
    },
    target: { host, port: String(port), database }
  };
}

function runPsql(sql, psqlEnv) {
  const res = spawnSync('psql', ['-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-X'], {
    input: sql,
    encoding: 'utf8',
    env: psqlEnv,
    maxBuffer: 50 * 1024 * 1024
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`psql failed (${res.status}): ${res.stderr || res.stdout}`);
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}

function buildPlan(state) {
  const changes = [];
  const seen = new Set();
  const track = key => {
    if (seen.has(key)) throw new Error(`Duplicate dataset item: ${key}`);
    seen.add(key);
  };

  for (const entry of dataset.specs || []) {
    if (!Array.isArray(entry.evidence) || !entry.evidence.length || !entry.evidence.every(sourceOK)) {
      throw new Error(`Invalid evidence URL for ${entry.category}:${entry.id}`);
    }
    const isPhone = entry.category === 'smartphone';
    const row = (isPhone ? state.phones : state.models)
      .find(r => r.id === entry.id && (isPhone || r.category_code === entry.category));
    if (!row) throw new Error(`Model not found in public dataset: ${entry.category}:${entry.id}`);
    const modelNo = isPhone ? row.domestic_model_number : row.model_number;
    if (modelNo !== entry.modelNumber) {
      throw new Error(`Model number mismatch for ${entry.id}: expected ${entry.modelNumber}, got ${modelNo}`);
    }

    const table = isPhone ? 'smartphones' : 'catalog_models';
    const jsonCol = isPhone ? 'details_json' : 'specs_json';
    track(`${table}:${row.id}`);

    const validator = isPhone ? phoneValidators : catalog.specs[entry.category];
    const currentJson = row[jsonCol] || {};
    const changed = {};
    for (const [field, value] of Object.entries(entry.fields || {})) {
      if (!Object.hasOwn(validator, field) || !validator[field](value)) {
        throw new Error(`Invalid field value ${entry.category}:${entry.id}.${field}=${JSON.stringify(value)}`);
      }
      if (isDeepStrictEqual(currentJson[field], value)) continue;
      if (currentJson[field] !== null && currentJson[field] !== undefined) {
        throw new Error(`Conflict on non-null field ${table}:${row.id}.${field} (existing=${JSON.stringify(currentJson[field])}, new=${JSON.stringify(value)})`);
      }
      changed[field] = value;
    }

    if (Object.keys(changed).length > 0) {
      const nextJson = { ...currentJson, ...changed };
      if (!isPhone) {
        catalog.validateModel({ ...row, [jsonCol]: nextJson });
      }
      changes.push({
        table,
        category: entry.category,
        id: row.id,
        modelName: row.model_name,
        modelNumber: modelNo,
        jsonCol,
        changedFields: Object.keys(changed),
        changedValues: changed,
        nextJson
      });
    }
  }

  const keyed = changes.map(c => [c.table, c.id, c.changedValues]);
  return { changes, token: digest(keyed) };
}

function summarize(state, plan) {
  const fieldCounts = {};
  const byCategory = {};
  for (const c of plan.changes) {
    byCategory[c.category] = (byCategory[c.category] || 0) + 1;
    for (const f of c.changedFields) {
      const k = `${c.category}.${f}`;
      fieldCounts[k] = (fieldCounts[k] || 0) + 1;
    }
  }
  return {
    plannedUpdates: plan.changes.length,
    plannedFieldsTotal: plan.changes.reduce((sum, c) => sum + c.changedFields.length, 0),
    updatesByCategory: byCategory,
    fieldCounts,
    token: plan.token
  };
}

function main() {
  const applyArg = process.argv.find(a => a.startsWith('--apply='));
  const applyToken = applyArg ? applyArg.slice('--apply='.length) : null;
  const { env: psqlEnv, target } = buildPsqlEnv();

  const before = runPsql(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
${snapshotSql};
COMMIT;`, psqlEnv);

  const plan = buildPlan(before);
  const summary = summarize(before, plan);

  if (!applyToken) {
    console.log(JSON.stringify({
      mode: 'dry-run',
      target,
      datasetVersion: dataset.datasetVersion,
      publicCounts: {
        smartphones: before.phones.length,
        catalogModels: before.models.length,
        catalogSkus: before.skus.length
      },
      ...summary,
      protectedTablesCount: protectedTables.length
    }, null, 2));
    return;
  }

  if (applyToken !== plan.token) {
    throw new Error(`Apply token mismatch: expected ${plan.token}, got ${applyToken}`);
  }
  if (plan.changes.length === 0) {
    console.log(JSON.stringify({ mode: 'apply-noop', target, plannedUpdates: 0, token: plan.token }, null, 2));
    return;
  }

  const updateStmts = plan.changes.map(c =>
    `UPDATE public.${c.table} SET ${c.jsonCol} = ${jsonLiteral(c.nextJson)} WHERE id = ${c.id};`
  ).join('\n');

  const after = runPsql(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;
${updateStmts}
${snapshotSql};
COMMIT;`, psqlEnv);

  const md5Mismatches = [];
  for (const t of protectedTables) {
    if (!isDeepStrictEqual(before.protected[t], after.protected[t])) {
      md5Mismatches.push({ table: t, before: before.protected[t], after: after.protected[t] });
    }
  }
  if (md5Mismatches.length > 0) {
    throw new Error(`Protected table fingerprint changed: ${JSON.stringify(md5Mismatches)}`);
  }

  // Re-validate all catalog models after apply
  for (const m of after.models) {
    catalog.validateModel(m);
  }
  const postPlan = buildPlan(after);

  console.log(JSON.stringify({
    mode: 'applied',
    target,
    datasetVersion: dataset.datasetVersion,
    appliedUpdates: plan.changes.length,
    appliedFieldsTotal: summary.plannedFieldsTotal,
    updatesByCategory: summary.updatesByCategory,
    fieldCounts: summary.fieldCounts,
    postApplyPlannedUpdates: postPlan.changes.length,
    protectedTablesVerified: `${protectedTables.length}/${protectedTables.length} MD5 MATCH`,
    catalogValidationAllModels: `${after.models.length}/${after.models.length} PASS`
  }, null, 2));
}

main();
