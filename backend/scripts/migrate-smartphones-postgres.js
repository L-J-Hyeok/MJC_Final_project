'use strict';

/**
 * Supabase PostgreSQL 스마트폰 데이터 이관 스크립트 (총 498건)
 * 대상 파일:
 * - backend/data/smartphones.json (53건)
 * - backend/data/smartphone_variants.json (352건)
 * - backend/data/price_observations.json (93건)
 *
 * 안전 원칙:
 * - 단일 트랜잭션 (성공 시 COMMIT, 실패 시 전체 ROLLBACK)
 * - 원본 ID 보존 및 완료 후 Identity Sequence 동기화
 * - 생성 컬럼(ram_identity_gb) INSERT 제외
 * - 기존 데이터가 존재하면 삭제/덮어쓰기 없이 즉시 중단
 */

const fs = require('node:fs');
const path = require('node:path');
const connection = require('../db/connection');

const DATA_DIR = path.resolve(__dirname, '../data');

function toBoolRequired(val, fieldName, rowId) {
  if (val === true || val === 1 || val === '1') return true;
  if (val === false || val === 0 || val === '0') return false;
  throw new Error(`INVALID_REQUIRED_BOOLEAN: ${fieldName} at id=${rowId} (got ${val})`);
}

function toBoolNullable(val, fieldName, rowId) {
  if (val === null || val === undefined) return null;
  return toBoolRequired(val, fieldName, rowId);
}

function toJsonObjectNullable(val, fieldName, rowId) {
  if (val === null || val === undefined) return null;
  let parsed = val;
  if (typeof val === 'string') {
    try {
      parsed = JSON.parse(val);
    } catch (_) {
      throw new Error(`INVALID_JSON_STRING: ${fieldName} at id=${rowId}`);
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`JSON_NOT_OBJECT: ${fieldName} at id=${rowId}`);
  }
  return parsed;
}

function loadAndValidateData() {
  const phonesRaw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'smartphones.json'), 'utf8'));
  const variantsRaw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'smartphone_variants.json'), 'utf8'));
  const pricesRaw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'price_observations.json'), 'utf8'));

  if (phonesRaw.length !== 53 || variantsRaw.length !== 352 || pricesRaw.length !== 93) {
    throw new Error(
      `UNEXPECTED_COUNTS: phones=${phonesRaw.length}, variants=${variantsRaw.length}, prices=${pricesRaw.length}`
    );
  }

  const phoneIds = new Set();
  const phones = phonesRaw.map((p) => {
    const id = Number(p.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error(`INVALID_PHONE_ID: ${p.id}`);
    if (phoneIds.has(id)) throw new Error(`DUPLICATE_PHONE_ID: ${id}`);
    phoneIds.add(id);

    return {
      id,
      brand: p.brand,
      model_name: p.model_name,
      domestic_model_number: p.domestic_model_number ?? null,
      released_on_kr: p.released_on_kr ?? null,
      os: p.os ?? null,
      chipset: p.chipset ?? null,
      screen_inches: p.screen_inches ?? null,
      refresh_hz: p.refresh_hz ?? null,
      battery_mah: p.battery_mah ?? null,
      weight_g: p.weight_g ?? null,
      supports_5g: toBoolNullable(p.supports_5g, 'supports_5g', id),
      wireless_charging: toBoolNullable(p.wireless_charging, 'wireless_charging', id),
      source_name: p.source_name ?? null,
      source_url: p.source_url ?? null,
      verified_at: p.verified_at ?? null,
      verified: toBoolRequired(p.verified, 'verified', id),
      is_test: toBoolRequired(p.is_test, 'is_test', id),
      official_product_url: p.official_product_url ?? null,
      details_json: toJsonObjectNullable(p.details_json, 'details_json', id),
      review_status: p.review_status || 'pending',
      review_metadata_json: toJsonObjectNullable(p.review_metadata_json, 'review_metadata_json', id)
    };
  });

  const variantIds = new Set();
  const variants = variantsRaw.map((v) => {
    const id = Number(v.id);
    const smartphoneId = Number(v.smartphone_id);
    if (!Number.isInteger(id) || id <= 0) throw new Error(`INVALID_VARIANT_ID: ${v.id}`);
    if (variantIds.has(id)) throw new Error(`DUPLICATE_VARIANT_ID: ${id}`);
    if (!phoneIds.has(smartphoneId)) throw new Error(`ORPHAN_VARIANT: id=${id}, smartphone_id=${smartphoneId}`);
    variantIds.add(id);

    // 생성 컬럼 ram_identity_gb는 의도적으로 제외
    return {
      id,
      smartphone_id: smartphoneId,
      storage_gb: Number(v.storage_gb),
      ram_gb: v.ram_gb === null || v.ram_gb === undefined ? null : Number(v.ram_gb),
      color: v.color || 'unspecified',
      source_name: v.source_name ?? null,
      source_url: v.source_url ?? null,
      verified_at: v.verified_at ?? null,
      verified: toBoolRequired(v.verified, 'verified', id),
      launch_price_krw: v.launch_price_krw === null || v.launch_price_krw === undefined ? null : Number(v.launch_price_krw),
      launch_price_metadata_json: toJsonObjectNullable(v.launch_price_metadata_json, 'launch_price_metadata_json', id),
      review_status: v.review_status || 'pending',
      review_metadata_json: toJsonObjectNullable(v.review_metadata_json, 'review_metadata_json', id)
    };
  });

  const priceIds = new Set();
  const prices = pricesRaw.map((pr) => {
    const id = Number(pr.id);
    const variantId = Number(pr.variant_id);
    if (!Number.isInteger(id) || id <= 0) throw new Error(`INVALID_PRICE_ID: ${pr.id}`);
    if (priceIds.has(id)) throw new Error(`DUPLICATE_PRICE_ID: ${id}`);
    if (!variantIds.has(variantId)) throw new Error(`ORPHAN_PRICE: id=${id}, variant_id=${variantId}`);
    priceIds.add(id);

    if (!(Number(pr.amount_krw) > 0)) throw new Error(`INVALID_AMOUNT_KRW: id=${id}`);
    if (new Date(pr.expires_at) <= new Date(pr.observed_at)) {
      throw new Error(`INVALID_PRICE_PERIOD: id=${id}`);
    }

    return {
      id,
      variant_id: variantId,
      source_name: pr.source_name,
      source_url: pr.source_url,
      seller_name: pr.seller_name,
      amount_krw: Number(pr.amount_krw),
      shipping_krw: pr.shipping_krw === null || pr.shipping_krw === undefined ? null : Number(pr.shipping_krw),
      observed_at: pr.observed_at,
      expires_at: pr.expires_at,
      conditions_text: pr.conditions_text,
      unconditional: toBoolRequired(pr.unconditional, 'unconditional', id),
      in_stock: toBoolRequired(pr.in_stock, 'in_stock', id),
      is_new: toBoolRequired(pr.is_new, 'is_new', id),
      is_unlocked: toBoolRequired(pr.is_unlocked, 'is_unlocked', id)
    };
  });

  return { phones, variants, prices };
}

async function migrateSmartphones({ apply = false } = {}) {
  const { phones, variants, prices } = loadAndValidateData();

  const db = await connection.connect();
  try {
    if (db.getDialect() !== 'postgres') {
      throw new Error('TARGET_DB_NOT_POSTGRES');
    }

    const [[dbInfo]] = await db.query('SELECT current_database() AS db_name');
    const host = String(db.config.host || '');
    const isSupabaseHost = host.endsWith('.supabase.com') || host.endsWith('.supabase.co');
    if (!isSupabaseHost) {
      throw new Error('TARGET_HOST_NOT_SUPABASE');
    }

    const [[phoneCnt]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.smartphones');
    const [[varCnt]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.smartphone_variants');
    const [[priceCnt]] = await db.query('SELECT COUNT(*)::int AS cnt FROM public.price_observations');

    if (phoneCnt.cnt > 0 || varCnt.cnt > 0 || priceCnt.cnt > 0) {
      return {
        mode: apply ? 'aborted' : 'dry-run',
        reason: 'EXISTING_SMARTPHONE_DATA_DETECTED',
        existingCounts: {
          smartphones: phoneCnt.cnt,
          smartphone_variants: varCnt.cnt,
          price_observations: priceCnt.cnt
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
          smartphones: phones.length,
          smartphone_variants: variants.length,
          price_observations: prices.length,
          total: phones.length + variants.length + prices.length
        }
      };
    }

    const tables = db.models;
    const inserted = await db.transaction(async (transaction) => {
      await tables.smartphones.bulkCreate(phones, { transaction, validate: false });
      await tables.smartphone_variants.bulkCreate(variants, { transaction, validate: false });
      await tables.price_observations.bulkCreate(prices, { transaction, validate: false });

      // Identity sequence 동기화
      await db.query(
        "SELECT setval(pg_get_serial_sequence('public.smartphones', 'id'), COALESCE((SELECT MAX(id) FROM public.smartphones), 1))",
        { transaction }
      );
      await db.query(
        "SELECT setval(pg_get_serial_sequence('public.smartphone_variants', 'id'), COALESCE((SELECT MAX(id) FROM public.smartphone_variants), 1))",
        { transaction }
      );
      await db.query(
        "SELECT setval(pg_get_serial_sequence('public.price_observations', 'id'), COALESCE((SELECT MAX(id) FROM public.price_observations), 1))",
        { transaction }
      );

      return {
        smartphones: phones.length,
        smartphone_variants: variants.length,
        price_observations: prices.length,
        total: phones.length + variants.length + prices.length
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
    const result = await migrateSmartphones({ apply });
    console.log(JSON.stringify(result, null, 2));
    if (result.mode === 'aborted') process.exitCode = 1;
  } catch (err) {
    console.error('SMARTPHONE_MIGRATION_FAILED:', err && err.message ? err.message : 'UNKNOWN_ERROR');
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { migrateSmartphones, loadAndValidateData };
