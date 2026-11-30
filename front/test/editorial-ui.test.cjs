const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')
const { renderToString } = require('@vue/server-renderer')

// SSR stops ordinary async watchers before they resolve. Await the initial API
// watcher through serverPrefetch. These assertions cover loaded HTML, not
// browser navigation or request cancellation.
const renderingVue = { ...vue, watch(source, callback, options) {
  assert.equal(options?.immediate, true)
  const value = typeof source === 'function' ? source() : Array.isArray(source) ? source.map(vue.unref) : vue.unref(source)
  let cleanup
  const task = callback(value, undefined, fn => { cleanup = fn })
  vue.onServerPrefetch(() => task)
  vue.onUnmounted(() => cleanup?.())
  return () => cleanup?.()
} }

function load(file, mocks = {}, inlineTemplate = true) {
  const source = fs.readFileSync(path.resolve(__dirname, '../src', file), 'utf8')
  const script = file.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: 'editorial-test', inlineTemplate }).content : source
  const code = transformSync(script, { configFile: false, babelrc: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => mocks[name] || require(name), module, module.exports)
  return module.exports
}
const data = load('data/editorial.js')
const button = { setup: (_, ctx) => () => vue.h('button', ctx.attrs, ctx.slots.default?.()) }
const comments = load('components/CommunityComments.vue', { '../data/editorial': data }).default
async function render(component, props = {}) {
  const app = vue.createSSRApp(component, props)
  // Settle the component's immediate async API watcher before SSR renders it.
  app.mixin({ serverPrefetch: () => Promise.resolve() })
  for (const name of ['v-card', 'v-btn', 'v-icon', 'router-link']) app.component(name, button)
  return renderToString(app)
}
const presentation=load('utils/communityPresentation.js')
const editor=load('components/CommunityEditor.vue',{
 vue:renderingVue,vuex:{useStore:()=>({state:{user:{id:'5'}}})},'vue-router':{useRouter:()=>({push:async()=>{}})},
 '../api/client':{request:async()=>({data:[{id:'comment',body:'댓글 본문',author_name:'익명 1',created_at:'2026-11-19T00:00:00Z',can_edit:false}]})},
 '../data/editorial':data,'../utils/communityPresentation':presentation,
 './CommunityDevicePicker.vue':{__esModule:true,default:{render:()=>null}},
 './CommunityPhotoEditor.vue':{__esModule:true,default:{render:()=>null}}
}).default
const engagement={__esModule:true,default:{render:()=>vue.h('button','도움됐어요')}}
const deviceCard={__esModule:true,default:{render:()=>null}}
function publicView(api, id = '', inlineTemplate = true) {
  return load('views/EditorialView.vue', {
    vue: inlineTemplate ? renderingVue : vue, 'vue-router': { useRoute: () => ({ params: { id } }) },
    '../api/admin': api, '../data/editorial': data,
    '../components/CommunityPhotoGallery.vue':{__esModule:true,default:{render:()=>null}},
    '../components/CommunityComments.vue': { __esModule: true, default: comments },
    '../components/CommunityEditor.vue': {__esModule:true,default:editor},'../components/CommunityEngagement.vue':engagement,'../components/CommunityDeviceCard.vue':deviceCard,'../utils/communityPresentation':presentation
  }, inlineTemplate).default
}
const post = { id: 'test-post', title: '테스트 발행물', category: 'buying',
  author_id:'5',created_at:'2026-11-19T00:00:00Z',body: '<script>alert("test")</script>', excerpt: '목록 요약', published_at: '2026-11-19T00:00:00Z' }

test('public story, news and notice screens use the corresponding API and render published content', async () => {
  for (const channel of ['community', 'news', 'notices']) {
    const calls = []
    const component = publicView({
      fetchEditorial: async key => { calls.push(key); return { data: [{ ...post, category: key === 'news' ? 'release' : 'buying' }] } },
      fetchPublicAnnouncements: async () => { calls.push('notices'); return { data: [{ ...post, level: 'notice', created_at: post.published_at }] } }
    })
    const html = await render(component, { channel })
    assert.deepEqual(calls, [channel])
    assert(html.includes(data.boards[channel].title))
    assert(html.includes(post.title))
    assert(!html.includes('불러오는 중'))
    if (channel === 'community') {
      for (const label of ['구매 고민', '사용 후기', '기기 비교']) assert(html.includes(label))
      assert.doesNotMatch(html, /구매 가이드|사용 팁|비교 이야기/)
      assert.match(html, /board-toolbar--community[^>]*>[\s\S]*?주제 필터[\s\S]*?<input class="community-search" type="search"[^>]*aria-label="게시글 검색"/)
    } else {
      assert.doesNotMatch(html, /class="community-search"/)
    }
  }
})

test('community search combines title and body matches with the selected category', async t => {
  const rows = [
    { ...post, id:'title', title:'Galaxy 사용 질문', body:'제목으로 검색' },
    { ...post, id:'body', category:'usage', title:'설정 공유', body:'본문에만 GALAXY 포함' },
  ]
  const view = publicView({ fetchEditorial:async () => ({ data:rows }) }, '', false)
  const scope = vue.effectScope()
  t.after(() => scope.stop())
  const state = scope.run(() => view.setup({ channel:'community' }, { expose(){} }))
  await new Promise(resolve => setImmediate(resolve))
  state.search.value = ' galaxy '
  assert.deepEqual(state.visibleRows.value.map(row => row.id), ['title', 'body'])
  state.category.value = 'buying'
  assert.deepEqual(state.visibleRows.value.map(row => row.id), ['title'])
  state.search.value = '일치하지 않는 검색'
  assert.deepEqual(state.visibleRows.value, [])
  assert.equal(state.emptyMessage.value, '검색 조건에 맞는 게시글이 없습니다.')
  state.search.value = ''
  assert.deepEqual(state.visibleRows.value.map(row => row.id), ['title'])
})

test('story detail escapes text and renders active comments with management after the body', async () => {
  const component = publicView({ fetchEditorial: async (channel, id) => {
    assert.equal(channel, 'community'); assert.equal(id, post.id); return { data: post }
  } }, post.id)
  const html = await render(component, { channel: 'community' })
  assert(html.includes('&lt;script&gt;'))
  assert(!html.includes('<script>'))
  assert(html.includes('익명 1'))
  assert(html.includes('댓글 등록'))
  assert(html.includes('내 글 수정'))
  assert(html.indexOf('&lt;script&gt;') < html.indexOf('내 글 수정'))
})

test('comparison story renders the second model link without exposing markup in the feed', async () => {
  const body = '두 모델을 보고 있어요.\n\n[Galaxy S25 Ultra](/products/smartphone/90000126?variant=902)'
  const compare = { ...post, category: 'compare', body, excerpt: body }
  const { route } = presentation.communityComparisonDevice(body)
  assert.deepEqual(route, { path: '/products/smartphone/90000126', query: { variant: '902' } })
  assert.equal(presentation.communityComparisonDevice(body.replace('/products', '//example.com/products')), null)
  assert.equal(presentation.communityComparisonDevice(body.replace('?variant=902', '')), null)

  const detail = publicView({ fetchEditorial: async () => ({ data: compare }) }, compare.id)
  const list = publicView({ fetchEditorial: async () => ({ data: [compare] }) })
  assert.match(await render(detail, { channel: 'community' }), /함께 비교한 기기 · Galaxy S25 Ultra/)
  const feed = await render(list, { channel: 'community' })
  assert.match(feed, /두 모델을 보고 있어요/)
  assert.doesNotMatch(feed, /\[Galaxy S25 Ultra\]/)
})

test('missing and unavailable editorial APIs render distinct recovery states', async () => {
  for (const status of [404, 503]) {
    const component = publicView({ fetchEditorial: async () => { throw { status } } }, post.id)
    const html = await render(component, { channel: 'community' })
    assert(html.includes(status === 404 ? '공개된 게시물을 찾을 수 없습니다.' : '게시물을 불러오지 못했습니다.'))
    assert.equal(html.includes('다시 불러오기'), status !== 404)
    assert(!html.includes(post.title))
  }
})

test('administrator publishing tool lists both visibility states and includes a real draft form', async () => {
  const component = load('components/AdminEditorial.vue', {
    vue: renderingVue, './AppButton.vue': { __esModule: true, default: button }, '../data/editorial': data,
    '../api/admin': { fetchAdminEditorial: async channel => {
      assert.equal(channel, 'community')
      return { data: [{ ...post, active: true }, { ...post, id: 'hidden', title: '비공개 초안', active: false }] }
    } }
  }).default
  const html = await render(component)
  for (const text of ['콘텐츠 발행 도구', post.title, '비공개 초안', '게시물 작성', '<form', 'editorial-title']) assert(html.includes(text), text)
})
