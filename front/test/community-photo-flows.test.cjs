const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const vue=require('vue'),{parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core');
function setup(file,request,props={}){
 const mounted=[],events=[],stub={__esModule:true,default:{}};
 const source=fs.readFileSync(path.join(__dirname,'../src/components',file),'utf8');
 const script=compileScript(parse(source).descriptor,{id:'photo-flow'}).content;
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code;
 const module={exports:{}};
 new Function('require','module','exports',code)(name=>name==='vue'?{...vue,onMounted:fn=>mounted.push(fn),onBeforeUnmount(){}}:name==='../api/client'?{request}:name.endsWith('.vue')?stub:require(name),module,module.exports);
 const scope=vue.effectScope(),reactiveProps=vue.reactive(props);
 const state=scope.run(()=>module.exports.default.setup(reactiveProps,{expose(){},emit:(name,value)=>{events.push([name,value]);if(name==='update:modelValue')reactiveProps.modelValue=value;}}));
 return {state,events,props:reactiveProps,mount:async()=>{for(const fn of mounted)await fn()},stop:()=>scope.stop()};
}
test('partial upload failure retries the same key without repeating successful uploads; cover ordering and removal',async()=>{
 const calls=[];let fail=true;
 const view=setup('CommunityPhotoEditor.vue',async(url,options)=>{calls.push([url,options.method]);if(url.includes('second')&&fail){fail=false;throw Error('network');}return {data:{id:url.includes('second')?'photo2':'photo1',src:'/api/image'}};},{modelValue:[],enabled:true,disabled:false});
 const first={key:'first',file:new Blob(['one']),src:'blob:first'},second={key:'second',file:new Blob(['two']),src:'blob:second'};
 view.props.modelValue=[first,second];await view.state.upload(first);await view.state.upload(second);
 assert(first.id);assert.equal(second.id,undefined);assert.equal(second.status,'업로드 실패');
 await view.state.upload(second);assert.equal(calls.filter(([u])=>u.endsWith('/first')).length,1);assert.equal(calls.filter(([u])=>u.endsWith('/second')).length,2);
 view.state.move(1,0);assert.equal(view.props.modelValue[0].id,'photo2');
 view.props.modelValue[0].existing=true;await view.state.remove(0);assert(!calls.some(([,m])=>m==='DELETE'));
 await view.state.remove(0);assert.equal(calls.at(-1)[1],'DELETE');assert.equal(view.events.at(-1)[1],false);view.stop();
});
test('pending upload blocks removal and double upload until transfer finishes',async()=>{
 let resolve;const task=new Promise(r=>{resolve=r});let calls=0;
 const view=setup('CommunityPhotoEditor.vue',async()=>{calls++;await task;return {data:{id:'photo'}}},{modelValue:[{key:'one',file:new Blob(['one'])}],enabled:true,disabled:false});
 const pending=view.state.upload(view.props.modelValue[0]);await view.state.upload(view.props.modelValue[0]);await view.state.remove(0);
 assert.equal(calls,1);assert.equal(view.props.modelValue.length,1);resolve();await pending;view.stop();
});
test('photo selection accepts 10MiB and rejects a larger file before upload',async()=>{
 let uploads=0;
 const view=setup('CommunityPhotoEditor.vue',async()=>{uploads++;return {data:{id:'photo',src:'/api/image'}}},{modelValue:[],enabled:true,disabled:false});
 const atLimit=new Blob([new Uint8Array(10*1024*1024)],{type:'image/png'});
 await view.state.select({target:{files:[atLimit],value:'selected'}});assert.equal(uploads,1);assert.equal(view.props.modelValue.length,1);
 const tooLarge=new Blob([new Uint8Array(10*1024*1024+1)],{type:'image/png'});
 await view.state.select({target:{files:[tooLarge],value:'selected'}});assert.equal(uploads,1);assert(view.state.error.value.includes('10MB'));view.stop();
});
test('administrator review, confirmation, hide and restore preserve original content',async()=>{
 const calls=[],post={id:'one',title:'원문',body:'내용',active:true,photos:[{id:'photo',src:'/api/admin/community-photos/photo'}]};
 const view=setup('CommunityModeration.vue',async(url,options={})=>{calls.push([url,options]);if(options.body)post.hidden=options.body.hidden;return {data:url.endsWith('/editorial/community')?[{...post}]:{...post}};});
 const previous=global.window;global.window={confirm:()=>false};
 try{await view.mount();await view.state.inspect(post);assert.equal(view.state.inspected.value.photos.length,1);
  view.state.moderate(post,true);assert(!calls.some(([,o])=>o.method==='PUT'));
  global.window.confirm=()=>true;await view.state.moderate(post,true);assert.equal(view.state.inspected.value.hidden,true);
  await view.state.moderate(post,false);assert.equal(view.state.inspected.value.hidden,false);assert.equal(view.state.inspected.value.title,'원문');
  assert(calls.filter(([,o])=>o.method==='PUT').every(([,o])=>Object.keys(o.body).join()==='hidden'));
 }finally{global.window=previous;view.stop();}
});
test('moderation API failure retains selected post and clears pending state',async()=>{
 const view=setup('CommunityModeration.vue',async()=>{throw {code:'AUTH_REQUIRED'}});view.state.inspected.value={id:'one'};
 await view.mount();assert.equal(view.state.busy.value,false);assert(view.state.error.value.includes('로그인'));assert.equal(view.state.inspected.value.id,'one');view.stop();
});
test('gallery arrow navigation, touch and close restore trigger focus',()=>{
 const view=setup('CommunityPhotoGallery.vue',null,{photos:[{id:'one'},{id:'two'}],title:'사진'});let shown=false,focused=false;
 view.state.dialog.value={showModal(){shown=true},close(){shown=false}};
 view.state.open(0,{currentTarget:{focus(){focused=true}}});assert(shown);
 view.state.keys({key:'ArrowRight',preventDefault(){}});assert.equal(view.state.selected.value,1);
 view.state.touchStart({changedTouches:[{clientX:0}]});view.state.touchEnd({changedTouches:[{clientX:100}]});assert.equal(view.state.selected.value,0);
 view.state.close();view.state.restore();assert(!shown);assert(focused);view.stop();
});
