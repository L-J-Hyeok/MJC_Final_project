'use strict';

var readConfig = require('../config/database').readConfig;
var database;
var isolatedTarget;

function safeError(code) {
  var error = new Error(code);
  error.code = code;
  return error;
}

function getDatabase(options) {
  options = options || {};
  var testing = process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test' || process.env.RUN_ISOLATED_DB_TESTS === '1';
  if (testing && !isolatedTarget) {
    throw safeError('TEST_DB_TARGET_UNVERIFIED');
  }
  if (database) return database;
  require('../config/loadEnv')();
  database = makeDatabase(readConfig(), options);
  return database;
}

function makeDatabase(config, options) {
  var Sequelize;
  if (config.options.dialect === 'postgres') {
    var pg;
    try {
      Sequelize = require('sequelize').Sequelize;
      pg = require('pg');
    } catch (_) {
      throw safeError('DB_DEPENDENCY_MISSING');
    }
    config.options.dialectModule = pg;
  } else {
    var mysql;
    try {
      Sequelize = require('sequelize').Sequelize;
      mysql = require('mysql2');
    } catch (_) {
      throw safeError('DB_DEPENDENCY_MISSING');
    }
    config.options.dialectModule = mysql;
  }
  var instance = new Sequelize(config.database, config.username, config.password, config.options);
  if (!options.skipModels) {
    try {
      require('./models')(instance, require('sequelize').DataTypes, { extended: true });
    } catch (error) {
      instance.close().catch(function () {});
      throw safeError('DB_MODEL_INVALID');
    }
  }
  return instance;
}

async function connectIsolatedTestDatabase() {
  var policy = require('./test-db-policy');
  var config = policy.testConfig();
  var target = JSON.stringify([config.options.host, config.options.port, config.database, config.username]);
  if (database) {
    if (isolatedTarget !== target) throw safeError('TEST_DB_TARGET_UNVERIFIED');
    return database;
  }
  var instance = makeDatabase(config, {});
  try {
    await policy.verifyTarget(instance, config);
    if (database) throw safeError('TEST_DB_TARGET_UNVERIFIED');
    database = instance;
    isolatedTarget = target;
    return database;
  } catch (error) {
    await instance.close().catch(function () {});
    throw safeError(error.code === 'TEST_DB_TARGET_UNVERIFIED' ? error.code : 'TEST_DB_CONNECTION_FAILED');
  }
}

function assertVersion(version, dialect) {
  dialect = dialect || 'mysql';
  if (dialect === 'postgres') {
    var matchPg = /^(?:PostgreSQL\s+)?(\d+)/i.exec(version);
    if (!matchPg || Number(matchPg[1]) < 13) throw safeError('DB_VERSION_UNSUPPORTED');
    return;
  }
  var match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match || match[1] !== '8' || match[2] !== '0' || Number(match[3]) < 16 ||
      /mariadb/i.test(version)) throw safeError('DB_VERSION_UNSUPPORTED');
}

async function connect(options) {
  var db = getDatabase(options);
  await db.authenticate();
  var result = await db.query('SELECT VERSION() AS version');
  assertVersion(result[0][0].version, db.getDialect());
  return db;
}

async function close() {
  var current = database;
  database = undefined;
  isolatedTarget = undefined;
  if (current) await current.close();
}

function publicCode(error) {
  var allowed = ['DB_CONFIG_INVALID', 'DB_DEPENDENCY_MISSING', 'DB_MODEL_INVALID',
    'DB_VERSION_UNSUPPORTED', 'DB_SCHEMA_NOT_EMPTY', 'DB_TLS_CA_MISSING', 'DB_TLS_CA_INVALID'];
  return error && allowed.indexOf(error.code) >= 0 ? error.code : 'DB_UNAVAILABLE';
}

module.exports = { getDatabase: getDatabase, connect: connect, close: close,
  connectIsolatedTestDatabase: connectIsolatedTestDatabase,
  assertVersion: assertVersion, publicCode: publicCode };
