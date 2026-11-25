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

test('GET /api/owned-devices batches variant and catalog lookups without N+1 queries',async()=>{
 const express=require('express');
 const connection=require('../db/connection');
 const origGetDb=connection.getDatabase;
 const queries=[];
 const makeRow=obj=>({toJSON:()=>({...obj})});
 let currentOwnedRows=[
  makeRow({id:'1',user_id:'1',category:'smartphone',variant_id:'101',manual_specs_json:null}),
  makeRow({id:'2',user_id:'1',category:'smartphone',variant_id:'102',manual_specs_json:null}),
  makeRow({id:'3',user_id:'1',category:'smartphone',variant_id:'101',manual_specs_json:null}),
  makeRow({id:'4',user_id:'1',category:'laptop',variant_id:null,manual_specs_json:{_catalog_category:'laptop',_catalog_ref:{category:'laptop',model_id:'201',sku_id:'301'},_device_meta:{purchase_price_krw:1500000,pain_points:['battery']}}}),
  makeRow({id:'5',user_id:'1',category:'tablet',variant_id:null,manual_specs_json:{_catalog_category:'tablet',_catalog_ref:{category:'tablet',model_id:'202',sku_id:'302'}}}),
  makeRow({id:'6',user_id:'1',category:'watch',variant_id:null,manual_specs_json:{_catalog_category:'smartwatch',_catalog_ref:{category:'smartwatch',model_id:'203'}}}),
  makeRow({id:'7',user_id:'1',category:'laptop',variant_id:null,manual_specs_json:{_catalog_category:'laptop',_catalog_ref:{category:'laptop',model_id:'999',sku_id:'301'}}}),
  makeRow({id:'8',user_id:'1',category:'gpu',variant_id:null,manual_brand:'NVIDIA',manual_model_name:'RTX 4070',manual_specs_json:{vram_gb:12}})
 ];
 connection.getDatabase=()=>({
  models:{
   users:{findByPk:async()=>({id:'1'})},
   owned_devices:{findAll:async()=>currentOwnedRows}
  },
  query:async(sql,opts)=>{
   queries.push({sql,replacements:opts?.replacements});
   if(sql.includes('FROM smartphone_variants')){
    assert.ok(sql.includes('WHERE v.id IN (:ids)'));
    assert.deepEqual([...opts.replacements.ids].sort(),['101','102']);
    return [
     {id:'101',smartphone_id:'10',brand:'samsung',model_name:'Galaxy S25',domestic_model_number:'SM-S931N',released_on_kr:'2025-02-07',storage_gb:256,ram_gb:12,color:'navy',verified:true,is_test:false},
     {id:'102',smartphone_id:'11',brand:'apple',model_name:'iPhone 16',domestic_model_number:'A3287',released_on_kr:'2024-09-20',storage_gb:128,ram_gb:8,color:'black',verified:true,is_test:false}
    ];
   }
   if(sql.includes('FROM catalog_skus')){
    assert.ok(sql.includes('WHERE k.id IN (:skuIds)'));
    assert.deepEqual([...opts.replacements.skuIds].sort(),['301','302']);
    return [
     {sku_id:'301',model_id:'201',category_code:'laptop',brand:'apple',model_name:'MacBook Air 13',model_number:'MBA13',released_on:'2025-03-01',model_weight_g:1240,specs_json:'{"cpu":"M4"}',sku_code:'MBA13-256',storage_gb:256,ram_gb:16,color:'silver',connectivity:'wifi',options_json:'{"weight_g":1240}',price_group_id:'1',verified:true},
     {sku_id:'302',model_id:'202',category_code:'tablet',brand:'samsung',model_name:'Galaxy Tab S10',model_number:'SM-X820',released_on:'2024-10-03',model_weight_g:571,specs_json:{pen:true},sku_code:'TABS10-256',storage_gb:256,ram_gb:12,color:'gray',connectivity:'wifi',options_json:{},price_group_id:'2',verified:true}
    ];
   }
   if(sql.includes('FROM catalog_models')){
    assert.ok(sql.includes('WHERE m.id IN (:modelIds)'));
    assert.deepEqual(opts.replacements.modelIds,['203']);
    return [
     {model_id:'203',category_code:'smartwatch',brand:'apple',model_name:'Apple Watch S10',model_number:'AWS10',released_on:'2024-09-20',model_weight_g:36,specs_json:{gps:true},verified:true}
    ];
   }
   throw new Error(`Unexpected SQL: ${sql}`);
  }
 });
 const app=express();
 app.use(express.json());
 app.use((req,_res,next)=>{req.session={user_id:'1'};next();});
 app.use('/api',require('../routes/member'));
 app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:{code:err.code}}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 try{
  const url=`http://127.0.0.1:${server.address().port}/api/owned-devices`;
  const res=await fetch(url);
  assert.equal(res.status,200);
  const body=await res.json();
  // 8 devices (3 smartphones + 3 catalog SKUs + 1 model-only + 1 manual) resolved in exactly 3 batch queries
  assert.equal(queries.length,3);
  assert.equal(body.data.length,8);
  assert.equal(body.next_cursor,null);
  assert.equal(body.data[0].product.model_name,'Galaxy S25');
  assert.equal(body.data[1].product.model_name,'iPhone 16');
  assert.equal(body.data[2].product.model_name,'Galaxy S25');
  assert.equal(body.data[3].product.model_name,'MacBook Air 13');
  assert.equal(body.data[3].manual_specs_verified,true);
  assert.deepEqual(body.data[3].purchase_info,{purchase_price_krw:1500000,purchase_date:null});
  assert.deepEqual(body.data[3].user_context.pain_points,['battery']);
  assert.equal(body.data[4].product.model_name,'Galaxy Tab S10');
  assert.equal(body.data[5].product.model_name,'Apple Watch S10');
  assert.equal(body.data[5].product.sku_id,null);
  // Mismatched model_id guard still yields null product
  assert.equal(body.data[6].product,null);
  assert.equal(body.data[6].manual_specs_verified,false);
  // Manual device untouched
  assert.equal(body.data[7].source,'manual');
  assert.equal(body.data[7].product,null);
  assert.deepEqual(body.data[7].manual_specs_json,{vram_gb:12});

  // Empty list issues 0 extra queries
  queries.length=0;
  currentOwnedRows=[];
  const emptyRes=await fetch(url);
  assert.equal(emptyRes.status,200);
  assert.deepEqual(await emptyRes.json(),{data:[],next_cursor:null});
  assert.equal(queries.length,0);
 }finally{
  await new Promise(r=>server.close(r));
  connection.getDatabase=origGetDb;
 }
});
