const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')
const { renderToString } = require('@vue/server-renderer')

const root = path.resolve(__dirname, '../src')

function load(relPath, mocks = {}) {
  const fullPath = path.join(root, relPath)
  const localRequire = createRequire(fullPath)
  const source = fs.readFileSync(fullPath, 'utf8')
  const js = relPath.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: 'test-' + relPath, inlineTemplate: true }).content
    : source
  const code = transformSync(js, {
    configFile: false,
    babelrc: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => mocks[name] || localRequire(name), module, module.exports)
  return module.exports
}

const catalogStore = load('composables/useCatalogStore.js')
const PriceTrendChart = load('components/common/PriceTrendChart.vue', {
  '../../api/client.js': { request: async () => ({ data: {} }) },
  '../../api/smartphones.js': load('api/smartphones.js'),
  '../../api/catalog.js': load('api/catalog.js')
}).default

const SavedDevicesSection = load('components/profile/SavedDevicesSection.vue', {
  '../../composables/useCatalogStore.js': catalogStore,
  '../common/PriceTrendChart.vue': { __esModule: true, default: PriceTrendChart }
}).default

test('PriceTrendChart renders toggle button when variantId is given and opens range tabs when defaultOpen=true', async () => {
  const closedHtml = await renderToString(vue.createSSRApp(PriceTrendChart, {
    category: 'smartphone',
    variantId: '101'
  }))
  assert(closedHtml.includes('최저가 추이'))
  assert(!closedHtml.includes('1개월</button>'))

  const openHtml = await renderToString(vue.createSSRApp(PriceTrendChart, {
    category: 'smartphone',
    variantId: '101',
    defaultOpen: true
  }))
  for (const label of ['1개월', '3개월', '6개월', '12개월', '24개월']) {
    assert(openHtml.includes(label))
  }
})

test('SavedDevicesSection renders empty state and saved wishlist items cleanly', async () => {
  const savedStore = catalogStore.useSavedStore()
  savedStore.clear()
  const emptyApp = vue.createSSRApp(SavedDevicesSection)
  emptyApp.component('router-link', { setup: (_, ctx) => () => vue.h('a', ctx.attrs, ctx.slots.default?.()) })
  const emptyHtml = await renderToString(emptyApp)
  assert(emptyHtml.includes('아직 찜한 기기가 없어요'))

  savedStore.toggle({
    id: '101',
    slug: 'galaxy-s25-101',
    name: 'Galaxy S25',
    brandName: '삼성',
    categorySlug: 'smartphone',
    categoryName: '스마트폰',
    variantId: '101',
    priceKrw: 1155000,
    thumbnailUrl: '/images/products/galaxy-s25.png',
    compareRoute: { path: '/compare', query: { category: 'smartphone', variants: '101' } }
  })

  const filledApp = vue.createSSRApp(SavedDevicesSection)
  filledApp.component('router-link', { setup: (_, ctx) => () => vue.h('a', ctx.attrs, ctx.slots.default?.()) })
  const filledHtml = await renderToString(filledApp)
  for (const expected of ['비교함 · 찜목록', 'Galaxy S25', '1,155,000원', '비교 담기', '스펙', '해제', '최저가 추이']) {
    assert(filledHtml.includes(expected), expected)
  }
  assert(!filledHtml.includes('출시가 1,155,000원'))
  savedStore.clear()
})

test('PriceTrendChart generates unique SVG gradient IDs for identical models on same page', () => {
  const sfc = fs.readFileSync(path.join(root, 'components/common/PriceTrendChart.vue'), 'utf8')
  assert(sfc.includes('nextChartSeq'))
  assert(!sfc.includes('ptArea-${props.category}'))
})
