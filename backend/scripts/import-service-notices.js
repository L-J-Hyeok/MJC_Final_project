'use strict';
// Validate offline by default. --plan reads DB; --apply adds reviewed notices only.
const fs = require('node:fs');
const path = require('node:path');
const { QueryTypes } = require('sequelize');
const dashboard = require('../services/admin-dashboard');
const source = path.join(__dirname, '../data/notices/service-guides.json');
const fail = code => Object.assign(new Error(code), { code });
async function validate(data) {
  if (data?.version !== 1 || !Array.isArray(data.announcements) || !data.announcements.length || data.announcements.length > 15) throw fail('NOTICE_IMPORT_INVALID');
  const seen = new Set();
  for (const row of data.announcements) {
    if (!row || Object.keys(row).sort().join(',') !== 'active,body,level,title' || row.active !== true || typeof row.title !== 'string' || row.title !== row.title.trim() || row.body !== row.body?.trim()) throw fail('NOTICE_IMPORT_INVALID');
    // Run the existing production creation validator with an offline query sink.
    await dashboard.createAnnouncement({query:async()=>[]}, row);
    if (seen.has(row.title)) throw fail('NOTICE_IMPORT_DUPLICATE');
    seen.add(row.title);
  }
  return data.announcements;
}
function plan(rows, existing) {
  const additions = [], skipped = [];
  for (const row of rows) {
    const matches = existing.filter(item => item.title.trim() === row.title);
    if (matches.length > 1 || matches.some(item => ['title','body','level','active'].some(key => item[key] !== row[key]))) throw fail('NOTICE_IMPORT_CONFLICT');
    (matches.length ? skipped : additions).push(row);
  }
  // Existing public API returns 50 rows: never silently push old notices out.
  if (existing.filter(row => row.active).length + additions.length > 50) throw fail('NOTICE_PUBLIC_LIMIT');
  return {additions, skipped};
}
const read = db => db.query('SELECT * FROM public.admin_announcements ORDER BY id', {type:QueryTypes.SELECT});
async function run(db, rows, apply = false) {
  if (!apply) {const existing=await read(db);return {...plan(rows,existing),before:existing.length,after:existing.length};}
  return db.transaction(async transaction => {
    const scoped = {query:(sql,options={})=>db.query(sql,{...options,transaction})};
    await scoped.query('LOCK TABLE public.admin_announcements IN SHARE ROW EXCLUSIVE MODE');
    const before = await read(scoped), pending = plan(rows,before);
    for (const row of pending.additions) await dashboard.createAnnouncement(scoped,row,{email:'operator:service-notice-import'});
    const after = await read(scoped), byId = new Map(after.map(row=>[String(row.id),row]));
    if (after.length !== before.length + pending.additions.length || before.some(row=>JSON.stringify(row)!==JSON.stringify(byId.get(String(row.id))))) throw fail('NOTICE_PRESERVATION_FAILED');
    const verified=plan(rows,after);
    if (verified.additions.length) throw fail('NOTICE_VERIFICATION_FAILED');
    return {...pending,before:before.length,after:after.length,preserved:true};
  });
}
async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg=>!['--plan','--apply'].includes(arg)) || args.length>1) throw fail('NOTICE_IMPORT_ARGUMENT');
  const rows=await validate(JSON.parse(fs.readFileSync(source,'utf8')));
  if (!args.length) {console.log(JSON.stringify({validated:rows.length,counts:rows.reduce((out,row)=>(out[row.level]=(out[row.level]||0)+1,out),{}),database:'not connected'}));return;}
  const connection=require('../db/connection');
  try {
    // Existing server connection owns configuration/TLS; never inspect secret files.
    const db=connection.getDatabase();
    if (db.getDialect()!=='postgres') throw fail('NOTICE_POSTGRES_REQUIRED');
    const result=await run(db,rows,args[0]==='--apply');
    console.log(JSON.stringify({mode:args[0],before:result.before,after:result.after,added:result.additions.map(({title,level})=>({title,level})),skipped:result.skipped.length,preserved:result.preserved??'read-only'}));
  } finally {await connection.close();}
}
if (require.main===module) main().catch(error=>{console.error(/^NOTICE_/.test(error.code||'')?error.code:'NOTICE_IMPORT_FAILED');process.exitCode=1;});
module.exports={validate,plan,run};
