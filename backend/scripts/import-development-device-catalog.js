'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { QueryTypes } = require('sequelize');
const { readConfig } = require('../config/database');
const connection = require('../db/connection');
const { tables: initialTables } = require('../db/migrate');
const { validateCatalog } = require('./prepare-tablet-laptop-catalog');
const catalog = require('../data/tablet-laptop-catalog-2026-11-16.json');

const variantFields = [
  'domestic_model_number', 'retail_sku', 'variant_type', 'chipset',
  'ram_gb', 'storage_gb', 'color', 'os'
];

async function applyCatalogSchema(db) {
  const catalogTables = ['device_catalog_models', 'device_catalog_variants'];
  const rows = await db.query(`SELECT TABLE_NAME AS name FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`, { type: QueryTypes.SELECT });
  const existing = new Set(rows.map(row => row.name));
  if (!initialTables.every(table => existing.has(table))) throw new Error('INITIAL_SCHEMA_REQUIRED');
  if (catalogTables.every(table => existing.has(table))) return;

  const sql = readFileSync(join(__dirname, '../db/migration-drafts/006-tablet-laptop-catalog.draft.sql'), 'utf8');
  const statements = sql.replace(/^--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean);
  if (statements.length !== catalogTables.length || statements.some((statement, index) =>
    !statement.startsWith(`CREATE TABLE ${catalogTables[index]} (`))) throw new Error('CATALOG_SCHEMA_INVALID');

  for (const [index, table] of catalogTables.entries()) {
    if (!existing.has(table)) {
      await db.query(statements[index].replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS '));
    }
  }
}

async function importCatalog(db) {
  return db.transaction(async transaction => {
    const read = (sql, replacements) => db.query(sql, { replacements, type: QueryTypes.SELECT, transaction });
    const write = (sql, replacements) => db.query(sql, { replacements, transaction });
    const summary = { models_inserted: 0, variants_inserted: 0, variants_preserved: 0 };

    for (const { source_refs, ...model } of catalog.models) {
      const findModel = () => read(`SELECT id, category, brand, model_name
        FROM device_catalog_models WHERE model_key = :model_key FOR UPDATE`, model);
      let [existing] = await findModel();
      if (!existing) {
        await write(`INSERT INTO device_catalog_models (model_key, category, brand, model_name, source_refs)
          VALUES (:model_key, :category, :brand, :model_name, :sources)`,
        { ...model, sources: JSON.stringify(source_refs) });
        [existing] = await findModel();
        summary.models_inserted++;
      }
      if (['category', 'brand', 'model_name'].some(key => existing[key] !== model[key])) {
        throw new Error('MODEL_CONFLICT');
      }
      for (const option of catalog.variants.filter(row => row.model_key === model.model_key)) {
        const [current] = await read(`SELECT model_id, category, domestic_model_number, retail_sku, variant_type,
          chipset, ram_gb, storage_gb, color, os
          FROM device_catalog_variants WHERE variant_key = :variant_key FOR UPDATE`, option);
        if (current) {
          if (String(current.model_id) !== String(existing.id) || current.category !== model.category ||
              variantFields.some(key => current[key] !== option[key])) throw new Error('VARIANT_CONFLICT');
          summary.variants_preserved++;
          continue;
        }
        await write(`INSERT INTO device_catalog_variants (model_id, category, variant_key, domestic_model_number,
          retail_sku, variant_type, chipset, ram_gb, storage_gb, color, os, certification_json,
          source_refs, checked_at, review_status)
          VALUES (:model_id, :category, :variant_key, :domestic_model_number, :retail_sku, :variant_type,
            :chipset, :ram_gb, :storage_gb, :color, :os, :certification, :sources, :checked_at, 'approved')`,
        {
          ...option, model_id: existing.id, category: model.category, checked_at: catalog.checked_at,
          sources: JSON.stringify(option.source_refs), certification: option.certification && JSON.stringify(option.certification)
        });
        summary.variants_inserted++;
      }
    }
    return summary;
  });
}

async function main() {
  if (process.argv.slice(2).join(' ') !== '--apply') throw new Error('USE_EXPLICIT_APPLY');
  require('../config/loadEnv')();
  const config = readConfig(process.env);
  if (process.env.NODE_ENV !== 'development' ||
      !['127.0.0.1', 'localhost', '::1'].includes(config.options.host) ||
      !/^final_project(?:_dev|_test_[a-z0-9_]+)?$/.test(config.database)) throw new Error('LOCAL_DEVELOPMENT_DATABASE_REQUIRED');
  validateCatalog(catalog);
  try {
    const db = await connection.connect();
    await applyCatalogSchema(db);
    console.log(JSON.stringify(await importCatalog(db), null, 2));
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch(error => {
    const messages = ['USE_EXPLICIT_APPLY', 'LOCAL_DEVELOPMENT_DATABASE_REQUIRED',
      'INITIAL_SCHEMA_REQUIRED', 'CATALOG_SCHEMA_INVALID', 'MODEL_CONFLICT', 'VARIANT_CONFLICT'];
    console.error(messages.includes(error.message) ? error.message : error.code || error.original?.code || 'DEVICE_CATALOG_IMPORT_FAILED');
    process.exitCode = 1;
  });
}
