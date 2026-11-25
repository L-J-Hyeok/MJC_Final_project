const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{transformSync}=require('@babel/core')
let routes,guard
const store={state:{user:null},dispatch:async()=>{}}
const source=fs.readFileSync(path.join(__dirname,'../src/router/index.js'),'utf8')
const code=transformSync(source,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
const moduleOutput={exports:{}}
new Function('require','module','exports',code)(name=>({
 'vue-router':{createWebHistory:()=>({}),createRouter:options=>{routes=options.routes;return {beforeEach:fn=>guard=fn,afterEach(){}}}},
 '../store':{__esModule:true,default:store},'../views/HomeView.vue':{__esModule:true,default:{}},'../data/editorial':{boards:{}}
}[name]||require(name)),moduleOutput,moduleOutput.exports)
test('only /admin renders the main workspace; old test2 URLs redirect with filters intact',()=>{
 const main=routes.find(route=>route.path==='/admin'),legacy=routes.find(route=>route.path==='/admin/test2')
 assert.equal(main.props.test2,true);assert.equal(main.meta.adminWorkspace,true);assert.equal(main.meta.requiresAuth,true)
 assert.equal(routes.filter(route=>String(route.component).includes('AdminCandidatesView')).length,1)
 assert.deepEqual(legacy.redirect({query:{tab:'settings',area:'common'},hash:'#content'}),{path:'/admin',query:{tab:'settings',area:'common'},hash:'#content'})
})
test('main administrator route retains login redirect and authenticated users still require server admin checks',async()=>{
 const main=routes.find(route=>route.path==='/admin')
 const target={path:'/admin',fullPath:'/admin?tab=pages',meta:main.meta}
 assert.deepEqual(await guard(target),{path:'/login',query:{next:target.fullPath}})
 store.state.user={id:'8'};assert.equal(await guard(target),undefined);store.state.user=null
})
