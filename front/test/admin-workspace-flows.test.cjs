const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const vue=require('vue'),{parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),postcss=require('postcss')
const source=fs.readFileSync(path.join(__dirname,'../src/views/AdminCandidatesView.vue'),'utf8')
const js=compileScript(parse(source).descriptor,{id:'workspace-flows'}).content
const code=transformSync(js,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
function fixture(overrides={},tab='overview',test2=true){
 const mounted=[],moves=[],events=[],calls=[],guards={};let confirmation=true
 global.window={confirm:()=>confirmation,addEventListener(){},removeEventListener(){},dispatchEvent:event=>events.push(event)}
 global.CustomEvent=class{constructor(type,options){this.type=type;this.detail=options?.detail}}
 const route=vue.reactive({path:test2?'/admin/test2':'/admin',fullPath:'/admin/test2',query:{tab}})
 const router={replace:async value=>{moves.push(value);if(typeof value==='object'&&value.query)route.query=value.query}}
 const theme=vue.reactive({isWhite:false,toggleTheme(){this.isWhite=!this.isWhite}})
 const api={menuOptions:[{to:'/compare',label:'비교'},{to:'/pc',label:'조립 PC'}],
  fetchAdminSession:async()=>({data:{admin:true,review_persistence_enabled:true}}),fetchMenu:async()=>({data:['/compare','/pc']}),saveMenu:async value=>({data:value}),
  fetchActivity:async days=>({data:[{date:'2026-11-25',signups:days,recommendations:0}]}),fetchAdminOverview:async()=>({data:{catalog:{by_category:[]},recommendations:{recent:[]}}}),
  fetchAdminCandidates:async filters=>({data:{items:[],overall_summary:{},filtered_total:0}}),fetchAdminAnnouncements:async()=>({data:[]}),fetchAdminUsers:async()=>({data:[]}),fetchSnapshotTargets:async()=>[],
  ...overrides}
 for(const [name,fn] of Object.entries(api))if(typeof fn==='function')api[name]=(...args)=>{calls.push({name,args});return fn(...args)}
 const mocks={'vue':{...vue,onMounted:fn=>mounted.push(fn),onBeforeUnmount(){}},'vue-router':{useRoute:()=>route,useRouter:()=>router,onBeforeRouteLeave:fn=>guards.leave=fn,onBeforeRouteUpdate:fn=>guards.update=fn},'vuex':{useStore:()=>({dispatch:async()=>{}})},'../api/admin':api,'../api/messages':{authMessage:()=> '로그아웃 실패'},'../composables/useHomeTheme':{useHomeTheme:()=>theme},'../utils/deviceDetail':{safeDeviceLink:v=>v||''}}
 const module={exports:{}}
 new Function('require','module','exports',code)(name=>mocks[name]||(name.endsWith('.vue')?{__esModule:true,default:{}}:require(name)),module,module.exports)
 const scope=vue.effectScope(),state=scope.run(()=>module.exports.default.setup({test2,initialData:null,initialAccessDenied:false,initialSession:null,initialSelected:null},{expose(){}}))
 return {state,route,moves,events,calls,guards,theme,api,confirm:value=>confirmation=value,mount:async()=>{for(const fn of mounted)await fn();await vue.nextTick()},stop:()=>{scope.stop();delete global.window;delete global.CustomEvent}}
}
test('direct test2 tabs restore query; only read APIs run at bootstrap; version conversion preserves supported tabs',async()=>{
 for(const tab of ['overview','operations','analytics','price-health','moderation','control','pages','editorial','settings']){
  const f=fixture({},tab);await f.mount();assert.equal(f.state.activeAdminTab.value,tab);assert(f.state.adminSession.value)
  assert(f.calls.every(call=>call.name.startsWith('fetch')))
  assert.equal(typeof f.state.versionLocation,'undefined')
  f.stop()
 }
})
test('activity switches 7/14/30 days, handles failure/retry and ignores older responses',async()=>{
 const f=fixture();await f.mount()
 for(const days of [7,14,30]){f.state.days.value=days;await f.state.loadActivity();assert.equal(f.state.activity.value[0].signups,days)}
 f.api.fetchActivity=async()=>{throw Error()};await f.state.loadActivity();assert.equal(f.state.activityFailed.value,true);assert.equal(f.state.loadingActivity.value,false)
 let oldResolve;f.api.fetchActivity=()=>new Promise(resolve=>oldResolve=resolve);const old=f.state.loadActivity()
 f.api.fetchActivity=async()=>({data:[{date:'new',signups:1,recommendations:0}]});await f.state.loadActivity();oldResolve({data:[{date:'old'}]});await old
 assert.equal(f.state.activity.value[0].date,'new');assert.equal(f.state.activityFailed.value,false);f.stop()
})
test('menu saves require confirmation; success notifies app and reloads; failure retains draft and load retry recovers',async()=>{
 const f=fixture({},'pages');await f.mount();f.state.menuDraft.value=['/pc'];f.confirm(false);await f.state.persistMenu();assert(!f.calls.some(c=>c.name==='saveMenu'))
 f.confirm(true);await f.state.persistMenu();assert.equal(f.state.menuDirty.value,false);assert.equal(f.events.at(-1).type,'admin-navigation-saved')
 f.state.menuDraft.value=[];f.api.saveMenu=async()=>{throw Error()};await f.state.persistMenu();assert.equal(f.state.menuDirty.value,true);assert(f.state.error.value)
 f.api.fetchMenu=async()=>{throw Error()};await f.state.loadMenu();assert.equal(f.state.menuReady.value,false);assert.equal(f.state.menuLoadFailed.value,true)
 f.api.fetchMenu=async()=>({data:['/pc']});await f.state.loadMenu();assert.equal(f.state.menuReady.value,true);assert.equal(f.state.menuLoadFailed.value,false);assert.equal(f.state.error.value,'');f.stop()
})
test('menu and editorial drafts prevent tab/version navigation until discard is confirmed',async()=>{
 const f=fixture({},'pages');await f.mount();f.state.menuDraft.value=[];f.confirm(false)
 await f.state.switchAdminTab('overview');assert.equal(f.state.activeAdminTab.value,'pages');assert.equal(f.guards.leave(),false)
 f.confirm(true);await f.state.switchAdminTab('overview');assert.equal(f.state.menuDirty.value,false)
 await f.state.switchAdminTab('editorial');f.state.editorialDirty.value=true;f.confirm(false);assert.equal(f.guards.leave(),false)
 f.confirm(true);assert.equal(f.guards.leave(),true);f.stop()
})
test('opening pages reloads menu changed from management settings; refresh does not overwrite an unsaved draft',async()=>{
 const f=fixture({},'settings');await f.mount();f.api.fetchMenu=async()=>({data:['/pc']})
 await f.state.switchAdminTab('pages');assert.deepEqual(f.state.menuDraft.value,['/pc'])
 f.state.menuDraft.value=[];await f.state.refreshAll();assert.deepEqual(f.state.menuDraft.value,[]);assert.equal(f.state.menuDirty.value,true)
 f.stop()
})
test('non-admin and expired sessions never retain administrative access',async()=>{
 for(const status of [401,403]){
  const f=fixture({fetchAdminSession:async()=>{throw Object.assign(Error('denied'),{status,code:status===403?'ADMIN_REQUIRED':'AUTH_REQUIRED'})}})
  await f.mount();assert.equal(f.state.adminSession.value,null);assert(!f.calls.some(c=>c.name==='fetchAdminOverview'))
  if(status===401)assert.equal(f.moves.at(-1).path,'/login');else assert.equal(f.state.accessDenied.value,true)
  f.stop()
 }
 const f=fixture();await f.mount();f.state.handleAccessLost({detail:403});assert.equal(f.state.adminSession.value,null);assert.equal(f.state.accessDenied.value,true);f.stop()
})
test('candidate filter/page/detail actions use exact identifiers and test2 price mutation stays disabled',async()=>{
 const candidate={candidate_id:'candidate-a',model_name:'Fixture',approval_eligible:true}
 const f=fixture({fetchAdminCandidateDetail:async id=>({data:{candidate:{...candidate,candidate_id:id}}})});await f.mount()
 await f.state.filterWorkspaceCandidates({q:'Fixture',kind:'new_model'});assert.equal(f.state.filters.value.offset,0);assert.equal(f.state.filters.value.q,'Fixture')
 await f.state.changePage(1);assert.equal(f.state.filters.value.offset,30)
 await f.state.selectCandidate(candidate);assert.equal(f.state.selectedCandidate.value.candidate_id,'candidate-a')
 await f.state.openPriceSnapshotForCategory('smartphone');assert(!f.calls.some(c=>c.name==='fetchSnapshotTargets'))
 f.stop()
})
test('test2 theme toggling and native/primary CSS use local theme tokens, never a fixed white option background',()=>{
 const f=fixture();assert.equal(f.theme.isWhite,false);f.theme.toggleTheme();assert.equal(f.theme.isWhite,true);f.stop()
 const css=postcss.parse(parse(source).descriptor.styles[0].content)
 const rules=css.nodes.filter(node=>node.type==='rule')
 const options=rules.find(node=>node.selector==='.operations-card option')
 assert(options.nodes.find(node=>node.prop==='background').value.includes('--bg-surface'))
 const primary=rules.find(node=>node.selector.includes('.v-btn.workspace-primary-action')&&!node.selector.includes(':hover'))
 assert(primary.nodes.find(node=>node.prop==='background').value.includes('--btn-primary-bg'))
 assert(source.includes('data-admin-theme'));assert(source.includes('select:focus-visible'));assert(source.includes('.v-btn:disabled'))
 assert(rules.some(node=>node.selector.includes('[data-admin-theme="dark"]')&&node.nodes.some(d=>d.prop==='color-scheme'&&d.value==='dark')))
 assert(rules.some(node=>node.selector.includes('[data-admin-theme="white"]')&&node.nodes.some(d=>d.prop==='color-scheme'&&d.value==='light')))
})
