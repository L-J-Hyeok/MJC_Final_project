'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize, DataTypes } = require('sequelize');
const { Client } = require('pg');
const { testConfig, verifyTarget } = require('../db/test-db-policy');
const defineModels = require('../db/models');
const phoneSync = require('../services/danawa-price-sync');
const catalogSync = require('../services/catalog-danawa-price-sync');
const smartphoneCatalog = require('../services/smartphone-catalog');
const refresh = require('../scripts/refresh-danawa-prices');

const ISOLATED_PG_ENABLED = process.env.RUN_ISOLATED_DB_TESTS === '1' && process.env.NODE_ENV === 'test';

test(
  'Isolated PostgreSQL transaction safety: INSERT/COMMIT, dedupe, ROLLBACK, partial commit, real advisory lock, DB pcode collision, and history preservation',
  { skip: !ISOLATED_PG_ENABLED },
  async () => {
    const cfg = testConfig(process.env);
    const sequelize = new Sequelize(cfg.database, cfg.username, cfg.password, cfg.options);
    defineModels(sequelize, DataTypes);
    await sequelize.authenticate();
    await verifyTarget(sequelize, cfg);

    // Synthetic test IDs isolated via high negative/test markers inside dedicated kiki_test_* DB
    const now = new Date('2026-11-23T00:17:00.000Z');
    const createdPhoneIds = [];
    const createdVariantIds = [];
    const createdCatalogModelIds = [];
    const createdCatalogSkuIds = [];

    try {
      // Seed synthetic smartphone models (2 models) + variants (2 variants)
      const [phones] = await sequelize.query(
        `INSERT INTO smartphones
           (brand, model_name, domestic_model_number, released_on_kr, os, source_name, source_url, verified_at, verified, is_test, review_status)
         VALUES
           ('apple', 'Synthetic iPhone 17', 'A9917', '2025-09-19', 'ios', 'synthetic-test', 'https://example.com/17', NOW(), TRUE, TRUE, 'legacy'),
           ('apple', 'Synthetic iPhone 17e', 'A9918', '2026-02-20', 'ios', 'synthetic-test', 'https://example.com/17e', NOW(), TRUE, TRUE, 'legacy')
         RETURNING id`
      );
      for (const r of phones) createdPhoneIds.push(r.id);

      const [variants] = await sequelize.query(
        `INSERT INTO smartphone_variants
           (smartphone_id, storage_gb, ram_gb, color, source_name, source_url, verified_at, verified, review_status)
         VALUES
           (:p1, 256, 8, '블랙', 'synthetic-test', 'https://example.com/17-256', NOW(), TRUE, 'legacy'),
           (:p2, 256, 8, '블랙', 'synthetic-test', 'https://example.com/17e-256', NOW(), TRUE, 'legacy')
         RETURNING id, smartphone_id`,
        { replacements: { p1: createdPhoneIds[0], p2: createdPhoneIds[1] } }
      );
      for (const v of variants) createdVariantIds.push(v.id);
      const [v17, v17e] = createdVariantIds;

      // Seed synthetic catalog model + SKU (tablet)
      const [catModels] = await sequelize.query(
        `INSERT INTO catalog_models
           (category_code, brand, model_name, model_number, specs_json, source_name, source_url, publication_status, verification_status, verified_at, is_test)
         VALUES
           ('tablet', 'SyntheticBrand', 'Synthetic Tab X', 'SYN-TAB-01', '{}'::jsonb, 'synthetic-test', 'https://example.com/tab', 'public', 'verified', NOW(), TRUE)
         RETURNING id`
      );
      createdCatalogModelIds.push(catModels[0].id);

      const [catSkus] = await sequelize.query(
        `INSERT INTO catalog_skus
           (model_id, category_code, sku_code, storage_gb, connectivity, options_json, source_name, source_url, publication_status, verification_status, verified_at)
         VALUES
           (:mid, 'tablet', 'SYN-TAB-01-256', 256, 'wifi', '{}'::jsonb, 'synthetic-test', 'https://example.com/tab-sku', 'public', 'verified', NOW())
         RETURNING id`,
        { replacements: { mid: createdCatalogModelIds[0] } }
      );
      createdCatalogSkuIds.push(catSkus[0].id);

      const makePhoneOffer = (vid, obsDate, amount, pcode) => ({
        variant: { variant_id: String(vid) },
        refPrice: {
          amount_krw: amount,
          danawa_product_url: `https://prod.danawa.com/info/?pcode=${pcode}`,
          danawa_product_code: String(pcode),
          observed_at: obsDate.toISOString(),
          expires_at: new Date(obsDate.getTime() + 24 * 60 * 60 * 1000).toISOString(),
          color_scope: 'capacity_common',
        },
      });

      // A. Normal INSERT + COMMIT + exact count & observed_at
      const resA = await phoneSync.persistDanawaReferenceObservations(
        sequelize,
        [makePhoneOffer(v17e, now, 1258990, '99106746263')],
        {
          apply: true,
          allowDbWrite: true,
          permissionRef: 'ISO-PG-TEST-2026-11-23',
          now,
          dedupeWindowMs: 120 * 60 * 1000,
          perTargetTransaction: true,
        }
      );
      assert.equal(resA.insertedCount, 1);
      assert.equal(resA.failures.length, 0);

      // B. Dedupe within 120m window (skip) vs new cycle >= 120m later (append new row, keep old row)
      const withinWindow = new Date(now.getTime() + 30 * 60 * 1000);
      const resB1 = await phoneSync.persistDanawaReferenceObservations(
        sequelize,
        [makePhoneOffer(v17e, withinWindow, 1258990, '99106746263')],
        {
          apply: true,
          allowDbWrite: true,
          permissionRef: 'ISO-PG-TEST-2026-11-23',
          now: withinWindow,
          dedupeWindowMs: 120 * 60 * 1000,
          perTargetTransaction: true,
        }
      );
      assert.equal(resB1.insertedCount, 0);
      assert.equal(resB1.skippedDuplicatesCount, 1);

      const nextCycle = new Date(now.getTime() + 13 * 60 * 60 * 1000);
      const resB2 = await phoneSync.persistDanawaReferenceObservations(
        sequelize,
        [makePhoneOffer(v17e, nextCycle, 1258990, '99106746263')],
        {
          apply: true,
          allowDbWrite: true,
          permissionRef: 'ISO-PG-TEST-2026-11-23',
          now: nextCycle,
          dedupeWindowMs: 120 * 60 * 1000,
          perTargetTransaction: true,
        }
      );
      assert.equal(resB2.insertedCount, 1);
      const [obsRowsB] = await sequelize.query(
        'SELECT id, amount_krw, observed_at FROM price_observations WHERE variant_id = :vid ORDER BY observed_at ASC',
        { replacements: { vid: v17e } }
      );
      assert.equal(obsRowsB.length, 2); // Both historical and new observations preserved

      // C & D. Transaction ROLLBACK + partial commit (1st succeeds, 2nd fails FK/invalid SKU -> 1st stays committed)
      const catReportOk = {
        sku_id: String(createdCatalogSkuIds[0]),
        model_id: String(createdCatalogModelIds[0]),
        category_code: 'tablet',
        matched: true,
        observation_payload: {
          model_id: String(createdCatalogModelIds[0]),
          sku_id: String(createdCatalogSkuIds[0]),
          seller_name: catalogSync.DANAWA_REFERENCE_SELLER_NAME,
          amount_minor: 890000,
          currency: 'KRW',
          product_url: 'https://prod.danawa.com/info/?pcode=99880001',
          observed_at: now.toISOString(),
          checked_at: now.toISOString(),
          status: 'normal',
        },
      };
      const catReportFail = {
        ...catReportOk,
        sku_id: '999999999',
        observation_payload: { ...catReportOk.observation_payload, sku_id: '999999999' },
      };
      const resCD = await catalogSync.persistCatalogDanawaObservations(
        sequelize,
        [catReportOk, catReportFail],
        {
          apply: true,
          allowDbWrite: true,
          permissionRef: 'ISO-PG-TEST-2026-11-23',
          dedupeWindowMs: 120 * 60 * 1000,
          perTargetTransaction: true,
        }
      );
      assert.equal(resCD.insertedCount, 1);
      assert.equal(resCD.failures.length, 1);
      assert.equal(resCD.failures[0].code, 'CATALOG_SKU_NOT_FOUND');

      // E. Real PostgreSQL advisory lock: concurrent acquisition blocked + lock loss detected via pg_locks
      const lock1 = await refresh.acquirePostgresAdvisoryLock(cfg);
      await lock1.assertAlive();
      await assert.rejects(() => refresh.acquirePostgresAdvisoryLock(cfg), { code: 'ADVISORY_LOCK_BUSY' });
      await lock1.release();

      // Re-acquire after release succeeds
      const lock2 = await refresh.acquirePostgresAdvisoryLock(cfg);
      await lock2.assertAlive();
      await lock2.release();

      // F. Real DB cross-model pcode collision check blocks v17 using v17e's existing pcode
      const dbCollision = await refresh.checkExistingDbPcodeCollisions(sequelize, [
        { pcode: '99106746263', variant: { smartphone_id: String(createdPhoneIds[0]), variant_id: String(v17) }, refPrice: { danawa_product_code: '99106746263' } },
      ], []);
      assert.equal(dbCollision.cleanSmartphoneOffers.length, 0);
      assert.equal(dbCollision.rejectedDbCollisions.length, 1);
      assert.equal(dbCollision.rejectedDbCollisions[0].reason, 'DB_CROSS_MODEL_PCODE_COLLISION');

      // G. Past price preservation & NULL for variant without observations
      const [v17Obs] = await sequelize.query('SELECT * FROM price_observations WHERE variant_id = :vid', { replacements: { vid: v17 } });
      assert.equal(v17Obs.length, 0);
      assert.equal(smartphoneCatalog.selectBestPrice(v17Obs, nextCycle).selected, null);
    } finally {
      if (createdVariantIds.length) {
        await sequelize.query('DELETE FROM price_observations WHERE variant_id IN (:ids)', { replacements: { ids: createdVariantIds } }).catch(() => {});
        await sequelize.query('DELETE FROM smartphone_variants WHERE id IN (:ids)', { replacements: { ids: createdVariantIds } }).catch(() => {});
      }
      if (createdPhoneIds.length) {
        await sequelize.query('DELETE FROM smartphones WHERE id IN (:ids)', { replacements: { ids: createdPhoneIds } }).catch(() => {});
      }
      if (createdCatalogSkuIds.length) {
        await sequelize.query('DELETE FROM catalog_price_observations WHERE sku_id IN (:ids)', { replacements: { ids: createdCatalogSkuIds } }).catch(() => {});
        await sequelize.query('DELETE FROM catalog_skus WHERE id IN (:ids)', { replacements: { ids: createdCatalogSkuIds } }).catch(() => {});
      }
      if (createdCatalogModelIds.length) {
        await sequelize.query('DELETE FROM catalog_models WHERE id IN (:ids)', { replacements: { ids: createdCatalogModelIds } }).catch(() => {});
      }
      await sequelize.close();
    }
  }
);
