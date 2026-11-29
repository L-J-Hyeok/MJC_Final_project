'use strict';

const express = require('express');
const wrap = require('../http/async-handler');
const connection = require('../db/connection');
const limiterFactory = require('../auth/limiter');
const service = require('../services/compare-personalization');

function fail(code, status, message) {
  return Object.assign(new Error(message || code), { code, status });
}

function createComparePersonalizationRouter(deps = {}) {
  const router = express.Router();
  const limiter = limiterFactory();

  const requireUser = wrap(async (req, _res, next) => {
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401, '맞춤 비교를 이용하려면 로그인이 필요합니다.');
    const db = deps.db || connection.getDatabase();
    if (typeof db?.models?.users?.findByPk === 'function') {
      const found = await db.models.users.findByPk(uid, { attributes: ['id'] });
      if (!found) {
        if (typeof req.session?.destroy === 'function') req.session.destroy(() => {});
        throw fail('AUTH_REQUIRED', 401, '맞춤 비교를 이용하려면 로그인이 필요합니다.');
      }
    }
    next();
  });

  router.post('/personalized-insights', requireUser, wrap(async (req, res) => {
    const uid = String(req.session.user_id);
    if (!limiter.take(`cmp-insights:${uid}`, 30, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }
    const db = deps.db || connection.getDatabase();
    const data = await service.buildPersonalizedInsights({ db, userId: uid, body: req.body });
    res.set('Cache-Control', 'no-store').json({ data });
  }));

  router.post('/personalized-report', requireUser, wrap(async (req, res) => {
    const uid = String(req.session.user_id);
    if (!limiter.take(`cmp-report:${uid}`, 15, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }
    const db = deps.db || connection.getDatabase();
    const data = await service.buildPersonalizedReport({ db, userId: uid, body: req.body });
    res.set('Cache-Control', 'no-store').json({ data });
  }));

  return router;
}

const defaultRouter = createComparePersonalizationRouter();
defaultRouter.createComparePersonalizationRouter = createComparePersonalizationRouter;
module.exports = defaultRouter;
