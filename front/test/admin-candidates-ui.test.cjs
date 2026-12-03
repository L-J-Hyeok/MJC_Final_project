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
    ? compileScript(parse(source).descriptor, { id: 'test-admin', inlineTemplate: true }).content
    : source
  const code = transformSync(js, {
    configFile: false,
    babelrc: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')]
  }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => mocks[name] || require(name), module, module.exports)
  return module.exports
}

const appButtonComponent = load('components/AppButton.vue').default
const statusPanelComponent = load('components/StatusPanel.vue', {
  './AppButton.vue': { __esModule: true, default: appButtonComponent }
}).default
const priceHealthComponent = load('components/AdminPriceHealth.vue').default
const workspaceSignalsComponent = load('components/AdminWorkspaceSignals.vue').default
const safeLinkMock = { safeDeviceLink: v => /^https?:\/\//i.test(String(v || '').trim()) ? String(v).trim() : null }
const reviewDeskComponent = load('components/AdminReviewDesk.vue', {
  '../utils/deviceDetail': safeLinkMock
}).default

const adminView = load('views/AdminCandidatesView.vue', {
  'vue-router': { useRoute: () => ({ query: {}, fullPath: '/admin' }), useRouter: () => ({ replace: async () => {} }) },
  vuex: { useStore: () => ({ dispatch: async () => {} }) },
  '../composables/useHomeTheme': { useHomeTheme: () => ({ isWhite: false }) },
  '../api/messages': { authMessage: () => '로그아웃에 실패했습니다.' },
  '../utils/deviceDetail': safeLinkMock,
  '../components/AdminPriceHealth.vue': { __esModule: true, default: priceHealthComponent },
  '../components/AdminWorkspaceSignals.vue': { __esModule: true, default: workspaceSignalsComponent },
  '../components/AdminReviewDesk.vue': { __esModule: true, default: reviewDeskComponent },
  '../components/AdminManagementSettings.vue': { __esModule: true, default: {render:()=>null} },
  '../components/CommunityModeration.vue': { __esModule: true, default: {render:()=>null} },
  '../components/AdminEditorial.vue': { __esModule: true, default: { render: () => null } },
  '../components/CommunityModeration.vue': { __esModule: true, default: { render: () => null } },
  '../components/AppButton.vue': { __esModule: true, default: appButtonComponent },
  '../components/StatusPanel.vue': { __esModule: true, default: statusPanelComponent },
  '../api/admin': {
    fetchAdminSession: async () => ({ data: { admin: true, review_persistence_enabled: true } }),
    fetchAdminCandidates: async () => ({ data: { items: [], overall_summary: {}, filtered_total: 0 } }),
    fetchAdminCandidateDetail: async () => ({ data: {} }),
    submitCandidateReview: async () => ({ data: {} }),
    registerAdminCandidate: async () => ({ data: {} }),
  }
}).default

async function renderComponent(component, props = {}) {
  const app = vue.createSSRApp(component, props)
  for (const name of ['v-card', 'v-alert', 'v-icon', 'v-btn', 'router-link', 'AppButton', 'StatusPanel']) {
    app.component(name, {
      setup: (_, ctx) => () => vue.h('div', ctx.attrs, ctx.slots.default?.())
    })
  }
  return renderToString(app)
}

test('router maps /admin to AdminCandidatesView with requiresAuth', () => {
  const routerSource = fs.readFileSync(path.join(root, 'router/index.js'), 'utf8')
  assert.ok(routerSource.includes("path:'/admin'"))
  assert.ok(routerSource.includes("import('../views/AdminCandidatesView.vue')"))
  assert.ok(routerSource.includes("requiresAuth:true"))
})

test('AdminCandidatesView renders access denied when unauthorized', async () => {
  const html = await renderComponent(adminView, {
    initialAccessDenied: true,
  })
  assert.ok(html.includes('관리자 권한이 필요합니다'))
  assert.ok(html.includes('홈으로 돌아가기'))
})

test('test2 retains shared controls and exposes accessible sidebar and selected version', async () => {
  const html = await renderComponent(adminView, { test2: true, initialSession: { admin: true }, initialData: { items: [] } })
  for (const label of ['운영 홈', '콘텐츠 발행', '이용 추이', '추천 결과 점검', '기기목록 검수 작업함', '회원 운영', '메뉴 편집', '공개 모델']) assert.ok(html.includes(label), label)
  assert.ok(html.includes('aria-controls="admin-side-nav"'))
  assert.ok(html.includes('aria-expanded="false"'))
  assert.ok(!html.includes('대시보드 버전')); assert.ok(!html.includes('>test1<'))
  assert.match(html, /<aside class="workspace-side">/)
  assert.ok(html.includes('가격 수집 상태'))
  assert.ok(html.includes('먼저 확인할 일'))
  assert.doesNotMatch(html, /수동 최저가 스냅샷 기록|AI 추천 결과 상태 분포|가격 스냅샷 커버리지/)
})

test('test2 separates report evidence counts from the administrator decision', async () => {
  const html = await renderComponent(reviewDeskComponent, {
    checkedAt: '2026-11-12',
    summary: { total: 287, by_verification_status: { VERIFIED: 65, REVIEW_REQUIRED: 220, REJECTED: 2 } },
    items: [],
    filters: { q: '', kind: 'all', brand: 'all', verification_status: 'all', admin_status: 'all', offset: 0, limit: 30 },
  })
  assert.match(html, /보고서 기준 2026\. 11\. 12\./)
  for (const [label, total] of [['보고서 후보', 287], ['공식 근거 확인', 65], ['자료 보완 필요', 220], ['검증 기준 미충족', 2]]) {
    assert.ok(html.includes(`<span>${label}</span><strong>${total}건</strong>`), label)
  }
  assert.match(html, /관리자 결정은 별도로 기록됩니다/)
  assert.doesNotMatch(html, /\(VERIFIED\)|\(REVIEW_REQUIRED\)/)
})

test('test2 filters recent recommendation records by outcome apart from the totals', async () => {
  const html = await renderComponent(workspaceSignalsComponent, {
    section: 'analytics',
    initialOutcome: 'failed',
    overview: {
      recommendations: {
        total: 2,
        by_status: { failed: 1, keep: 1 },
        recent: [{ id: 1, status: 'failed', budget_krw: 100 }, { id: 2, status: 'keep', budget_krw: 200 }],
      }
    }
  })
  assert.match(html, /최근 최대 8건 중 처리 실패 1건/)
  assert.match(html, /평균 예산은 최근 최대 300건 중 예산이 입력된 요청/)
  assert.match(html, /예산 100원/)
  assert.doesNotMatch(html, /예산 200원|AI 추천 결과 상태 분포|가격 스냅샷 커버리지/)
})

test('price health uses the latest persisted observation and distinguishes missing and stale records', async () => {
  const html = await renderComponent(priceHealthComponent, {
    generatedAt: '2026-11-19T00:00:00Z',
    categories: [
      { code: 'smartphone', label: '스마트폰', models: 10, price_points: 20, latest_observed_at: '2026-11-18T22:00:00Z' },
      { code: 'tablet', label: '태블릿', models: 3, price_points: 1, latest_observed_at: '2026-11-12T00:00:00Z' },
      { code: 'laptop', label: '노트북', models: 2, price_points: 0, latest_observed_at: null },
      { code: 'speaker', label: '스피커', models: 0, price_points: 0, latest_observed_at: null },
    ],
  })
  for (const label of ['최근 7일 내', '7일 이상 경과', '관측치 없음', '집계 대상 없음']) {
    assert.ok(html.includes(label), label)
  }
  assert.ok(!html.includes('가격 관리'))
})

test('unverified session renders no administrative controls in either version', async () => {
  for (const test2 of [false, true]) {
    const html = await renderComponent(adminView, { test2 })
    assert.ok(!html.includes('사용자 메뉴 설정'))
    assert.ok(!html.includes('관리자 인증'))
    assert.ok(!html.includes('사이트 공지사항 관리'))
  }
})

test('AdminCandidatesView renders KPI cards, tabs, candidate list and review detail', async () => {
  const sampleCandidate = {
    candidate_id: 'new_model__samsung__SM-F958N',
    candidate_kind: 'new_model',
    brand: 'samsung',
    model_name: 'Galaxy Z Fold Special Edition',
    domestic_model_number: 'SM-F958N',
    released_on_kr: '2024-10-25',
    storage_gb: 512,
    ram_gb: 16,
    color: '블랙 쉐도우',
    launch_price_krw: 2789600,
    channel: 'standard',
    sku_example: 'SM-F958NZKAKOO',
    verification_status: 'VERIFIED',
    verification_reason: '공식 SKU 및 출시일 검증 완료',
    approval_eligible: true,
    official_sources: [
      'https://www.samsung.com/sec/smartphones/galaxy-z-fold6-se-f958/SM-F958NZKAKOO/',
      'https://news.samsung.com/kr/삼성전자-갤럭시-z-폴드-스페셜-에디션-국내-출시-2'
    ],
    duplicate_check: {
      is_duplicate: false,
      detail: '기존 DB와 중복 없음'
    },
    admin_review: {
      admin_status: 'pending',
      history: []
    }
  }

  const sampleSummary = {
    total: 287,
    by_verification_status: { VERIFIED: 65, REVIEW_REQUIRED: 220, REJECTED: 2 },
    by_admin_status: { pending: 287, approved: 0, held: 0, rejected: 0 },
    by_candidate_kind: {
      new_model: 2,
      new_variant: 206,
      review_model: 8,
      db_pending_model: 13,
      db_pending_variant: 58
    }
  }

  const html = await renderComponent(adminView, {
    initialSession: { admin: true, review_persistence_enabled: true },
    initialData: {
      overall_summary: sampleSummary,
      filtered_total: 1,
      items: [sampleCandidate]
    },
    initialSelected: sampleCandidate,
    initialAccessDenied: false
  })

  // Title and header
  assert.ok(html.includes('스마트폰 후보 검수 대시보드'))
  assert.ok(html.includes('ADMIN CANDIDATE REVIEW · PHASE 3'))

  // KPI cards
  assert.ok(html.includes('287건'))
  assert.ok(html.includes('65건'))
  assert.ok(html.includes('220건'))

  // Kind tabs
  assert.ok(html.includes('전체 후보'))
  assert.ok(html.includes('신규 모델 후보'))
  assert.ok(html.includes('기존 모델 추가 옵션'))
  assert.ok(html.includes('추가 검토 모델'))
  assert.ok(html.includes('DB 승인 대기 제품'))

  // Candidate row in list
  assert.ok(html.includes('Galaxy Z Fold Special Edition'))
  assert.ok(html.includes('SM-F958N'))
  assert.ok(html.includes('블랙 쉐도우'))
  assert.ok(html.includes('512GB'))
  assert.ok(html.includes('DB 중복 없음'))

  // Detail panel
  assert.ok(html.includes('기존 DB 중복 검사 결과'))
  assert.ok(html.includes('공식 검증 결과 (VERIFIED)'))
  assert.ok(html.includes('공식 출처 URL'))
  assert.ok(html.includes('https://www.samsung.com/sec/smartphones/galaxy-z-fold6-se-f958/SM-F958NZKAKOO/'))
  assert.ok(html.includes('승인 (후보 승인)'))
  assert.ok(html.includes('보류'))
  assert.ok(html.includes('거절'))

  // Registration section (Phase 4)
  assert.ok(html.includes('MySQL 카탈로그 DB 등록 (Phase 4)'))
  assert.ok(html.includes('DB 미등록'))
})

test('AdminCandidatesView renders DB registration button when candidate is approved and verified', async () => {
  const approvedCandidate = {
    candidate_id: 'new_model__samsung__SM-F958N',
    candidate_kind: 'new_model',
    brand: 'samsung',
    model_name: 'Galaxy Z Fold Special Edition',
    domestic_model_number: 'SM-F958N',
    released_on_kr: '2024-10-25',
    storage_gb: 512,
    ram_gb: 16,
    color: '블랙 쉐도우',
    verification_status: 'VERIFIED',
    verification_reason: '공식 SKU 및 출시일 검증 완료',
    approval_eligible: true,
    official_sources: ['https://www.samsung.com/sec/smartphones/galaxy-z-fold6-se-f958/SM-F958NZKAKOO/'],
    duplicate_check: { is_duplicate: false, detail: '중복 없음' },
    admin_review: {
      admin_status: 'approved',
      latest_reason: '공식 확인 완료',
      history: []
    },
    registration: null,
    registration_readiness: {
      ready: true,
      status: 'ready_to_register',
      code: 'READY',
      reason: '공식 검증 및 관리자 승인이 완료되어 DB 비공개 등록이 가능합니다.'
    }
  }

  const html = await renderComponent(adminView, {
    initialSession: { admin: true, review_persistence_enabled: true },
    initialData: {
      overall_summary: { total: 1 },
      filtered_total: 1,
      items: [approvedCandidate]
    },
    initialSelected: approvedCandidate,
    initialAccessDenied: false
  })

  assert.ok(html.includes('DB 등록 가능'))
  assert.ok(html.includes('DB 등록 실행 (비공개 등록)'))
})

test('AdminCandidatesView renders registered badge and details when already registered', async () => {
  const registeredCandidate = {
    candidate_id: 'new_model__samsung__SM-F958N',
    candidate_kind: 'new_model',
    brand: 'samsung',
    model_name: 'Galaxy Z Fold Special Edition',
    domestic_model_number: 'SM-F958N',
    released_on_kr: '2024-10-25',
    storage_gb: 512,
    ram_gb: 16,
    color: '블랙 쉐도우',
    verification_status: 'VERIFIED',
    verification_reason: '공식 SKU 및 출시일 검증 완료',
    approval_eligible: true,
    duplicate_check: { is_duplicate: false, detail: '중복 없음' },
    admin_review: {
      admin_status: 'approved',
      latest_reason: '공식 확인 완료',
      history: []
    },
    registration: {
      status: 'registered',
      target_table: 'smartphones',
      inserted_id: 90000201,
      registered_at: '2026-11-13T03:30:00.000Z',
      registered_by: { id: '1', email: 'admin@kikirowum.test' }
    }
  }

  const html = await renderComponent(adminView, {
    initialSession: { admin: true, review_persistence_enabled: true },
    initialData: {
      overall_summary: { total: 1 },
      filtered_total: 1,
      items: [registeredCandidate]
    },
    initialSelected: registeredCandidate,
    initialAccessDenied: false
  })

  assert.ok(html.includes('DB 등록 완료 (#90000201)'))
  assert.ok(html.includes('DB 등록 완료 (비공개 draft)'))
  assert.ok(html.includes('smartphones'))
  assert.ok(html.includes('#90000201'))
})
