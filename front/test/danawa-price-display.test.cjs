const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')
const { renderToString } = require('@vue/server-renderer')

const root = path.resolve(__dirname, '../src')

function loadSfcOrModule(relPath, cache = {}) {
  if (cache[relPath]) return cache[relPath]
  const absPath = path.join(root, relPath)
  const source = fs.readFileSync(absPath, 'utf8')
  if (relPath.endsWith('.json')) {
    cache[relPath] = JSON.parse(source)
    return cache[relPath]
  }
  const js = relPath.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: 'test-' + relPath, inlineTemplate: true }).content
    : source
  const code = transformSync(js, {
    cwd: path.resolve(__dirname, '..'),
    configFile: false,
    babelrc: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs', { paths: [path.resolve(__dirname, '../node_modules')] })],
  }).code
  const module = { exports: {} }
  const customRequire = (reqPath) => {
    if (reqPath.startsWith('.')) {
      let resolvedAbs = path.resolve(path.dirname(absPath), reqPath)
      if (!fs.existsSync(resolvedAbs) && fs.existsSync(`${resolvedAbs}.js`)) {
        resolvedAbs = `${resolvedAbs}.js`
      }
      const resolvedRel = path.relative(root, resolvedAbs)
      return loadSfcOrModule(resolvedRel, cache)
    }
    return require(reqPath)
  }
  new Function('require', 'module', 'exports', code)(customRequire, module, module.exports)
  cache[relPath] = module.exports
  return module.exports
}

const SpecComparison = loadSfcOrModule('components/SpecComparison.vue').default
const RecommendationResult = loadSfcOrModule('components/RecommendationResult.vue').default
const priceDisplay = loadSfcOrModule('utils/priceDisplay.js')
const MallLookupBar = loadSfcOrModule('components/common/MallLookupBar.vue').default

async function renderSpecComparison(props) {
  const app = vue.createSSRApp(SpecComparison, props)
  for (const name of ['v-icon', 'v-card', 'v-btn']) {
    app.component(name, { setup: (_, ctx) => () => vue.h('div', ctx.attrs, ctx.slots.default?.()) })
  }
  return renderToString(app)
}

async function renderRecommendationResult(props) {
  const app = vue.createSSRApp(RecommendationResult, props)
  for (const name of ['v-card', 'v-alert', 'router-link']) {
    app.component(name, { setup: (_, ctx) => () => vue.h('div', ctx.attrs, ctx.slots.default?.()) })
  }
  return renderToString(app)
}

const ACTIVE_DANAWA_PRICE = {
  price_source: 'danawa_reference',
  price_label: '다나와 수집 당시 참고 가격',
  is_reference_price: true,
  purchase_verified: false,
  development_only: false,
  amount_krw: 918000,
  shipping_krw: null,
  total_krw: null,
  budget_basis_krw: null,
  source_name: '다나와 가격비교 (Mock 참고가)',
  danawa_product_url: 'https://prod.danawa.com/info/?pcode=33921003',
  checked_at: '2026-11-12T06:00:00.000Z',
  observed_at: '2026-11-12T06:00:00.000Z',
  expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
  warning: '다나와 수집 당시 참고 가격(참고용)입니다. 배송비·재고·결제 조건에 따라 실제 최종 결제가격과 다를 수 있으며, 예산 충족이나 교체 권장 확정 근거로 사용되지 않습니다.',
}

const EXPIRED_DANAWA_PRICE = {
  ...ACTIVE_DANAWA_PRICE,
  expires_at: new Date(Date.now() - 60 * 1000).toISOString(),
}

test('SpecComparison renders the price basis hour, Danawa link and disclaimer and hides expired prices', async () => {
  const html = await renderSpecComparison({
    category: 'smartphone',
    products: [
      {
        variant_id: '90001390',
        smartphone_id: '90000119',
        brand: 'samsung',
        model_name: 'Galaxy S24',
        domestic_model_number: 'SM-S921N',
        storage_gb: 256,
        color: '마블 그레이',
        price: ACTIVE_DANAWA_PRICE,
      },
      {
        variant_id: '90001391',
        smartphone_id: '90000119',
        brand: 'samsung',
        model_name: 'Galaxy S24',
        domestic_model_number: 'SM-S921N',
        storage_gb: 256,
        color: '코발트 바이올렛',
        price: EXPIRED_DANAWA_PRICE,
      },
    ],
  })

  assert.ok(html.includes('918,000원'))
  assert.ok(html.includes('2026년 11월 12일 15시 가격 기준'))
  assert.ok(!html.includes('모델·용량 기준 수집 당시 참고 가격'))
  assert.ok(html.includes('다나와 수집 당시 참고 가격'))
  assert.ok(html.includes('실제 최종 결제가격'))
  assert.ok(html.includes('https://prod.danawa.com/info/?pcode=33921003'))
  assert.ok(html.includes('다나와 상품 보기'))
  assert.ok(html.includes('가격 수집 시각'))
  assert.ok(html.includes('가격 정보 없음'))
})

test('RecommendationResult & upgrade comparison render 다나와 수집 당시 참고 가격 consistently without claiming purchase verification', async () => {
  const html = await renderRecommendationResult({
    result: {
      status: 'recommend',
      items: [
        {
          variant_id: '90001390',
          product: {
            model_name: 'Galaxy S24',
            domestic_model_number: 'SM-S921N',
            storage_gb: 256,
            ram_gb: 8,
            color: '마블 그레이',
          },
          price: ACTIVE_DANAWA_PRICE,
          comparison_with_owned: {
            comparable: true,
            fields: {
              price: {
                status: 'development_fallback_price',
                candidate_total_krw: 918000,
                price_source: 'danawa_reference',
                development_only: false,
              },
            },
          },
          reasons: [{ description: '저장 용량 조건 충족' }],
        },
      ],
    },
  })

  assert.ok(html.includes('다나와 수집 당시 참고 가격'))
  assert.ok(html.includes('918,000원'))
  assert.ok(html.includes('실제 최종 결제가격'))
  assert.ok(html.includes('https://prod.danawa.com/info/?pcode=33921003'))
  assert.ok(html.includes('다나와 상품 보기'))
  assert.ok(html.includes('수집 시각:'))
  assert.ok(html.includes('다나와 수집 당시 참고 가격'))
  assert.ok(!html.includes('검증된 판매가 · 배송비 포함'))
})

test('priceDisplay helper treats expired 24h prices strictly as null / 가격 정보 없음', () => {
  assert.equal(priceDisplay.formatPriceAmount(EXPIRED_DANAWA_PRICE, { emptyText: '가격 정보 없음' }), '가격 정보 없음')
  assert.equal(priceDisplay.getDanawaProductUrl(EXPIRED_DANAWA_PRICE), null)
  assert.equal(priceDisplay.formatPriceCheckedAt(EXPIRED_DANAWA_PRICE), '정보 없음')
  assert.equal(priceDisplay.formatPriceBasis(EXPIRED_DANAWA_PRICE), '가격 기준 시각 미확인')
})

test('comparison omits the seller disclosure even when historical offers are returned', async () => {
  const row = { observation_id:'1', seller_name:'쿠팡', amount_krw:800000, shipping_krw:null, observed_at:'2026-11-13T03:00:00Z', eligible:false, is_expired:false, danawa_product_url:'https://prod.danawa.com/info/?pcode=12345678' }
  const html = await renderSpecComparison({ category:'smartphone', products:[{
    variant_id:'1',model_name:'Galaxy S24',price:null,
    latest_prices_by_seller:[row,{...row,observation_id:'2',seller_name:'G마켓',is_expired:true}],
    seller_price_summary:{lowest:null,sellers:[{seller_key:'11st',seller_name:'11번가',status:'unknown'}]}
  },null] })
  assert.doesNotMatch(html, /판매처별 조회 가격|배송비 미확인|11번가: 가격 미확인|800,000/)
})

test('the live price lookup text is the only link and opens Danawa', async () => {
  for (const direct of ['https://prod.danawa.com/info/?pcode=12345678', 'https://www.coupang.com/vp/products/123']) {
    const html = await renderToString(vue.createSSRApp(MallLookupBar, { brand: 'Samsung', name: 'Galaxy S24', danawaUrl: direct }))
    assert.equal((html.match(/<a /g) || []).length, 1)
    assert.match(html, /<a [^>]*>\s*실시간 가격조회\s*<[/]a>/)
    assert.match(html, /target="_blank"/)
    assert.doesNotMatch(html, /쿠팡|네이버|coupang\.com|naver\.com/)
    assert.match(html, direct.includes('prod.danawa.com') ? /prod\.danawa\.com\/info/ : /search\.danawa\.com\/dsearch\.php\?k1=Samsung%20Galaxy%20S24/)
  }
  assert.equal(priceDisplay.formatPriceBasis({ observed_at: '2026-11-30T15:15:00Z' }), '2026년 12월 1일 0시 가격 기준')
})
