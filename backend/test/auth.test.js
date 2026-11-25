'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const password = require('../auth/password');
const config = require('../auth/config');
const { deadline, IDLE, ABSOLUTE } = require('../auth/store');
test('scrypt format, random salts and constant-time verifier', async () => {
  const p = 'test-only-password-123';
  const start = Date.now();
  const hash = await password.hash(p);
  assert.ok(hash.startsWith('scrypt$131072$8$1$'));
  assert.ok(!hash.includes(p));
  assert.equal(await password.verify(p,hash),true);
  assert.equal(await password.verify(p+'x',hash),false);
  assert.equal(await password.verify(p,null),false);
  assert.notEqual(hash,await password.hash(p));
  console.log('scrypt five operations ms:',Date.now()-start);
});
test('scrypt concurrency is bounded at two', async () => {
  const a=password.hash('test-only-password-123'),b=password.hash('test-only-password-456');
  await assert.rejects(password.hash('test-only-password-789'),{code:'AUTH_BUSY'});
  await Promise.all([a,b]);
  console.log('scrypt process max RSS MiB:', Math.round(process.resourceUsage().maxRSS / 1024));
});
test('production cookie and explicit configuration', () => {
  const e={SESSION_SECRET:'x'.repeat(48),APP_ORIGIN:'https://example.invalid',NODE_ENV:'production'};
  const c=config(e);assert.equal(c.cookie.secure,true);assert.equal(c.cookie.httpOnly,true);assert.equal(c.cookie.sameSite,'lax');
  assert.equal(config({SESSION_SECRET:e.SESSION_SECRET}).cookie.secure,false);
  assert.throws(()=>config({...e,APP_ORIGIN:'http://example.invalid'}));
  assert.throws(()=>config({...e,SESSION_SECRET:''}));
  assert.throws(()=>config({SESSION_SECRET:e.SESSION_SECRET,APP_ORIGIN:'http://public.example'}));
});
test('idle and absolute deadlines',()=>{
 assert.equal(deadline({last_seen:1000,login_at:1000}),1000+IDLE);
 assert.equal(deadline({last_seen:ABSOLUTE,login_at:1000}),1000+ABSOLUTE);
});
test('development allows local :8080/:3000 origins while rejecting untrusted origins and production localhost', () => {
  const secret = 'x'.repeat(48);
  const devDefault = config({ SESSION_SECRET: secret });
  for (const ok of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:8080', 'http://127.0.0.1:8080']) {
    assert.ok(devDefault.allowedOrigins.includes(ok), 'missing ' + ok);
  }
  assert.ok(!devDefault.allowedOrigins.includes('http://localhost:9999'));
  assert.ok(!devDefault.allowedOrigins.includes('http://evil.example'));

  const devExplicit = config({ SESSION_SECRET: secret, APP_ORIGIN: 'http://127.0.0.1:8080' });
  assert.deepEqual(devExplicit.allowedOrigins, ['http://127.0.0.1:8080', 'http://localhost:8080']);

  const prod = config({ SESSION_SECRET: secret, NODE_ENV: 'production', APP_ORIGIN: 'https://app.example.invalid' });
  assert.deepEqual(prod.allowedOrigins, ['https://app.example.invalid']);
  assert.throws(() => config({ SESSION_SECRET: secret, NODE_ENV: 'production', APP_ORIGIN: 'http://localhost:8080' }));
});
test('CSRF and Origin middleware allows valid local :8080 proxy request and rejects bad Origin or token', async () => {
  const express = require('express');
  const http = require('node:http');
  const storeModule = require('../auth/store');
  const sessions = new Map();
  const origGet = storeModule.MysqlStore.prototype.get;
  const origSet = storeModule.MysqlStore.prototype.set;
  const origTouch = storeModule.MysqlStore.prototype.touch;
  const origDestroy = storeModule.MysqlStore.prototype.destroy;
  storeModule.MysqlStore.prototype.get = function (sid, cb) { cb(null, sessions.get(sid) || null); };
  storeModule.MysqlStore.prototype.set = function (sid, data, cb) { sessions.set(sid, data); cb(null); };
  storeModule.MysqlStore.prototype.touch = function (sid, data, cb) { sessions.set(sid, data); cb(null); };
  storeModule.MysqlStore.prototype.destroy = function (sid, cb) { sessions.delete(sid); cb(null); };
  try {
    const cfg = config({ SESSION_SECRET: 'x'.repeat(48) });
    const app = express();
    app.use(express.json());
    app.use('/api', require('../auth/middleware')(cfg));
    app.use('/api/auth', require('../routes/auth')(cfg));
    app.post('/api/ping', (req, res) => res.json({ ok: true }));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ error: { code: err.code || 'ERR' } }));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
      const base = 'http://127.0.0.1:' + server.address().port;
      const csrfRes = await fetch(base + '/api/auth/csrf');
      assert.equal(csrfRes.status, 200);
      const cookie = csrfRes.headers.get('set-cookie').split(';')[0];
      const { data: { csrf_token } } = await csrfRes.json();

      const okRes = await fetch(base + '/api/ping', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:8080', Cookie: cookie, 'X-CSRF-Token': csrf_token, 'Content-Type': 'application/json' },
        body: '{}'
      });
      assert.equal(okRes.status, 200);

      const badOrigin = await fetch(base + '/api/ping', {
        method: 'POST',
        headers: { Origin: 'http://evil.example', Cookie: cookie, 'X-CSRF-Token': csrf_token, 'Content-Type': 'application/json' },
        body: '{}'
      });
      assert.equal(badOrigin.status, 403);

      const badCsrf = await fetch(base + '/api/ping', {
        method: 'POST',
        headers: { Origin: 'http://localhost:8080', Cookie: cookie, 'X-CSRF-Token': '0'.repeat(64), 'Content-Type': 'application/json' },
        body: '{}'
      });
      assert.equal(badCsrf.status, 403);
    } finally {
      server.closeAllConnections?.();
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    storeModule.MysqlStore.prototype.get = origGet;
    storeModule.MysqlStore.prototype.set = origSet;
    storeModule.MysqlStore.prototype.touch = origTouch;
    storeModule.MysqlStore.prototype.destroy = origDestroy;
  }
});
test('limiter evicts LRU entries at capacity instead of blocking legitimate users', () => {
  const createLimiter = require('../auth/limiter');
  const lim = createLimiter({ maxEntries: 3 });
  assert.ok(lim.take('k1', 2, 60000));
  assert.ok(lim.take('k2', 2, 60000));
  assert.ok(lim.take('k3', 2, 60000));
  // Touch k1 so k2 becomes least recently used, then insert k4 -> k2 evicted, k4 allowed!
  assert.ok(lim.take('k1', 2, 60000));
  assert.equal(lim.take('k1', 2, 60000), null);
  const rel4 = lim.take('k4', 2, 60000);
  assert.ok(rel4, 'New key must not be blocked globally at capacity');
  rel4();
});
test('pruneExpiredSessions and createRequestAbortSignal behave safely', async () => {
  const { pruneExpiredSessions } = require('../auth/store');
  const { Op } = require('sequelize');
  let capturedWhere = null;
  await pruneExpiredSessions({
    models: { sessions: { async destroy({ where }) { capturedWhere = where; return 3; } } }
  }, new Date('2026-11-23T00:00:00Z'));
  assert.ok(capturedWhere.expires_at[Op.lte] instanceof Date);

  const express = require('express');
  const createRequestAbortSignal = require('../http/request-abort');
  const signals = [];
  const app = express();
  app.get('/ok', (req, res) => {
    const ab = createRequestAbortSignal(req, res);
    signals.push(ab);
    res.json({ ok: true });
    ab.dispose();
  });
  app.get('/slow', (req, res) => {
    const ab = createRequestAbortSignal(req, res);
    signals.push(ab);
    res.on('close', () => ab.dispose());
  });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const okRes = await fetch(base + '/ok');
    assert.equal(okRes.status, 200);
    assert.equal(signals[0].signal.aborted, false);

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    await assert.rejects(fetch(base + '/slow', { signal: ac.signal }));
    await new Promise(r => setTimeout(r, 30));
    assert.equal(signals.at(-1).signal.aborted, true);
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  }
});
