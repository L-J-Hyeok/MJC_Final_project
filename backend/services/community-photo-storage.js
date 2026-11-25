'use strict';
const {fail,MAX_OUTPUT_BYTES}=require('./community-photo-image');
const BUCKET='community-photos';
function createStorage(getEnv=()=>process.env,fetcher=global.fetch){
  function config(){
    const env=getEnv();let url;
    try{url=new URL(env.SUPABASE_URL)}catch{throw fail('PHOTOS_UNAVAILABLE',503)}
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||!env.SUPABASE_SERVICE_ROLE_KEY)throw fail('PHOTOS_UNAVAILABLE',503);
    return {base:url.origin+'/storage/v1',key:env.SUPABASE_SERVICE_ROLE_KEY};
  }
  function configured(){try{config();return true}catch{return false}}
  async function call(path,options={}){
    const c=config();let response;
    try{response=await fetcher(c.base+path,{...options,redirect:'error',signal:AbortSignal.timeout(15000),headers:{apikey:c.key,Authorization:'Bearer '+c.key,...options.headers}})}catch{throw fail('PHOTO_STORAGE_FAILED',503)}
    return response;
  }
  const keyPath=key=>{
    if(!/^[1-9][0-9]*\/[0-9a-f-]{36}\.webp$/.test(key))throw fail('INVALID_PHOTO');
    return key.split('/').map(encodeURIComponent).join('/');
  };
  async function assertPrivate(){
    const r=await call('/bucket/'+BUCKET);if(!r.ok)throw fail('PHOTOS_UNAVAILABLE',503);
    const b=await r.json();if(b.public!==false)throw fail('PHOTOS_UNAVAILABLE',503);
  }
  async function get(key){
    const r=await call('/object/authenticated/'+BUCKET+'/'+keyPath(key));if(!r.ok)throw fail('PHOTO_STORAGE_FAILED',503);
    const reader=r.body.getReader(),parts=[];let size=0;
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_OUTPUT_BYTES){await reader.cancel();throw fail('PHOTO_STORAGE_FAILED',503)}parts.push(Buffer.from(value))}
    return Buffer.concat(parts);
  }
  async function put(key,buffer){
    const r=await call('/object/'+BUCKET+'/'+keyPath(key),{method:'POST',headers:{'Content-Type':'image/webp','x-upsert':'false'},body:buffer});
    if(r.ok)return;
    // Immutable object retry: only accept an exact byte-for-byte existing object.
    if([400,409].includes(r.status)){const existing=await get(key);if(existing.equals(buffer))return;}
    throw fail('PHOTO_STORAGE_FAILED',503);
  }
  async function remove(key){
    keyPath(key);const r=await call('/object/'+BUCKET,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:[key]})});
    if(!r.ok&&r.status!==404)throw fail('PHOTO_STORAGE_FAILED',503);
  }
  return {configured,assertPrivate,get,put,remove};
}
module.exports={createStorage,BUCKET};
