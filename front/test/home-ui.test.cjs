const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')
const { renderToString } = require('@vue/server-renderer')

const root = path.resolve(__dirname, '../src')

function load(file, mocks = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const js = file.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: `test-${path.basename(file, '.vue')}`, inlineTemplate: true }).content
    : source
  const code = transformSync(js, {
    configFile: false,
    babelrc: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => mocks[name] || require(name), module, module.exports)
  return module.exports
}

const imageMocks = {
  '../assets/home/hero-platform.jpg': '/mock/hero-platform.jpg',
  '../assets/home/hero-smartphones.jpg': '/mock/hero-smartphones.jpg',
  '../assets/home/hero-compare.jpg': '/mock/hero-compare.jpg',
  '../assets/home/hero-pc-fit.jpg': '/mock/hero-pc-fit.jpg'
}

const heroSlideshowComponent = load('components/HeroSlideshow.vue', imageMocks).default
const useHomeThemeMod = load('composables/useHomeTheme.js')
const useCatalogStoreMod = load('composables/useCatalogStore.js')
const heroMemberCardComponent = load('components/home/HeroMemberCard.vue', {
  '../../utils/deviceImages.js': {
    resolveDeviceImage: ({ model_name, image_url }) => {
      if (image_url) return image_url
      if (String(model_name || '').includes('Galaxy S25 Ultra')) return '/images/official/galaxy-s25-ultra.png'
      return null
    }
  }
}).default

const stubCanvasComponent = {
  setup() {
    return () => vue.h('div', { class: 'stub-webgl-stage' })
  }
}

const communityPresentationMod = load('utils/communityPresentation.js')
const homeNoticeTickerComponent = load('components/home/HomeNoticeTicker.vue').default
const homeDriftWallComponent = load('components/home/HomeDriftWall.vue', {
  '../../utils/communityPresentation.js': communityPresentationMod
}).default
const homeLiveAiPanelComponent = load('components/home/HomeLiveAiPanel.vue', {
  '../../api/client.js': {
    request: async () => ({ data: null })
  }
}).default

const homeViewComponent = load('views/HomeView.vue', {
  ...imageMocks,
  '../components/HeroSlideshow.vue': { __esModule: true, default: heroSlideshowComponent },
  '../components/home/AuraRibbonBg.vue': { __esModule: true, default: stubCanvasComponent },
  '../components/home/HeroNeonGlobe.vue': { __esModule: true, default: stubCanvasComponent },
  '../components/home/HeroMemberCard.vue': { __esModule: true, default: heroMemberCardComponent },
  '../components/home/HomeNoticeTicker.vue': { __esModule: true, default: homeNoticeTickerComponent },
  '../components/home/HomeDriftWall.vue': { __esModule: true, default: homeDriftWallComponent },
  '../components/home/HomeLiveAiPanel.vue': { __esModule: true, default: homeLiveAiPanelComponent },
  '../composables/useHomeTheme.js': useHomeThemeMod,
  '../composables/useCatalogStore.js': useCatalogStoreMod,
  '../api/unifiedCatalog.js': {
    fetchUnifiedCatalog: async () => ({ products: [], totalCount: 108, categoryCounts: {} })
  },
  '../api/client.js': {
    request: async () => ({ data: null })
  },
  '../styles/home-theme.css': {},
  'vue-router': {
    useRouter: () => ({ push: () => {}, replace: () => {} })
  },
  'vuex': { useStore: () => ({ state: { user: null } }) }
}).default

function serializeToHref(to) {
  if (typeof to === 'string') return to
  if (to && typeof to === 'object') {
    const p = to.path || '/products'
    const q = to.query
      ? Object.entries(to.query)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
          .join('&')
      : ''
    return q ? `${p}?${q}` : p
  }
  return '#'
}

async function renderComponent(comp, props = {}) {
  const app = vue.createSSRApp(comp, props)
  app.component('HeroSlideshow', heroSlideshowComponent)
  app.component('router-link', {
    props: ['to'],
    setup: (p, ctx) => () => vue.h('a', { href: serializeToHref(p.to), ...ctx.attrs }, ctx.slots.default?.())
  })
  app.component('RouterLink', {
    props: ['to'],
    setup: (p, ctx) => () => vue.h('a', { href: serializeToHref(p.to), ...ctx.attrs }, ctx.slots.default?.())
  })
  return await renderToString(app)
}

test('HeroSlideshow renders Slide 1 (통합 IT 플랫폼) and carousel accessibility controls', async () => {
  const html = await renderComponent(heroSlideshowComponent, { initialIndex: 0 })
  assert.ok(html.includes('aria-roledescription="carousel"'))
  assert.ok(html.includes('내 생활과 예산에 맞는 IT기기'))
  assert.ok(html.includes('href="/recommend"'))
  assert.ok(html.includes('href="/compare"'))
  assert.ok(html.includes('이전 슬라이드'))
  assert.ok(html.includes('다음 슬라이드'))
  assert.ok(html.includes('일시정지'))
})

test('HeroSlideshow renders Slide 2 (AI 스마트폰 추천) with explicit smartphone-only scope', async () => {
  const html = await renderComponent(heroSlideshowComponent, { initialIndex: 1 })
  assert.ok(html.includes('AI 맞춤형 스마트폰 추천'))
  assert.ok(html.includes('현재 실제 AI 추천 지원 범위는 스마트폰입니다'))
  assert.ok(html.includes('AI 추천 시작'))
  assert.ok(html.includes('href="/recommend"'))
})

test('HeroSlideshow renders Slide 3 (상세 스펙 비교) with direct compare CTA', async () => {
  const html = await renderComponent(heroSlideshowComponent, { initialIndex: 2 })
  assert.ok(html.includes('제품별 주요 사양과 차이를'))
  assert.ok(html.includes('기기 비교 시작'))
  assert.ok(html.includes('href="/compare"'))
})

test('HeroSlideshow renders Slide 4 (PC-FIT) as live service with /pc link', async () => {
  const html = await renderComponent(heroSlideshowComponent, { initialIndex: 3 })
  assert.ok(html.includes('PC-FIT'))
  assert.ok(html.includes('12대 호환성 자동 검증 · 바로 이용 가능'))
  assert.ok(html.includes('AI 조립 PC 8부품 맞춤 추천을 바로 이용할 수 있습니다'))
  assert.ok(html.includes('href="/pc"'))
  assert.ok(html.includes('theme-dark'))
})

test('HeroSlideshow renders clean fallback frame when an image source is missing/failed', async () => {
  const brokenSlides = [
    {
      id: 'broken-slide',
      shortLabel: '테스트 슬라이드',
      theme: 'light',
      upcoming: false,
      eyebrow: 'TEST',
      statusBadge: '테스트',
      headline: '이미지 폴백 확인',
      description: '설명 텍스트',
      categoryTag: '테스트 기기',
      image: '',
      imageAlt: '대체 텍스트',
      ctas: [{ label: '이동', to: '/compare', variant: 'primary' }]
    }
  ]
  const html = await renderComponent(heroSlideshowComponent, { slides: brokenSlides })
  assert.ok(html.includes('slide-image-fallback'))
  assert.ok(html.includes('제품 비주얼을 불러오지 못했습니다'))
  assert.ok(!html.includes('<img'))
})

test('HomeView includes Section A (AI 추천), Section B (스펙 비교), Section C (PC-FIT), Section D (CTA) without legacy filler', async () => {
  const html = await renderComponent(homeViewComponent)
  // Scoped theme attribute
  assert.ok(html.includes('data-home-theme="dark"'))
  // Notice Ticker below navbar
  assert.ok(html.includes('notice-ticker'))
  assert.ok(html.includes('다나와 24시간 자동 시세 동기화'))
  // Section A (Auto-Demo + Live AI)
  assert.ok(html.includes('예산과 일상에 맞춘'))
  assert.ok(html.includes('live-ai-panel'))
  assert.ok(html.includes('AUTO DEMO'))
  // Section B (Frameless 3D Drift Wall)
  assert.ok(html.includes('주요 사양을 나란히'))
  assert.ok(html.includes('2~3대 동시 비교 · 차이 항목 하이라이트'))
  assert.ok(html.includes('drift-wall-root'))
  assert.ok(html.includes('/images/official/variants/smartphone/sm-s938n/titanium-black.png'))
  assert.ok(html.includes('조립 PC →'))
  assert.ok(html.includes('href="/pc"'))
  // Drift Wall cards link to product detail/catalog, not compare
  assert.ok(html.includes('상세 →'))
  assert.ok(!html.includes('>비교 →<'))
  // Section C
  assert.ok(html.includes('조립 PC · PC-FIT 바로가기 →'))
  assert.ok(html.includes('PC-FIT INTEGRATION · 실시간 호환성 검사'))
  assert.ok(html.includes('CPU · GPU · 메인보드 · 파워 부품 간 호환성 자동 검증'))
  // Section D
  assert.ok(html.includes('나에게 맞는 IT기기 탐색, 지금 시작하세요.'))
  // No fabricated % score leakage on client preview
  assert.ok(!html.includes('% 적합'))
  // Removed redundant sections
  assert.ok(!html.includes('기기별 지원 현황'))
})

test('HomeView handles guest and logged-in utility navigation cleanly', async () => {
  const guestHtml = await renderComponent(homeViewComponent, { user: null })
  assert.ok(guestHtml.includes('게스트 · 스펙 비교 이용 가능'))
  assert.ok(guestHtml.includes('href="/login"'))
  assert.ok(guestHtml.includes('href="/register"'))

  const authHtml = await renderComponent(homeViewComponent, {
    user: { id: 3, email: 'jihoon@example.com', name: '김지훈' }
  })
  assert.ok(authHtml.includes('김지훈'))
  assert.ok(authHtml.includes('href="/profile#my-devices"'))
  assert.ok(authHtml.includes('href="/profile"'))
  assert.ok(authHtml.includes('href="/history"'))
})

test('HomeView Option 1 HeroMemberCard enforces login-only visibility, dynamic setup CTAs, specs/preferences, and XSS/URL safety', async () => {
  // 1) Guest: never renders HeroMemberCard
  const guestHtml = await renderComponent(homeViewComponent, { user: null })
  assert.ok(!guestHtml.includes('hmc-card'))
  assert.ok(!guestHtml.includes('맞춤 대시보드'))

  // 2) Logged-in right after signup (empty profile & devices): shows dynamic setup CTAs and masks raw email
  const emptyHtml = await renderComponent(homeViewComponent, {
    user: { id: 42, email: 'newuser@example.com' },
    memberSummary: { profile: { confirmed_at: null, common: {}, smartphone: {} }, devices: [], offer: null }
  })
  assert.ok(emptyHtml.includes('hmc-card'))
  assert.ok(emptyHtml.includes('지금 성향 설정하러 가기'))
  assert.ok(emptyHtml.includes('href="/profile#preferences"'))
  assert.ok(emptyHtml.includes('현재 사용 기기 등록'))
  assert.ok(emptyHtml.includes('ne****님의 맞춤 대시보드'))
  assert.ok(!emptyHtml.includes('newuser@example.com님의 맞춤 대시보드'))

  // 3) Logged-in fully configured: shows phone photo, model name, specs, saved preferences, and quick actions
  const readyHtml = await renderComponent(homeViewComponent, {
    user: { id: 7, email: 'minsu@example.com', name: '민수' },
    memberSummary: {
      profile: {
        confirmed_at: '2026-11-24T00:00:00.000Z',
        common: { spending_style: 'balanced', usages: ['camera', 'gaming'] },
        smartphone: { priorities: ['camera', 'battery'], preferred_brands: ['samsung'], min_storage_gb: 256 }
      },
      devices: [
        {
          id: '101',
          category: 'smartphone',
          variant_id: '501',
          source: 'catalog',
          product: {
            smartphone_id: '11',
            brand: 'Samsung',
            model_name: 'Galaxy S25 Ultra',
            storage_gb: 256,
            ram_gb: 12,
            color: '티타늄 블랙',
            released_on_kr: '2025-02-07'
          }
        }
      ],
      offer: { current_device: { owned_device_id: '101' } }
    }
  })
  assert.ok(readyHtml.includes('/images/official/galaxy-s25-ultra.png'))
  assert.ok(readyHtml.includes('Galaxy S25 Ultra'))
  assert.ok(readyHtml.includes('/products/smartphone/11'))
  assert.ok(readyHtml.includes('균형 중심'))
  assert.ok(readyHtml.includes('우선: 카메라 · 배터리'))
  assert.ok(readyHtml.includes('href="/upgrade?device=101"'))
  assert.ok(readyHtml.includes('보유 1대 · 성향 연동'))

  // 4) Security: escapes HTML in manual model names and rejects javascript: image URLs
  const xssHtml = await renderComponent(homeViewComponent, {
    user: { id: 9, email: 'sec@example.com', name: '보안테스트' },
    memberSummary: {
      profile: { confirmed_at: null, common: {}, smartphone: {} },
      devices: [
        {
          id: '202',
          category: 'smartphone',
          source: 'manual',
          manual_brand: '<script>alert(1)</script>',
          manual_model_name: '<img src=x onerror=alert(1)>',
          product: { brand: 'X', model_name: '<img src=x onerror=alert(1)>', image_url: 'javascript:alert(1)' }
        }
      ],
      offer: null
    }
  })
  assert.ok(!xssHtml.includes('<script>alert(1)</script>'))
  assert.ok(!xssHtml.includes('javascript:alert(1)'))
  assert.ok(xssHtml.includes('&lt;img src=x onerror=alert(1)&gt;'))
})
