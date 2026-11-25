'use strict';
const connection = require('../db/connection');
const revisions = require('../data/news/news-revision-2026-11-24.json');
const { validateArticles } = require('./import-verified-news');
async function main() {
  validateArticles(revisions.map(r=>r.after));
  try {
    const db=connection.getDatabase();
    let changed=0, skipped=0;
    const details=require('../services/community-details').createDetails(()=>db);
    await db.transaction(async transaction=>{
      const query=(sql,replacements={})=>db.query(sql,{replacements,transaction});
      // Same channel lock as the existing editor/import; compare all authored fields before updating.
      await query("SELECT pg_advisory_xact_lock(hashtext('editorial-channel:news'))");
      for(const {before,after} of revisions){
        const [rows]=await query("SELECT p.*,m.publisher,m.source_title,m.source_published_on,m.devices,m.connection_note,m.product_category FROM public.editorial_posts p JOIN public.editorial_news_metadata m ON m.post_id=p.id WHERE p.channel='news' AND p.source_url=:url FOR UPDATE OF p,m",{url:before.source_url});
        if(rows.length!==1){skipped++;continue;}
        const row=rows[0];
        if(row.title!==before.title||row.body!==before.body||row.publisher!==before.publisher||row.source_title!==before.source_title||row.category!==before.category||row.product_category!==before.product_category||String(row.source_published_on).slice(0,10)!==before.source_published_on||JSON.stringify(row.devices)!==JSON.stringify(before.devices)||row.connection_note!==before.connection_note||!row.active||row.hidden||row.deleted_at){skipped++;continue;}
        for(const ref of after.devices)if(!await details.resolveDevice(ref,transaction))throw Error('DEVICE_UNAVAILABLE');
        const [duplicates]=await query("SELECT id FROM public.editorial_posts WHERE channel='news' AND source_url=:url AND id<>:id",{url:after.source_url,id:row.id});
        if(duplicates.length){skipped++;continue;}
        if(process.argv.includes('--apply')){
          await query('UPDATE public.editorial_posts SET title=:title,body=:body,source_url=:source_url,updated_at=now() WHERE id=:id',{...after,id:row.id});
          await query('UPDATE public.editorial_news_metadata SET publisher=:publisher,source_title=:source_title,source_published_on=:source_published_on,verified_at=now() WHERE post_id=:id',{...after,id:row.id});
        }
        changed++;
      }
    });
    console.log(JSON.stringify({mode:process.argv.includes('--apply')?'applied':'read-only plan',matched:changed,skipped,service_dates_preserved:true}));
  }finally{await connection.close();}
}
if(require.main===module)main().catch(()=>{console.error('NEWS_REVISION_FAILED: no partial content changes committed');process.exitCode=1;});
