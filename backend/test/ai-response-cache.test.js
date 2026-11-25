'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createAiResponseCache, hashKey } = require('../services/ai-response-cache');
const opsMetrics = require('../services/ops-metrics');

test('hashKey produces identical digests regardless of object key order', () => {
  const k1 = hashKey({ b: 2, a: { y: 'hi', x: 1 }, c: undefined });
  const k2 = hashKey({ a: { x: 1, y: 'hi' }, b: 2 });
  assert.equal(k1, k2);
});

test('createAiResponseCache handles TTL, LRU eviction, deep-clone isolation, and skips uncacheable/error results', async () => {
  const cache = createAiResponseCache({ ttlMs: 80, maxEntries: 2, recordMetrics: false });
  let calls = 0;

  const r1 = await cache.run({
    keyInput: { k: 'a' },
    compute: async () => ({ n: ++calls, nested: { list: [1] } })
  });
  assert.equal(r1.cache_hit, false);
  assert.equal(r1.value.n, 1);

  // Mutating returned object must not corrupt cached entry
  r1.value.nested.list.push(999);
  const r1Hit = await cache.run({
    keyInput: { k: 'a' },
    compute: async () => ({ n: ++calls })
  });
  assert.equal(r1Hit.cache_hit, true);
  assert.deepEqual(r1Hit.value.nested.list, [1]);
  assert.equal(calls, 1);

  // Fill to capacity (2) and insert 3rd -> oldest ('b' evicted after 'a' was bumped? No: 'a' was bumped, add 'b', bump 'a', add 'c' -> 'b' evicted)
  await cache.run({ keyInput: { k: 'b' }, compute: async () => ({ n: ++calls }) });
  await cache.run({ keyInput: { k: 'a' }, compute: async () => ({ n: ++calls }) }); // bump 'a'
  await cache.run({ keyInput: { k: 'c' }, compute: async () => ({ n: ++calls }) }); // evicts 'b'
  assert.equal(cache.stats().size, 2);

  const bMiss = await cache.run({ keyInput: { k: 'b' }, compute: async () => ({ n: ++calls }) });
  assert.equal(bMiss.cache_hit, false);

  // shouldCache=false must not cache
  const uncached1 = await cache.run({
    keyInput: { k: 'no-cache' },
    shouldCache: () => false,
    compute: async () => ({ n: ++calls })
  });
  const uncached2 = await cache.run({
    keyInput: { k: 'no-cache' },
    shouldCache: () => false,
    compute: async () => ({ n: ++calls })
  });
  assert.equal(uncached1.cache_hit, false);
  assert.equal(uncached2.cache_hit, false);
  assert.notEqual(uncached1.value.n, uncached2.value.n);

  // Errors must not be cached
  await assert.rejects(
    cache.run({ keyInput: { k: 'err' }, compute: async () => { throw new Error('BOOM'); } }),
    /BOOM/
  );
  const recovered = await cache.run({ keyInput: { k: 'err' }, compute: async () => ({ ok: true }) });
  assert.equal(recovered.cache_hit, false);
  assert.deepEqual(recovered.value, { ok: true });

  // Wait past TTL -> expires
  await new Promise(r => setTimeout(r, 100));
  const expired = await cache.run({ keyInput: { k: 'err' }, compute: async () => ({ ok: 'fresh' }) });
  assert.equal(expired.cache_hit, false);
  assert.deepEqual(expired.value, { ok: 'fresh' });
});

test('createAiResponseCache coalesces concurrent callers and uses ref-counted AbortSignal cancellation', async () => {
  const cache = createAiResponseCache({ ttlMs: 5000, maxEntries: 10, recordMetrics: false });

  // Case 1: 2 concurrent callers share 1 upstream; caller 1 aborts -> upstream stays alive for caller 2
  let computeCount = 0;
  let sharedSignalObserved = null;
  let releaseCompute;
  const ac1 = new AbortController();
  const ac2 = new AbortController();

  const p1 = cache.run({
    keyInput: { job: 'shared' },
    signal: ac1.signal,
    compute: async sig => {
      computeCount += 1;
      sharedSignalObserved = sig;
      await new Promise(r => { releaseCompute = r; });
      return { ok: true, aborted: sig.aborted };
    }
  });
  const p2 = cache.run({
    keyInput: { job: 'shared' },
    signal: ac2.signal,
    compute: async () => {
      computeCount += 1;
      return { ok: false };
    }
  });

  // Abort only caller 1
  ac1.abort();
  await assert.rejects(p1, { code: 'AI_TIMEOUT' });
  assert.equal(sharedSignalObserved.aborted, false, 'Upstream must stay alive while caller 2 is still waiting');

  releaseCompute();
  const res2 = await p2;
  assert.equal(computeCount, 1);
  assert.equal(res2.coalesced, true);
  assert.deepEqual(res2.value, { ok: true, aborted: false });

  // Case 2: Sole caller aborts -> upstream signal aborts immediately
  let soleSignal = null;
  const acSole = new AbortController();
  const pSole = cache.run({
    keyInput: { job: 'sole' },
    signal: acSole.signal,
    compute: async sig => {
      soleSignal = sig;
      await new Promise((_res, rej) => {
        sig.addEventListener('abort', () => rej(new Error('UPSTREAM_ABORTED')), { once: true });
      });
    }
  });
  acSole.abort();
  await assert.rejects(pSole, { code: 'AI_TIMEOUT' });
  assert.equal(soleSignal.aborted, true, 'Upstream must abort when sole waiter disconnects');
});

test('POST /api/analysis caches responses, coalesces concurrent users, and clears cache on setAiAdapter', async () => {
  const connection = require('../db/connection');
  const recRouter = require('../routes/recommendations');
  const aiModule = require('../services/ai-adapter');
  const origGetDb = connection.getDatabase;
  const origProvider = process.env.AI_PROVIDER;

  process.env.AI_PROVIDER = 'mock';
  let analyzeCalls = 0;
  let slowGate = null;

  const fakeProfile = {
    common_json: { usages: ['work'], spending_style: 'value' },
    smartphone_json: { preferred_brands: ['samsung'], priorities: ['battery'] },
    confirmed_at: new Date('2026-01-01T00:00:00Z')
  };
  connection.getDatabase = () => ({
    models: {
      users: { findByPk: async id => ({ id: String(id) }) },
      profiles: { findByPk: async () => fakeProfile }
    }
  });

  recRouter.setAiAdapter(aiModule.createAiAdapter({
    mockAnalyzeFn: async args => {
      analyzeCalls += 1;
      if (slowGate) {
        const gate = slowGate;
        slowGate = null;
        await gate();
      }
      const res = aiModule.mockAnalyze(args);
      return {
        ...res,
        usage: { prompt_tokens: 30, output_tokens: 12, total_tokens: 42, estimated_cost_usd: 0.0001 }
      };
    }
  }));

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.session = { user_id: req.headers['x-test-uid'] || '1001' };
    next();
  });
  app.use('/api', recRouter);
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code || 'ERR' } }));

  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/api/analysis`;
  const postAnalysis = (uid, text) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-test-uid': uid },
    body: JSON.stringify({ purpose: 'purchase', text })
  });

  let releaseCompute = null;
  try {
    const beforeHits = opsMetrics.snapshot().ai.cache_hits;

    // 1. Concurrent identical requests from 2 users -> Singleflight executes adapter once
    let notifyEntered;
    const entered = new Promise(r => { notifyEntered = r; });
    const waitGate = new Promise(r => { releaseCompute = r; });
    slowGate = async () => {
      notifyEntered();
      await waitGate;
    };
    const req1 = postAnalysis('1001', '100만원 이하 삼성 스마트폰 추천해줘');
    await entered;
    const req2 = postAnalysis('1002', '100만원 이하 삼성 스마트폰 추천해줘');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(analyzeCalls, 1);
    releaseCompute();
    releaseCompute = null;

    const [r1, r2] = await Promise.all([req1, req2]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(analyzeCalls, 1);

    // 2. Subsequent identical request -> cache hit (0 tokens, cache_hit=true, opsMetrics bumped)
    const r3 = await postAnalysis('1003', '100만원 이하 삼성 스마트폰 추천해줘');
    assert.equal(r3.status, 200);
    const body3 = await r3.json();
    assert.equal(analyzeCalls, 1);
    assert.equal(body3.data.ai_meta.cache_hit, true);
    assert.equal(body3.data.ai_meta.usage.total_tokens, 0);
    assert.equal(opsMetrics.snapshot().ai.cache_hits, beforeHits + 1);

    // 3. setAiAdapter clears cache -> fresh invocation
    let adapter2Calls = 0;
    recRouter.setAiAdapter(aiModule.createAiAdapter({
      mockAnalyzeFn: async args => {
        adapter2Calls += 1;
        return aiModule.mockAnalyze(args);
      }
    }));
    const r4 = await postAnalysis('1003', '100만원 이하 삼성 스마트폰 추천해줘');
    assert.equal(r4.status, 200);
    const body4 = await r4.json();
    assert.equal(adapter2Calls, 1);
    assert.equal(body4.data.ai_meta.cache_hit, false);
  } finally {
    if (releaseCompute) releaseCompute();
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    recRouter.setAiAdapter(null);
    connection.getDatabase = origGetDb;
    if (origProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = origProvider;
  }
});

test('recommendExplainWithCache caches valid verified outputs across volatile age_hours and never caches tampered outputs', async () => {
  const recRouter = require('../routes/recommendations');
  const aiModule = require('../services/ai-adapter');
  const ranker = require('../services/recommendation-ranker');
  const origProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'mock';

  const makeAiContext = ageHours => {
    const profile = {
      version: 2,
      common: { usages: ['video'], spending_style: 'value' },
      smartphone: { preferred_brands: ['samsung'], priorities: ['battery'] }
    };
    const purchaseConditions = {
      hard: { budget_max_krw: 1000000, usages: ['video'], min_storage_gb: 256 },
      soft: { preferred_brands: ['samsung'], priorities: ['battery'] },
      purchase_reason: null,
      upgrade_context: null
    };
    const candidates = [
      {
        variant_id: '101',
        smartphone_id: '10',
        brand: 'samsung',
        model_name: 'Galaxy S25',
        domestic_model_number: 'SM-S931N',
        released_on_kr: '2025-02-07',
        verified: true,
        storage_gb: 256,
        ram_gb: 12,
        battery_mah: 4000,
        weight_g: 162,
        screen_inches: 6.2,
        refresh_hz: 120,
        os: 'android',
        supports_5g: true,
        wireless_charging: true,
        price: {
          observation_id: '5001',
          amount_krw: 950000,
          total_krw: 950000,
          shipping_krw: 0,
          price_source: 'verified_sale',
          expired: false,
          in_stock: true,
          verified: true,
          observed_at: '2026-11-23T10:00:00Z',
          expires_at: '2026-11-24T10:00:00Z',
          age_hours: ageHours
        },
        eligible_reasons: [
          { code: 'storage_meets_requirement', field: 'storage_gb', value: 256 },
          { code: 'budget_headroom', field: 'total_krw', value: 50000 },
          { code: 'preferred_brand_match', field: 'brand', value: 'samsung' }
        ]
      }
    ];
    const ranked = ranker.rankSmartphoneCandidates({
      candidates,
      profile,
      purchaseConditions,
      now: new Date('2026-11-23T11:00:00Z')
    });
    return {
      profile_snapshot: profile,
      purchase_conditions: purchaseConditions,
      replacement_device: null,
      keep_current_evaluation: null,
      candidates_snapshot: ranked.top_candidates.map(e => e.candidate),
      server_ranking: {
        policy_version: ranked.policy_version,
        items: ranked.public_ranking
      }
    };
  };

  try {
    let validCalls = 0;
    recRouter.setAiAdapter(aiModule.createAiAdapter({
      mockRecommendFn: async args => {
        validCalls += 1;
        const res = aiModule.mockRecommend(args);
        return {
          ...res,
          usage: { prompt_tokens: 100, output_tokens: 50, total_tokens: 150, estimated_cost_usd: 0.0005 }
        };
      }
    }));

    const first = await recRouter.recommendExplainWithCache({
      aiContext: makeAiContext(1.2),
      remainingMs: () => 30000,
      reqSignal: null
    });
    assert.equal(first.check.valid, true);
    assert.equal(first.cache_hit, false);
    assert.equal(first.totalUsage.total_tokens, 150);
    assert.equal(validCalls, 1);

    // Identical context except volatile age_hours -> cache hit, 0 tokens, re-validated
    const second = await recRouter.recommendExplainWithCache({
      aiContext: makeAiContext(3.7),
      remainingMs: () => 30000,
      reqSignal: null
    });
    assert.equal(second.check.valid, true);
    assert.equal(second.cache_hit, true);
    assert.equal(second.totalUsage.total_tokens, 0);
    assert.equal(validCalls, 1);

    // Tampered AI response -> retries once, fails validation, and is NOT cached
    let tamperedCalls = 0;
    recRouter.setAiAdapter(aiModule.createAiAdapter({
      mockRecommendFn: async () => {
        tamperedCalls += 1;
        return {
          output: {
            status: 'recommend',
            items: [{ variant_id: '999999', rank: 1, profile_refs: ['common.usages'], reason_codes: ['storage_meets_requirement'], evidence: [], uncertainties: [] }],
            questions: []
          },
          model_name: 'tampered',
          usage: { prompt_tokens: 10, output_tokens: 5, total_tokens: 15, estimated_cost_usd: 0 }
        };
      }
    }));

    const bad1 = await recRouter.recommendExplainWithCache({
      aiContext: makeAiContext(1.0),
      remainingMs: () => 30000,
      reqSignal: null
    });
    assert.equal(bad1.check.valid, false);
    assert.equal(tamperedCalls, 2);

    const bad2 = await recRouter.recommendExplainWithCache({
      aiContext: makeAiContext(1.0),
      remainingMs: () => 30000,
      reqSignal: null
    });
    assert.equal(bad2.check.valid, false);
    assert.equal(bad2.cache_hit, false);
    assert.equal(tamperedCalls, 4, 'Invalid AI outputs must never be served from cache');
  } finally {
    recRouter.setAiAdapter(null);
    if (origProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = origProvider;
  }
});
