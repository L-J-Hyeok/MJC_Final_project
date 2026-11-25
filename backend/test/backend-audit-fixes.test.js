'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const { createDetails } = require('../services/community-details');
const { classifyCatalogDisqualifiedListing } = require('../services/catalog-danawa-price-sync');
const { fetchPublicCatalogCandidates } = require('../services/catalog-recommendation-engine');

test('app.js error handler maps ADMIN_REGISTRATION_DISABLED(403), CATALOG_IMPORT_CONFLICT(409), AUTH_CONFIG_INVALID(503)', async (t) => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    APP_ORIGIN: process.env.APP_ORIGIN
  };
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = crypto.randomBytes(48).toString('hex');
  process.env.APP_ORIGIN = 'http://127.0.0.1:8080';

  let server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const app = require('../app');
  const testApp = express();
  testApp.get('/api/test-err/:code', (req, res, next) => {
    next(Object.assign(new Error(req.params.code), { code: req.params.code }));
  });
  // Mount app's API error handler at the end of testApp
  const errHandler = app._router.stack.find((layer) => layer.handle && layer.handle.length === 4);
  assert.ok(errHandler, 'app error handler should exist');
  testApp.use(errHandler.handle);

  server = await new Promise((resolve) => {
    const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/test-err/';

  const r403 = await fetch(base + 'ADMIN_REGISTRATION_DISABLED');
  assert.equal(r403.status, 403);
  assert.equal((await r403.json()).error.code, 'ADMIN_REGISTRATION_DISABLED');

  const r409 = await fetch(base + 'CATALOG_IMPORT_CONFLICT');
  assert.equal(r409.status, 409);
  assert.equal((await r409.json()).error.code, 'CATALOG_IMPORT_CONFLICT');

  const r503 = await fetch(base + 'AUTH_CONFIG_INVALID');
  assert.equal(r503.status, 503);
  assert.equal((await r503.json()).error.code, 'AUTH_CONFIG_INVALID');
});

test('community-details decorate batches device lookups across multiple posts without N+1 queries', async () => {
  const queries = [];
  const db = {
    getDialect: () => 'postgres',
    async query(sql, { replacements: v = {} } = {}) {
      queries.push(sql);
      if (sql.includes('to_regclass')) return [[{ ready: true }], {}];
      if (sql.includes('information_schema.COLUMNS')) return [[], {}];
      if (sql.startsWith('SELECT p.id,COALESCE')) {
        return [[
          { id: 'p1', view_count: '1', recommendation_count: '0', recommended: false, category: 'smartphone', smartphone_variant_id: '101', catalog_model_id: null },
          { id: 'p2', view_count: '2', recommendation_count: '1', recommended: false, category: 'smartphone', smartphone_variant_id: '102', catalog_model_id: null },
          { id: 'p3', view_count: '3', recommendation_count: '0', recommended: false, category: 'laptop', smartphone_variant_id: null, catalog_model_id: '201' },
          { id: 'p4', view_count: '4', recommendation_count: '0', recommended: false, category: 'tablet', smartphone_variant_id: null, catalog_model_id: '202' }
        ], {}];
      }
      if (sql.includes('WHERE v.id IN (:ids)')) {
        assert.deepEqual(v.ids, ['101', '102']);
        return [[
          { model_id: '1', variant_id: '101', model_name: 'Phone A', brand: 'samsung', model_number: 'SM-A', storage_gb: 256, color: 'Black' },
          { model_id: '2', variant_id: '102', model_name: 'Phone B', brand: 'apple', model_number: 'A999', storage_gb: 128, color: 'White' }
        ], {}];
      }
      if (sql.includes('WHERE m.id IN (:ids)')) {
        assert.deepEqual(v.ids, ['201', '202']);
        return [[
          { model_id: '201', category_code: 'laptop', model_name: 'Laptop A', brand: 'apple', model_number: 'MBP' },
          { model_id: '202', category_code: 'tablet', model_name: 'Tablet B', brand: 'samsung', model_number: 'TAB' }
        ], {}];
      }
      throw new Error('UNEXPECTED_SQL: ' + sql);
    }
  };

  const details = createDetails(() => db, () => 'test-secret-for-community-batch-check');
  const out = await details.decorate([
    { id: 'p1', author_id: '1' },
    { id: 'p2', author_id: '2' },
    { id: 'p3', author_id: '3' },
    { id: 'p4', author_id: '4' }
  ], null);

  assert.equal(out.length, 4);
  assert.equal(out[0].related_device.name, 'Phone A');
  assert.equal(out[1].related_device.name, 'Phone B');
  assert.equal(out[2].related_device.name, 'Laptop A');
  assert.equal(out[3].related_device.name, 'Tablet B');
  assert.equal(queries.filter((s) => s.includes('WHERE v.id IN (:ids)')).length, 1);
  assert.equal(queries.filter((s) => s.includes('WHERE m.id IN (:ids)')).length, 1);
});

test('catalog-danawa-price-sync blocks used, overseas, accessory, and wrong-category listings while allowing clean listings', () => {
  const laptopSku = { category_code: 'laptop' };
  const baseValid = {
    minPrice: 2390000,
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=12345678',
    category: '860|100'
  };
  assert.ok(classifyCatalogDisqualifiedListing({ ...baseValid, productName: '맥북 프로 14 중고 S급' }, laptopSku).disqualified);
  assert.ok(classifyCatalogDisqualifiedListing({ ...baseValid, productName: '맥북 프로 14 해외직구 영문판' }, laptopSku).disqualified);
  assert.ok(classifyCatalogDisqualifiedListing({ ...baseValid, productName: '맥북 프로 14 보호필름 파우치' }, laptopSku).disqualified);
  assert.ok(classifyCatalogDisqualifiedListing({ ...baseValid, productName: '맥북 프로 14', category: '999|100' }, laptopSku).disqualified);

  const clean = classifyCatalogDisqualifiedListing({ ...baseValid, productName: 'Apple 맥북 프로 14 M4 16GB 512GB' }, laptopSku);
  assert.equal(clean.disqualified, false);
});

test('fetchPublicCatalogCandidates skips DB query for empty skuIds and applies IN (:skuIds) filter when provided', async () => {
  let called = 0;
  const mockDb = {
    async query(sql, { replacements }) {
      called += 1;
      assert.ok(sql.includes('AND k.id IN (:skuIds)'));
      assert.deepEqual(replacements.skuIds, ['10', '20']);
      return [];
    }
  };

  const emptyRes = await fetchPublicCatalogCandidates(mockDb, 'laptop', 'KRW', { skuIds: [] });
  assert.equal(emptyRes.allCandidates.length, 0);
  assert.equal(called, 0);

  await fetchPublicCatalogCandidates(mockDb, 'laptop', 'KRW', { skuIds: ['10', '20', '10'] });
  assert.equal(called, 1);
});

test('POST /api/pc/builds/explain gracefully falls back with HTTP 200 when AI adapter throws', async (t) => {
  const connection = require('../db/connection');
  const savedGetDb = connection.getDatabase;
  connection.getDatabase = () => null;

  const { createPcRouter } = require('../routes/pc');
  const pcCatalog = require('../services/pc/catalog');
  const pcEngine = require('../services/pc/engine');
  pcCatalog.loadCatalogSync();
  const rec = pcEngine.recommendPcBuilds({ hard: { usage: 'gaming', budget_max_krw: 1800000 }, soft: {} });
  const build = rec.builds[0];
  const part_ids = Object.fromEntries(Object.entries(build.parts).map(([k, p]) => [k, p.id]));

  const failingRouter = createPcRouter({
    aiAdapter: {
      async explainPcBuilds() {
        throw Object.assign(new Error('AI_UNAVAILABLE'), { code: 'AI_UNAVAILABLE', status: 502 });
      }
    }
  });

  const testApp = express();
  testApp.use(express.json());
  testApp.use('/api/pc', failingRouter);

  const server = await new Promise((resolve) => {
    const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    connection.getDatabase = savedGetDb;
    await new Promise((resolve) => server.close(resolve));
  });

  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/pc/builds/explain`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      constraints: { hard: { usage: 'gaming', budget_max_krw: 1800000 }, soft: {} },
      builds: [{ rank: 1, part_ids }]
    })
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.ai_report_meta.provider, 'fallback');
  assert.equal(body.data.reports.length, 1);
});
