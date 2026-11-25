'use strict';

var fs = require('node:fs');
var path = require('node:path');
var { X509Certificate } = require('node:crypto');

var supabaseCaPath = path.join(__dirname, '..', 'certs', 'prod-ca-2021.crt');
// SHA-256 fingerprint of the reviewed Supabase Root 2021 CA.
var supabaseCaFingerprint = '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA';

function caError(code) {
  var error = new Error(code + ': backend/certs/prod-ca-2021.crt');
  error.code = code;
  return error;
}

function loadSupabaseCa() {
  var pem;
  try {
    pem = fs.readFileSync(supabaseCaPath, 'utf8').trim();
  } catch (error) {
    throw caError(error.code === 'ENOENT' ? 'DB_TLS_CA_MISSING' : 'DB_TLS_CA_INVALID');
  }
  try {
    // Accept one public CA in PEM form. Never pass extra PEM blocks to pg.
    if (!/^-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----$/.test(pem)) {
      throw caError('DB_TLS_CA_INVALID');
    }
    var certificate = new X509Certificate(pem);
    var now = Date.now();
    if (!certificate.ca || certificate.fingerprint256 !== supabaseCaFingerprint ||
        now < Date.parse(certificate.validFrom) || now >= Date.parse(certificate.validTo)) {
      throw caError('DB_TLS_CA_INVALID');
    }
  } catch (_) {
    throw caError('DB_TLS_CA_INVALID');
  }
  return pem;
}

function configError(field) {
  var error = new Error('DB 설정을 확인하세요: ' + field);
  error.code = 'DB_CONFIG_INVALID';
  return error;
}

function readConfig(env) {
  env = env || process.env;
  ['DB_HOST', 'DB_NAME', 'DB_USER'].forEach(function (key) {
    if (typeof env[key] !== 'string' || !env[key].trim()) throw configError(key);
  });
  if (typeof env.DB_PASSWORD !== 'string') {
    throw configError('DB_PASSWORD');
  }
  if (!/^[a-zA-Z0-9_]+$/.test(env.DB_NAME)) throw configError('DB_NAME');

  var isSupabase = /^(?:[a-z0-9-]+\.pooler\.supabase\.com|db\.[a-z0-9-]+\.supabase\.co)\.?$/i.test(env.DB_HOST);
  var dialect = env.DB_DIALECT ? env.DB_DIALECT.trim().toLowerCase() :
    (String(env.DB_PORT) === '5432' || isSupabase ? 'postgres' : 'mysql');
  if (!['postgres', 'mysql'].includes(dialect)) throw configError('DB_DIALECT');

  var defaultPort = dialect === 'postgres' ? 5432 : 3306;
  var port = env.DB_PORT === undefined ? defaultPort : Number(env.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw configError('DB_PORT');

  var isPg = dialect === 'postgres';
  var poolMax = isPg ? 3 : 5;
  if (env.DB_POOL_MAX !== undefined) {
    var parsedMax = Number(env.DB_POOL_MAX);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 20) throw configError('DB_POOL_MAX');
    poolMax = parsedMax;
  }
  var statementTimeoutMs = 15000;
  if (env.DB_STATEMENT_TIMEOUT_MS !== undefined) {
    var parsedTimeout = Number(env.DB_STATEMENT_TIMEOUT_MS);
    if (!Number.isInteger(parsedTimeout) || parsedTimeout < 1000 || parsedTimeout > 60000) {
      throw configError('DB_STATEMENT_TIMEOUT_MS');
    }
    statementTimeoutMs = parsedTimeout;
  }
  var pool = isPg
    ? { max: poolMax, min: 0, acquire: 10000, idle: 10000 }
    : { max: poolMax, min: 0, acquire: 5000, idle: 10000 };

  // Plaintext is available only to explicitly configured loopback test processes.
  var disableTls = isPg && env.DB_SSL === 'false';
  if (disableTls && (env.NODE_ENV !== 'test' || !['127.0.0.1', '::1'].includes(env.DB_HOST))) {
    throw configError('DB_SSL');
  }

  var dialectOptions = isPg ? {
    // pg uses DB_HOST for SNI and Node's default certificate identity check.
    statement_timeout: statementTimeoutMs,
    ssl: disableTls ? false : { rejectUnauthorized: true, ...(isSupabase ? { ca: loadSupabaseCa() } : {}) }
  } : {
    connectTimeout: 5000, supportBigNumbers: true, bigNumberStrings: true,
    multipleStatements: false, charset: 'utf8mb4'
  };

  return {
    database: env.DB_NAME,
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    options: {
      host: env.DB_HOST,
      port: port,
      dialect: dialect,
      timezone: '+00:00',
      logging: false,
      retry: { max: 0 },
      pool: pool,
      dialectOptions: dialectOptions,
      define: { freezeTableName: true, timestamps: false }
    }
  };
}

module.exports = { readConfig: readConfig };
