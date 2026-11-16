'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { testConfig, verifyTarget } = require('../db/test-db-policy');
const connection = require('../db/connection');

const settings = {
  NODE_ENV: 'test', RUN_ISOLATED_DB_TESTS: '1',
  TEST_DB_HOST: '127.0.0.1', TEST_DB_PORT: '15432', TEST_DB_NAME: 'kiki_test_catalog',
  TEST_DB_USER: 'kiki_test_worker', TEST_DB_PASSWORD: 'fixture-only'
};

test('only explicit opt-in with separate loopback PostgreSQL settings may open a test connection', () => {
  for (const change of [{ RUN_ISOLATED_DB_TESTS: undefined }, { NODE_ENV: 'production' }]) {
    assert.throws(() => testConfig({ ...settings, ...change }), { code: 'TEST_DB_OPT_IN_REQUIRED' });
  }
  for (const change of [
    { TEST_DB_HOST: 'fixture.pooler.supabase.com' }, { TEST_DB_HOST: 'localhost' },
    { TEST_DB_NAME: 'postgres' }, { TEST_DB_NAME: 'final_project' },
    { TEST_DB_USER: 'postgres' }, { TEST_DB_PORT: undefined }, { TEST_DB_PASSWORD: '' }
  ]) {
    assert.throws(() => testConfig({ ...settings, ...change }), { code: 'TEST_DB_TARGET_INVALID' });
  }
  const config = testConfig({
    ...settings, DB_HOST: 'fixture.pooler.supabase.com', DB_NAME: 'postgres', DB_USER: 'postgres'
  });
  assert.equal(config.options.host, '127.0.0.1');
  assert.equal(config.options.dialect, 'postgres');
  assert.equal(config.options.port, 15432);
  assert.equal(config.database, 'kiki_test_catalog');
  assert.equal(config.username, 'kiki_test_worker');
});

test('server identity and role metadata must match before the isolated connection is exposed', async () => {
  const config = testConfig(settings);
  const target = { db_name: config.database, login_role: config.username, effective_role: config.username,
    server_address: '127.0.0.1/32', privileged: false, owns_database: false };
  const mock = row => ({
    async query(sql) {
      assert.match(sql.trim(), /^SELECT\b/);
      assert.match(sql, /inet_server_addr\(\)/);
      return [[row]];
    }
  });
  await verifyTarget(mock(target), config);
  for (const change of [
    { db_name: 'postgres' }, { login_role: 'postgres' }, { effective_role: 'postgres' },
    { server_address: '10.0.0.1/32' }, { privileged: true }, { owns_database: true },
    { privileged: undefined }
  ]) {
    await assert.rejects(verifyTarget(mock({ ...target, ...change }), config), { code: 'TEST_DB_TARGET_UNVERIFIED' });
  }
});

test('Node test runner cannot use the ordinary application connection', () => {
  assert.throws(() => connection.getDatabase(), { code: 'TEST_DB_TARGET_UNVERIFIED' });
});
