'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validate,plan,run}=require('../scripts/import-service-notices');
const data=require('../data/notices/service-guides.json');
function fixture(initial=[]){
  let rows=structuredClone(initial);const writes=[];
  return {writes,rows:()=>rows,query:async(sql,options={})=>{
    if(sql.startsWith('LOCK TABLE'))return [];
    if(sql.startsWith('SELECT *'))return structuredClone(rows).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
    assert(sql.startsWith('INSERT INTO admin_announcements'));assert(options.transaction);writes.push(sql);rows.push({...options.replacements,updated_at:null});return [];
  },async transaction(fn){const before=structuredClone(rows);try{return await fn({})}catch(error){rows=before;throw error}}};
}
test('reviewed content uses existing production validation and approved info/important counts',async()=>{
  const rows=await validate(data);assert.equal(rows.length,8);assert.equal(rows.filter(r=>r.level==='info').length,5);assert.equal(rows.filter(r=>r.level==='notice').length,3);
  for(const row of rows){assert(row.title.length<=100);assert(row.body.length<=400);assert.equal(row.active,true);assert(!row.body.includes('신고 기능'));assert(!/<[^>]+>/.test(row.body));}
  await assert.rejects(validate({...data,announcements:[{...rows[0],body:'가'.repeat(401)}]}),{code:'INVALID_INPUT'});
  await assert.rejects(validate({...data,announcements:[rows[0],rows[0]]}),{code:'NOTICE_IMPORT_DUPLICATE'});
  await assert.rejects(validate({...data,announcements:[{...rows[0],active:false}]}),{code:'NOTICE_IMPORT_INVALID'});
});
test('plan reads only; apply preserves all existing records and repeat does not add duplicates',async()=>{
  const rows=await validate(data),old={id:'old',title:'팀원 공지',body:'원본',level:'info',active:false,created_at:'2020-01-01',updated_at:null};
  const db=fixture([old]);const preview=await run(db,rows);assert.equal(preview.additions.length,8);assert.equal(db.writes.length,0);
  const result=await run(db,rows,true);assert.equal(result.after,9);assert.equal(result.preserved,true);assert.deepEqual(db.rows().find(row=>row.id==='old'),old);
  const repeated=await run(db,rows,true);assert.equal(repeated.additions.length,0);assert.equal(repeated.skipped.length,8);assert.equal(db.writes.length,8);
});
test('title collisions, duplicate existing titles and public list overflow stop before writes',async()=>{
  const rows=await validate(data),db=fixture([{...rows[0],id:'old',body:'팀원의 다른 내용'}]);
  await assert.rejects(run(db,rows,true),{code:'NOTICE_IMPORT_CONFLICT'});assert.equal(db.writes.length,0);
  assert.throws(()=>plan(rows,[rows[0],rows[0]]),{code:'NOTICE_IMPORT_CONFLICT'});
  assert.throws(()=>plan(rows,Array.from({length:50},(_,i)=>({title:'old-'+i,active:true}))),{code:'NOTICE_PUBLIC_LIMIT'});
});
test('failure during import rolls back the batch',async()=>{
  const rows=await validate(data),db=fixture(),query=db.query;
  db.query=async(sql,options)=>{if(sql.startsWith('INSERT')&&db.writes.length===2)throw Error('offline failure');return query(sql,options)};
  await assert.rejects(run(db,rows,true));assert.deepEqual(db.rows(),[]);
});
