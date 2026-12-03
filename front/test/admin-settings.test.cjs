const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const vue=require('vue'),{parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core')
function setup(file,mocks={},props={}){
 const mounted=[],events=[]
 const source=fs.readFileSync(path.join(__dirname,'../src/components',file),'utf8')
 const script=compileScript(parse(source).descriptor,{id:'settings-test'}).content
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
 const module={exports:{}}
 new Function('require','module','exports',code)(name=>name==='vue'?{...vue,onMounted:fn=>mounted.push(fn)}:mocks[name]||require(name),module,module.exports)
 const scope=vue.effectScope()
 const state=scope.run(()=>module.exports.default.setup(props,{expose(){},emit:(...args)=>events.push(args)}))
 return {state,events,mount:async()=>{for(const fn of mounted)await fn()},stop:()=>scope.stop()}
}
test('menu loads persistent values, preserves other menus in PC mode and saves through existing API',async()=>{
 const calls=[],events=[]
 global.CustomEvent=class{constructor(type,options){this.type=type;this.detail=options.detail}}
 global.window={dispatchEvent:event=>events.push(event)}
 const api={menuOptions:[{to:'/pc'},{to:'/compare'}],fetchMenu:async()=>({data:['/pc','/compare']}),saveMenu:async value=>{calls.push([...value]);return {data:value}}}
 const view=setup('AdminMenuSettings.vue',{'../api/admin':api},{pcOnly:true})
 await view.mount();assert.equal(view.state.ready.value,true);assert.equal(view.state.options.value.length,1)
 view.state.draft.value=['/compare'];await vue.nextTick();assert.equal(view.state.dirty.value,true);assert.equal(calls.length,0)
 await view.state.save();await vue.nextTick();assert.deepEqual(calls,[['/compare']]);assert.equal(view.state.dirty.value,false)
 assert.equal(events[0].type,'admin-navigation-saved');assert(view.state.message.value)
 view.stop();delete global.window;delete global.CustomEvent
})
test('load failure prevents saving; save failure retains unsaved edits and retry succeeds',async()=>{
 let failLoad=true,failSave=true,calls=0
 const api={menuOptions:[],fetchMenu:async()=>{if(failLoad)throw Error();return {data:['/pc']}},saveMenu:async value=>{calls++;if(failSave)throw Error();return {data:value}}}
 const view=setup('AdminMenuSettings.vue',{'../api/admin':api},{pcOnly:false})
 await view.mount();await view.state.save();assert.equal(calls,0);assert(view.state.error.value)
 failLoad=false;await view.state.load();view.state.draft.value=[];await view.state.save();assert(view.state.error.value);assert.equal(view.state.dirty.value,true)
 failSave=false;await view.state.save();assert.equal(view.state.dirty.value,false);view.stop()
})
test('management area change protects drafts and clears dirty state before navigation',async()=>{
 const routes=[],stub={__esModule:true,default:{}}
 let confirm=false
 global.window={confirm:()=>confirm}
 const view=setup('AdminManagementSettings.vue',{'vue-router':{useRoute:()=>({query:{tab:'settings'}}),useRouter:()=>({replace:value=>routes.push(value)})},'./AdminMenuSettings.vue':stub,'./AdminEditorial.vue':stub})
 view.state.menuDirty.value=true;await vue.nextTick();view.state.changeArea('pc');assert.equal(view.state.area.value,'devices')
 confirm=true;view.state.changeArea('pc');assert.equal(view.state.area.value,'pc');assert.equal(routes[0].query.tab,'settings')
 view.state.editorialDirty.value=true;await vue.nextTick();view.state.open('editorial');assert.deepEqual(view.events.slice(-2),[['dirty-change',false],['open','editorial']])
 view.stop();delete global.window
})
test('news removes timing copy while retaining 4500 ms rotation and focus pause handling',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/components/NewsHeadlines.vue'),'utf8')
 assert(!source.includes('4.5초마다 다음 기사를 자동으로 보여드려요'))
 assert(/delay:\s*4500/.test(source));assert(source.includes('aria-live="off"'));assert(source.includes("rotation.setFlag('focused'"))
})
test('editorial selection establishes a baseline; cancel protects edits and successful save clears dirty state',async()=>{
 const stub={__esModule:true,default:{}}
 const api={fetchAdminEditorial:async()=>({data:[]}),saveAdminEditorial:async(channel,payload)=>({data:{id:'one',...payload}})}
 const view=setup('AdminEditorial.vue',{'./AppButton.vue':stub,'../data/editorial':{boards:{community:{categories:{general:'일반'}}}},'../api/admin':api})
 await vue.nextTick()
 global.window={confirm:()=>false}
 const row={id:'one',title:'기존 제목',body:'본문',category:'general',active:false}
 view.state.edit(row);assert.equal(view.state.dirty.value,false)
 view.state.draft.value.title='수정 제목';view.state.edit({...row,id:'two'});assert.equal(view.state.editingId.value,'one')
 await view.state.save();assert.equal(view.state.dirty.value,false);assert.equal(view.state.draft.value.title,'수정 제목')
 view.stop();delete global.window
})
test('user-authored community posts are read-only in administrator publishing tools',async()=>{
 const stub={__esModule:true,default:{}};let mutations=0;
 const api={fetchAdminEditorial:async()=>({data:[]}),saveAdminEditorial:async()=>{mutations++},deleteAdminEditorial:async()=>{mutations++}};
 const view=setup('AdminEditorial.vue',{'./AppButton.vue':stub,'../data/editorial':{boards:{community:{categories:{general:'일반'}}}},'../api/admin':api});
 await vue.nextTick();const row={id:'one',author_id:'5',title:'원문',body:'본문',category:'general',active:true};view.state.rows.value=[row];view.state.edit(row);
 assert.equal(view.state.readOnly.value,true);await view.state.save();await view.state.remove();assert.equal(mutations,0);view.stop();
})
