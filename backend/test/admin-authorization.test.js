'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const connection = require('../db/connection');

test('public signup cannot claim administrator access, which requires an explicit ID grant', async t => {
  const users = new Map();
  const sessions = new Map();
  let userId = 0;
  const sessionKey = sid => sid.toString('hex');
  const db = {
    transaction: async work => work({}),
    models: {
      users: {
        async create(values) {
          const user = { ...values, id: String(++userId) };
          users.set(user.id, user);
          return user;
        },
        async findByPk(id) { return users.get(String(id)); },
        async findOne({ where }) { return [...users.values()].find(user => user.email === where.email); }
      },
      profiles: { async create() {} },
      sessions: {
        async findByPk(sid) { return sessions.get(sessionKey(sid)); },
        async create(values) { sessions.set(sessionKey(values.sid_hash), values); },
        async update(values, { where }) {
          const key = sessionKey(where.sid_hash);
          if (sessions.has(key)) sessions.set(key, { ...sessions.get(key), ...values });
        },
        async destroy({ where }) { sessions.delete(sessionKey(where.sid_hash)); }
      }
    }
  };
  const originalGetDatabase = connection.getDatabase;
  connection.getDatabase = () => db;
  t.after(() => { connection.getDatabase = originalGetDatabase; });

  const config = require('../auth/config')({
    SESSION_SECRET: 'test-only-session-signing-material-32-bytes',
    APP_ORIGIN: 'http://localhost:8080'
  });
  const reservedEmail = 'reserved-admin@example.invalid';
  const permissions = { ADMIN_EMAILS: reservedEmail };
  let reviewWrites = 0;
  const app = express();
  app.use(express.json());
  app.use('/api', require('../auth/middleware')(config));
  app.use('/api/auth', require('../routes/auth')(config));
  app.use('/api/admin', require('../routes/admin-candidates')({
    getDatabase: () => db,
    getEnv: () => permissions,
    loadLiveIndex: async () => ({}),
    reviewStore: {
      async reviewCandidate() {
        reviewWrites++;
        return { status: 'approved' };
      }
    }
  }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: { code: error.code } }));
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));

  function client() {
    let cookie;
    return async (method, route, body, csrf) => {
      const headers = { Origin: config.origin };
      if (cookie) headers.Cookie = cookie;
      if (body) headers['Content-Type'] = 'application/json';
      if (csrf) headers['X-CSRF-Token'] = csrf;
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + route, {
        method, headers, body: body ? JSON.stringify(body) : undefined
      });
      const nextCookie = response.headers.get('set-cookie');
      if (nextCookie) cookie = nextCookie.split(';')[0];
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
  }

  const credentials = email => ({ email, password: 'isolated-test-account-password' });
  async function signupAndLogin(request, email) {
    const token = (await request('GET', '/auth/csrf')).body.data.csrf_token;
    assert.equal((await request('POST', '/auth/register', credentials(email))).status, 403);
    const signup = await request('POST', '/auth/register', credentials(email), token);
    assert.equal(signup.status, 201);
    assert.deepEqual(Object.keys(signup.body.data).sort(), ['email', 'id']);
    const login = await request('POST', '/auth/login', credentials(email), token);
    assert.equal(login.status, 200);
    assert.notEqual(login.body.data.csrf_token, token);
    return { id: signup.body.data.id, csrf: login.body.data.csrf_token };
  }

  const attacker = client();
  const approved = client();
  const review = { action: 'approve', reason: 'isolated test' };
  assert.equal((await attacker('GET', '/admin/session')).status, 401);
  const claimant = await signupAndLogin(attacker, reservedEmail);
  assert.equal((await attacker('GET', '/admin/session')).status, 403);
  const owner = await signupAndLogin(approved, 'preapproved@example.invalid');
  assert.equal((await approved('GET', '/admin/session')).status, 403);

  // Simulate an operator making a trusted configuration change, not an API grant.
  permissions.ADMIN_USER_IDS = owner.id;
  assert.deepEqual((await attacker('GET', '/auth/me')).body.data, { id: claimant.id, email: reservedEmail });
  assert.equal((await attacker('GET', '/admin/session')).status, 403);
  assert.equal((await attacker('POST', '/admin/candidates/fixture/review', review, claimant.csrf)).status, 403);
  assert.equal((await attacker('POST', '/admin/candidates/fixture/register', {}, claimant.csrf)).status, 403);
  assert.equal(reviewWrites, 0);

  const admin = await approved('GET', '/admin/session');
  assert.equal(admin.status, 200);
  assert.equal(admin.body.data.user.id, owner.id);
  assert.equal((await approved('POST', '/admin/candidates/fixture/review', review)).status, 403);
  assert.equal((await approved('POST', '/admin/candidates/fixture/review', review, owner.csrf)).status, 200);
  assert.equal(reviewWrites, 1);
  assert.equal((await approved('POST', '/auth/logout', {}, owner.csrf)).status, 204);
  assert.equal((await approved('GET', '/admin/session')).status, 401);
});
