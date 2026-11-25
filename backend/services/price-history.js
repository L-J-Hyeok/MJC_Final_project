'use strict';

const { QueryTypes } = require('sequelize');
const catalog = require('./smartphone-catalog');
const publication = require('./product-publication');

const RANGE_DAYS = {
  '1m': 30,
  '3m': 90,
  '6m': 180,
  '1y': 365,
  '12m': 365,
  '2y': 730,
  '24m': 730
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function parseRange(raw) {
  if (raw === undefined || raw === null || raw === '') return '3m';
  const key = String(raw).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(RANGE_DAYS, key)) {
    throw catalog.fail('INVALID_INPUT', 422, 'range must be one of 1m, 3m, 6m, 1y, 12m, 24m');
  }
  return key;
}

function toKstDateKey(value) {
  const ts = value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (!Number.isFinite(ts)) return null;
  return new Date(ts + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function buildPriceHistoryPayload({ rows, rangeKey, launchPriceKrw = null, releasedOn = null, now = new Date() }) {
  const days = RANGE_DAYS[rangeKey];
  const dailyMin = new Map();

  for (const row of Array.isArray(rows) ? rows : []) {
    const dateKey = toKstDateKey(row.observed_at);
    const amount = Number(row.total_krw);
    if (!dateKey || !Number.isFinite(amount) || amount <= 0) continue;
    const prev = dailyMin.get(dateKey);
    if (prev === undefined || amount < prev) {
      dailyMin.set(dateKey, Math.round(amount));
    }
  }

  const points = Array.from(dailyMin.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, price_krw]) => ({ date, price_krw }));

  const values = points.map((p) => p.price_krw);
  const minKrw = values.length ? Math.min(...values) : null;
  const maxKrw = values.length ? Math.max(...values) : null;
  const avgKrw = values.length
    ? Math.round(values.reduce((sum, n) => sum + n, 0) / values.length)
    : null;
  const latestKrw = points.length ? points[points.length - 1].price_krw : null;
  const prevKrw = points.length >= 2 ? points[points.length - 2].price_krw : null;
  const deltaKrw = (latestKrw != null && prevKrw != null) ? (latestKrw - prevKrw) : null;
  const deltaPct = (prevKrw && prevKrw > 0 && deltaKrw != null)
    ? Number(((deltaKrw / prevKrw) * 100).toFixed(1))
    : null;
  const rangePositionPct = (latestKrw != null && minKrw != null && maxKrw != null)
    ? (maxKrw > minKrw ? Math.round(((latestKrw - minKrw) / (maxKrw - minKrw)) * 100) : 0)
    : null;
  const isNearLow = Boolean(points.length >= 2 && rangePositionPct != null && rangePositionPct <= 15);
  const trend = deltaKrw == null
    ? 'insufficient_data'
    : (deltaKrw < 0 ? 'down' : (deltaKrw > 0 ? 'up' : 'flat'));
  const launchNum = launchPriceKrw != null && Number(launchPriceKrw) > 0 ? Number(launchPriceKrw) : null;
  const changeFromLaunchPct =
    launchNum && latestKrw != null
      ? Number((((latestKrw - launchNum) / launchNum) * 100).toFixed(1))
      : null;

  return {
    range: rangeKey,
    days,
    as_of: now.toISOString(),
    launch_price_krw: launchNum,
    released_on: releasedOn || null,
    summary: {
      point_count: points.length,
      min_krw: minKrw,
      max_krw: maxKrw,
      avg_krw: avgKrw,
      latest_krw: latestKrw,
      prev_krw: prevKrw,
      delta_krw: deltaKrw,
      delta_pct: deltaPct,
      range_position_pct: rangePositionPct,
      is_near_low: isNearLow,
      trend,
      change_from_launch_pct: changeFromLaunchPct
    },
    points
  };
}

async function getSmartphonePriceHistory(db, variantId, { range = '3m', now = new Date(), includeTest = false, modelId = null } = {}) {
  const rangeKey = parseRange(range);
  let pubClause = await publication.sql(db);
  if (includeTest) {
    pubClause = pubClause.replace('s.is_test IS FALSE', '1=1');
  }

  const filters = [pubClause];
  if (variantId != null) filters.unshift('v.id = CAST(:variantId AS DECIMAL(20,0))');
  if (modelId != null) filters.push('s.id = CAST(:modelId AS DECIMAL(20,0))');
  if (variantId == null && modelId == null) throw catalog.fail('NOT_FOUND', 404);

  const variantRows = await db.query(
    `SELECT NULLIF(CONCAT('', v.id), '') AS variant_id, v.launch_price_krw, s.released_on_kr
     FROM smartphone_variants v
     JOIN smartphones s ON s.id = v.smartphone_id
     WHERE ${filters.join(' AND ')}
     ORDER BY v.id ASC
     LIMIT 1`,
    { replacements: { variantId, modelId }, type: QueryTypes.SELECT }
  );
  if (!variantRows.length) throw catalog.fail('NOT_FOUND', 404);

  const resolvedVariantId = variantRows[0].variant_id;
  const since = new Date(now.getTime() - RANGE_DAYS[rangeKey] * 24 * 60 * 60 * 1000);
  const obsRows = await db.query(
    `SELECT observed_at, (amount_krw + COALESCE(shipping_krw, 0)) AS total_krw
     FROM price_observations
     WHERE variant_id = CAST(:resolvedVariantId AS DECIMAL(20,0))
       AND observed_at >= :since
       AND observed_at <= :now
     ORDER BY observed_at ASC`,
    { replacements: { resolvedVariantId, since, now }, type: QueryTypes.SELECT }
  );

  let finalRows = obsRows;
  if (!finalRows.length) {
    const peerPub = pubClause.replaceAll('v.', 'peer_v.');
    finalRows = await db.query(
      `SELECT p.observed_at, (p.amount_krw + COALESCE(p.shipping_krw, 0)) AS total_krw
       FROM smartphone_variants target_v
       JOIN smartphones s ON s.id = target_v.smartphone_id
       JOIN smartphone_variants peer_v ON peer_v.smartphone_id = target_v.smartphone_id
         AND peer_v.storage_gb = target_v.storage_gb
         AND peer_v.id <> target_v.id
         AND peer_v.ram_gb = target_v.ram_gb
       JOIN price_observations p ON p.variant_id = peer_v.id
       WHERE target_v.id = CAST(:resolvedVariantId AS DECIMAL(20,0))
         AND ${peerPub}
         AND p.seller_name = '다나와 기준 최저가'
         AND p.conditions_text LIKE '%[scope:capacity_common]%'
         AND p.conditions_text NOT LIKE '%[scope:exact_color]%'
         AND p.observed_at >= :since
         AND p.observed_at <= :now
       ORDER BY p.observed_at ASC`,
      { replacements: { resolvedVariantId, since, now }, type: QueryTypes.SELECT }
    );
  }

  return buildPriceHistoryPayload({
    rows: finalRows,
    rangeKey,
    launchPriceKrw: variantRows[0].launch_price_krw,
    releasedOn: variantRows[0].released_on_kr,
    now
  });
}

async function getCatalogPriceHistory(db, category, modelId, { range = '3m', skuId = null, now = new Date() } = {}) {
  const rangeKey = parseRange(range);
  const modelRows = await db.query(
    `SELECT NULLIF(CONCAT('', m.id), '') AS model_id, m.released_on
     FROM catalog_models m
     WHERE m.id = CAST(:modelId AS DECIMAL(20,0))
       AND m.category_code = :category
       AND m.publication_status = 'public'
       AND m.verification_status = 'verified'
       AND m.is_test IS FALSE
     LIMIT 1`,
    { replacements: { category, modelId }, type: QueryTypes.SELECT }
  );
  if (!modelRows.length) throw catalog.fail('NOT_FOUND', 404);

  const since = new Date(now.getTime() - RANGE_DAYS[rangeKey] * 24 * 60 * 60 * 1000);
  let skuFilter = '';
  if (skuId != null) {
    const skuRows = await db.query(
      `SELECT id
       FROM catalog_skus
       WHERE id = CAST(:skuId AS DECIMAL(20,0))
         AND model_id = CAST(:modelId AS DECIMAL(20,0))
         AND publication_status = 'public'
         AND verification_status = 'verified'
       LIMIT 1`,
      { replacements: { skuId, modelId }, type: QueryTypes.SELECT }
    );
    if (!skuRows.length) throw catalog.fail('NOT_FOUND', 404);
    skuFilter = 'AND p.sku_id = CAST(:skuId AS DECIMAL(20,0))';
  }
  const obsRows = await db.query(
    `SELECT p.observed_at, p.amount_minor AS total_krw
     FROM catalog_price_observations p
     WHERE p.model_id = CAST(:modelId AS DECIMAL(20,0))
       AND p.currency = 'KRW'
       AND p.status = 'normal'
       AND p.observed_at >= :since
       AND p.observed_at <= :now
       ${skuFilter}
     ORDER BY p.observed_at ASC`,
    { replacements: { modelId, skuId, since, now }, type: QueryTypes.SELECT }
  );

  return buildPriceHistoryPayload({
    rows: obsRows,
    rangeKey,
    launchPriceKrw: null,
    releasedOn: modelRows[0].released_on,
    now
  });
}

module.exports = {
  RANGE_DAYS,
  parseRange,
  toKstDateKey,
  buildPriceHistoryPayload,
  getSmartphonePriceHistory,
  getCatalogPriceHistory
};
