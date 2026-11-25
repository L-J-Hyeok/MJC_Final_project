'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createPhotos,validateIds}=require('../services/community-photos');
const image=require('../services/community-photo-image');
const {createStorage}=require('../services/community-photo-storage');
const id='11111111-1111-4111-8111-111111111111';
function fixture(post={}){
 const row={id,owner_id:'5',state:'ready',active:true,hidden:false,deleted_at:null,channel:'community',author_id:'5',post_id:'22222222-2222-4222-8222-222222222222',object_key:'5/'+id+'.webp',...post};
 const calls=[];const db={query:async(sql)=>{calls.push(sql);if(sql.includes('to_regclass'))return [[{ready:true}]];return [[row]];},transaction:async f=>f({})};
 const storage={configured:()=>true,assertPrivate:async()=>{},get:async()=>Buffer.from('photo'),remove:async()=>{}};
 const photos=createPhotos(()=>db,{getEnv:()=>({COMMUNITY_PHOTOS_ENABLED:'true'}),storage,processor:{available:()=>true}});
 return {row,photos,calls};
}
test('disabled configuration performs no DB query and preserves text-only posts',async()=>{
 const photos=createPhotos(()=>{throw Error('unexpected connection')},{getEnv:()=>({})});
 assert.deepEqual(await photos.capabilities(),{enabled:false});
 assert.deepEqual(await photos.decorate([{id}]),[{id,photos:[]}]);
});
test('photo IDs reject duplicates, forged values and more than five attachments',()=>{
 validateIds([]);validateIds([id]);for(const value of [[id,id],['../file'],Array(6).fill(id),null])assert.throws(()=>validateIds(value),{code:'INVALID_PHOTO'});
});
test('public photo proxy checks visibility before and after storage read',async()=>{
 const {photos,calls}=fixture();assert.equal((await photos.file(id,null)).toString(),'photo');assert.equal(calls.filter(s=>s.includes('LEFT JOIN')).length,2);
});
test('private, hidden and deleted photos cannot bypass parent access',async()=>{
 for(const changes of [{active:false},{hidden:true},{deleted_at:new Date()}])await assert.rejects(fixture(changes).photos.file(id,null),{code:'NOT_FOUND'});
 await assert.doesNotReject(fixture({active:false}).photos.file(id,'5'));
 await assert.rejects(fixture({hidden:true}).photos.file(id,'5'),{code:'NOT_FOUND'});
});
test('administrator review allows attached hidden photos without weakening public route',async()=>{
 const {photos}=fixture({hidden:true});
 await assert.rejects(photos.file(id,'5'),{code:'NOT_FOUND'});
 await assert.rejects(photos.adminFile(id,null),{code:'ADMIN_REQUIRED'});
 assert.equal((await photos.adminFile(id,{id:'5'})).toString(),'photo');
});
test('pending photos are owner-only and detached historical files stay inaccessible',async()=>{
 await assert.rejects(fixture({post_id:null,created_at:new Date()}).photos.file(id,'6'),{code:'NOT_FOUND'});
 await assert.doesNotReject(fixture({post_id:null,created_at:new Date()}).photos.file(id,'5'));
 await assert.rejects(fixture({post_id:null,created_at:new Date(),attached_at:new Date()}).photos.file(id,'5'),{code:'NOT_FOUND'});
});
test('bind rejects foreign owners and attached photos cannot be abandoned',async()=>{
 const {photos}=fixture();await assert.rejects(photos.bind(id,'6',[id],{}),{code:'PHOTO_FORBIDDEN'});
 await assert.rejects(photos.abandon(id,'5'),{code:'PHOTO_FORBIDDEN'});
});
test('actual signature and byte limits reject SVG, empty, MIME spoof and oversized input',async()=>{
 for(const b of [Buffer.from('<svg/>'),Buffer.alloc(0),Buffer.alloc(image.MAX_BYTES+1)])await assert.rejects(image.normalize(b),{code:'INVALID_PHOTO'});
 assert.equal(image.formatOf(Buffer.from([137,80,78,71,13,10,26,10])),'png');
});
test('storage refuses public buckets and path traversal',async()=>{
 const storage=createStorage(()=>({SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-only'}),async()=>new Response(JSON.stringify({public:true}),{status:200}));
 await assert.rejects(storage.assertPrivate(),{code:'PHOTOS_UNAVAILABLE'});await assert.rejects(storage.get('../file'),{code:'INVALID_PHOTO'});
});
test('native image decoder strips metadata and validates actual data',{skip:!image.available()},async()=>{
 const sharp=require('sharp');const input=await sharp({create:{width:10,height:20,channels:3,background:'#ffffff'}}).png().withMetadata().toBuffer();
 const normalized=await image.normalize(input),meta=await sharp(normalized.buffer).metadata();
 assert.equal(meta.format,'webp');assert.equal(meta.width,10);assert.equal(meta.exif,undefined);
 await assert.rejects(image.normalize(Buffer.from([137,80,78,71,13,10,26,10])),{code:'INVALID_PHOTO'});
});
function lifecycle(){
 const rows=new Map(),objects=new Map(),parent={id:'22222222-2222-4222-8222-222222222222',channel:'community',author_id:'5',active:true,hidden:false,deleted_at:null};
 let failPut=true,puts=0;
 const db={transaction:async fn=>{const saved=structuredClone(rows);try{return await fn({});}catch(e){rows.clear();for(const [k,v] of saved)rows.set(k,v);throw e;}},query:async(sql,{replacements:v={}}={})=>{
  if(sql.includes('to_regclass'))return [[{ready:true}]];
  if(sql.includes('pg_advisory'))return [[]];
  if(sql.includes('count(*)'))return [[{pending:rows.size,daily:rows.size}]];
  if(sql.startsWith('INSERT')){const r={id:v.id,owner_id:v.uid,upload_key:v.key,input_hash:v.hash,object_key:v.object_key,width:v.width,height:v.height,created_at:new Date(),state:'uploading',post_id:null,attached_at:null};rows.set(r.id,r);return [[{...r}]];}
  if(sql.includes('SELECT id,post_id,width'))return [[...rows.values()].filter(r=>v.ids.includes(r.post_id))];
  if(sql.includes('LEFT JOIN public.editorial_posts')&&sql.includes('WHERE f.id')){const row=rows.get(v.id);return [[...(row?[{...row,...(row.post_id?parent:{}) ,id:row.id}]:[])]];}
  const selected=[...rows.values()].filter(r=>(!v.id||r.id===v.id)&&(!v.ids||v.ids.includes(r.id))&&(!v.key||r.upload_key===v.key)&&(!v.uid||r.owner_id===v.uid)&&(!v.postId||!sql.includes('WHERE post_id=')||r.post_id===v.postId));
  if(sql.startsWith('UPDATE'))for(const r of selected){if(sql.includes("state='ready'"))r.state='ready';else if(sql.includes('post_id=NULL')){r.post_id=null;r.position=null;}else if(sql.includes('post_id=:postId')){r.post_id=v.postId;r.position=v.position;r.attached_at=r.attached_at||new Date();}}
  return [selected.map(r=>({...r}))];
 }};
 const storage={configured:()=>true,assertPrivate:async()=>{},put:async(key,buffer)=>{puts++;if(failPut){failPut=false;throw Object.assign(Error('PHOTO_STORAGE_FAILED'),{code:'PHOTO_STORAGE_FAILED'});}objects.set(key,buffer);},get:async key=>objects.get(key)};
 const photos=createPhotos(()=>db,{getEnv:()=>({COMMUNITY_PHOTOS_ENABLED:'true'}),storage,processor:{available:()=>true,normalize:async()=>({buffer:Buffer.from('normalized'),width:10,height:20})}});
 return {rows,objects,parent,photos,db,puts:()=>puts};
}
test('failed upload stays tracked; retry and repeated success reuse one immutable photo',async()=>{
 const f=lifecycle(),input=Buffer.from('input');
 await assert.rejects(f.photos.upload('5',id,input),{code:'PHOTO_STORAGE_FAILED'});assert.equal(f.rows.size,1);assert.equal([...f.rows.values()][0].state,'uploading');
 const photo=await f.photos.upload('5',id,input),again=await f.photos.upload('5',id,input);
 assert.equal(photo.id,again.id);assert.equal(f.rows.size,1);assert.equal(f.puts(),2);assert.equal(f.objects.size,1);
 await assert.rejects(f.photos.upload('5',id,Buffer.from('different')),{code:'PHOTO_CONFLICT'});
});
test('attach, re-query, hide, restore and detach preserve ownership and image access policy',async()=>{
 const f=lifecycle();await assert.rejects(f.photos.upload('5',id,Buffer.from('input')));
 const photo=await f.photos.upload('5',id,Buffer.from('input'));
 await f.db.transaction(t=>f.photos.bind(f.parent.id,'5',[photo.id],t));
 assert.equal((await f.photos.decorate([f.parent]))[0].photos[0].id,photo.id);
 assert.equal((await f.photos.file(photo.id,null)).toString(),'normalized');
 f.parent.hidden=true;await assert.rejects(f.photos.file(photo.id,'5'),{code:'NOT_FOUND'});assert.equal((await f.photos.adminFile(photo.id,{id:'9'})).toString(),'normalized');
 f.parent.hidden=false;assert.equal((await f.photos.file(photo.id,null)).toString(),'normalized');
 await f.db.transaction(t=>f.photos.bind(f.parent.id,'5',[],t));await assert.rejects(f.photos.file(photo.id,'5'),{code:'NOT_FOUND'});
 assert.equal(f.objects.size,1);assert.equal((await f.photos.decorate([f.parent]))[0].photos.length,0);
});
