'use strict';

const { createHash } = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const { QueryTypes, Transaction } = require('sequelize');
const connection = require('../db/connection');
const catalog = require('../services/catalog-validation');
const phonePerf = require('../services/smartphone-performance');
const commonPerf = require('../services/catalog-performance');
const { sql: salesChannel } = require('../services/smartphone-sales-channel');

const publicCatalog = "m.publication_status='public' AND m.verification_status='verified' AND m.is_test IS FALSE";
const publicPhone = `s.brand IN ('apple','samsung') AND s.verified IS TRUE AND s.is_test IS FALSE AND s.review_status IN ('legacy','approved')
  AND v.verified IS TRUE AND v.review_status IN ('legacy','approved') AND ${salesChannel('s', true, true)}`;
const protectedTables = [
  'price_observations', 'catalog_price_observations', 'catalog_price_groups', 'users', 'profiles',
  'sessions', 'owned_devices', 'recommendations', 'pc_parts', 'pc_part_benchmarks',
  'pc_part_price_observations', 'pc_builds'
];
const phoneSpecs = {
  wifi: v => /^(5|6|6E|7)$/.test(v) && typeof v === 'string',
  bluetooth: v => typeof v === 'string' && /^[456](\.\d)?$/.test(v),
  nfc: v => typeof v === 'boolean',
  ip_rating: v => typeof v === 'string' && /^IP[0-6X][0-9X]$/.test(v),
  wired_charging_w: chargeW,
  wireless_charging_w: chargeW
};

const comparePhoneSpecs = {
  ...phoneSpecs,
  os_at_launch: value => typeof value === 'string' && /^(Android|iOS) \d+(\.\d+)?$/.test(value),
  os_update_generations: value => Number.isInteger(value) && value >= 1 && value <= 15,
  security_update_years: value => Number.isInteger(value) && value >= 1 && value <= 15,
  brightness_nits: value => Number.isInteger(value) && value >= 100 && value <= 10000,
  brightness_mode: value => ['HBM', 'peak', 'outdoor peak', 'HDR peak'].includes(value),
  cover_refresh_hz: value => Number.isInteger(value) && value >= 30 && value <= 240,
  cover_resolution_px: value => Array.isArray(value) && value.length === 2 &&
    value.every(pixels => Number.isInteger(pixels) && pixels >= 200 && pixels <= 6000),
  reverse_wireless: value => typeof value === 'boolean'
};

function chargeW(value) { return typeof value === 'number' && value > 0 && value <= 200; }
function sourceOK(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password &&
    !['example.com', 'example.invalid'].includes(url.hostname);
}
function verifySources(entry) {
  if (!Array.isArray(entry.evidence) || !entry.evidence.length || !entry.evidence.every(sourceOK)) {
    throw Error('Invalid evidence');
  }
}
function normalizePatch(row, fields, expected = {}) {
  const changed = {};
  for (const [key, value] of Object.entries(fields)) {
    if (equal(row[key], value)) continue;
    if (!equal(row[key] ?? null, expected[key] ?? null)) throw Error('Conflicting existing field: ' + key);
    changed[key] = value;
  }
  return changed;
}

async function snapshot(db, transaction) {
  const query = sql => db.query(sql, { transaction, type: QueryTypes.SELECT });
  const [rows] = await query(`SELECT jsonb_build_object(
    'phones',(SELECT jsonb_agg(to_jsonb(s)||jsonb_build_object('id',s.id::text)) FROM smartphones s WHERE EXISTS (
      SELECT 1 FROM smartphone_variants v WHERE v.smartphone_id=s.id AND ${publicPhone})),
    'phoneSkus',(SELECT jsonb_agg(to_jsonb(v)||jsonb_build_object('id',v.id::text,'smartphone_id',v.smartphone_id::text))
      FROM smartphone_variants v JOIN smartphones s ON s.id=v.smartphone_id WHERE ${publicPhone}),
    'models',(SELECT jsonb_agg(to_jsonb(m)||jsonb_build_object('id',m.id::text)) FROM catalog_models m WHERE ${publicCatalog}),
    'skus',(SELECT jsonb_agg(to_jsonb(k)||jsonb_build_object('id',k.id::text,'model_id',k.model_id::text))
      FROM catalog_skus k JOIN catalog_models m ON m.id=k.model_id
      WHERE ${publicCatalog} AND k.publication_status='public' AND k.verification_status='verified')
  ) AS data`);
  const phoneObs = await query('SELECT observation_key FROM smartphone_performance_measurements');
  const otherObs = await query('SELECT observation_key FROM catalog_performance_measurements');
  return { ...rows.data, phoneObs: new Set(phoneObs.map(r => r.observation_key)), otherObs: new Set(otherObs.map(r => r.observation_key)) };
}

function buildPlan(state, dataset, phoneValidator) {
  const changes = [];
  const seen = new Set();
  const track = key => {
    if (seen.has(key)) throw Error('Duplicate dataset item: ' + key);
    seen.add(key);
  };
  for (const entry of dataset.specs) {
    verifySources(entry);
    const phone = entry.category === 'smartphone';
    const row = (phone ? state.phones : state.models).find(r => r.id === entry.id && (phone || r.category_code === entry.category));
    if (!row || (row.domestic_model_number ?? row.model_number) !== entry.modelNumber) throw Error('Model mismatch: ' + entry.id);
    const table = phone ? 'smartphones' : 'catalog_models';
    const key = phone ? 'details_json' : 'specs_json';
    track(table + ':' + row.id);
    const validator = phone ? phoneValidator : catalog.specs[entry.category];
    for (const [field, value] of Object.entries(entry.fields)) {
      if (!Object.hasOwn(validator, field) || !validator[field](value)) throw Error('Invalid model field: ' + entry.id + ':' + field);
    }
    const fields = normalizePatch(row[key], entry.fields, entry.expected);
    if (Object.keys(fields).length) {
      const next = { ...row[key], ...fields };
      if (!phone) catalog.validateModel({ ...row, [key]: next });
      changes.push({ table, row, values: { [key]: next }, fields: Object.keys(fields) });
    }
  }

  for (const entry of dataset.skus) {
    verifySources(entry);
    const phone = entry.category === 'smartphone';
    const row = (phone ? state.phoneSkus : state.skus).find(r => r.id === entry.id);
    const model = (phone ? state.phones : state.models).find(r => r.id === (row?.smartphone_id ?? row?.model_id));
    if (!row || model?.id !== entry.modelId || (model.domestic_model_number ?? model.model_number) !== entry.modelNumber ||
        (!phone && model.category_code !== entry.category) || row.storage_gb !== entry.storageGB ||
        row.color !== entry.color) throw Error('SKU mismatch: ' + entry.id);
    const table = phone ? 'smartphone_variants' : 'catalog_skus';
    track(table + ':' + row.id);
    for (const [key, v] of Object.entries(entry.fields)) {
      if (!(key === 'ram_gb' && Number.isInteger(v) && v > 0 && v <= 256) &&
          !(!phone && key === 'manufacturer_part_number' && typeof v === 'string' && v.trim() === v && v.length > 0)) {
        throw Error('Invalid SKU field: ' + entry.id);
      }
    }
    const values = normalizePatch(row, entry.fields);
    if (!phone) {
      const config = catalog.validateSku({ ...row, ...values });
      if (config !== null && config !== row.configuration_key) throw Error('Price group key would change: ' + entry.id);
    }
    if (Object.keys(values).length) changes.push({ table, row, values, fields: Object.keys(values) });
  }

  const observations = [];
  for (const input of dataset.measurements) {
    verifySources(input);
    if (input.verification_status !== 'verified' || !input.evidence.includes(input.source_url)) {
      throw Error('Measurement requires verified source');
    }
    const phone = input.category_code === 'smartphone';
    const row = (phone ? state.phones : state.models).find(r => r.id === (input.smartphone_id ?? input.model_id));
    if (!row || (row.domestic_model_number ?? row.model_number) !== input.model_number ||
        (!phone && row.category_code !== input.category_code)) throw Error('Measurement model mismatch');
    const skuId = input.variant_id ?? input.sku_id;
    if (skuId && !(phone ? state.phoneSkus : state.skus).some(k => k.id === skuId &&
        (k.smartphone_id ?? k.model_id) === row.id)) throw Error('Measurement SKU mismatch');
    const service = phone ? phonePerf : commonPerf;
    const record = service.normalizeMeasurement(input);
    track(service.TABLE + ':' + record.observation_key);
    if (!(phone ? state.phoneObs : state.otherObs).has(record.observation_key)) {
      observations.push({ table: service.TABLE, record });
    }
  }
  const keyed = [...changes.map(x => [x.table, x.row.id, x.values]), ...observations.map(x => [x.table,x.record])];
  return { changes, observations, token: createHash('sha256').update(JSON.stringify(keyed)).digest('hex') };
}

async function phonePriceIdentity(db, transaction, skuIds, now) {
  if (!skuIds.length) return [];
  const phone = require('../routes/smartphones');
  const { buildCandidatePriceObject } = require('../services/smartphone-price-preview');
  const rows = await db.query(phone.VARIANT_JOIN_SQL + ' WHERE v.id IN (:skuIds) ORDER BY v.id', {
    replacements: { skuIds }, transaction, type: QueryTypes.SELECT
  });
  const candidates = await phone.fetchPricesByVariantIds(skuIds, transaction, { commonOnly: true });
  const comparison = await phone.fetchPricesByVariantIds(skuIds, transaction, { comparison: true });
  return rows.map(row => {
    const id = String(row.variant_id);
    return [candidates, comparison].map(prices => {
      const selected = buildCandidatePriceObject(row, prices.get(id) || [], process.env, now).selected;
      return [selected?.observation_id, selected?.price_source, selected?.amount_krw, selected?.danawa_product_url];
    });
  });
}

async function protectedState(db, transaction) {
  const fields = protectedTables.map(table => `'${table}', (SELECT jsonb_build_array(count(*),
    md5(coalesce(string_agg(md5(to_jsonb(x)::text),'' ORDER BY md5(to_jsonb(x)::text)),''))) FROM public.${table} x)`).join(',');
  const [rows] = await db.query(`SELECT jsonb_build_object(${fields}) AS data`, { transaction, type: QueryTypes.SELECT });
  return rows.data;
}

async function main() {
  const args = process.argv.slice(2);
  const comparisonDisplay = args[0] === '--comparison-display';
  const [arg = '--dry-run', extra] = comparisonDisplay ? args.slice(1) : args;
  if (extra || (arg !== '--dry-run' && !/^--apply=[a-f0-9]{64}$/.test(arg))) throw Error('Use [--comparison-display] --dry-run or --apply=<dry-run token>');
  const dataset = comparisonDisplay ? require('../data/compare-display-enrichment-2026-11-26.json')
    : require('../data/device-spec-performance-2026-11-26.json');
  const phoneValidator = comparisonDisplay ? comparePhoneSpecs : phoneSpecs;
  require('../config/loadEnv')();
  const config = require('../config/database').readConfig();
  if (config.options.dialect !== 'postgres' || !/\.(?:pooler\.supabase\.com|supabase\.co)\.?$/i.test(config.options.host) ||
      config.options.dialectOptions.ssl.rejectUnauthorized !== true) throw Error('Verified Supabase TLS required');
  const db = await connection.connect();
  const opts = { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ };
  const apply = arg.startsWith('--apply=');
  try {
    const report = await db.transaction(opts, async transaction => {
      if (!apply) await db.query('SET TRANSACTION READ ONLY', { transaction });
      await db.query("SET LOCAL lock_timeout = '4s'", { transaction });
      await db.query("SET LOCAL statement_timeout = '30s'", { transaction });
      const state = await snapshot(db, transaction);
      const plan = buildPlan(state, dataset, phoneValidator);
      if (apply && plan.token !== arg.slice(8)) throw Error('Dry-run plan changed');
      const counts = { mode: apply ? 'apply' : 'dry-run', updates: {}, inserts: {}, fieldUpdates: 0, token: plan.token };
      for (const change of plan.changes) {
        counts.updates[change.table] = (counts.updates[change.table] ?? 0) + 1;
        counts.fieldUpdates += change.fields.length;
      }
      for (const item of plan.observations) counts.inserts[item.table] = (counts.inserts[item.table] ?? 0) + 1;
      if (!apply) return counts;
      const before = await protectedState(db, transaction);
      const phoneIds = new Set(plan.changes.filter(c => c.table === 'smartphone_variants').map(c => c.row.smartphone_id));
      const affected = state.phoneSkus.filter(row => phoneIds.has(row.smartphone_id)).map(row => row.id);
      const at = new Date();
      const priceBefore = await phonePriceIdentity(db, transaction, affected, at);
      for (const { table, row, values } of plan.changes) {
        const bind = { id: row.id };
        const assignments = Object.entries(values).map(([column, value], index) => {
          const key = 'v' + index;
          const structured = column.endsWith('_json');
          bind[key] = structured ? JSON.stringify(value) : value;
          return structured ? column + ' = CAST($' + key + ' AS jsonb)' : column + ' = $' + key;
        });
        // buildPlan already validates the full row; bulk Sequelize validation only sees the changed fields.
        const changed = await db.query('UPDATE public.' + table + ' SET ' + assignments.join(', ') +
          ' WHERE id = $id RETURNING id', { bind, transaction, type: QueryTypes.SELECT });
        if (changed.length !== 1) throw Error('Catalog target changed during apply');
      }
      for (const { table, record } of plan.observations) await db.models[table].create(record, { transaction });
      if (!equal(before, await protectedState(db, transaction))) throw Error('Protected data changed');
      if (!equal(priceBefore, await phonePriceIdentity(db, transaction, affected, at))) throw Error('Phone reference selection changed');
      const rerun = buildPlan(await snapshot(db, transaction), dataset, phoneValidator);
      if (rerun.changes.length || rerun.observations.length) throw Error('Plan is not idempotent');
      return { ...counts, protectedTablesUnchanged: protectedTables.length, phonePriceSelectionsChecked: affected.length, replayPending: 0 };
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await connection.close();
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.original?.code || error.code || error.message);
  process.exitCode = 1;
});
