'use strict';

/**
 * 기기로움 — 최종 감사 저위험 데이터 정합성 오류 정정 스크립트
 *
 * 보호 원칙:
 * - 기본 실행은 --dry-run (READ ONLY 트랜잭션, 공용 Supabase 쓰기 0건).
 * - 실제 DB 반영은 --apply=<dry-run SHA-256 토큰> 명시 시에만 단일 REPEATABLE READ 트랜잭션으로 실행.
 * - expected(기존값) 정확 일치 시에만 정정 허용, 이미 정정 완료 시 자동 스킵(멱등).
 * - catalog-validation.js 전체 공개 모델·SKU 검증 및 product-image-resolver.js 이미지 회귀 검증 포함.
 * - 19개 보호 테이블(사용자·가격·SKU·성능·PC-FIT·게임) 행 수·MD5 지문을 트랜잭션 전후 검증.
 */

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const fs = require('node:fs');

const dataset = require('../data/integrity-fixes-2026-11-26.json');
const catalog = require('../services/catalog-validation');
const { resolveProductImages } = require('../services/product-image-resolver');

const modelPublic = "m.publication_status = 'public' AND m.verification_status = 'verified' AND m.is_test IS FALSE";
const skuPublic = "k.publication_status = 'public' AND k.verification_status = 'verified'";

const protectedTables = [
  'smartphones', 'smartphone_variants', 'catalog_skus',
  'users', 'profiles', 'sessions', 'owned_devices', 'recommendations',
  'price_observations', 'catalog_price_observations', 'catalog_price_groups',
  'smartphone_performance_measurements', 'catalog_performance_measurements',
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
  'protected', (${fingerprint})
)`;

function sourceOK(url) {
  if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/i.test(url)) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
    !['example.com', 'example.invalid'].includes(parsed.hostname);
}

const sqlText = value => `'${String(value).replaceAll("'", "''")}'`;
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
  const changes = [];
  const imageChecks = [];

  for (const entry of dataset.modelUpdates || []) {
    if (!Array.isArray(entry.evidence) || !entry.evidence.length || !entry.evidence.every(sourceOK)) {
      throw new Error(`Invalid evidence URL for model ${entry.id}`);
    }
    const row = state.models.find(m => m.id === entry.id && m.category_code === entry.category);
    if (!row) throw new Error(`Public model not found: ${entry.category}:${entry.id}`);

    if (entry.column === 'model_number') {
      if (row.model_number === entry.value) continue;
      if (row.model_number !== entry.expected) {
        throw new Error(`Conflict on model ${entry.id}.model_number: expected ${entry.expected}, got ${row.model_number}`);
      }
      const nextRow = { ...row, model_number: entry.value };
      catalog.validateModel(nextRow);

      // Verify product image resolution does NOT regress after model_number correction
      const skus = state.skus.filter(k => k.model_id === row.id);
      for (const s of skus) {
        const imgBefore = resolveProductImages({
          category: row.category_code, brand: row.brand, model_number: row.model_number, model_name: row.model_name, color: s.color
        });
        const imgAfter = resolveProductImages({
          category: row.category_code, brand: row.brand, model_number: entry.value, model_name: row.model_name, color: s.color
        });
        if (!isDeepStrictEqual(imgBefore, imgAfter)) {
          throw new Error(`Image resolution regression for model ${row.id} sku ${s.id}: before=${JSON.stringify(imgBefore)} after=${JSON.stringify(imgAfter)}`);
        }
        imageChecks.push({ modelId: row.id, skuId: s.id, image_url: imgAfter.image_url, variant_image_url: imgAfter.variant_image_url });
      }

      changes.push({
        id: row.id,
        category: row.category_code,
        modelName: row.model_name,
        column: 'model_number',
        field: 'model_number',
        before: row.model_number,
        after: entry.value,
        sql: `UPDATE public.catalog_models SET model_number = ${sqlText(entry.value)} WHERE id = ${row.id};`
      });
    } else if (entry.column === 'specs_json' && entry.specField) {
      const currentSpecs = row.specs_json || {};
      const curVal = currentSpecs[entry.specField];
      if (isDeepStrictEqual(curVal, entry.value)) continue;
      if (!isDeepStrictEqual(curVal, entry.expected)) {
        throw new Error(`Conflict on model ${entry.id}.specs_json.${entry.specField}: expected ${JSON.stringify(entry.expected)}, got ${JSON.stringify(curVal)}`);
      }
      const nextSpecs = { ...currentSpecs, [entry.specField]: entry.value };
      catalog.validateModel({ ...row, specs_json: nextSpecs });
      changes.push({
        id: row.id,
        category: row.category_code,
        modelName: row.model_name,
        column: 'specs_json',
        field: `specs_json.${entry.specField}`,
        before: curVal,
        after: entry.value,
        sql: `UPDATE public.catalog_models SET specs_json = ${jsonLiteral(nextSpecs)} WHERE id = ${row.id};`
      });
    } else {
      throw new Error(`Unsupported update spec on model ${entry.id}`);
    }
  }

  const keyed = changes.map(c => [c.id, c.field, c.before, c.after]);
  return { changes, imageChecks, token: digest(keyed) };
}

function main() {
  const applyArg = process.argv.find(a => a.startsWith('--apply='));
  const applyToken = applyArg ? applyArg.slice('--apply='.length) : null;
  const { env: psqlEnv, target } = buildPsqlEnv();

  const before = runPsql(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
${snapshotSql};
COMMIT;`, psqlEnv);

  const plan = buildPlan(before);

  if (!applyToken) {
    console.log(JSON.stringify({
      mode: 'dry-run',
      target,
      datasetVersion: dataset.datasetVersion,
      plannedUpdates: plan.changes.length,
      plannedFields: plan.changes.map(c => ({ id: c.id, modelName: c.modelName, field: c.field, before: c.before, after: c.after })),
      imageRegressionChecks: plan.imageChecks,
      protectedTablesCount: protectedTables.length,
      token: plan.token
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

  const updateSql = plan.changes.map(c => c.sql).join('\n');
  const after = runPsql(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;
${updateSql}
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

  for (const m of after.models) catalog.validateModel(m);
  for (const k of after.skus) catalog.validateSku(k);
  const postPlan = buildPlan(after);

  console.log(JSON.stringify({
    mode: 'applied',
    target,
    datasetVersion: dataset.datasetVersion,
    appliedUpdates: plan.changes.length,
    appliedFields: plan.changes.map(c => ({ id: c.id, modelName: c.modelName, field: c.field, before: c.before, after: c.after })),
    imageRegressionChecks: plan.imageChecks,
    postApplyPlannedUpdates: postPlan.changes.length,
    protectedTablesVerified: `${protectedTables.length}/${protectedTables.length} MD5 MATCH`,
    catalogValidation: {
      modelsPass: `${after.models.length}/${after.models.length}`,
      skusPass: `${after.skus.length}/${after.skus.length}`
    }
  }, null, 2));
}

main();
