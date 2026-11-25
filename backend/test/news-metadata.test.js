'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateArticles } = require('../scripts/import-verified-news');
const { createNewsMetadata } = require('../services/news-metadata');
const articles = require('../data/news/verified-news-2026-11-23.json');
test('verified import rejects duplicates, missing dates and invalid URLs before writing',()=>{
  assert.equal(validateArticles(articles).length,20);
  assert.throws(()=>validateArticles([...articles,articles[0]]));
  assert.throws(()=>validateArticles([{...articles[0],source_published_on:null}]));
  assert.throws(()=>validateArticles([{...articles[0],source_url:'javascript:alert(1)'}]));
});
test('metadata migration absence preserves existing news API data',async()=>{
  const rows=[{id:'abc',published_at:'2026-11-23',title:'Existing'}];
  const db={query:async()=>[[{ready:false}]]};
  assert.deepEqual(await createNewsMetadata(()=>db).decorate(rows),rows);
});
test('source publication date remains distinct from service publication and metadata never changes content',async()=>{
  const db={query:async(sql)=>sql.includes('to_regclass')?[[{ready:true}]]:[[{post_id:'abc',publisher:'Official',source_title:'Source',source_published_on:'2024-01-01',product_category:'laptop',devices:[],connection_note:'Category only'}]]};
  const [row]=await createNewsMetadata(()=>db).decorate([{id:'abc',published_at:'2026-11-23',title:'Unchanged',body:'Summary'}]);
  assert.equal(row.source_published_on,'2024-01-01');assert.equal(row.published_at,'2026-11-23');assert.equal(row.title,'Unchanged');assert.deepEqual(row.related_devices,[]);
});
test('changing an article source removes stale device metadata in the article transaction',async()=>{
  const calls=[]; const transaction={};
  const db={transaction:run=>run(transaction),query:async(sql,options)=>{
    assert.equal(options.transaction,transaction);calls.push(sql);
    if(sql.startsWith('SELECT *'))return [[{source_url:'https://example.com/old'}]];
    if(sql.includes('to_regclass'))return [[{ready:true}]];
    if(sql.startsWith('UPDATE'))return [[{id:'a'}]];
    return [[]];
  }};
  const store=require('../services/editorial-postgres').createStore(()=>db);
  await store.save('news',{title:'Updated',body:'Summary',category:'release',active:true,source_url:'https://example.com/new'},'00000000-0000-4000-8000-000000000001');
  assert(calls.some(sql=>sql.startsWith('DELETE FROM public.editorial_news_metadata')));
});
