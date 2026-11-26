'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var { execFileSync } = require('node:child_process');
var readConfig = require('../config/database').readConfig;
var connection = require('../db/connection');
var migratePostgres = require('../db/migrate-postgres');
var makeHandler = require('../routes/db-health').makeHandler;
var fixture = { DB_HOST: '127.0.0.1', DB_NAME: 'test_only', DB_USER: 'test_only', DB_PASSWORD: 'fake-test-secret' };

test('설정 누락·잘못된 포트/DB명은 비밀값 없이 거절', function () {
  for (var key of ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) {
    var env = Object.assign({}, fixture); delete env[key];
    assert.throws(function () { readConfig(env); }, { code: 'DB_CONFIG_INVALID' });
  }
  for (var port of ['0', '65536', 'text', '1.5', '']) {
    assert.throws(function () { readConfig(Object.assign({}, fixture, { DB_PORT: port })); });
  }
  assert.throws(function () { readConfig(Object.assign({}, fixture, { DB_NAME: 'bad;name' })); });
  var pgConfig = readConfig(Object.assign({}, fixture, { DB_DIALECT: 'postgres' }));
  assert.equal(pgConfig.options.dialect, 'postgres');
  assert.equal(pgConfig.options.port, 5432);
  assert.equal(pgConfig.options.logging, false);
});
test('PostgreSQL TLS requires trusted certificates and forbids remote plaintext', function () {
  var remote = { ...fixture, DB_DIALECT: 'postgres', DB_HOST: 'fixture.pooler.supabase.com' };
  var ca = fs.readFileSync(path.join(__dirname, '../certs/prod-ca-2021.crt'), 'utf8').trim();
  assert.deepEqual(readConfig(remote).options.dialectOptions.ssl, { rejectUnauthorized: true, ca });
  assert.deepEqual(readConfig({ ...remote, DB_SSL: 'true' }).options.dialectOptions.ssl, { rejectUnauthorized: true, ca });
  assert.deepEqual(readConfig({ ...remote, DB_HOST: 'fixture.example.invalid' }).options.dialectOptions.ssl,
    { rejectUnauthorized: true });
  assert.throws(() => readConfig({ ...remote, DB_SSL: 'false', NODE_ENV: 'test' }), { code: 'DB_CONFIG_INVALID' });
  for (var host of ['127.0.0.1', '::1']) {
    var local = { ...remote, DB_HOST: host, DB_SSL: 'false' };
    assert.throws(() => readConfig(local), { code: 'DB_CONFIG_INVALID' });
    assert.throws(() => readConfig({ ...local, NODE_ENV: 'production' }), { code: 'DB_CONFIG_INVALID' });
    assert.equal(readConfig({ ...local, NODE_ENV: 'test' }).options.dialectOptions.ssl, false);
  }
  assert.throws(() => readConfig({
    ...remote, DB_HOST: 'localhost', DB_SSL: 'false', NODE_ENV: 'test'
  }), { code: 'DB_CONFIG_INVALID' });
});

test('Supabase CA preflight fails closed for missing, malformed and unapproved certificates', function (t) {
  var remote = { ...fixture, DB_HOST: 'fixture.pooler.supabase.com' };
  var file = path.join(__dirname, '../certs/prod-ca-2021.crt');
  var pem = fs.readFileSync(file, 'utf8');
  var readFile = fs.readFileSync;
  var content;
  t.mock.method(fs, 'readFileSync', function (filePath, ...args) {
    if (filePath !== file) return readFile.call(fs, filePath, ...args);
    if (content === null) throw Object.assign(new Error('fixture'), { code: 'ENOENT' });
    return content;
  });
  content = null;
  assert.throws(() => readConfig(remote), { code: 'DB_TLS_CA_MISSING' });
  for (var bad of ['invalid PEM', pem + pem, require('node:tls').rootCertificates[0]]) {
    content = bad;
    assert.throws(() => readConfig(remote), { code: 'DB_TLS_CA_INVALID' });
  }
  assert.equal(connection.publicCode({ code: 'DB_TLS_CA_MISSING' }), 'DB_TLS_CA_MISSING');
  assert.equal(connection.publicCode({ code: 'DB_TLS_CA_INVALID' }), 'DB_TLS_CA_INVALID');
});

test('pg forwards the configured DNS host as TLS SNI and keeps Node hostname verification', function () {
  var stream = require('pg/lib/stream');
  var Connection = require('pg/lib/connection');
  var tls = require('node:tls');
  var host = 'fixture.pooler.supabase.com';
  var options = readConfig({ ...fixture, DB_DIALECT: 'postgres', DB_HOST: host }).options;
  var client = new Connection({ ssl: options.dialectOptions.ssl });
  var original = stream.getSecureStream;
  var captured;
  // Inspect the installed driver's TLS options without opening a connection.
  stream.getSecureStream = function (tlsOptions) { captured = tlsOptions; return client.stream; };
  client.attachListeners = function () {};
  try {
    client.upgradeToSSL(options.host, function () {});
    assert.equal(captured.servername, host);
    assert.equal(captured.host, host);
    assert.equal(captured.rejectUnauthorized, true);
    assert.equal(captured.ca, options.dialectOptions.ssl.ca);
    assert.equal(captured.checkServerIdentity, undefined);
    assert.equal(tls.checkServerIdentity(host, { subjectaltname: 'DNS:' + host }), undefined);
    assert.equal(tls.checkServerIdentity(host, { subjectaltname: 'DNS:unrelated.invalid' }).code,
      'ERR_TLS_CERT_ALTNAME_INVALID');
  } finally {
    stream.getSecureStream = original;
    client.stream.destroy();
  }
});

test('PostgreSQL 13+ 및 기존 MySQL 8.0 버전 검증', function () {
  connection.assertVersion('PostgreSQL 17.12 on x86_64-pc-linux-gnu', 'postgres');
  connection.assertVersion('15.4', 'postgres');
  assert.throws(function () { connection.assertVersion('PostgreSQL 12.9', 'postgres'); }, { code: 'DB_VERSION_UNSUPPORTED' });
  connection.assertVersion('8.0.16'); connection.assertVersion('8.0.45');
  for (var value of ['8.0.15', '5.7.44', '10.11.0-MariaDB', '9.0.1', '8.4.1']) {
    assert.throws(function () { connection.assertVersion(value); }, { code: 'DB_VERSION_UNSUPPORTED' });
  }
});
test('드라이버 에러·SQL·비밀번호는 공개하지 않음', function () {
  assert.equal(connection.publicCode(new Error(fixture.DB_PASSWORD)), 'DB_UNAVAILABLE');
  assert.equal(connection.publicCode({ code: 'DB_DEPENDENCY_MISSING' }), 'DB_DEPENDENCY_MISSING');
});
test('PostgreSQL 스키마 정의는 15개 운영 테이블을 비파괴적으로 생성', function () {
  assert.equal(migratePostgres.EXPECTED_TABLES.length, 15);
  var sqlPath = path.join(__dirname, '../db/migrations/postgres/001-supabase-schema.sql');
  var sql = fs.readFileSync(sqlPath, 'utf8');
  for (var table of migratePostgres.EXPECTED_TABLES) {
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.' + table + ' ('), 'missing table: ' + table);
  }
  assert.ok(!/\b(DROP\s+TABLE|TRUNCATE)\b/i.test(sql));
});
test('migrate-postgres CLI는 --apply 없이 실행 시 DB 변경 없이 중단', function () {
  assert.throws(function () {
    execFileSync(process.execPath, [path.join(__dirname, '../db/migrate-postgres.js')], { encoding: 'utf8', stdio: 'pipe' });
  }, function (err) {
    assert.equal(err.status, 1);
    assert.ok(String(err.stderr).includes('--apply'));
    return true;
  });
});
function response() {
  return { headers: {}, set: function (k,v) { this.headers[k]=v; return this; },
    status: function (s) { this.statusCode=s; return this; },
    json: function (b) { this.body=b; return this; } };
}
test('Express health 핸들러의 연결 성공/실패 및 비밀정보 차단', async function () {
  var ok=response();
  await makeHandler(async function () {} )({},ok);
  assert.equal(ok.statusCode,200);
  var bad=response();
  await makeHandler(async function () { throw new Error(fixture.DB_PASSWORD); })({},bad);
  assert.equal(bad.statusCode,503);
  assert.equal(bad.headers['Cache-Control'],'no-store');
  assert.ok(!JSON.stringify(bad.body).includes(fixture.DB_PASSWORD));
});
test('db/check.js는 DB 설정 누락·TLS 설정 오류 시 0이 아닌 종료 코드로 실패하고 비밀값을 출력하지 않음', function () {
  var { spawnSync } = require('node:child_process');
  var checkPath = path.join(__dirname, '../db/check.js');
  var missingPw = spawnSync(process.execPath, [checkPath], {
    env: { PATH: process.env.PATH, DB_DIALECT: 'postgres', DB_HOST: '127.0.0.1', DB_NAME: 'test_only', DB_USER: 'test_only', DB_PASSWORD: '   ' },
    encoding: 'utf8'
  });
  assert.notEqual(missingPw.status, 0);

  var badTls = spawnSync(process.execPath, [checkPath], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', DB_DIALECT: 'postgres', DB_HOST: 'fixture.pooler.supabase.com', DB_NAME: 'test_only', DB_USER: 'test_only', DB_PASSWORD: fixture.DB_PASSWORD, DB_SSL: 'false' },
    encoding: 'utf8'
  });
  assert.notEqual(badTls.status, 0);
  assert.ok(badTls.stderr.includes('DB_CONFIG_INVALID'));
  assert.ok(!badTls.stdout.includes(fixture.DB_PASSWORD));
  assert.ok(!badTls.stderr.includes(fixture.DB_PASSWORD));
});

test('PostgreSQL pool max와 statement_timeout 설정 및 범위 검증', function () {
  var defCfg = readConfig(Object.assign({}, fixture, { DB_DIALECT: 'postgres' }));
  assert.equal(defCfg.options.pool.max, 3);
  assert.equal(defCfg.options.dialectOptions.statement_timeout, 15000);

  var custom = readConfig(Object.assign({}, fixture, {
    DB_DIALECT: 'postgres',
    DB_POOL_MAX: '5',
    DB_STATEMENT_TIMEOUT_MS: '8000'
  }));
  assert.equal(custom.options.pool.max, 5);
  assert.equal(custom.options.dialectOptions.statement_timeout, 8000);

  assert.throws(function () { readConfig(Object.assign({}, fixture, { DB_POOL_MAX: '99' })); }, { code: 'DB_CONFIG_INVALID' });
  assert.throws(function () { readConfig(Object.assign({}, fixture, { DB_STATEMENT_TIMEOUT_MS: '50' })); }, { code: 'DB_CONFIG_INVALID' });
});

test('011-fk-indexes.draft.sql 초안은 18개 비파괴 CREATE INDEX IF NOT EXISTS만 포함하고 중복이 없음', function () {
  var draftPath = path.join(__dirname, '../db/migration-drafts/011-fk-indexes.draft.sql');
  var sql = fs.readFileSync(draftPath, 'utf8');
  var stripped = sql.replace(/--.*$/gm, '');
  assert.ok(!/\b(DROP|ALTER|DELETE|TRUNCATE|UPDATE|INSERT)\b/i.test(stripped), 'draft must not contain destructive or write DML/DDL');
  var matches = [...stripped.matchAll(/CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+([a-z0-9_]+)\s+ON\s+public\.([a-z0-9_]+)\s*\(([^)]+)\)/gi)];
  assert.equal(matches.length, 18);
  var names = new Set(matches.map(function (m) { return m[1]; }));
  assert.equal(names.size, 18, 'all 18 index names must be unique');
});
