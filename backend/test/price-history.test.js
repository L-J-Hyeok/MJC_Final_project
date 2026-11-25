'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const connection = require('../db/connection');
const {
  parseRange,
  toKstDateKey,
  buildPriceHistoryPayload,
  getSmartphonePriceHistory,
  getCatalogPriceHistory
} = require('../services/price-history');

test('parseRange accepts 1m, 3m, 6m, 1y, 12m, 24m and defaults empty to 3m', () => {
  assert.equal(parseRange(undefined), '3m');
  assert.equal(parseRange(''), '3m');
  assert.equal(parseRange('1M'), '1m');
  assert.equal(parseRange('6m'), '6m');
  assert.equal(parseRange('1y'), '1y');
  assert.equal(parseRange('12m'), '12m');
  assert.equal(parseRange('24m'), '24m');
  assert.throws(() => parseRange('99y'), { code: 'INVALID_INPUT', status: 422 });
});

test('buildPriceHistoryPayload aggregates lowest daily total in KST and computes launch diff', () => {
  const rows = [
    { observed_at: '2026-11-10T16:00:00Z', total_krw: 1280000 }, // 2026-11-11 KST
    { observed_at: '2026-11-11T05:00:00Z', total_krw: 1245000 }, // 2026-11-11 KST lower
    { observed_at: '2026-11-12T03:00:00Z', total_krw: 1210000 }, // 2026-11-12 KST
    { observed_at: '2026-11-13T03:00:00Z', total_krw: 1190000 }  // 2026-11-13 KST
  ];
  assert.equal(toKstDateKey('2026-11-10T16:00:00Z'), '2026-11-11');

  const payload = buildPriceHistoryPayload({
    rows,
    rangeKey: '3m',
    launchPriceKrw: 1400000,
    releasedOn: '2026-02-01',
    now: new Date('2026-11-14T00:00:00Z')
  });

  assert.equal(payload.range, '3m');
  assert.equal(payload.days, 90);
  assert.deepEqual(payload.points, [
    { date: '2026-11-11', price_krw: 1245000 },
    { date: '2026-11-12', price_krw: 1210000 },
    { date: '2026-11-13', price_krw: 1190000 }
  ]);
  assert.equal(payload.summary.point_count, 3);
  assert.equal(payload.summary.min_krw, 1190000);
  assert.equal(payload.summary.max_krw, 1245000);
  assert.equal(payload.summary.avg_krw, 1215000);
  assert.equal(payload.summary.latest_krw, 1190000);
  assert.equal(payload.summary.prev_krw, 1210000);
  assert.equal(payload.summary.delta_krw, -20000);
  assert.equal(payload.summary.delta_pct, -1.7);
  assert.equal(payload.summary.range_position_pct, 0);
  assert.equal(payload.summary.is_near_low, true);
  assert.equal(payload.summary.trend, 'down');
  assert.equal(payload.summary.change_from_launch_pct, -15);
});

test('getSmartphonePriceHistory and getCatalogPriceHistory handle found and 404 DB rows', async () => {
  const emptyDb = {
    getDialect: () => 'postgres',
    async query(sql) {
      if (sql.includes('information_schema.COLUMNS')) return [];
      return [];
    }
  };
  await assert.rejects(() => getSmartphonePriceHistory(emptyDb, '999', { range: '1m' }), { code: 'NOT_FOUND', status: 404 });
  await assert.rejects(() => getCatalogPriceHistory(emptyDb, 'laptop', '999', { range: '12m' }), { code: 'NOT_FOUND', status: 404 });

  const catalogDb = {
    getDialect: () => 'postgres',
    async query(sql, opts = {}) {
      if (sql.includes('FROM catalog_models')) return [{ model_id: '7', released_on: '2025-05-01' }];
      if (sql.includes('FROM catalog_skus')) return String(opts.replacements?.skuId) === '10' ? [{ id: '10' }] : [];
      return [{ observed_at: '2026-11-16T03:00:00Z', total_krw: '1690000' }];
    }
  };
  const catData = await getCatalogPriceHistory(catalogDb, 'laptop', '7', { range: '24m' });
  assert.equal(catData.range, '24m');
  assert.equal(catData.points.length, 1);
  assert.equal(catData.points[0].price_krw, 1690000);
  const skuData = await getCatalogPriceHistory(catalogDb, 'laptop', '7', { range: '24m', skuId: '10' });
  assert.equal(skuData.points.length, 1);
  await assert.rejects(() => getCatalogPriceHistory(catalogDb, 'laptop', '7', { range: '24m', skuId: '999999' }), { code: 'NOT_FOUND', status: 404 });
});

test('price-history HTTP routes resolve smartphone modelId -> variant_id in 1 query and reject invalid range', async () => {
  const seenObsVariants = [];
  let variantSelectCount = 0;
  const origGetDb = connection.getDatabase;
  connection.getDatabase = () => ({
    getDialect: () => 'postgres',
    async query(sql, opts = {}) {
      if (sql.includes('information_schema.COLUMNS')) return [];
      if (sql.includes('FROM smartphone_variants v')) {
        variantSelectCount++;
        return [{ variant_id: '555', launch_price_krw: '1500000', released_on_kr: '2026-01-20' }];
      }
      if (sql.includes('FROM price_observations')) {
        seenObsVariants.push(String(opts.replacements?.resolvedVariantId));
        return [{ observed_at: '2026-11-13T04:00:00Z', total_krw: 1350000 }];
      }
      return [];
    }
  });

  const app = express();
  app.use('/api', require('../routes/smartphones'));
  app.use('/api/catalog', require('../routes/catalog'));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code || 'ERR' } }));

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const port = server.address().port;
    const catRes = await fetch(`http://127.0.0.1:${port}/api/catalog/smartphone/models/12/price-history?range=12m`);
    assert.equal(catRes.status, 200);
    const catBody = await catRes.json();
    assert.equal(catBody.data.range, '12m');
    assert.equal(variantSelectCount, 1);
    assert.deepEqual(seenObsVariants, ['555']);

    const badRes = await fetch(`http://127.0.0.1:${port}/api/smartphones/variants/555/price-history?range=invalid`);
    assert.equal(badRes.status, 422);
  } finally {
    await new Promise(resolve => server.close(resolve));
    connection.getDatabase = origGetDb;
  }
});

test('getSmartphonePriceHistory falls back to peer capacity_common observations when direct variant has none', async () => {
  const seenSql = [];
  const peerDb = {
    getDialect: () => 'postgres',
    async query(sql) {
      seenSql.push(sql);
      if (sql.includes('information_schema.COLUMNS')) return [];
      if (sql.includes('FROM smartphone_variants v')) {
        return [{ variant_id: '90000493', launch_price_krw: null, released_on_kr: '2024-07-24' }];
      }
      if (sql.includes('FROM price_observations') && !sql.includes('peer_v')) {
        return [];
      }
      if (sql.includes('JOIN smartphone_variants peer_v')) {
        assert.match(sql, /peer_v\.ram_gb = target_v\.ram_gb/);
        assert.match(sql, /\[scope:capacity_common\]/);
        assert.match(sql, /NOT LIKE '%\[scope:exact_color\]%'/);
        return [{ observed_at: '2026-11-13T03:27:38.000Z', total_krw: 1250000 }];
      }
      return [];
    }
  };
  const data = await getSmartphonePriceHistory(peerDb, '90000493', {
    range: '1m',
    now: new Date('2026-11-18T12:00:00Z')
  });
  assert.equal(data.summary.point_count, 1);
  assert.deepEqual(data.points, [{ date: '2026-11-13', price_krw: 1250000 }]);
  assert.ok(seenSql.some(s => s.includes('JOIN smartphone_variants peer_v')));
});
