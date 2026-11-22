'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const connection = require('../db/connection');
const pcCatalog = require('../services/pc/catalog');

test('Express app integrates /api/pc/* with CSRF/Origin protection, NL + structured recommendation, cascade auto-fix swap, protocol_key compare, and owned PC diagnosis', async t => {
  const { db } = await require('./helpers/admin-dashboard-fixture')();
  const savedGetDb = connection.getDatabase;
  const environment = {
    NODE_ENV: 'test',
    SESSION_SECRET: crypto.randomBytes(48).toString('hex'),
    APP_ORIGIN: 'http://127.0.0.1:8080',
    AI_PROVIDER: 'mock'
  };
  const previous = Object.fromEntries(Object.keys(environment).map(k => [k, process.env[k]]));
  Object.assign(process.env, environment);
  connection.getDatabase = () => db;

  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    connection.getDatabase = savedGetDb;
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const app = require('../app');
  server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';

  function client() {
    let cookie = '';
    return async (method, route, body, token, origin = environment.APP_ORIGIN) => {
      const response = await fetch(base + route, {
        method,
        headers: {
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { 'X-CSRF-Token': token } : {})
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const next = response.headers.get('set-cookie');
      if (next) cookie = next.split(';')[0];
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
  }

  const guest = client();
  const csrfRes = await guest('GET', '/auth/csrf');
  assert.equal(csrfRes.status, 200);
  const csrf = csrfRes.body.data.csrf_token;

  // 1. GET /api/pc/parts
  const partsRes = await guest('GET', '/pc/parts?category=gpu&q=5070&limit=10');
  assert.equal(partsRes.status, 200);
  assert.ok(partsRes.body.data.items.length >= 2);
  assert.equal(partsRes.body.data.items[0].reference_price.price_label, '다나와 참고가');
  assert.equal((await guest('GET', '/pc/parts?category=invalid_cat')).status, 422);

  // 2. CSRF & Origin enforcement on POST /api/pc/*
  assert.equal((await guest('POST', '/pc/builds/recommend', { hard: { usage: 'gaming', budget_max_krw: 1500000 } })).status, 403);
  assert.equal((await guest('POST', '/pc/builds/recommend', { hard: { usage: 'gaming', budget_max_krw: 1500000 } }, csrf, 'https://evil.example.invalid')).status, 403);

  // 3. Natural Language + structured POST /api/pc/builds/recommend
  const recRes = await guest('POST', '/pc/builds/recommend', {
    text: '200만원으로 배그랑 사이버펑크 돌릴 조용한 라이젠 게이밍 PC 맞춰줘'
  }, csrf);
  assert.equal(recRes.status, 200);
  assert.equal(recRes.body.data.status, 'recommend');
  const top1 = recRes.body.data.builds[0];
  assert.ok(top1);
  assert.equal(top1.parts.cpu.brand, 'AMD');
  assert.ok(top1.total_reference_krw <= 2000000);
  assert.equal(top1.compatibility.is_compatible, true);
  assert.equal(top1._total_score, undefined);

  // 4. POST /api/pc/compatibility with lightweight part_ids
  const partIds = Object.fromEntries(Object.entries(top1.parts).map(([k, p]) => [k, p.id]));
  const compatRes = await guest('POST', '/pc/compatibility', { part_ids: partIds }, csrf);
  assert.equal(compatRes.status, 200);
  assert.equal(compatRes.body.data.compatibility.is_compatible, true);

  // 5. POST /api/pc/builds/swap: swapping AM5 CPU to Intel LGA1700 CPU suggests motherboard fix, and auto_fix_all resolves it
  const intelCpu = pcCatalog.findPartByNameOrCode('cpu', '14600K');
  const swapMismatch = await guest('POST', '/pc/builds/swap', {
    part_ids: partIds,
    swap_category: 'cpu',
    target_part_id: intelCpu.id,
    auto_fix_all: false
  }, csrf);
  assert.equal(swapMismatch.status, 200);
  assert.equal(swapMismatch.body.data.compatibility.is_compatible, false);
  assert.ok(swapMismatch.body.data.suggested_fixes.some(f => f.category === 'motherboard'));

  const swapAutoFixed = await guest('POST', '/pc/builds/swap', {
    part_ids: partIds,
    swap_category: 'cpu',
    target_part_id: intelCpu.id,
    auto_fix_all: true
  }, csrf);
  assert.equal(swapAutoFixed.status, 200);
  assert.equal(swapAutoFixed.body.data.compatibility.is_compatible, true);
  assert.equal(swapAutoFixed.body.data.parts.motherboard.specs_json.socket, 'LGA1700');

  // 6. POST /api/pc/compare
  const rtx4070 = pcCatalog.findPartByNameOrCode('gpu', 'RTX 4070');
  const rtx5070 = pcCatalog.findPartByNameOrCode('gpu', 'RTX 5070');
  const cmpRes = await guest('POST', '/pc/compare', { part_ids: [rtx4070.id, rtx5070.id] }, csrf);
  assert.equal(cmpRes.status, 200);
  assert.ok(cmpRes.body.data.benchmark_comparisons.length >= 2);
  assert.equal((await guest('POST', '/pc/compare', { part_ids: [rtx4070.id, intelCpu.id] }, csrf)).status, 422);

  // 7. Owned PC diagnosis (GET requires auth -> 401; logged-in GET reads db.models.owned_devices; POST works with CSRF)
  assert.equal((await guest('GET', '/pc/owned/diagnosis')).status, 401);

  const member = client();
  const memberPreCsrf = (await member('GET', '/auth/csrf')).body.data.csrf_token;
  const loginRes = await member('POST', '/auth/login', { email: 'member@example.com', password: 'user-password-123' }, memberPreCsrf);
  assert.equal(loginRes.status, 200);
  db.models.owned_devices.findAll = async () => [
    { id: 101, category: 'cpu', manual_brand: 'AMD', manual_model_name: 'Ryzen 5 5600' },
    { id: 102, category: 'gpu', manual_brand: 'NVIDIA', manual_model_name: 'GeForce RTX 4070 SUPER' }
  ];
  const authDiagGet = await member('GET', '/pc/owned/diagnosis?games=overwatch-2,crimson-desert&tier=recommended');
  assert.equal(authDiagGet.status, 200);
  assert.equal(authDiagGet.body.data.part_verdicts.length, 2);
  assert.equal(authDiagGet.body.data.game_compatibility.length, 2);

  const diagRes = await guest('POST', '/pc/owned/diagnosis', {
    owned_devices: [
      { id: 10, category: 'cpu', manual_brand: 'AMD', manual_model_name: 'Ryzen 5 5600' },
      { id: 11, category: 'gpu', manual_brand: 'NVIDIA', manual_model_name: 'GeForce RTX 4070 SUPER' }
    ],
    target_games: ['cyberpunk-2077', 'overwatch-2', 'crimson-desert'],
    game_tier: 'high'
  }, csrf);
  assert.equal(diagRes.status, 200);
  assert.equal(diagRes.body.data.overall_decision, 'REPLACE');
  assert.ok(diagRes.body.data.keep_owned_part_ids.gpu);
  assert.equal(diagRes.body.data.game_compatibility.length, 3);

  // 8. Edge-case audit pass: empty part_ids, nonexistent part_id, budget too low, impossible game tier -> no_match
  assert.equal((await guest('POST', '/pc/compatibility', { part_ids: {} }, csrf)).status, 422);
  assert.equal((await guest('POST', '/pc/compatibility', { part_ids: { cpu: 999999 } }, csrf)).status, 404);
  assert.equal((await guest('POST', '/pc/builds/recommend', { hard: { budget_max_krw: 100000 } }, csrf)).status, 422);

  const noMatchRes = await guest('POST', '/pc/builds/recommend', {
    hard: {
      usage: 'gaming',
      budget_max_krw: 650000,
      target_games: ['cyberpunk-2077'],
      game_tier: 'ultra'
    }
  }, csrf);
  assert.equal(noMatchRes.status, 200);
  assert.equal(noMatchRes.body.data.status, 'no_match');
  assert.equal(noMatchRes.body.data.builds.length, 0);
  assert.ok(Array.isArray(noMatchRes.body.data.questions) && noMatchRes.body.data.questions.length > 0);
});
