'use strict';
const { QueryTypes } = require('sequelize');
// No cache: a schema transition must never leave a stale permissive predicate.
async function columns(db, transaction, postgres) {
  return db.query(`SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=${postgres ? 'current_schema()' : 'DATABASE()'} AND TABLE_NAME IN ('smartphones','smartphone_variants') AND COLUMN_NAME IN ('review_status','review_metadata_json')`, { type: QueryTypes.SELECT, transaction });
}
function predicate(rows, variants = true, postgres = false) {
  const tables = new Set(rows.filter(r => !r.column_name || r.column_name === 'review_status').map(r => r.table_name));
  const clauses = ['s.verified IS TRUE', 's.is_test IS FALSE', require('./smartphone-sales-channel').sql('s', rows.some(r => r.table_name === 'smartphones' && r.column_name === 'review_metadata_json'), postgres)];
  if (tables.has('smartphones')) clauses.push("s.review_status IN ('legacy','approved')");
  if (variants) {
    clauses.push('v.verified IS TRUE');
    if (tables.has('smartphone_variants')) clauses.push("v.review_status IN ('legacy','approved')");
  }
  return '(' + clauses.join(' AND ') + ')';
}
async function sql(db, { variants = true, transaction } = {}) {
  const postgres = db.getDialect?.() === 'postgres';
  return predicate(await columns(db, transaction, postgres), variants, postgres);
}
function isPublic(row, { hasReviewStatus = false } = {}) {
  return (row.verified === true || row.verified === 1) && (!hasReviewStatus || ['legacy','approved'].includes(row.review_status));
}
module.exports = { sql, predicate, isPublic };
