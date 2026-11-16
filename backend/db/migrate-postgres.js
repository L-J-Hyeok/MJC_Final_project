'use strict';

var fs = require('fs');
var path = require('path');
var connection = require('./connection');

var EXPECTED_TABLES = [
  'users',
  'sessions',
  'profiles',
  'smartphones',
  'smartphone_variants',
  'price_observations',
  'owned_devices',
  'recommendations',
  'smartphone_performance_measurements',
  'catalog_categories',
  'catalog_models',
  'catalog_price_groups',
  'catalog_skus',
  'catalog_price_observations',
  'catalog_admin_events'
];

async function applyPostgresSchema() {
  var db = await connection.connect({ skipModels: true });
  try {
    if (db.getDialect() !== 'postgres') {
      throw new Error('TARGET_DB_NOT_POSTGRES');
    }

    var [existingRows] = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    var existingNames = existingRows.map(function (r) { return r.tablename; });
    if (existingNames.length > 0) {
      var overlap = EXPECTED_TABLES.filter(function (t) { return existingNames.indexOf(t) >= 0; });
      if (overlap.length > 0) {
        console.log('이미 존재하는 운영 테이블 발견(변경/삭제 없이 중단): ' + overlap.join(', '));
        return { skipped: true, existing: existingNames };
      }
    }

    var sqlPath = path.join(__dirname, 'migrations', 'postgres', '001-supabase-schema.sql');
    var sql = fs.readFileSync(sqlPath, 'utf8');

    var transaction = await db.transaction();
    try {
      await db.query(sql, { transaction: transaction });
      await transaction.commit();
    } catch (err) {
      await transaction.rollback();
      throw err;
    }

    var [afterRows] = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    var created = afterRows.map(function (r) { return r.tablename; });
    return { skipped: false, tables: created };
  } finally {
    await connection.close().catch(function () {});
  }
}

async function main() {
  if (process.argv.slice(2).join(' ') !== '--apply') {
    console.error('사용법: node db/migrate-postgres.js --apply');
    process.exitCode = 1;
    return;
  }
  try {
    var result = await applyPostgresSchema();
    if (result.skipped) {
      process.exitCode = 0;
      return;
    }
    console.log('PostgreSQL 스키마 생성 완료 (' + result.tables.length + '개): ' + result.tables.join(', '));
  } catch (error) {
    console.error('PostgreSQL 스키마 생성 실패:', error && error.message ? error.message : 'UNKNOWN_ERROR');
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { applyPostgresSchema: applyPostgresSchema, EXPECTED_TABLES: EXPECTED_TABLES };
