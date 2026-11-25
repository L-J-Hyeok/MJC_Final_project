'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const opsMetrics = require('../services/ops-metrics');

test('opsMetrics.sanitizeRoutePath strips query strings, numeric IDs, UUIDs, and share tokens', () => {
  assert.equal(
    opsMetrics.sanitizeRoutePath('/api/pc/builds/shared/42.' + 'a'.repeat(64) + '?secret=123'),
    '/api/pc/builds/shared/:token'
  );
  assert.equal(
    opsMetrics.sanitizeRoutePath('/api/admin/announcements/123e4567-e89b-12d3-a456-426614174000?foo=bar'),
    '/api/admin/announcements/:uuid'
  );
  assert.equal(
    opsMetrics.sanitizeRoutePath('/api/owned-devices/98765?cursor=10'),
    '/api/owned-devices/:id'
  );
});

test('opsMetrics records HTTP P50/P95 latency, slow requests, and PII-safe alerts', () => {
  const before = opsMetrics.snapshot().http;
  opsMetrics.recordRequest(200, 15, { requestId: 'req-fast', method: 'GET', route: '/api/smartphones?q=secret' });
  opsMetrics.recordRequest(502, 1250, { requestId: 'req-slow-502', method: 'POST', route: '/api/recommendations/42?token=abc' });

  const after = opsMetrics.snapshot().http;
  assert.equal(after.total_requests, before.total_requests + 2);
  assert.equal(after.status_5xx, before.status_5xx + 1);
  assert.equal(after.slow_requests, before.slow_requests + 1);
  assert.equal(typeof after.p50_ms, 'number');
  assert.equal(typeof after.p95_ms, 'number');

  const lastAlert = after.recent_alerts.at(-1);
  assert.equal(lastAlert.request_id, 'req-slow-502');
  assert.equal(lastAlert.method, 'POST');
  assert.equal(lastAlert.route, '/api/recommendations/:id');
  assert.equal(lastAlert.status, 502);
  assert.equal(lastAlert.duration_ms, 1250);
  assert.ok(!JSON.stringify(lastAlert).includes('token=abc'));
});

test('app sets standard security response headers and X-Request-Id without exposing x-powered-by', async () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevProvider = process.env.AI_PROVIDER;
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 't'.repeat(48);
  process.env.AI_PROVIDER = 'mock';

  const app = require('../app');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/non-existent-security-check`, {
      headers: { 'X-Request-Id': 'sec-hdr-01' }
    });
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
    assert.equal(res.headers.get('x-request-id'), 'sec-hdr-01');
  } finally {
    await new Promise(r => server.close(r));
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
  }
});

test('community /view stabilizes anonymous identity by IP, enforces burst 429 limit, and audits admin moderation', async () => {
  const express = require('express');
  const createCommunity = require('../routes/community');
  const seenIdentities = [];
  let sidCounter = 0;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.requestId = 'comm-audit-req-1';
    req.sessionID = 'fresh-sid-' + (++sidCounter);
    req.session = req.headers['x-test-user'] ? { user_id: req.headers['x-test-user'] } : {};
    next();
  });
  app.use('/api', createCommunity({
    viewLimitMax: 2,
    viewLimitWindowMs: 60000,
    admin: (req, _res, next) => { req.adminUser = { id: '5' }; next(); },
    store: {
      moderate: async (kind, postId, targetId, _body, purge) => ({ kind, postId, targetId, purge: Boolean(purge) })
    },
    details: {
      ready: async () => true,
      view: async (_id, identity) => {
        seenIdentities.push(identity);
        return { view_count: new Set(seenIdentities).size };
      }
    }
  }));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code || 'ERR' } }));

  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const postId = '123e4567-e89b-12d3-a456-426614174000';
  try {
    // 1. Two anonymous requests with different sessionIDs resolve to the same anon-ip identity (no cookie-drop inflation)
    const r1 = await fetch(`${base}/editorial/community/${postId}/view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const r2 = await fetch(`${base}/editorial/community/${postId}/view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(seenIdentities.length, 2);
    assert.ok(seenIdentities[0].startsWith('anon-ip:'));
    assert.equal(seenIdentities[0], seenIdentities[1]);

    // 2. Third request within window hits 429 RATE_LIMITED without calling details.view
    const r3 = await fetch(`${base}/editorial/community/${postId}/view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r3.status, 429);
    assert.equal((await r3.json()).error.code, 'RATE_LIMITED');
    assert.equal(seenIdentities.length, 2);

    // 3. Logged-in user uses user:<id> identity independently of anonymous IP limit
    const rUser = await fetch(`${base}/editorial/community/${postId}/view`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': '42' },
      body: '{}'
    });
    assert.equal(rUser.status, 200);
    assert.equal(seenIdentities[2], 'user:42');

    // 4. Admin moderation & purge record PII-safe audit trail entries
    const modRes = await fetch(`${base}/admin/community/${postId}/moderation`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hidden: true })
    });
    assert.equal(modRes.status, 200);
    const purgeRes = await fetch(`${base}/admin/community/${postId}/purge`, { method: 'DELETE' });
    assert.equal(purgeRes.status, 200);

    const recentAudit = opsMetrics.snapshot().recent_admin_audit;
    assert.ok(recentAudit.some(e => e.action === 'community.post.moderate' && e.actor_id === '5' && e.request_id === 'comm-audit-req-1'));
    assert.ok(recentAudit.some(e => e.action === 'community.post.purge' && e.actor_id === '5' && e.target === `post:${postId}`));
  } finally {
    await new Promise(r => server.close(r));
  }
});
