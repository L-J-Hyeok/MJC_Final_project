const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),vue=require('vue'),{renderToString}=require('@vue/server-renderer');
function load(file,mocks={}){
 const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8');
 const input=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'community-photo-test',inlineTemplate:true}).content:source;
 const code=transformSync(input,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code;
 const module={exports:{}};new Function('require','module','exports',code)(name=>mocks[name]||require(name),module,module.exports);return module.exports;
}
test('binary upload preserves file bytes and existing CSRF/credentials contract',async()=>{
 const calls=[],original=global.fetch;
 global.fetch=async(url,options)=>{calls.push({url,options});return {ok:true,status:200,json:async()=>({data:url.endsWith('/csrf')?{csrf_token:'offline-csrf'}:{id:'photo'}})};};
 try{
  const {request}=load('api/client.js'),file=new Blob(['image-bytes'],{type:'image/png'});
  await request('/api/editorial/community-photos/offline-upload',{method:'PUT',rawBody:file});
  assert.equal(calls.length,2);assert.equal(calls[1].options.body,file);assert.equal(calls[1].options.headers['Content-Type'],'application/octet-stream');assert.equal(calls[1].options.headers['X-CSRF-Token'],'offline-csrf');assert.equal(calls[1].options.credentials,'same-origin');
  await assert.rejects(request('/api/editorial/community-photos/offline',{method:'PUT',body:{},rawBody:file}),{code:'INVALID_BODY'});
 }finally{global.fetch=original;}
});
test('photo editor exposes real file picker, ordering and unavailable-store fallback',async()=>{
 const component=load('components/CommunityPhotoEditor.vue',{'../api/client':{request:async()=>{throw Error('SSR must not upload')}}}).default;
 const html=await renderToString(vue.createSSRApp(component,{enabled:true,modelValue:[{id:'photo',src:'/api/editorial/community-photos/photo'}]}));
 assert(html.includes('type="file"'));assert(html.includes('image/jpeg,image/png,image/webp'));assert(html.includes('multiple'));assert(!html.includes('capture='));assert(html.includes('대표로'));assert(html.includes('앞으로'));assert(html.includes('뒤로'));
 const disabled=await renderToString(vue.createSSRApp(component,{enabled:false}));assert(!disabled.includes('type="file"'));assert(disabled.includes('사진 없이 작성'));
});
test('gallery renders safe photos, native modal controls and empty state',async()=>{
 const component=load('components/CommunityPhotoGallery.vue').default;
 const html=await renderToString(vue.createSSRApp(component,{title:'<script>safe</script>',photos:[{id:'photo',src:'/api/editorial/community-photos/photo'}]}));
 assert(html.includes('<dialog'));assert(html.includes('이전 사진'));assert(html.includes('다음 사진'));assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));
 const empty=await renderToString(vue.createSSRApp(component,{photos:[]}));assert(!empty.includes('<dialog'));
});
