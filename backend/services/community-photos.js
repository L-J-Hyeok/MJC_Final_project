'use strict';
const {randomUUID,createHash}=require('node:crypto');
const connection=require('../db/connection');
const image=require('./community-photo-image');
const {createStorage}=require('./community-photo-storage');
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const {fail}=image;
const dto=(r,admin=false)=>({id:r.id,src:(admin?'/api/admin/community-photos/':'/api/editorial/community-photos/')+r.id,width:r.width,height:r.height});
function validateIds(ids){if(!Array.isArray(ids)||ids.length>5||ids.some(id=>!uuid(id))||new Set(ids).size!==ids.length)throw fail('INVALID_PHOTO');}
function createPhotos(getDb=()=>connection.getDatabase(),{getEnv=()=>process.env,storage=createStorage(getEnv),processor=image}={}){
  const query=async(sql,values={},transaction)=>{const [rows]=await getDb().query(sql,{replacements:values,transaction});return rows;};
  const TTL_MS=60*1000;
  let readyCache=null,privateCacheUntil=0;
  const bypassCache=()=>process.env.NODE_ENV==='test'||Boolean(process.env.NODE_TEST_CONTEXT);
  async function ready(t){
    if(getEnv().COMMUNITY_PHOTOS_ENABLED!=='true'||!storage.configured())return false;
    if(!t&&!bypassCache()&&readyCache&&readyCache.expiresAt>Date.now())return readyCache.value;
    const [r]=await query("SELECT to_regclass('public.community_photos') IS NOT NULL AS ready",{},t);
    const val=Boolean(r?.ready);
    if(!t&&!bypassCache())readyCache={value:val,expiresAt:Date.now()+TTL_MS};
    return val;
  }
  async function assertPrivateCached(){
    if(!bypassCache()&&privateCacheUntil>Date.now())return;
    await storage.assertPrivate();
    if(!bypassCache())privateCacheUntil=Date.now()+TTL_MS;
  }
  async function requireReady(t){if(!await ready(t))throw fail('PHOTOS_UNAVAILABLE',503);}
  async function capabilities(){try{if(!processor.available()||!await ready())return {enabled:false};await assertPrivateCached();return {enabled:true,max_files:5,max_bytes:image.MAX_BYTES};}catch{return {enabled:false};}}
  async function ownedPost(id,uid,t){
    if(!uuid(id))throw fail('NOT_FOUND',404);
    const [p]=await query("SELECT id,author_id FROM public.editorial_posts WHERE id=:id AND channel='community' AND hidden=false AND deleted_at IS NULL",{id},t);
    if(!p)throw fail('NOT_FOUND',404);if(String(p.author_id)!==uid)throw fail('FORBIDDEN',403);
  }
  async function upload(uid,key,input,postId){
    if(!uuid(key)||!/^\d+$/.test(uid))throw fail('INVALID_PHOTO');
    await requireReady();
    if(postId)await ownedPost(postId,uid);
    await storage.assertPrivate();
    const normalized=await processor.normalize(input),hash=createHash('sha256').update(input).digest('hex');
    const row=await getDb().transaction(async t=>{
      await query('SELECT pg_advisory_xact_lock(hashtext(:lock))',{lock:'community-photo-owner:'+uid},t);
      const [existing]=await query('SELECT * FROM public.community_photos WHERE owner_id=:uid AND upload_key=:key FOR UPDATE',{uid,key},t);
      if(existing){if(existing.input_hash!==hash||existing.state==='deleting'||existing.attached_at||Date.parse(existing.created_at)<Date.now()-86400000)throw fail('PHOTO_CONFLICT',409);return existing;}
      const [counts]=await query("SELECT count(*) FILTER (WHERE post_id IS NULL AND state<>'deleting')::int AS pending,count(*) FILTER (WHERE created_at>now()-interval '1 day')::int AS daily FROM public.community_photos WHERE owner_id=:uid",{uid},t);
      if(counts.pending>=10||counts.daily>=30)throw fail('PHOTO_LIMIT',429);
      const id=randomUUID();
      const [r]=await query('INSERT INTO public.community_photos(id,owner_id,upload_key,input_hash,object_key,byte_size,width,height) VALUES(:id,:uid,:key,:hash,:object_key,:bytes,:width,:height) RETURNING *',{id,uid,key,hash,object_key:uid+'/'+id+'.webp',bytes:normalized.buffer.length,width:normalized.width,height:normalized.height},t);
      return r;
    });
    // Lock the committed intent during object transfer. Cancel/cleanup cannot race it.
    return getDb().transaction(async t=>{
      const [current]=await query('SELECT * FROM public.community_photos WHERE id=:id FOR UPDATE',{id:row.id},t);
      if(!current||current.state==='deleting')throw fail('PHOTO_CONFLICT',409);
      if(current.state==='ready')return dto(current);
      await storage.put(current.object_key,normalized.buffer);
      const [completed]=await query("UPDATE public.community_photos SET state='ready' WHERE id=:id RETURNING *",{id:row.id},t);
      return dto(completed);
    });
  }
  async function bind(postId,uid,ids,t){
    validateIds(ids);await requireReady(t);
    await query('SELECT pg_advisory_xact_lock(hashtext(:lock))',{lock:'community-photo-owner:'+uid},t);
    const rows=ids.length?await query('SELECT * FROM public.community_photos WHERE id IN (:ids) ORDER BY id FOR UPDATE',{ids},t):[];
    if(rows.length!==ids.length||rows.some(r=>String(r.owner_id)!==uid||r.state!=='ready'||(r.post_id&&r.post_id!==postId)||(!r.post_id&&(r.attached_at||Date.parse(r.created_at)<Date.now()-86400000))))throw fail('PHOTO_FORBIDDEN',403);
    await query('UPDATE public.community_photos SET post_id=NULL,position=NULL WHERE post_id=:postId',{postId},t);
    for(let position=0;position<ids.length;position++)await query('UPDATE public.community_photos SET post_id=:postId,position=:position,attached_at=COALESCE(attached_at,now()) WHERE id=:id',{postId,position,id:ids[position]},t);
  }
  async function decorate(posts,admin=false){
    if(!posts.length)return [];
    const available=admin?(await query("SELECT to_regclass('public.community_photos') IS NOT NULL AS ready"))[0]?.ready:await ready();
    if(!available)return posts.map(p=>({...p,photos:[]}));
    const rows=await query("SELECT id,post_id,width,height,position FROM public.community_photos WHERE post_id IN (:ids) AND state='ready' ORDER BY position",{ids:posts.map(p=>p.id)});
    return posts.map(p=>({...p,photos:rows.filter(row=>row.post_id===p.id).map(row=>dto(row,admin))}));
  }
  async function permitted(id,uid){
    if(!uuid(id))throw fail('NOT_FOUND',404);await requireReady();
    const [r]=await query('SELECT f.*,p.channel,p.active,p.hidden,p.deleted_at,p.author_id FROM public.community_photos f LEFT JOIN public.editorial_posts p ON p.id=f.post_id WHERE f.id=:id',{id});
    if(!r||r.state!=='ready')throw fail('NOT_FOUND',404);
    if(r.post_id){if(r.channel!=='community'||r.hidden||r.deleted_at||(!r.active&&String(r.author_id)!==uid))throw fail('NOT_FOUND',404);}
    else if(r.attached_at||String(r.owner_id)!==uid||Date.parse(r.created_at)<Date.now()-86400000)throw fail('NOT_FOUND',404);
    return r;
  }
  async function file(id,uid){
    const r=await permitted(id,uid);await assertPrivateCached();const buffer=await storage.get(r.object_key);await permitted(id,uid);return buffer;
  }
  // Caller must pass the server's authenticated administrator context.
  async function adminFile(id,actor){
    if(!actor?.id)throw fail('ADMIN_REQUIRED',403);
    if(!uuid(id))throw fail('NOT_FOUND',404);await requireReady();
    const check=async()=>{
      const [r]=await query("SELECT f.* FROM public.community_photos f JOIN public.editorial_posts p ON p.id=f.post_id WHERE f.id=:id AND f.state='ready' AND p.channel='community'",{id});
      if(!r)throw fail('NOT_FOUND',404);return r;
    };
    const r=await check();await assertPrivateCached();const buffer=await storage.get(r.object_key);await check();return buffer;
  }
  async function abandon(id,uid){
    if(!uuid(id))throw fail('NOT_FOUND',404);await requireReady();
    const r=await getDb().transaction(async t=>{
      const [row]=await query('SELECT * FROM public.community_photos WHERE id=:id FOR UPDATE',{id},t);
      if(!row)throw fail('NOT_FOUND',404);
      if(String(row.owner_id)!==uid||row.post_id||row.attached_at)throw fail('PHOTO_FORBIDDEN',403);
      await query("UPDATE public.community_photos SET state='deleting' WHERE id=:id",{id},t);return row;
    });
    await storage.remove(r.object_key);await query("DELETE FROM public.community_photos WHERE id=:id AND state='deleting'",{id});return {deleted:true};
  }
  async function cleanup(apply=false){
    await requireReady();
    const condition="(f.post_id IS NULL AND (f.state='deleting' OR f.created_at<now()-interval '1 day')) OR (p.deleted_at<now()-interval '7 days')";
    const candidates=await query('SELECT f.id FROM public.community_photos f LEFT JOIN public.editorial_posts p ON p.id=f.post_id WHERE '+condition+' ORDER BY f.created_at LIMIT 100');
    if(!apply)return {eligible:candidates.length,deleted:0};
    let deleted=0;
    for(const {id} of candidates){
      const [r]=await getDb().transaction(async t=>{
        const rows=await query('SELECT f.* FROM public.community_photos f LEFT JOIN public.editorial_posts p ON p.id=f.post_id WHERE f.id=:id AND ('+condition+') FOR UPDATE OF f SKIP LOCKED',{id},t);
        if(rows.length)await query("UPDATE public.community_photos SET state='deleting' WHERE id=:id",{id},t);return rows;
      });
      if(!r)continue;
      await storage.remove(r.object_key);await query("DELETE FROM public.community_photos WHERE id=:id AND state='deleting'",{id});deleted++;
    }
    return {eligible:candidates.length,deleted};
  }
  return {ready,capabilities,upload,bind,decorate,file,adminFile,abandon,cleanup};
}
module.exports={createPhotos,validateIds,uuid};
