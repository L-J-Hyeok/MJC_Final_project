const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const vue=require('vue'),{parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),{renderToString}=require('@vue/server-renderer')
const content=require('../../backend/data/notices/service-guides.json').announcements
const rows=content.map((row,index)=>({...row,id:'notice-'+index,created_at:'2026-11-25T00:00:00Z'}))
function load(file,mocks={},inline=true){
 const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8')
 const script=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'notice-content',inlineTemplate:inline}).content:source
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
 const output={exports:{}}
 new Function('require','module','exports',code)(name=>mocks[name]|| (name.endsWith('.vue')?{__esModule:true,default:{render:()=>null}}:require(name)),output,output.exports)
 return output.exports
}
function mocks(api,watchedVue){return {'vue':watchedVue,'vue-router':{useRoute:()=>({params:{}})},'../api/admin':api,'../data/editorial':load('data/editorial.js'),'../utils/communityPresentation':load('utils/communityPresentation.js'),'../utils/deviceDetail':{safeDeviceLink:v=>v||''}}}
test('eight public notices render as expandable entries with safe text and all headings',async()=>{
 const watchedVue={...vue,watch(source,fn){const pending=fn(source(),undefined,()=>{});vue.onServerPrefetch(()=>pending);return ()=>{}}}
 const component=load('views/EditorialView.vue',mocks({fetchPublicAnnouncements:async()=>({data:rows})},watchedVue)).default
 const app=vue.createSSRApp(component,{channel:'notices'});app.component('router-link',{render:()=>null})
 const html=await renderToString(app)
 assert.equal((html.match(/<details/g)||[]).length,8)
 for(const row of rows){assert(html.includes(row.title));assert(html.includes(row.body))}
 assert(!html.includes('/notices/notice-'));assert(html.includes('공지 유형'))
})
test('notice filters show 5 guides, 3 important entries and honest empty maintenance state',async()=>{
 let ready
 const watchedVue={...vue,watch(source,fn){ready=fn(source(),undefined,()=>{});return ()=>{}}}
 const component=load('views/EditorialView.vue',mocks({fetchPublicAnnouncements:async()=>({data:rows})},watchedVue),false).default
 const scope=vue.effectScope(),state=scope.run(()=>component.setup({channel:'notices'},{expose(){}}))
 await ready;assert.equal(state.visibleRows.value.length,8)
 state.category.value='info';assert.equal(state.visibleRows.value.length,5)
 state.category.value='notice';assert.equal(state.visibleRows.value.length,3)
 state.category.value='maintenance';assert.equal(state.visibleRows.value.length,0);assert.equal(state.emptyMessage.value,'이 유형에 공개된 공지가 없습니다.')
 scope.stop()
})
