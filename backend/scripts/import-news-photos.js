'use strict';

const fs = require('node:fs');
const path = require('node:path');
const connection = require('../db/connection');
const manifest = require('../../front/src/data/news-photos.json');
const edition = require('../../front/src/data/news-edition.json');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const urlFields = ['article_source_url', 'url', 'source_url', 'rights_url'];
const textFields = ['alt', 'caption', 'credit'];

function httpsUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validatePhotos(items, bundled) {
  if (!Array.isArray(items) || !items.length) throw new Error('NEWS_PHOTO_MANIFEST_INVALID');
  const editionSources = new Map(bundled.map(item => [item.id, item.source_url]));
  const seen = new Set();
  return items.map(item => {
    const id = item?.article_id;
    if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || seen.has(id) ||
        !urlFields.every(key => httpsUrl(item[key])) ||
        !textFields.every(key => typeof item[key] === 'string' && item[key].trim())) {
      throw new Error('NEWS_PHOTO_MANIFEST_INVALID');
    }
    const postId = uuid.test(id) ? id : null;
    if (!postId && editionSources.get(id) !== item.article_source_url) {
      throw new Error('NEWS_PHOTO_EDITION_MISMATCH');
    }
    seen.add(id);
    return { ...item, post_id: postId };
  });
}

async function importPhotos(db, entries, { apply, createTable }) {
  if (db.getDialect() !== 'postgres') throw new Error('NEWS_PHOTO_POSTGRES_REQUIRED');
  const run = async transaction => {
    const query = (sql, replacements) => db.query(sql, { replacements, transaction });
    if (apply) await query("SELECT pg_advisory_xact_lock(hashtext('editorial-channel:news'))");
    const [[{ ready }]] = await query("SELECT to_regclass('public.editorial_news_photos') IS NOT NULL AS ready");
    const postIds = entries.flatMap(item => item.post_id ? [item.post_id] : []);
    const [posts] = postIds.length ? await query(`
      SELECT id, source_url FROM public.editorial_posts
      WHERE channel = 'news' AND active = true AND hidden = false AND deleted_at IS NULL
        AND id IN (:ids)${apply ? ' FOR SHARE' : ''}
    `, { ids: postIds }) : [[]];
    const sources = new Map(posts.map(post => [post.id, post.source_url]));
    const [current] = ready ? await query(
      'SELECT * FROM public.editorial_news_photos WHERE article_id IN (:ids)',
      { ids: entries.map(item => item.article_id) },
    ) : [[]];
    const existing = new Map(current.map(item => [item.article_id, item]));
    const stats = { table_exists: ready, to_add: [], inserted: [], unchanged: [], conflicts: [], unavailable: [] };
    const pending = [];
    for (const entry of entries) {
      const id = entry.article_id;
      if (entry.post_id && sources.get(id) !== entry.article_source_url) {
        stats.unavailable.push(id);
      } else if (!existing.has(id)) {
        stats.to_add.push(id);
        pending.push(entry);
      } else if (['post_id', ...urlFields, ...textFields].every(key => existing.get(id)[key] === entry[key])) {
        stats.unchanged.push(id);
      } else {
        stats.conflicts.push(id);
      }
    }
    if (!apply || !pending.length) return stats;
    if (!ready) {
      if (!createTable) throw new Error('NEWS_PHOTO_TABLE_REQUIRED');
      const file = path.join(__dirname, '../db/migrations/postgres/011-news-photos.sql');
      await query(fs.readFileSync(file, 'utf8'));
      stats.table_exists = true;
    }
    for (const entry of pending) {
      const [rows] = await query(`
        INSERT INTO public.editorial_news_photos
          (article_id, post_id, article_source_url, url, alt, caption, credit, source_url, rights_url)
        VALUES (:article_id, :post_id, :article_source_url, :url, :alt, :caption, :credit, :source_url, :rights_url)
        ON CONFLICT (article_id) DO NOTHING
        RETURNING article_id
      `, entry);
      (rows.length ? stats.inserted : stats.conflicts).push(entry.article_id);
    }
    return stats;
  };
  return apply ? db.transaction(run) : run();
}

async function main() {
  const entries = validatePhotos(manifest, edition);
  if (process.argv.includes('--validate-only')) {
    console.log('NEWS_PHOTOS_VALID', entries.length);
    return;
  }
  try {
    const result = await importPhotos(connection.getDatabase(), entries, {
      apply: process.argv.includes('--apply'),
      createTable: process.argv.includes('--create-table'),
    });
    console.log(JSON.stringify(result));
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch(error => {
    const code = error?.original?.code || error?.code;
    console.error(/^NEWS_PHOTO_[A-Z_]+$/.test(error.message) ? error.message : 'NEWS_PHOTO_IMPORT_FAILED',
      typeof code === 'string' && /^[0-9A-Z_]{5,40}$/.test(code) ? code : '');
    process.exitCode = 1;
  });
}

module.exports = { importPhotos, validatePhotos };
