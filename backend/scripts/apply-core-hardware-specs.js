'use strict';

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const dataset = require('../data/core-hardware-specs-2026-11-26.json');
const { validateModel, validateSku } = require('../services/catalog-validation');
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
  'smartphone_variants', 'catalog_skus', 'smartphone_performance_measurements',
  'catalog_performance_measurements', 'pc_parts', 'pc_part_benchmarks',
  'pc_part_price_observations', 'pc_builds'
];
const protectedSql = protectedTables.map(table => `'${table}', (SELECT jsonb_build_array(count(*),
  md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' ORDER BY md5(to_jsonb(r)::text)), '')))
  FROM public.${table} r)`).join(',');
const fingerprint = `SELECT jsonb_build_object(${protectedSql})`;
const snapshot = `SELECT jsonb_build_object(
  'phones', (SELECT jsonb_agg(s ORDER BY s.id) FROM public.smartphones s WHERE ${phoneWithPublicSku}),
  'phoneSkus', (SELECT jsonb_agg(v ORDER BY v.id) FROM public.smartphone_variants v
    JOIN public.smartphones s ON s.id = v.smartphone_id WHERE ${phonePublic}),
  'models', (SELECT jsonb_agg(m ORDER BY m.id) FROM public.catalog_models m
    WHERE m.category_code IN ('tablet', 'laptop') AND ${modelPublic}),
  'skus', (SELECT jsonb_agg(k ORDER BY k.id) FROM public.catalog_skus k JOIN public.catalog_models m ON m.id = k.model_id
    WHERE m.category_code IN ('tablet', 'laptop') AND ${modelPublic} AND ${skuPublic}),
  'protected', (${fingerprint}))`;
const present = value => typeof value === 'string' && value.trim() !== '' && !/^(unknown|n\/a|미확인|미공개|-)$/i.test(value.trim());
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const resolution = value => Array.isArray(value) && value.length === 2 && value.every(n => Number.isInteger(n) && n > 0);
const exactDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const releaseMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const allowed = { smartphone: ['display_type', 'main_resolution_px', 'ip_rating'], tablet: ['os', 'ports', 'release_month'], laptop: ['released_on'] };

function metrics(data) {
  const summaries = {};
  for (const category of Object.keys(allowed)) {
    const phone = category === 'smartphone';
    const models = phone ? data.phones : data.models.filter(m => m.category_code === category);
    const skus = phone ? data.phoneSkus : data.skus.filter(s => s.category_code === category);
    const gapModels = {};
    let exactRelease = 0;
    for (const row of models) {
      const specs = row.details_json ?? row.specs_json;
      const date = row.released_on_kr ?? row.released_on;
      exactRelease += Number(exactDate(date));
      const required = {
        brand: present(row.brand), model_name: present(row.model_name),
        model_number: present(row.domestic_model_number ?? row.model_number),
        release: exactDate(date) || (!phone && releaseMonth(specs.release_month)), weight_g: positive(row.weight_g)
      };
      if (phone) Object.assign(required, {
        chipset: present(row.chipset), os: present(row.os), screen_inches: positive(row.screen_inches),
        refresh_hz: positive(row.refresh_hz), battery_mah: positive(row.battery_mah),
        supports_5g: typeof row.supports_5g === 'boolean', wireless_charging: typeof row.wireless_charging === 'boolean',
        main_camera_mp: positive(specs.main_camera_mp), front_camera_mp: positive(specs.front_camera_mp),
        ois: typeof specs.ois === 'boolean', display_type: present(specs.display_type),
        main_resolution_px: resolution(specs.main_resolution_px)
      });
      if (category === 'tablet') Object.assign(required, {
        chipset: present(specs.chipset), os: present(specs.os), screen_inches: positive(specs.screen_inches),
        display: present(specs.display), refresh_hz: positive(specs.refresh_hz),
        battery: positive(specs.battery_mah) || positive(specs.battery_wh),
        pen_supported: typeof specs.pen_supported === 'boolean', keyboard_supported: typeof specs.keyboard_supported === 'boolean'
      });
      if (category === 'laptop') Object.assign(required, {
        cpu: present(specs.cpu), gpu: present(specs.gpu), os: present(specs.os), screen_inches: positive(specs.screen_inches),
        display: present(specs.display), refresh_hz: positive(specs.refresh_hz), battery_wh: positive(specs.battery_wh),
        ports: Array.isArray(specs.ports) && specs.ports.length > 0 && specs.ports.every(present)
      });
      const missing = Object.keys(required).filter(key => !required[key]);
      if (missing.length) gapModels[row.model_name] = missing;
    }
    const skuFields = { filled: 0, total: 0, gaps: {} };
    for (const sku of skus) {
      const fields = { storage_gb: positive(sku.storage_gb), ram_gb: positive(sku.ram_gb) };
      if (category !== 'laptop') fields.color = present(sku.color);
      if (!phone) Object.assign(fields, {
        connectivity: ['wifi', 'cellular'].includes(sku.connectivity),
        manufacturer_part_number: present(sku.manufacturer_part_number)
      });
      if (category === 'laptop') for (const key of ['cpu', 'gpu', 'display', 'storage_type']) {
        fields[key] = present(sku.options_json[key]);
      }
      for (const [key, filled] of Object.entries(fields)) {
        skuFields.total++;
        if (filled) skuFields.filled++;
        else skuFields.gaps[key] = (skuFields.gaps[key] ?? 0) + 1;
      }
    }
    summaries[category] = {
      models: models.length, complete: models.length - Object.keys(gapModels).length, exactRelease,
      skus: skus.length, skuFields, gapModels
    };
  }
  return summaries;
}

const json = value => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function makePlan(data) {
  for (const sku of data.skus) {
    const key = validateSku(sku);
    if (key !== null && key !== sku.configuration_key) throw Error(`SKU group key mismatch: ${sku.id}`);
  }
  const targets = new Set();
  const changes = [];
  const after = structuredClone(data);
  for (const entry of dataset.models) {
    const { category, id, number, fields, evidence } = entry;
    const phone = category === 'smartphone';
    if (!Object.hasOwn(allowed, category) || !Number.isSafeInteger(id) || id < 1) throw Error('Invalid target');
    const key = `${category}:${id}`;
    if (targets.has(key)) throw Error(`Duplicate target: ${key}`);
    targets.add(key);
    const rows = phone ? after.phones : after.models;
    const row = rows.find(r => r.id === id && (phone || r.category_code === category));
    if (!row || number !== (row.domestic_model_number ?? row.model_number)) throw Error(`Target identity changed: ${key}`);
    if (!evidence.length || !evidence.every(url => /^https:\/\/[^\s]+$/i.test(url) && !new URL(url).username && !new URL(url).password)) {
      throw Error(`Missing HTTPS evidence: ${key}`);
    }
    const previous = structuredClone(row);
    const specKey = phone ? 'details_json' : 'specs_json';
    const changedFields = [];
    for (const [field, value] of Object.entries(fields)) {
      const date = field === 'released_on';
      if (!allowed[category].includes(field) || (date && !exactDate(value)) ||
          (field === 'main_resolution_px' && !resolution(value)) ||
          (field === 'ip_rating' && !/^IP(?:[0-6X][0-9X])$/i.test(value)) ||
          (['display_type', 'os'].includes(field) && !present(value))) throw Error(`Invalid patch: ${key}:${field}`);
      const dest = date ? row : row[specKey];
      if (isDeepStrictEqual(dest[field], value)) continue;
      const expected = entry.expected?.[field] ?? null;
      if (!isDeepStrictEqual(dest[field] ?? null, expected)) throw Error(`Unexpected existing value: ${key}:${field}`);
      dest[field] = value;
      changedFields.push({ field, corrected: expected !== null });
    }
    if (!phone) validateModel(row);
    if (changedFields.length) changes.push({ key, category, previous, row, changedFields });
  }
  return { changes, before: metrics(data), after: metrics(after), token: digest(changes) };
}

function applySql(changes) {
  const statements = changes.map(({ category, previous, row }, index) => {
    const phone = category === 'smartphone';
    const alias = phone ? 's' : 'm';
    const table = phone ? 'smartphones' : 'catalog_models';
    const date = row.released_on === previous.released_on ? '' : `, released_on = (${json(row.released_on)} #>> '{}')::date`;
    const assignments = phone ? `details_json = ${json(row.details_json)}` : `specs_json = ${json(row.specs_json)}${date}`;
    return `UPDATE public.${table} ${alias} SET ${assignments}
      WHERE ${alias}.id = ${row.id} AND to_jsonb(${alias}) = ${json(previous)}
        AND ${phone ? phoneWithPublicSku : modelPublic};
    IF NOT FOUND THEN RAISE EXCEPTION 'Catalog row changed since validation at patch ${index + 1}'; END IF;`;
  });
  return `BEGIN ISOLATION LEVEL REPEATABLE READ;
    SET LOCAL statement_timeout = '30s';
    SET LOCAL lock_timeout = '4s';
    SET LOCAL standard_conforming_strings = on;
    DO $catalog_apply$
    DECLARE protected_before jsonb;
    BEGIN
      protected_before := (${fingerprint});
      ${statements.join('\n')}
      IF protected_before IS DISTINCT FROM (${fingerprint}) THEN RAISE EXCEPTION 'Protected data changed'; END IF;
    END $catalog_apply$;
    COMMIT;`;
}

function connect() {
  require('../config/loadEnv')();
  const { database, username, password, options } = require('../config/database').readConfig();
  if (options.dialect !== 'postgres' || !/\.(?:pooler\.supabase\.com|supabase\.co)\.?$/i.test(options.host) ||
      options.dialectOptions.ssl.rejectUnauthorized !== true) throw Error('Verified Supabase TLS is required');
  const caPath = resolve(__dirname, '../certs/prod-ca-2021.crt');
  return sql => {
    const result = spawnSync(process.env.CATALOG_PSQL_BIN || 'psql', [
      '--no-psqlrc', '--no-password', '--quiet', '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1'
    ], {
      input: sql, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 42_000,
      env: {
        PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, LANG: 'C.UTF-8',
        PGHOST: options.host, PGPORT: String(options.port), PGDATABASE: database,
        PGUSER: username, PGPASSWORD: password, PGSSLMODE: 'verify-full', PGSSLROOTCERT: caPath,
        PGCONNECT_TIMEOUT: '8'
      }
    });
    if (result.status !== 0) {
      const detail = (result.stderr || '').match(/Catalog row changed since validation at patch \d+|Protected data changed/);
      throw Error(detail?.[0] || (result.error?.code === 'ENOENT' ? 'psql not found' : 'PostgreSQL command failed'));
    }
    return result.stdout.trim();
  };
}

function read(run) {
  return JSON.parse(run(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    SET LOCAL statement_timeout = '25s';
    ${snapshot};
    COMMIT;`));
}

function main() {
  const [arg, extra] = process.argv.slice(2);
  if (extra || (arg && arg !== '--dry-run' && !/^--apply=[a-f0-9]{64}$/.test(arg))) {
    throw Error('Use --dry-run or --apply=<token from an unchanged dry run>');
  }
  const run = connect();
  const data = read(run);
  const plan = makePlan(data);
  if (arg?.startsWith('--apply=') && arg.slice(8) !== plan.token) throw Error('Dry-run token no longer matches');
  const report = {
    validationErrors: 0, planToken: plan.token, before: plan.before, expectedAfter: plan.after,
    plannedUpdates: plan.changes.length, plannedInserts: 0,
    fieldCorrections: plan.changes.flatMap(c => c.changedFields).filter(f => f.corrected).length,
    targets: plan.changes.map(({ key, changedFields }) => ({ key, fields: changedFields.map(f => f.field) }))
  };
  if (!arg?.startsWith('--apply=') || plan.changes.length === 0) return console.log(JSON.stringify(report, null, 2));
  run(applySql(plan.changes));
  const after = read(run);
  const protectedChanged = protectedTables.filter(table => !isDeepStrictEqual(data.protected[table], after.protected[table]));
  console.log(JSON.stringify({
    ...report, actualUpdates: plan.changes.length, actualInserts: 0, actualAfter: metrics(after),
    remainingUpdates: makePlan(after).changes.length, protectedChangedSinceInitialRead: protectedChanged
  }, null, 2));
}

if (require.main === module) {
  try { main(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
