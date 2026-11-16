'use strict';

const { readConfig } = require('../config/database');

function denied(code) {
  return Object.assign(new Error(code), { code });
}

function testConfig(env = process.env) {
  if (env.RUN_ISOLATED_DB_TESTS !== '1' || env.NODE_ENV !== 'test') {
    throw denied('TEST_DB_OPT_IN_REQUIRED');
  }
  const { TEST_DB_HOST: host, TEST_DB_PORT: port, TEST_DB_NAME: database,
    TEST_DB_USER: user, TEST_DB_PASSWORD: password } = env;
  if (!['127.0.0.1', '::1'].includes(host) ||
      typeof port !== 'string' || !/^[1-9][0-9]*$/.test(port) || Number(port) > 65535 ||
      !/^kiki_test_[a-z0-9_]{1,40}$/.test(database || '') ||
      !/^kiki_test_[a-z0-9_]{1,40}$/.test(user || '') ||
      typeof password !== 'string' || !password.trim()) {
    throw denied('TEST_DB_TARGET_INVALID');
  }
  return readConfig({ NODE_ENV: 'test', DB_DIALECT: 'postgres', DB_SSL: 'false',
    DB_HOST: host, DB_PORT: port, DB_NAME: database, DB_USER: user, DB_PASSWORD: password });
}

async function verifyTarget(db, config) {
  const [rows] = await db.query(`
    SELECT current_database() AS db_name, session_user AS login_role, current_user AS effective_role,
           inet_server_addr()::text AS server_address,
           EXISTS (
             SELECT FROM pg_roles r
             WHERE pg_has_role(session_user, r.oid, 'MEMBER')
               AND (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication
                 OR r.rolname IN ('pg_read_all_data', 'pg_write_all_data'))
           ) AS privileged,
           EXISTS (
             SELECT FROM pg_database d WHERE d.datname = current_database()
               AND pg_has_role(session_user, d.datdba, 'MEMBER')
           ) AS owns_database
  `);
  const target = rows[0];
  if (!target || target.db_name !== config.database ||
      target.login_role !== config.username || target.effective_role !== config.username ||
      ![config.options.host, config.options.host + (config.options.host === '::1' ? '/128' : '/32')].includes(target.server_address) ||
      target.privileged !== false || target.owns_database !== false) {
    throw denied('TEST_DB_TARGET_UNVERIFIED');
  }
}

module.exports = { testConfig, verifyTarget };
