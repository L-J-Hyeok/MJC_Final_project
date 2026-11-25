'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var os = require('os');
var path = require('path');
var loadEnv = require('../config/loadEnv');

test('DB 환경 파일: 환경 우선·인용부호·DB 키만 허용·누락·읽기 오류', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mvp-env-test-'));
  var file = path.join(dir, '.env');
  try {
    fs.writeFileSync(file, 'DB_HOST=localhost\r\nDB_NAME=final_project\r\nDB_PASSWORD="test#value"\r\nDB_SYNC_ALTER=true\r\nNODE_OPTIONS=ignored\r\n');
    var env = { DB_HOST: '127.0.0.1' };
    loadEnv(file, env);
    assert.deepEqual(env, { DB_HOST: '127.0.0.1', DB_NAME: 'final_project', DB_PASSWORD: 'test#value' });
    loadEnv(path.join(dir, 'absent'), env);
    assert.throws(function () { loadEnv(dir, {}); }, { code: 'DB_CONFIG_INVALID', message: 'DB_CONFIG_INVALID' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('커뮤니티 사진 선택 키 로딩·환경 우선·미허용 키 차단', function () {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mvp-env-photo-test-'));
  var file = path.join(dir, '.env');
  try {
    fs.writeFileSync(
      file,
      'COMMUNITY_PHOTOS_ENABLED=true\r\n' +
      'SUPABASE_URL=https://example.invalid\r\n' +
      'SUPABASE_SERVICE_ROLE_KEY=dummy-service-key\r\n' +
      'UNALLOWED_STORAGE_KEY=blocked\r\n'
    );
    var env = { COMMUNITY_PHOTOS_ENABLED: 'false' };
    loadEnv(file, env);
    assert.deepEqual(env, {
      COMMUNITY_PHOTOS_ENABLED: 'false',
      SUPABASE_URL: 'https://example.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'dummy-service-key'
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
