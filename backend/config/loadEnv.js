'use strict';

var fs = require('fs');
var path = require('path');
var parseEnv = require('node:util').parseEnv;
var keys = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD',
  'DB_DIALECT', 'DB_SSL', 'DB_POOL_MAX', 'DB_STATEMENT_TIMEOUT_MS',
  'SESSION_SECRET', 'APP_ORIGIN', 'TRUST_PROXY_LOOPBACK', 'ADMIN_USER_IDS',
  'AI_PROVIDER', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'BAZE_API_KEY', 'BAZE_BASE_URL', 'BAZE_MODEL', 'ALLOW_DEVELOPMENT_PRICES', 'UPGRADE_SNOOZE_DAYS', 'RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW',
  'COMMUNITY_PHOTOS_ENABLED', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY',
  'YOUTUBE_API_KEY', 'NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET'];

// 허용된 서버 설정만 읽는다. 실행 환경의 명시적 값은 덮어쓰지 않는다.
module.exports = function loadEnv(file, env) {
  if (!file && (process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test' || process.env.RUN_ISOLATED_DB_TESTS === '1')) return;
  file = file || path.resolve(__dirname, '..', '.env');
  env = env || process.env;
  var values;
  try {
    values = parseEnv(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    var safe = new Error('DB_CONFIG_INVALID');
    safe.code = 'DB_CONFIG_INVALID';
    throw safe;
  }
  keys.forEach(function (key) {
    if (env[key] === undefined && values[key] !== undefined) env[key] = values[key];
  });
};
