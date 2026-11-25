'use strict';
// Read-only activation check. Never prints credentials, URLs or bucket contents.
const connection=require('../db/connection');
async function check(){
 const db=connection.getDatabase();
 const [schema]=await db.query("SELECT c.relrowsecurity AS rls_enabled FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='community_photos'");
 const image=require('../services/community-photo-image');
 const storage=require('../services/community-photo-storage').createStorage();
 let bucketPrivate=false;
 if(storage.configured())try{await storage.assertPrivate();bucketPrivate=true;}catch{/* No remote error content is logged. */}
 const result={table_exists:!!schema.length,rls_enabled:!!schema[0]?.rls_enabled,decoder_available:image.available(),storage_url_configured:!!process.env.SUPABASE_URL,storage_key_configured:!!process.env.SUPABASE_SERVICE_ROLE_KEY,feature_flag_enabled:process.env.COMMUNITY_PHOTOS_ENABLED==='true',private_bucket_verified:bucketPrivate,max_files:5,max_input_bytes:image.MAX_BYTES};
 result.upload_ready=result.table_exists&&result.rls_enabled&&result.decoder_available&&storage.configured()&&result.feature_flag_enabled&&bucketPrivate;
 console.log(JSON.stringify(result));
}
if(require.main===module)check().catch(()=>{console.error('PHOTO_ACTIVATION_CHECK_FAILED');process.exitCode=1;}).finally(()=>connection.close());
module.exports={check};
