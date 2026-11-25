'use strict';
const MAX_BYTES=10*1024*1024, MAX_OUTPUT_BYTES=5*1024*1024, MAX_PIXELS=24000000;
const fail=(code,status=422)=>Object.assign(new Error(code),{code,status});
let active=0;
function available(){try{require('sharp');return true}catch{return false}}
function formatOf(buffer){
  if(buffer.length>=8 && buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
  if(buffer[0]===255 && buffer[1]===216 && buffer[2]===255)return 'jpeg';
  if(buffer.length>=12 && buffer.toString('ascii',0,4)==='RIFF' && buffer.toString('ascii',8,12)==='WEBP')return 'webp';
  return null;
}
async function normalize(buffer){
  if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>MAX_BYTES||!formatOf(buffer))throw fail('INVALID_PHOTO');
  if(!available())throw fail('PHOTOS_UNAVAILABLE',503);
  if(active>=2)throw fail('PHOTO_BUSY',429);
  active++;
  try{
    const sharp=require('sharp');
    const input=sharp(buffer,{failOn:'warning',limitInputPixels:MAX_PIXELS,animated:false});
    const meta=await input.metadata();
    if(meta.format!==formatOf(buffer)||!meta.width||!meta.height||meta.width>12000||meta.height>12000||(meta.pages||1)>1)throw fail('INVALID_PHOTO');
    // Default sharp output strips EXIF/GPS/XMP/ICC. Never keepMetadata/withMetadata.
    const result=await input.rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).webp({quality:85}).timeout({seconds:10}).toBuffer({resolveWithObject:true});
    if(result.data.length>MAX_OUTPUT_BYTES)throw fail('INVALID_PHOTO');
    return {buffer:result.data,width:result.info.width,height:result.info.height};
  }catch(error){if(error.code==='PHOTOS_UNAVAILABLE')throw error;throw fail('INVALID_PHOTO');}
  finally{active--;}
}
module.exports={normalize,available,formatOf,MAX_BYTES,MAX_OUTPUT_BYTES,fail};
