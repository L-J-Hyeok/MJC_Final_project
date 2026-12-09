'use strict';
const express = require('express');
const wrap = require('../http/async-handler');
const { QueryTypes } = require('sequelize');
const connection = require('../db/connection');
const { categories } = require('../services/catalog-validation');
const { fail, id, integer, object, str } = require('../services/smartphone-catalog');
const publication = require('../services/product-publication');
const { buildCandidatePriceObject } = require('../services/smartphone-price-preview');
const phones = require('./smartphones');
const { priceAvailability } = require('../services/catalog-price-availability');
const comparisonService = require('../services/catalog-comparison');
const smartphonePerformance = require('../services/smartphone-performance');
const catalogPerformance = require('../services/catalog-performance');
const priceHistory = require('../services/price-history');
const { resolveProductImageUrl, resolveProductImages } = require('../services/product-image-resolver');

const CATEGORIES_CACHE_TTL_MS = 60 * 1000;
let cachedCategoriesPayload = null;
let cachedCategoriesAtMs = 0;

const router = express.Router();
const select = (db, sql, replacements) => db.query(sql, { replacements, type: QueryTypes.SELECT });
const amount = value => value == null ? null : Number(value);
const json = value => typeof value === 'string' ? JSON.parse(value) : value;
const publicModel = "m.publication_status = 'public' AND m.verification_status = 'verified' AND m.is_test IS FALSE";
const publicSku = "k.publication_status = 'public' AND k.verification_status = 'verified'";

function categoryCode(value) {
  if (!Object.hasOwn(categories, value)) throw fail('NOT_FOUND', 404);
  return value;
}

function currency(query) {
  if (query.currency === undefined) return 'KRW';
  if (typeof query.currency !== 'string' || !/^[A-Z]{3}$/.test(query.currency)) throw fail();
  return query.currency;
}

function paging(query, extra) {
  object(query, ['limit', 'after', 'sort', ...extra]);
  const direction = query.sort === 'id_desc' ? 'DESC' : 'ASC';
  if (query.sort !== undefined && !['id_asc', 'id_desc'].includes(query.sort)) throw fail();
  const raw = query.limit ?? '30';
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,2}$/.test(raw)) throw fail();
  const limit = integer(Number(raw), 1, 100);
  return { direction, limit, after: query.after === undefined ? null : id(query.after) };
}

function page(rows, limit, key) {
  const data = rows.slice(0, limit);
  return { data, next_cursor: rows.length > limit ? data.at(-1)[key] : null };
}

function source(name, url, verifiedAt) {
  return { name, url, verified_at: verifiedAt, verification_status: 'verified' };
}

function modelDto(row, category) {
  return {
    model_id: String(row.model_id), category, brand: row.brand, model_name: row.model_name,
    model_number: row.model_number, released_on: row.released_on, weight_g: amount(row.weight_g),
    official_product_url: row.official_product_url, sale_status: row.sale_status,
    image_url: resolveProductImageUrl({ category, brand: row.brand, model_number: row.model_number, model_name: row.model_name }),
    specifications: json(row.specifications), source: source(row.source_name, row.source_url, row.verified_at)
  };
}

function skuDto(row, price) {
  const cat = row.category || (row.smartphone_id != null ? 'smartphone' : null);
  const code = row.model_number || row.domestic_model_number;
  const { variant_image_url: variantImageUrl, image_url: imageUrl } = cat
    ? resolveProductImages({
        category: cat,
        brand: row.brand,
        model_number: code,
        model_name: row.model_name,
        color: row.color
      })
    : { variant_image_url: null, image_url: null };
  return {
    sku_id: String(row.sku_id), model_id: String(row.model_id), sku_code: row.sku_code,
    manufacturer_part_number: row.manufacturer_part_number, storage_gb: amount(row.storage_gb),
    ram_gb: amount(row.ram_gb), color: row.color, connectivity: row.connectivity,
    options: json(row.options), sale_status: row.sale_status,
    variant_image_url: variantImageUrl,
    image_url: imageUrl,
    reference_price: price,
    source: source(row.source_name, row.source_url, row.verified_at)
  };
}

async function models(db, category, { modelId = null, modelIds = null, direction = 'ASC', after = null, limit = 1, brand = null, q = null } = {}) {
  const smartphone = category === 'smartphone';
  const alias = smartphone ? 's' : 'm';
  const jsonObject = db.getDialect?.() === 'postgres' ? 'jsonb_build_object' : 'JSON_OBJECT';
  const columns = smartphone ? `
    s.domestic_model_number AS model_number, s.released_on_kr AS released_on, 'unknown' AS sale_status,
    ${jsonObject}('os', s.os, 'chipset', s.chipset, 'screen_inches', s.screen_inches,
      'refresh_hz', s.refresh_hz, 'battery_mah', s.battery_mah, 'supports_5g',
      CASE WHEN s.supports_5g IS NOT NULL THEN s.supports_5g IS TRUE END, 'wireless_charging',
      CASE WHEN s.wireless_charging IS NOT NULL THEN s.wireless_charging IS TRUE END, 'details', s.details_json) AS specifications
  ` : 'm.model_number, m.released_on, m.sale_status, m.specs_json AS specifications';
  const where = smartphone
    ? `s.brand IN ('apple','samsung') AND EXISTS (SELECT 1 FROM smartphone_variants v
        WHERE v.smartphone_id = s.id AND ${await publication.sql(db)})`
    : `m.category_code = :category AND ${publicModel}`;
  const modelNumber = smartphone ? 's.domestic_model_number' : 'm.model_number';
  const comparison = direction === 'ASC' ? '>' : '<';
  const idsFilter = Array.isArray(modelIds) && modelIds.length ? `AND ${alias}.id IN (:modelIds)` : '';
  const rowLimit = Array.isArray(modelIds) && modelIds.length ? modelIds.length : limit + 1;
  const rows = await select(db, `
    SELECT NULLIF(CONCAT('', ${alias}.id), '') AS model_id, ${alias}.brand, ${alias}.model_name,
      ${alias}.weight_g, ${alias}.official_product_url, ${alias}.source_name, ${alias}.source_url,
      ${alias}.verified_at, ${columns}
    FROM ${smartphone ? 'smartphones s' : 'catalog_models m'}
    WHERE ${where} AND (:modelId IS NULL OR ${alias}.id = CAST(:modelId AS DECIMAL(20,0)))
      ${idsFilter}
      AND (:after IS NULL OR ${alias}.id ${comparison} CAST(:after AS DECIMAL(20,0)))
      AND (:brand IS NULL OR ${alias}.brand = :brand)
      AND (:q IS NULL OR POSITION(LOWER(:q) IN LOWER(${alias}.model_name)) > 0 OR POSITION(LOWER(:q) IN LOWER(${modelNumber})) > 0)
    ORDER BY ${alias}.id ${direction} LIMIT :rowLimit
  `, { category, modelId, ...(idsFilter ? { modelIds } : {}), after, brand, q, rowLimit });
  return rows.map(row => {
    const result = modelDto(row, category);
    if (smartphone) {
      for (const field of ['supports_5g', 'wireless_charging']) {
        if (result.specifications[field] != null) result.specifications[field] = Boolean(result.specifications[field]);
      }
    }
    return result;
  });
}

async function storedPrices(db, modelIdOrIds, targets, priceCurrency) {
  if (!targets.length) return new Map();
  const isMulti = Array.isArray(modelIdOrIds);
  if (isMulti && !modelIdOrIds.length) return new Map();
  const modelClause = isMulti ? 'model_id IN (:modelIds)' : 'model_id = CAST(:modelId AS DECIMAL(20,0))';
  const rows = await select(db, `
    SELECT NULLIF(CONCAT('', model_id), '') AS model_id, target_key, NULLIF(CONCAT('', id), '') AS observation_id,
      seller_name, NULLIF(CONCAT('', amount_minor), '') AS amount_minor, currency, product_url, observed_at, checked_at
    FROM (
      SELECT p.*, ROW_NUMBER() OVER (PARTITION BY model_id, target_key ORDER BY observed_at DESC, id DESC) AS price_rank
      FROM catalog_price_observations p
      WHERE ${modelClause} AND currency = :priceCurrency AND target_key IN (:targets)
        AND status = 'normal' AND observed_at <= CURRENT_TIMESTAMP(3) AND checked_at <= CURRENT_TIMESTAMP(3)
    ) ranked WHERE price_rank = 1
  `, { ...(isMulti ? { modelIds: modelIdOrIds } : { modelId: modelIdOrIds }), targets, priceCurrency });
  return new Map(rows.map(({ model_id: mid, target_key: target, ...row }) => {
    let isDanawa = false;
    try { isDanawa = Boolean(row.product_url) && new URL(row.product_url).hostname === 'prod.danawa.com'; } catch { isDanawa = false; }
    return [
      isMulti ? `${mid}:${target}` : target,
      {
        ...row, scope: target === 'model' ? 'model' : target.startsWith('s:') ? 'sku' : 'group',
        label: '수집 당시 참고 가격', price_source: isDanawa ? 'danawa_reference' : 'seller_reference'
      }
    ];
  }));
}

function toSmartphoneSkuDto(row, observations) {
  const price = buildCandidatePriceObject(row, observations.get(row.variant_id) || [], {}).selected;
  return skuDto({
    ...row, category: 'smartphone', sku_id: row.variant_id, model_id: row.smartphone_id, sku_code: null,
    manufacturer_part_number: null, connectivity: null, options: {}, sale_status: 'unknown',
    source_name: row.variant_source_name, source_url: row.variant_source_url, verified_at: row.variant_verified_at
  }, price?.observed_at ? {
    observation_id: price.observation_id, seller_name: price.seller_name,
    amount_minor: String(price.amount_krw), currency: 'KRW', product_url: price.danawa_product_url || price.source_url,
    observed_at: price.observed_at, checked_at: price.checked_at, scope: 'capacity_common',
    label: '수집 당시 참고 가격', price_source: price.price_source
  } : null);
}

async function skus(db, category, modelId, { direction, after, limit, skuId = null }, priceCurrency) {
  const comparison = direction === 'ASC' ? '>' : '<';
  if (category === 'smartphone') {
    const rows = await select(db, `${phones.VARIANT_JOIN_SQL}
      WHERE s.id = CAST(:modelId AS DECIMAL(20,0)) AND s.brand IN ('apple','samsung') AND ${await publication.sql(db)}
        AND (:skuId IS NULL OR v.id = CAST(:skuId AS DECIMAL(20,0)))
        AND (:after IS NULL OR v.id ${comparison} CAST(:after AS DECIMAL(20,0))) ORDER BY v.id ${direction} LIMIT :rowLimit`,
    { modelId, after, skuId, rowLimit: limit + 1 });
    const result = page(rows, limit, 'variant_id');
    const observations = priceCurrency === 'KRW'
      ? await phones.fetchPricesByVariantIds(result.data.map(row => row.variant_id), undefined, { comparison: true })
      : new Map();
    return { ...result, data: result.data.map(row => toSmartphoneSkuDto(row, observations)) };
  }

  const rows = await select(db, `
    SELECT NULLIF(CONCAT('', k.id), '') AS sku_id, NULLIF(CONCAT('', k.model_id), '') AS model_id, k.sku_code,
      m.category_code AS category, m.brand, m.model_name, m.model_number,
      k.manufacturer_part_number, k.storage_gb, k.ram_gb, k.color, k.connectivity, k.options_json AS options,
      k.sale_status, NULLIF(CONCAT('', k.price_group_id), '') AS price_group_id, k.source_name, k.source_url, k.verified_at
    FROM catalog_skus k JOIN catalog_models m ON m.id = k.model_id
    WHERE m.id = CAST(:modelId AS DECIMAL(20,0)) AND m.category_code = :category AND ${publicModel} AND ${publicSku}
      AND (:skuId IS NULL OR k.id = CAST(:skuId AS DECIMAL(20,0)))
      AND (:after IS NULL OR k.id ${comparison} CAST(:after AS DECIMAL(20,0)))
    ORDER BY k.id ${direction} LIMIT :rowLimit
  `, { category, modelId, after, skuId, rowLimit: limit + 1 });
  const result = page(rows, limit, 'sku_id');
  const targets = new Set(result.data.flatMap(row => [
    's:' + row.sku_id, ...(row.price_group_id == null ? [] : ['g:' + row.price_group_id])
  ]));
  const prices = await storedPrices(db, modelId, [...targets], priceCurrency);
  return { ...result, data: result.data.map(row => {
    const price = prices.get('s:' + row.sku_id) ?? prices.get('g:' + row.price_group_id) ?? null;
    return { ...skuDto(row, price), ...priceAvailability(row, price) };
  }) };
}

async function compareItems(db, category, selections, priceCurrency) {
  const modelIds = [...new Set(selections.map(s => s.modelId))];
  const skuIds = [...new Set(selections.map(s => s.skuId))];
  const modelList = await models(db, category, { modelIds });
  const modelMap = new Map(modelList.map(m => [m.model_id, m]));
  if (modelIds.some(idValue => !modelMap.has(idValue))) throw fail('NOT_FOUND', 404);

  const skuMap = new Map();
  if (category === 'smartphone') {
    const rows = await select(db, `${phones.VARIANT_JOIN_SQL}
      WHERE s.id IN (:modelIds) AND v.id IN (:skuIds) AND s.brand IN ('apple','samsung') AND ${await publication.sql(db)}`,
    { modelIds, skuIds });
    const observations = priceCurrency === 'KRW' && rows.length
      ? await phones.fetchPricesByVariantIds(rows.map(row => row.variant_id), undefined, { comparison: true })
      : new Map();
    for (const row of rows) {
      skuMap.set(`${row.smartphone_id}:${row.variant_id}`, toSmartphoneSkuDto(row, observations));
    }
  } else {
    const rows = await select(db, `
      SELECT NULLIF(CONCAT('', k.id), '') AS sku_id, NULLIF(CONCAT('', k.model_id), '') AS model_id, k.sku_code,
        m.category_code AS category, m.brand, m.model_name, m.model_number,
        k.manufacturer_part_number, k.storage_gb, k.ram_gb, k.color, k.connectivity, k.options_json AS options,
        k.sale_status, NULLIF(CONCAT('', k.price_group_id), '') AS price_group_id, k.source_name, k.source_url, k.verified_at
      FROM catalog_skus k JOIN catalog_models m ON m.id = k.model_id
      WHERE m.id IN (:modelIds) AND k.id IN (:skuIds) AND m.category_code = :category AND ${publicModel} AND ${publicSku}
    `, { category, modelIds, skuIds });
    const targets = [...new Set(rows.flatMap(row => [
      's:' + row.sku_id, ...(row.price_group_id == null ? [] : ['g:' + row.price_group_id])
    ]))];
    const prices = await storedPrices(db, modelIds, targets, priceCurrency);
    for (const row of rows) {
      const price = prices.get(`${row.model_id}:s:${row.sku_id}`) ?? prices.get(`${row.model_id}:g:${row.price_group_id}`) ?? null;
      skuMap.set(`${row.model_id}:${row.sku_id}`, { ...skuDto(row, price), ...priceAvailability(row, price) });
    }
  }

  return selections.map(({ modelId, skuId }) => {
    const model = modelMap.get(modelId);
    const sku = skuMap.get(`${modelId}:${skuId}`);
    if (!model || !sku) throw fail('NOT_FOUND', 404);
    return { model, sku };
  });
}

router.get('/categories', wrap(async (req, res) => {
  const bypassCache = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
  if (!bypassCache && cachedCategoriesPayload && Date.now() - cachedCategoriesAtMs < CATEGORIES_CACHE_TTL_MS) {
    return res.json(cachedCategoriesPayload);
  }
  const db = connection.getDatabase();
  const [phoneRow] = await select(db, `
    SELECT COUNT(DISTINCT s.id) AS cnt
    FROM smartphones s
    WHERE s.brand IN ('apple','samsung')
      AND EXISTS (SELECT 1 FROM smartphone_variants v WHERE v.smartphone_id = s.id AND ${await publication.sql(db)})
  `);
  const catalogRows = await select(db, `
    SELECT m.category_code AS code, COUNT(*) AS cnt
    FROM catalog_models m
    WHERE ${publicModel}
    GROUP BY m.category_code
  `);
  const counts = new Map([['smartphone', Number(phoneRow?.cnt || 0)]]);
  for (const row of catalogRows) {
    counts.set(row.code, Number(row.cnt || 0));
  }
  const payload = {
    data: Object.entries(categories).map(([code, label]) => ({
      code,
      label,
      model_count: counts.get(code) ?? 0
    }))
  };
  if (!bypassCache) {
    cachedCategoriesPayload = payload;
    cachedCategoriesAtMs = Date.now();
  }
  res.json(payload);
}));

router.get('/:category/models', wrap(async (req, res) => {
  const category = categoryCode(req.params.category);
  const pagingOptions = paging(req.query, ['brand', 'q']);
  const brand = str(req.query.brand, 80, true);
  const q = str(req.query.q, 120, true);
  const db = connection.getDatabase();
  const data = await models(db, category, { ...pagingOptions, brand, q });
  const paged = page(data, pagingOptions.limit, 'model_id');
  if (category !== 'smartphone' && paged.data.length) {
    const modelIds = paged.data.map(item => item.model_id);
    const priceRows = await select(db, `
      SELECT NULLIF(CONCAT('', p.model_id), '') AS model_id,
        MIN(p.amount_minor) AS min_amount_minor
      FROM (
        SELECT model_id, target_key, amount_minor,
          ROW_NUMBER() OVER (PARTITION BY model_id, target_key ORDER BY observed_at DESC, id DESC) AS price_rank
        FROM catalog_price_observations
        WHERE model_id IN (:modelIds) AND currency = 'KRW' AND status = 'normal'
          AND observed_at <= CURRENT_TIMESTAMP(3) AND checked_at <= CURRENT_TIMESTAMP(3)
      ) p
      WHERE p.price_rank = 1
      GROUP BY p.model_id
    `, { modelIds });
    const priceByModelId = new Map(priceRows.map(r => [String(r.model_id), amount(r.min_amount_minor)]));
    paged.data = paged.data.map(item => ({
      ...item,
      representative_price_krw: priceByModelId.get(item.model_id) ?? null
    }));
  }
  res.json(paged);
}));

router.get('/:category/models/:modelId', wrap(async (req, res) => {
  const category = categoryCode(req.params.category);
  const modelId = id(req.params.modelId);
  object(req.query, ['currency']);
  const priceCurrency = currency(req.query);
  const db = connection.getDatabase();
  const [model] = await models(db, category, { modelId });
  if (!model) throw fail('NOT_FOUND', 404);
  const prices = category === 'smartphone' ? new Map() : await storedPrices(db, modelId, ['model'], priceCurrency);
  res.json({ data: { ...model, reference_price: prices.get('model') ?? null } });
}));

router.get('/:category/models/:modelId/price-history', wrap(async (req, res) => {
  const category = categoryCode(req.params.category);
  const modelId = id(req.params.modelId);
  object(req.query, ['range', 'sku_id']);
  const skuId = req.query.sku_id === undefined ? null : id(req.query.sku_id);
  const db = connection.getDatabase();
  const data = category === 'smartphone'
    ? await priceHistory.getSmartphonePriceHistory(db, skuId, { range: req.query.range, modelId })
    : await priceHistory.getCatalogPriceHistory(db, category, modelId, { range: req.query.range, skuId });
  res.json({ data });
}));

router.get('/:category/models/:modelId/skus', wrap(async (req, res) => {
  const category = categoryCode(req.params.category);
  const modelId = id(req.params.modelId);
  const pagingOptions = paging(req.query, ['currency']);
  const priceCurrency = currency(req.query);
  const db = connection.getDatabase();
  if (!(await models(db, category, { modelId })).length) throw fail('NOT_FOUND', 404);
  res.json(await skus(db, category, modelId, pagingOptions, priceCurrency));
}));

router.get('/:category/compare', wrap(async (req, res) => {
  const category = categoryCode(req.params.category);
  object(req.query, ['items', 'currency']);
  const selections = comparisonService.parseSelections(req.query.items);
  const priceCurrency = currency(req.query);
  const db = connection.getDatabase();
  const items = await compareItems(db, category, selections, priceCurrency);
  const performanceMeasurements = category === 'smartphone'
    ? await smartphonePerformance.loadVerified(
        db,
        items.map(({ model, sku }) => ({ smartphone_id: model.model_id, variant_id: sku.sku_id }))
      )
    : await catalogPerformance.loadVerified(
        db,
        category,
        items.map(({ model, sku }) => ({ model_id: model.model_id, sku_id: sku.sku_id }))
      );
  res.json({ data: comparisonService.compare(category, items, { performanceMeasurements }) });
}));

module.exports = router;
