const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {parse,compileScript,compileStyle}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),vue=require('vue'),{renderToString}=require('@vue/server-renderer')
function load(file,mocks={},inline=true){
 const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8')
 const script=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'detail-test',inlineTemplate:inline}).content:source
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
 const module={exports:{}}
 const resolve=name=>{
  if(mocks[name])return mocks[name]
  if(name==='../composables/useRecentDevices')return recentHistory
  if(name==='../components/product/RecentDevices.vue')return load('components/product/RecentDevices.vue',{'../../composables/useRecentDevices':recentHistory})
  if(name==='../components/product/BookmarkIcon.vue')return load('components/product/BookmarkIcon.vue')
  if(name==='../composables/useCatalogStore.js')return savedCatalog
  if(name==='../api/unifiedCatalog.js')return unifiedCatalog
  if(name.startsWith('.') && /\.(?:js|json)$/.test(name)){
   const target=path.posix.join(path.posix.dirname(file),name)
   return name.endsWith('.json')?require(path.resolve(__dirname,'../src',target)):load(target)
  }
  return name==='../components/common/ReviewMediaShelf.vue'?{default:{render:()=>null}}:name==='../components/DeviceOptions.vue'||name==='../components/DeviceConfigurationCards.vue'?load('components/'+name.split('/').at(-1),{'../utils/deviceDetailOptions':optionHelpers,'../utils/deviceDetail':helpers,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}}):name==='../components/DeviceSpecsModal.vue'?load('components/DeviceSpecsModal.vue'):require(name)
 }
 new Function('require','module','exports',code)(resolve,module,module.exports)
 return module.exports
}
const helpers=load('utils/deviceDetail.js'),priceHelpers=load('utils/priceDisplay.js'),catalog=load('api/catalog.js')
const unifiedCatalog=load('api/unifiedCatalog.js')
const loadSavedCatalog=()=>load('composables/useCatalogStore.js')
let savedCatalog=loadSavedCatalog()
const presentation=load('utils/communityPresentation.js')
const loadRecentHistory=()=>load('composables/useRecentDevices.js',{'../utils/communityPresentation':presentation,'../utils/deviceDetail':helpers})
let recentHistory=loadRecentHistory()
const comparison=load('utils/catalogComparison.js')
const optionHelpers=load('utils/deviceDetailOptions.js',{'./catalogComparison':comparison,'./deviceDetail':helpers})
const stub={__esModule:true,default:{render:()=>null}}
const trendStub={__esModule:true,default:{props:{category:{},variantId:{},modelId:{},skuId:{},alwaysOpen:Boolean},setup:props=>()=>vue.h('div',{'data-chart':props.alwaysOpen?'open':'closed','data-category':props.category,'data-model':props.modelId,'data-variant':props.variantId,'data-sku':props.skuId})}}
const model={model_id:'31',category:'smartphone',brand:'삼성',model_name:'<script>기기</script>',specifications:{chipset:'확인된 칩',screen_inches:6.2,details:{ois:false}},image_url:'https://example.com/image.png'}
const sku={sku_id:'90000505',model_id:'31',storage_gb:256,color:'파랑',reference_price:{amount_minor:'123000',currency:'KRW',scope:'capacity_common',observed_at:'2026-11-24T00:00:00Z'}}
function apiFor(category='smartphone',options=[sku]){return {model:async()=>({data:{...model,category}}),skus:async()=>options}}
const historyStorageKey='kikirowum:recent-devices:v1'
function mockHistoryStorage(t,initial={}){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window')
 const previousModule=recentHistory
 const values=new Map(Object.entries(initial))
 Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{
  getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key),
 }}})
 recentHistory=loadRecentHistory()
 t.after(()=>{
  recentHistory=previousModule
  if(previous)Object.defineProperty(globalThis,'window',previous)
  else delete globalThis.window
 })
 return values
}
async function renderCatalog(router,theme){
 const view=load('views/CatalogView.vue',{
  '../api/unifiedCatalog.js':{fetchUnifiedCatalog:async()=>[],filterUnifiedProducts:()=>[]},
  '../composables/useHomeTheme.js':{useHomeTheme:()=>({current:theme})},
  '../composables/useCatalogStore.js':{useSavedStore:()=>({count:0,has:()=>false})},
  '../components/product/ProductCard.vue':stub,
  '../components/common/EmptyState.vue':stub,
  '../styles/home-theme.css':{},
 }).default
 return renderToString(vue.createSSRApp(view).use(router))
}
async function render(params={category:'smartphone',modelId:'31'},query={variant:'90000505'},api=apiFor(),newsComponent=stub,linkRouter){
 const mockedVue={...vue,watch(source,fn){if(typeof source!=='function')return vue.watch(source,fn);const task=fn(source(),undefined,()=>{});vue.onServerPrefetch(()=>task);return ()=>{}}}
 const view=load('views/DeviceDetailView.vue',{'vue':mockedVue,'vue-router':{useRoute:()=>({params,query,path:'/products/'+params.category+'/'+params.modelId}),useRouter:()=>({replace:async()=>{}})},'../api/catalog':{createCatalogApi:()=>api},'../api/client':{request:()=>{}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':trendStub,'../components/DeviceRelatedNews.vue':newsComponent}).default
 const app=vue.createSSRApp(view);app.component('v-icon',{render:()=>vue.h('i',{'aria-hidden':'true'})})
 if(linkRouter)app.use(linkRouter)
 else app.component('router-link',{setup:(_,ctx)=>()=>vue.h('a',ctx.attrs,ctx.slots.default?.())})
 return renderToString(app)
}
test('detail breadcrumbs resolve to the full catalog and the exact category filter',async()=>{
 const {createRouter,createMemoryHistory}=require('vue-router')
 const router=createRouter({history:createMemoryHistory(),routes:[
  {path:'/products',component:stub.default},{path:'/products/:category/:modelId',component:stub.default},{path:'/compare',component:stub.default},
 ]})
 for(const [category,label] of Object.entries(helpers.deviceCategories)){
  await router.push('/products/'+category+'/31')
  const html=await render({category,modelId:'31'},{},apiFor(category),stub,router)
  const breadcrumb=html.match(/<nav class="detail-breadcrumb"[^>]*>([\s\S]*?)<\/nav>/)[1]
  const links=[...breadcrumb.matchAll(/href="([^"]+)"[^>]*>([^<]+)<\/a>/g)]
  assert.deepEqual(links.map(([,href,name])=>[href,name]),[['/products','전체 기기'],['/products?category='+category,label]])
  await router.push(links[1][1]);assert.equal(router.currentRoute.value.query.category,category)
  await router.push(links[0][1]);assert.deepEqual(router.currentRoute.value.query,{})
 }
})
test('route validates IDs and namespaces without coercing arrays, zero or unsupported categories',()=>{
 assert.deepEqual(helpers.detailSelection({category:'smartphone',modelId:'31'},{variant:'90000505'}),{category:'smartphone',modelId:'31',skuId:'90000505'})
 for(const [params,query] of [[{category:'pc',modelId:'31'},{}],[{category:'speaker',modelId:'0'},{}],[{category:'tablet',modelId:'31'},{sku:['1','2']}],[{category:'smartphone',modelId:'31'},{sku:'1'}],[{category:'tablet',modelId:'9223372036854775808'},{}]])assert.throws(()=>helpers.detailSelection(params,query),{code:'INVALID_DEVICE'})
})
test('all category headers show only the model and valid calendar release date, preserving option controls',async()=>{
 for(const category of Object.keys(helpers.deviceCategories)){
  const api={...apiFor(category),model:async()=>({data:{...model,category,released_on:'2026-10-23',model_number:'A3720'}})}
  const html=await render({category,modelId:'31'},category==='smartphone'?{variant:sku.sku_id}:{sku:sku.sku_id},api)
  const header=html.match(/<header class="product-topline">([\s\S]*?)<\/header>/)[1]
  assert(header.includes('<h2 id="device-title"'));assert(header.includes('&lt;script&gt;기기&lt;/script&gt;'))
  assert.equal((header.match(/출시일 2026년 10월 23일/g)||[]).length,1)
  for(const duplicate of ['삼성',helpers.deviceCategories[category],'A3720','256GB','파랑'])assert(!header.includes(duplicate))
  assert(html.includes('variant-pill-btn'));assert(html.includes('aria-pressed="true"'))
 }
 for(const [released_on,expected] of [['2024-02-29','2024년 2월 29일'],['2000-02-29','2000년 2월 29일'],['2026-01-01','2026년 1월 1일'],[null,null],['',null],['invalid',null],['2026-02-29',null],['1900-02-29',null],['2026-04-31',null],['2026-13-01',null],['2026-00-01',null],['2026-01-00',null],['0000-01-01',null]]){
  const api={...apiFor(),model:async()=>({data:{...model,released_on}})}
  const html=await render(undefined,undefined,api)
  if(expected)assert(html.includes(`출시일 ${expected}`))
  else assert(!html.includes('class="release-caption"'))
 }
})
test('detail favorites share catalog identity and profile data across options, navigation and reload', async t => {
 const stored = mockHistoryStorage(t)
 const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
 const previousCatalog = savedCatalog
 Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:window.localStorage })
 savedCatalog = loadSavedCatalog()
 const store = savedCatalog.useSavedStore()
 const scope = vue.effectScope()
 t.after(() => {
  scope.stop()
  savedCatalog = previousCatalog
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage)
  else delete globalThis.localStorage
 })
 const second = { ...sku, sku_id:'90000506', storage_gb:512 }
 const route = vue.reactive({ params:{category:'smartphone',modelId:'31'}, query:{variant:sku.sku_id} })
 const api = {
  model: async (category, id) => ({ data:{ ...model, category, model_id:id, model_name:id === '31' ? model.model_name : 'Other device' } }),
  skus: async (_, id) => [sku, second].map(option => ({ ...option, model_id:id })),
 }
 const view = load('views/DeviceDetailView.vue', {
  'vue-router':{useRoute:()=>route,useRouter:()=>({ replace(){} })},
  '../api/catalog':{createCatalogApi:()=>api}, '../api/client':{},
  '../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,
  '../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,
  '../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':trendStub,
  '../components/DeviceRelatedNews.vue':stub,
 }, false).default
 const state = scope.run(() => view.setup({}, { expose(){} }))
 const settle = () => new Promise(resolve => setImmediate(resolve))
 const profile = load('components/profile/SavedDevicesSection.vue', {
  '../../composables/useCatalogStore.js':savedCatalog,
  '../common/PriceTrendChart.vue':trendStub,
 }).default
 const renderProfile = () => {
  const app = vue.createSSRApp(profile)
  app.component('router-link', { render:()=>vue.h('a') })
  return renderToString(app)
 }
 const [phone] = unifiedCatalog.mapSmartphoneGroups([{
  smartphone_id:'31', variant_id:sku.sku_id, brand_name:model.brand, model_name:model.model_name,
 }])
 await settle()
 store.toggle({ slug:phone.slug, name:phone.name })
 assert.equal(state.isSaved.value, true)
 assert.match(await render(), /class="detail-save-button" aria-pressed="true"[^>]+title="찜 해제"[^>]*><svg width="15" height="15"[^>]*fill="currentColor"[^>]*><path d="m19 21-7-4/)
 route.query.variant = second.sku_id
 await settle()
 assert.equal(state.isSaved.value, true)
 state.toggleSaved()
 assert.equal(store.has(phone.slug), false)
 assert.match(await renderProfile(), /class="saved-empty"/)
 state.toggleSaved()
 assert.equal(store.items[0].variantId, second.sku_id)
 assert.equal(store.items[0].compareRoute.query.variants, second.sku_id)
 assert.match(await renderProfile(), /data-variant="90000506"/)
 assert.equal(loadSavedCatalog().useSavedStore().has(phone.slug), true)

 route.params.modelId = '32'
 await settle()
 assert.equal(state.isSaved.value, false)
 route.params = { category:'laptop', modelId:'31' }
 route.query = { sku:sku.sku_id }
 await settle()
 const laptopCategory = unifiedCatalog.CATEGORY_DEFINITIONS.find(item => item.slug === 'laptop')
 const laptop = unifiedCatalog.mapCatalogModel(laptopCategory, model)
 state.toggleSaved()
 assert.equal(store.has(laptop.slug), true)
 route.query.sku = second.sku_id
 await settle()
 assert.equal(state.isSaved.value, true)
 assert.match(await renderProfile(), /data-category="laptop" data-model="31"/)
 assert.equal(JSON.parse(stored.get('gikiroum:saved')).length, 2)
 store.remove(laptop.slug)
 assert.equal(state.isSaved.value, false)
 assert.equal(loadSavedCatalog().useSavedStore().has(laptop.slug), false)
})
test('laptop detail keeps the product image above spacious option chips and preserves exact configuration selection',async()=>{
 const params={category:'laptop',modelId:'31'}
 const laptop={...model,category:'laptop'}
 const option={...sku,ram_gb:16,connectivity:'wifi',options:{cpu:'Intel Core Ultra 5 225H',gpu:'Intel Arc Graphics',storage_type:'SSD',display:'17.0형 WQXGA (2560×1600) IPS'}}
 const api=options=>({model:async()=>({data:laptop}),skus:async()=>options})
 const single=await render(params,{},api([option]))
 const optionsStart=single.indexOf('variant-options-grid--laptop')
 assert(optionsStart>single.indexOf('product-visual-pedestal'))
 const grid=single.slice(optionsStart,single.indexOf('</section>',optionsStart))
 assert(grid.includes('--option-columns:2'))
 for(const value of ['Intel Core Ultra 5 225H','17.0형 WQXGA (2560 × 1600) IPS','16GB','256GB','SSD','Wi-Fi','파랑'])assert(grid.includes(value))
 assert(grid.includes('color-swatch-dot'))
 assert(!single.includes('configuration-picker'))
 const options=[option,{...option,sku_id:'90000506',connectivity:'lte'}]
 const unselected=await render(params,{},api(options))
 assert(!unselected.includes('configuration-picker'))
 assert.match(unselected,/<span class="variant-option-value">Wi-Fi<\/span>/)
 const groups=optionHelpers.detailOptionGroups('laptop',options)
 assert.deepEqual(groups.find(group=>group.key==='connectivity').values,['wifi','lte'])
 assert.equal(optionHelpers.planDetailOption(options,groups,null,{},'connectivity','wifi').sku,option)
 const selected=await render(params,{sku:options[1].sku_id},api(options))
 assert.match(selected,/aria-pressed="true"[^>]*>[^]*?<span class="variant-option-value">LTE<\/span>/)
 assert(selected.includes('aria-pressed="true"'))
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
test('tablet chip summaries separate core counts while the specification table retains the complete value',async()=>{
 const chipset='Apple M4 칩 (9코어 또는 10코어 CPU, 10코어 GPU)'
 const tablet={...model,category:'tablet',specifications:{chipset}}
 const api={model:async()=>({data:tablet}),skus:async()=>[sku]}
 const html=await render({category:'tablet',modelId:'31'},{sku:sku.sku_id},api)
 assert.match(html,/<strong class="spec-headline-val">Apple M4 칩<\/strong>/)
 const details=html.match(/<dl class="spec-chip-details">([\s\S]*?)<\/dl>/)?.[1]
 assert(details?.includes('<dt>CPU</dt><dd>9코어 또는 10코어</dd>'))
 assert(details.includes('<dt>GPU</dt><dd>10코어</dd>'))
 assert(html.includes(`<dt>칩셋</dt><dd>${chipset}</dd>`))
})
test('smartwatch summaries show OS requirements and original sensor items across models',async()=>{
 const sensors=['광학 심박','전기 심박','온도 (피부, 주변)']
 for(const [modelId,compatibleOs,headline,requirements] of [
  ['3',['Android 11 이상 (Google 모바일 서비스 지원, RAM 1.5GB 이상)'],'Android 11 이상',['Google 모바일 서비스 지원','RAM 1.5GB 이상']],
  ['22',['iOS'],'iOS',[]],
  ['81',['Wear OS Powered by Samsung','Android'],'Wear OS Powered by Samsung',['Android']],
 ]){
  const watch={...model,category:'smartwatch',model_id:modelId,specifications:{compatible_os:compatibleOs,sensors}}
  const option={...sku,model_id:modelId}
  const api={model:async()=>({data:watch}),skus:async()=>[option]}
  const html=await render({category:'smartwatch',modelId},{},api)
  assert(html.includes(`<dt>호환 운영체제</dt><dd>${compatibleOs.join(', ')}</dd>`))
  assert(html.includes(`<dt>센서</dt><dd>${sensors.join(', ')}</dd>`))
  assert(html.includes(`<strong class="spec-headline-val">${headline}</strong>`))
  const osList=html.match(/<ul class="spec-detail-list">([\s\S]*?)<\/ul>/)?.[1] || ''
  assert.deepEqual([...osList.matchAll(/<li>([^<]+)<\/li>/g)].map(match=>match[1]),requirements)
  const list=html.match(/<ul class="spec-detail-list spec-detail-list--sensors">([\s\S]*?)<\/ul>/)?.[1]
  assert.deepEqual([...(list||'').matchAll(/<li>([^<]+)<\/li>/g)].map(match=>match[1]),sensors)
 }
})
test('two-column layout has icon-value-caption hierarchy, specification dialog and no comparison-only controls',async()=>{
 const html=await render()
 assert.match(html,/<header class="detail-page-heading"><h1>기기 상세 정보<\/h1><\/header>/)
 assert(html.includes('detail-layout'));assert(html.includes('detail-insights'));assert(html.includes('data-chart="open"'));assert(html.includes('data-variant="90000505"'));assert(html.indexOf('detail-insights')<html.indexOf('detail-specifications'));assert(html.includes('detail-product-column'));assert(html.includes('visual-spec-block'));assert(html.includes('spec-icon-holder'));assert(html.includes('spec-headline-val'))
 assert.equal((html.match(/다른 기기와 비교하기/g)||[]).length,1);assert(html.indexOf('detail-insights')<html.indexOf('hero-price-box'));assert(html.indexOf('hero-price-box')<html.indexOf('hero-change-btn'));assert(html.indexOf('hero-change-btn')<html.indexOf('data-chart'));assert(!html.includes('선택한 구성 ·'));assert(!html.includes('exact-options'));assert(html.includes('variant-pill-btn'));assert(html.includes('aria-pressed="true"'));assert(html.includes('aria-haspopup="dialog"'));assert(html.includes('aria-controls="device-detailed-specs"'));assert(!html.includes('detailed-panel'))
 for(const text of ['차이 있는 항목만 보기','기기 1 선택','기기 2 선택','cols-2','cols-3','comparison-table'])assert(!html.includes(text))
})

test('six category spec dialogs contain the selected configuration, specs and safe source links without opening inline',async()=>{
 for(const category of Object.keys(helpers.deviceCategories)){
  const selected={...sku,source:{url:'https://example.com/specs',verified_at:'2026-11-24'}}
  const html=await render({category,modelId:'31'},category==='smartphone'?{variant:sku.sku_id}:{sku:sku.sku_id},apiFor(category,[selected]))
  const dialog=html.match(/<dialog\b[^>]*>([\s\S]*?)<\/dialog>/)
  assert(dialog);assert(!/<dialog\b[^>]*\sopen(?:[\s=>])/.test(html))
  assert(html.includes('aria-labelledby="device-specs-title"'));assert(html.includes('aria-modal="true"'))
  assert(dialog[1].includes('256GB'));assert(dialog[1].includes('파랑'));assert(dialog[1].includes('90000505'))
  assert(dialog[1].includes('https://example.com/specs'));assert(dialog[1].includes('상세 사양표 닫기'))
  assert(html.includes('상세 사양표 보기'));assert(html.includes('개 항목)'))
 }
})

test('spec dialog locks and restores page styles, scroll and focus on close, backdrop and unmount',()=>{
 let unmount,shows=0,focuses=0
 const style=()=>{const values=new Map();return {getPropertyValue:key=>values.get(key)?.[0]||'',getPropertyPriority:key=>values.get(key)?.[1]||'',setProperty:(key,value,priority='')=>values.set(key,[value,priority]),removeProperty:key=>values.delete(key)}}
 const body={style:style()},root={style:style(),clientWidth:980},scrolls=[]
 body.style.setProperty('position','relative','important');root.style.setProperty('overflow','scroll')
 const previousDocument=global.document,previousWindow=global.window
 try{
  global.document={body,documentElement:root}
  global.window={scrollX:0,scrollY:640,innerWidth:1000,getComputedStyle:()=>({paddingRight:'8px'}),scrollTo:(...args)=>scrolls.push(args)}
  const component=load('components/DeviceSpecsModal.vue',{vue:{...vue,onBeforeUnmount:fn=>{unmount=fn}}},false).default
  const state=component.setup({modelName:'Test device'},{expose(){}})
  const dialog=vue.markRaw({open:false,showModal(){this.open=true;shows++},close(){this.open=false},getBoundingClientRect:()=>({left:20,right:300,top:20,bottom:400})})
  state.dialog.value=dialog;state.closeButton.value={focus:()=>focuses++}
  const trigger={isConnected:true,focus:()=>focuses++}
  state.open(trigger);state.open(trigger)
  assert.equal(shows,1);assert.equal(body.style.getPropertyValue('position'),'fixed');assert.equal(body.style.getPropertyValue('top'),'-640px');assert.equal(root.style.getPropertyValue('overflow'),'hidden')
  state.backdrop({target:{},clientX:0,clientY:0});assert(dialog.open)
  state.backdrop({target:dialog,clientX:100,clientY:100});assert(dialog.open)
  state.backdrop({target:dialog,clientX:0,clientY:0});assert(!dialog.open)
  assert.equal(body.style.getPropertyValue('position'),'relative');assert.equal(body.style.getPropertyPriority('position'),'important');assert.equal(body.style.getPropertyValue('top'),'');assert.equal(root.style.getPropertyValue('overflow'),'scroll');assert.deepEqual(scrolls,[[0,640]]);assert.equal(focuses,2)
  state.restore();assert.equal(scrolls.length,1)
  state.open(trigger);state.close();assert(!dialog.open);assert.equal(scrolls.length,2)
  state.open(trigger);unmount();assert(!dialog.open);assert.equal(scrolls.length,3);assert.equal(body.style.getPropertyValue('position'),'relative')
 }finally{global.document=previousDocument;global.window=previousWindow}
})
test('option change navigates with exact SKU and refreshed selection updates comparison target without hiding the product',async()=>{
 const options=[sku,{...sku,sku_id:'90000506',storage_gb:512}]
 const route={params:{category:'smartphone',modelId:'31'},query:{variant:sku.sku_id},path:'/products/smartphone/31'},moves=[]
 let watcher,initial
 const mockedVue={...vue,watch(source,fn){if(typeof source!=='function')return vue.watch(source,fn);watcher=()=>fn(source(),undefined,()=>{});initial=watcher();return ()=>{}}}
 const view=load('views/DeviceDetailView.vue',{'vue':mockedVue,'vue-router':{useRoute:()=>route,useRouter:()=>({replace:value=>moves.push(value)})},'../api/catalog':{createCatalogApi:()=>apiFor('smartphone',options)},'../api/client':{request:()=>{}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':trendStub,'../components/DeviceRelatedNews.vue':stub},false).default
 const scope=vue.effectScope(),state=scope.run(()=>view.setup({}, {expose(){}}))
 await initial
 state.chooseDimension('storage_gb',512)
 assert.deepEqual(moves[0],{path:route.path,query:{variant:'90000506'}})
 route.query=moves[0].query;const pending=watcher();assert.equal(state.loading.value,false);assert.equal(state.selecting.value,true);assert(state.model.value)
 assert.equal(state.price.value,null);await pending;assert.equal(state.sku.value.sku_id,'90000506');assert.equal(state.compareRoute.value.query.variants,'90000506');assert.equal(state.selecting.value,false)
 scope.stop()
})

test('MacBook configuration cards keep both real choices and the preview URL when switching SKUs',async()=>{
 const params={category:'laptop',modelId:'2'}
 const path='/products/laptop/2'
 const product={...model,category:'laptop',model_id:'2',model_name:'MacBook Air 13 (M5)'}
 const options=[
  {...sku,model_id:'2',sku_id:'3',color:'실버',ram_gb:16,storage_gb:512,options:{gpu:'Apple M5 8코어'}},
  {...sku,model_id:'2',sku_id:'4',color:'스타라이트',ram_gb:16,storage_gb:512,options:{gpu:'Apple M5 10코어'}},
 ]
 const api={model:async()=>({data:product}),skus:async()=>options}
 const route=vue.reactive({params,query:{preview:'configuration'},path})
 const moves=[]
 const view=load('views/DeviceDetailView.vue',{'vue-router':{useRoute:()=>route,useRouter:()=>({replace(target){moves.push(target);route.query=target.query}})},'../api/catalog':{createCatalogApi:()=>api},'../api/client':{request(){}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':trendStub,'../components/DeviceRelatedNews.vue':stub},false).default
 const scope=vue.effectScope()
 const state=scope.run(()=>view.setup({}, {expose(){}}))
 const settle=()=>new Promise(resolve=>setImmediate(resolve))
 try{
  await settle()
  assert.equal(state.sku.value,null)
  for(const selected of [null,'3','4','3']){
   if(selected){
    state.chooseExact(selected);await settle()
    assert.deepEqual(moves.at(-1),{path,query:{preview:'configuration',sku:selected},hash:'#configuration-preview'})
    assert.equal(state.sku.value.sku_id,selected)
    assert.equal(state.compareRoute.value.query.sku_id,selected)
   }
   const html=await render(params,route.query,api)
   const preview=html.match(/<section id="configuration-preview"[\s\S]*?<\/section>/)?.[0]
   assert(preview)
   assert.equal((preview.match(/<dt>메모리<\/dt><dd>16GB<\/dd>/g)||[]).length,1)
   assert.equal((preview.match(/<dt>저장 용량<\/dt><dd>512GB<\/dd>/g)||[]).length,1)
   assert(!html.includes('variant-option-value'))
   const cards=[...preview.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([\s\S]*?)<\/button>/g)]
   assert.equal(cards.length,2)
   for(const [index,label] of ['실버 · 8코어 GPU','스타라이트 · 10코어 GPU'].entries()){
    assert(cards[index][2].includes(label))
    assert.equal(cards[index][1],String(options[index].sku_id===selected))
    assert.equal(cards[index][2].includes('선택됨'),options[index].sku_id===selected)
   }
  }
  route.query={};await settle()
  state.chooseExact('4');await settle()
  assert.deepEqual(moves.at(-1),{path,query:{sku:'4'},hash:'#configuration-preview'})
  const normal=await render(params,route.query,api)
  assert(normal.includes('configuration-card'));assert(normal.includes('스타라이트 · 10코어 GPU'));assert(!normal.includes('variant-option-value'))
  const other=await render({category:'laptop',modelId:'31'},{preview:'configuration'},apiFor('laptop'))
  assert(!other.includes('configuration-preview'));assert(other.includes('variant-option-value'))
 }finally{scope.stop()}
})

test('configuration cards detect forced changes with three SKUs and keep independent options as chips',async()=>{
 const a={...sku,sku_id:'1',color:'파랑',storage_gb:256}
 const b={...a,sku_id:'2',storage_gb:512}
 const c={...a,sku_id:'3',color:'실버'}
 const d={...c,sku_id:'4',storage_gb:512}
 const params={category:'smartphone',modelId:'31'}
 for(const [items,expectsCards] of [[[a],false],[[a,b],false],[[a,b,c,d],false],[[a,b,c],true]]){
  const groups=optionHelpers.detailOptionGroups('smartphone',items)
  const data=optionHelpers.detailConfigurationCards(groups,items)
  assert.equal(Boolean(data),expectsCards)
  if(data)assert.deepEqual(data.choices.map(choice=>choice.id),['1','2','3'])
  const html=await render(params,{variant:items.at(-1).sku_id},apiFor('smartphone',items))
  assert.equal(html.includes('configuration-card-list'),expectsCards)
  assert.equal(html.includes('variant-option-value'),!expectsCards)
  assert(!html.includes('configuration-picker'))
 }
})

test('large configuration lists keep the selected SKU visible and can show all choices',()=>{
 const component=load('components/DeviceConfigurationCards.vue',{'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}},false).default
 const choices=Array.from({length:6},(_,index)=>({id:index+1,fields:[{key:'color',label:'색상',text:`색상 ${index+1}`}]}))
 const scope=vue.effectScope()
 try{
  const state=scope.run(()=>component.setup({choices,shared:[],selectedId:'6'},{expose(){},emit(){}}))
  assert.deepEqual(state.visibleChoices.value.map(choice=>choice.id),[1,2,3,6])
  state.expanded.value=true
  assert.deepEqual(state.visibleChoices.value.map(choice=>choice.id),[1,2,3,4,5,6])
  state.expanded.value=false
  assert.deepEqual(state.visibleChoices.value.map(choice=>choice.id),[1,2,3,6])
 }finally{scope.stop()}
})

test('transparent image bounds fit all visible pixels with padding, including faint edges and opaque originals',()=>{
 const width=20,height=20,data=new Uint8ClampedArray(width*height*4)
 for(let y=6;y<=12;y++)for(let x=5;x<=14;x++)data[(y*width+x)*4+3]=255
 data[(7*width+4)*4+3]=1
 const bounds=helpers.detailImageBounds({data,width,height})
 assert.deepEqual(bounds,{x:2,y:4,width:15,height:11})
 assert.equal(helpers.detailImageBounds({data:new Uint8ClampedArray(16),width:2,height:2}),null)
 assert.deepEqual(helpers.detailImageBounds({data:new Uint8ClampedArray(16).fill(255),width:2,height:2}),{x:0,y:0,width:2,height:2})
})

test('related news uses exact category/model relationships and source dates without substituting registration dates',()=>{
 const article=(id,modelId,category='smartphone',source_published_on='2026-01-01')=>({id,source_published_on,related_devices:[{category,model_id:modelId}]})
 const rows=[article('old','31'),article('new',31,'smartphone','2026-11-24'),article('wrong-model','32'),article('wrong-category','31','tablet'),{...article('undated','31','smartphone',null),published_at:'2099-01-01'},article('middle','31','smartphone','2026-10-01')]
 assert.deepEqual(helpers.relatedDeviceNews(rows,'smartphone','31').map(x=>x.id),['new'])
 assert.equal(helpers.relatedDeviceNews(rows,'speaker','31').length,0)
 assert.equal(rows[0].id,'old')
})

test('all six category chart bindings use the exact option namespace and model-only detail asks for selection',async()=>{
 for(const category of Object.keys(helpers.deviceCategories)){
  const html=await render({category,modelId:'31'},category==='smartphone'?{variant:sku.sku_id}:{sku:sku.sku_id},apiFor(category))
  assert(html.includes('data-chart="open"'));assert(html.includes('data-model="31"'));assert(html.includes(`data-${category==='smartphone'?'variant':'sku'}="${sku.sku_id}"`))
 }
 const html=await render({category:'tablet',modelId:'31'},{},apiFor('tablet',[sku,{...sku,sku_id:'2'}]))
 assert(html.includes('옵션을 선택하면 해당 구성의 가격 추이'));assert(!html.includes('data-chart='))
})

test('image fitting preserves the original URL, ignores stale loads and resets when the selected image changes',async()=>{
 let initial
 const mockVue={...vue,watch(source,fn,options){if(typeof source!=='function')return vue.watch(source,fn,options);initial=fn(source(),undefined,()=>{});return ()=>{}}}
 const imageSku={...sku,variant_image_url:'/images/first.png'}
 const view=load('views/DeviceDetailView.vue',{'vue':mockVue,'vue-router':{useRoute:()=>({params:{category:'smartphone',modelId:'31'},query:{variant:sku.sku_id}}),useRouter:()=>({replace(){}})},'../api/catalog':{createCatalogApi:()=>apiFor('smartphone',[imageSku])},'../api/client':{request(){}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':trendStub,'../components/DeviceRelatedNews.vue':stub},false).default
 const scope=vue.effectScope(),state=scope.run(()=>view.setup({},{expose(){}})),priorDocument=global.document
 try{
  await initial;await vue.nextTick()
  const data=new Uint8ClampedArray(20*20*4);for(let y=6;y<=12;y++)for(let x=5;x<=14;x++)data[(y*20+x)*4+3]=255
  global.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({width:20,height:20,data})})})}
  const event={currentTarget:{naturalWidth:20,naturalHeight:20,getAttribute:()=>'/images/stale.png'}}
  state.fitImage(event);assert.equal(state.imageFrame.value,null)
  event.currentTarget.getAttribute=()=>'/images/first.png';state.fitImage(event)
  assert.equal(state.image.value,'/images/first.png');assert.equal(state.imageFrame.value.viewBox,'3 4 14 11')
  state.imageFailed.value=true;state.sku.value={...imageSku,variant_image_url:'/images/second.png'};await vue.nextTick()
  assert.equal(state.imageFrame.value,null);assert.equal(state.imageFailed.value,false)
  global.document.createElement=()=>{throw new Error('Canvas unavailable')}
  event.currentTarget.getAttribute=()=>'/images/second.png';assert.doesNotThrow(()=>state.fitImage(event));assert.equal(state.imageFrame.value,null)
 }finally{global.document=priorDocument;scope.stop()}
})

test('news failure remains local while the device price, chart target and comparison link remain available',async()=>{
 const mockVue={...vue,watch(source,callback){const task=callback(source(),undefined,()=>{});vue.onServerPrefetch(()=>task)}}
 const editorial=load('utils/newsEditorial.js',{'../data/news-edition.json':[],'./deviceDetail':helpers})
 const news=load('components/DeviceRelatedNews.vue',{'vue':mockVue,'../api/admin':{fetchEditorial:async()=>{throw new Error('News offline')}},'../utils/deviceDetail':helpers,'../utils/newsEditorial':editorial,'./NewsArticleImage.vue':stub})
 const html=await render(undefined,undefined,undefined,news)
 assert(!html.includes('related-news-title'));assert(!html.includes('/news/guide-'));assert(html.includes('123,000원'));assert(html.includes('data-chart="open"'));assert(html.includes('다른 기기와 비교하기'));assert(html.includes('공식 뉴스룸')===false)
})

test('detail shows one model-matched news card with its own model photo and internal article link',async()=>{
 const mockVue={...vue,watch(source,callback){const task=callback(source(),undefined,()=>{});vue.onServerPrefetch(()=>task)}}
 const story=(id,modelId,date)=>({
  id,title:'기사 '+id,body:'공식 발표 내용',source_published_on:date,
  related_devices:[{category:'smartphone',model_id:modelId,image_url:'/images/linked-device.png'}],
 })
 const rows=[story('another-model','32','2026-11-30'),story('old','31','2026-02-12'),story('matched','31','2026-09-09')]
 const editorial=load('utils/newsEditorial.js',{'../data/news-edition.json':[]})
 const image={__esModule:true,default:{props:['article'],setup:props=>()=>vue.h('img',{'data-news-photo':props.article.photo?.url})}}
 const news=load('components/DeviceRelatedNews.vue',{
  'vue':mockVue,'../api/admin':{fetchEditorial:async()=>({data:rows})},
  '../utils/deviceDetail':helpers,'../utils/newsEditorial':editorial,'./NewsArticleImage.vue':image
 })
 const html=await render(undefined,undefined,undefined,news)
 assert(html.includes('related-news-title'))
 assert(html.includes('/news/matched'))
 assert(!html.includes('/news/another-model'))
 assert(!html.includes('/news/old'))
 assert(html.includes('data-news-photo="https://example.com/image.png"'))
})

test('detail request cancellation also protects recent history from stale loads, clearing during selection and unmount',async t=>{
 const stored=mockHistoryStorage(t)
 const calls=[],route=vue.reactive({params:{category:'smartphone',modelId:'31'},query:{variant:'1'},path:'/products/smartphone/31'})
 const options=[{...sku,sku_id:'1'},{...sku,sku_id:'2'},{...sku,sku_id:'3'}]
 const api={model:(category,id,signal)=>new Promise(resolve=>calls.push({signal,resolve})),skus:async()=>options}
 const view=load('views/DeviceDetailView.vue',{'vue-router':{useRoute:()=>route,useRouter:()=>({replace(){}})},'../api/catalog':{createCatalogApi:()=>api},'../api/client':{request(){}},'../utils/priceDisplay':priceHelpers,'../utils/deviceDetail':helpers,'../utils/deviceDetailOptions':optionHelpers,'../utils/catalogComparison':comparison,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'},'../components/common/MallLookupBar.vue':stub,'../components/common/PriceTrendChart.vue':trendStub,'../components/DeviceRelatedNews.vue':stub},false).default
 const scope=vue.effectScope(),state=scope.run(()=>view.setup({},{expose(){}}))
 t.after(()=>scope.stop())
 assert.equal(stored.has(historyStorageKey),false)
 route.query.variant='2';await vue.nextTick();assert(calls[0].signal.aborted)
 calls[1].resolve({data:model});await new Promise(resolve=>setImmediate(resolve));assert.equal(state.sku.value.sku_id,'2')
 calls[0].resolve({data:model});await new Promise(resolve=>setImmediate(resolve));assert.equal(state.sku.value.sku_id,'2')
 assert.deepEqual(JSON.parse(stored.get(historyStorageKey)).map(entry=>entry.optionId),['2'])
 route.query.variant='3';await vue.nextTick();state.recentHistory.clear()
 calls[2].resolve({data:model});await new Promise(resolve=>setImmediate(resolve));assert.equal(state.sku.value.sku_id,'3')
 assert.equal(stored.has(historyStorageKey),false)
 assert.deepEqual(state.recentHistory.devices.value,[])
 route.query.variant='9';await vue.nextTick()
 calls[3].resolve({data:model});await new Promise(resolve=>setImmediate(resolve));assert.match(state.error.value,/비공개/)
 assert.equal(stored.has(historyStorageKey),false)
 route.query={};await vue.nextTick()
 calls[4].resolve({data:model});await new Promise(resolve=>setImmediate(resolve));assert.equal(state.sku.value,null)
 assert.equal(stored.has(historyStorageKey),false)
 route.query.variant='1';await vue.nextTick();scope.stop();assert(calls[5].signal.aborted)
 calls[5].resolve({data:model});await new Promise(resolve=>setImmediate(resolve));assert.equal(state.sku.value,null)
 assert.equal(stored.has(historyStorageKey),false)
})

test('recent history separates exact options, promotes revisits and keeps five entries across reload and clear',t=>{
 const stored=mockHistoryStorage(t,{unrelated:'keep'})
 const history=recentHistory.useRecentDevices()
 for(let option=1;option<=7;option++)history.record(model,{...sku,sku_id:String(option)},null,history.beginVisit())
 assert.deepEqual(history.devices.value.map(entry=>entry.optionId),['7','6','5','4','3'])
 history.record(model,{...sku,sku_id:'4'},'/images/phone.png',history.beginVisit())
 const reloaded=loadRecentHistory().useRecentDevices()
 assert.deepEqual(reloaded.devices.value.map(entry=>entry.optionId),['4','7','6','5','3'])
 assert.equal(reloaded.devices.value[0].image,'/images/phone.png')
 reloaded.clear()
 assert.deepEqual(reloaded.devices.value,[])
 assert.deepEqual(loadRecentHistory().useRecentDevices().devices.value,[])
 assert.equal(stored.get('unrelated'),'keep')
})

test('unreadable storage and invalid history entries do not block history or device detail',async t=>{
 const stored=mockHistoryStorage(t,{[historyStorageKey]:'[bad JSON'})
 assert.deepEqual(recentHistory.useRecentDevices().devices.value,[])
 const valid={category:'smartphone',modelId:'31',optionId:'2',name:'Phone',optionLabel:'256GB',image:'javascript:alert(1)'}
 stored.set(historyStorageKey,JSON.stringify([null,{...valid,optionId:'0'},valid,valid,{...valid,category:'pc'}]))
 assert.deepEqual(loadRecentHistory().useRecentDevices().devices.value,[{category:'smartphone',modelId:'31',optionId:'2',name:'Phone',image:null}])
 Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage blocked')}})
 const history=recentHistory.useRecentDevices()
 history.record(model,sku,null,history.beginVisit())
 assert.equal(history.devices.value.length,1)
 assert.equal(recentHistory.useRecentDevices().devices.value.length,1)
 history.clear()
 assert.deepEqual(history.devices.value,[])
 const html=await render()
 assert.match(html,/123,000원/)
 assert.match(html,/다른 기기와 비교하기/)
})

test('detail and catalog render the same recent names and restore exact variant and SKU',async t=>{
 mockHistoryStorage(t)
 const history=recentHistory.useRecentDevices()
 history.record(model,sku,'/images/phone.png',history.beginVisit())
 history.record({...model,category:'earbuds',model_id:'121',model_name:'Galaxy Buds3 FE'},
  {...sku,sku_id:'145',model_id:'121',sku_code:'SM-R420NZKAKOO',color:'블랙'},null,history.beginVisit())
 const {createRouter,createMemoryHistory}=require('vue-router')
 const router=createRouter({history:createMemoryHistory(),routes:[
  {path:'/products',component:stub.default},{path:'/products/:category/:modelId',component:stub.default},{path:'/compare',component:stub.default},
 ]})
 await router.push('/products/smartphone/31?variant='+sku.sku_id)
 const html=await render(undefined,undefined,undefined,stub,router)
 const panel=html.match(/<aside class="recent-devices[^>]*>([\s\S]*?)<\/aside>/)[1]
 assert.match(panel,/<button type="button" aria-disabled="false">전체 지우기<\/button>/)
 assert.match(panel,/<img[^>]*\balt(?:="")?(?=\s|>)/)
 const links=[...panel.matchAll(/href="([^"]+)"/g)].map(([,url])=>url)
 assert.deepEqual(links,['/products/smartphone/31?variant=90000505','/products/earbuds/121?sku=145'])
 assert.match(panel,/title="Galaxy Buds3 FE"/)
 assert.match(panel,/<\/a><button type="button" class="recent-devices__remove" aria-label="Galaxy Buds3 FE 기록 삭제">×<\/button>/)
 assert.doesNotMatch(panel,/SM-R420|옵션 #|블랙/)
 for(const url of links){
  const {params,query}=router.resolve(url)
  const selection=helpers.detailSelection(params,query)
  const option={...sku,model_id:params.modelId,sku_id:query.variant||query.sku}
  const api={model:async()=>({data:{...model,category:params.category,model_id:params.modelId}}),skus:async()=>[option]}
  const result=await helpers.loadDeviceDetail(api,selection)
  assert.equal(result.sku.sku_id,query.variant||query.sku)
 }
 await router.push('/products')
 for(const theme of ['white','dark']){
  const catalog=await renderCatalog(router,theme)
  const catalogPanel=catalog.match(/<aside class="recent-devices recent-devices--catalog"[^>]*>([\s\S]*?)<\/aside>/)[1]
  assert(catalog.includes(`data-home-theme="${theme}"`))
  assert.deepEqual([...catalogPanel.matchAll(/href="([^"]+)"/g)].map(([,url])=>url),links)
 }
 history.clear()
 assert.match(await renderCatalog(router,'dark'),/최근 본 기기가 없습니다/)
})

test('removing a single exact option blocks its pending visit and preserves unrelated visits and reloads',t=>{
 const stored=mockHistoryStorage(t)
 const detail=recentHistory.useRecentDevices(),catalog=recentHistory.useRecentDevices()
 const recordOption=(id,store=detail,visit=store.beginVisit())=>store.record(model,{...sku,sku_id:id},null,visit)
 recordOption('1')
 recordOption('2')
 const pendingRemoved=detail.beginVisit(),pendingOther=detail.beginVisit()
 const removed=catalog.devices.value.find(entry=>entry.optionId==='2')
 catalog.remove(removed)
 recordOption('2',detail,pendingRemoved)
 recordOption('3',detail,pendingOther)
 assert.equal(detail.devices,catalog.devices)
 assert.deepEqual(JSON.parse(stored.get(historyStorageKey)).map(entry=>entry.optionId),['3','1'])
 assert.deepEqual(loadRecentHistory().useRecentDevices().devices.value.map(entry=>entry.optionId),['3','1'])
 recordOption('2')
 assert.deepEqual(catalog.devices.value.map(entry=>entry.optionId),['2','3','1'])
})

test('recent-device remove action keeps keyboard focus on an adjacent action or the panel heading',t=>{
 mockHistoryStorage(t)
 const history=recentHistory.useRecentDevices()
 history.record(model,sku,null,history.beginVisit())
 history.record(model,{...sku,sku_id:'2'},null,history.beginVisit())
 const component=load('components/product/RecentDevices.vue',{'../../composables/useRecentDevices':recentHistory},false).default
 const state=component.setup({placement:'detail'},{expose(){}})
 const focus=[],action={focus:()=>focus.push('action')}
 state.heading.value={focus:()=>focus.push('heading')}
 state.removeDevice(history.devices.value[0],{currentTarget:{parentElement:{nextElementSibling:{querySelector:()=>action}}}})
 state.removeDevice(history.devices.value[0],{currentTarget:{parentElement:{}}})
 assert.deepEqual(focus,['action','heading'])
 assert.deepEqual(history.devices.value,[])
})

test('recent-device fixed panel compiles locally scoped tray clearance and separate desktop breakpoints',()=>{
 const file='components/product/RecentDevices.vue'
 const {descriptor}=parse(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'))
 const {errors,code}=compileStyle({source:descriptor.styles[0].content,filename:file,id:'recent-test',scoped:true})
 assert.deepEqual(errors,[])
 assert.match(code,/\.recent-devices\[data-v-recent-test\]\s*\{[^}]*display: none;[^}]*position: fixed;/)
 assert.match(code,/body\.has-tray \.recent-devices\[data-v-recent-test\][^}]*var\(--compare-tray-height, 84px\)/)
 assert.match(code,/@media \(min-width: 1536px\) and \(min-height: 540px\)\s*\{\s*\.recent-devices--detail/)
 assert.match(code,/@media \(min-width: 1728px\) and \(min-height: 540px\)\s*\{\s*\.recent-devices--catalog/)
})

test('storage formatting preserves exact option values and RAM stays GB',()=>{
 const large={...sku,storage_gb:1024,ram_gb:12}
 const rows=helpers.deviceSpecRows('smartphone',model,large)
 assert.equal(rows.find(row=>row.key==='storage_gb').text,'1TB')
 assert.equal(rows.find(row=>row.key==='ram_gb').text,'12 GB')
 assert.equal(optionHelpers.optionText('storage_gb',256),'256GB')
 assert.equal(optionHelpers.optionText('storage_gb',2048),'2TB')
 assert.equal(optionHelpers.optionText('ram_gb',12),'12GB')
 assert.equal(large.storage_gb,1024);assert.equal(large.sku_id,sku.sku_id)
})

test('option display normalizes recognized spellings and leaves unrelated text intact',()=>{
 const cases=[
  ['connectivity','wifi','Wi-Fi'],['connectivity','WiFi','Wi-Fi'],['connectivity','wi-fi','Wi-Fi'],
  ['connectivity','gps','GPS'],['connectivity','bluetooth','Bluetooth'],['connectivity','bt','Bluetooth'],
  ['connectivity','lte','LTE'],['connectivity','5g','5G'],['connectivity','GPS + Cellular','GPS + Cellular'],
  ['ram_gb','16 GB','16GB'],['ram_gb','16gb','16GB'],['ram_gb','16GB','16GB'],['ram_gb','온보드','온보드'],
  ['storage_gb','512 GB','512GB'],['storage_gb','1 TB','1TB'],['storage_gb','구성별 상이','구성별 상이'],
  ['storage_type','ssd','SSD'],['storage_type','hdd','HDD'],['storage_type','NVMe SSD','NVMe SSD'],
  ['case_size_mm','42 mm','42mm'],['case_size_mm','44 MM','44mm'],['case_size_mm','42mm','42mm'],
  ['display','2560x1664','2560 × 1664'],['display','IPS 2560X1664','IPS 2560 × 1664'],
  ['gpu','Apple M5 10-core GPU','Apple M5 10코어 GPU'],['gpu','Intel Arc Graphics','Intel Arc Graphics'],
  ['cpu','Apple M5 (10코어 CPU / 10코어 GPU)','Apple M5 10코어 CPU'],
  ['cpu','Apple M5 10-core CPU','Apple M5 10-core CPU'],['color','wifi','wifi'],
 ]
 for(const [key,value,expected] of cases)assert.equal(optionHelpers.optionText(key,value),expected,`${key}: ${value}`)
})

test('combined Apple silicon text displays separate CPU and GPU values throughout laptop detail',async()=>{
 const option={...sku,options:{cpu:'Apple M5 (10코어 CPU / 10코어 GPU)',gpu:'Apple M5 10-core GPU'}}
 const html=await render({category:'laptop',modelId:'31'},{sku:option.sku_id},apiFor('laptop',[option]))
 assert.match(html,/<span class="variant-option-value">Apple M5 10코어 CPU<\/span>/)
 assert.match(html,/<span class="variant-option-value">Apple M5 10코어 GPU<\/span>/)
 assert.match(html,/<dt>프로세서<\/dt><dd>Apple M5 10코어 CPU<\/dd>/)
 assert.match(html,/<dt>그래픽<\/dt><dd>Apple M5 10코어 GPU<\/dd>/)
 assert(!html.includes(option.options.cpu));assert(!html.includes(option.options.gpu))
})

test('common option component keeps every category option and does not widen short groups just for having four choices',async()=>{
 const component=load('components/DeviceOptions.vue',{'../utils/deviceDetailOptions':optionHelpers,'../utils/deviceDetail':helpers,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}}).default
 for(const category of Object.keys(helpers.deviceCategories)){
  const options=['검정','파랑','흰색','실버'].map((color,index)=>({...sku,sku_id:String(index+1),color,ram_gb:8,connectivity:'wifi',options:{cpu:'A very long processor configuration with many cores',gpu:'GPU',display:'15인치',storage_type:'SSD',case_size_mm:44,case_material:'알루미늄',band:'스포츠',audio_configuration:'stereo'}}))
  const groups=optionHelpers.detailOptionGroups(category,options)
  const app=vue.createSSRApp(component,{category,modelName:'Test device',groups,sku:options[0],isActive:(key,value)=>comparison.skuValue(options[0],key)===value,plan:(key,value)=>optionHelpers.planDetailOption(options,groups,options[0],{},key,value)})
  const html=await renderToString(app)
  assert.equal(html.includes('variant-options-grid--adaptive'),category!=='smartphone')
  assert.equal(html.includes('variant-options-grid--compact'),category==='speaker')
  assert(html.includes('variant-chip-list--colors'))
  for(const group of groups)assert(html.includes(group.label))
  for(const color of ['검정','파랑','흰색','실버'])assert(html.includes(color))
  const wide=(html.match(/variant-selector-group--wide/g)||[]).length
  assert.equal(wide,0)
  assert(html.includes('aria-pressed="true"'));assert(html.includes('color-swatch-dot'))
 }
})

test('a smartwatch with one value in each option group uses a compact row and retains its selected chips',async()=>{
 const watchSku={...sku,connectivity:'gps',color:'로즈 골드',options:{case_size_mm:42,case_material:'알루미늄'}}
 const html=await render({category:'smartwatch',modelId:'31'},{},apiFor('smartwatch',[watchSku]))
 const grid=html.match(/class="variant-options-grid[^>]*variant-options-grid--watch[^>]*>[\s\S]*?<\/section>/)?.[0]
 assert(grid)
 assert(grid.includes('variant-options-grid--compact'))
 assert.deepEqual([...grid.matchAll(/class="variant-option-value">([^<]+)/g)].map(([,value])=>value),['42mm','GPS','알루미늄','로즈 골드'])
 assert.equal((grid.match(/aria-pressed="true"/g)||[]).length,4)
 assert(grid.includes('color-swatch-dot'))
})

test('color rows avoid orphan buttons when the labels fit in a more balanced arrangement',()=>{
 const colors=['블랙','실버','글래시어','버건디']
 assert.deepEqual(optionHelpers.colorOptionLayout(colors,420),{columns:4,starts:[]})
 assert.deepEqual(optionHelpers.colorOptionLayout(colors,270),{columns:2,starts:[2]})
 assert.deepEqual(optionHelpers.colorOptionLayout(['블랙'],90),{columns:1,starts:[]})
 assert.deepEqual(optionHelpers.colorOptionLayout(['짙은 메탈릭 브론즈 브라운','크림','블랙','글래시어'],150),{columns:1,starts:[]})
 assert.deepEqual(optionHelpers.colorOptionLayout(Array(7).fill('블랙'),275),{columns:3,starts:[3,5]})
})

test('option columns stay aligned across incomplete last rows and long fields without reordering groups',()=>{
 const short=index=>({key:'field'+index,label:'항목',values:['값']})
 const rows=(items,span='desktopSpan')=>{const result=[];let row=[],width=0;for(const item of items){if(width+item[span]>6){result.push(row);row=[];width=0}width+=item[span];row.push(item.key);if(width===6){result.push(row);row=[];width=0}}if(row.length)result.push(row);return result}
 const watch=['case_size_mm','connectivity','case_material','color'].map(key=>({key,values:['값']}))
 const watchLayout=optionHelpers.detailOptionLayout(watch)
 assert.deepEqual(rows(watchLayout).map(row=>row.length),[2,2])
 assert.deepEqual(watchLayout.map(group=>group.mobileSpan),[3,3,3,3])
 for(let count=2;count<=12;count++){
  const input=Array.from({length:count},(_,i)=>short(i)),layout=optionHelpers.detailOptionLayout(input)
  assert(layout.every(group=>group.desktopSpan===(count===3 || count>4?2:3)))
  assert(layout.every(group=>group.mobileSpan===3))
  assert.deepEqual(layout.map(group=>group.key),input.map(group=>group.key));assert(!Object.hasOwn(input[0],'desktopSpan'))
 }
 const long={key:'cpu',values:['A long processor configuration that requires a full width row']}
 const layout=optionHelpers.detailOptionLayout([...watch,long,...watch])
 assert.deepEqual(rows(layout).map(row=>row.length),[3,1,1,3,1]);assert.equal(layout[4].wide,true)
 assert.deepEqual(optionHelpers.detailOptionLayout([]),[])
 assert.equal(optionHelpers.detailOptionLayout([short(0)])[0].desktopSpan,6)
 // Eight laptop groups previously changed the final row from thirds to halves.
 const laptop=['cpu','gpu','ram_gb','storage_gb','storage_type','display','connectivity','color'].map(key=>({key,values:['값']}))
 assert.deepEqual(rows(optionHelpers.detailOptionLayout(laptop)).map(row=>row.length),[3,3,2])
 assert.equal(optionHelpers.detailOptionLayout(laptop)[6].desktopSpan,2)
 const longer=laptop.map(group=>group.key==='cpu'?{...group,values:['Intel Core Ultra 7 258V']}:group)
 const comfortable=optionHelpers.detailOptionLayout(longer)
 assert(comfortable.every(group=>group.desktopSpan===3))
 assert.deepEqual(rows(comfortable).map(row=>row.length),[2,2,2,2])
 // A lone trailing group remains on the first mobile column instead of stretching.
 assert.deepEqual(rows(optionHelpers.detailOptionLayout(laptop.slice(0,5)),'mobileSpan').map(row=>row.length),[2,2,1])
})

test('responsive option layout fits two or three rows at tablet/desktop widths and preserves every option',()=>{
 const input=['cpu','gpu','ram_gb','storage_gb','storage_type','display','connectivity','color'].map(key=>({key,label:key,values:[key==='cpu'?'Apple M5 (10코어 CPU / 10코어 GPU)':key==='display'?'15.3형 Liquid Retina IPS':'값']}))
 const snapshot=JSON.stringify(input)
 for(const width of [460,480,544,600,640]){
  const layout=optionHelpers.responsiveDetailOptionLayout(input,width)
  assert(layout.rows>=2 && layout.rows<=3)
  assert.deepEqual(layout.groups.map(group=>group.key),input.map(group=>group.key))
  assert(layout.groups.every((group,index)=>group.values===input[index].values))
 }
 assert.equal(optionHelpers.responsiveDetailOptionLayout(input,358).columns,2)
 assert.equal(optionHelpers.responsiveDetailOptionLayout(input,280).columns,1)
 const long=input.map(group=>group.key==='cpu'?{...group,values:['Intel Core Ultra 9 285HX / 24코어 고성능 프로세서 (실제 등록된 긴 구성 이름)']}:group)
 const layout=optionHelpers.responsiveDetailOptionLayout(long,480)
 assert.equal(layout.groups[0].span,2);assert(layout.rows<=3)
 for(let count=0;count<=8;count++)for(const width of [280,358,460,640]){
  const plan=optionHelpers.responsiveDetailOptionLayout(input.slice(0,count),width)
  assert(plan.columns>=1);assert(plan.groups.every(group=>group.span<=plan.columns))
  if(width>=460)assert(plan.rows<=3)
 }
 assert.equal(JSON.stringify(input),snapshot)
 assert.equal(optionHelpers.responsiveDetailOptionLayout(input.slice(0,2),640).rows,1)
})

test('option panel reacts to its own measured width and disconnects observation on unmount',()=>{
 const mounted=[],unmounted=[],previousObserver=global.ResizeObserver
 let notify,observed,disconnected=false
 global.ResizeObserver=class{constructor(callback){notify=callback}observe(target){observed=target}disconnect(){disconnected=true}}
 const scope=vue.effectScope()
 try{
  const component=load('components/DeviceOptions.vue',{'vue':{...vue,onMounted:fn=>mounted.push(fn),onBeforeUnmount:fn=>unmounted.push(fn)},'../utils/deviceDetailOptions':optionHelpers,'../utils/deviceDetail':helpers,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}},false).default
  const groups=optionHelpers.detailOptionGroups('laptop',[{
   ...sku, ram_gb:16, storage_gb:512, connectivity:'wifi', color:'실버',
   options:{cpu:'Apple M5 (10코어 CPU / 10코어 GPU)',gpu:'Apple M5 10-core GPU',storage_type:'SSD',display:'15.3형 Liquid Retina IPS'},
  }])
  const props=vue.reactive({category:'laptop',groups})
  const state=scope.run(()=>component.setup(props,{expose(){},emit(){}}))
  const panel={getBoundingClientRect:()=>({width:480})}
  state.optionsPanel.value=vue.markRaw(panel)
  mounted.forEach(fn=>fn());assert.equal(state.panelWidth.value,480);assert.equal(observed,panel)
  assert.equal(state.adaptiveLayout.value.rows,4)
  assert.deepEqual(state.layoutGroups.value.map(group=>[group.key,group.span]),[
   ['cpu',1],['gpu',1],['ram_gb',1],['storage_gb',1],['storage_type',1],['display',1],['connectivity',1],['color',1],
  ])
  notify([{contentRect:{width:640}}]);assert.equal(state.adaptiveLayout.value.columns,2)
  notify([{contentRect:{width:328}}]);assert.equal(state.adaptiveLayout.value.rows,4)
  notify([{contentRect:{width:280}}]);assert.equal(state.adaptiveLayout.value.columns,1)
  props.category='smartphone';assert.deepEqual(state.layoutGroups.value.map(group=>group.mobileSpan),optionHelpers.detailOptionLayout(groups).map(group=>group.mobileSpan))
  unmounted.forEach(fn=>fn());assert(disconnected)
 }finally{scope.stop();if(previousObserver===undefined)delete global.ResizeObserver;else global.ResizeObserver=previousObserver}
})

test('configuration choices show differences only and disambiguate visually identical specifications',()=>{
 const data=[{...sku,sku_id:'3',sku_code:'PRIVATE-CODE-A',color:'실버',ram_gb:16,options:{gpu:'8코어'}},{...sku,sku_id:'4',sku_code:'PRIVATE-CODE-B',color:'스타라이트',ram_gb:16,options:{gpu:'10코어'}}]
 const groups=optionHelpers.detailOptionGroups('laptop',data)
 const choices=optionHelpers.detailConfigurationChoices(groups,data)
 assert.deepEqual(choices[0].fields.map(field=>field.key),['gpu','color'])
 assert(choices.every(choice=>!choice.identifier && !choice.description.includes('PRIVATE-CODE')))
 assert.deepEqual(choices.map(choice=>choice.id),['3','4'])
 const duplicates=[data[0],{...data[0],sku_id:'8',sku_code:'DISTINCT-CODE'}]
 const same=optionHelpers.detailConfigurationChoices(optionHelpers.detailOptionGroups('laptop',duplicates),duplicates)
 assert(same.every(choice=>choice.fields.length===0));assert.notEqual(same[0].description,same[1].description)
 const noCodes=duplicates.map(row=>({...row,sku_code:null}))
 const fallback=optionHelpers.detailConfigurationChoices(optionHelpers.detailOptionGroups('laptop',noCodes),noCodes)
 assert.notEqual(fallback[0].description,fallback[1].description)
 assert.equal(optionHelpers.detailConfigurationChoices(groups,[data[0]])[0].fields.length,0)
})

test('exact configuration chooser remains available for visually identical SKUs',async()=>{
 const component=load('components/DeviceOptions.vue',{'../utils/deviceDetailOptions':optionHelpers,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}}).default
 const data=Array.from({length:5},(_,i)=>({...sku,sku_id:String(i+1),sku_code:'INTERNAL-'+i,color:i<2?'<script>test</script>':'색상'+i}))
 const groups=optionHelpers.detailOptionGroups('tablet',data)
 const props={category:'tablet',modelName:'실제 기기',groups,sku:null,remainingSkus:data,isActive:()=>false,plan:()=>({})}
 const html=await renderToString(vue.createSSRApp(component,props))
 assert.equal((html.match(/class="variant-pill-btn configuration-btn"/g)||[]).length,5)
 assert(!/<details[^>]*\sopen[\s>]/.test(html));assert(html.includes('INTERNAL-0'));assert(html.includes('INTERNAL-1'));assert(!html.includes('INTERNAL-2'))
 assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'))
 const selected=await renderToString(vue.createSSRApp(component,{...props,sku:data[1]}))
 assert(selected.includes('configuration-picker'));assert(selected.includes('선택됨'))
 assert.equal(optionHelpers.planDetailOption(data,groups,data[1],{},'color',data[1].color).sku,data[1])
 const busy=await renderToString(vue.createSSRApp(component,{...props,selecting:true}))
 assert.equal((busy.match(/class="variant-pill-btn configuration-btn" disabled/g)||[]).length,5)
})

test('a SKU without a selectable value stays reachable through the exact configuration chooser',()=>{
 const options=[{...sku,sku_id:'1',connectivity:null},{...sku,sku_id:'2',connectivity:'wifi'}]
 const groups=optionHelpers.detailOptionGroups('tablet',options)
 assert.equal(optionHelpers.detailConfigurationCards(groups,options),null)
 assert.deepEqual(optionHelpers.detailExactConfigurationChoices(groups,options).map(choice=>choice.id),['1','2'])
})

test('extracted option controls emit exact typed values and preserve loading disablement',async()=>{
 const component=load('components/DeviceOptions.vue',{'../utils/deviceDetailOptions':optionHelpers,'../utils/deviceDetail':helpers,'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}}).default
 const node=type=>({type,children:[],props:{}})
 const renderer=vue.createRenderer({
  createElement:node,createText:text=>({...node('#text'),text}),createComment:node,
  setText:(el,text)=>{el.text=text},setElementText:(el,text)=>{el.text=text},patchProp:(el,key,prev,next)=>{el.props[key]=next},
  insert(el,parent,anchor){if(el.parent){const old=el.parent.children;old.splice(old.indexOf(el),1)}const index=anchor?parent.children.indexOf(anchor):-1;parent.children.splice(index<0?parent.children.length:index,0,el);el.parent=parent},
  remove(el){el.parent?.children.splice(el.parent.children.indexOf(el),1)},parentNode:el=>el.parent,nextSibling:el=>el.parent?.children[el.parent.children.indexOf(el)+1],
 })
 const choices=[],exact=[],resets=[]
 const options=[{...sku,sku_id:'1'},{...sku,sku_id:'2',storage_gb:512}],groups=optionHelpers.detailOptionGroups('smartphone',options)
 const busy=vue.ref(false), remaining=vue.ref(options)
 const root=node('root'),app=renderer.createApp({setup:()=>()=>vue.h(component,{modelName:'Device',groups,sku:null,remainingSkus:remaining.value,hasPending:true,selecting:busy.value,isActive:()=>false,plan:(key,value)=>optionHelpers.planDetailOption(remaining.value,groups,null,{},key,value),onChoose:(...args)=>choices.push(args),onChooseExact:id=>exact.push(id),onReset:()=>resets.push(true)})})
 app.mount(root)
 const find=(el,predicate)=>[...(predicate(el)?[el]:[]),...el.children.flatMap(child=>find(child,predicate))]
 const buttons=()=>find(root,el=>el.type==='button')
 buttons()[1].props.onClick();assert.deepEqual(choices,[['storage_gb',512]])
 assert(!buttons().some(el=>String(el.props.class).includes('configuration-btn')))
 buttons().find(el=>el.props.class==='reset-options').props.onClick();assert.equal(resets.length,1)
 remaining.value=[...options,{...options[1],sku_id:'3'}];await vue.nextTick()
 const exactButton=buttons().filter(el=>String(el.props.class).includes('configuration-btn'))[2];exactButton.props.onClick();assert.deepEqual(exact,['3'])
 busy.value=true;await vue.nextTick();assert(buttons().filter(el=>String(el.props.class).includes('variant-pill-btn')).every(el=>el.props.disabled===true))
 app.unmount()

 const cards=load('components/DeviceConfigurationCards.vue',{'../utils/deviceImages':{getColorSwatchHex:()=> '#777'}}).default
 const cardChoices=options.map(option=>({id:option.sku_id,fields:[{key:'storage_gb',label:'저장 용량',text:`${option.storage_gb}GB`}]}))
 busy.value=false
 const cardApp=renderer.createApp({setup:()=>()=>vue.h(cards,{choices:cardChoices,shared:[],selectedId:'1',selecting:busy.value,onChoose:id=>exact.push(id)})})
 cardApp.mount(root)
 const cardButtons=()=>buttons().filter(el=>el.props.class==='configuration-card')
 assert.deepEqual(cardButtons().map(el=>el.props['aria-pressed']),[true,false])
 cardButtons()[1].props.onClick();assert.deepEqual(exact,['3','2'])
 busy.value=true;await vue.nextTick()
 cardButtons()[0].props.onClick();assert.deepEqual(exact,['3','2'])
 cardApp.unmount()
})
