const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),vue=require('vue'),{renderToString}=require('@vue/server-renderer')
function load(file,mocks={},inline=true){
 const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8')
 const script=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'detail-test',inlineTemplate:inline}).content:source
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
 const module={exports:{}}
 new Function('require','module','exports',code)(name=>mocks[name]||require(name),module,module.exports)
 return module.exports
}
const helpers=load('utils/deviceDetail.js'),priceHelpers=load('utils/priceDisplay.js'),catalog=load('api/catalog.js')
const presentation=load('utils/communityPresentation.js')
const comparison=load('utils/catalogComparison.js')
const optionHelpers=load('utils/deviceDetailOptions.js',{'./catalogComparison':comparison})
const stub={__esModule:true,default:{render:()=>null}}
const model={model_id:'31',category:'smartphone',brand:'삼성',model_name:'<script>기기</script>',specifications:{chipset:'확인된 칩',screen_inches:6.2,details:{ois:false}},image_url:'https://example.com/image.png'}
const sku={sku_id:'90000505',model_id:'31',storage_gb:256,color:'파랑',reference_price:{amount_minor:'123000',currency:'KRW',scope:'capacity_common',observed_at:'2026-11-24T00:00:00Z'}}
function apiFor(category='smartphone',options=[sku]){return {model:async()=>({data:{...model,category}}),skus:async()=>options}}
async function render(params={category:'smartphone',modelId:'31'},query={variant:'90000505'},api=apiFor()){
 const mockedVue={...vue,watch(source,fn){const task=fn(source(),undefined,()=>{});vue.onServerPrefetch(()=>task);return ()=>{}}}
 const view=load('views/DeviceDetailView.vue',{'vue':mockedVue,'vue-router':{useRoute:()=>({params,query,path:'/products/'+params.category+'/'+params.modelId}),useRouter:()=>({replace:async()=>{}})},'../api/catalog':{createCatalogApi:()=>api},'../api/client':{request:()=>{}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':stub}).default
 const app=vue.createSSRApp(view);app.component('v-icon',{render:()=>vue.h('i',{'aria-hidden':'true'})});app.component('router-link',{setup:(_,ctx)=>()=>vue.h('a',ctx.attrs,ctx.slots.default?.())})
 return renderToString(app)
}
test('route validates IDs and namespaces without coercing arrays, zero or unsupported categories',()=>{
 assert.deepEqual(helpers.detailSelection({category:'smartphone',modelId:'31'},{variant:'90000505'}),{category:'smartphone',modelId:'31',skuId:'90000505'})
 for(const [params,query] of [[{category:'pc',modelId:'31'},{}],[{category:'speaker',modelId:'0'},{}],[{category:'tablet',modelId:'31'},{sku:['1','2']}],[{category:'smartphone',modelId:'31'},{sku:'1'}],[{category:'tablet',modelId:'9223372036854775808'},{}]])assert.throws(()=>helpers.detailSelection(params,query),{code:'INVALID_DEVICE'})
})
test('all six categories load the exact model and option and preserve comparison query IDs',async()=>{
 for(const category of Object.keys(helpers.deviceCategories)){
  const selection={category,modelId:'31',skuId:sku.sku_id}
  const result=await helpers.loadDeviceDetail(apiFor(category),selection)
  assert.equal(result.sku.sku_id,'90000505');assert.equal(result.model.category,category)
  const route=helpers.detailCompareRoute(category,result.model,result.sku)
  assert.equal(route.path,'/compare');assert.equal(route.query.category,category)
  assert.equal(route.query[category==='smartphone'?'variants':'sku_id'],'90000505')
 }
})
test('missing SKU never falls back; mismatched model/category is rejected and multiple options stay unselected',async()=>{
 await assert.rejects(helpers.loadDeviceDetail(apiFor(),{category:'smartphone',modelId:'31',skuId:'777'}),{status:404})
 await assert.rejects(helpers.loadDeviceDetail(apiFor('speaker'),{category:'tablet',modelId:'31'}),{status:404})
 await assert.rejects(helpers.loadDeviceDetail(apiFor(),{category:'smartphone',modelId:'32'}),{status:404})
 const result=await helpers.loadDeviceDetail(apiFor('tablet',[sku,{...sku,sku_id:'2'}]),{category:'tablet',modelId:'31'})
 assert.equal(result.sku,null);assert.equal(helpers.detailPrice(result.sku),null)
 const single=await helpers.loadDeviceDetail(apiFor('tablet'),{category:'tablet',modelId:'31'});assert.equal(single.sku.sku_id,sku.sku_id)
})
test('category-specific specs retain false and SKU values while hiding other categories and internal fields',()=>{
 const data={...model,specifications:{cpu:'CPU',chipset:'Chip',power_w:40,anc:false,sensors:['심박'],battery_hours:8,_ranking_score:9}}
 const expected={smartphone:'chipset',tablet:'chipset',laptop:'cpu',smartwatch:'sensors',earbuds:'anc',speaker:'power_w'}
 for(const category of Object.keys(expected)){
  const rows=helpers.deviceSpecRows(category,data,sku);assert(rows.some(row=>row.key===expected[category]));assert(!rows.some(row=>row.key==='_ranking_score'))
  if(category!=='speaker')assert(!rows.some(row=>row.key==='power_w'))
 }
 assert.equal(helpers.deviceSpecRows('earbuds',data,sku).find(row=>row.key==='anc').text,'미지원')
})
test('detail renders one device, exact comparison link, escaped text and historical price labels',async()=>{
 const html=await render();assert(html.includes('핵심 사양'));assert(html.includes('상세 사양'));assert(html.includes('123,000원'));assert(html.includes('수집 당시 참고 가격'))
 assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert(html.includes('90000505'));assert(html.includes('다른 기기와 비교하기'));assert(!html.includes('VS'));assert(!html.includes('상대 기기'))
})
test('404/hidden and network failure are distinct, invalid category does not fetch, no options is readable',async()=>{
 const fail=status=>({model:async()=>{throw Object.assign(Error(),{status})}})
 const missing=await render(undefined,undefined,fail(404));assert(missing.includes('삭제·비공개'));assert(!missing.includes('다시 불러오기'))
 const network=await render(undefined,undefined,fail(503));assert(network.includes('다시 불러오기'))
 const invalid=await render({category:'pc',modelId:'31'},{},{model:()=>{throw Error('must not fetch')}});assert(invalid.includes('주소를 확인'))
 const empty=await render({category:'speaker',modelId:'31'},{},apiFor('speaker',[]));assert(empty.includes('공개된 제품 옵션이 없습니다'));assert(!empty.includes('다른 기기와 비교하기'))
})
test('catalog detail uses read-only exact endpoint; malicious links and malformed prices are suppressed',async()=>{
 const calls=[],api=catalog.createCatalogApi(async(url,options)=>{calls.push({url,options});return {data:model}})
 const signal=new AbortController().signal;await api.model('smartphone','31',signal)
 assert.equal(calls[0].url,'/api/catalog/smartphone/models/31');assert.equal(calls[0].options.signal,signal)
 assert.equal(helpers.safeDeviceLink('javascript:alert(1)'),null);assert.equal(helpers.safeDeviceLink('//evil.test'),null)
 assert.equal(helpers.detailPrice({...sku,reference_price:{amount_minor:'-1',currency:'KRW'}}),null)
 assert.equal(helpers.detailPrice({...sku,reference_price:{amount_minor:'1000',currency:'USD'}}),null)
})
test('example community device, news cards and hashtags use real IDs even with an old compare destination',async()=>{
 const device={category:'smartphone',model_id:'90000135',variant_id:'90000505',name:'Galaxy S26+',info_route:{path:'/compare',query:{variants:'90000505'}}}
 const destination=presentation.deviceInfoRoute(device)
 assert.deepEqual(destination,{path:'/products/smartphone/90000135',query:{variant:'90000505'}})
 const card=load('components/CommunityDeviceCard.vue',{'../utils/communityPresentation':presentation}).default
 const app=vue.createSSRApp(card,{device});app.component('router-link',{props:['to'],setup:(props,ctx)=>()=>vue.h('a',{href:props.to.path+'?'+new URLSearchParams(props.to.query)},ctx.slots.default?.())})
 const html=await renderToString(app);assert(html.includes('/products/smartphone/90000135'));assert(html.includes('90000505'));assert(!html.includes('/compare'))
 assert.deepEqual(presentation.deviceInfoRoute({category:'tablet',model_id:'12',sku_id:'13'}),{path:'/products/tablet/12',query:{sku:'13'}})
 assert.equal(presentation.deviceInfoRoute({category:'pc',model_id:'1'}),null)
 const editorial=fs.readFileSync(path.join(__dirname,'../src/views/EditorialView.vue'),'utf8')
 assert(!editorial.includes(':to="article.related_device.info_route"'));assert(editorial.includes('deviceInfoRoute(article.related_device)'))
 const news=fs.readFileSync(path.join(__dirname,'../src/views/NewsView.vue'),'utf8');assert(news.includes('CommunityDeviceCard'))
})
test('six category detail pages render without comparison placeholders; multiple options never show another SKU price',async()=>{
 for(const category of Object.keys(helpers.deviceCategories)){
  const html=await render({category,modelId:'31'},category==='smartphone'?{variant:sku.sku_id}:{sku:sku.sku_id},apiFor(category))
  assert(html.includes(helpers.deviceCategories[category]));assert(html.includes('기기와 비교하기'));assert(!html.includes('VS'))
 }
 const html=await render({category:'tablet',modelId:'31'},{},apiFor('tablet',[sku,{...sku,sku_id:'2'}]))
 assert(html.includes('옵션을 선택해 주세요'));assert(!html.includes('123,000원'));assert(!html.includes('다른 기기와 비교하기'))
})
test('option buttons reuse closest real SKU selection, preserve compatible dimensions and disclose cross changes',()=>{
 const a={...sku,sku_id:'1',storage_gb:256,color:'검정'},b={...a,sku_id:'2',storage_gb:512},c={...a,sku_id:'3',storage_gb:1024,color:'파랑'}
 const options=[a,b,c],groups=optionHelpers.detailOptionGroups('smartphone',options)
 const compatible=optionHelpers.planDetailOption(options,groups,a,{},'storage_gb',512)
 assert.equal(compatible.sku.sku_id,'2');assert.equal(compatible.sku.color,'검정');assert.equal(compatible.notice,'')
 const cross=optionHelpers.planDetailOption(options,groups,a,{},'color','파랑')
 assert.equal(cross.sku.sku_id,'3');assert(cross.notice.includes('저장 용량'))
 assert.equal(optionHelpers.planDetailOption(options,groups,a,{},'storage_gb',999),null)
})
test('model-only option selection stays partial until a real unique configuration is chosen',()=>{
 const options=[{...sku,sku_id:'1',color:'검정'},{...sku,sku_id:'2',color:'파랑'},{...sku,sku_id:'3',storage_gb:512,color:'파랑'}]
 const groups=optionHelpers.detailOptionGroups('smartphone',options)
 const partial=optionHelpers.planDetailOption(options,groups,null,{},'storage_gb',256)
 assert.equal(partial.sku,null);assert.equal(optionHelpers.matchingDetailSkus(options,partial.pending).length,2)
 const exact=optionHelpers.planDetailOption(options,groups,null,partial.pending,'color','파랑')
 assert.equal(exact.sku.sku_id,'2')
 assert.equal(optionHelpers.planDetailOption(options,groups,null,{storage_gb:512},'color','검정'),null)
})
test('visual specs use category icons and omit unsupported category fields and fabricated data',()=>{
 const rows=helpers.deviceSpecRows('smartphone',model,sku),visual=helpers.detailVisualSpecs('smartphone',rows)
 assert(visual.some(item=>item.icon==='mdi-cellphone'));assert(visual.some(item=>item.value==='확인된 칩'))
 assert(!visual.some(item=>item.key==='battery_mah'))
 for(const category of ['tablet','laptop','smartwatch','earbuds','speaker']){
  const groups=optionHelpers.detailOptionGroups(category,[sku]);assert(groups.every(group=>group.values.length))
  const items=helpers.detailVisualSpecs(category,helpers.deviceSpecRows(category,model,sku))
  assert(!items.some(item=>item.key==='main_camera_mp'||item.key==='supports_5g'))
 }
})
test('centered layout has icon-value-caption hierarchy, collapsed details and no comparison-only controls',async()=>{
 const html=await render()
 assert(html.includes('detail-product-column'));assert(html.includes('visual-spec-block'));assert(html.includes('spec-icon-holder'));assert(html.includes('spec-headline-val'))
 assert(html.includes('variant-pill-btn'));assert(html.includes('aria-pressed="true"'));assert(html.includes('aria-expanded="false"'));assert(html.includes('aria-controls="device-detailed-specs"'))
 for(const text of ['차이 있는 항목만 보기','기기 1 선택','기기 2 선택','cols-2','cols-3','comparison-table'])assert(!html.includes(text))
})
test('option change navigates with exact SKU and refreshed selection updates comparison target without hiding the product',async()=>{
 const options=[sku,{...sku,sku_id:'90000506',storage_gb:512}]
 const route={params:{category:'smartphone',modelId:'31'},query:{variant:sku.sku_id},path:'/products/smartphone/31'},moves=[]
 let watcher,initial
 const mockedVue={...vue,watch(source,fn){watcher=()=>fn(source(),undefined,()=>{});initial=watcher();return ()=>{}}}
 const view=load('views/DeviceDetailView.vue',{'vue':mockedVue,'vue-router':{useRoute:()=>route,useRouter:()=>({replace:value=>moves.push(value)})},'../api/catalog':{createCatalogApi:()=>apiFor('smartphone',options)},'../api/client':{request:()=>{}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':stub},false).default
 const scope=vue.effectScope(),state=scope.run(()=>view.setup({}, {expose(){}}))
 await initial
 state.chooseDimension('storage_gb',512)
 assert.deepEqual(moves[0],{path:route.path,query:{variant:'90000506'}})
 route.query=moves[0].query;const pending=watcher();assert.equal(state.loading.value,false);assert.equal(state.selecting.value,true);assert(state.model.value)
 await pending;assert.equal(state.sku.value.sku_id,'90000506');assert.equal(state.compareRoute.value.query.variants,'90000506');assert.equal(state.selecting.value,false)
 scope.stop()
})
