'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const connection = require('../db/connection');
const authPassword = require('../auth/password');
const adminDashRoutes = require('../routes/admin-dashboard');

test('admin login allows "mjc", enforces requireAdmin, supports >300 overview counts, announcements, price-targets, and price-snapshot', async (t) => {
  const adminPassHash = await authPassword.hash('123456789');
  const normalPassHash = await authPassword.hash('user-password-123');

  const users = new Map([
    ['5', { id: '5', email: 'mjc', password_hash: adminPassHash, created_at: new Date() }],
    ['8', { id: '8', email: 'member@example.com', password_hash: normalPassHash, created_at: new Date() }],
    ['9', { id: '9', email: 'otheradmin@example.com', password_hash: normalPassHash, created_at: new Date() }]
  ]);
  const sessions = new Map();
  const announcements = [];
  const priceObservations = [];
  const catalogPriceObservations = [];
  const destroyCalls = [];
  const sessionKey = (sid) => sid.toString('hex');

  const db = {
    getDialect: () => 'postgres',
    transaction: async (work) => work({}),
    query: async (sql, opts = {}) => {
      const rep = opts.replacements || {};
      const q = String(sql);

      if (q.includes('CREATE TABLE IF NOT EXISTS admin_announcements')) return [];
      if (q.includes('FROM pg_tables') || q.includes('information_schema.columns')) {
        return [{ column_name: 'is_test' }, { column_name: 'verified' }, { column_name: 'review_status' }];
      }

      // Announcements CRUD SQL simulation
      if (q.includes('INSERT INTO admin_announcements')) {
        announcements.unshift({
          id: rep.id,
          title: rep.title,
          body: rep.body,
          level: rep.level,
          active: rep.active,
          created_by: rep.created_by,
          created_at: rep.created_at,
          updated_at: null
        });
        return [[], 1];
      }
      if (q.includes('UPDATE admin_announcements')) {
        const idx = announcements.findIndex((a) => a.id === rep.id);
        if (idx < 0) return [];
        announcements[idx] = { ...announcements[idx], active: rep.active, updated_at: rep.updatedAt };
        return [announcements[idx]];
      }
      if (q.includes('DELETE FROM admin_announcements')) {
        const idx = announcements.findIndex((a) => a.id === rep.id);
        if (idx < 0) return [];
        const [removed] = announcements.splice(idx, 1);
        return [{ id: removed.id }];
      }
      if (q.includes('FROM admin_announcements')) {
        const list = q.includes('WHERE active IS TRUE') ? announcements.filter((a) => a.active) : [...announcements];
        return list;
      }

      // Overview aggregation queries (simulate >300 recommendations cleanly)
      if (q.includes('FROM recommendations') && q.includes('AS st_recommend')) {
        return [{
          total: 450,
          st_recommend: 310,
          st_keep: 90,
          st_no_match: 30,
          st_clarify: 10,
          st_defer: 5,
          st_failed: 5,
          recent_7d: 18,
          m_gemini: 400,
          m_mock: 50
        }];
      }
      if (q.includes('AS day_key') && q.includes('FROM recommendations')) {
        const { toKstDateKey } = require('../services/price-history');
        return [{ day_key: toKstDateKey(new Date()), cnt: 2 }];
      }
      if (q.includes('WITH bounds AS') && q.includes('daily_signups') && q.includes('daily_recs')) {
        return [[{ date: '2026-11-23', signups: 1, recommendations: 2 }]];
      }
      if (q.includes('FROM recommendations r') && q.includes('LIMIT 300')) {
        return [{
          id: '450',
          status: 'recommend',
          model_name: 'gemini-3.5-flash-lite',
          input_snapshot: { hard: { budget_max_krw: 1200000, usages: ['camera'] } },
          created_at: new Date().toISOString(),
          user_email: 'member@example.com'
        }, {
          id: '449',
          status: 'failed',
          model_name: 'mock',
          input_snapshot: '{broken-json',
          created_at: new Date().toISOString(),
          user_email: 'member@example.com'
        }];
      }
      // User list (check before owned_devices subquery match)
      if (q.includes('FROM users u')) {
        return [...users.values()].map((u) => ({
          id: u.id,
          email: u.email,
          created_at: u.created_at,
          profile_confirmed: false,
          owned_count: 0,
          rec_count: 0
        }));
      }
      if (q.includes('SUM(CASE WHEN created_at >= :since7d THEN 1 ELSE 0 END) AS new_7d')) {
        return [{ total: users.size, new_7d: 2 }];
      }
      if (q.includes('FROM profiles WHERE confirmed_at IS NOT NULL')) return [{ confirmed_count: 2 }];
      if (q.includes('FROM owned_devices od')) return [];
      if (q.includes('FROM owned_devices')) return [{ total_devices: 3, owners_count: 2 }];
      if (q.includes('FROM smartphones s') && q.includes('AS skus')) return [{ models: 44, skus: 310 }];
      if (q.includes('FROM catalog_models') && q.includes('GROUP BY category_code')) return [{ category_code: 'tablet', models: 19 }];
      if (q.includes('FROM catalog_skus k')) return [{ category_code: 'tablet', skus: 28 }];
      if (q.includes('FROM price_observations') && q.includes('MAX(observed_at)')) return [{ cnt: 93 + priceObservations.length, latest_at: new Date().toISOString() }];
      if (q.includes('FROM catalog_price_observations p') && q.includes('GROUP BY m.category_code')) return [{ category_code: 'tablet', cnt: 26, latest_at: new Date().toISOString() }];

      // Price targets listing
      if (/catalog_brands/i.test(q)) {
        throw new Error('relation "catalog_brands" does not exist');
      }
      if (q.includes('FROM smartphone_variants v') && q.includes('v.launch_price_krw')) {
        return [{ id: '90000475', brand: 'apple', model_name: 'iPhone 16 Pro Max', storage_gb: 256, color: '데저트 티타늄', launch_price_krw: 1900000 }];
      }
      if (q.includes('FROM catalog_models m') && q.includes('m.brand AS brand_name') && q.includes('lowest_price')) {
        return [{ id: '1', brand_name: 'Samsung', model_name: 'Galaxy Tab S9', lowest_price: 980000 }];
      }

      // Price snapshot lookups & inserts
      if (q.includes('SELECT id FROM smartphone_variants WHERE id =')) {
        return String(rep.vid) === '90000475' ? [{ id: '90000475' }] : [];
      }
      if (q.includes('INSERT INTO price_observations')) {
        priceObservations.push({ sql: q, ...rep });
        return [[], 1];
      }
      if (q.includes('SELECT id FROM catalog_models WHERE id =')) {
        return String(rep.mid) === '1' && rep.cat === 'tablet' ? [{ id: '1' }] : [];
      }
      if (q.includes('SELECT id FROM catalog_skus WHERE id =')) {
        return String(rep.sid) === '10' && String(rep.mid) === '1' && rep.cat === 'tablet' ? [{ id: '10' }] : [];
      }
      if (q.includes('INSERT INTO catalog_price_observations')) {
        if (/\btarget_key\b/i.test(q)) {
          throw new Error('cannot insert a non-DEFAULT value into column "target_key"');
        }
        catalogPriceObservations.push({ sql: q, ...rep });
        return [[], 1];
      }
      if (q.includes('FROM public.admin_storage_documents')) {
        return rep.key === 'candidate_report' ? [[{ payload: { candidates: [] }, revision: 1 }], 1] : [[], 0];
      }
      if (q.includes('FROM smartphones\n') || q.includes('FROM smartphone_variants\n')) {
        return [[], 0];
      }

      return [];
    },
    models: {
      users: {
        async findByPk(id) { return users.get(String(id)) || null; },
        async findOne({ where }) { return [...users.values()].find((u) => u.email === where.email) || null; },
        async create(values) {
          const id = String(users.size + 10);
          const u = { ...values, id, created_at: new Date() };
          users.set(id, u);
          return u;
        },
        async destroy({ where }) {
          destroyCalls.push(['users', String(where.id)]);
          users.delete(String(where.id));
        }
      },
      profiles: {
        async create() {},
        async destroy({ where }) { destroyCalls.push(['profiles', String(where.user_id)]); }
      },
      owned_devices: {
        async destroy({ where }) { destroyCalls.push(['owned_devices', String(where.user_id)]); }
      },
      recommendations: {
        async destroy({ where }) { destroyCalls.push(['recommendations', String(where.user_id)]); }
      },
      sessions: {
        async findByPk(sid) { return sessions.get(sessionKey(sid)) || null; },
        async create(values) { sessions.set(sessionKey(values.sid_hash), values); },
        async update(values, { where }) {
          const key = sessionKey(where.sid_hash);
          if (sessions.has(key)) sessions.set(key, { ...sessions.get(key), ...values });
        },
        async destroy({ where }) {
          if (where.sid_hash) sessions.delete(sessionKey(where.sid_hash));
          if (where.user_id) destroyCalls.push(['sessions', String(where.user_id)]);
        }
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
  const env = { ADMIN_USER_IDS: '5,9' };

  const app = express();
  app.use(express.json());
  app.use('/api', require('../auth/middleware')(config));
  app.use('/api/auth', require('../routes/auth')(config));
  app.use('/api', adminDashRoutes.createPublicAnnouncementsRouter({ getDatabase: () => db }));
  app.use('/api/admin', adminDashRoutes.createAdminDashboardRouter({
    getDatabase: () => db,
    getEnv: () => env
  }));
  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({ error: { code: error.code, message: error.message } });
  });

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  function makeClient() {
    let cookie;
    return async (method, route, body, csrf) => {
      const headers = { Origin: config.origin };
      if (cookie) headers.Cookie = cookie;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (csrf) headers['X-CSRF-Token'] = csrf;
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + route, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      const nextCookie = response.headers.get('set-cookie');
      if (nextCookie) cookie = nextCookie.split(';')[0];
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
  }

  const adminClient = makeClient();
  const userClient = makeClient();

  // Public register still rejects non-email ID
  const csrfA = (await adminClient('GET', '/auth/csrf')).body.data.csrf_token;
  assert.equal((await adminClient('POST', '/auth/register', { email: 'mjc', password: '123456789' }, csrfA)).status, 422);

  // Admin login with ID 'mjc' succeeds
  const adminLogin = await adminClient('POST', '/auth/login', { email: 'mjc', password: '123456789' }, csrfA);
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.data.user.email, 'mjc');
  const adminCsrf = adminLogin.body.data.csrf_token;

  // Normal user blocked from admin dashboard routes
  const csrfU = (await userClient('GET', '/auth/csrf')).body.data.csrf_token;
  const userLogin = await userClient('POST', '/auth/login', { email: 'member@example.com', password: 'user-password-123' }, csrfU);
  assert.equal(userLogin.status, 200);
  const userCsrf = userLogin.body.data.csrf_token;
  assert.equal((await userClient('GET', '/admin/overview')).status, 403);
  assert.equal((await userClient('GET', '/admin/price-targets?category=smartphone')).status, 403);
  assert.equal((await userClient('POST', '/admin/price-snapshot', { category: 'smartphone', variant_id: '90000475', amount_krw: 1090000, seller_name: '쿠팡' }, userCsrf)).status, 403);
  assert.equal((await userClient('DELETE', '/admin/users/8', undefined, userCsrf)).status, 403);

  // Overview aggregates exact SQL totals (> 300 recs not capped!)
  const overviewRes = await adminClient('GET', '/admin/overview');
  assert.equal(overviewRes.status, 200);
  assert.equal(overviewRes.body.data.recommendations.total, 450);
  assert.equal(overviewRes.body.data.recommendations.by_status.recommend, 310);
  assert.equal(overviewRes.body.data.recommendations.recent_7d, 18);

  // Lightweight price-targets endpoint works for smartphone and tablet, rejects unknown category
  const spTargets = await adminClient('GET', '/admin/price-targets?category=smartphone');
  assert.equal(spTargets.status, 200);
  assert.equal(spTargets.body.data[0].id, '90000475');
  const tabTargets = await adminClient('GET', '/admin/price-targets?category=tablet');
  assert.equal(tabTargets.status, 200);
  assert.equal(tabTargets.body.data[0].id, '1');
  assert.equal((await adminClient('GET', '/admin/price-targets?category=invalid')).status, 422);

  // Price snapshot writes + validation
  // Missing product_url is rejected (no fabricated Danawa fallback URL)
  assert.equal((await adminClient('POST', '/admin/price-snapshot', {
    category: 'smartphone',
    variant_id: '90000475',
    amount_krw: 1090000,
    seller_name: '쿠팡'
  }, adminCsrf)).status, 422);

  const spSnap = await adminClient('POST', '/admin/price-snapshot', {
    category: 'smartphone',
    variant_id: '90000475',
    amount_krw: 1090000,
    seller_name: '쿠팡',
    product_url: 'https://www.coupang.com/vp/products/12345'
  }, adminCsrf);
  assert.equal(spSnap.status, 201);
  assert.equal(priceObservations.length, 1);
  assert.equal(priceObservations[0].url, 'https://www.coupang.com/vp/products/12345');
  assert.equal(priceObservations[0].expiresAt.getTime() - priceObservations[0].now.getTime(), 24 * 60 * 60 * 1000);
  assert.match(priceObservations[0].sql, /NULL,\s*:now,\s*:expiresAt,\s*'[^']+',\s*FALSE,\s*FALSE,\s*FALSE,\s*FALSE/);

  const catalogService = require('../services/smartphone-catalog');
  const evaluatedManual = catalogService.evaluateObservation({
    id: '100',
    variant_id: '90000475',
    source_name: 'admin_snapshot',
    source_url: priceObservations[0].url,
    seller_name: priceObservations[0].seller,
    amount_krw: priceObservations[0].amount,
    shipping_krw: null,
    observed_at: priceObservations[0].now,
    expires_at: priceObservations[0].expiresAt,
    conditions_text: '관리자 수동 참고 가격 (판매조건·배송비·재고·자급제 미확인)',
    unconditional: false,
    in_stock: false,
    is_new: false,
    is_unlocked: false
  }, priceObservations[0].now);
  assert.equal(evaluatedManual.price_source, 'reference_sale');
  assert.equal(evaluatedManual.eligible, false);
  assert.equal(evaluatedManual.purchase_verified, false);
  assert.equal(evaluatedManual.is_expired, false);

  const tabSnap = await adminClient('POST', '/admin/price-snapshot', {
    category: 'tablet',
    model_id: '1',
    amount_krw: 980000,
    seller_name: '삼성닷컴',
    product_url: 'https://www.samsung.com/sec/'
  }, adminCsrf);
  assert.equal(tabSnap.status, 201);
  assert.equal(catalogPriceObservations.length, 1);
  assert.equal(Object.hasOwn(catalogPriceObservations[0], 'targetKey'), false);

  // Valid model-SKU link succeeds; mismatched SKU returns 404
  const tabSkuSnap = await adminClient('POST', '/admin/price-snapshot', {
    category: 'tablet',
    model_id: '1',
    sku_id: '10',
    amount_krw: 990000,
    seller_name: '삼성닷컴',
    product_url: 'https://www.samsung.com/sec/'
  }, adminCsrf);
  assert.equal(tabSkuSnap.status, 201);
  assert.equal(tabSkuSnap.body.data.sku_id, '10');
  assert.equal((await adminClient('POST', '/admin/price-snapshot', {
    category: 'tablet',
    model_id: '1',
    sku_id: '999',
    amount_krw: 990000,
    seller_name: '삼성닷컴',
    product_url: 'https://www.samsung.com/sec/'
  }, adminCsrf)).status, 404);

  // Rejects non-https, malformed, or credentialed product_url and missing IDs cleanly
  for (const badUrl of [
    '',
    'http://insecure.example.com',
    'https://[invalid-url',
    'https://user:pass@www.samsung.com/sec/'
  ]) {
    assert.equal((await adminClient('POST', '/admin/price-snapshot', {
      category: 'smartphone',
      variant_id: '90000475',
      amount_krw: 1090000,
      seller_name: '쿠팡',
      product_url: badUrl
    }, adminCsrf)).status, 422);
  }
  assert.equal((await adminClient('POST', '/admin/price-snapshot', {
    category: 'smartphone',
    variant_id: '99999999',
    amount_krw: 1090000,
    seller_name: '쿠팡',
    product_url: 'https://www.coupang.com/vp/products/12345'
  }, adminCsrf)).status, 404);

  // Admin activity CTE endpoint & input guard
  const actRes = await adminClient('GET', '/admin/activity?days=30');
  assert.equal(actRes.status, 200);
  assert.equal(actRes.body.data.length, 1);
  assert.equal(actRes.body.data[0].recommendations, 2);
  assert.equal((await adminClient('GET', '/admin/activity?days=99')).status, 422);

  // Admin ops-health & X-Request-Id observability
  assert.equal((await userClient('GET', '/admin/ops-health')).status, 403);
  const opsRes = await adminClient('GET', '/admin/ops-health');
  assert.equal(opsRes.status, 200);
  assert.equal(opsRes.body.data.db.connected, true);
  assert.ok(opsRes.body.data.pc_catalog.total_parts >= 300);
  assert.ok(opsRes.body.data.metrics && typeof opsRes.body.data.metrics.uptime_sec === 'number');

  // User list & self/admin delete guards
  assert.equal((await adminClient('GET', '/admin/users')).body.data.length, 3);
  assert.equal((await adminClient('DELETE', '/admin/users/5', undefined, adminCsrf)).status, 422);
  assert.equal((await adminClient('DELETE', '/admin/users/9', undefined, adminCsrf)).status, 403);
  assert.equal((await adminClient('DELETE', '/admin/users/8', undefined, adminCsrf)).status, 200);
  assert.equal(users.has('8'), false);
  assert.ok(destroyCalls.some(([tbl, id]) => tbl === 'users' && id === '8'));

  // Rejects invalid announcement level (422)
  assert.equal((await adminClient('POST', '/admin/announcements', {
    title: '잘못된 레벨',
    body: '레벨 검증 테스트',
    level: 'critical',
    active: true
  }, adminCsrf)).status, 422);

  // Announcements SQL CRUD + strict boolean toggle check
  const createRes = await adminClient('POST', '/admin/announcements', {
    title: '시스템 점검 안내',
    body: '오늘 자정 가격 데이터 갱신 예정',
    level: 'maintenance',
    active: true
  }, adminCsrf);
  assert.equal(createRes.status, 201);
  const annId = createRes.body.data.id;

  const publicAnnRes = await userClient('GET', '/announcements');
  assert.equal(publicAnnRes.body.data.length, 1);
  assert.equal(Object.hasOwn(publicAnnRes.body.data[0], 'created_by'), false);
  assert.equal(publicAnnRes.body.data[0].title, '시스템 점검 안내');
  const adminAnnRes = await adminClient('GET', '/admin/announcements');
  assert.equal(adminAnnRes.body.data.length, 1);
  assert.equal(adminAnnRes.body.data[0].created_by, 'mjc');
  assert.equal((await adminClient('PATCH', `/admin/announcements/${annId}`, {}, adminCsrf)).status, 422);
  assert.equal((await adminClient('PATCH', `/admin/announcements/${annId}`, { active: false }, adminCsrf)).body.data.active, false);
  assert.equal((await userClient('GET', '/announcements')).body.data.length, 0);
  assert.equal((await adminClient('DELETE', `/admin/announcements/${annId}`, undefined, adminCsrf)).status, 200);
  assert.equal(announcements.length, 0);

  // Verify admin audit trail captured privileged mutations in ops-health without leaking emails/bodies
  const auditOpsRes = await adminClient('GET', '/admin/ops-health');
  assert.equal(auditOpsRes.status, 200);
  assert.equal(typeof auditOpsRes.body.data.community_photos?.enabled, 'boolean');
  assert.ok(Object.hasOwn(auditOpsRes.body.data.community_photos, 'orphan_pending_cleanup'));
  const auditFeed = auditOpsRes.body.data.metrics.recent_admin_audit;
  assert.ok(Array.isArray(auditFeed) && auditFeed.length >= 5);
  const actions = auditFeed.map((e) => e.action);
  for (const expected of ['price_snapshot.create', 'user.delete', 'announcement.create', 'announcement.toggle', 'announcement.delete']) {
    assert.ok(actions.includes(expected), `missing audit action: ${expected}`);
  }
  assert.ok(auditFeed.every((e) => e.actor_id === '5'));
  assert.ok(!JSON.stringify(auditFeed).includes('member@example.com'));
  assert.ok(!JSON.stringify(auditFeed).includes('오늘 자정 가격 데이터 갱신 예정'));

  // Reject non-canonical /admin/activity days formats (e.g., 7.0, 0x7)
  for (const badDays of ['7.0', '0x7', '14 ', '99']) {
    const badAct = await adminClient('GET', `/admin/activity?days=${encodeURIComponent(badDays)}`);
    assert.equal(badAct.status, 422);
    assert.equal(badAct.body.error.code, 'INVALID_INPUT');
  }
});
