'use strict';

require('../config/loadEnv');

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const connection = require('../db/connection');
const pcCatalog = require('../services/pc/catalog');
const { isPriceReasonable } = require('./sync-pc-danawa-prices');

const SQL_PATH = path.resolve(__dirname, '../db/migrations/postgres/006-pc-catalog.sql');
const PARTS_PATH = path.resolve(__dirname, '../data/pc/pc-parts-catalog.json');
const BENCH_PATH = path.resolve(__dirname, '../data/pc/pc-part-benchmarks.json');

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

async function main() {
  const db = connection.getDatabase();

  // 1. Apply 006-pc-catalog.sql idempotently (creates only 4 PC tables)
  const ddl = fs.readFileSync(SQL_PATH, 'utf8');
  await db.query(ddl);
  console.log('[1/4] Applied 006-pc-catalog.sql (4 PC tables ensured)');

  const partsRaw = JSON.parse(fs.readFileSync(PARTS_PATH, 'utf8'));
  const benchRaw = JSON.parse(fs.readFileSync(BENCH_PATH, 'utf8'));
  const parts = partsRaw.parts || [];
  const benchmarks = benchRaw.benchmarks || [];

  // 2. Upsert pc_parts (resolve actual DB id & guard danawa_pcode UNIQUE conflicts)
  const tx = await db.transaction();
  const resolvedPartIdByJsonId = new Map();
  try {
    const [existingRows] = await db.query(
      `SELECT id, canonical_key, danawa_pcode FROM public.pc_parts`,
      { transaction: tx }
    );
    const existingPcodeOwner = new Map();
    for (const row of existingRows) {
      if (row.danawa_pcode) existingPcodeOwner.set(String(row.danawa_pcode), row.canonical_key);
    }

    let upsertedParts = 0;
    const seenPcodes = new Set();
    for (const p of parts) {
      const canonicalKey = String(p.canonical_key).slice(0, 160);
      const rawPcode = p.danawa_pcode ? String(p.danawa_pcode) : null;
      const ownedByOther = rawPcode && existingPcodeOwner.has(rawPcode) && existingPcodeOwner.get(rawPcode) !== canonicalKey;
      const pcode = rawPcode && !seenPcodes.has(rawPcode) && !ownedByOther ? rawPcode : null;
      if (pcode) seenPcodes.add(pcode);
      const opendbId = p.opendb_id && UUID_RX.test(String(p.opendb_id)) ? String(p.opendb_id) : null;
      const year = Number.isInteger(p.released_year) && p.released_year >= 2015 && p.released_year <= 2035 ? p.released_year : null;
      const pubStatus = p.publication_status === 'public' ? 'public' : 'private';
      const verStatus = ['verified', 'partial', 'unverified', 'rejected'].includes(p.verification_status) ? p.verification_status : 'verified';
      const imgSource = ['official_brand', 'danawa_verified', 'series_fallback', 'none'].includes(p.image_source) ? p.image_source : 'none';

      const [upsertedRows] = await db.query(
        `INSERT INTO public.pc_parts (
          id, canonical_key, opendb_id, category, brand, model_name, model_code, series,
          danawa_pcode, image_url, image_source, released_year, publication_status,
          verification_status, is_test, specs_json, sources_json
        ) VALUES (
          :id, :canonical_key, :opendb_id, :category, :brand, :model_name, :model_code, :series,
          :danawa_pcode, :image_url, :image_source, :released_year, :publication_status,
          :verification_status, :is_test, CAST(:specs_json AS jsonb), CAST(:sources_json AS jsonb)
        )
        ON CONFLICT (canonical_key) DO UPDATE SET
          opendb_id = EXCLUDED.opendb_id,
          category = EXCLUDED.category,
          brand = EXCLUDED.brand,
          model_name = EXCLUDED.model_name,
          model_code = EXCLUDED.model_code,
          series = EXCLUDED.series,
          danawa_pcode = EXCLUDED.danawa_pcode,
          image_url = EXCLUDED.image_url,
          image_source = EXCLUDED.image_source,
          released_year = EXCLUDED.released_year,
          publication_status = EXCLUDED.publication_status,
          verification_status = EXCLUDED.verification_status,
          is_test = EXCLUDED.is_test,
          specs_json = EXCLUDED.specs_json,
          sources_json = EXCLUDED.sources_json
        RETURNING id`,
        {
          transaction: tx,
          replacements: {
            id: Number(p.id),
            canonical_key: canonicalKey,
            opendb_id: opendbId,
            category: String(p.category).slice(0, 16),
            brand: String(p.brand).slice(0, 60),
            model_name: String(p.model_name).slice(0, 200),
            model_code: p.model_code ? String(p.model_code).slice(0, 120) : null,
            series: p.series ? String(p.series).slice(0, 120) : null,
            danawa_pcode: pcode,
            image_url: p.image_url ? String(p.image_url) : null,
            image_source: imgSource,
            released_year: year,
            publication_status: pubStatus,
            verification_status: verStatus,
            is_test: Boolean(p.is_test),
            specs_json: JSON.stringify(p.specs_json || {}),
            sources_json: JSON.stringify(Array.isArray(p.sources_json) ? p.sources_json : [])
          }
        }
      );
      if (upsertedRows?.[0]?.id != null) {
        resolvedPartIdByJsonId.set(Number(p.id), Number(upsertedRows[0].id));
      }
      upsertedParts++;
    }

    await db.query(
      `SELECT setval(pg_get_serial_sequence('public.pc_parts', 'id'), COALESCE((SELECT MAX(id) FROM public.pc_parts), 1), true)`,
      { transaction: tx }
    );
    console.log(`[2/4] Upserted pc_parts: ${upsertedParts}`);

    // 3. Upsert pc_part_benchmarks
    let upsertedBench = 0;
    for (const b of benchmarks) {
      await db.query(
        `INSERT INTO public.pc_part_benchmarks (
          part_id, category, metric, evidence_kind, graphics_api,
          method_name, method_version, test_conditions, device_settings,
          measured_value, unit, source_name, source_url, measured_on, checked_on,
          verification_status, protocol_key, observation_key
        ) VALUES (
          :part_id, :category, :metric, :evidence_kind, :graphics_api,
          :method_name, :method_version, :test_conditions, :device_settings,
          :measured_value, :unit, :source_name, :source_url, :measured_on, :checked_on,
          :verification_status, :protocol_key, :observation_key
        )
        ON CONFLICT (observation_key) DO UPDATE SET
          measured_value = EXCLUDED.measured_value,
          checked_on = EXCLUDED.checked_on,
          verification_status = EXCLUDED.verification_status`,
        {
          transaction: tx,
          replacements: {
            part_id: resolvedPartIdByJsonId.get(Number(b.part_id)) ?? Number(b.part_id),
            category: String(b.category),
            metric: String(b.metric),
            evidence_kind: b.evidence_kind || 'device_measured',
            graphics_api: b.graphics_api || null,
            method_name: String(b.method_name),
            method_version: String(b.method_version),
            test_conditions: String(b.test_conditions),
            device_settings: String(b.device_settings),
            measured_value: Number(b.measured_value),
            unit: String(b.unit),
            source_name: String(b.source_name),
            source_url: String(b.source_url),
            measured_on: String(b.measured_on),
            checked_on: String(b.checked_on),
            verification_status: b.verification_status || 'verified',
            protocol_key: String(b.protocol_key),
            observation_key: String(b.observation_key)
          }
        }
      );
      upsertedBench++;
    }
    console.log(`[3/4] Upserted pc_part_benchmarks: ${upsertedBench}`);

    // 4. Upsert pc_part_price_observations for parts with valid & reasonable reference price
    let upsertedPrices = 0;
    let skippedOutliers = 0;
    for (const p of parts) {
      const rp = p.reference_price;
      if (!rp || !Number.isSafeInteger(rp.amount_krw) || rp.amount_krw <= 0) continue;
      if (!isPriceReasonable(p, rp.amount_krw)) {
        skippedOutliers++;
        continue;
      }
      const targetPartId = resolvedPartIdByJsonId.get(Number(p.id)) ?? Number(p.id);
      const observedAt = rp.observed_at ? new Date(rp.observed_at) : new Date();
      const expiresAt = rp.expires_at && new Date(rp.expires_at) > observedAt
        ? new Date(rp.expires_at)
        : new Date(observedAt.getTime() + 24 * 60 * 60 * 1000);
      const productUrl = rp.product_url || (p.danawa_pcode ? `https://prod.danawa.com/info/?pcode=${p.danawa_pcode}` : 'https://www.danawa.com/');
      const obsKey = sha256(`pc-price:${targetPartId}:${p.danawa_pcode || 'none'}:${rp.amount_krw}:${observedAt.toISOString().slice(0, 10)}`);

      await db.query(
        `INSERT INTO public.pc_part_price_observations (
          part_id, danawa_pcode, price_source, source_name, product_url,
          seller_name, amount_krw, shipping_krw, currency, observed_at,
          expires_at, status, conditions_text, observation_key
        ) VALUES (
          :part_id, :danawa_pcode, :price_source, :source_name, :product_url,
          :seller_name, :amount_krw, :shipping_krw, 'KRW', :observed_at,
          :expires_at, 'normal', :conditions_text, :observation_key
        )
        ON CONFLICT (observation_key) DO UPDATE SET
          amount_krw = EXCLUDED.amount_krw,
          product_url = EXCLUDED.product_url,
          observed_at = EXCLUDED.observed_at,
          expires_at = EXCLUDED.expires_at,
          checked_at = CURRENT_TIMESTAMP(3)`,
        {
          transaction: tx,
          replacements: {
            part_id: targetPartId,
            danawa_pcode: p.danawa_pcode ? String(p.danawa_pcode) : null,
            price_source: rp.price_source || 'danawa_reference',
            source_name: rp.source_name || '다나와',
            product_url: productUrl,
            seller_name: null,
            amount_krw: Number(rp.amount_krw),
            shipping_krw: rp.shipping_krw != null ? Number(rp.shipping_krw) : null,
            observed_at: observedAt.toISOString(),
            expires_at: expiresAt.toISOString(),
            conditions_text: p.danawa_matched_name ? String(p.danawa_matched_name).slice(0, 300) : null,
            observation_key: obsKey
          }
        }
      );
      upsertedPrices++;
    }
    // Mark any pre-existing outlier observations in DB as invalid so they cannot distort live builds
    const [activeObsRows] = await db.query(
      `SELECT po.id AS obs_id, po.amount_krw, p.category, p.specs_json
       FROM public.pc_part_price_observations po
       JOIN public.pc_parts p ON p.id = po.part_id
       WHERE po.status = 'normal'`,
      { transaction: tx }
    );
    const invalidObsIds = [];
    for (const row of activeObsRows) {
      if (!isPriceReasonable({ category: row.category, specs_json: row.specs_json || {} }, Number(row.amount_krw))) {
        invalidObsIds.push(Number(row.obs_id));
      }
    }
    if (invalidObsIds.length > 0) {
      await db.query(
        `UPDATE public.pc_part_price_observations SET status = 'invalid', checked_at = CURRENT_TIMESTAMP(3) WHERE id IN (:ids)`,
        { transaction: tx, replacements: { ids: invalidObsIds } }
      );
    }
    console.log(`[4/4] Upserted pc_part_price_observations: ${upsertedPrices} (skipped outliers: ${skippedOutliers}, invalidated legacy DB outliers: ${invalidObsIds.length})`);

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  // Verify live syncCatalogFromDb returns supabase_db for both parts & games
  const { catalog, hadTransientError } = await pcCatalog.syncCatalogFromDb(db);
  console.log('LIVE_SYNC_CHECK:', JSON.stringify({ dataSource: catalog.dataSource, hadTransientError, totalParts: catalog.parts.length }));

  await db.close();
}

main().catch(err => {
  console.error('IMPORT_FAILED:', err.message);
  process.exit(1);
});
