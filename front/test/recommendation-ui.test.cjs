const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),vue=require('vue'),{renderToString}=require('@vue/server-renderer')
const root=path.resolve(__dirname,'../src')
function load(file,mocks={}){const source=fs.readFileSync(path.join(root,file),'utf8');const js=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'test-recommendation',inlineTemplate:true}).content:source;const code=transformSync(js,{configFile:false,babelrc:false,plugins:['@babel/plugin-transform-modules-commonjs']}).code;const module={exports:{}};new Function('require','module','exports',code)(name => mocks[name] || (name.endsWith('/constants/usages') ? load('constants/usages.js') : name.endsWith('/utils/recommendCategoryDetect') ? load('utils/recommendCategoryDetect.js') : require(name)),module,module.exports);return module.exports}
const api=load('api/recommendations.js',{'./client':{request:()=>{throw Error('Unexpected real request')}}})
const component=load('components/RecommendationResult.vue', { '../utils/deviceImages.js': { resolveDeviceImage: () => null } }).default
async function html(props){const app=vue.createSSRApp(component,props);for(const name of ['v-card','v-alert','router-link'])app.component(name,{setup:(_,ctx)=>()=>vue.h('div',ctx.attrs,ctx.slots.default?.())});return renderToString(app)}
const item={variant_id:'42',product:{model_name:'서버 제품',domestic_model_number:'MODEL-KR',storage_gb:256,ram_gb:null,color:'검정'},reasons:[{description:'서버가 검증한 추천 근거'}],price:{price_source:'official_launch',development_only:true,purchase_verified:false,budget_basis_krw:1000000,total_krw:null,warning:'서버 경고'}}
test('request contract preserves hard budget and soft brand without fixture bypass',()=>{const body=api.buildRecommendationRequest({budget:'1500000',usages:['video'],brands:['samsung']},3);assert.deepEqual(body,{expected_profile_version:3,hard:{budget_max_krw:1500000,usages:['video']},soft:{preferred_brands:['samsung']}});assert(!('include_test' in body));for(const budget of ['',0,-1,1.5,10000001])assert.throws(()=>api.buildRecommendationRequest({budget,usages:['video'],brands:[]},3));assert.throws(()=>api.buildRecommendationRequest({budget:1,usages:[],brands:[]},3))})
test('API wrapper uses profile GET and one recommendation POST, returns unchanged response',async()=>{const calls=[],response={data:{status:'recommend',items:[item]}};const client=api.createRecommendationApi(async(...args)=>{calls.push(args);return response});const signal=new AbortController().signal;await client.profile(signal);const body=api.buildRecommendationRequest({budget:1000000,usages:['video'],brands:[]},2);assert.equal(await client.recommend(body,signal),response);assert.deepEqual(calls,[['/api/profile',{signal}],['/api/recommendations',{method:'POST',body,signal}]])})
test('Mock response renders returned product, option, evidence and unknown RAM',async()=>{const s=await html({result:{status:'recommend',items:[item]}});for(const text of ['서버 제품','MODEL-KR','256GB','정보 없음','검정','서버가 검증한 추천 근거'])assert(s.includes(text))})
test('official launch and reference prices are explicitly non-purchasable development prices',async()=>{for(const source of ['official_launch','reference_sale']){const s=await html({result:{status:'recommend',items:[{...item,price:{...item.price,price_source:source}}]}});assert(s.includes('개발용'));assert(s.includes('실제 구매 가능 가격이 아닙니다'));assert(s.includes('서버 경고'));assert(s.includes('1,000,000원'));assert(!s.includes('수집 당시 참고 가격 · 배송비 포함'))}})
test('verified sale displays shipping-inclusive total; missing price never becomes zero',async()=>{let s=await html({result:{status:'recommend',items:[{...item,price:{price_source:'verified_sale',purchase_verified:true,total_krw:1200000}}]}});assert(s.includes('수집 당시 참고 가격 · 배송비 포함'));assert(s.includes('1,200,000원'));s=await html({result:{status:'recommend',items:[{...item,price:{price_source:null,total_krw:null}}]}});assert(s.includes('현재 판매가 정보 없음'));assert(!s.includes('>0원'))})
test('loading, error and no-match states are distinct and accessible',async()=>{assert((await html({loading:true})).includes('role="status"'));assert((await html({error:'서버 연결 오류'})).includes('role="alert"'));const s=await html({result:{status:'no_match',questions:['예산을 확인해 주세요.']}});assert(s.includes('추천 결과가 없어요'));assert(s.includes('예산을 확인해 주세요.'));assert(!s.includes('서버 제품'))})
test('clarify, keep and defer responses do not pretend to recommend products',async()=>{for(const status of ['clarify','keep','defer']){const s=await html({result:{status,items:[item],questions:['서버 질문']}});assert(s.includes('서버 질문'));assert(!s.includes('서버 제품'))}})
test('auth, profile conflict and server failures have separate user messages',()=>{assert.match(api.recommendationMessage({status:401}),/로그인/);assert.match(api.recommendationMessage({code:'PROFILE_INCOMPLETE'}),/프로필/);assert.match(api.recommendationMessage({code:'AI_TIMEOUT'}),/시간/);assert.match(api.recommendationMessage({code:'NETWORK_ERROR'}),/자동으로 다시 전송하지/);assert.match(api.recommendationMessage({status:503}),/완료하지 못/)} )

test('RecommendationResult renders skeleton loading layout and product spotlight showcase',async()=>{
  const skel=await html({loading:true})
  assert(skel.includes('result-skeleton-wrap'))
  assert(skel.includes('skeleton-result-card'))
  const rec=await html({result:{status:'recommend',items:[item]}})
  assert(rec.includes('product-stage-band'))
  assert(rec.includes('추천 01'))
  assert(rec.includes('spec-stat-grid'))
})

test('RecommendView renders 3-step guided wizard with budget presets, usage cards, and summary',async()=>{
  const appBtn=load('components/AppButton.vue').default
  const view=load('views/RecommendView.vue',{
    '../components/AppButton.vue':{__esModule:true,default:appBtn},
    '../components/PriorityRankerBar.vue':{__esModule:true,default:{render:()=>null}},
    '../components/RecommendationQuestions.vue':{__esModule:true,default:{render:()=>null}},
    '../components/RecommendationResult.vue':{__esModule:true,default:component},
    '../composables/useMemberApi':{useMemberApi:()=>async()=>({data:null})},
    'vue-router':{useRoute:()=>({query:{}})},
    '../api/recommendations':api,
    '../constants/categories':load('constants/categories.js')
  }).default
  const app=vue.createSSRApp(view)
  for(const name of ['v-card','v-alert','v-btn','v-icon','router-link','AppButton'])app.component(name,{setup:(_,ctx)=>()=>vue.h('div',ctx.attrs,ctx.slots.default?.())})
  app.component('RecommendationResult',component)
  const s=await renderToString(app)
  assert(s.includes('wizard-steps-nav'))
  assert(s.includes('예산 설정'))
  assert(s.includes('사용 목적'))
  assert(s.includes('선호 제조사 · 실행'))
  assert(s.includes('50만 원 이하'))
  assert(s.includes('id="recommend-budget"'))
  assert(s.includes('wizard-summary-box'))
})

test('upgrade request preserves owned identity, reasons, satisfaction and preferences',()=>{
 const f={budget:'1000000',usages:['work'],brands:['samsung'],deviceId:'42',reason:'공간 부족',intent:'moderate',satisfied:['display'],pains:['storage'],os:'android',priorities:['portability']};
 const b=api.buildRecommendationRequest(f,2);assert.equal(b.replacement_device_id,'42');assert.equal(b.upgrade_context.pain_points[0],'storage');assert.equal(b.soft.preferred_os,'android');assert.throws(()=>api.buildRecommendationRequest({...f,reason:''},2));assert.throws(()=>api.buildRecommendationRequest({...f,deviceId:'other'},2));
})
test('upgrade comparison renders actual difference and explicitly unavailable camera data',async()=>{
 const s=await html({ownedVariantId:'10',result:{status:'recommend',items:[{...item,comparison_with_owned:{comparable:true,fields:{storage_gb:{status:'verified_comparison',current:128,candidate:256,unit:'GB'},camera:{status:'insufficient_data',note:'카메라 비교 자료 부족'}},improvements:['저장 용량 증가'],tradeoffs:[],cautions:[]}}]}});
 assert(s.includes('128 → 256'));assert(s.includes('카메라 비교 자료 부족'));assert(s.includes('현재 기기와 비교'));
 assert(s.includes('/compare?variants=10%2C42'));
});
test('general recommendation renders contextual /compare handoff link with candidate variant_id',async()=>{
 const s=await html({result:{status:'recommend',items:[item,{...item,variant_id:'77'}]}});
 assert(s.includes('/compare?variants=42%2C77'));
});
test('router maps /upgrade to RecommendView rather than PlaceholderView',()=>{
 const routerSource=fs.readFileSync(path.join(root,'router/index.js'),'utf8');
 assert(routerSource.includes("['/recommend','/upgrade'].includes(path)?()=>import('../views/RecommendView.vue')"));
});
test('RecommendView adapts heading on /upgrade route',async()=>{
 const appBtn=load('components/AppButton.vue').default;
 const view=load('views/RecommendView.vue',{
  '../components/AppButton.vue':{__esModule:true,default:appBtn},
  '../components/PriorityRankerBar.vue':{__esModule:true,default:{render:()=>null}},
  '../components/RecommendationQuestions.vue':{__esModule:true,default:{render:()=>null}},
    '../components/RecommendationResult.vue':{__esModule:true,default:component},
  '../composables/useMemberApi':{useMemberApi:()=>async()=>({data:null})},
  'vue-router':{useRoute:()=>({path:'/upgrade',query:{}})},
  '../api/recommendations':api,
  '../constants/categories':load('constants/categories.js')
 }).default;
 const app=vue.createSSRApp(view);
 for(const name of ['v-card','v-alert','v-btn','v-icon','router-link','AppButton'])app.component(name,{setup:(_,ctx)=>()=>vue.h('div',ctx.attrs,ctx.slots.default?.())});
 app.component('RecommendationResult',component);
 const s=await renderToString(app);
 assert(s.includes('지금 스마트폰을 바꿀 때일까요?'));
});

test('changing color updates the comparison SKU without changing the selected configuration or price', async () => {
  const root = { children: [] }
  const renderer = vue.createRenderer({
    createElement: tag => ({ tag, children: [], props: {} }),
    createText: text => ({ text }), createComment: text => ({ text }),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text; node.children = [] },
    insert: (node, parent) => { node.parent = parent; parent.children.push(node) },
    remove: node => { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    parentNode: node => node.parent, nextSibling: () => null,
    patchProp: (node, key, _, value) => { node.props[key] = value }
  })
  const price = { price_source: 'danawa_reference', amount_krw: 337000, danawa_product_url: 'https://prod.danawa.com/info/?pcode=99' }
  const options = [{ variant_id: '42', color: '검정' }, { variant_id: '43', color: '파랑' }]
  const interactiveComponent = load('components/RecommendationResult.vue', { vue: { ...vue, Transition: (_, ctx) => ctx.slots.default?.() }, '../utils/deviceImages.js': { resolveDeviceImage: () => null } }).default
  const app = renderer.createApp(interactiveComponent, { result: { status: 'recommend', items: [
    { ...item, price, recommendation_score: 54.49, color_options: options },
    { ...item, variant_id: '77', product: { ...item.product, model_name: '다른 모델' } }
  ] } })
  for (const name of ['v-card', 'v-alert', 'router-link']) {
    app.component(name, { setup: (_, ctx) => () => vue.h('div', ctx.attrs, ctx.slots.default?.()) })
  }
  app.mount(root)
  const flatten = node => [node, ...(node.children || []).flatMap(flatten)]
  const nodes = () => flatten(root)
  const selects = nodes().filter(node => node.tag === 'select')
  assert.equal(selects.length, 1)
  selects[0].props.onChange({ target: { value: '43' } })
  await vue.nextTick()
  assert.equal(selects[0].props.value, '43')
  assert(nodes().some(node => node.props?.to?.includes('variants=43%2C77')))
  assert(nodes().some(node => node.props?.href === price.danawa_product_url))
  const texts = nodes().map(node => node.text).join(' ')
  for (const expected of ['256GB', '337,000원']) assert(texts.includes(expected))
})

test('RecommendView compiles cleanly with AI-recognized condition chips and one-click filter removal', () => {
  const source = fs.readFileSync(path.join(root, 'views/RecommendView.vue'), 'utf8')
  const compiled = compileScript(parse(source).descriptor, { id: 'test-rec-view', inlineTemplate: true }).content
  assert.ok(compiled.includes('recognizedConditionChips'))
  assert.ok(compiled.includes('removeConditionChip'))
  assert.ok(compiled.includes('resetOptionalConditions'))
  assert.ok(compiled.includes('noMatchRelaxActions'))
  assert.ok(compiled.includes('applyNoMatchRelaxAction'))
  assert.ok(compiled.includes('min_screen_inches'))
  assert.ok(compiled.includes('min_battery_wh'))
  assert.ok(compiled.includes('min_gpu_tier'))
  assert.ok(compiled.includes('required_codecs'))
  assert.ok(compiled.includes('conceded_axes'))
  assert.ok(compiled.includes('previous_draft'))
  assert.ok(compiled.includes('자연어에서 추출된 맞춤 필터'))
})

test('PcBuilderView compiles cleanly with NL condition chips and budget_unlimited sync', () => {
  const source = fs.readFileSync(path.join(root, 'views/PcBuilderView.vue'), 'utf8')
  const compiled = compileScript(parse(source).descriptor, { id: 'test-pc-view', inlineTemplate: true }).content
  assert.ok(compiled.includes('pcRecognizedChips'))
  assert.ok(compiled.includes('budget_unlimited'))
  assert.ok(compiled.includes('require_x3d'))
  assert.ok(compiled.includes('min_vram_gb'))
  assert.ok(compiled.includes('min_psu_wattage_w'))
})

test('HistoryView and RecommendationDetailView compile cleanly with 6-category and extra condition chips support', () => {
  const histSource = fs.readFileSync(path.join(root, 'views/HistoryView.vue'), 'utf8')
  const histCompiled = compileScript(parse(histSource).descriptor, { id: 'test-hist-view', inlineTemplate: true }).content
  assert.ok(histCompiled.includes('resolveCategory'))
  assert.ok(histCompiled.includes('formatExtraSpecs'))
  assert.ok(histCompiled.includes('min_gpu_tier'))
  assert.ok(histCompiled.includes('required_codecs'))

  const detailSource = fs.readFileSync(path.join(root, 'views/RecommendationDetailView.vue'), 'utf8')
  const detailCompiled = compileScript(parse(detailSource).descriptor, { id: 'test-detail-view', inlineTemplate: true }).content
  assert.ok(detailCompiled.includes('snapshotDetailChips'))
  assert.ok(detailCompiled.includes('resolvedCategory'))
  assert.ok(detailCompiled.includes('min_battery_wh'))
  assert.ok(detailCompiled.includes('required_ports'))
  assert.ok(detailCompiled.includes('priority_mode'))
})

test('PRIO-UI-01: PriorityRankerBar hides for <2 priorities, renders ranked/equal controls and tradeoff hint for >=2', async () => {
  const rankerComp = load('components/PriorityRankerBar.vue').default

  const singleHtml = await renderToString(vue.createSSRApp(rankerComp, {
    priorities: ['battery'],
    category: 'smartphone',
    defaultOpen: true
  }))
  assert.ok(!singleHtml.includes('priority-ranker-card'), '우선순위 1개일 때는 숨겨져야 함')

  const multiHtml = await renderToString(vue.createSSRApp(rankerComp, {
    priorities: ['portability', 'battery', 'camera'],
    initialPriorities: ['portability', 'battery', 'camera'],
    mode: 'ranked',
    category: 'smartphone',
    defaultOpen: true
  }))
  assert.ok(multiHtml.includes('priority-ranker-card'))
  assert.ok(multiHtml.includes('1순위'))
  assert.ok(multiHtml.includes('2순위'))
  assert.ok(multiHtml.includes('3순위'))
  assert.ok(multiHtml.includes('휴대성 · 무게'))
  assert.ok(multiHtml.includes('반비례해요'))
  assert.ok(multiHtml.includes('이 우선순위로 다시 추천'))

  const equalHtml = await renderToString(vue.createSSRApp(rankerComp, {
    priorities: ['portability', 'battery'],
    mode: 'equal',
    category: 'laptop',
    defaultOpen: true
  }))
  assert.ok(equalHtml.includes('동등'))
  assert.ok(equalHtml.includes('모든 조건을 비슷하게 반영해요'))

  const pcSource = fs.readFileSync(path.join(root, 'views/PcBuilderView.vue'), 'utf8')
  const pcCompiled = compileScript(parse(pcSource).descriptor, { id: 'test-pc-prio', inlineTemplate: true }).content
  assert.ok(pcCompiled.includes('PriorityRankerBar'))
  assert.ok(pcCompiled.includes('applyPcPriorityReorder'))
  assert.ok(pcCompiled.includes('priorityMode'))

  const pcRankerHtml = await renderToString(vue.createSSRApp(rankerComp, {
    priorities: ['performance', 'budget_efficiency'],
    mode: 'ranked',
    category: 'pc',
    defaultOpen: true
  }))
  assert.ok(pcRankerHtml.includes('최대 성능 (CPU · GPU)'))
  assert.ok(pcRankerHtml.includes('가성비 · 예산 절약'))
  assert.ok(pcRankerHtml.includes('트레이드오프'))
})

test('RecommendationResult renders collapsed profile-preference alternatives dropdown by default', async () => {
  const out = await html({
    result: {
      status: 'recommend',
      items: [{
        rank: 1,
        variant_id: '101',
        product: { brand: 'samsung', model_name: 'Galaxy S25', storage_gb: 256, ram_gb: 12, screen_inches: 6.2, refresh_hz: 120, battery_mah: 4000, weight_g: 162, color: '블랙' },
        price: { price_source: 'verified_sale', purchase_verified: true, total_krw: 1150000, source_name: '공식몰', observed_at: '2026-12-01T00:00:00Z' },
        reasons: ['요청 브랜드 일치']
      }],
      profile_preference_alternatives: {
        preferred_brands: ['apple'],
        preferred_label: 'Apple(iOS)',
        requested_label: '삼성',
        prompt_text: '저장된 성향은 Apple(iOS) 선호예요. 같은 예산·조건의 Apple(iOS) 제품도 함께 볼까요?',
        items: [{
          variant_id: '201',
          brand: 'apple',
          model_name: 'iPhone 16 Pro',
          effective_price_krw: 1450000,
          spec_summary: '256GB · RAM 8GB · 6.2형'
        }]
      }
    }
  })
  assert.ok(out.includes('Galaxy S25'))
  assert.ok(out.includes('profile-alt-trigger'))
  assert.ok(out.includes('aria-expanded="false"'))
  assert.ok(out.includes('저장된 성향은 Apple(iOS) 선호예요.'))
  assert.ok(out.includes('열어보기'))
  assert.equal(out.includes('profile-alt-panel'), false)
})
