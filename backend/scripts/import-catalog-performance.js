'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { connect, close } = require('../db/connection');
const catalogPerformance = require('../services/catalog-performance');

const DEFAULT_CATALOG_DATA = path.resolve(__dirname, '../data/catalog-performance-staged-2026-11-19.json');

/**
 * Parse CLI arguments for common-catalog performance importer.
 */
function parseArgs(argv) {
  const apply = argv.includes('--apply');
  const fileArg = argv.find(arg => arg.startsWith('--file='));
  return {
    apply,
    catalogFile: fileArg ? path.resolve(fileArg.slice('--file='.length)) : DEFAULT_CATALOG_DATA
  };
}

/**
 * Load catalog measurement records array from JSON file.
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
 * Group count helper for concise batch summaries.
 */
function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

/**
 * Validate common-catalog records against contract rules, DB models/SKUs, and existing observation_key rows.
 */
async function validateCatalogBatch(db, records) {
  const [{ tbl }] = await db.query(
    "SELECT to_regclass('public.catalog_performance_measurements') AS tbl",
    { type: db.QueryTypes.SELECT }
  );
  if (!tbl) {
    throw Object.assign(new Error('CATALOG_PERFORMANCE_TABLE_MISSING'), { code: 'CATALOG_PERFORMANCE_TABLE_MISSING' });
  }

  const existingRows = await db.models[catalogPerformance.TABLE].findAll({
    attributes: ['observation_key'],
    raw: true
  });
  const existingKeys = new Set(existingRows.map(row => row.observation_key));

  const models = await db.models.catalog_models.findAll({ raw: true });
  const modelById = new Map(models.map(row => [String(row.id), row]));

  const skus = await db.models.catalog_skus.findAll({ raw: true });
  const skuById = new Map(skus.map(row => [String(row.id), row]));

  const ready = [];
  const skippedDuplicates = [];
  const errors = [];
  const seenKeys = new Set();

  for (let index = 0; index < records.length; index += 1) {
    const input = records[index];
    try {
      const normalized = catalogPerformance.normalizeMeasurement(input);
      if (seenKeys.has(normalized.observation_key)) {
        throw Object.assign(new Error('DUPLICATE_IN_INPUT'), { code: 'DUPLICATE_IN_INPUT' });
      }
      seenKeys.add(normalized.observation_key);

      const model = modelById.get(normalized.model_id);
      const expectedModel = typeof input.model_number === 'string'
        ? input.model_number.trim().toUpperCase()
        : '';
      if (!model || model.category_code !== normalized.category_code || !expectedModel ||
          (model.verification_status !== 'verified' && normalized.verification_status === 'verified') ||
          String(model.model_number || '').toUpperCase() !== expectedModel) {
        throw Object.assign(new Error('PERFORMANCE_MODEL_MISMATCH'), { code: 'PERFORMANCE_MODEL_MISMATCH' });
      }

      if (normalized.sku_id) {
        const sku = skuById.get(normalized.sku_id);
        if (!sku || String(sku.model_id) !== normalized.model_id ||
            sku.category_code !== normalized.category_code ||
            (sku.verification_status !== 'verified' && normalized.verification_status === 'verified')) {
          throw Object.assign(new Error('PERFORMANCE_SKU_MISMATCH'), { code: 'PERFORMANCE_SKU_MISMATCH' });
        }
      }

      if (existingKeys.has(normalized.observation_key)) {
        skippedDuplicates.push({
          index,
          category_code: normalized.category_code,
          model_id: normalized.model_id,
          metric: normalized.metric
        });
      } else {
        ready.push({ index, input, normalized });
      }
    } catch (error) {
      errors.push({
        index,
        category_code: input?.category_code ?? null,
        model_id: input?.model_id ?? null,
        metric: input?.metric ?? null,
        code: error.code || error.message
      });
    }
  }

  return { existingCount: existingRows.length, ready, skippedDuplicates, errors };
}

async function main() {
  const { apply, catalogFile } = parseArgs(process.argv.slice(2));
  const records = loadRecords(catalogFile);
  const db = await connect();

  try {
    const validation = await validateCatalogBatch(db, records);
    const summary = {
      mode: apply ? 'apply' : 'dry-run',
      catalog_dataset: path.basename(catalogFile),
      total_input: records.length,
      existing_db_rows: validation.existingCount,
      ready_to_insert: validation.ready.length,
      skipped_duplicates: validation.skippedDuplicates.length,
      validation_errors: validation.errors.length,
      ready_by_category: countBy(validation.ready, item => item.normalized.category_code),
      ready_by_metric: countBy(validation.ready, item => item.normalized.metric),
      ready_by_status: countBy(validation.ready, item => item.normalized.verification_status),
      distinct_models: new Set(validation.ready.map(item => `${item.normalized.category_code}:${item.normalized.model_id}`)).size,
      distinct_protocols: new Set(validation.ready.map(item => item.normalized.protocol_key)).size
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
        await catalogPerformance.storeMeasurement(db, item.input, { reviewed: true });
        inserted += 1;
      } catch (error) {
        failed.push({
          index: item.index,
          category_code: item.normalized.category_code,
          model_id: item.normalized.model_id,
          metric: item.normalized.metric,
          code: error.code || error.message
        });
      }
    }

    summary.inserted = inserted;
    summary.failed = failed.length;
    if (failed.length) summary.failures = failed;
    summary.final_db_rows = await db.models[catalogPerformance.TABLE].count();
    console.log(JSON.stringify(summary, null, 2));
    if (failed.length) process.exitCode = 1;
  } finally {
    await close();
  }
}

main().catch(error => {
  console.error(error?.code || error?.message || 'CATALOG_IMPORT_FAILED');
  process.exit(1);
});
