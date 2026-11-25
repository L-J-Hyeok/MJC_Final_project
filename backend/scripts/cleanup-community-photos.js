'use strict';
// Default read-only. Run --apply only for an approved cleanup; no migrations/bucket creation.
const connection=require('../db/connection');
async function main(){
  const args=process.argv.slice(2);if(args.some(arg=>arg!=='--apply'))throw Error();
  try{const result=await require('../services/community-photos').createPhotos().cleanup(args.includes('--apply'));console.log(JSON.stringify(result));}
  finally{await connection.close();}
}
main().catch(()=>{console.error('PHOTO_CLEANUP_FAILED');process.exitCode=1;});
