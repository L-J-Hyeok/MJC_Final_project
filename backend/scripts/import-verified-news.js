'use strict';
// Explicit, additive import. No existing article is overwritten or deleted.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const connection = require('../db/connection');
const { validatePost } = require('../services/editorial-store');
const { createDetails } = require('../services/community-details');
const articles = require('../data/news/verified-news-2026-11-23.json');
function validateArticles(items) {
  const seen = new Set();
  for (const item of items) {
    validatePost('news', { ...item, active: true });
    if (!item.source_title || !item.publisher || !/^\d{4}-\d{2}-\d{2}$/.test(item.source_published_on) ||
        !Number.isFinite(Date.parse(item.source_published_on)) || !Array.isArray(item.devices) || !item.connection_note ||
        !['smartphone','tablet','laptop','smartwatch','earbuds','speaker','pc','industry'].includes(item.product_category) || seen.has(item.source_url)) throw Error('INVALID_NEWS_DATA');
    seen.add(item.source_url);
  }
  return items;
}
async function main() {
  validateArticles(articles);
  if (process.argv.includes('--validate-only')) { console.log('NEWS_DATA_VALID', articles.length); return; }
  try {
    const db = connection.getDatabase();
    const details = createDetails(() => db);
    for (const item of articles) for (const ref of item.devices) {
      if (!await details.resolveDevice(ref)) throw Error('DEVICE_UNAVAILABLE');
    }
    const [[state]] = await db.query("SELECT to_regclass('public.editorial_news_metadata') IS NOT NULL AS ready");
    const [existing] = await db.query("SELECT source_url FROM public.editorial_posts WHERE channel='news'");
    const urls = new Set(existing.map(r => r.source_url));
    const pending = articles.filter(a => !urls.has(a.source_url));
    if (pending.length + existing.length > 200) throw Error('EDITORIAL_LIMIT');
    console.log(JSON.stringify({prepared:articles.length,pending:pending.length,duplicate_skipped:articles.length-pending.length,metadata_table:state.ready,linked_articles:articles.filter(a=>a.devices.length).length}));
    if (!process.argv.includes('--apply')) return;
    if (!state.ready) {
      if (!process.argv.includes('--migrate-metadata')) throw Error('NEWS_METADATA_REQUIRED');
      await db.query(fs.readFileSync(path.join(__dirname,'../db/migrations/postgres/009-news-metadata.sql'),'utf8'));
    }
    let inserted = 0;
    await db.transaction(async transaction => {
      const query = (sql,replacements={}) => db.query(sql,{replacements,transaction});
      await query("SELECT pg_advisory_xact_lock(hashtext('editorial-channel:news'))");
      const [current] = await query("SELECT source_url FROM public.editorial_posts WHERE channel='news'");
      const known = new Set(current.map(r=>r.source_url));
      const pending = articles.filter(a=>!known.has(a.source_url));
      if (pending.length+current.length>200) throw Error('EDITORIAL_LIMIT');
      for (const item of pending) {
        for (const ref of item.devices) if (!await details.resolveDevice(ref,transaction)) throw Error('DEVICE_UNAVAILABLE');
        const id = randomUUID();
        await query("INSERT INTO public.editorial_posts(id,channel,title,body,category,active,source_url,published_at) VALUES(:id,'news',:title,:body,:category,true,:source_url,now())",{...item,id});
        await query('INSERT INTO public.editorial_news_metadata(post_id,publisher,source_title,source_published_on,product_category,devices,connection_note) VALUES(:id,:publisher,:source_title,:source_published_on,:product_category,CAST(:devices AS jsonb),:connection_note)',{...item,id,devices:JSON.stringify(item.devices)});
        inserted++;
      }
    });
    console.log('NEWS_IMPORT_COMMITTED',inserted);
  } finally { await connection.close(); }
}
if (require.main === module) main().catch(()=>{console.error('NEWS_IMPORT_FAILED: check metadata migration, verified device availability and database permissions');process.exitCode=1;});
module.exports = { validateArticles };
