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
  const value = typeof source === 'function' ? source() : source.map(vue.unref)
  let cleanup
  const task = callback(value, undefined, fn => { cleanup = fn })
  vue.onServerPrefetch(() => task)
  vue.onUnmounted(() => cleanup?.())
  return () => cleanup?.()
} }

function load(file, mocks = {}) {
  const source = fs.readFileSync(path.resolve(__dirname, '../src', file), 'utf8')
  const script = file.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: 'editorial-test', inlineTemplate: true }).content : source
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
function publicView(api, id = '') {
  return load('views/EditorialView.vue', {
    vue: renderingVue, 'vue-router': { useRoute: () => ({ params: { id } }) },
    '../api/admin': api, '../data/editorial': data,
    '../components/CommunityComments.vue': { __esModule: true, default: comments }
  }).default
}
const post = { id: 'test-post', title: '테스트 발행물', category: 'buying',
  body: '<script>alert("test")</script>', excerpt: '목록 요약', published_at: '2026-11-19T00:00:00Z' }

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
  }
})

test('story detail escapes stored text and makes the unavailable comment registration explicit', async () => {
  const component = publicView({ fetchEditorial: async (channel, id) => {
    assert.equal(channel, 'community'); assert.equal(id, post.id); return { data: post }
  } }, post.id)
  const html = await render(component, { channel: 'community' })
  assert(html.includes('&lt;script&gt;'))
  assert(!html.includes('<script>'))
  assert(html.includes('댓글 등록 기능은 개발 예정입니다.'))
  assert(html.includes('disabled'))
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
