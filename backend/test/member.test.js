'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),v=require('../services/member-validation');
const valid={expected_version:1,common:{usages:['work'],spending_style:'value'},smartphone:{}};
test('profile optional defaults and strict permanent fields',()=>{
 const x=v.profile(valid);assert.equal(x.common_json.mobility,null);assert.deepEqual(x.smartphone_json.preferred_brands,[]);assert.equal(x.smartphone_json.preferred_os,null);
 for(const body of [{...valid,raw_text:'private draft'},{...valid,common:{...valid.common,budget_max_krw:100}},{...valid,common:{}},{...valid,smartphone:{priorities:['camera','camera']}},{...valid,expected_version:'1'}])assert.throws(()=>v.profile(body),{code:'INVALID_INPUT'});
});
test('manual specifications are bounded and category-specific',()=>{
 const ram={category:'ram',manual_brand:'test',manual_model_name:'kit',manual_specs_json:{capacity_gb:32,module_count:2}};
 assert.equal(v.device(ram).manual_storage_gb,null);
 for(const x of [{...ram,manual_storage_gb:32},{...ram,manual_specs_json:{vram_gb:8}},{...ram,manual_specs_json:{capacity_gb:'32'}},{...ram,manual_specs_json:{capacity_gb:{x:1}}},{...ram,manual_specs_json:[]},{...ram,variant_id:'1'}])assert.throws(()=>v.device(x));
 const catalog=v.device({variant_id:'1'});assert.equal(catalog.manual_specs_json,null);assert.equal(catalog.category,'smartphone');
 assert.throws(()=>v.id('18446744073709551616'));assert.throws(()=>v.id(1));
});
test('all documented categories accept minimal manual records',()=>{
 for(const category of ['smartphone','laptop','tablet','watch','smartwatch','earbuds','speaker','monitor','pc','cpu','gpu','ram','ssd','motherboard','psu','case','cooler','other'])assert.equal(v.device({category,manual_brand:'test',manual_model_name:'test'}).category,category==='watch'?'smartwatch':category);
});
test('nullable model specifications may be omitted; required/positive rules remain',async()=>{
 const {Sequelize,DataTypes}=require('sequelize');const db=new Sequelize('unused','unused','unused',{dialect:'mysql',logging:false});
 try{const m=require('../db/models')(db,DataTypes);await m.smartphones.build({brand:'test',model_name:'test'}).validate();await assert.rejects(m.smartphones.build({brand:'test',model_name:'test',weight_g:0}).validate());await assert.rejects(m.smartphone_variants.build({smartphone_id:'1'}).validate());}finally{await db.close();}
});
test('profile version validation enforces PostgreSQL signed 32-bit INTEGER upper bound (2147483647)',async()=>{
 assert.equal(v.version(2147483647),2147483647);
 assert.equal(v.profile({...valid,expected_version:2147483647}).expected_version,2147483647);
 for(const bad of [0,-1,2147483648,4294967295]){
  assert.throws(()=>v.version(bad),{code:'INVALID_INPUT'});
  assert.throws(()=>v.profile({...valid,expected_version:bad}),{code:'INVALID_INPUT'});
 }
 // Verify PUT /api/profile returns 409 VERSION_EXHAUSTED when current version is 2147483647
 const express=require('express');
 const connection=require('../db/connection');
 const origGetDb=connection.getDatabase;
 const fakeProfile={user_id:'1',version:2147483647,common_json:{},smartphone_json:{},confirmed_at:null,update:async()=>{throw new Error('SHOULD_NOT_UPDATE');}};
 connection.getDatabase=()=>({
  transaction:async fn=>fn({LOCK:{UPDATE:'UPDATE'}}),
  models:{users:{findByPk:async()=>({id:'1'})},profiles:{findByPk:async()=>fakeProfile}}
 });
 const app=express();
 app.use(express.json());
 app.use((req,_res,next)=>{req.session={user_id:'1'};next();});
 app.use('/api',require('../routes/member'));
 app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:{code:err.code}}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 try{
  const url=`http://127.0.0.1:${server.address().port}/api/profile`;
  const rExhausted=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...valid,expected_version:2147483647})});
  assert.equal(rExhausted.status,409);
  assert.equal((await rExhausted.json()).error.code,'VERSION_EXHAUSTED');
  const rOverflow=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...valid,expected_version:2147483648})});
  assert.equal(rOverflow.status,422);
  assert.equal((await rOverflow.json()).error.code,'INVALID_INPUT');
 }finally{
  await new Promise(r=>server.close(r));
  connection.getDatabase=origGetDb;
 }
});
