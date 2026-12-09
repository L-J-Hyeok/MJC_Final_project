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
import HomeNoticeTicker from '../components/home/HomeNoticeTicker.vue'
import HomeDriftWall from '../components/home/HomeDriftWall.vue'
import HomeLiveAiPanel from '../components/home/HomeLiveAiPanel.vue'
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
  { id: 'glue', label: '02 · 공식 갤러리' },
  { id: 'alerts', label: '03 · AI 추천' },
  { id: 'explore', label: '04 · 예산 탐색' },
  { id: 'foot', label: '05 · 빠른 비교 · 마이페이지' },
]

const activeSlide = ref(0)
const wheelImpulse = ref(0)
const isTransitioning = ref(false)
let transitionTimer = 0
const isSnapMode = ref(
  typeof window !== 'undefined' ? window.innerWidth > 900 && window.innerHeight >= 640 : false,
)
let lockUntil = 0
let wheelAcc = 0

const allProducts = ref([])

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

// Slide 3: Budget Explorer
const budget = ref(140)
const budgetPct = computed(() => `${((budget.value - 20) / 330) * 100}%`)
const activePlanIdx = computed(() => (budget.value <= 60 ? 0 : budget.value <= 180 ? 1 : 2))

const BUDGET_REC = [
  {
    name: '무선이어폰 · 스마트워치 엔트리',
    pair: 'Buds3 Pro ↔ AirPods Pro 2',
    sub: '실속형',
    category: 'earbuds',
    matchNames: ['buds3 pro', 'airpods pro 2'],
    route: { path: '/compare', query: { category: 'earbuds' } },
  },
  {
    name: '스마트폰 · 태블릿 주력',
    pair: 'iPhone 17 Pro ↔ Galaxy S25',
    sub: '',
    category: 'smartphone',
    matchNames: ['iphone 17 pro', 'galaxy s25'],
    route: { path: '/compare', query: { category: 'smartphone' } },
  },
  {
    name: '프로 노트북 워크스테이션',
    pair: 'MacBook Pro ↔ Galaxy Book4',
    sub: '풀스펙',
    category: 'laptop',
    matchNames: ['macbook pro', 'galaxy book4'],
    route: { path: '/compare', query: { category: 'laptop' } },
  },
]
const catalogStatus = ref('loading')
const currentRec = computed(() => {
  const base = BUDGET_REC[activePlanIdx.value] ?? BUDGET_REC[1]
  if (!allProducts.value.length || !Array.isArray(base.matchNames)) return base
  const matched = base.matchNames
    .map((kw) => allProducts.value.find((p) => p.category?.dbCategory === base.category && String(p.name || '').toLowerCase().includes(kw)))
    .filter(Boolean)
  if (matched.length < 2) return base
  if (base.category === 'smartphone') {
    const variants = matched.map((p) => p.defaultVariantId || p.compareRoute?.query?.variants).filter(Boolean).join(',')
    return variants ? { ...base, route: { path: '/compare', query: { category: 'smartphone', variants } } } : base
  }
  const models = matched.map((p) => p.modelId || p.compareRoute?.query?.model_id).filter(Boolean).join(',')
  const skus = matched.map((p) => p.compareRoute?.query?.sku_id || p.defaultVariantId).filter(Boolean).join(',')
  return models ? { ...base, route: { path: '/compare', query: { category: base.category, models, ...(skus ? { skus } : {}) } } } : base
})

const PLANS = [
  {
    name: '무선이어폰 · 워치',
    price: '20~60만 원',
    cap: '실속 · 웨어러블',
    features: [
      'AirPods Pro 2 ↔ Galaxy Buds3 Pro',
      'Apple Watch ↔ Galaxy Watch 비교',
      '다나와 참고 가격 · 실시간 가격조회 연동',
    ],
    cta: '이어폰 비교',
    route: { path: '/compare', query: { category: 'earbuds' } },
  },
  {
    name: '스마트폰 · 태블릿',
    price: '70~180만 원',
    cap: '주력 플래그십 · AI 추천',
    features: [
      'iPhone 17 시리즈 ↔ Galaxy S25 시리즈',
      '6대 제품군 맞춤 AI 추천 엔진 지원',
      '2~3대 동시 비교 · 차이 항목 하이라이트',
    ],
    cta: '스마트폰 비교',
    route: { path: '/compare', query: { category: 'smartphone' } },
  },
  {
    name: '프로 노트북',
    price: '190~350만 원',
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

const matchingBudgetCountLabel = computed(() => {
  if (catalogStatus.value === 'loading') return '확인 중'
  if (catalogStatus.value === 'error') return '조회 실패'
  const maxWon = budget.value * 10000
  const priced = allProducts.value.filter((p) => {
    const pr = p.currentLowestPriceKrw ?? p.launchPriceKrw ?? 0
    return pr > 0 && pr <= maxWon
  })
  return `${priced.length}종`
})

const scrollUv = computed(() => activeSlide.value / Math.max(1, SLIDES.length - 1))

function goSlide(idx) {
  const next = Math.max(0, Math.min(SLIDES.length - 1, idx))
  if (next !== activeSlide.value && isSnapMode.value && typeof window !== 'undefined') {
    isTransitioning.value = true
    if (transitionTimer) window.clearTimeout(transitionTimer)
    transitionTimer = window.setTimeout(() => {
      isTransitioning.value = false
    }, 520)
  }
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
    wheelImpulse.value = dir * (Date.now() % 1000 + 1)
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

watch(
  isSnapMode,
  (snap) => {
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
    catalogStatus.value = 'loading'
    const res = await fetchUnifiedCatalog()
    allProducts.value = res.products || []
    catalogStatus.value = 'ready'
  } catch (_) {
    catalogStatus.value = 'error'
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

    <!-- ScrollVelocity Notice Ticker directly below Top Navbar -->
    <HomeNoticeTicker
      :wheel-impulse="wheelImpulse"
      :total-count="totalCount"
    />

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
              AI 맞춤 추천 · 6대 제품군 스펙 비교 · 조립 PC 호환성 견적을 한곳에서.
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
           SLIDE 1: FRAMELESS 3D OFFICIAL DRIFT WALL (#glue)
           ================================================================= -->
      <section id="glue" class="slide slide--drift" :class="{ active: activeSlide === 1, far: isSnapMode && Math.abs(activeSlide - 1) > 1 }">
        <HomeDriftWall
          :paused="isSnapMode ? activeSlide !== 1 : false"
          :total-count="totalCount"
          :catalog-products="allProducts"
        />
      </section>

      <!-- =================================================================
           SLIDE 2: AUTO-DEMO + REAL LIVE AI (#alerts)
           ================================================================= -->
      <section id="alerts" class="slide feat" :class="{ active: activeSlide === 2, far: isSnapMode && Math.abs(activeSlide - 2) > 1 }">
        <div class="wrap">
          <div class="zrow rev in">
            <div class="zcopy">
              <span class="n">AI 맞춤형 추천 · 스펙 탐색</span>
              <h3>
                예산과 일상에 맞춘<br />
                최적의 기기를 찾습니다.
              </h3>
              <div class="ctas" style="margin-top: 22px">
                <router-link
                  to="/recommend"
                  class="btn btn-acc btn-sm-h"
                >
                  AI 추천 시작 →
                </router-link>
                <router-link
                  to="/pc"
                  class="btn btn-ghost btn-sm-h"
                >
                  조립 PC-FIT →
                </router-link>
                <router-link
                  :to="{ path: '/products', query: { saved: '1' } }"
                  class="btn btn-ghost btn-sm-h"
                >
                  관심 기종 ({{ savedStore.count }})
                </router-link>
              </div>
            </div>

            <HomeLiveAiPanel
              :user="currentUser"
              :catalog-products="allProducts"
              :paused="isSnapMode ? activeSlide !== 2 : false"
            />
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
                <span>20만원</span>
                <b class="budget-selection">
                  <span>{{ budget }}만원 이하</span>
                  <small>({{ matchingBudgetCountLabel }})</small>
                </b>
                <span>350만원</span>
              </div>
            </div>

            <div class="rec-box">
              <span class="cap">대표 매치업</span>
              <div class="pl">{{ currentRec.name }}</div>
              <div class="pr">
                <span>{{ currentRec.pair }}</span>
                <small v-if="currentRec.sub">{{ currentRec.sub }}</small>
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
                기기로움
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
                <span class="cap">1:1 스펙 비교</span>
                <h5>
                  두 모델을 나란히<br />
                  바로 비교하세요.
                </h5>
              </div>
              <div class="fr-cta-wrap">
                <router-link
                  :to="{ path: '/compare', query: { category: 'smartphone' } }"
                  class="btn fr-compare-btn"
                >
                  스펙 비교 보기 →
                </router-link>
              </div>
            </div>
          </div>

          <div class="tele">
            <span><i></i>6대 제품군 공식 사양 ({{ totalCount }}종) · 비교함 ({{ compareStore.count }}개 담김)</span>
            <span><i></i>PC-FIT INTEGRATION · 실시간 호환성 검사 (CPU · GPU · 메인보드 · 파워 부품 간 호환성 자동 검증)</span>
            <router-link to="/pc" class="tele-link">조립 PC · PC-FIT 바로가기 →</router-link>
          </div>

          <footer class="home-footer">
            <div class="hf-brand">
              <router-link to="/" class="brand">기기로움</router-link>
              <p>더 많은 선택보다, 나에게 맞는 선택.</p>
            </div>
            <div class="hf-links">
              <router-link to="/products">전체 기기 탐색</router-link>
              <router-link to="/compare">제품 스펙 비교</router-link>
              <router-link to="/profile">마이페이지 · 보유 기기</router-link>
              <router-link to="/history">추천 이력</router-link>
              <router-link to="/pc">조립 PC · PC-FIT</router-link>
            </div>
            <small class="hf-copy">6대 IT 기기 · 조립 PC AI 추천 · 스펙 비교 플랫폼</small>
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
  max-width: min(var(--container-max, 1280px), 93vw);
  width: 100%;
  margin: 0 auto;
  padding: 0 var(--container-gutter, clamp(20px, 3vw, 32px));
}

.slide {
  min-height: 100vh;
  display: flex;
  align-items: center;
  padding: clamp(120px, 12.5vh, 142px) 0 clamp(16px, 2.4vh, 28px);
  position: relative;
}

.slide--drift {
  padding: clamp(108px, 11vh, 122px) 0 0;
  align-items: stretch;
}

.slide.far {
  visibility: hidden;
  content-visibility: hidden;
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
  max-width: 540px;
  word-break: keep-all;
}

.hero .ctas {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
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

.zcopy .ctas {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.zpanel {
  padding: clamp(20px, 2.2vw, 28px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ai-support-note {
  display: block;
  margin-top: 6px;
  font-size: 0.85em;
  line-height: 1.5;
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
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px 12px;
  font: 500 12px/1.5 var(--font-sans);
  font-variant-numeric: tabular-nums;
  color: var(--dim);
  margin-top: 14px;
}

.ticks > span {
  white-space: nowrap;
}

.ticks .budget-selection {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 2px 6px;
  text-align: center;
  color: var(--text);
  font-size: 15px;
  font-weight: 700;
}

.budget-selection small {
  color: var(--dim);
  font-size: 12px;
  font-weight: 500;
}

@media (max-width: 560px) {
  .ticks {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  .ticks > span:last-child {
    grid-column: 2;
    grid-row: 1;
    text-align: right;
  }

  .ticks .budget-selection {
    grid-column: 1 / -1;
    grid-row: 2;
    font-size: 16px;
  }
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

.fr-cta-wrap {
  margin-top: 24px;
}

.fr-compare-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 58px;
  padding: 0 24px;
  border-radius: 14px;
  background: #ffffff;
  color: #0f172a;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.01em;
  box-shadow: 0 12px 26px rgba(15, 23, 42, 0.2);
  transition: transform 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease;
}

.fr-compare-btn:hover {
  background: #f8fafc;
  transform: translateY(-2px);
  box-shadow: 0 16px 30px rgba(15, 23, 42, 0.26);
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

  .hero.slide {
    padding-top: 112px;
  }

  .hero .wrap,
  .trophy-db-grid,
  .zrow,
  .zrow.rev,
  .plans,
  .calc,
  .foot-cards {
    grid-template-columns: minmax(0, 1fr);
  }

  .zrow > *,
  .foot-cards > * {
    min-width: 0;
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
}

@media (max-width: 560px) {
  .fr-compare-btn {
    min-height: 52px;
    font-size: 16px;
  }
}
</style>
