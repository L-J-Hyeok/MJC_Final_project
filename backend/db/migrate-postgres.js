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

function listMigrationFiles() {
  var dir = path.join(__dirname, 'migrations', 'postgres');
  return fs.readdirSync(dir)
    .filter(function (name) { return /^\d+-.+\.sql$/.test(name); })
    .sort()
    .map(function (name) { return { name: name, fullPath: path.join(dir, name) }; });
}

async function applyPostgresSchema(options) {
  options = options || {};
  var db = await connection.connect({ skipModels: true });
  try {
    if (db.getDialect() !== 'postgres') {
      throw new Error('TARGET_DB_NOT_POSTGRES');
    }

    var [existingRows] = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    var existingNames = existingRows.map(function (r) { return r.tablename; });
    if (!options.incremental && existingNames.length > 0) {
      var overlap = EXPECTED_TABLES.filter(function (t) { return existingNames.indexOf(t) >= 0; });
      if (overlap.length > 0) {
        console.log('이미 존재하는 운영 테이블 발견(변경/삭제 없이 중단): ' + overlap.join(', '));
        return { skipped: true, existing: existingNames };
      }
    }

    await db.query(
      'CREATE TABLE IF NOT EXISTS public.schema_migrations (' +
      'filename TEXT PRIMARY KEY, ' +
      'applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()' +
      ')'
    );
    var [appliedRows] = await db.query('SELECT filename FROM public.schema_migrations');
    var appliedSet = new Set(appliedRows.map(function (r) { return r.filename; }));

    var files = listMigrationFiles();
    var executed = [];
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (appliedSet.has(file.name)) continue;
      var sql = fs.readFileSync(file.fullPath, 'utf8');
      var transaction = await db.transaction();
      try {
        await db.query(sql, { transaction: transaction });
        await db.query(
          'INSERT INTO public.schema_migrations (filename) VALUES (:filename) ON CONFLICT (filename) DO NOTHING',
          { replacements: { filename: file.name }, transaction: transaction }
        );
        await transaction.commit();
        executed.push(file.name);
      } catch (err) {
        await transaction.rollback();
        throw err;
      }
    }

    var [afterRows] = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    var created = afterRows.map(function (r) { return r.tablename; });
    return { skipped: false, applied: executed, tables: created };
  } finally {
    await connection.close().catch(function () {});
  }
}

async function main() {
  var args = process.argv.slice(2);
  var apply = args.indexOf('--apply') >= 0;
  var incremental = args.indexOf('--incremental') >= 0;
  if (!apply) {
    console.error('사용법: node db/migrate-postgres.js --apply [--incremental]');
    process.exitCode = 1;
    return;
  }
  try {
    var result = await applyPostgresSchema({ incremental: incremental });
    if (result.skipped) {
      process.exitCode = 0;
      return;
    }
    console.log('PostgreSQL 마이그레이션 완료 (적용 ' + result.applied.length + '건, 전체 테이블 ' + result.tables.length + '개)');
  } catch (error) {
    console.error('PostgreSQL 스키마 생성 실패:', error && error.message ? error.message : 'UNKNOWN_ERROR');
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = {
  applyPostgresSchema: applyPostgresSchema,
  listMigrationFiles: listMigrationFiles,
  EXPECTED_TABLES: EXPECTED_TABLES
};
