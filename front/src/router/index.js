import { createRouter, createWebHistory } from 'vue-router'
import store from '../store'
import HomeView from '../views/HomeView.vue'
import { boards } from '../data/editorial'
const placeholder=()=>import('../views/PlaceholderView.vue')
const editorial=()=>import('../views/EditorialView.vue')
const routes=[
  {path:'/admin/test2',redirect:to=>({path:'/admin',query:to.query,hash:to.hash})},
  ...Object.entries(boards).flatMap(([channel, board]) => {
    const route = { component: channel === 'news' ? () => import('../views/NewsView.vue') : editorial, props: { channel }, meta: { title: board.title, themedShell: true } }
    const list = { ...route, path: board.path }
    return channel === 'notices' ? [list] : [list, { ...route, path: board.path + '/:id' }]
  }),
  {path:'/products',name:'catalog',component:()=>import('../views/CatalogView.vue'),meta:{title:'전체 기기 탐색',themedShell:true}},
  {path:'/products/:category/:modelId',name:'device-detail',component:()=>import('../views/DeviceDetailView.vue'),meta:{title:'기기 상세',themedShell:true}},
  {path:'/devices',redirect:'/profile#my-devices'},
  ...Object.entries({'/register':'회원가입','/login':'로그인','/profile':'내 프로필','/recommend':'AI 제품 추천','/recommendations/:id':'추천 결과','/history':'추천 이력','/upgrade':'업그레이드 추천','/pc':'조립 PC 추천'}).map(([path,title])=>({path,component:['/register','/login'].includes(path)?()=>import('../views/AuthView.vue'):path==='/profile'?()=>import('../views/ProfileView.vue'):['/recommend','/upgrade'].includes(path)?()=>import('../views/RecommendView.vue'):path==='/history'?()=>import('../views/HistoryView.vue'):path==='/recommendations/:id'?()=>import('../views/RecommendationDetailView.vue'):path==='/pc'?()=>import('../views/PcBuilderView.vue'):placeholder,meta:{title,themedShell:true,requiresAuth:['/profile','/recommend','/recommendations/:id','/history','/upgrade'].includes(path),description:path==='/pc'?'조립 PC 추천은 향후 확장 기능입니다. 현재는 제공하지 않습니다.':undefined}})),
  {path:'/compare',name:'compare',component:()=>import('../views/CompareView.vue'),meta:{title:'제품 스펙 비교',themedShell:true}},
  {path:'/admin',name:'admin-candidates',component:()=>import('../views/AdminCandidatesView.vue'),props:{test2:true},meta:{title:'관리자 대시보드',requiresAuth:true,themedShell:true,adminWorkspace:true}},
  {path:'/',name:'home',component:HomeView,meta:{title:'나에게 맞는 IT기기',fullBleed:true,themedShell:true}},
  {path:'/error',name:'error',component:()=>import('../views/ErrorView.vue'),meta:{title:'오류 안내',themedShell:true}},
  {path:'/:pathMatch(.*)*',name:'not-found',component:()=>import('../views/ErrorView.vue'),meta:{title:'페이지 없음',themedShell:true}}
]
const router=createRouter({history:createWebHistory(process.env.BASE_URL),routes,scrollBehavior(to){return to.hash?{el:to.hash,top:100}:{top:0}}})
router.beforeEach(async to=>{await store.dispatch('restore');if(to.meta.requiresAuth&&!store.state.user)return {path:'/login',query:{next:to.fullPath}};if(['/login','/register'].includes(to.path)&&store.state.user)return '/'})
router.afterEach(to=>{if(typeof document!=='undefined')document.title=`${to.meta.title || '홈'} · 기기로운`})
export default router
