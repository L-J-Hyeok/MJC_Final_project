'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=rows=>crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
async function state(db,t){const [[r]]=await db.query("SELECT to_regclass('public.editorial_comment_aliases') IS NOT NULL AS alias_table,(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='editorial_comments' AND column_name IN ('anonymous_number','is_post_author')) AS columns,EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.editorial_comments'::regclass AND tgname='editorial_comment_alias_before_insert' AND NOT tgisinternal) AS trigger",{transaction:t});return r;}
async function verify(db,t){
 const [[security]]=await db.query("SELECT c.relrowsecurity AS rls,has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS anon_access,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS auth_access FROM pg_class c WHERE c.oid='public.editorial_comment_aliases'::regclass",{transaction:t});
 if(!security.rls||security.anon_access||security.auth_access)throw Error('COMMENT_ALIAS_SECURITY_INVALID');
 const [[check]]=await db.query("SELECT count(*)::int AS invalid FROM public.editorial_comments c JOIN public.editorial_posts p ON p.id=c.post_id LEFT JOIN public.editorial_comment_aliases a ON a.post_id=c.post_id AND a.user_id=c.author_id WHERE c.is_post_author IS DISTINCT FROM (c.author_id IS NOT NULL AND c.author_id IS NOT DISTINCT FROM p.author_id) OR (c.is_post_author AND c.anonymous_number IS NOT NULL) OR (c.author_id IS NOT NULL AND NOT c.is_post_author AND (c.anonymous_number IS NULL OR c.anonymous_number IS DISTINCT FROM a.anonymous_number))",{transaction:t});
 if(check.invalid)throw Error('COMMENT_ALIAS_BACKFILL_INVALID');
 const [[counts]]=await db.query('SELECT (SELECT count(*)::int FROM public.editorial_comments) AS comments,(SELECT count(*)::int FROM public.editorial_comment_aliases) AS aliases,(SELECT count(*)::int FROM public.editorial_comments WHERE is_post_author) AS author_comments',(t?{transaction:t}:{}));
 return {...counts,invalid:0,rls:true,browser_access:false};
}
async function main(){require('../config/loadEnv')();const connection=require('../db/connection');try{const db=await connection.connect({skipModels:true});const before=await state(db);if(!process.argv.includes('--apply')){console.log(JSON.stringify({mode:'plan',schema:before}));return;}
 const result=await db.transaction(async transaction=>{
  await db.query("SET LOCAL lock_timeout='5s'",{transaction});await db.query("SET LOCAL statement_timeout='30s'",{transaction});await db.query("SELECT pg_advisory_xact_lock(hashtext('comment-aliases-008'))",{transaction});
  const current=await state(db,transaction);
  if(current.alias_table&&current.columns===2&&current.trigger)return {mode:'already_present',...await verify(db,transaction)};
  if(current.alias_table||current.columns||current.trigger)throw Error('COMMENT_ALIAS_PARTIAL_SCHEMA_STOP');
  await db.query('LOCK TABLE public.editorial_comments IN ACCESS EXCLUSIVE MODE',{transaction});
  const [comments]=await db.query('SELECT * FROM public.editorial_comments ORDER BY id',{transaction});const [authors]=await db.query('SELECT id,author_id FROM public.editorial_posts ORDER BY id',{transaction});
  const backup=path.resolve(__dirname,'../../.tmp/comment-alias-backups',new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(backup,{recursive:true});fs.writeFileSync(path.join(backup,'comments-before.json'),JSON.stringify({comments,post_authors:authors},null,2),{flag:'wx'});fs.writeFileSync(path.join(backup,'manifest.json'),JSON.stringify({created_at:new Date().toISOString(),comments:comments.length,checksum:hash(comments),schema:current},null,2),{flag:'wx'});
  const sql=fs.readFileSync(path.resolve(__dirname,'../db/migrations/postgres/008-comment-aliases.sql'),'utf8').replace(/^BEGIN;\s*$/m,'').replace(/^COMMIT;\s*$/m,'');await db.query(sql,{transaction});
  const [after]=await db.query('SELECT * FROM public.editorial_comments ORDER BY id',{transaction});const preserved=after.map(({anonymous_number,is_post_author,...row})=>row);
  if(hash(comments)!==hash(preserved))throw Error('COMMENT_ALIAS_SOURCE_CHANGED');
  return {mode:'applied',source_preserved:true,...await verify(db,transaction),backup:path.relative(path.resolve(__dirname,'../..'),backup).split(path.sep).join('/')};
 });console.log(JSON.stringify(result,null,2));
 }catch(e){console.error(/^COMMENT_ALIAS_[A-Z_]+$/.test(e.message)?e.message:'COMMENT_ALIAS_APPLY_FAILED');if(/^[A-Z0-9]{5}$/.test(e.original?.code||''))console.error('SQLSTATE_'+e.original.code);process.exitCode=1;}finally{await connection.close();}}
if(require.main===module)main();module.exports={state,verify};
