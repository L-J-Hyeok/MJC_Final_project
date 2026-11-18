'use strict';

const express = require('express');
const wrap = require('../http/async-handler');
const connection = require('../db/connection');
const { requireAdmin } = require('../auth/admin');
const { createCandidateReviewStore } = require('../services/smartphone-candidate-review-store');
const discovery = require('../services/smartphone-candidate-discovery');
const adminDash = require('../services/admin-dashboard');

function createPublicAnnouncementsRouter(options = {}) {
  const getDb = options.getDatabase || (() => connection.getDatabase());
  const router = express.Router();
  router.get('/announcements', wrap(async (_req, res) => {
    const items = await adminDash.listAnnouncements(getDb(), { onlyActive: true });
    res.json({ data: items });
  }));
  return router;
}

function createAdminDashboardRouter(options = {}) {
  const router = express.Router();
  const getEnv = options.getEnv || (() => process.env);
  const getDb = options.getDatabase || (() => connection.getDatabase());
  const reviewStore = options.reviewStore || createCandidateReviewStore(options);

  router.use(requireAdmin({ getDatabase: getDb, getEnv }));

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
