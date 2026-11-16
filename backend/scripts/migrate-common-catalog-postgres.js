'use strict';

/**
 * Supabase PostgreSQL 공통 카탈로그 이관 스크립트
 * 대상 데이터: backend/data/common-catalog-teammate-8-2-5.json
 * - catalog_models (64), catalog_skus (77), catalog_price_observations (56) = 총 197건
 * - catalog_categories (6개) 유지, catalog_admin_events 미생성
 * - 명시적 트랜잭션 사용 (실패 시 전체 ROLLBACK)
 * - 기존 데이터가 존재하면 덮어쓰기/삭제 없이 즉시 중단
 */

const fs = require('node:fs');
const path = require('node:path');
const connection = require('../db/connection');
const catalogImporter = require('../services/catalog-import');

const DEFAULT_JSON_PATH = path.resolve(__dirname, '../data/common-catalog-teammate-8-2-5.json');

async function migrateCommonCatalog({ apply = false, jsonPath = DEFAULT_JSON_PATH } = {}) {
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const prepared = catalogImporter.prepare(raw);

  const expectedModels = prepared.length;
  const expectedSkus = prepared.reduce((sum, entry) => sum + entry.skus.length, 0);
  const expectedPrices = prepared
    .flatMap((entry) => entry.skus)
    .reduce((sum, item) => sum + item.prices.length, 0);

  if (expectedModels !== 64 || expectedSkus !== 77 || expectedPrices !== 56) {
    throw new Error(
      `UNEXPECTED_SOURCE_COUNTS: models=${expectedModels}, skus=${expectedSkus}, prices=${expectedPrices}`
    );
  }

  const db = await connection.connect();
  try {
    if (db.getDialect() !== 'postgres') {
      throw new Error('TARGET_DB_NOT_POSTGRES');
    }

    // 비밀정보 노출 없이 대상 DB 식별정보 확인
    const [[dbInfo]] = await db.query('SELECT current_database() AS db_name');
    const host = String(db.config.host || '');
    const isSupabaseHost = host.endsWith('.supabase.com') || host.endsWith('.supabase.co');
    if (!isSupabaseHost) {
      throw new Error('TARGET_HOST_NOT_SUPABASE');
    }

    // 기존 데이터 존재 여부 확인 (존재 시 중단)
    const [[catRow]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.catalog_categories');
    const [[modRow]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.catalog_models');
    const [[skuRow]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.catalog_skus');
    const [[prcRow]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.catalog_price_observations');

    if (catRow.cnt !== 6) {
      throw new Error(`UNEXPECTED_CATALOG_CATEGORIES_COUNT: ${catRow.cnt}`);
    }
    if (modRow.cnt > 0 || skuRow.cnt > 0 || prcRow.cnt > 0) {
      return {
        mode: apply ? 'aborted' : 'dry-run',
        reason: 'EXISTING_CATALOG_DATA_DETECTED',
        existingCounts: {
          catalog_categories: catRow.cnt,
          catalog_models: modRow.cnt,
          catalog_skus: skuRow.cnt,
          catalog_price_observations: prcRow.cnt
        }
      };
    }

    if (!apply) {
      return {
        mode: 'dry-run',
        targetDialect: db.getDialect(),
        targetDatabase: dbInfo.db_name,
        isSupabaseHost,
        plannedInserts: {
          catalog_models: expectedModels,
          catalog_skus: expectedSkus,
          catalog_price_observations: expectedPrices,
          total: expectedModels + expectedSkus + expectedPrices
        }
      };
    }

    const tables = db.models;
    const inserted = await db.transaction(async (transaction) => {
      let modelsInserted = 0;
      let skusInserted = 0;
      let pricesInserted = 0;

      for (const entry of prepared) {
        const modelRow = await tables.catalog_models.create(
          {
            ...entry.model,
            is_test: false
          },
          { transaction }
        );
        modelsInserted++;

        for (const skuItem of entry.skus) {
          const skuRowCreated = await tables.catalog_skus.create(
            {
              ...skuItem.sku,
              model_id: modelRow.id,
              category_code: modelRow.category_code
            },
            { transaction }
          );
          skusInserted++;

          for (const priceItem of skuItem.prices) {
            await tables.catalog_price_observations.create(
              {
                ...priceItem.price,
                model_id: modelRow.id,
                sku_id: skuRowCreated.id,
                price_group_id: null,
                status: 'normal'
              },
              { transaction }
            );
            pricesInserted++;
          }
        }
      }

      if (modelsInserted !== 64 || skusInserted !== 77 || pricesInserted !== 56) {
        throw new Error(
          `INSERT_COUNT_MISMATCH: models=${modelsInserted}, skus=${skusInserted}, prices=${pricesInserted}`
        );
      }

      // Identity sequence 동기화
      await db.query(
        "SELECT setval(pg_get_serial_sequence('public.catalog_models', 'id'), COALESCE((SELECT MAX(id) FROM public.catalog_models), 1))",
        { transaction }
      );
      await db.query(
        "SELECT setval(pg_get_serial_sequence('public.catalog_skus', 'id'), COALESCE((SELECT MAX(id) FROM public.catalog_skus), 1))",
        { transaction }
      );
      await db.query(
        "SELECT setval(pg_get_serial_sequence('public.catalog_price_observations', 'id'), COALESCE((SELECT MAX(id) FROM public.catalog_price_observations), 1))",
        { transaction }
      );

      return {
        catalog_models: modelsInserted,
        catalog_skus: skusInserted,
        catalog_price_observations: pricesInserted,
        total: modelsInserted + skusInserted + pricesInserted
      };
    });

    return {
      mode: 'applied',
      targetDialect: db.getDialect(),
      targetDatabase: dbInfo.db_name,
      isSupabaseHost,
      inserted,
      sequencesSynchronized: true
    };
  } finally {
    await connection.close().catch(() => {});
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  try {
    const result = await migrateCommonCatalog({ apply });
    console.log(JSON.stringify(result, null, 2));
    if (result.mode === 'aborted') {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('MIGRATION_FAILED:', err && err.message ? err.message : 'UNKNOWN_ERROR');
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { migrateCommonCatalog };
