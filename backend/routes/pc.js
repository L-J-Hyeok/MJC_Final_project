'use strict';

const express = require('express');
const wrap = require('../http/async-handler');
const limiterFactory = require('../auth/limiter');
const connection = require('../db/connection');
const pcCatalog = require('../services/pc/catalog');
const pcEngine = require('../services/pc/engine');

const pcLimiter = limiterFactory();

function fail(code, status, message) {
  return Object.assign(new Error(message || code), { code, status });
}

function createPcRouter(deps = {}) {
  const router = express.Router();

  router.use(wrap(async (req, res, next) => {
    req.pcCatalog = await pcCatalog.ensureDbSynced(connection.getDatabase());
    next();
  }));

  // 1. GET /api/pc/parts — search/list curated PC components
  router.get('/parts', wrap(async (req, res) => {
    const cat = req.pcCatalog || pcCatalog.loadCatalogSync();
    const category = req.query.category !== undefined ? String(req.query.category).trim().toLowerCase() : null;
    if (category && !pcCatalog.CATEGORIES.includes(category)) {
      throw fail('INVALID_INPUT', 422, '유효하지 않은 PC 부품 카테고리입니다.');
    }
    const q = req.query.q !== undefined ? String(req.query.q).trim() : null;
    if (q && q.length > 100) {
      throw fail('INVALID_INPUT', 422, '검색어는 100자 이하여야 합니다.');
    }
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 30;
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
      throw fail('INVALID_INPUT', 422, 'limit은 1~100 사이 정수여야 합니다.');
    }
    const items = pcCatalog.listParts({ category, q, limit: rawLimit });
    res.json({
      data: {
        categories: pcCatalog.CATEGORIES,
        data_source: cat.dataSource,
        total: items.length,
        items
      }
    });
  }));

  // 2. POST /api/pc/builds/recommend — deterministic weighted Top-3 PC build recommendation
  router.post('/builds/recommend', wrap(async (req, res) => {
    const cat = req.pcCatalog || pcCatalog.loadCatalogSync();
    const rateKey = 'pc-recommend:' + (req.session?.user_id || req.ip || 'anon');
    if (!pcLimiter.take(rateKey, 15, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw fail('INVALID_INPUT', 422);
    }
    if (req.body.text !== undefined && (typeof req.body.text !== 'string' || req.body.text.length > 2000)) {
      throw fail('INVALID_INPUT', 422);
    }
    const result = pcEngine.recommendPcBuilds(req.body, req.body.profile || {});
    res.json({ data: { ...result, data_source: cat.dataSource } });
  }));

  // 3. POST /api/pc/compatibility — 12-rule physical & electrical compatibility check by part_ids
  router.post('/compatibility', wrap(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || !req.body.part_ids || typeof req.body.part_ids !== 'object') {
      throw fail('INVALID_INPUT', 422, 'part_ids 객체가 필요합니다.');
    }
    const parts = pcEngine.resolveBuildFromPartIds(req.body.part_ids);
    if (Object.keys(parts).length === 0) {
      throw fail('INVALID_INPUT', 422, '최소 1개 이상의 부품 ID가 필요합니다.');
    }
    const compatibility = pcEngine.checkBuildCompatibility(parts);
    const bottleneck = pcEngine.calculateBottleneck(parts.cpu, parts.gpu);
    res.json({
      data: {
        compatibility,
        bottleneck
      }
    });
  }));

  // 4. POST /api/pc/builds/swap — swap single part + auto-fix suggestions / cascade auto-fix
  router.post('/builds/swap', wrap(async (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      throw fail('INVALID_INPUT', 422);
    }
    const swapped = pcEngine.swapBuildPart(req.body);
    res.json({ data: swapped });
  }));

  // 5. POST /api/pc/compare — protocol_key isolated 2-part benchmark & reference price comparison
  router.post('/compare', wrap(async (req, res) => {
    const ids = req.body?.part_ids;
    if (!Array.isArray(ids) || ids.length !== 2) {
      throw fail('INVALID_INPUT', 422, '비교할 2개의 부품 ID 배열(part_ids: [idA, idB])이 필요합니다.');
    }
    const cmp = pcCatalog.compareParts(ids[0], ids[1]);
    res.json({ data: cmp });
  }));

  // 6. GET /api/pc/owned/diagnosis — diagnose logged-in user's owned PC parts from owned_devices
  router.get('/owned/diagnosis', wrap(async (req, res) => {
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401);

    let ownedRows = [];
    if (typeof deps.loadOwnedDevices === 'function') {
      ownedRows = await deps.loadOwnedDevices(uid);
    } else {
      const db = connection.getDatabase();
      if (typeof db?.models?.owned_devices?.findAll === 'function') {
        const rows = await db.models.owned_devices.findAll({
          where: { user_id: uid },
          order: [['id', 'ASC']]
        });
        ownedRows = rows.map(r => (typeof r.get === 'function' ? r.get({ plain: true }) : r));
      } else if (typeof db?.query === 'function') {
        const rows = await db.query('SELECT * FROM owned_devices od WHERE od.user_id = :uid ORDER BY od.id ASC', {
          replacements: { uid }
        });
        ownedRows = Array.isArray(rows?.[0]) ? rows[0] : (Array.isArray(rows) ? rows : []);
      }
    }

    const rawGames = req.query.games ? String(req.query.games).split(',').map(s => s.trim()).filter(Boolean).slice(0, 5) : [];
    const tier = req.query.tier ? String(req.query.tier).trim().toLowerCase() : 'recommended';
    const diagnosis = pcEngine.diagnoseOwnedPc(ownedRows, { target_games: rawGames, game_tier: tier });
    res.json({ data: diagnosis });
  }));

  // 7. POST /api/pc/owned/diagnosis — diagnose provided owned_devices array (supports guest or custom draft diagnosis)
  router.post('/owned/diagnosis', wrap(async (req, res) => {
    const list = req.body?.owned_devices;
    if (!Array.isArray(list) || list.length > 20) {
      throw fail('INVALID_INPUT', 422, 'owned_devices 배열(최대 20개)이 필요합니다.');
    }
    const targetGames = Array.isArray(req.body.target_games) ? req.body.target_games.slice(0, 5).map(String) : [];
    const gameTier = typeof req.body.game_tier === 'string' ? req.body.game_tier : 'recommended';
    const diagnosis = pcEngine.diagnoseOwnedPc(list, { target_games: targetGames, game_tier: gameTier });
    res.json({ data: diagnosis });
  }));

  return router;
}

const defaultRouter = createPcRouter();
defaultRouter.createPcRouter = createPcRouter;
module.exports = defaultRouter;
