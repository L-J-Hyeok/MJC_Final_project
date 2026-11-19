'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { connect, close } = require('../db/connection');
const smartphonePerformance = require('../services/smartphone-performance');
const catalogPerformance = require('../services/catalog-performance');

const DEFAULT_SMARTPHONE_DATA = path.resolve(__dirname, '../data/smartphone-performance-2026-11-19.json');
const DEFAULT_STAGED_CATALOG_DATA = path.resolve(__dirname, '../data/catalog-performance-staged-2026-11-19.json');

/**
 * Parse CLI arguments without mutating process environment or logging credentials.
 */
function parseArgs(argv) {
  const apply = argv.includes('--apply');
  const fileArg = argv.find(arg => arg.startsWith('--file='));
  const stagedArg = argv.find(arg => arg.startsWith('--staged='));
  return {
    apply,
    smartphoneFile: fileArg ? path.resolve(fileArg.slice('--file='.length)) : DEFAULT_SMARTPHONE_DATA,
    stagedCatalogFile: stagedArg ? path.resolve(stagedArg.slice('--staged='.length)) : DEFAULT_STAGED_CATALOG_DATA
  };
}

/**
 * Load dataset records array from JSON file.
 */
function loadRecords(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const records = Array.isArray(parsed) ? parsed : parsed.records;
  if (!Array.isArray(records)) {
    throw new Error(`Invalid dataset format in ${filePath}`);
  }
  return records;
}

/**
 * Validate smartphone measurements against contract rules, DB models, and existing observation_key rows.
 */
async function validateSmartphoneBatch(db, records) {
  const existingRows = await db.models[smartphonePerformance.TABLE].findAll({
    attributes: ['observation_key'],
    raw: true
  });
  const existingKeys = new Set(existingRows.map(row => row.observation_key));

  const smartphones = await db.models.smartphones.findAll({ raw: true });
  const phoneById = new Map(smartphones.map(row => [String(row.id), row]));

  const variants = await db.models.smartphone_variants.findAll({ raw: true });
  const variantById = new Map(variants.map(row => [String(row.id), row]));

  const ready = [];
  const skippedDuplicates = [];
  const errors = [];
  const seenKeys = new Set();

  for (let index = 0; index < records.length; index += 1) {
    const input = records[index];
    try {
      const normalized = smartphonePerformance.normalizeMeasurement(input);
      if (seenKeys.has(normalized.observation_key)) {
        throw Object.assign(new Error('DUPLICATE_IN_INPUT'), { code: 'DUPLICATE_IN_INPUT' });
      }
      seenKeys.add(normalized.observation_key);

      const phone = phoneById.get(normalized.smartphone_id);
      const expectedModel = typeof input.domestic_model_number === 'string'
        ? input.domestic_model_number.trim().toUpperCase()
        : '';
      if (!phone || !expectedModel ||
          (!phone.verified && normalized.verification_status === 'verified') ||
          String(phone.domestic_model_number || '').toUpperCase() !== expectedModel) {
        throw Object.assign(new Error('PERFORMANCE_MODEL_MISMATCH'), { code: 'PERFORMANCE_MODEL_MISMATCH' });
      }

      if (normalized.variant_id) {
        const variant = variantById.get(normalized.variant_id);
        if (!variant || String(variant.smartphone_id) !== normalized.smartphone_id ||
            (!variant.verified && normalized.verification_status === 'verified')) {
          throw Object.assign(new Error('PERFORMANCE_VARIANT_MISMATCH'), { code: 'PERFORMANCE_VARIANT_MISMATCH' });
        }
      }

      if (existingKeys.has(normalized.observation_key)) {
        skippedDuplicates.push({ index, smartphone_id: normalized.smartphone_id, metric: normalized.metric });
      } else {
        ready.push({ index, input, normalized });
      }
    } catch (error) {
      errors.push({ index, smartphone_id: input?.smartphone_id ?? null, metric: input?.metric ?? null, code: error.code || error.message });
    }
  }

  return { existingCount: existingRows.length, ready, skippedDuplicates, errors };
}

/**
 * Validate staged common catalog records (no DDL or INSERT executed when 004 migration is absent).
 */
async function checkStagedCatalog(db, filePath) {
  if (!fs.existsSync(filePath)) return null;
  const records = loadRecords(filePath);
  const models = await db.models.catalog_models.findAll({ raw: true });
  const modelById = new Map(models.map(row => [String(row.id), row]));
  const [{ tbl }] = await db.query(
    "SELECT to_regclass('public.catalog_performance_measurements') AS tbl",
    { type: db.QueryTypes.SELECT }
  );

  let valid = 0;
  const errors = [];
  for (let index = 0; index < records.length; index += 1) {
    const input = records[index];
    try {
      const normalized = catalogPerformance.normalizeMeasurement(input);
      const model = modelById.get(normalized.model_id);
      if (!model || model.category_code !== normalized.category_code ||
          model.verification_status !== 'verified' ||
          String(model.model_number || '').toUpperCase() !== String(input.model_number || '').trim().toUpperCase()) {
        throw Object.assign(new Error('PERFORMANCE_MODEL_MISMATCH'), { code: 'PERFORMANCE_MODEL_MISMATCH' });
      }
      valid += 1;
    } catch (error) {
      errors.push({ index, model_id: input?.model_id ?? null, metric: input?.metric ?? null, code: error.code || error.message });
    }
  }

  return {
    tableExists: Boolean(tbl),
    status: tbl ? 'table_present_but_staged_only' : 'deferred_pending_004_migration',
    total: records.length,
    valid,
    errors
  };
}

/**
 * Group count helper for concise dry-run and apply reporting.
 */
function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

async function main() {
  const { apply, smartphoneFile, stagedCatalogFile } = parseArgs(process.argv.slice(2));
  const records = loadRecords(smartphoneFile);
  const db = await connect();

  try {
    const validation = await validateSmartphoneBatch(db, records);
    const stagedCatalog = await checkStagedCatalog(db, stagedCatalogFile);

    const summary = {
      mode: apply ? 'apply' : 'dry-run',
      smartphone_dataset: path.basename(smartphoneFile),
      total_input: records.length,
      existing_db_rows: validation.existingCount,
      ready_to_insert: validation.ready.length,
      skipped_duplicates: validation.skippedDuplicates.length,
      validation_errors: validation.errors.length,
      ready_by_metric: countBy(validation.ready, item => item.normalized.metric),
      ready_by_status: countBy(validation.ready, item => item.normalized.verification_status),
      distinct_smartphones: new Set(validation.ready.map(item => item.normalized.smartphone_id)).size,
      distinct_protocols: new Set(validation.ready.map(item => item.normalized.protocol_key)).size,
      staged_catalog: stagedCatalog
    };

    if (validation.errors.length) {
      summary.errors = validation.errors;
      console.error(JSON.stringify(summary, null, 2));
      process.exitCode = 1;
      return;
    }

    if (!apply) {
      console.log(JSON.stringify(summary, null, 2));
      return;
    }

    let inserted = 0;
    const failed = [];
    for (const item of validation.ready) {
      try {
        await smartphonePerformance.storeMeasurement(db, item.input, { reviewed: true });
        inserted += 1;
      } catch (error) {
        failed.push({
          index: item.index,
          smartphone_id: item.normalized.smartphone_id,
          metric: item.normalized.metric,
          code: error.code || error.message
        });
      }
    }

    summary.inserted = inserted;
    summary.failed = failed.length;
    if (failed.length) summary.failures = failed;
    summary.final_db_rows = await db.models[smartphonePerformance.TABLE].count();
    console.log(JSON.stringify(summary, null, 2));
    if (failed.length) process.exitCode = 1;
  } finally {
    await close();
  }
}

main().catch(error => {
  console.error(error?.code || error?.message || 'IMPORT_FAILED');
  process.exit(1);
});
