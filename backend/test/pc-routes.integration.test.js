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

  // 9. Natural language interpreted_input + 2-stage defer_ai_report & POST /builds/explain verification
  const nlRes = await guest('POST', '/pc/builds/recommend', {
    text: '250만원 몬헌 와일즈 QHD 조용한 게이밍 PC 맞춰줘',
    defer_ai_report: true
  }, csrf);
  assert.equal(nlRes.status, 200);
  assert.ok(nlRes.body.data.interpreted_input, 'Should return interpreted_input for natural language request');
  assert.ok(typeof nlRes.body.data.interpreted_input.summary === 'string' && nlRes.body.data.interpreted_input.summary.length > 5);
  assert.equal(nlRes.body.data.applied_constraints.hard.budget_max_krw, 2500000);
  assert.equal(nlRes.body.data.ai_report_meta.status, 'pending');

  const explainRes = await guest('POST', '/pc/builds/explain', {
    constraints: nlRes.body.data.applied_constraints,
    builds: nlRes.body.data.builds.map(b => ({
      rank: b.rank,
      grade: b.grade,
      part_ids: Object.fromEntries(Object.entries(b.parts).map(([k, p]) => [k, p.id])),
      reason_codes: b.reasons.map(r => r.code)
    }))
  }, csrf);
  assert.equal(explainRes.status, 200);
  assert.equal(explainRes.body.data.ai_report_meta.status, 'ready');
  assert.equal(explainRes.body.data.reports.length, nlRes.body.data.builds.length);
  assert.ok(typeof explainRes.body.data.reports[0].headline === 'string' && explainRes.body.data.reports[0].headline.length > 5);
  assert.ok(explainRes.body.data.reports[0].pros.every(p => !/^[a-z0-9_]+$/.test(p)), 'Explain pros must use Korean descriptions, not raw reason codes');

  const overrideRouteRes = await guest('POST', '/pc/builds/recommend', {
    text: '150만원 오버워치2 PC',
    hard: { budget_max_krw: 2300000, target_games: ['overwatch-2'] }
  }, csrf);
  assert.equal(overrideRouteRes.status, 200);
  assert.equal(overrideRouteRes.body.data.applied_constraints.hard.budget_max_krw, 2300000);
  assert.deepEqual(overrideRouteRes.body.data.applied_constraints.hard.target_games, ['overwatch']);

  // 10. Saved PC Builds (POST /save, GET /saved, DELETE /saved/:id) using isolated in-memory mock db.query
  assert.equal((await guest('POST', '/pc/builds/save', { part_ids: partIds }, csrf)).status, 401);
  assert.equal((await guest('GET', '/pc/builds/saved')).status, 401);
  assert.equal((await guest('DELETE', '/pc/builds/saved/1', undefined, csrf)).status, 401);

  const memSaved = [];
  let nextSavedId = 1;
  let lockCalls = 0;
  const origQuery = db.query;
  db.query = async (sql, opts = {}) => {
    const s = String(sql);
    const r = opts.replacements || {};
    if (s.includes('pg_advisory_xact_lock')) {
      lockCalls++;
      return [[]];
    }
    if (s.includes('COUNT(*)::int AS c FROM public.pc_builds')) {
      return [[{ c: memSaved.filter(x => x.user_id === r.uid).length }]];
    }
    if (s.includes('INSERT INTO public.pc_builds')) {
      const row = {
        id: nextSavedId++,
        user_id: r.uid,
        status: 'recommend',
        input_snapshot: JSON.parse(r.input_snapshot),
        parts_snapshot: JSON.parse(r.parts_snapshot),
        compatibility_report: JSON.parse(r.compatibility_report),
        total_reference_krw: r.total_reference_krw,
        result_json: JSON.parse(r.result_json),
        model_name: r.model_name,
        as_of: r.as_of,
        created_at: r.as_of
      };
      memSaved.push(row);
      return [[{ id: row.id, created_at: row.created_at }]];
    }
    if (s.includes('FROM public.pc_builds') && s.includes('ORDER BY created_at DESC')) {
      return [memSaved.filter(x => x.user_id === r.uid)];
    }
    if (s.trimStart().startsWith('SELECT') && s.includes('FROM public.pc_builds') && s.includes('WHERE id = :id AND user_id = :uid')) {
      return [memSaved.filter(x => x.id === r.id && x.user_id === r.uid)];
    }
    if (s.trimStart().startsWith('SELECT') && s.includes('FROM public.pc_builds') && s.includes('WHERE id = :id')) {
      return [memSaved.filter(x => x.id === r.id)];
    }
    if (s.includes('DELETE FROM public.pc_builds')) {
      const idx = memSaved.findIndex(x => x.id === r.id && x.user_id === r.uid);
      if (idx < 0) return [[]];
      const [removed] = memSaved.splice(idx, 1);
      return [[{ id: removed.id }]];
    }
    return origQuery ? origQuery.call(db, sql, opts) : [[]];
  };

  try {
    const memberCsrf = (await member('GET', '/auth/csrf')).body.data.csrf_token;

    // Incomplete (<8) part_ids must be rejected with 422 INVALID_INPUT
    const partialRes = await member('POST', '/pc/builds/save', {
      part_ids: { cpu: partIds.cpu }
    }, memberCsrf);
    assert.equal(partialRes.status, 422);
    assert.equal(partialRes.body.error.code, 'INVALID_INPUT');

    // Incompatible build must map to 422 INCOMPATIBLE_BUILD (never 503 SERVICE_UNAVAILABLE)
    const incompatRes = await member('POST', '/pc/builds/save', {
      part_ids: { ...partIds, cpu: intelCpu.id }
    }, memberCsrf);
    assert.equal(incompatRes.status, 422);
    assert.equal(incompatRes.body.error.code, 'INCOMPATIBLE_BUILD');
    assert.match(incompatRes.body.error.message, /호환성/);

    // >16KB payload on /pc/builds/save succeeds (64KB parser), then cleanup below
    const largeSaveRes = await member('POST', '/pc/builds/save', {
      title: '대용량 스냅샷 테스트',
      part_ids: partIds,
      input_snapshot: { text: 'a'.repeat(18000) }
    }, memberCsrf);
    assert.equal(largeSaveRes.status, 201);
    assert.ok(lockCalls >= 1, 'Save must acquire per-user advisory lock');
    await member('DELETE', `/pc/builds/saved/${largeSaveRes.body.data.id}`, undefined, memberCsrf);

    const saveRes = await member('POST', '/pc/builds/save', {
      title: '내 게이밍 1순위 견적',
      part_ids: partIds,
      total_reference_krw: 1, // tampered client price must be ignored by server
      input_snapshot: { usage: 'gaming', budget_max_krw: 2600000 },
      ai_report: { grade: 'A', headline: '테스트 헤드라인', pros: ['호환성 통과'] }
    }, memberCsrf);
    assert.equal(saveRes.status, 201);
    assert.equal(saveRes.body.data.title, '내 게이밍 1순위 견적');
    assert.ok(saveRes.body.data.total_reference_krw > 500000, 'Server must recompute real total_reference_krw');

    const listSaved = await member('GET', '/pc/builds/saved');
    assert.equal(listSaved.status, 200);
    assert.equal(listSaved.body.data.total, 1);
    assert.equal(listSaved.body.data.items[0].title, '내 게이밍 1순위 견적');
    assert.equal(listSaved.body.data.items[0].price_diff_krw, 0);

    // 20-build limit returns 409 SAVED_LIMIT_REACHED (never 503 SERVICE_UNAVAILABLE)
    for (let i = 1; i < 20; i++) {
      memSaved.push({ ...memSaved[0], id: nextSavedId++ });
    }
    const limitRes = await member('POST', '/pc/builds/save', { part_ids: partIds }, memberCsrf);
    assert.equal(limitRes.status, 409);
    assert.equal(limitRes.body.error.code, 'SAVED_LIMIT_REACHED');
    assert.match(limitRes.body.error.message, /20개/);

    const savedId = saveRes.body.data.id;

    // 10-b. HMAC share token issuance & guest read-only view (zero user_id exposure, rejects tampering)
    assert.equal((await guest('POST', `/pc/builds/saved/${savedId}/share`, {}, csrf)).status, 401);
    for (const badId of ['12.0', '0x10', '1e2', '01']) {
      const badShare = await member('POST', `/pc/builds/saved/${badId}/share`, {}, memberCsrf);
      assert.equal(badShare.status, 422);
      assert.equal(badShare.body.error.code, 'INVALID_INPUT');
      const badDel = await member('DELETE', `/pc/builds/saved/${badId}`, undefined, memberCsrf);
      assert.equal(badDel.status, 422);
      assert.equal(badDel.body.error.code, 'INVALID_INPUT');
    }
    const shareIssue = await member('POST', `/pc/builds/saved/${savedId}/share`, {}, memberCsrf);
    assert.equal(shareIssue.status, 200);
    const shareToken = shareIssue.body.data.share_token;
    assert.match(shareToken, /^\d+\.[a-f0-9]{64}$/);

    const sharedGuest = await guest('GET', `/pc/builds/shared/${shareToken}`);
    assert.equal(sharedGuest.status, 200);
    assert.equal(sharedGuest.body.data.title, '내 게이밍 1순위 견적');
    assert.equal(sharedGuest.body.data.user_id, undefined);
    assert.equal(sharedGuest.body.data.price_diff_krw, 0);

    const tamperedToken = shareToken.slice(0, -1) + (shareToken.endsWith('0') ? '1' : '0');
    assert.equal((await guest('GET', `/pc/builds/shared/${tamperedToken}`)).status, 404);

    const delRes = await member('DELETE', `/pc/builds/saved/${savedId}`, undefined, memberCsrf);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.data.deleted_id, savedId);

    const delAgain = await member('DELETE', `/pc/builds/saved/${savedId}`, undefined, memberCsrf);
    assert.equal(delAgain.status, 404);
  } finally {
    db.query = origQuery;
  }

  // 11. X-Request-Id header + PC explain Singleflight & hash cache
  const express = require('express');
  const pcRouteModule = require('../routes/pc');
  let aiCallCount = 0;
  const slowAdapter = {
    async explainPcBuilds({ builds }) {
      aiCallCount++;
      await new Promise(r => setTimeout(r, 25));
      return {
        provider: 'mock',
        model: 'mock-singleflight-v1',
        output: {
          builds: builds.map(b => ({
            rank: b.rank,
            total_reference_krw: b.total_reference_krw,
            reason_codes: (b.reasons || []).map(r => r.code),
            headline: `테스트 ${b.rank}순위`,
            explanation: '싱글플라이트·캐시 검증 설명입니다.',
            pros: ['호환성 통과'],
            cons: ['참고가 기준'],
            upgrade_tip: '추후 GPU 업그레이드 가능'
          }))
        }
      };
    }
  };
  const sfApp = express();
  sfApp.use(express.json());
  sfApp.use('/api/pc', pcRouteModule.createPcRouter({ aiAdapter: slowAdapter }));
  const sfServer = await new Promise(resolve => { const s = sfApp.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const sfBase = 'http://127.0.0.1:' + sfServer.address().port + '/api/pc';
    const payload = {
      constraints: nlRes.body.data.applied_constraints,
      builds: nlRes.body.data.builds.map(b => ({
        rank: b.rank,
        grade: b.grade,
        part_ids: Object.fromEntries(Object.entries(b.parts).map(([k, p]) => [k, p.id])),
        reason_codes: b.reasons.map(r => r.code)
      }))
    };
    const [r1, r2] = await Promise.all([
      fetch(sfBase + '/builds/explain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
      fetch(sfBase + '/builds/explain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(aiCallCount, 1, 'Concurrent identical explain requests must coalesce via singleflight');

    const r3 = await fetch(sfBase + '/builds/explain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const b3 = await r3.json();
    assert.equal(r3.status, 200);
    assert.equal(b3.data.ai_report_meta.cache_hit, true);
    assert.equal(aiCallCount, 1, 'Repeated identical explain request must hit hash cache');
  } finally {
    await new Promise(resolve => sfServer.close(resolve));
  }

  // Verify X-Request-Id echoed or generated on main app
  const reqIdCheck = await fetch(base + '/pc/parts?limit=1', { headers: { 'X-Request-Id': 'req-step5-check' } });
  assert.equal(reqIdCheck.headers.get('x-request-id'), 'req-step5-check');
});
