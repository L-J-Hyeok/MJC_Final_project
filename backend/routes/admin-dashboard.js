'use strict';

const express = require('express');
const wrap = require('../http/async-handler');
const connection = require('../db/connection');
const { requireAdmin } = require('../auth/admin');
const { createCandidateReviewStore } = require('../services/smartphone-candidate-review-store');
const discovery = require('../services/smartphone-candidate-discovery');
const adminDash = require('../services/admin-dashboard');
const { createEditorialStore } = require('../services/editorial-store');
const pcCatalog = require('../services/pc/catalog');
const opsMetrics = require('../services/ops-metrics');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const menuFile = path.join(__dirname, '../data/admin-navigation.local.json');
const menuPaths = ['/recommend', '/compare', '/upgrade', '/pc'];
const editorial = createEditorialStore();
const { createStorage } = require('../services/admin-storage-postgres');
const { createPhotos } = require('../services/community-photos');
const { createNewsPhotos } = require('../services/news-photos');

async function readMenu(file = menuFile) {
  try {
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(value) || !value.every(item => menuPaths.includes(item))) throw new Error('INVALID_NAVIGATION_SETTINGS');
    return menuPaths.filter(item => value.includes(item));
  } catch (err) {
    if (err.code === 'ENOENT') return menuPaths;
    throw err;
  }
}

function createPublicAnnouncementsRouter(options = {}) {
  const getDb = options.getDatabase || (() => connection.getDatabase());
  const router = express.Router();
  const posts = options.editorialStore || editorial;
  const storage = createStorage(getDb);
  const details = require('../services/community-details').createDetails(getDb);
  const news = require('../services/news-metadata').createNewsMetadata(getDb);
  const newsPhotos = createNewsPhotos(getDb);
  router.get('/navigation-settings', wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ data: options.menuFile ? await readMenu(options.menuFile) : await storage.readMenu() });
  }));
  router.get('/announcements', wrap(async (_req, res) => {
    const items = await adminDash.listAnnouncements(getDb(), { onlyActive: true });
    res.json({ data: items });
  }));
  router.get('/editorial/news-photos', wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ data: await newsPhotos.list() });
  }));
  router.get('/editorial/:channel', wrap(async (req, res) => {
    const rows = await posts.list(req.params.channel);
    res.set('Cache-Control', 'no-store').json({ data: req.params.channel === 'community' && !options.editorialStore ? await details.decorate(rows,req.session?.user_id) : req.params.channel === 'news' && !options.editorialStore ? await news.decorate(rows) : rows });
  }));
  router.get('/editorial/:channel/:id', wrap(async (req, res) => {
    const row = await posts.detail(req.params.channel, req.params.id);
    res.set('Cache-Control', 'no-store').json({ data: req.params.channel === 'community' && !options.editorialStore ? (await details.decorate([row],req.session?.user_id))[0] : req.params.channel === 'news' && !options.editorialStore ? (await news.decorate([row]))[0] : row });
  }));
  return router;
}

function createAdminDashboardRouter(options = {}) {
  const router = express.Router();
  const getEnv = options.getEnv || (() => process.env);
  const getDb = options.getDatabase || (() => connection.getDatabase());
  const reviewStore = options.reviewStore || createCandidateReviewStore(options);
  const settingsFile = options.menuFile || menuFile;
  const posts = options.editorialStore || editorial;
  const storage = createStorage(getDb);
  const communityPhotos = options.communityPhotos || createPhotos(getDb, { getEnv });

  const audit = (req, action, target = null, meta = null) => {
    opsMetrics.recordAdminAudit({
      requestId: req.requestId || null,
      actorId: req.adminUser?.id ?? req.session?.user_id ?? null,
      action,
      target,
      meta
    });
  };

  router.use(requireAdmin({ getDatabase: getDb, getEnv }));
  router.get('/editorial/:channel', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ data: await posts.list(req.params.channel, { admin: true }) });
  }));
  router.post('/editorial/:channel', wrap(async (req, res) => {
    const row = await posts.save(req.params.channel, req.body, undefined, String(req.session.user_id));
    audit(req, 'editorial.create', `${req.params.channel}:${row?.id ?? ''}`);
    res.status(201).json({ data: row });
  }));
  router.put('/editorial/:channel/:id', wrap(async (req, res) => {
    const row = await posts.save(req.params.channel, req.body, req.params.id);
    audit(req, 'editorial.update', `${req.params.channel}:${req.params.id}`);
    res.json({ data: row });
  }));
  router.delete('/editorial/:channel/:id', wrap(async (req, res) => {
    const removed = await posts.remove(req.params.channel, req.params.id);
    audit(req, 'editorial.delete', `${req.params.channel}:${req.params.id}`);
    res.json({ data: removed });
  }));

  router.put('/navigation-settings', wrap(async (req, res) => {
    const visible = req.body?.visible;
    if (!Array.isArray(visible) || !visible.every(item => menuPaths.includes(item))) {
      return res.status(422).json({ error: { code: 'INVALID_INPUT' } });
    }
    const selection = menuPaths.filter(item => visible.includes(item));
    if (!options.menuFile) {
      await storage.saveMenu(selection);
      audit(req, 'navigation.update', 'menu', { count: selection.length });
      return res.json({ data: selection });
    }
    const temp = settingsFile + '.' + randomUUID();
    try {
      await fs.writeFile(temp, JSON.stringify(selection));
      await fs.rename(temp, settingsFile);
    } finally {
      await fs.rm(temp, { force: true });
    }
    audit(req, 'navigation.update', 'menu', { count: selection.length });
    res.json({ data: selection });
  }));

  router.get('/activity', wrap(async (req, res) => {
    const rawDays = req.query.days === undefined || req.query.days === '' ? '7' : req.query.days;
    if (typeof rawDays !== 'string' || !/^(7|14|30)$/.test(rawDays)) {
      return res.status(422).json({ error: { code: 'INVALID_INPUT' } });
    }
    const days = Number(rawDays);
    const [rows] = await getDb().query(`
      WITH bounds AS (
        SELECT
          (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date - (:days - 1))::timestamp AT TIME ZONE 'Asia/Seoul') AS start_ts,
          (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date + 1)::timestamp AT TIME ZONE 'Asia/Seoul') AS end_ts
      ),
      dates AS (
        SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date - i AS day
        FROM generate_series(0, :days - 1) AS i
      ),
      daily_signups AS (
        SELECT (u.created_at AT TIME ZONE 'Asia/Seoul')::date AS day, count(*)::integer AS cnt
        FROM users u, bounds b
        WHERE u.created_at >= b.start_ts AND u.created_at < b.end_ts
        GROUP BY 1
      ),
      daily_recs AS (
        SELECT (r.created_at AT TIME ZONE 'Asia/Seoul')::date AS day, count(*)::integer AS cnt
        FROM recommendations r, bounds b
        WHERE r.created_at >= b.start_ts AND r.created_at < b.end_ts
        GROUP BY 1
      )
      SELECT
        to_char(d.day, 'YYYY-MM-DD') AS date,
        COALESCE(s.cnt, 0)::integer AS signups,
        COALESCE(r.cnt, 0)::integer AS recommendations
      FROM dates d
      LEFT JOIN daily_signups s ON s.day = d.day
      LEFT JOIN daily_recs r ON r.day = d.day
      ORDER BY d.day`, { replacements: { days } });
    res.json({ data: rows });
  }));

  router.get('/overview', wrap(async (_req, res) => {
    const db = getDb();
    let reviewSummary = null;
    try {
      const { index } = await discovery.loadExistingInventoryFromDb(db);
      const listRes = await reviewStore.listCandidates({ limit: 1, offset: 0 }, index);
      reviewSummary = listRes.overall_summary || null;
    } catch (err) {
      console.warn('[admin-dashboard] failed to load candidate summary:', err?.message || err);
    }
    const data = await adminDash.getDashboardOverview(db, { env: getEnv(), reviewSummary });
    res.json({ data });
  }));

  router.get('/price-targets', wrap(async (req, res) => {
    const items = await adminDash.listPriceTargets(getDb(), req.query.category);
    res.json({ data: items });
  }));

  router.get('/users', wrap(async (req, res) => {
    const db = getDb();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const users = await adminDash.listUsersWithStats(db, { q, env: getEnv() });
    res.json({ data: users });
  }));

  router.delete('/users/:userId', wrap(async (req, res) => {
    const db = getDb();
    const result = await adminDash.deleteNonAdminUser(db, req.params.userId, {
      actorUserId: req.adminUser.id,
      env: getEnv()
    });
    audit(req, 'user.delete', `user:${req.params.userId}`);
    res.json({ data: result });
  }));

  router.get('/announcements', wrap(async (_req, res) => {
    const items = await adminDash.listAnnouncements(getDb(), { onlyActive: false });
    res.json({ data: items });
  }));

  router.post('/announcements', wrap(async (req, res) => {
    const item = await adminDash.createAnnouncement(getDb(), req.body || {}, req.adminUser);
    audit(req, 'announcement.create', `announcement:${item.id}`, { level: item.level, active: item.active });
    res.status(201).json({ data: item });
  }));

  router.patch('/announcements/:id', wrap(async (req, res) => {
    const item = await adminDash.toggleAnnouncement(getDb(), req.params.id, req.body?.active);
    audit(req, 'announcement.toggle', `announcement:${req.params.id}`, { active: item.active });
    res.json({ data: item });
  }));
  router.put('/announcements/:id', wrap(async (req, res) => {
    const item = await adminDash.updateAnnouncement(getDb(), req.params.id, req.body);
    audit(req, 'announcement.update', `announcement:${req.params.id}`, { level: item.level, active: item.active });
    res.json({ data: item });
  }));

  router.delete('/announcements/:id', wrap(async (req, res) => {
    const result = await adminDash.deleteAnnouncement(getDb(), req.params.id);
    audit(req, 'announcement.delete', `announcement:${req.params.id}`);
    res.json({ data: result });
  }));

  router.post('/price-snapshot', wrap(async (req, res) => {
    const b = req.body || {};
    const result = await adminDash.recordAdminPriceSnapshot(getDb(), {
      category: b.category,
      variantId: b.variant_id,
      modelId: b.model_id,
      skuId: b.sku_id,
      amountKrw: b.amount_krw,
      sellerName: b.seller_name,
      productUrl: b.product_url
    });
    audit(req, 'price_snapshot.create', `${b.category}:${b.variant_id || b.sku_id || b.model_id || ''}`, { amount_krw: Number(b.amount_krw) || 0 });
    res.status(201).json({ data: result });
  }));

  router.get('/ops-health', wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const db = getDb();
    let dbStatus = { connected: false, latency_ms: null };
    const dbStart = Date.now();
    try {
      if (typeof db?.authenticate === 'function') {
        await db.authenticate();
      } else if (typeof db?.query === 'function') {
        await db.query('SELECT 1');
      }
      dbStatus = { connected: true, latency_ms: Date.now() - dbStart };
    } catch {
      dbStatus = { connected: false, latency_ms: Date.now() - dbStart };
    }

    const rawPool = db?.connectionManager?.pool;
    const poolStats = rawPool && typeof rawPool.size === 'number'
      ? {
          size: rawPool.size,
          available: typeof rawPool.available === 'number' ? rawPool.available : null,
          using: typeof rawPool.using === 'number' ? rawPool.using : null,
          waiting: typeof rawPool.waiting === 'number' ? rawPool.waiting : null
        }
      : null;

    const pcCat = pcCatalog.loadCatalogSync();
    const pricedParts = pcCat.parts.filter(p => Number(p?.reference_price?.amount_krw) > 0).length;

    const photoCap = await communityPhotos.capabilities().catch(() => ({ enabled: false }));
    let photoStats = { enabled: Boolean(photoCap?.enabled), total: null, attached: null, orphan_pending_cleanup: null };
    if (photoStats.enabled && typeof db?.query === 'function') {
      try {
        const [photoRows] = await db.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE post_id IS NOT NULL)::int AS attached,
            COUNT(*) FILTER (
              WHERE (post_id IS NULL AND created_at < now() - interval '1 day')
                 OR state = 'deleting'
            )::int AS orphan_pending_cleanup
          FROM public.community_photos
        `);
        const pr = Array.isArray(photoRows) ? photoRows[0] : null;
        if (pr && typeof pr.total === 'number') {
          photoStats = {
            enabled: true,
            total: pr.total,
            attached: pr.attached,
            orphan_pending_cleanup: pr.orphan_pending_cleanup
          };
        }
      } catch {
        // Keep enabled status without failing ops-health if stats query is unavailable.
      }
    }

    res.json({
      data: {
        db: dbStatus,
        pool: poolStats,
        pc_catalog: {
          data_source: pcCat.dataSource,
          total_parts: pcCat.parts.length,
          priced_parts: pricedParts,
          unpriced_parts: pcCat.parts.length - pricedParts,
          games_count: pcCat.gamesBySlug.size
        },
        community_photos: photoStats,
        memory_rss_mb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        metrics: opsMetrics.snapshot()
      }
    });
  }));

  return router;
}

module.exports = {
  createPublicAnnouncementsRouter,
  createAdminDashboardRouter
};
