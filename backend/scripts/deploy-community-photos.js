'use strict';
// Applies only the user-authorized community photo metadata schema; no seeds.
const fs=require('node:fs'),path=require('node:path');
const connection=require('../db/connection');
async function deploy(apply=false){
 const db=connection.getDatabase();
 const [before]=await db.query("SELECT (SELECT count(*) FROM public.editorial_posts)::int AS posts,(SELECT count(*) FROM public.users)::int AS users,(SELECT count(*) FROM public.editorial_comments)::int AS comments");
 const [status]=await db.query("SELECT to_regclass('public.community_photos') IS NOT NULL AS ready");
 if(!status[0].ready && apply){
  const sql=fs.readFileSync(path.join(__dirname,'../db/migrations/postgres/010-community-photos.sql'),'utf8').replace(/^BEGIN;\s*$/m,'').replace(/^COMMIT;\s*$/m,'');
  // Dedicated migration transaction. Never invoke the project's seed runner.
  await db.transaction(transaction=>db.query(sql,{transaction}));
 }
 const [schema]=await db.query("SELECT c.relrowsecurity AS rls_enabled,(SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='community_photos') AS columns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='community_photos'");
 const [after]=await db.query("SELECT (SELECT count(*) FROM public.editorial_posts)::int AS posts,(SELECT count(*) FROM public.users)::int AS users,(SELECT count(*) FROM public.editorial_comments)::int AS comments");
 return {applied:!status[0].ready&&apply,schema:schema[0]||null,existing_counts_unchanged:JSON.stringify(before)===JSON.stringify(after)};
}
if(require.main===module)deploy(process.argv.includes('--apply')).then(result=>console.log(JSON.stringify(result))).catch(()=>{console.error('COMMUNITY_PHOTO_DEPLOY_FAILED');process.exitCode=1;}).finally(()=>connection.close());
module.exports={deploy};
