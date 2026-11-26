<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useStore } from 'vuex'
import { fetchUnifiedCatalog } from '../api/unifiedCatalog.js'
import { request } from '../api/client.js'
import { useHomeTheme } from '../composables/useHomeTheme.js'
import { useCompareStore, useSavedStore } from '../composables/useCatalogStore.js'
import AuraRibbonBg from '../components/home/AuraRibbonBg.vue'
import HeroNeonGlobe from '../components/home/HeroNeonGlobe.vue'
import HeroMemberCard from '../components/home/HeroMemberCard.vue'
import HeroTrophyStage from '../components/home/HeroTrophyStage.vue'
import '../styles/home-theme.css'

const props = defineProps({
  user: {
    type: Object,
    default: undefined,
  },
  memberSummary: {
    type: Object,
    default: undefined,
  },
})

const router = useRouter()
const vuexStore = useStore()
const themeStore = useHomeTheme()
const savedStore = useSavedStore()
const compareStore = useCompareStore()

const currentUser = computed(() => {
  if (props.user !== undefined) return props.user
  return vuexStore?.state?.user ?? null
})

const SLIDES = [
  { id: 'how', label: '01 · 개요' },
  { id: 'glue', label: '02 · 라인업 · DB' },
  { id: 'alerts', label: '03 · 맞춤 추천' },
  { id: 'explore', label: '04 · 예산 탐색' },
  { id: 'foot', label: '05 · 빠른 비교 · 마이페이지' },
]

const activeSlide = ref(0)
const isSnapMode = ref(
  typeof window !== 'undefined' ? window.innerWidth > 900 && window.innerHeight >= 640 : false,
)
let lockUntil = 0
let wheelAcc = 0

const allProducts = ref([])
const searchQuery = ref('')
const mountTrophyStage = ref(!isSnapMode.value)

// Logged-in member summary (strictly in-memory; never stored in localStorage/sessionStorage)
const memberProfile = ref(null)
const memberDevices = ref([])
const memberOffer = ref(null)
const memberLoading = ref(false)
let memberLoadSeq = 0
let memberAbortController = null

const effectiveMemberProfile = computed(() =>
  props.memberSummary !== undefined ? (props.memberSummary?.profile ?? null) : memberProfile.value,
)
const effectiveMemberDevices = computed(() =>
  props.memberSummary !== undefined
    ? (Array.isArray(props.memberSummary?.devices) ? props.memberSummary.devices : [])
    : memberDevices.value,
)
const effectiveMemberOffer = computed(() =>
  props.memberSummary !== undefined ? (props.memberSummary?.offer ?? null) : memberOffer.value,
)

function clearMemberState() {
  memberLoadSeq += 1
  if (memberAbortController) {
    memberAbortController.abort()
    memberAbortController = null
  }
  memberProfile.value = null
  memberDevices.value = []
  memberOffer.value = null
  memberLoading.value = false
}

async function loadMemberSummary(user) {
  if (props.memberSummary !== undefined) return
  if (!user || typeof window === 'undefined') {
    clearMemberState()
    return
  }
  if (memberAbortController) {
    memberAbortController.abort()
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  memberAbortController = controller
  const seq = ++memberLoadSeq
  const expectedIdentity = `${user.id ?? ''}:${user.email ?? ''}`
  memberLoading.value = true

  try {
    const signal = controller?.signal
    const [profRes, devRes, offerRes] = await Promise.allSettled([
      request('/api/profile', { signal }),
      request('/api/owned-devices?limit=50', { signal }),
      request('/api/upgrade-offer', { signal }),
    ])

    const activeIdentity = currentUser.value
      ? `${currentUser.value.id ?? ''}:${currentUser.value.email ?? ''}`
      : null
    if (seq !== memberLoadSeq || !activeIdentity || activeIdentity !== expectedIdentity) {
      return
    }

    const hitUnauthorized = [profRes, devRes, offerRes].some(
      (r) => r.status === 'rejected' && r.reason?.status === 401,
    )
    if (hitUnauthorized) {
      clearMemberState()
      return
    }

    memberProfile.value = profRes.status === 'fulfilled' ? (profRes.value?.data ?? null) : null
    memberDevices.value =
      devRes.status === 'fulfilled' && Array.isArray(devRes.value?.data) ? devRes.value.data : []
    memberOffer.value = offerRes.status === 'fulfilled' ? (offerRes.value?.data ?? null) : null
  } finally {
    if (seq === memberLoadSeq) {
      memberLoading.value = false
      if (memberAbortController === controller) {
        memberAbortController = null
      }
    }
  }
}

// Slide 1: Interactive 6-category DB breakdown (MJC real categories)
const selectedCatIdx = ref(0)
const DB_CATS = [
  {
    slug: 'smartphone',
    ico: '#ico-phone',
    lb: '스마트폰',
    fallbackCnt: 44,
    sample: 'iPhone 17 Pro Max · Galaxy S25 Ultra · Galaxy Z Fold7',
  },
  {
    slug: 'laptop',
    ico: '#ico-laptop',
    lb: '노트북',
    fallbackCnt: 49,
    sample: 'MacBook Pro 16 M4 · Galaxy Book5 Pro · LG gram Pro',
  },
  {
    slug: 'tablet',
    ico: '#ico-tab',
    lb: '태블릿',
    fallbackCnt: 31,
    sample: 'iPad Pro 13 (M5) · Galaxy Tab S11 Ultra · Legion Tab',
  },
  {
    slug: 'earbuds',
    ico: '#ico-audio',
    lb: '이어폰',
    fallbackCnt: 30,
    sample: 'AirPods Pro 3 · Galaxy Buds4 Pro · WF-1000XM6',
  },
  {
    slug: 'smartwatch',
    ico: '#ico-watch',
    lb: '스마트워치',
    fallbackCnt: 15,
    sample: 'Apple Watch Series 11 · Galaxy Watch9 · Watch Ultra 2',
  },
  {
    slug: 'speaker',
    ico: '#ico-speaker',
    lb: '스피커',
    fallbackCnt: 14,
    sample: 'JBL Charge 6 · LG xboom · Sony ULT FIELD 7',
  },
]

const totalCount = computed(() => allProducts.value.length || 183)

const dbRows = computed(() => {
  const counts = DB_CATS.map((c) => {
    const live = allProducts.value.filter((p) => p.category?.dbCategory === c.slug).length
    return allProducts.value.length > 0 ? live : c.fallbackCnt
  })
  const maxC = Math.max(30, ...counts)
  return DB_CATS.map((c, idx) => {
    const cnt = counts[idx] ?? c.fallbackCnt
    const liveNames = allProducts.value
      .filter((p) => p.category?.dbCategory === c.slug)
      .slice(0, 3)
      .map((p) => p.name)
      .join(' · ')
    return {
      ...c,
      countLabel: `${cnt}종`,
      barW: `${Math.max(14, Math.round((cnt / maxC) * 100))}%`,
      sampleText: liveNames || c.sample,
    }
  })
})

const selectedDbCat = computed(() => dbRows.value[selectedCatIdx.value] ?? dbRows.value[0])

// Slide 2: AI Condition Recommender Preview (Honest preview without fabricated % scores)
const aiPrompt = ref('촬영과 배터리가 뛰어난 플래그십 스마트폰 추천해줘')
const aiObjective = ref('flagship')
const activePresetIdx = ref(0)
const aiPanelRef = ref(null)
const aiCursorRef = ref(null)
const aiDemoPaused = ref(false)
const aiDemoActive = ref(false)
const aiDemoClicking = ref(false)
const aiDemoTyping = ref(false)
const aiDemoAnalyzing = ref(false)
const aiSelectedCat = ref('smartphone')

const AI_CATEGORY_TABS = [
  { slug: 'smartphone', label: '스마트폰', prompt: '150만 원 이하에서 사진 잘 나오는 스마트폰 추천해줘', objective: 'flagship', presetIdx: 0 },
  { slug: 'tablet', label: '태블릿', prompt: '대화면 필기 및 영상 시청용 태블릿 추천해줘', objective: 'flagship', presetIdx: 2 },
  { slug: 'laptop', label: '노트북', prompt: '이동 작업용 가벼운 고성능 노트북 추천해줘', objective: 'portable', presetIdx: 1 },
  { slug: 'smartwatch', label: '스마트워치', prompt: '러닝과 건강 측정하기 좋은 스마트워치 추천해줘', objective: 'balanced', presetIdx: 0 },
  { slug: 'earbuds', label: '무선이어폰', prompt: '출퇴근용 노이즈캔슬링 무선 이어폰 비교해줘', objective: 'value', presetIdx: 3 },
  { slug: 'speaker', label: '스피커', prompt: '야외에서도 쓰기 좋은 블루투스 스피커 추천해줘', objective: 'value', presetIdx: 3 },
]

const aiActiveCatLabel = computed(
  () => AI_CATEGORY_TABS.find((t) => t.slug === aiSelectedCat.value)?.label || '스마트폰',
)

const AI_PRESETS = [
  {
    label: '📷 카메라·배터리 (스마트폰)',
    prompt: '촬영과 배터리가 뛰어난 플래그십 스마트폰 추천해줘',
    objective: 'flagship',
    cat: 'smartphone',
    fallbackNameA: 'iPhone 17 Pro Max',
    fallbackNameB: 'Galaxy S25 Ultra',
    fallbackSubA: '스마트폰 · 카메라/배터리 특화 후보',
    fallbackSubB: '스마트폰 · 대화면/줌 특화 후보',
    fallbackRouteA: { path: '/compare', query: { category: 'smartphone' } },
    fallbackRouteB: { path: '/compare', query: { category: 'smartphone' } },
  },
  {
    label: '🪶 초경량 작업 (노트북)',
    prompt: '이동 작업용 가벼운 고성능 노트북 추천해줘',
    objective: 'portable',
    cat: 'laptop',
    fallbackNameA: 'LG gram Pro 16',
    fallbackNameB: 'Galaxy Book4 Pro 16',
    fallbackSubA: '노트북 · 초경량 대화면 후보',
    fallbackSubB: '노트북 · AMOLED 휴대용 후보',
    fallbackRouteA: { path: '/compare', query: { category: 'laptop' } },
    fallbackRouteB: { path: '/compare', query: { category: 'laptop' } },
  },
  {
    label: '✏️ 대화면 필기 (태블릿)',
    prompt: '대화면 필기 및 영상 시청용 태블릿 추천해줘',
    objective: 'flagship',
    cat: 'tablet',
    fallbackNameA: 'iPad Pro 13 (M4)',
    fallbackNameB: 'Galaxy Tab S10 Ultra',
    fallbackSubA: '태블릿 · OLED 프로 라인업',
    fallbackSubB: '태블릿 · 대화면 S펜 기본 포함',
    fallbackRouteA: { path: '/compare', query: { category: 'tablet' } },
    fallbackRouteB: { path: '/compare', query: { category: 'tablet' } },
  },
  {
    label: '🎧 노이즈캔슬링 (이어폰)',
    prompt: '출퇴근용 노이즈캔슬링 무선 이어폰 비교해줘',
    objective: 'value',
    cat: 'earbuds',
    fallbackNameA: 'AirPods Pro 2',
    fallbackNameB: 'Galaxy Buds3 Pro',
    fallbackSubA: '이어폰 · 적응형 노이즈 캔슬링',
    fallbackSubB: '이어폰 · 듀얼 앰프 하이파이',
    fallbackRouteA: { path: '/compare', query: { category: 'earbuds' } },
    fallbackRouteB: { path: '/compare', query: { category: 'earbuds' } },
  },
]

const AI_OBJECTIVE_LABELS = [
  { id: 'balanced', label: '종합 밸런스' },
  { id: 'flagship', label: '성능·플래그십' },
  { id: 'value', label: '예산·가성비' },
  { id: 'portable', label: '최신·휴대성' },
]

function applyAiPreset(idx, fromDemo = false) {
  const p = AI_PRESETS[idx]
  if (!p) return
  if (!fromDemo) pauseAiDemo()
  activePresetIdx.value = idx
  aiSelectedCat.value = p.cat || 'smartphone'
  aiPrompt.value = p.prompt
  aiObjective.value = p.objective
}

function selectAiCategory(slug, fromDemo = false) {
  const tab = AI_CATEGORY_TABS.find((t) => t.slug === slug)
  if (!tab) return
  if (!fromDemo) pauseAiDemo()
  aiSelectedCat.value = tab.slug
  activePresetIdx.value = tab.presetIdx
  aiPrompt.value = tab.prompt
  aiObjective.value = tab.objective
}

function selectAiObjective(id) {
  pauseAiDemo()
  aiObjective.value = id
}

function submitAiPrompt() {
  pauseAiDemo()
  if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur()
  }
}

let aiDemoRunId = 0
let aiPanelObserver = null
const sleepDemo = (ms) => new Promise((r) => setTimeout(r, ms))

function moveAiCursorTo(el) {
  const panel = aiPanelRef.value
  const cursor = aiCursorRef.value
  if (!panel || !cursor || !el) return
  const pRect = panel.getBoundingClientRect()
  const eRect = el.getBoundingClientRect()
  if (!pRect.width || !eRect.width) return
  const x = eRect.left - pRect.left + eRect.width * 0.55
  const y = eRect.top - pRect.top + eRect.height * 0.55
  cursor.style.opacity = '1'
  cursor.style.transform = `translate(${x}px, ${y}px)`
}

function triggerAiCursorClick() {
  aiDemoClicking.value = false
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      aiDemoClicking.value = true
      setTimeout(() => {
        aiDemoClicking.value = false
      }, 420)
    })
  }
}

function pauseAiDemo() {
  if (aiDemoPaused.value) return
  aiDemoPaused.value = true
  aiDemoActive.value = false
  aiDemoTyping.value = false
  aiDemoAnalyzing.value = false
  aiDemoRunId++
  if (aiCursorRef.value) aiCursorRef.value.style.opacity = '0'
}

function toggleAiDemo() {
  if (aiDemoPaused.value) {
    aiDemoPaused.value = false
    runAiDemoLoop()
  } else {
    pauseAiDemo()
  }
}

async function runAiDemoLoop() {
  if (typeof window === 'undefined' || aiDemoPaused.value) return
  const id = ++aiDemoRunId
  aiDemoActive.value = true
  const demoSteps = [
    { slug: 'smartphone', obj: 'flagship', prompt: '150만 원 이하에서 사진 잘 나오는 스마트폰 추천해줘' },
    { slug: 'laptop', obj: 'portable', prompt: '이동 작업용 1.3kg 이하 가벼운 노트북 추천해줘' },
    { slug: 'tablet', obj: 'value', prompt: '대학생 필기 및 PDF 보기 좋은 태블릿 추천해줘' },
  ]
  let idx = 0
  while (!aiDemoPaused.value && id === aiDemoRunId) {
    const step = demoSteps[idx % demoSteps.length]
    const panel = aiPanelRef.value
    if (!panel) break

    const catBtn = panel.querySelector(`[data-ai-cat="${step.slug}"]`)
    if (catBtn) {
      moveAiCursorTo(catBtn)
      await sleepDemo(650)
      if (aiDemoPaused.value || id !== aiDemoRunId) break
      triggerAiCursorClick()
      aiSelectedCat.value = step.slug
    }

    const inputEl = panel.querySelector('.ai-input')
    if (inputEl) {
      moveAiCursorTo(inputEl)
      aiDemoTyping.value = true
      aiPrompt.value = ''
      for (let c = 1; c <= step.prompt.length; c++) {
        if (aiDemoPaused.value || id !== aiDemoRunId) break
        aiPrompt.value = step.prompt.slice(0, c)
        await sleepDemo(36)
      }
      aiDemoTyping.value = false
      if (aiDemoPaused.value || id !== aiDemoRunId) break
    }

    const objBtn = panel.querySelector(`[data-ai-obj="${step.obj}"]`)
    if (objBtn) {
      moveAiCursorTo(objBtn)
      await sleepDemo(420)
      if (aiDemoPaused.value || id !== aiDemoRunId) break
      triggerAiCursorClick()
      aiObjective.value = step.obj
    }

    const runBtn = panel.querySelector('.ai-run-btn')
    if (runBtn) {
      moveAiCursorTo(runBtn)
      await sleepDemo(420)
      if (aiDemoPaused.value || id !== aiDemoRunId) break
      triggerAiCursorClick()
      aiDemoAnalyzing.value = true
      await sleepDemo(450)
      aiDemoAnalyzing.value = false
    }

    await sleepDemo(2800)
    idx++
  }
}

const aiAnalysis = computed(() => {
  const text = aiPrompt.value.trim().toLowerCase()
  const budgetMatch = text.match(/(\d{2,3})\s*만/)
  const maxWon = budgetMatch ? Number(budgetMatch[1]) * 10000 : null

  let cat = null
  if (/(노트북|맥북|macbook|그램|gram|싱크패드|thinkpad|zenbook|젠북|코딩|개발)/.test(text)) cat = 'laptop'
  else if (/(태블릿|아이패드|ipad|갤럭시\s*탭|tab|필기|드로잉)/.test(text)) cat = 'tablet'
  else if (/(이어폰|이어버드|오디오|노캔|노이즈|airpods|에어팟|버즈|buds|wf-|bose)/.test(text)) cat = 'earbuds'
  else if (/(스피커|jbl|블루투스\s*스피커)/.test(text)) cat = 'speaker'
  else if (/(워치|시계|watch|가민|garmin|러닝|헬스)/.test(text)) cat = 'smartwatch'
  else if (/(폰|스마트폰|아이폰|iphone|갤럭시\s*s|플립|폴드|카메라|줌)/.test(text)) cat = 'smartphone'

  let brandPref = null
  if (/(애플|apple|아이폰|아이패드|맥북|에어팟|애플워치)/.test(text)) brandPref = 'apple'
  else if (/(삼성|samsung|갤럭시|울트라|플립|폴드)/.test(text)) brandPref = 'samsung'
  else if (/(엘지|lg|그램)/.test(text)) brandPref = 'lg'
  else if (/(소니|sony|xm5)/.test(text)) brandPref = 'sony'
  else if (/(보스|bose)/.test(text)) brandPref = 'bose'
  else if (/(레노버|lenovo|리전|legion)/.test(text)) brandPref = 'lenovo'

  let prof = aiObjective.value
  if (/(가성비|저렴|실속|보급)/.test(text) && prof === 'balanced') prof = 'value'
  else if (/(플래그십|최고|프로|울트라|편집|고사양)/.test(text) && prof === 'balanced') prof = 'flagship'
  else if (/(가벼|경량|휴대|이동|최신)/.test(text) && prof === 'balanced') prof = 'portable'

  const wSpec = prof === 'flagship' ? 42 : prof === 'balanced' ? 30 : 20
  const wBudget = maxWon || prof === 'value' ? 38 : prof === 'balanced' ? 24 : 14
  const wFresh = prof === 'portable' ? 38 : prof === 'balanced' ? 26 : 20
  const wIntent = 100 - (wSpec + wBudget + wFresh)

  const targetCat = cat || aiSelectedCat.value || AI_PRESETS[activePresetIdx.value]?.cat || 'smartphone'
  const poolBase = allProducts.value.filter((p) => p.category?.dbCategory === targetCat)
  const poolWithBrand =
    brandPref && poolBase.some((p) => p.brand?.slug === brandPref)
      ? poolBase.filter((p) => p.brand?.slug === brandPref)
      : poolBase
  const pool =
    maxWon && poolWithBrand.some((p) => (p.currentLowestPriceKrw ?? p.launchPriceKrw ?? 0) <= maxWon)
      ? poolWithBrand.filter((p) => {
          const pr = p.currentLowestPriceKrw ?? p.launchPriceKrw
          return pr === null || pr <= maxWon
        })
      : poolWithBrand

  const sortedPool = [...pool].sort((a, b) => {
    const pa = a.currentLowestPriceKrw ?? a.launchPriceKrw ?? 0
    const pb = b.currentLowestPriceKrw ?? b.launchPriceKrw ?? 0
    if (prof === 'value') return (pa || 9999999) - (pb || 9999999)
    if (prof === 'flagship') return pb - pa
    return String(b.releaseDate || '').localeCompare(String(a.releaseDate || ''))
  })

  const top1 = sortedPool[0]
  const top2 = sortedPool.find((p) => p.slug !== top1?.slug) || sortedPool[1]
  const preset = AI_PRESETS[activePresetIdx.value] ?? AI_PRESETS[0]

  const catLabelMap = {
    smartphone: '스마트폰 (실제 AI 추천 지원)',
    laptop: '노트북 (스펙 비교 연동)',
    tablet: '태블릿 (스펙 비교 연동)',
    earbuds: '이어폰 (스펙 비교 연동)',
    smartwatch: '스마트워치 (스펙 비교 연동)',
    speaker: '스피커 (스펙 비교 연동)',
  }

  const detectedParts = [catLabelMap[targetCat] || '스마트폰']
  if (brandPref) detectedParts.push(brandPref.toUpperCase())
  if (maxWon) detectedParts.push(`예산 ₩${Math.round(maxWon / 10000)}만 이하`)

  const priceA = top1?.currentLowestPriceKrw ?? top1?.launchPriceKrw
  const priceB = top2?.currentLowestPriceKrw ?? top2?.launchPriceKrw

  let compareRoute = { path: '/compare', query: { category: targetCat } }
  if (targetCat === 'smartphone' && top1?.defaultVariantId) {
    const vList = [top1.defaultVariantId, top2?.defaultVariantId].filter(Boolean).join(',')
    compareRoute = { path: '/compare', query: { category: 'smartphone', variants: vList } }
  } else if (top1?.modelId) {
    compareRoute = {
      path: '/compare',
      query: {
        category: targetCat,
        model_id: String(top1.modelId),
        ...(top2?.modelId ? { peer_model_id: String(top2.modelId) } : {}),
      },
    }
  }

  return {
    targetCat,
    isSmartphoneAiReady: targetCat === 'smartphone',
    detectedSummary: `${detectedParts.join(' · ')} (${pool.length || DB_CATS.find((d) => d.slug === targetCat)?.fallbackCnt || 44}종 후보)`,
    rows: [
      ['사양·성능 가중치', `설계 비중 ${wSpec}%`, wSpec * 2],
      ['예산·가격 가중치', `설계 비중 ${wBudget}%`, wBudget * 2],
      ['최신·휴대성 가중치', `설계 비중 ${wFresh}%`, wFresh * 2],
      ['용도·브랜드 조건', `설계 비중 ${wIntent}%`, Math.min(96, wIntent * 2 + 20)],
    ],
    nameA: top1?.name ?? preset.fallbackNameA,
    nameB: top2?.name ?? preset.fallbackNameB,
    subA: top1 ? `${top1.brand?.name} · ${top1.category?.name}` : preset.fallbackSubA,
    subB: top2 ? `${top2.brand?.name} · ${top2.category?.name}` : preset.fallbackSubB,
    priceA: priceA ? `₩${Number(priceA).toLocaleString('ko-KR')}` : '공식 사양 비교 가능',
    priceB: priceB ? `₩${Number(priceB).toLocaleString('ko-KR')}` : '공식 사양 비교 가능',
    routeA: top1?.compareRoute ?? preset.fallbackRouteA,
    routeB: top2?.compareRoute ?? preset.fallbackRouteB,
    compareRoute,
  }
})

// Slide 3: Budget Explorer
const budget = ref(140)
const budgetPct = computed(() => `${((budget.value - 20) / 330) * 100}%`)
const activePlanIdx = computed(() => (budget.value <= 60 ? 0 : budget.value <= 180 ? 1 : 2))

const BUDGET_REC = [
  {
    name: '이어폰 · 스마트워치 엔트리',
    pair: 'Buds3 Pro ↔ AirPods Pro 2',
    sub: '실속형',
    route: { path: '/compare', query: { category: 'earbuds' } },
  },
  {
    name: '스마트폰 · 태블릿 주력',
    pair: 'iPhone 17 Pro ↔ Galaxy S25',
    sub: '주력형',
    route: { path: '/compare', query: { category: 'smartphone' } },
  },
  {
    name: '프로 노트북 워크스테이션',
    pair: 'MacBook Pro ↔ Galaxy Book4',
    sub: '풀스펙',
    route: { path: '/compare', query: { category: 'laptop' } },
  },
]
const currentRec = computed(() => BUDGET_REC[activePlanIdx.value] ?? BUDGET_REC[1])

const PLANS = [
  {
    name: '이어폰 · 워치',
    price: '₩20~60만',
    cap: '실속 · 웨어러블',
    features: [
      'AirPods Pro 2 ↔ Galaxy Buds3 Pro',
      'Apple Watch ↔ Galaxy Watch 비교',
      '다나와·네이버·쿠팡 가격 검색 연동',
    ],
    cta: '이어폰 비교',
    route: { path: '/compare', query: { category: 'earbuds' } },
  },
  {
    name: '스마트폰 · 태블릿',
    price: '₩70~180만',
    cap: '주력 플래그십 · AI 추천',
    features: [
      'iPhone 17 시리즈 ↔ Galaxy S25 시리즈',
      '스마트폰 맞춤 AI 추천 엔진 지원',
      '2~3대 동시 비교 · 차이 항목 하이라이트',
    ],
    cta: '스마트폰 비교',
    route: { path: '/compare', query: { category: 'smartphone' } },
  },
  {
    name: '프로 노트북',
    price: '₩190~350만',
    cap: '고사양 · 크리에이터',
    features: [
      'MacBook Pro ↔ Galaxy Book4 ↔ LG gram',
      'CPU · RAM · 무게 · 디스플레이 정밀 대조',
      '전체 카탈로그 필터 탐색 지원',
    ],
    cta: '노트북 비교',
    route: { path: '/compare', query: { category: 'laptop' } },
  },
]

const matchingBudgetCount = computed(() => {
  if (!allProducts.value.length) return budget.value <= 60 ? 24 : budget.value <= 180 ? 78 : 108
  const maxWon = budget.value * 10000
  const priced = allProducts.value.filter((p) => {
    const pr = p.currentLowestPriceKrw ?? p.launchPriceKrw ?? 0
    return pr > 0 && pr <= maxWon
  })
  return priced.length || (budget.value <= 60 ? 24 : budget.value <= 180 ? 78 : allProducts.value.length)
})

const scrollUv = computed(() => activeSlide.value / Math.max(1, SLIDES.length - 1))

function goSlide(idx) {
  const next = Math.max(0, Math.min(SLIDES.length - 1, idx))
  activeSlide.value = next
  if (!isSnapMode.value && typeof document !== 'undefined') {
    const el = document.getElementById(SLIDES[next].id)
    el?.scrollIntoView({ behavior: 'smooth' })
  }
}

function onWheel(e) {
  if (!isSnapMode.value || e.ctrlKey || e.metaKey) return
  const t = e.target
  if (t && typeof t.closest === 'function' && t.closest('input[type="range"]')) return
  e.preventDefault()
  const now = performance.now()
  if (now < lockUntil) {
    wheelAcc = 0
    return
  }
  wheelAcc += e.deltaY * (e.deltaMode === 1 ? 36 : 1)
  if (Math.abs(wheelAcc) >= 14) {
    const dir = wheelAcc > 0 ? 1 : -1
    wheelAcc = 0
    lockUntil = now + 480
    goSlide(activeSlide.value + dir)
  }
}

function onKeyDown(e) {
  if (!isSnapMode.value) return
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.key === 'ArrowDown' || e.key === 'PageDown') {
    e.preventDefault()
    goSlide(activeSlide.value + 1)
  } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
    e.preventDefault()
    goSlide(activeSlide.value - 1)
  } else if (e.key === 'Home') {
    e.preventDefault()
    goSlide(0)
  } else if (e.key === 'End') {
    e.preventDefault()
    goSlide(SLIDES.length - 1)
  }
}

function onResize() {
  if (typeof window === 'undefined') return
  isSnapMode.value = window.innerWidth > 900 && window.innerHeight >= 640
}

function submitQuickSearch() {
  const q = searchQuery.value.trim()
  if (!q) {
    router.push({ path: '/compare', query: { category: 'smartphone' } })
    return
  }
  router.push({ path: '/products', query: { q } })
}

watch(
  activeSlide,
  (s) => {
    if (s === 1) mountTrophyStage.value = true
  },
  { immediate: true },
)

watch(
  isSnapMode,
  (snap) => {
    if (!snap) mountTrophyStage.value = true
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('snap-lock', snap)
    }
  },
  { immediate: true },
)

onMounted(async () => {
  if (typeof window !== 'undefined') {
    onResize()
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('keydown', onKeyDown)
  }
  try {
    const res = await fetchUnifiedCatalog()
    allProducts.value = res.products || []
  } catch (_) {
    // Graceful fallback counts remain ready
  }
  if (typeof IntersectionObserver !== 'undefined' && aiPanelRef.value) {
    aiPanelObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !aiDemoPaused.value && !aiDemoActive.value) {
          runAiDemoLoop()
        }
      },
      { threshold: 0.3 },
    )
    aiPanelObserver.observe(aiPanelRef.value)
  }
})

watch(
  () => (currentUser.value ? `${currentUser.value.id ?? ''}:${currentUser.value.email ?? ''}` : ''),
  (identity) => {
    if (!identity) {
      clearMemberState()
      return
    }
    loadMemberSummary(currentUser.value)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  pauseAiDemo()
  aiPanelObserver?.disconnect()
  clearMemberState()
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('snap-lock')
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', onResize)
    window.removeEventListener('keydown', onKeyDown)
  }
})
</script>

<template>
  <div
    class="yt-home mjc-home"
    :data-home-theme="themeStore.current"
    :class="{ 'snap-mode': isSnapMode }"
    @wheel="onWheel"
  >
    <!-- Hidden SVG Sprites -->
    <svg width="0" height="0" style="position: absolute" aria-hidden="true">
      <symbol id="g" viewBox="0 0 24 24">
        <path
          d="M5 6l6 6-6 6M12 6l6 6-6 6"
          fill="none"
          stroke="currentColor"
          stroke-width="2.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </symbol>
      <symbol id="ico-phone" viewBox="0 0 24 24">
        <rect x="6" y="2" width="12" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="1.8" />
        <path d="M10 5h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        <circle cx="12" cy="18.5" r="1" fill="currentColor" />
      </symbol>
      <symbol id="ico-laptop" viewBox="0 0 24 24">
        <rect x="3" y="4" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
        <path d="M2 19h20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      </symbol>
      <symbol id="ico-audio" viewBox="0 0 24 24">
        <path d="M4 13a8 8 0 0 1 16 0" fill="none" stroke="currentColor" stroke-width="1.8" />
        <rect x="3" y="13" width="4" height="7" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
        <rect x="17" y="13" width="4" height="7" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
      </symbol>
      <symbol id="ico-tab" viewBox="0 0 24 24">
        <rect x="4" y="3" width="16" height="18" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8" />
        <circle cx="12" cy="18" r=".9" fill="currentColor" />
      </symbol>
      <symbol id="ico-watch" viewBox="0 0 24 24">
        <rect x="7" y="6" width="10" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8" />
        <path d="M9 6V3h6v3M9 18v3h6v-3" stroke="currentColor" stroke-width="1.6" />
      </symbol>
      <symbol id="ico-speaker" viewBox="0 0 24 24">
        <rect x="5" y="2" width="14" height="20" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8" />
        <circle cx="12" cy="14" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8" />
        <circle cx="12" cy="6.5" r="1.2" fill="currentColor" />
      </symbol>
    </svg>

    <!-- Exact Aura WebGL Plasma Ribbon + Shimmer Particles -->
    <AuraRibbonBg :scroll-uv="scrollUv" :paused="false" />

    <!-- Right Pager Dots Pill -->
    <aside v-if="isSnapMode" id="pager" class="pager" aria-label="화면 이동">
      <button
        v-for="(s, idx) in SLIDES"
        :key="s.id"
        type="button"
        :class="{ on: activeSlide === idx }"
        :aria-label="s.label"
        :title="s.label"
        @click="goSlide(idx)"
      />
    </aside>

    <!-- Main Track -->
    <div
      class="main-track"
      :style="isSnapMode ? { transform: `translate3d(0, ${activeSlide * -100}vh, 0)` } : undefined"
    >
      <!-- =================================================================
           SLIDE 0: HERO + GLOBE (#how)
           ================================================================= -->
      <section id="how" class="slide hero" :class="{ active: activeSlide === 0, far: isSnapMode && Math.abs(activeSlide - 0) > 1 }">
        <div class="wrap">
          <div>
            <span class="tag"><i></i>6대 제품군 · {{ totalCount }}개 공식 모델 · 실시간 스펙 비교</span>
            <h1>
              내 생활과 예산에 맞는 IT기기,<br />
              <em>한 화면에서 끝납니다.</em>
            </h1>
            <p class="sub">
              스마트폰 AI 맞춤 추천부터 태블릿 · 노트북 · 스마트워치 · 이어폰 · 스피커 상세 스펙 비교(2~3대 동시 비교 · 차이 항목 하이라이트 · 차이만 보기)까지 한곳에 모았습니다.
            </p>
            <div class="ctas">
              <router-link to="/recommend" class="btn btn-acc">
                AI 추천 시작 →
              </router-link>
              <router-link to="/products" class="btn btn-ghost">
                전체 {{ totalCount }}종 둘러보기
              </router-link>
              <router-link to="/compare" class="btn btn-ghost">
                제품 스펙 비교
              </router-link>
            </div>
          </div>

          <HeroMemberCard
            v-if="currentUser"
            :user="currentUser"
            :profile="effectiveMemberProfile"
            :devices="effectiveMemberDevices"
            :offer="effectiveMemberOffer"
            :catalog-products="allProducts"
            :loading="memberLoading"
          />
          <HeroNeonGlobe v-else :paused="isSnapMode ? activeSlide !== 0 : false" />
        </div>
      </section>

      <!-- =================================================================
           SLIDE 1: 3-PHONE STAGE + CATEGORY DB BREAKDOWN (#glue)
           ================================================================= -->
      <section id="glue" class="slide" :class="{ active: activeSlide === 1, far: isSnapMode && Math.abs(activeSlide - 1) > 1 }">
        <div class="wrap">
          <div class="sec-head">
            <div>
              <span class="tag"><i></i>라인업 · DB 규모</span>
              <h2 class="h2">주요 사양을 나란히, {{ totalCount }}종 공식 기종 비교.</h2>
            </div>
            <p class="lead">6개 제품군 공식 DB와 스튜디오 이미지를 기반으로 스펙 차이를 한눈에 대조합니다.</p>
          </div>

          <div class="trophy-db-grid">
            <div id="trophyStage" class="glass trophy-panel">
              <div class="trophy-stage3d">
                <HeroTrophyStage v-if="mountTrophyStage" :paused="isSnapMode ? activeSlide !== 1 : false" />
              </div>
              <div class="trophy-foot">
                <router-link :to="{ path: '/compare', query: { category: 'smartphone' } }">
                  Galaxy S25 Ultra · iPhone 17 Pro Max · iPhone 17 Pro 스펙 비교 →
                </router-link>
              </div>
            </div>

            <div id="dbPanel" class="glass db-panel">
              <div class="ph" style="margin-bottom: 6px">
                <b>제품군별 공식 DB 현황</b>
                <span class="chip">총 {{ totalCount }}종</span>
              </div>

              <div id="catRows" class="cat-rows">
                <div
                  v-for="(c, idx) in dbRows"
                  :key="c.slug"
                  class="crow"
                  :class="{ on: selectedCatIdx === idx }"
                  @click="selectedCatIdx = idx"
                  @dblclick="router.push({ path: '/products', query: { category: c.slug } })"
                >
                  <span class="clb">
                    <svg><use :href="c.ico" /></svg>
                    {{ c.lb }}
                  </span>
                  <div class="bar">
                    <i :style="{ width: c.barW }" />
                  </div>
                  <span class="cnt">{{ c.countLabel }}</span>
                </div>
              </div>

              <div class="db-detail">
                <span id="dbSample">
                  <b>대표:</b> {{ selectedDbCat.sampleText }}
                </span>
                <router-link
                  :to="{ path: '/products', query: { category: selectedDbCat.slug } }"
                  class="db-go-link"
                >
                  {{ selectedDbCat.lb }} 전체 →
                </router-link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- =================================================================
           SLIDE 2: AI NATURAL-LANGUAGE + OBJECTIVE RECOMMENDER (#alerts)
           ================================================================= -->
      <section id="alerts" class="slide feat" :class="{ active: activeSlide === 2, far: isSnapMode && Math.abs(activeSlide - 2) > 1 }">
        <div class="wrap">
          <div class="zrow rev in">
            <div class="zcopy">
              <span class="n">AI 맞춤형 스마트폰 추천 · 스펙 탐색</span>
              <h3>
                예산과 일상에 맞춘<br />
                최적의 기기를 찾습니다.
              </h3>
              <p>
                사용 목적, 선호 브랜드, 예산 조건을 설정하면 가중치 기반 추천 엔진이 나에게 맞는 기기를 제안합니다. (현재 실제 추천 지원: 스마트폰 · 타 제품군은 1:1 상세 비교 연결)
              </p>
              <div class="ctas" style="margin-top: 22px">
                <router-link
                  to="/recommend"
                  class="btn btn-acc btn-sm-h"
                >
                  이 조건으로 AI 추천 시작 →
                </router-link>
                <router-link
                  :to="{ path: '/products', query: { saved: '1' } }"
                  class="btn btn-ghost btn-sm-h"
                >
                  관심 기종 ({{ savedStore.count }})
                </router-link>
              </div>
            </div>

            <div id="aiPanel" ref="aiPanelRef" class="glass zpanel ai-demo-panel">
              <div
                ref="aiCursorRef"
                class="ai-demo-cursor"
                :class="{ 'is-clicking': aiDemoClicking }"
                aria-hidden="true"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="#ffffff" stroke="#0f172a" stroke-width="1.7">
                  <path d="M4 3l7.5 17 2.6-6.2L20.5 11 4 3z" />
                </svg>
              </div>

              <div class="ph ai-panel-head">
                <div>
                  <span class="ai-eyebrow">AI RECOMMENDATION · {{ aiActiveCatLabel }} 구매 가이드</span>
                  <h3 class="ai-guide-title">나에게 맞는 {{ aiActiveCatLabel }} 찾기</h3>
                </div>
                <button
                  type="button"
                  class="ai-demo-toggle"
                  :class="{ 'is-paused': aiDemoPaused }"
                  @click="toggleAiDemo"
                >
                  <span class="ai-demo-dot" aria-hidden="true" />
                  <span>{{ aiDemoPaused ? '자동 시연 재개' : '자동 시연 중 · 직접 조작 가능' }}</span>
                </button>
              </div>

              <p class="ai-guide-sub">
                단계별로 조건을 선택하면 저장된 프로필과 내부 제품 데이터를 바탕으로 AI가 추천해 드려요.
              </p>

              <!-- 6 Category Selector Pills (matches RecommendView) -->
              <div id="aiTabs" class="ai-tabs ai-rec-tabs" role="tablist" aria-label="추천 가이드 카테고리">
                <button
                  v-for="tab in AI_CATEGORY_TABS"
                  :key="tab.slug"
                  type="button"
                  role="tab"
                  class="ai-tab"
                  :data-ai-cat="tab.slug"
                  :class="{ on: aiSelectedCat === tab.slug }"
                  :aria-selected="aiSelectedCat === tab.slug"
                  @click="selectAiCategory(tab.slug)"
                >
                  {{ tab.label }}
                </button>
              </div>

              <!-- RecommendView-style Consultation Card -->
              <div class="ai-rec-card">
                <div class="ai-question-label">어떤 {{ aiActiveCatLabel }}이 필요한가요?</div>
                <span class="ai-field-label">구매 목적·예산·필수 조건</span>
                <form class="ai-q ai-prompt-form ai-rec-form" :class="{ 'is-typing': aiDemoTyping }" @submit.prevent="submitAiPrompt">
                  <input
                    v-model="aiPrompt"
                    type="text"
                    class="ai-input"
                    placeholder="예: 150만 원 이하에서 사진을 많이 찍을 스마트폰이 필요해요."
                    aria-label="추천 조건 프리뷰 입력"
                    @focus="pauseAiDemo"
                    @input="pauseAiDemo"
                  />
                  <button type="submit" class="ai-run-btn" :class="{ 'is-analyzing': aiDemoAnalyzing }">
                    {{ aiDemoAnalyzing ? '분석 중...' : 'AI 상담 시작' }}
                  </button>
                </form>

                <!-- Step Wizard Preview (matches RecommendView's 3-step bar) -->
                <div class="ai-wizard-bar" aria-label="조건을 직접 선택하기 미리보기">
                  <span class="ai-wizard-title">조건을 직접 선택하기</span>
                  <div class="ai-wizard-steps">
                    <span class="ai-wstep" :class="{ active: aiObjective === 'value' }"><b>01</b> 예산 설정</span>
                    <span class="ai-wstep" :class="{ active: aiObjective === 'flagship' || aiObjective === 'balanced' }"><b>02</b> 사용 목적</span>
                    <span class="ai-wstep" :class="{ active: aiObjective === 'portable' }"><b>03</b> 선호 제조사</span>
                  </div>
                </div>

                <div class="ai-weights" role="group" aria-label="조건을 직접 선택하기">
                  <button
                    v-for="obj in AI_OBJECTIVE_LABELS"
                    :key="obj.id"
                    type="button"
                    class="ai-weight-pill"
                    :data-ai-obj="obj.id"
                    :class="{ on: aiObjective === obj.id }"
                    @click="selectAiObjective(obj.id)"
                  >
                    {{ obj.label }}
                  </button>
                  <span class="chip ai-summary-chip">{{ aiAnalysis.detectedSummary }}</span>
                </div>
              </div>

              <!-- Preview Candidate Cards (Linked to real /compare routes, no fake % score) -->
              <div id="aiVerdict" class="ai-verdict ai-verdict-grid">
                <router-link :to="aiAnalysis.routeA" class="ai-pick">
                  <span class="ai-pick-tag tech-mono">추천 비교 후보 A</span>
                  <strong>{{ aiAnalysis.nameA }}</strong>
                  <span class="ai-pick-price tech-mono">{{ aiAnalysis.priceA }} · {{ aiAnalysis.subA }}</span>
                </router-link>
                <router-link :to="aiAnalysis.routeB" class="ai-pick">
                  <span class="ai-pick-tag tech-mono">추천 비교 후보 B</span>
                  <strong>{{ aiAnalysis.nameB }}</strong>
                  <span class="ai-pick-price tech-mono">{{ aiAnalysis.priceB }} · {{ aiAnalysis.subB }}</span>
                </router-link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- =================================================================
           SLIDE 3: BUDGET EXPLORER (#explore)
           ================================================================= -->
      <section id="explore" class="slide" :class="{ active: activeSlide === 3, far: isSnapMode && Math.abs(activeSlide - 3) > 1 }">
        <div class="wrap">
          <div class="sec-head">
            <div>
              <span class="tag"><i></i>예산별 기기 탐색</span>
              <h2 class="h2">예산에 맞춰 고르세요.</h2>
            </div>
            <p class="lead">예산 구간별 대표 비교 조합과 카탈로그 기기를 바로 확인합니다 (선택 가능 {{ matchingBudgetCount }}종).</p>
          </div>

          <div class="glass calc">
            <div>
              <span class="cap" style="font-size: 14px">예산 설정</span>
              <div class="q">희망 기기 예산 범위</div>
              <input
                v-model.number="budget"
                type="range"
                name="budget"
                min="20"
                max="350"
                step="10"
                aria-label="예산 범위 선택"
                :style="{ '--p': budgetPct }"
              />
              <div class="ticks">
                <span>₩20만</span>
                <b>₩{{ budget }}만 이하 ({{ matchingBudgetCount }}종)</b>
                <span>₩350만</span>
              </div>
            </div>

            <div class="rec-box">
              <span class="cap">대표 매치업</span>
              <div class="pl">{{ currentRec.name }}</div>
              <div class="pr">
                <span>{{ currentRec.pair }}</span>
                <small>{{ currentRec.sub }}</small>
              </div>
              <router-link
                :to="currentRec.route"
                class="btn btn-acc"
              >
                1:1 스펙 비교하기
              </router-link>
            </div>
          </div>

          <div class="plans">
            <div
              v-for="(plan, idx) in PLANS"
              :key="plan.name"
              class="glass plan"
              :class="{ rec: activePlanIdx === idx }"
            >
              <div class="nm">
                {{ plan.name }}
                <span class="badge">예산 맞춤</span>
              </div>
              <div class="pp">{{ plan.price }}</div>
              <span class="cap">{{ plan.cap }}</span>
              <ul>
                <li v-for="feat in plan.features" :key="feat">{{ feat }}</li>
              </ul>
              <router-link
                :to="plan.route"
                class="btn btn-ghost"
              >
                {{ plan.cta }} →
              </router-link>
            </div>
          </div>
        </div>
      </section>

      <!-- =================================================================
           SLIDE 4: QUICK COMPARE + MEMBER / PC-FIT + FOOTER (#foot)
           ================================================================= -->
      <section id="foot" class="slide" :class="{ active: activeSlide === 4, far: isSnapMode && Math.abs(activeSlide - 4) > 1 }">
        <div class="wrap">
          <div class="foot-cards">
            <div class="glass fl">
              <router-link to="/" class="brand">
                <span class="logo"><svg><use href="#g" /></svg></span>
                기기로운
              </router-link>
              <svg class="chev" viewBox="0 0 24 24"><use href="#g" /></svg>

              <template v-if="currentUser">
                <h5>
                  {{ currentUser.name || currentUser.email }}님, 보유 기기 관리와 업그레이드 추천 및 추천 이력을 바로 확인하세요.
                </h5>
                <div class="row">
                  <div class="auth-quick-links">
                    <router-link to="/profile#my-devices" class="btn btn-acc btn-sm">보유 기기 관리 →</router-link>
                    <router-link to="/profile" class="btn btn-ghost btn-sm">내 프로필</router-link>
                    <router-link to="/history" class="btn btn-ghost btn-sm">추천 이력</router-link>
                    <router-link to="/upgrade" class="btn btn-ghost btn-sm">업그레이드</router-link>
                  </div>
                </div>
              </template>
              <template v-else>
                <h5>
                  나에게 맞는 IT기기 탐색, 지금 시작하세요. 게스트도 전체 카탈로그와 1:1 스펙 비교를 바로 이용할 수 있습니다.
                </h5>
                <div class="row">
                  <div class="auth-quick-links">
                    <span class="guest-pill">게스트 · 스펙 비교 이용 가능</span>
                    <router-link to="/login" class="btn btn-acc btn-sm">로그인</router-link>
                    <router-link to="/register" class="btn btn-ghost btn-sm">회원가입</router-link>
                  </div>
                </div>
              </template>
            </div>

            <div class="fr">
              <div>
                <span class="cap">빠른 모델 검색 · 1:1 스펙 비교</span>
                <h5>
                  두 모델을 나란히<br />
                  바로 비교하세요.
                </h5>
              </div>
              <div>
                <form @submit.prevent="submitQuickSearch">
                  <input
                    v-model="searchQuery"
                    name="q"
                    placeholder="모델명·키워드 검색 (예: Galaxy S25 Ultra, iPhone 17, MacBook)"
                    aria-label="모델명 검색"
                  />
                  <button type="submit" class="btn">
                    {{ searchQuery.trim() ? '카탈로그 검색 →' : '스펙 비교 보기 →' }}
                  </button>
                </form>
              </div>
            </div>
          </div>

          <div class="tele">
            <span><i></i>6대 제품군 공식 사양 ({{ totalCount }}종) · 비교함 ({{ compareStore.count }}개 담김)</span>
            <span><i></i>PC-FIT INTEGRATION · 준비 중 (부품 호환성부터 CPU · GPU · 메인보드 · 파워 부품 간 호환성 자동 검사 (예정))</span>
            <router-link to="/pc" class="tele-link">조립 PC · PC-FIT 준비 중 안내 →</router-link>
          </div>

          <footer class="home-footer">
            <div class="hf-brand">
              <router-link to="/" class="brand">기기로운</router-link>
              <p>더 많은 선택보다, 나에게 맞는 선택.</p>
            </div>
            <div class="hf-links">
              <router-link to="/products">전체 기기 탐색</router-link>
              <router-link to="/compare">제품 스펙 비교</router-link>
              <router-link to="/profile">마이페이지 · 보유 기기</router-link>
              <router-link to="/history">추천 이력</router-link>
              <router-link to="/pc">조립 PC · 예정</router-link>
            </div>
            <small class="hf-copy">스마트폰 AI 추천 · 6대 제품군 스펙 비교 플랫폼</small>
          </footer>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.yt-home {
  position: relative;
  width: 100%;
  min-height: 100vh;
  background: var(--bg);
  color: var(--text);
  overflow-x: hidden;
  letter-spacing: -0.015em;
}

.yt-home.snap-mode {
  height: 100vh;
  overflow: hidden;
}

.main-track {
  position: relative;
  z-index: 2;
  will-change: transform;
  transition: transform 0.76s var(--ease);
}

.wrap {
  max-width: min(1380px, 93vw);
  width: 100%;
  margin: 0 auto;
  padding: 0 clamp(20px, 2.6vw, 42px);
}

.slide {
  min-height: 100vh;
  display: flex;
  align-items: center;
  padding: clamp(104px, 11vh, 122px) 0 clamp(16px, 2.4vh, 28px);
  position: relative;
}

.slide.far {
  visibility: hidden;
  pointer-events: none;
}

.pager {
  position: fixed;
  right: 18px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 45;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 9px 6px;
  border-radius: 99px;
  background: var(--chip);
  border: 1px solid var(--line);
}

.pager button {
  width: 7px;
  height: 7px;
  border-radius: 99px;
  border: 0;
  background: var(--fill2);
  cursor: pointer;
  padding: 0;
  transition:
    height 0.35s var(--ease),
    background 0.3s;
}

.pager button.on {
  height: 22px;
  background: var(--acc);
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font: 600 13.5px var(--font-sans);
  color: var(--text2);
  padding: 6px 14px;
  border: 1px solid var(--line2);
  border-radius: 8px;
  background: var(--chip);
}

.tag i {
  width: 6px;
  height: 6px;
  background: var(--acc3, var(--acc));
  border-radius: 1px;
  flex-shrink: 0;
}

em {
  font-family: var(--font-sans);
  font-style: normal;
  font-weight: 800;
  color: var(--acc2);
  letter-spacing: -0.04em;
}

.h2 {
  font-size: clamp(32px, 3.8vw, 52px);
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1.12;
  color: var(--text);
}

.lead {
  color: var(--mute);
  font-size: clamp(15.5px, 1.25vw, 18px);
  line-height: 1.6;
  max-width: 460px;
}

.sec-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 36px;
  margin-bottom: clamp(16px, 2.4vh, 28px);
}

.sec-head .tag {
  margin-bottom: clamp(10px, 1.4vh, 14px);
}

.glass {
  background: var(--glass);
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow: var(--shadow);
  contain: layout style;
  transition:
    border-color 0.3s,
    background 0.35s;
}

.cap {
  font: 500 13px var(--font-sans);
  color: var(--dim);
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 48px;
  padding: 0 26px;
  border-radius: 99px;
  font: 600 15px var(--font-sans);
  border: 0;
  cursor: pointer;
  white-space: nowrap;
  text-decoration: none;
  transition:
    transform 0.24s var(--ease),
    background 0.24s,
    box-shadow 0.24s;
}

.btn-acc {
  background: var(--acc);
  color: #ffffff;
}

.btn-acc:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px -6px var(--a40);
}

.btn-ghost {
  background: var(--fill);
  color: var(--text);
  border: 1px solid var(--line2);
}

.btn-ghost:hover {
  background: var(--fill2);
  transform: translateY(-2px);
}

.btn-sm {
  height: 36px;
  padding: 0 16px;
  font-size: 13px;
}

.btn-sm-h {
  height: 42px;
  padding: 0 20px;
  font-size: 14px;
}

.yt-home[data-home-theme='dark'] .lead,
.yt-home[data-home-theme='dark'] .hero p.sub,
.yt-home[data-home-theme='dark'] .zcopy p,
.yt-home[data-home-theme='dark'] .sitemap a,
.yt-home[data-home-theme='dark'] .tele {
  text-shadow:
    0 2px 18px rgba(2, 5, 12, 0.98),
    0 0 8px rgba(2, 5, 12, 0.92);
}

.yt-home[data-home-theme='white'] .lead,
.yt-home[data-home-theme='white'] .hero p.sub,
.yt-home[data-home-theme='white'] .zcopy p,
.yt-home[data-home-theme='white'] .sitemap a,
.yt-home[data-home-theme='white'] .tele {
  text-shadow:
    0 1px 12px rgba(255, 255, 255, 0.98),
    0 0 6px rgba(237, 242, 249, 0.95);
}

/* Slide 0 Hero */
.hero .wrap {
  display: grid;
  grid-template-columns: 0.95fr 1.15fr;
  gap: clamp(28px, 3.6vw, 56px);
  align-items: center;
}

.hero h1 {
  font-size: clamp(34px, 3.9vw, 54px);
  font-weight: 800;
  letter-spacing: -0.045em;
  line-height: 1.15;
  margin: 18px 0 18px;
  color: var(--text);
}

.hero h1 em {
  font-size: 1em;
  color: var(--acc2);
}

.hero p.sub {
  color: var(--mute);
  font-size: clamp(15.5px, 1.25vw, 18.5px);
  line-height: 1.65;
  max-width: 500px;
}

.hero .ctas {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin: 28px 0 0;
}

/* Slide 1 Lineup + 3D Phones + DB */
.trophy-db-grid {
  display: grid;
  grid-template-columns: 1.12fr 0.98fr;
  gap: clamp(16px, 2.2vw, 28px);
  align-items: stretch;
}

.trophy-panel {
  position: relative;
  height: clamp(360px, 49vh, 470px);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: var(--glass-s);
}

.trophy-stage3d {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.trophy-foot {
  display: flex;
  justify-content: center;
  font: 700 14.5px var(--font-sans);
  color: var(--text);
  position: relative;
  z-index: 6;
  padding-top: 4px;
}

.trophy-foot a:hover {
  color: var(--acc2);
}

.db-panel {
  height: clamp(360px, 49vh, 470px);
  padding: clamp(16px, 2vw, 24px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ph {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  gap: 8px;
}

.ph b {
  font: 700 16.5px var(--font-sans);
  color: var(--text);
}

.chip {
  font: 600 12.5px var(--font-sans);
  color: var(--acc2);
  border: 1px solid var(--a25);
  background: var(--a08);
  padding: 5px 11px;
  border-radius: 7px;
  white-space: nowrap;
}

.cat-rows {
  display: grid;
  gap: clamp(5px, 0.8vh, 9px);
}

.crow {
  display: grid;
  grid-template-columns: 120px 1fr 54px;
  gap: 12px;
  align-items: center;
  padding: clamp(6px, 0.85vh, 9px) 12px;
  border-radius: 11px;
  border: 1px solid transparent;
  background: var(--fill);
  cursor: pointer;
  transition:
    border-color 0.2s,
    background 0.2s;
}

.crow.on,
.crow:hover {
  border-color: var(--a40);
  background: var(--a08);
}

.crow .clb {
  font: 700 14.5px var(--font-sans);
  color: var(--text);
  display: flex;
  align-items: center;
  gap: 8px;
}

.crow .clb svg {
  width: 16px;
  height: 16px;
  color: var(--acc2);
  flex-shrink: 0;
}

.crow .cnt {
  text-align: right;
  font: 700 14.5px var(--font-mono);
  color: var(--acc2);
}

.crow .bar {
  height: 8px;
  border-radius: 99px;
  background: var(--fill2);
  overflow: hidden;
}

.crow .bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, var(--acc-d), var(--acc2));
  transition: width 0.7s var(--ease);
}

.db-detail {
  font: 600 14px var(--font-sans);
  color: var(--text2);
  padding-top: 10px;
  border-top: 1px solid var(--line);
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: center;
}

.db-detail b {
  color: var(--text);
  font-weight: 700;
}

.db-go-link {
  font: 700 13px var(--font-sans);
  color: var(--acc2);
  white-space: nowrap;
}

/* Slide 2 Merged Condition Recommender */
.zrow {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: clamp(28px, 3.6vw, 56px);
  align-items: center;
}

.zrow.rev {
  grid-template-columns: 1.25fr 0.85fr;
}

.zrow.rev .zcopy {
  order: 2;
}

.zrow.rev .zpanel {
  order: 1;
}

.zcopy .n {
  font: 600 13.5px var(--font-mono);
  color: var(--acc3-ink, var(--acc2));
  margin-bottom: 12px;
  display: block;
}

.zcopy h3 {
  font-size: clamp(30px, 3.5vw, 48px);
  letter-spacing: -0.04em;
  line-height: 1.14;
  margin-bottom: 14px;
  color: var(--text);
}

.zcopy p {
  color: var(--mute);
  font-size: clamp(15.5px, 1.2vw, 17.5px);
  line-height: 1.65;
  max-width: 440px;
}

.zpanel {
  padding: clamp(20px, 2.2vw, 28px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ai-tabs {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.ai-tab {
  padding: 7px 13px;
  border-radius: 99px;
  border: 1px solid var(--line2);
  background: var(--fill);
  color: var(--mute);
  font: 600 13px var(--font-sans);
  cursor: pointer;
  transition: 0.2s;
}

.ai-tab.on {
  background: var(--acc);
  color: #fff;
  border-color: var(--acc);
}

.ai-q {
  padding: 8px 10px 8px 14px;
  border-radius: 12px;
  background: var(--fill);
  border: 1px solid var(--line2);
  margin-bottom: 11px;
}

.ai-prompt-form {
  display: flex;
  align-items: center;
  gap: 8px;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.ai-prompt-form.is-typing {
  border-color: var(--acc);
  box-shadow: 0 0 0 3px var(--a15);
}

.ai-demo-panel {
  position: relative;
  overflow: hidden;
}

.ai-demo-cursor {
  position: absolute;
  left: 0;
  top: 0;
  width: 20px;
  height: 20px;
  pointer-events: none;
  z-index: 20;
  opacity: 0;
  transform: translate(-30px, -30px);
  transition: transform 0.6s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
}

.ai-demo-cursor svg {
  filter: drop-shadow(0 3px 8px rgba(0, 0, 0, 0.45));
}

.ai-demo-cursor.is-clicking::after {
  content: '';
  position: absolute;
  left: 1px;
  top: 1px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid var(--acc);
  animation: aiCursorRipple 0.42s ease-out forwards;
}

@keyframes aiCursorRipple {
  from { transform: scale(0.5); opacity: 1; }
  to { transform: scale(2.2); opacity: 0; }
}

.ai-panel-head {
  align-items: flex-start;
  gap: 10px;
  flex-wrap: wrap;
}

.ai-eyebrow {
  display: block;
  font: 700 10.5px var(--font-mono);
  letter-spacing: 0.08em;
  color: var(--acc2);
  margin-bottom: 3px;
}

.ai-guide-sub {
  margin: 0 0 12px;
  font-size: 12.5px;
  color: var(--mute);
  line-height: 1.45;
}

.ai-question-label {
  font: 700 13px var(--font-sans);
  color: var(--text);
  margin-bottom: 6px;
}

.ai-demo-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--line2);
  background: var(--a15);
  color: var(--acc2);
  font: 600 11.5px var(--font-sans);
  cursor: pointer;
  white-space: nowrap;
}

.ai-demo-toggle.is-paused {
  background: var(--fill);
  color: var(--mute);
}

.ai-demo-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--acc);
  animation: aiPulse 1.4s infinite;
}

.ai-demo-toggle.is-paused .ai-demo-dot {
  background: var(--dim);
  animation: none;
}

@keyframes aiPulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(1.35); }
}

.ai-summary-chip {
  margin-left: auto;
}

.ai-guide-title {
  margin: 0;
  font: 800 18px var(--font-sans);
  color: var(--text);
}

.ai-rec-card {
  padding: 14px;
  border-radius: 14px;
  background: var(--fill);
  border: 1px solid var(--line);
  margin-bottom: 12px;
}

.ai-field-label {
  display: block;
  font: 600 11.5px var(--font-sans);
  color: var(--mute);
  margin-bottom: 6px;
}

.ai-rec-form {
  background: var(--card-inner, var(--chip));
  margin-bottom: 10px;
}

.ai-wizard-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--chip);
  border: 1px solid var(--line);
  margin-bottom: 10px;
}

.ai-wizard-title {
  font: 700 11.5px var(--font-sans);
  color: var(--text2);
}

.ai-wizard-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ai-wstep {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  font: 600 11px var(--font-sans);
  color: var(--mute);
  border: 1px solid var(--line);
}

.ai-wstep b {
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.ai-wstep.active {
  border-color: var(--acc);
  background: var(--a15);
  color: var(--acc2);
}

.ai-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  outline: none;
  font: 600 14px var(--font-sans);
  color: var(--text);
}

.ai-input::placeholder {
  color: var(--dim);
}

.ai-run-btn {
  border: 0;
  border-radius: 8px;
  background: var(--acc);
  color: #fff;
  padding: 6px 13px;
  font: 700 12.5px var(--font-sans);
  cursor: pointer;
  white-space: nowrap;
}

.ai-weights {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 13px;
}

.ai-weight-pill {
  border: 1px solid var(--line);
  background: transparent;
  color: var(--mute);
  padding: 4px 10px;
  border-radius: 7px;
  font: 600 12px var(--font-sans);
  cursor: pointer;
  transition: 0.18s;
}

.ai-weight-pill.on {
  border-color: var(--acc);
  background: var(--a15);
  color: var(--acc2);
}

.ai-verdict-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 10px;
}

.ai-pick {
  display: grid;
  gap: 3px;
  padding: 9px 12px;
  border-radius: 9px;
  background: var(--chip);
  border: 1px solid var(--line);
  text-decoration: none;
  color: var(--text);
  transition: border-color 0.2s;
}

.ai-pick:hover {
  border-color: var(--acc);
}

.ai-pick-tag {
  font-size: 12px;
  font-weight: 700;
  color: var(--acc2);
}

.ai-pick strong {
  font-size: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-pick-price {
  font-size: 12.5px;
  color: var(--mute);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-scores {
  display: grid;
  gap: 10px;
  margin-bottom: 14px;
}

.srow {
  display: grid;
  grid-template-columns: 126px 1fr 104px;
  gap: 12px;
  align-items: center;
  font: 600 13.5px var(--font-sans);
  color: var(--text2);
}

.srow .sbar {
  height: 8px;
  border-radius: 99px;
  background: var(--fill2);
  overflow: hidden;
}

.srow .sbar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, var(--acc-d), var(--acc2));
  transition: width 0.7s var(--ease);
}

.srow .sv {
  text-align: right;
  font: 700 13px var(--font-mono);
  color: var(--acc2);
}

.ai-verdict {
  padding: 12px 14px;
  border-radius: 11px;
  background: var(--a08);
  border: 1px solid var(--a25);
  font-size: 14px;
  line-height: 1.5;
  color: var(--text);
  font-weight: 500;
}

/* Slide 3 Budget Explorer */
.calc {
  display: grid;
  grid-template-columns: 1fr 290px;
  gap: 36px;
  padding: clamp(18px, 2vh, 26px) 28px;
  align-items: center;
}

.calc .q {
  font-size: clamp(18px, 1.45vw, 21px);
  font-weight: 700;
  letter-spacing: -0.03em;
  margin: 6px 0 16px;
  color: var(--text);
}

.calc input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 7px;
  border-radius: 6px;
  outline: none;
  cursor: pointer;
  background: linear-gradient(90deg, var(--acc) 0 var(--p, 36%), var(--fill2) var(--p, 36%) 100%);
}

.calc input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--acc);
  border: 3px solid var(--bg);
  box-shadow: 0 0 0 1px var(--acc);
}

.ticks {
  display: flex;
  justify-content: space-between;
  font: 600 13.5px var(--font-mono);
  color: var(--dim);
  margin-top: 10px;
}

.ticks b {
  color: var(--text);
  font-weight: 700;
}

.rec-box .cap {
  display: block;
}

.rec-box .pl {
  font: 700 15.5px var(--font-sans);
  margin: 6px 0 2px;
  color: var(--text);
}

.rec-box .pr {
  font: 700 clamp(20px, 2.2vh, 25px) var(--font-mono);
  letter-spacing: -0.04em;
  color: var(--text);
}

.rec-box .pr small {
  font: 500 13px var(--font-sans);
  color: var(--mute);
  margin-left: 8px;
}

.rec-box .btn {
  width: 100%;
  margin-top: 12px;
  height: 44px;
  border-radius: 12px;
  font-size: 14.5px;
}

.plans {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-top: clamp(12px, 1.5vh, 18px);
}

.plan {
  padding: clamp(18px, 2.2vh, 26px) clamp(20px, 2.1vw, 28px);
  display: flex;
  flex-direction: column;
  transition:
    transform 0.4s var(--ease),
    border-color 0.3s;
}

.plan:hover {
  transform: translateY(-4px);
}

.plan .nm {
  font: 600 15px var(--font-sans);
  color: var(--text2);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.plan .pp {
  font: 700 clamp(26px, 3vh, 32px) var(--font-mono);
  letter-spacing: -0.05em;
  margin: 8px 0 4px;
  color: var(--text);
}

.plan ul {
  list-style: none;
  padding: 0;
  margin: clamp(10px, 1.5vh, 16px) 0 clamp(14px, 1.9vh, 20px);
  display: grid;
  gap: 9px;
  font-size: clamp(13.5px, 1.05vw, 14.5px);
  color: var(--mute);
  font-weight: 500;
}

.plan li::before {
  content: '✓';
  color: var(--acc2);
  margin-right: 10px;
  font-weight: 700;
}

.plan .btn {
  margin-top: auto;
  border-radius: 12px;
  height: 44px;
  font-size: 14.5px;
}

.plan.rec {
  border-color: var(--a60);
  transform: translateY(-5px);
}

.badge {
  font: 700 12px var(--font-sans);
  background: var(--acc);
  color: #fff;
  padding: 4px 10px;
  border-radius: 6px;
  opacity: 0;
  transform: scale(0.85);
  transition: 0.25s var(--ease);
}

.plan.rec .badge {
  opacity: 1;
  transform: none;
}

.plan.rec .btn-ghost {
  background: var(--acc);
  color: #fff;
  border-color: transparent;
}

/* Slide 4 Footer Cards + Blue CTA + Sitemap */
.foot-cards {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 18px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 16.5px;
  color: var(--text);
}

.logo {
  width: 29px;
  height: 29px;
  border-radius: 8px;
  background: var(--acc);
  color: #fff;
  display: grid;
  place-items: center;
}

.logo svg {
  width: 16px;
  height: 16px;
}

.fl {
  padding: clamp(22px, 2.4vh, 30px);
  position: relative;
  overflow: hidden;
  min-height: clamp(200px, 25vh, 270px);
  display: flex;
  flex-direction: column;
}

.fl .chev {
  position: absolute;
  right: 26px;
  top: 30px;
  width: 160px;
  opacity: 0.07;
  color: var(--text);
}

.fl h5 {
  font-size: clamp(19px, 1.6vw, 23px);
  letter-spacing: -0.035em;
  line-height: 1.32;
  margin-top: auto;
  max-width: 440px;
  color: var(--text);
}

.fl .row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 18px;
}

.auth-quick-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.guest-pill {
  font: 600 12.5px var(--font-sans);
  color: var(--acc2);
  background: var(--a08);
  border: 1px solid var(--a25);
  padding: 6px 12px;
  border-radius: 99px;
}

.fr {
  background: var(--acc);
  border-radius: 18px;
  padding: clamp(24px, 2.6vh, 32px);
  color: #fff;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  overflow: hidden;
}

.fr .cap {
  color: rgba(255, 255, 255, 0.88);
  font-size: 14px;
}

.fr h5 {
  font-size: clamp(26px, 2.8vw, 40px);
  letter-spacing: -0.04em;
  line-height: 1.1;
  font-weight: 700;
  margin-top: 6px;
  color: #ffffff;
}

.fr form {
  display: flex;
  gap: 8px;
  background: #fff;
  border: 0;
  border-radius: 12px;
  padding: 5px;
  margin-top: 20px;
}

.fr input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: 0;
  color: #0f172a;
  font: 500 14.5px var(--font-sans);
  padding: 0 14px;
}

.fr input::placeholder {
  color: #64748b;
}

.fr form .btn {
  border-radius: 9px;
  background: var(--badge-dark);
  color: #fff;
  height: 42px;
  font-size: 14px;
}

.tele {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  padding: clamp(14px, 1.9vh, 18px) 0;
  margin-top: clamp(18px, 2.5vh, 28px);
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  font: 500 13px var(--font-sans);
  color: var(--mute);
}

.tele span {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.tele i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--acc);
}

.tele-link {
  font-weight: 700;
  color: var(--acc2);
}

.home-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 24px;
  padding: clamp(24px, 3vh, 36px) 0 12px;
  color: var(--text2);
}

.hf-brand p {
  font-size: 13px;
  color: var(--mute);
  margin: 6px 0 0;
}

.hf-links {
  display: flex;
  flex-wrap: wrap;
  gap: 22px;
  font-size: 13.5px;
  color: var(--text2);
}

.hf-links a:hover {
  color: var(--text);
  font-weight: 600;
}

.hf-copy {
  font-size: 12.5px;
  color: var(--mute);
}

@media (max-width: 900px) {
  .wrap {
    padding: 0 20px;
  }

  .pager {
    display: none;
  }

  .slide {
    min-height: auto;
    padding: 86px 0 42px;
  }

  .hero .wrap,
  .trophy-db-grid,
  .zrow,
  .plans,
  .calc,
  .foot-cards {
    grid-template-columns: 1fr;
  }

  .hero .wrap > div:first-child {
    position: relative;
    z-index: 4;
  }

  .yt-home[data-home-theme='dark'] .hero .wrap > div:first-child {
    background: radial-gradient(ellipse at 40% 45%, rgba(2, 5, 11, 0.72), rgba(2, 5, 11, 0.25) 75%, transparent);
    border-radius: 20px;
    padding: 8px 10px 12px;
    margin: -8px -10px -12px;
  }

  .yt-home[data-home-theme='dark'] .hero p.sub {
    color: var(--text2);
  }

  .hero :deep(.globe-box) {
    height: clamp(290px, 40vh, 360px);
  }

  .zrow.rev .zcopy,
  .zrow.rev .zpanel {
    order: unset;
  }

  .sec-head {
    flex-direction: column;
    align-items: flex-start;
  }

  .srow {
    grid-template-columns: 95px 1fr 82px;
  }
}

@media (max-width: 560px) {
  .ai-verdict-grid {
    grid-template-columns: 1fr;
  }
}
</style>
