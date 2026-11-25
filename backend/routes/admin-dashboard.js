'use strict';

const express = require('express');
const wrap = require('../http/async-handler');
const connection = require('../db/connection');
const { requireAdmin } = require('../auth/admin');
const { createCandidateReviewStore } = require('../services/smartphone-candidate-review-store');
const discovery = require('../services/smartphone-candidate-discovery');
const adminDash = require('../services/admin-dashboard');
const { createEditorialStore } = require('../services/editorial-store');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const menuFile = path.join(__dirname, '../data/admin-navigation.local.json');
const menuPaths = ['/recommend', '/compare', '/upgrade', '/pc'];
const editorial = createEditorialStore();
const { createStorage } = require('../services/admin-storage-postgres');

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
  router.get('/navigation-settings', wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ data: options.menuFile ? await readMenu(options.menuFile) : await storage.readMenu() });
  }));
  router.get('/announcements', wrap(async (_req, res) => {
    const items = await adminDash.listAnnouncements(getDb(), { onlyActive: true });
    res.json({ data: items });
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

  router.use(requireAdmin({ getDatabase: getDb, getEnv }));
  router.get('/editorial/:channel', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ data: await posts.list(req.params.channel, { admin: true }) });
  }));
  router.post('/editorial/:channel', wrap(async (req, res) => {
    const row = await posts.save(req.params.channel, req.body, undefined, String(req.session.user_id));
    res.status(201).json({ data: row });
  }));
  router.put('/editorial/:channel/:id', wrap(async (req, res) => {
    res.json({ data: await posts.save(req.params.channel, req.body, req.params.id) });
  }));
  router.delete('/editorial/:channel/:id', wrap(async (req, res) => {
    res.json({ data: await posts.remove(req.params.channel, req.params.id) });
  }));

  router.put('/navigation-settings', wrap(async (req, res) => {
    const visible = req.body?.visible;
    if (!Array.isArray(visible) || !visible.every(item => menuPaths.includes(item))) {
      return res.status(422).json({ error: { code: 'INVALID_INPUT' } });
    }
    const selection = menuPaths.filter(item => visible.includes(item));
    if (!options.menuFile) {
      await storage.saveMenu(selection);
      return res.json({ data: selection });
    }
    const temp = settingsFile + '.' + randomUUID();
    try {
      await fs.writeFile(temp, JSON.stringify(selection));
      await fs.rename(temp, settingsFile);
    } finally {
      await fs.rm(temp, { force: true });
    }
    res.json({ data: selection });
  }));

  router.get('/activity', wrap(async (req, res) => {
    const days = Number(req.query.days || 7);
    if (![7,14,30].includes(days)) return res.status(422).json({ error: { code: 'INVALID_INPUT' } });
    const [rows] = await getDb().query(`
      WITH dates AS (
        SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date - i AS day
        FROM generate_series(0, :days - 1) AS i
      )
      SELECT to_char(day, 'YYYY-MM-DD') AS date,
        (SELECT count(*)::integer FROM users WHERE created_at >= (day::timestamp AT TIME ZONE 'Asia/Seoul')
          AND created_at < ((day+1)::timestamp AT TIME ZONE 'Asia/Seoul')) AS signups,
        (SELECT count(*)::integer FROM recommendations WHERE created_at >= (day::timestamp AT TIME ZONE 'Asia/Seoul')
          AND created_at < ((day+1)::timestamp AT TIME ZONE 'Asia/Seoul')) AS recommendations
      FROM dates ORDER BY day`, { replacements: { days } });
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
    res.json({ data: result });
  }));

  router.get('/announcements', wrap(async (_req, res) => {
    const items = await adminDash.listAnnouncements(getDb(), { onlyActive: false });
    res.json({ data: items });
  }));

  router.post('/announcements', wrap(async (req, res) => {
    const item = await adminDash.createAnnouncement(getDb(), req.body || {}, req.adminUser);
    res.status(201).json({ data: item });
  }));

  router.patch('/announcements/:id', wrap(async (req, res) => {
    const item = await adminDash.toggleAnnouncement(getDb(), req.params.id, req.body?.active);
    res.json({ data: item });
  }));
  router.put('/announcements/:id', wrap(async (req, res) => {
    res.json({ data: await adminDash.updateAnnouncement(getDb(), req.params.id, req.body) });
  }));

  router.delete('/announcements/:id', wrap(async (req, res) => {
    const result = await adminDash.deleteAnnouncement(getDb(), req.params.id);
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
    res.status(201).json({ data: result });
  }));

  return router;
}

module.exports = {
  createPublicAnnouncementsRouter,
  createAdminDashboardRouter
};
