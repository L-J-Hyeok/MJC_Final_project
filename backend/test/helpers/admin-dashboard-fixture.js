'use strict';
// Offline fixture; no database connection or environment loading.
const authPassword = require('../../auth/password');
module.exports = async function createFixture() {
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
        const fields = rep.title ? { title: rep.title, body: rep.body, level: rep.level } : {};
        announcements[idx] = { ...announcements[idx], ...fields, active: rep.active, updated_at: rep.updatedAt };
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
      if (q.includes('SELECT created_at FROM recommendations')) {
        return [{ created_at: new Date().toISOString() }, { created_at: new Date().toISOString() }];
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
        priceObservations.push({ ...rep });
        return [[], 1];
      }
      if (q.includes('SELECT id FROM catalog_models WHERE id =')) {
        return String(rep.mid) === '1' && rep.cat === 'tablet' ? [{ id: '1' }] : [];
      }
      if (q.includes('INSERT INTO catalog_price_observations')) {
        catalogPriceObservations.push({ ...rep });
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

  return { db, users, sessions, announcements, priceObservations, catalogPriceObservations, destroyCalls };
};
