'use strict';

/**
 * 기기로움 — 외부 전문 자료 기반 비공표 스펙 및 완제품 실측 성능 보강 스크립트
 *
 * 보호 원칙:
 * - 기본 실행은 --dry-run (READ ONLY 트랜잭션, 공용 Supabase 쓰기 0건).
 * - 실제 DB 반영은 --apply=<dry-run SHA-256 토큰> 명시 시에만 단일 REPEATABLE READ 트랜잭션으로 실행.
 * - 누락(null) 스펙 보강만 허용(기존 정상 값과 충돌 시 즉시 중단).
 * - 성능 측정은 catalog-performance.js normalizeMeasurement 검증 + observation_key 중복 스킵 + verified만 INSERT.
 * - 보호 테이블 18개(smartphones, smartphone_variants, catalog_skus, smartphone_performance_measurements,
 *   사용자 5, 가격 3, PC-FIT·게임 7) 행 수·MD5 지문을 트랜잭션 전후 검증.
 */

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const fs = require('node:fs');
const Module = require('node:module');

// Load catalog-performance without triggering slow iCloud sequelize load
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === 'sequelize') return { Op: {}, QueryTypes: { SELECT: 'SELECT' } };
  return origLoad.apply(this, arguments);
};

const dataset = require('../data/external-verified-specs-2026-11-26.json');
const catalog = require('../services/catalog-validation');
const catalogPerf = require('../services/catalog-performance');

const modelPublic = "m.publication_status = 'public' AND m.verification_status = 'verified' AND m.is_test IS FALSE";
const skuPublic = "k.publication_status = 'public' AND k.verification_status = 'verified'";

const protectedTables = [
  'smartphones', 'smartphone_variants', 'catalog_skus',
  'smartphone_performance_measurements',
  'users', 'profiles', 'sessions', 'owned_devices', 'recommendations',
  'price_observations', 'catalog_price_observations', 'catalog_price_groups',
  'pc_parts', 'pc_part_benchmarks', 'pc_part_price_observations', 'pc_builds',
  'games', 'game_platforms', 'game_requirements'
];

const protectedSql = protectedTables.map(table => `'${table}', (SELECT jsonb_build_array(count(*),
  md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' ORDER BY md5(to_jsonb(r)::text)), '')))
  FROM public.${table} r)`).join(',');
const fingerprint = `SELECT jsonb_build_object(${protectedSql})`;

const snapshotSql = `SELECT jsonb_build_object(
  'models', (SELECT jsonb_agg(to_jsonb(m) || jsonb_build_object('id', m.id::text) ORDER BY m.id)
    FROM public.catalog_models m WHERE ${modelPublic}),
  'skus', (SELECT jsonb_agg(to_jsonb(k) || jsonb_build_object('id', k.id::text, 'model_id', k.model_id::text) ORDER BY k.id)
    FROM public.catalog_skus k JOIN public.catalog_models m ON m.id = k.model_id
    WHERE ${modelPublic} AND ${skuPublic}),
  'obsKeys', (SELECT coalesce(jsonb_agg(observation_key), '[]'::jsonb) FROM public.catalog_performance_measurements),
  'existingPerfCount', (SELECT count(*) FROM public.catalog_performance_measurements),
  'protected', (${fingerprint})
)`;

function sourceOK(url) {
  if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/i.test(url)) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
    !['example.com', 'example.invalid'].includes(parsed.hostname);
}

const sqlText = value => value == null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`;
const jsonLiteral = value => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function readEnvFile(path) {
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
  const merged = { ...readEnvFile(resolve(backendDir, '.env')), ...process.env };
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
  const specChanges = [];
  const perfInserts = [];
  const obsSet = new Set(state.obsKeys || []);
  const seen = new Set();
  const track = k => {
    if (seen.has(k)) throw new Error(`Duplicate dataset entry: ${k}`);
    seen.add(k);
  };

  for (const entry of dataset.specs || []) {
    if (!Array.isArray(entry.evidence) || !entry.evidence.length || !entry.evidence.every(sourceOK)) {
      throw new Error(`Invalid evidence URL for ${entry.category}:${entry.id}`);
    }
    const row = state.models.find(m => m.id === entry.id && m.category_code === entry.category);
    if (!row) throw new Error(`Public model not found: ${entry.category}:${entry.id}`);
    if (row.model_number !== entry.modelNumber) {
      throw new Error(`Model number mismatch for ${entry.id}: expected ${entry.modelNumber}, got ${row.model_number}`);
    }
    track(`model:${row.id}`);
    const validator = catalog.specs[entry.category];
    const current = row.specs_json || {};
    const changed = {};
    for (const [field, value] of Object.entries(entry.fields || {})) {
      if (!Object.hasOwn(validator, field) || !validator[field](value)) {
        throw new Error(`Invalid field value ${entry.category}:${entry.id}.${field}=${JSON.stringify(value)}`);
      }
      if (isDeepStrictEqual(current[field], value)) continue;
      if (current[field] !== null && current[field] !== undefined) {
        throw new Error(`Conflict on existing field ${entry.id}.${field}: existing=${JSON.stringify(current[field])}`);
      }
      changed[field] = value;
    }
    if (Object.keys(changed).length > 0) {
      const nextSpecs = { ...current, ...changed };
      catalog.validateModel({ ...row, specs_json: nextSpecs });
      specChanges.push({
        id: row.id,
        category: entry.category,
        modelName: row.model_name,
        changedFields: Object.keys(changed),
        changedValues: changed,
        nextSpecs,
        sql: `UPDATE public.catalog_models SET specs_json = ${jsonLiteral(nextSpecs)} WHERE id = ${row.id};`
      });
    }
  }

  for (const input of dataset.measurements || []) {
    if (!Array.isArray(input.evidence) || !input.evidence.length || !input.evidence.every(sourceOK)) {
      throw new Error(`Invalid measurement evidence for ${input.model_id}`);
    }
    if (input.verification_status !== 'verified' || !input.evidence.includes(input.source_url)) {
      throw new Error(`Measurement requires verified status & matching evidence URL for ${input.model_id}`);
    }
    const row = state.models.find(m => m.id === input.model_id && m.category_code === input.category_code);
    if (!row || row.model_number !== input.model_number) {
      throw new Error(`Measurement model mismatch for ${input.model_id}`);
    }
    const rec = catalogPerf.normalizeMeasurement(input, new Date('2026-11-26T12:00:00Z'));
    track(`perf:${rec.observation_key}`);
    if (!obsSet.has(rec.observation_key)) {
      perfInserts.push({
        modelName: row.model_name,
        rec,
        sql: `INSERT INTO public.catalog_performance_measurements (
          category_code, model_id, sku_id, metric, unit, measured_value,
          evidence_kind, graphics_api, method_name, method_version,
          test_conditions, device_settings, source_name, source_url,
          measured_on, checked_on, verification_status, protocol_key, observation_key
        ) VALUES (
          ${sqlText(rec.category_code)}, ${rec.model_id}, ${rec.sku_id == null ? 'NULL' : rec.sku_id},
          ${sqlText(rec.metric)}, ${sqlText(rec.unit)}, ${rec.measured_value},
          ${sqlText(rec.evidence_kind)}, ${sqlText(rec.graphics_api)}, ${sqlText(rec.method_name)},
          ${sqlText(rec.method_version)}, ${sqlText(rec.test_conditions)}, ${sqlText(rec.device_settings)},
          ${sqlText(rec.source_name)}, ${sqlText(rec.source_url)}, ${sqlText(rec.measured_on)},
          ${sqlText(rec.checked_on)}, ${sqlText(rec.verification_status)}, ${sqlText(rec.protocol_key)},
          ${sqlText(rec.observation_key)}
        );`
      });
    }
  }

  const keyed = [
    ...specChanges.map(c => ['spec', c.id, c.changedValues]),
    ...perfInserts.map(p => ['perf', p.rec.observation_key, p.rec.measured_value])
  ];
  return { specChanges, perfInserts, token: digest(keyed) };
}

function summarize(plan) {
  const fieldCounts = {};
  for (const c of plan.specChanges) {
    for (const f of c.changedFields) {
      const k = `${c.category}.${f}`;
      fieldCounts[k] = (fieldCounts[k] || 0) + 1;
    }
  }
  return {
    plannedSpecUpdates: plan.specChanges.length,
    plannedPerfInserts: plan.perfInserts.length,
    fieldCounts,
    perfTargets: plan.perfInserts.map(p => ({
      model_id: p.rec.model_id,
      modelName: p.modelName,
      metric: p.rec.metric,
      measured_value: p.rec.measured_value,
      protocol_key: p.rec.protocol_key.slice(0, 12),
      source_url: p.rec.source_url
    })),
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
  const summary = summarize(plan);

  if (!applyToken) {
    console.log(JSON.stringify({
      mode: 'dry-run',
      target,
      datasetVersion: dataset.datasetVersion,
      existingPerfCount: before.existingPerfCount,
      ...summary,
      protectedTablesCount: protectedTables.length
    }, null, 2));
    return;
  }

  if (applyToken !== plan.token) {
    throw new Error(`Apply token mismatch: expected ${plan.token}, got ${applyToken}`);
  }
  if (plan.specChanges.length === 0 && plan.perfInserts.length === 0) {
    console.log(JSON.stringify({ mode: 'apply-noop', target, plannedSpecUpdates: 0, plannedPerfInserts: 0, token: plan.token }, null, 2));
    return;
  }

  const stmts = [
    ...plan.specChanges.map(c => c.sql),
    ...plan.perfInserts.map(p => p.sql)
  ].join('\n');

  const after = runPsql(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;
${stmts}
${snapshotSql};
COMMIT;`, psqlEnv);

  const mismatches = [];
  for (const t of protectedTables) {
    if (!isDeepStrictEqual(before.protected[t], after.protected[t])) {
      mismatches.push({ table: t, before: before.protected[t], after: after.protected[t] });
    }
  }
  if (mismatches.length > 0) {
    throw new Error(`Protected table fingerprint changed: ${JSON.stringify(mismatches)}`);
  }
  if (after.existingPerfCount !== before.existingPerfCount + plan.perfInserts.length) {
    throw new Error(`Unexpected perf row count delta: before=${before.existingPerfCount}, after=${after.existingPerfCount}`);
  }

  for (const m of after.models) catalog.validateModel(m);
  for (const k of after.skus) catalog.validateSku(k);
  const postPlan = buildPlan(after);

  console.log(JSON.stringify({
    mode: 'applied',
    target,
    datasetVersion: dataset.datasetVersion,
    appliedSpecUpdates: plan.specChanges.length,
    appliedPerfInserts: plan.perfInserts.length,
    fieldCounts: summary.fieldCounts,
    perfCountBefore: before.existingPerfCount,
    perfCountAfter: after.existingPerfCount,
    postApplyPlannedSpecUpdates: postPlan.specChanges.length,
    postApplyPlannedPerfInserts: postPlan.perfInserts.length,
    protectedTablesVerified: `${protectedTables.length}/${protectedTables.length} MD5 MATCH`,
    catalogValidation: {
      modelsPass: `${after.models.length}/${after.models.length}`,
      skusPass: `${after.skus.length}/${after.skus.length}`
    }
  }, null, 2));
}

main();
