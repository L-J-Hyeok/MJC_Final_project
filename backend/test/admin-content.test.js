'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const connection = require('../db/connection');
const routes = require('../routes/admin-dashboard');
const { createEditorialStore } = require('../services/editorial-store');

test('main Express app integrates editorial, navigation, activity and announcement editing with session/CSRF and public privacy', async t => {
  const { db } = await require('./helpers/admin-dashboard-fixture')();
  const tempRoot = path.resolve(__dirname, '../../.tmp');
  await fs.mkdir(tempRoot, { recursive: true });
  const dir = await fs.mkdtemp(path.join(tempRoot, 'admin-content-'));
  const file = path.join(dir, 'editorial.json');
  const posts = createEditorialStore(file);
  const options = { getDatabase: () => db, getEnv: () => ({ ADMIN_USER_IDS: '5,9' }),
    menuFile: path.join(dir, 'navigation.json'), editorialStore: posts };
  const query = db.query;
  db.query = (sql, opts) => sql.includes('generate_series')
    ? Promise.resolve([Array.from({ length: opts.replacements.days }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, signups: 0, recommendations: 0 }))])
    : query(sql, opts);
  const saved = { getDatabase: connection.getDatabase, publicRouter: routes.createPublicAnnouncementsRouter,
    adminRouter: routes.createAdminDashboardRouter };
  const environment = { NODE_ENV: 'test', SESSION_SECRET: crypto.randomBytes(48).toString('hex'),
    APP_ORIGIN: 'http://127.0.0.1:8080', ADMIN_USER_IDS: '5,9', AI_PROVIDER: 'mock' };
  const previous = Object.fromEntries(Object.keys(environment).map(key => [key, process.env[key]]));
  Object.assign(process.env, environment);
  connection.getDatabase = () => db;
  routes.createPublicAnnouncementsRouter = () => saved.publicRouter(options);
  routes.createAdminDashboardRouter = () => saved.adminRouter(options);
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    connection.getDatabase = saved.getDatabase;
    routes.createPublicAnnouncementsRouter = saved.publicRouter;
    routes.createAdminDashboardRouter = saved.adminRouter;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    // This directory was created above under this repository's .tmp only.
    assert.equal(path.dirname(dir), tempRoot);
    await fs.rm(dir, { recursive: true, force: true });
  });
  const app = require('../app');
  server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  function client() {
    let cookie = '';
    return async (method, route, body, token, origin = environment.APP_ORIGIN) => {
      const response = await fetch(base + route, { method, headers: {
        Origin: origin, ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { 'X-CSRF-Token': token } : {})
      }, body: body === undefined ? undefined : JSON.stringify(body) });
      const next = response.headers.get('set-cookie');
      if (next) cookie = next.split(';')[0];
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
  }
  const guest = client(), admin = client(), member = client();
  const login = async (request, email, password) => {
    const csrf = (await request('GET', '/auth/csrf')).body.data.csrf_token;
    const result = await request('POST', '/auth/login', { email, password }, csrf);
    assert.equal(result.status, 200);
    return result.body.data.csrf_token;
  };
  const adminCsrf = await login(admin, 'mjc', '123456789');
  const memberCsrf = await login(member, 'member@example.com', 'user-password-123');
  const draft = { title: '격리 테스트 이야기', body: '<script>literal text</script>', category: 'buying', active: false };
  assert.equal((await guest('GET', '/admin/editorial/community')).status, 401);
  assert.equal((await member('POST', '/admin/editorial/community', draft, memberCsrf)).status, 403);
  assert.equal((await admin('POST', '/admin/editorial/community', draft)).status, 403);
  assert.equal((await admin('POST', '/admin/editorial/community', draft, adminCsrf, 'https://untrusted.example.invalid')).status, 403);
  assert.equal((await guest('GET', '/editorial/toString')).status, 404);
  for (const source_url of ['javascript:alert(1)', 'http://example.invalid/', 'https://user:pass@example.invalid/']) {
    assert.equal((await admin('POST', '/admin/editorial/news', { ...draft, category: 'release', source_url }, adminCsrf)).status, 422);
  }
  const created = await Promise.all([
    admin('POST', '/admin/editorial/community', draft, adminCsrf),
    admin('POST', '/admin/editorial/news', { ...draft, category: 'release', source_url: 'https://example.invalid/news', active: true }, adminCsrf)
  ]);
  assert(created.every(row => row.status === 201));
  const id = created[0].body.data.id;
  const route = '/editorial/community/' + id;
  assert.deepEqual((await guest('GET', '/editorial/community')).body.data, []);
  assert.equal((await guest('GET', route)).status, 404);
  assert.equal((await admin('GET', '/admin/editorial/community')).body.data[0].id, id);
  assert.equal((await admin('PUT', '/admin' + route, { ...draft, title: '공개 이야기', active: true }, adminCsrf)).status, 200);
  const publicRow = (await guest('GET', '/editorial/community')).body.data[0];
  assert.equal(publicRow.title, '공개 이야기');
  assert.equal(publicRow.active, undefined);
  assert.equal((await guest('GET', route)).body.data.body, draft.body);
  assert.equal((await createEditorialStore(file).list('news')).length, 1);
  assert.equal((await admin('DELETE', '/admin' + route, undefined, adminCsrf)).status, 200);
  assert.equal((await guest('GET', route)).status, 404);
  assert.equal((await admin('PUT', '/admin/navigation-settings', { visible: ['/profile'] }, adminCsrf)).status, 422);
  assert.deepEqual((await admin('PUT', '/admin/navigation-settings', { visible: ['/compare'] }, adminCsrf)).body.data, ['/compare']);
  assert.deepEqual((await guest('GET', '/navigation-settings')).body.data, ['/compare']);
  assert.equal((await member('GET', '/admin/activity')).status, 403);
  assert.equal((await admin('GET', '/admin/activity?days=365')).status, 422);
  assert.equal((await admin('GET', '/admin/activity?days=7')).body.data.length, 7);
  const notice = { title: '공지 테스트', body: '수정 전', level: 'notice', active: true };
  const announcement = await admin('POST', '/admin/announcements', notice, adminCsrf);
  assert.equal(announcement.status, 201);
  const announcementRoute = '/admin/announcements/' + announcement.body.data.id;
  assert.equal((await member('PUT', announcementRoute, notice, memberCsrf)).status, 403);
  assert.equal((await admin('PUT', announcementRoute, { ...notice, body: '수정 후' }, adminCsrf)).status, 200);
  const publicNotice = (await guest('GET', '/announcements')).body.data[0];
  assert.equal(publicNotice.body, '수정 후');
  assert.equal(publicNotice.created_by, undefined);
  assert.equal((await admin('GET', '/admin/announcements')).body.data[0].created_by, 'mjc');
  assert.equal((await admin('PUT', announcementRoute, { ...notice, active: false }, adminCsrf)).status, 200);
  assert.deepEqual((await guest('GET', '/announcements')).body.data, []);
  assert.equal((await admin('PUT', '/admin/announcements/missing', notice, adminCsrf)).status, 404);
  const overview = await admin('GET', '/admin/overview');
  assert.equal(overview.status, 200);
  assert(overview.body.data.catalog.by_category.find(row => row.code === 'smartphone').latest_observed_at);
  assert.equal((await guest('GET', '/profile')).status, 401);
  assert.equal((await guest('GET', '/recommendations')).status, 401);
  assert.equal((await admin('POST', '/auth/logout', {}, adminCsrf)).status, 204);
  assert.equal((await admin('GET', '/admin/editorial/community')).status, 401);
});
