'use strict';

const express = require('express');
const reviewMedia = require('../services/review-media');

const router = express.Router();

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 20;
const rateBuckets = new Map();

function mediaRateLimiter(req, res, next) {
  if (process.env.NODE_ENV === 'test') return next();
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now >= entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return next();
  }
  if (entry.count >= RATE_MAX_REQUESTS) {
    return res.status(429).json({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: '리뷰 조회 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
      }
    });
  }
  entry.count += 1;
  return next();
}

router.get('/pc', mediaRateLimiter, async (req, res, next) => {
  try {
    const cpu = String(req.query.cpu || '').trim();
    const gpu = String(req.query.gpu || '').trim();
    if (!cpu && !gpu) {
      return res.status(422).json({
        error: { code: 'INVALID_INPUT', message: 'cpu 또는 gpu 파라미터가 필요합니다.' }
      });
    }
    const rawScope = String(req.query.scope || 'combo').trim().toLowerCase();
    const scope = ['combo', 'cpu', 'gpu'].includes(rawScope) ? rawScope : 'combo';
    const usage = String(req.query.usage || 'gaming').trim().toLowerCase();
    const resolution = String(req.query.resolution || '').trim().toLowerCase();
    const quiet = String(req.query.quiet || '') === 'true';
    const games = String(req.query.games || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 3);

    const queryInfo = reviewMedia.buildPcMediaQuery({ cpu, gpu, scope, usage, games, resolution, quiet });
    const data = await reviewMedia.getMediaReviews(queryInfo);
    return res.json({ data });
  } catch (err) {
    return next(err);
  }
});

router.get('/device', mediaRateLimiter, async (req, res, next) => {
  try {
    const category = String(req.query.category || '').trim().toLowerCase();
    const brand = String(req.query.brand || '').trim();
    const model = String(req.query.model || '').trim();
    if (!model) {
      return res.status(422).json({
        error: { code: 'INVALID_INPUT', message: 'model 파라미터가 필요합니다.' }
      });
    }
    const queryInfo = reviewMedia.buildDeviceMediaQuery({ category, brand, model });
    const data = await reviewMedia.getMediaReviews(queryInfo);
    return res.json({ data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
