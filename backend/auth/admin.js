'use strict';

const connection = require('../db/connection');

function fail(status, code, message) {
  return Object.assign(new Error(message || code), { status, code });
}

const MAX_USER_ID = 9223372036854775807n;

function validUserId(value) {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= MAX_USER_ID;
}

function parseAdminUserIds(env = process.env) {
  const raw = env?.ADMIN_USER_IDS;
  if (typeof raw !== 'string' || !raw.trim()) return new Set();
  const ids = raw.split(',').map(value => value.trim());
  return ids.every(validUserId) ? new Set(ids) : new Set();
}

function isIsolatedReviewPersistenceEnabled(env = process.env, options = {}) {
  if (options.persistenceEnabled !== undefined) {
    return Boolean(options.persistenceEnabled);
  }
  if (env.DISABLE_CANDIDATE_REVIEW_PERSISTENCE === 'true') {
    return false;
  }
  if (env.NODE_ENV === 'production') {
    return env.ALLOW_ISOLATED_CANDIDATE_REVIEW === 'true';
  }
  // Development & test persist only to isolated JSON review state (never production MySQL).
  return true;
}

function requireAdmin(options = {}) {
  const getDb = options.getDatabase || (() => connection.getDatabase());
  const getEnv = options.getEnv || (() => process.env);

  return async function adminAuthMiddleware(req, res, next) {
    try {
      if (!req.session || !req.session.user_id) {
        return next(fail(401, 'AUTH_REQUIRED', '로그인이 필요합니다.'));
      }
      const db = getDb();
      const user = await db.models.users.findByPk(req.session.user_id, {
        attributes: ['id', 'email'],
      });
      if (!user) {
        return next(fail(401, 'AUTH_REQUIRED', '세션이 만료되었습니다.'));
      }
      const env = getEnv();
      const userId = typeof user.id === 'number' && !Number.isSafeInteger(user.id) ? null : String(user.id);
      if (!parseAdminUserIds(env).has(userId)) {
        return next(fail(403, 'ADMIN_REQUIRED', '관리자 권한이 필요합니다.'));
      }
      req.adminUser = {
        id: userId,
        email: user.email,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = {
  parseAdminUserIds,
  isIsolatedReviewPersistenceEnabled,
  requireAdmin,
};
