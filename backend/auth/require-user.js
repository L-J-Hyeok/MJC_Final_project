'use strict';

const wrap = require('../http/async-handler');
const connection = require('../db/connection');

function authError(message) {
  return Object.assign(new Error(message || 'AUTH_REQUIRED'), {
    code: 'AUTH_REQUIRED',
    status: 401
  });
}

function createRequireUser(options = {}) {
  const getDb = typeof options.getDb === 'function'
    ? options.getDb
    : () => connection.getDatabase();
  const message = options.message;

  return wrap(async (req, _res, next) => {
    const uid = req.session && req.session.user_id;
    if (!uid) throw authError(message);
    const db = getDb();
    if (typeof db?.models?.users?.findByPk === 'function') {
      const user = await db.models.users.findByPk(uid, { attributes: ['id'] });
      if (!user) {
        if (typeof req.session?.destroy === 'function') {
          req.session.destroy(() => {});
        }
        throw authError(message);
      }
    }
    next();
  });
}

module.exports = createRequireUser;
module.exports.requireUser = createRequireUser();
