const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),vue=require('vue'),{renderToString}=require('@vue/server-renderer')
async function render(data,id='',failure){
 const src=fs.readFileSync(path.join(__dirname,'../src/views/NewsView.vue'),'utf8')
 const script=compileScript(parse(src).descriptor,{id:'news-test',inlineTemplate:true}).content
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
 const mockedVue={...vue,watch(source,callback,options){if(options?.immediate){const task=callback(typeof source==='function'?source():undefined);vue.onServerPrefetch(()=>task)}return ()=>{}}}
 function loadExtra(file,mocks){const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8');const script=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'headline-test',inlineTemplate:true}).content:source;const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code;const output={exports:{}};new Function('require','module','exports',code)(name=>mocks[name]||require(name),output,output.exports);return output.exports}
 const rotation=loadExtra('utils/headlineRotation.js',{})
 const credits=require('../src/data/news-photo-credits.json')
 const photography=loadExtra('utils/newsPhotography.js',{'../data/news-photo-credits.json':credits})
 const articleImage=loadExtra('components/NewsArticleImage.vue',{'vue':mockedVue,'../utils/newsPhotography':photography})
 const headlines=loadExtra('components/NewsHeadlines.vue',{'vue':mockedVue,'../utils/headlineRotation':rotation,'./NewsArticleImage.vue':articleImage})
 const module={exports:{}}
 new Function('require','module','exports',code)(name=>({'../utils/headlineRotation':rotation,'../components/NewsHeadlines.vue':headlines,'../components/NewsArticleImage.vue':articleImage,'../data/news-photo-credits.json':credits,'vue':mockedVue,'vue-router':{useRoute:()=>({params:{id}})},'../api/admin':{fetchEditorial:async(channel,requested)=>{assert.equal(channel,'news');assert.equal(requested,id||undefined);if(failure)throw failure;return {data}}},'../components/CommunityDeviceCard.vue':{default:{render:()=>vue.h('aside','기기 정보 보기')},__esModule:true}}[name]||require(name)),module,module.exports)
 const app=vue.createSSRApp(module.exports.default)
 app.component('router-link',{setup:(_,ctx)=>()=>vue.h('a',ctx.attrs,ctx.slots.default?.())})
 return renderToString(app)
}
const article={id:'one',title:'<script>제목</script>',body:'자체 요약 본문',excerpt:'자체 요약',source_url:'https://example.com/news',source_published_on:'2025-03-04',published_at:'2026-11-23',publisher:'공식 뉴스룸',product_category:'tablet',related_devices:[{model_id:'11'}]}
test('news list renders real API data, device filter, featured layout and escapes titles',async()=>{const html=await render([article]);assert(html.includes('자체 요약'));assert(html.includes('관련 기기 있는 기사'));assert(html.includes('주요 소식'));assert(!html.includes('wall-track'));assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert(html.includes('헤드라인 카드'))})
test('detail separates source date from registration and renders related devices',async()=>{const html=await render(article,'one');assert(html.includes('원문 발행'));assert(html.includes('서비스 공개일'));assert(html.includes('기기 정보 보기'));assert(html.includes('기기로움 편집 · 공개 자료 기반'))})
test('empty, unavailable and hidden article states remain distinct',async()=>{assert((await render([])).includes('아직 공개된 IT 뉴스가 없습니다'));assert((await render(null,'hidden',{status:404})).includes('현재 공개되지 않았습니다'));assert((await render(null,'',{status:503})).includes('뉴스를 불러오지 못했습니다'))})
test('article sections are readable headings, source follows devices and markup stays escaped',async()=>{
 const html=await render({...article,body:'짧은 도입\n\n## 주요 변화\n\n<script>alert(1)</script>'},'one')
 assert(/<h2[^>]*>주요 변화<\/h2>/.test(html))
 assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
 assert(!html.includes('<script>'))
 assert(html.indexOf('기사 속 기기')<html.indexOf('출처와 원문'))
})
test('featured stories are not repeated in the unfiltered article feed',async()=>{
 const html=await render([article])
 assert.equal((html.match(/&lt;script&gt;제목&lt;\/script&gt;/g)||[]).length,2)
})
test('one headline stays static with matching copy and card destinations',async()=>{
 const html=await render([article])
 assert.equal((html.match(/to="\/news\/one"/g)||[]).length,2)
 assert(!html.includes('aria-label="다음 기사"'))
 assert(!html.includes('일시정지'))
})
test('multiple headlines hide rear links from keyboard and expose previous, next and pause',async()=>{
 const longTitle='긴 한국어 헤드라인을 잘라내지 않고 온전히 보여주는 기사 '.repeat(3)
 const html=await render([{...article,title:longTitle},...Array.from({length:4},(_,i)=>({...article,id:'other-'+i,title:'기사 '+i}))])
 assert(html.includes(longTitle))
 assert(html.includes('aria-label="다음 기사"'))
 assert(html.includes('aria-label="이전 기사"'))
 assert(html.includes('일시정지'))
 assert(html.includes('tabindex="-1"'))
 assert(html.includes('aria-hidden="true"'))
 assert(html.includes('inert'))
 assert.equal((html.match(/to="\/news\/one"/g)||[]).length,2)
})
