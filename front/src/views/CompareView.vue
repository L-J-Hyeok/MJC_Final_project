<template>
  <section class="section-wrap compare-page">
    <div class="section-heading">
      <div>
        <h1>제품 스펙 비교</h1>
        <p>같은 기준으로 나란히 보고, 나에게 필요한 차이를 찾아보세요.</p>
      </div>
      <!-- Category Tabs -->
      <div class="category-tabs" role="tablist" aria-label="기기 카테고리 전환">
        <button
          v-for="category in categories"
          :key="category.code"
          type="button"
          role="tab"
          :class="['cat-tab-btn', { active: activeCategory === category.code }]"
          :aria-selected="activeCategory === category.code"
          @click="switchCategory(category.code)"
        >
          <span class="cat-tab-label">{{ category.label }}</span><span v-if="categoryCount(category) != null">({{ categoryCount(category) }})</span>
        </button>
      </div>
    </div>

    <v-alert v-if="categoryError" type="error" variant="tonal">
      {{ categoryError }}
      <button type="button" class="retry-btn" @click="loadCategories">다시 시도</button>
    </v-alert>

    <CatalogComparison
      v-if="activeCategory !== 'smartphone'"
      :key="activeCategory"
      :category="activeCategory"
      :label="currentCategoryLabel"
      :api="catalogApi"
      :personalized-api="personalizedApi"
      :is-logged-in="isLoggedIn"
      :initial-model-id="route.query?.model_id"
      :initial-sku-id="route.query?.sku_id"
      :peer-model-id="route.query?.peer_model_id"
      :peer-sku-id="route.query?.peer_sku_id"
      :third-model-id="route.query?.third_model_id"
      :third-sku-id="route.query?.third_sku_id"
      :initial-variants="route.query?.variants"
    />
    <template v-else>
      <!-- Auth check notice for smartphone API -->
      <v-alert
        v-if="activeCategory === 'smartphone' && !isLoggedIn"
        type="info"
        variant="tonal"
        class="auth-notice"
        role="status"
      >
        공개 승인된 스마트폰은 로그인 없이 비교할 수 있어요. 개인화 추천은 로그인 후 이용해 주세요.
        <router-link :to="{ path: '/login', query: { next: route.fullPath } }" class="login-action-link">로그인하기 →</router-link>
      </v-alert>

      <!-- Error message if any -->
      <v-alert v-if="catalogError" type="error" variant="tonal" class="error-notice" role="alert">
        {{ catalogError }}
        <button type="button" class="retry-btn" @click="loadSmartphoneCatalog">다시 시도</button>
      </v-alert>

      <!-- Compare Controls Toolbar -->
      <div class="compare-toolbar">
        <div class="toolbar-top">
          <div class="toolbar-left">
            <span>{{ currentCategoryLabel }} 비교</span>
            <small>검증된 정규 DB 연동</small>
          </div>

          <div class="toolbar-right">
            <button
              type="button"
              :class="['personal-compare-pill', { active: personalizedActive }]"
              :aria-pressed="personalizedActive"
              @click="togglePersonalization"
            >
              {{ personalizedActive ? '내 성향 맞춤 비교 ON' : '내 성향 맞춤 비교' }}
            </button>
            <button
              type="button"
              class="spec-help-pill"
              aria-label="스마트폰 스펙 용어 쉽게 보기"
              @click="specHelpOpen = true"
            >
              <span class="spec-qmark" aria-hidden="true">?</span> 스펙 용어 쉽게 보기
            </button>

            <!-- Slot Count Buttons -->
            <div role="group" aria-label="비교 열 수" class="count-buttons">
              <v-btn
                v-for="n in [2, 3]"
                :key="n"
                :variant="count === n ? 'flat' : 'outlined'"
                :color="count === n ? 'primary' : 'secondary'"
                size="small"
                rounded="pill"
                :aria-pressed="count === n"
                @click="setCount(n)"
              >
                {{ n }}개 비교
              </v-btn>
            </div>
          </div>
        </div>

        <div v-if="groupedSmartphoneModels.length" class="toolbar-pickers">
          <div class="quick-pickers">
            <template v-for="idx in (count === 3 ? [0, 1, 2] : [0, 1])" :key="'qp-' + idx">
              <span v-if="idx > 0" class="quick-vs">VS</span>
              <div class="quick-field">
                <span class="quick-label">기기 {{ idx + 1 }}</span>
                <button
                  type="button"
                  class="quick-select quick-select-btn"
                  :data-brand="selectedProducts[idx]?.brand || ''"
                  :aria-label="`기기 ${idx + 1} 선택 또는 변경`"
                  @click="openPicker(idx)"
                >
                  <span class="quick-select-text">
                    <template v-if="selectedProducts[idx]">
                      [{{ selectedProducts[idx].brand === 'samsung' ? '삼성' : '애플' }}] {{ selectedProducts[idx].model_name }}
                    </template>
                    <template v-else>선택 안 됨</template>
                  </span>
                  <span class="quick-select-caret" aria-hidden="true">▾</span>
                </button>
              </div>
            </template>
          </div>
        </div>
        <div v-if="personalizedNotice" class="personal-summary-banner personal-notice-banner" role="status">
          <span>{{ personalizedNotice }}</span>
          <router-link v-if="!isLoggedIn" :to="{ path: '/login', query: { next: route.fullPath } }" class="personal-login-link">로그인하기 →</router-link>
        </div>
        <div v-else-if="personalizedActive && personalizedInsights" class="personal-summary-banner" role="region" aria-label="내 성향 기준 요약">
          <div class="personal-summary-left">
            <span class="personal-summary-badge">내 성향 적용 중</span>
            <span
              v-for="lbl in (personalizedInsights.profile_summary?.summary_labels || [])"
              :key="lbl"
              class="personal-summary-chip"
            >
              {{ lbl }}
            </span>
            <span v-if="personalizedInsights.profile_summary?.owned_device_name" class="personal-owned-tag">
              보유 기기: {{ personalizedInsights.profile_summary.owned_device_name }}
            </span>
          </div>
          <button type="button" class="personal-off-btn" @click="personalizedActive = false">객관 비교로 돌아가기</button>
        </div>
      </div>

      <!-- Compact Personalized Comparison Report Card (Top position for immediate visibility) -->
      <section
        v-if="!loading && personalizedActive && (personalizedLoading || personalizedReport)"
        class="personal-report-card personal-report-compact"
        role="region"
        aria-label="내 성향·보유 기기 맞춤 비교 리포트"
      >
        <div class="personal-report-head">
          <span class="personal-report-eyebrow">PERSONALIZED VERDICT</span>
          <h3 v-if="personalizedReport">{{ personalizedReport.headline }}</h3>
          <h3 v-else>내 성향·보유 기기 맞춤 요약을 분석하는 중이에요...</h3>
        </div>
        <template v-if="personalizedReport">
          <div class="personal-report-grid">
            <div class="personal-report-col">
              <strong>핵심 근거</strong>
              <ul>
                <li v-for="(reason, rIdx) in (personalizedReport.profile_reasons || []).slice(0, 3)" :key="'pr-' + rIdx">
                  {{ reason }}
                </li>
              </ul>
            </div>
            <div class="personal-report-col">
              <strong>보유 기기 대비 요약</strong>
              <p>{{ personalizedReport.owned_device_comparison }}</p>
            </div>
          </div>
          <details
            v-if="(personalizedReport.profile_reasons?.length || 0) > 3 || personalizedReport.tradeoffs?.length"
            class="personal-report-more"
          >
            <summary>아쉬운 점 · 추가 근거 보기</summary>
            <div class="personal-report-more-body">
              <ul v-if="(personalizedReport.profile_reasons?.length || 0) > 3">
                <li v-for="(reason, rIdx) in personalizedReport.profile_reasons.slice(3)" :key="'pr-more-' + rIdx">
                  {{ reason }}
                </li>
              </ul>
              <ul v-if="personalizedReport.tradeoffs?.length">
                <li v-for="(tr, tIdx) in personalizedReport.tradeoffs" :key="'tr-' + tIdx">
                  {{ tr }}
                </li>
              </ul>
            </div>
          </details>
        </template>
      </section>

      <!-- Skeleton Loading Indicator (Zero Layout Shift) -->
      <div v-if="loading" class="compare-skeleton-wrap" role="status" aria-label="기기 사양 데이터를 불러오는 중">
        <span class="sr-only">기기 사양 데이터를 불러오고 있어요...</span>
        <div class="skeleton-cards-grid" :style="{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }">
          <div v-for="n in count" :key="'skel-card-' + n" class="skeleton-card">
            <div class="skeleton-block skel-img"></div>
            <div class="skeleton-block skel-title"></div>
            <div class="skeleton-block skel-meta"></div>
          </div>
        </div>
        <div class="skeleton-rows">
          <div v-for="r in 4" :key="'skel-row-' + r" class="skeleton-block skel-row"></div>
        </div>
      </div>

      <!-- Visual Product Comparison Component -->
      <SpecComparison
        v-else
        :products="selectedProducts"
        :catalog="currentCatalog"
        :count="count"
        v-model:show-diff-only="showDiffOnly"
        :category="activeCategory"
        :personalized-active="personalizedActive"
        :personalized-insights="personalizedInsights"
        @select="openPicker"
        @remove="removeSlot"
        @select-variant="onSelectVariant"
      />

      <!-- 비교 기기 유튜브 · 블로그 실사용 리뷰 -->
      <section v-if="!loading && activeReviewDevice" class="compare-review-section" aria-label="비교 기기 실사용 리뷰">
        <div v-if="reviewDevices.length > 1" class="compare-review-tabs" role="tablist" aria-label="리뷰를 볼 비교 기기 선택">
          <button
            v-for="(item, idx) in reviewDevices"
            :key="item.variant_id || item.model_name"
            type="button"
            role="tab"
            class="compare-review-tab"
            :class="{ active: reviewSlotIdx === idx }"
            :aria-selected="reviewSlotIdx === idx"
            @click="reviewSlotIdx = idx"
          >
            기기 {{ idx + 1 }} · {{ item.model_name }}
          </button>
        </div>
        <ReviewMediaShelf
          mode="device"
          category="smartphone"
          :brand="activeReviewDevice.brand || ''"
          :model-name="activeReviewDevice.model_name || ''"
        />
      </section>

      <!-- Comparison Footnotes & Policy Notices -->
      <div class="compare-notes">
        <div class="compare-handoff-strip">
          <span>비교 중인 {{ currentCategoryLabel }} 후보 중 어떤 기기가 내 예산·사용 목적에 맞는지 고민되시나요?</span>
          <router-link :to="`/recommend?category=${activeCategory}`" class="compare-to-recommend-link">
            AI {{ currentCategoryLabel }} 맞춤 추천 받기 →
          </router-link>
        </div>
        <p>• 스마트폰은 검증된 공식 카탈로그 데이터베이스를 연동하며, 미공개(pending) 모델은 노출되지 않습니다.</p>

        <p>• 일반 스펙 비교는 AI를 호출하지 않으며, 공개 제품 카탈로그에서 직접 불러옵니다.</p>
        <p>• 표시된 출고가 및 참고 가격은 실제 판매처의 현재 판매가 및 재고와 다를 수 있습니다.</p>
      </div>

      <!-- Smartphone Spec Guide Dialog -->
      <v-dialog v-model="specHelpOpen" max-width="640">
        <v-card :class="['picker-card', { 'is-dark-modal': !themeStore.isWhite }]">
          <div class="picker-header">
            <h2>스마트폰 핵심 스펙 쉽게 보기</h2>
            <button type="button" class="close-btn" @click="specHelpOpen = false" aria-label="닫기">✕</button>
          </div>
          <p class="spec-guide-intro">
            비교표에 나오는 스마트폰 핵심 사양을 어려운 용어 없이 쉽게 정리했습니다.
          </p>
          <div class="spec-guide-grid">
            <div v-for="item in SMARTPHONE_SPEC_GUIDE" :key="item.name" class="spec-guide-item">
              <strong>{{ item.name }}</strong>
              <p>{{ item.desc }}</p>
            </div>
          </div>
        </v-card>
      </v-dialog>

      <!-- Product Selection Dialog Modal -->
      <v-dialog v-model="pickerOpen" max-width="640">
        <v-card :class="['picker-card', { 'is-dark-modal': !themeStore.isWhite }]">
          <div class="picker-header">
            <h2>{{ currentCategoryLabel }} 선택 · 기기 {{ pickerSlotIndex + 1 }}</h2>
            <button type="button" class="close-btn" @click="pickerOpen = false" aria-label="닫기">✕</button>
          </div>

          <!-- Search Bar -->
          <div class="picker-search-bar">
            <input
              v-model="pickerQuery"
              type="text"
              :placeholder="`제조사, 모델명, 모델번호 검색 (예: ${activeCategory === 'tablet' ? 'Tab S9, iPad Pro' : activeCategory === 'smartwatch' ? 'Galaxy Watch, Apple Watch' : 'S24, iPhone'})`"
              class="picker-input"
              @keydown.enter.prevent
            >
          </div>

          <!-- Brand Filter Tabs -->
          <div class="picker-brand-tabs">
            <button
              type="button"
              :class="['brand-tab', { active: pickerBrand === 'all' }]"
              @click="pickerBrand = 'all'"
            >
              전체 ({{ filteredCatalog.length }})
            </button>
            <button
              type="button"
              :class="['brand-tab', { active: pickerBrand === 'samsung' }]"
              @click="pickerBrand = 'samsung'"
            >
              삼성전자
            </button>
            <button
              type="button"
              :class="['brand-tab', { active: pickerBrand === 'apple' }]"
              @click="pickerBrand = 'apple'"
            >
              Apple
            </button>
          </div>

          <!-- Product List -->
          <div class="picker-product-list" role="listbox">
            <div
              v-for="item in filteredCatalog"
              :key="item.modelKey || item.variant_id || item.id"
              class="picker-product-item"
              role="option"
              tabindex="0"
              @click="chooseProduct(item)"
              @keydown.enter="chooseProduct(item)"
            >
              <div class="item-left">
                <span class="item-brand-tag" :class="`tag-${item.brand}`">
                  {{ item.brand_name || (item.brand === 'samsung' ? '삼성' : '애플') }}
                </span>
                <div>
                  <strong class="item-model-name">{{ item.model_name }}</strong>
                  <span class="item-sub">
                    {{ item.domestic_model_number || '모델번호 없음' }}
                    {{ item.storages?.length ? `· ${item.storages.map(formatCapacityBadge).join(' / ')}` : '' }}
                    {{ item.colors?.length ? `· 색상 ${item.colors.length}종` : '' }}
                  </span>

                </div>
              </div>
              <div class="item-right">
                <span class="item-date">{{ item.released_on_kr || item.released_on || '' }}</span>
                <span class="item-select-action">선택</span>
              </div>
            </div>

            <div v-if="!filteredCatalog.length" class="picker-empty">
              검색 조건에 맞는 기기가 없어요.
            </div>
          </div>

          <div class="picker-footer">
            <button type="button" class="picker-cancel-btn" @click="pickerOpen = false">취소</button>
          </div>
        </v-card>
      </v-dialog>

      <!-- Floating Diff Toggle Button -->
      <div
        v-if="!loading && selectedProducts.filter(Boolean).length >= 2 && !specHelpOpen && !pickerOpen"
        class="detail-compare-float"
      >
        <button
          type="button"
          class="float-diff-btn"
          :aria-pressed="showDiffOnly"
          @click="showDiffOnly = !showDiffOnly"
        >
          <span class="float-check-box" aria-hidden="true">{{ showDiffOnly ? '✓' : '' }}</span>
          <span>차이 있는 항목만 보기</span>
          <span class="float-diff-badge">{{ showDiffOnly ? 'ON' : 'OFF' }}</span>
        </button>
      </div>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useStore } from 'vuex'
import { useRoute, useRouter } from 'vue-router'
import SpecComparison from '../components/SpecComparison.vue'
import ReviewMediaShelf from '../components/common/ReviewMediaShelf.vue'
import { useMemberApi, memberMessage } from '../composables/useMemberApi'
import { createSmartphoneApi } from '../api/smartphones'
import { createComparePersonalizationApi } from '../api/comparePersonalization'
import CatalogComparison from '../components/CatalogComparison.vue'
import { createCatalogApi } from '../api/catalog'
import { request } from '../api/client'
import { useHomeTheme } from '../composables/useHomeTheme'

const store = useStore()
const themeStore = useHomeTheme()
const route = useRoute() || { query: {} }
const router = useRouter()
const memberApi = useMemberApi()
const phoneApi = createSmartphoneApi(memberApi)
const personalizedApi = createComparePersonalizationApi(memberApi)

const catalogApi = createCatalogApi(request)
const categories = ref([{ code: 'smartphone', label: '스마트폰' }])
const categoryError = ref('')
let categoriesLoading = false

const activeCategory = ref(route.query?.category || 'smartphone')

const count = ref(2)
const showDiffOnly = ref(false)
const loading = ref(false)
const catalogError = ref('')

// Smartphone catalog from MySQL
const smartphoneCatalog = ref([])

// Slots holding selected devices for current category (indices 0, 1, 2)
const selectedSlots = ref([null, null, null])

const selectedProducts = computed(() => {
  return selectedSlots.value.slice(0, count.value)
})

const reviewSlotIdx = ref(0)
const reviewDevices = computed(() => selectedProducts.value.filter(Boolean))
const activeReviewDevice = computed(() => reviewDevices.value[reviewSlotIdx.value] || reviewDevices.value[0] || null)
watch(reviewDevices, (list) => {
  if (reviewSlotIdx.value >= list.length) reviewSlotIdx.value = 0
})

// Quick select dropdown bindings for slots 0, 1, 2
const quickSlot1 = ref('')
const quickSlot2 = ref('')
const quickSlot3 = ref('')

// Dialog state
const specHelpOpen = ref(false)
const SMARTPHONE_SPEC_GUIDE = [
  { name: '칩셋 (AP · 두뇌)', desc: '앱 실행 속도, 게임 프레임, 사진 보정, AI 기능 속도를 결정하는 스마트폰의 핵심 두뇌입니다.' },
  { name: '주사율 (Hz · 화면 부드러움)', desc: '1초에 화면을 몇 번 새로 그리는지 뜻합니다. 120Hz는 60Hz보다 스크롤과 화면 전환이 훨씬 부드럽습니다.' },
  { name: 'RAM (메모리)', desc: '여러 앱을 동시에 켜둘 때 버벅이지 않게 해주는 작업 공간입니다. 클수록 멀티태스킹과 AI 기능에 유리합니다.' },
  { name: '저장용량 (GB)', desc: '사진·동영상·앱을 저장하는 공간입니다. 사진과 영상을 많이 찍거나 게임을 즐기면 256GB 이상이 여유롭습니다.' },
  { name: '배터리 (mAh)', desc: '배터리 크기를 뜻합니다. 숫자가 클수록 오래 가지만, 칩셋 전력 효율과 화면 크기에 따라서도 실제 사용 시간이 달라집니다.' },
  { name: '무게 · 5G / 무선충전', desc: '한 손 휴대성을 원하면 170~190g대가 편하며, 무선충전과 5G 지원 여부로 충전·통신 편의성을 확인할 수 있습니다.' }
]
const pickerOpen = ref(false)
const pickerSlotIndex = ref(0)
const pickerQuery = ref('')
const pickerBrand = ref('all')

const abortController = new AbortController()
let personalizedRequest = null

const isLoggedIn = computed(() => !!store.state.user)

const personalizedActive = ref(false)
const personalizedInsights = ref(null)
const personalizedReport = ref(null)
const personalizedLoading = ref(false)
const personalizedNotice = ref('')
const personalizedCache = new Map()

const activeSmartphoneItems = computed(() => {
  return selectedProducts.value
    .filter(p => p && (p.variant_id || p.id))
    .map(p => ({ variant_id: Number(p.variant_id || p.id) }))
    .filter(x => Number.isFinite(x.variant_id) && x.variant_id > 0)
})

const activeSmartphoneSelectionKey = computed(() => {
  return activeSmartphoneItems.value.map(x => x.variant_id).join(',')
})

async function loadSmartphonePersonalization() {
  if (!personalizedActive.value) return
  const items = activeSmartphoneItems.value
  if (items.length < 2) return
  const cacheKey = `smartphone:${activeSmartphoneSelectionKey.value}`
  if (personalizedCache.has(cacheKey)) {
    const cached = personalizedCache.get(cacheKey)
    personalizedInsights.value = cached.insights
    personalizedReport.value = cached.report
    return
  }
  personalizedRequest?.abort()
  const current = new AbortController()
  personalizedRequest = current
  personalizedLoading.value = true
  personalizedNotice.value = ''
  try {
    const body = { category: 'smartphone', items }
    const [insRes, repRes] = await Promise.all([
      personalizedApi.insights(body, current.signal),
      personalizedApi.report(body, current.signal)
    ])
    if (current.signal.aborted) return
    personalizedInsights.value = insRes?.data || null
    personalizedReport.value = repRes?.data || null
    personalizedCache.set(cacheKey, {
      insights: personalizedInsights.value,
      report: personalizedReport.value
    })
  } catch (err) {
    if (!current.signal.aborted) {
      personalizedActive.value = false
      personalizedNotice.value = memberMessage(err) || '개인화 비교 정보를 불러오지 못했어요.'
    }
  } finally {
    if (!current.signal.aborted) personalizedLoading.value = false
  }
}

function togglePersonalization() {
  personalizedNotice.value = ''
  if (personalizedActive.value) {
    personalizedActive.value = false
    return
  }
  if (!isLoggedIn.value) {
    personalizedNotice.value = '내 성향·보유 기기 맞춤 비교는 로그인 후 이용할 수 있어요.'
    return
  }
  if (activeSmartphoneItems.value.length < 2) {
    personalizedNotice.value = '비교할 스마트폰 2개 이상을 먼저 선택해 주세요.'
    return
  }
  personalizedActive.value = true
  loadSmartphonePersonalization()
}

watch(activeSmartphoneSelectionKey, () => {
  if (personalizedActive.value && activeSmartphoneItems.value.length >= 2) {
    loadSmartphonePersonalization()
  }
})

const currentCategoryLabel = computed(() => categories.value.find(item => item.code === activeCategory.value)?.label)

function categoryCount(category) {
  if (!category) return null
  if (category.code === 'smartphone' && groupedSmartphoneModels.value.length) {
    return groupedSmartphoneModels.value.length
  }
  return typeof category.model_count === 'number' ? category.model_count : null
}

async function loadCategories() {
  if (categoriesLoading) return
  categoriesLoading = true
  categoryError.value = ''
  try {
    categories.value = (await catalogApi.categories(abortController.signal)).data
    if (route.query?.category && categories.value.some(c => c.code === route.query.category)) {
      activeCategory.value = route.query.category
    }
  } catch (error) {
    if (!abortController.signal.aborted) categoryError.value = memberMessage(error)
  } finally {
    categoriesLoading = false
  }
}

function isValidColorName(color) {
  if (!color || typeof color !== 'string') return false
  const c = color.trim().toLowerCase()
  return Boolean(c && c !== 'unspecified' && c !== '미정')
}

function formatCapacityBadge(gb) {
  const n = Number(gb || 0)
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024}TB`
  return n ? `${n}GB` : ''
}

function modelGroupKey(item) {
  if (!item) return ''
  if (item.smartphone_id !== undefined && item.smartphone_id !== null && String(item.smartphone_id).trim() !== '') {
    return String(item.smartphone_id).trim()
  }
  const code = String(item.domestic_model_number || '').trim().toUpperCase()
  if (code) return `${String(item.brand || '').toLowerCase()}::${code}`
  return `${String(item.brand || '').toLowerCase()}::${String(item.model_name || '').trim().toLowerCase()}`
}

const currentCatalog = smartphoneCatalog

const groupedSmartphoneModels = computed(() => {
  const groups = new Map()
  for (const item of smartphoneCatalog.value) {
    if (!item || item.is_test) continue
    const key = modelGroupKey(item)
    if (!key) continue
    if (!groups.has(key)) {
      groups.set(key, [])
    }
    groups.get(key).push(item)
  }

  const list = []
  for (const [modelKey, rawVariants] of groups.entries()) {
    const seenVariant = new Set()
    const variants = []
    for (const v of rawVariants) {
      const vid = String(v.variant_id || v.id || `${v.storage_gb}-${v.color}-${v.ram_gb || ''}`)
      if (seenVariant.has(vid)) continue
      seenVariant.add(vid)
      variants.push(v)
    }
    variants.sort((a, b) => {
      const sa = Number(a.storage_gb || 0)
      const sb = Number(b.storage_gb || 0)
      if (sa !== sb) return sa - sb
      const ca = String(a.color || '')
      const cb = String(b.color || '')
      const cmp = ca.localeCompare(cb, 'ko')
      if (cmp !== 0) return cmp
      return Number(a.ram_gb || 0) - Number(b.ram_gb || 0)
    })

    const storages = [...new Set(variants.map(v => Number(v.storage_gb)).filter(n => n > 0))].sort((a, b) => a - b)
    const colorMap = new Map()
    for (const v of variants) {
      if (!isValidColorName(v.color)) continue
      const norm = v.color.trim().toLowerCase()
      if (!colorMap.has(norm)) colorMap.set(norm, v.color.trim())
    }
    const colors = [...colorMap.values()].sort((a, b) => a.localeCompare(b, 'ko'))
    const representative = variants.find(v => v.price) || variants[0]

    list.push({
      modelKey,
      smartphone_id: representative?.smartphone_id ?? null,
      brand: representative?.brand || '',
      model_name: representative?.model_name || '',
      domestic_model_number: representative?.domestic_model_number || null,
      released_on_kr: representative?.released_on_kr || null,
      storages,
      colors,
      variants,
      representative
    })
  }

  return list.sort((a, b) => {
    const da = String(a.released_on_kr || '')
    const db = String(b.released_on_kr || '')
    if (da !== db) return db.localeCompare(da)
    const ba = String(a.brand || '')
    const bb = String(b.brand || '')
    if (ba !== bb) return ba.localeCompare(bb)
    return String(a.model_name || '').localeCompare(String(b.model_name || ''), 'ko')
  })
})

const filteredCatalog = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase()
  if (activeCategory.value === 'smartphone') {
    return groupedSmartphoneModels.value.filter(m => {
      if (pickerBrand.value !== 'all' && m.brand !== pickerBrand.value) return false
      if (!q) return true
      const model = (m.model_name || '').toLowerCase()
      const num = (m.domestic_model_number || '').toLowerCase()
      const brand = (m.brand || '').toLowerCase()
      const brandKr = brand === 'samsung' ? '삼성' : brand === 'apple' ? '애플' : ''
      const chipset = (m.representative?.chipset || m.representative?.details_json?.chipset || '').toLowerCase()
      return model.includes(q) || num.includes(q) || brand.includes(q) || brandKr.includes(q) || chipset.includes(q)
    })
  }
  return []
})

function setCount(n) {
  count.value = Math.min(3, Math.max(2, n))
}

function syncQuickSlots() {
  quickSlot1.value = modelGroupKey(selectedSlots.value[0])
  quickSlot2.value = modelGroupKey(selectedSlots.value[1])
  quickSlot3.value = modelGroupKey(selectedSlots.value[2])
}

function onQuickSelect(slotIndex, id) {
  if (!id) {
    selectedSlots.value[slotIndex] = null
    syncQuickSlots()
    return
  }
  if (activeCategory.value === 'smartphone') {
    const modelGroup = groupedSmartphoneModels.value.find(m => m.modelKey === String(id))
    if (modelGroup?.representative) {
      selectedSlots.value[slotIndex] = { ...modelGroup.representative }
      syncQuickSlots()
    }
    return
  }

}

function openPicker(slotIndex) {
  pickerSlotIndex.value = slotIndex
  pickerQuery.value = ''
  pickerBrand.value = 'all'
  pickerOpen.value = true
}

function chooseProduct(item) {
  if (activeCategory.value === 'smartphone' && item?.representative) {
    selectedSlots.value[pickerSlotIndex.value] = { ...item.representative }
  } else {
    selectedSlots.value[pickerSlotIndex.value] = item
  }
  syncQuickSlots()
  pickerOpen.value = false
}

function removeSlot(slotIndex) {
  selectedSlots.value[slotIndex] = null
  syncQuickSlots()
}

function onSelectVariant(slotIndex, variant) {
  if (!variant) return
  selectedSlots.value[slotIndex] = { ...variant }
  syncQuickSlots()
}

function initCategoryDefaults() {
  if (activeCategory.value === 'smartphone') {
    const models = groupedSmartphoneModels.value
    if (!models || models.length < 2) {
      selectedSlots.value = [null, null, null]
      syncQuickSlots()
      return
    }
    const samsung =
      models.find(m => m.brand === 'samsung' && m.representative?.price) ||
      models.find(m => m.brand === 'samsung' && m.representative?.details_json?.main_resolution_px && m.colors.length > 1 && m.storages.length > 1) ||
      models.find(m => m.brand === 'samsung') ||
      models[0]
    const apple =
      models.find(m => m.brand === 'apple' && m.representative?.price && m.modelKey !== samsung?.modelKey) ||
      models.find(m => m.brand === 'apple' && m.representative?.details_json?.main_resolution_px && m.colors.length > 1 && m.storages.length > 1 && m.modelKey !== samsung?.modelKey) ||
      models.find(m => m.brand === 'apple' && m.modelKey !== samsung?.modelKey) ||
      models[1]
    selectedSlots.value = [
      samsung?.representative ? { ...samsung.representative } : null,
      apple?.representative ? { ...apple.representative } : null,
      null
    ]
    syncQuickSlots()
    return
  }

}

const categoryStateCache = new Map()

function switchCategory(cat) {
  const prev = activeCategory.value
  if (prev === cat) return
  if (prev === 'smartphone') {
    categoryStateCache.set('smartphone', {
      slots: [...selectedSlots.value],
      count: count.value,
      showDiffOnly: showDiffOnly.value,
    })
  } else {
    categoryStateCache.set(prev, { ...(route?.query || {}), category: prev })
  }
  activeCategory.value = cat
  pickerOpen.value = false
  if (cat === 'smartphone') {
    const cached = categoryStateCache.get('smartphone')
    if (cached) {
      selectedSlots.value = [...cached.slots]
      count.value = cached.count
      showDiffOnly.value = cached.showDiffOnly
    } else {
      selectedSlots.value = [null, null, null]
      initCategoryDefaults()
    }
  } else {
    selectedSlots.value = [null, null, null]
  }
  if (router?.replace) {
    if (cat === 'smartphone') {
      router.replace({ path: route.path, query: {} })
    } else {
      const cachedQuery = categoryStateCache.get(cat)
      router.replace({ path: route.path, query: cachedQuery || { category: cat } })
    }
  }
}

function parseQueryVariantIds() {
  const q = route?.query || {}
  const ordered = []
  const pushVal = val => {
    if (val === undefined || val === null) return
    const items = Array.isArray(val) ? val : [val]
    for (const raw of items) {
      if (raw === undefined || raw === null) continue
      const parts = String(raw).split(',').map(s => s.trim()).filter(Boolean)
      for (const p of parts) {
        if (!ordered.includes(p)) ordered.push(p)
      }
    }
  }
  if (q.variants) {
    pushVal(q.variants)
  } else {
    pushVal(q.owned_variant_id || q.v1)
    pushVal(q.variant_id || q.v2)
    pushVal(q.v3)
  }
  return ordered.slice(0, 3)
}

function applySmartphoneSelection() {
  const requestedIds = parseQueryVariantIds()
  if (!requestedIds.length) {
    initCategoryDefaults()
    return
  }
  const matched = requestedIds
    .map(id => smartphoneCatalog.value.find(p => String(p.variant_id || p.id) === id))
    .filter(Boolean)
  if (!matched.length) {
    initCategoryDefaults()
    return
  }
  if (matched.length === 1) {
    const first = matched[0]
    const firstKey = modelGroupKey(first)
    const models = groupedSmartphoneModels.value
    const peer =
      models.find(m => m.brand !== first.brand && m.modelKey !== firstKey && m.representative) ||
      models.find(m => m.modelKey !== firstKey && m.representative)
    selectedSlots.value = [{ ...first }, peer?.representative ? { ...peer.representative } : null, null]
    count.value = 2
  } else if (matched.length === 2) {
    selectedSlots.value = [{ ...matched[0] }, { ...matched[1] }, null]
    count.value = 2
  } else {
    selectedSlots.value = [{ ...matched[0] }, { ...matched[1] }, { ...matched[2] }]
    count.value = 3
  }
  syncQuickSlots()
}

async function loadSmartphoneCatalog() {
  loading.value = true
  catalogError.value = ''
  try {
    const res = await phoneApi.listAll({ only_recommendable: false, comparison: true, limit: 50 }, abortController.signal)
    const list = Array.isArray(res.data) ? res.data : []
    smartphoneCatalog.value = list.filter(p => !p.is_test && p.verified !== false)

    if (!route.query?.category && parseQueryVariantIds().length && activeCategory.value !== 'smartphone') {
      activeCategory.value = 'smartphone'
    }
    if (activeCategory.value === 'smartphone') {
      applySmartphoneSelection()
    }
  } catch (e) {
    if (e.name !== 'AbortError') {
      catalogError.value = memberMessage(e)
    }
  } finally {
    loading.value = false
  }
}

watch(
  activeCategory,
  (cat) => {
    if (cat === 'smartphone' && !smartphoneCatalog.value.length && !loading.value) {
      loadSmartphoneCatalog()
    }
  }
)

watch(
  () => route.query,
  (newQ) => {
    if (newQ?.category && newQ.category !== activeCategory.value) {
      activeCategory.value = newQ.category
    }
    if (!newQ?.category && parseQueryVariantIds().length && activeCategory.value !== 'smartphone') {
      activeCategory.value = 'smartphone'
    }
    if (!smartphoneCatalog.value.length) return
    if (activeCategory.value === 'smartphone') {
      applySmartphoneSelection()
    }
  },
  { deep: true }
)

onMounted(() => {
  loadCategories()
  if (activeCategory.value === 'smartphone' || (!route.query?.category && parseQueryVariantIds().length)) {
    loadSmartphoneCatalog()
  }
})

onBeforeUnmount(() => {
  abortController.abort()
  personalizedRequest?.abort()
})
</script>

<style scoped>
.section-heading {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
}
.section-heading > div:first-child {
  flex: 0 0 auto;
}
.compare-page .section-heading { flex-wrap: wrap; }
.category-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  flex: 0 1 620px;
  min-width: 0;
  width: 100%;
  margin-left: auto;
  margin-top: 12px;
  align-items: stretch;
}
@media (max-width: 800px) {
  .section-heading { flex-direction: column; align-items: flex-start; gap: 14px; }
  .category-tabs { flex: none; width: 100%; margin-left: 0; }
}
@media (max-width: 600px) {
  .category-tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.cat-tab-btn {
  min-height: 44px;
  min-width: 0;
  margin: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  line-height: 1.4;
  white-space: nowrap;
  padding: 9px 12px;
  font-size: 14px;
  font-weight: 600;
  border-radius: 9999px;
  border: 1px solid var(--line2, #e5e5e7);
  background: var(--card, #ffffff);
  color: var(--text2, #52525b);
  cursor: pointer;
  transition: all .15s ease;
}
.cat-tab-btn:hover {
  background: var(--fill2, #f5f5f7);
  color: var(--text, #111111);
  border-color: var(--acc, #d4d4d8);
}
.cat-tab-btn.active {
  background: var(--acc, #111111);
  border-color: var(--acc, #111111);
  color: #ffffff;
  font-weight: 700;
}
.auth-notice, .error-notice {
  margin-bottom: 24px;
}
.login-action-link {
  font-weight: 700;
  color: var(--text, #111111);
  margin-left: 10px;
}
.retry-btn {
  background: none;
  border: none;
  color: inherit;
  font-weight: 700;
  margin-left: 12px;
  cursor: pointer;
}
.compare-toolbar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 22px;
  background: var(--card, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 16px;
  margin-bottom: 24px;
}
.toolbar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 18px;
}
.toolbar-left {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 10px;
}
.toolbar-left span {
  font-size: 16px;
  font-weight: 750;
  color: var(--text, #111111);
}
.toolbar-left small {
  font-size: 12.5px;
  color: var(--mute, #71717a);
}
.toolbar-pickers {
  padding-top: 14px;
  border-top: 1px solid var(--line, #e5e5e7);
}
.quick-pickers {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: nowrap;
  gap: 10px 12px;
}
@media (max-width: 820px) {
  .quick-pickers {
    flex-wrap: wrap;
  }
}
.quick-field {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 650;
  color: var(--text2, #52525b);
}
.quick-label {
  white-space: nowrap;
}
.quick-select {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  font-size: 14px;
  font-weight: 600;
  font-family: inherit;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 10px;
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  min-width: 210px;
  max-width: 270px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.quick-select:hover {
  border-color: var(--acc, #111111);
}
.quick-select-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.quick-select-caret {
  font-size: 11px;
  color: var(--mute, #71717a);
  flex-shrink: 0;
}
.quick-select[data-brand="samsung"] {
  border-left: 4px solid #2563eb;
}
.quick-select[data-brand="apple"] {
  border-left: 4px solid #18181b;
}
.quick-vs {
  font-size: 13px;
  font-weight: 800;
  color: var(--mute, #71717a);
}
.toolbar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 16px;
  max-width: 100%;
}
.diff-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text, #111111);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  flex-shrink: 0;
}
.diff-toggle input[type=checkbox] {
  width: 16px;
  height: 16px;
  accent-color: var(--acc3, var(--acc, #111111));
  cursor: pointer;
}
.count-buttons {
  display: flex;
  gap: 6px;
}
.compare-skeleton-wrap {
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.skeleton-cards-grid {
  display: grid;
  gap: 20px;
}
.skeleton-card {
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 20px;
  padding: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.skel-img {
  width: 100%;
  height: 196px;
}
.skel-title {
  width: 60%;
  height: 22px;
}
.skel-meta {
  width: 40%;
  height: 14px;
}
.skeleton-rows {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.skel-row {
  width: 100%;
  height: 64px;
}
.picker-card {
  padding: 28px !important;
  border-radius: 16px !important;
  border: 1px solid var(--line2, #e5e5e7) !important;
  background: var(--glass-s, #ffffff) !important;
  color: var(--text, #111111) !important;
  box-shadow: var(--card-shadow, none) !important;
}
.picker-card.is-dark-modal {
  --glass-s: #0d1629;
  --surface-white: #132038;
  --fill: #132038;
  --fill2: #1b2c4a;
  --text: #f8fafc;
  --text2: #cbd5e1;
  --mute: #94a3b8;
  --line: rgba(148, 163, 184, 0.22);
  --line2: rgba(148, 163, 184, 0.32);
  --acc: #38bdf8;
  --acc2: #60a5fa;
  background: #0d1629 !important;
  color: #f8fafc !important;
  border-color: rgba(148, 163, 184, 0.28) !important;
}
.picker-card.is-dark-modal .picker-input,
.picker-card.is-dark-modal .brand-chip,
.picker-card.is-dark-modal .picker-item,
.picker-card.is-dark-modal .spec-guide-item,
.picker-card.is-dark-modal .picker-cancel-btn {
  background: #132038;
  color: #f8fafc;
  border-color: rgba(148, 163, 184, 0.28);
}
.picker-card.is-dark-modal .close-btn {
  color: #cbd5e1;
}
.picker-card.is-dark-modal .spec-guide-intro,
.picker-card.is-dark-modal .spec-guide-item p {
  color: #cbd5e1;
}
.picker-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.picker-header h2 {
  font-size: 18px;
  font-weight: 750;
  color: var(--text, #111111);
}
.close-btn {
  background: none;
  border: none;
  font-size: 18px;
  color: var(--mute, #71717a);
  cursor: pointer;
  padding: 4px;
}
.close-btn:hover {
  color: var(--text, #111111);
}
.picker-search-bar {
  margin-bottom: 14px;
}
.picker-input {
  width: 100%;
  padding: 11px 14px;
  font-size: 14px;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 10px;
  font-family: inherit;
  background: var(--frag, #ffffff);
  color: var(--text, #111111);
  outline: none;
  box-sizing: border-box;
}
.picker-input:focus {
  border-color: var(--acc, #111111);
  box-shadow: 0 0 0 2px var(--a25, rgba(17, 17, 17, 0.12));
}
.picker-brand-tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}
.brand-tab {
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 9999px;
  border: 1px solid var(--line, #e5e5e7);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  cursor: pointer;
}
.brand-tab.active {
  background: var(--acc, #111111);
  border-color: var(--acc, #111111);
  color: #ffffff;
}
.picker-product-list {
  max-height: 340px;
  overflow-y: auto;
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 12px;
  margin-bottom: 16px;
}
.picker-product-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line, #f4f4f5);
  cursor: pointer;
  transition: background .12s ease;
}
.picker-product-item:last-child {
  border-bottom: none;
}
.picker-product-item:hover, .picker-product-item:focus {
  background: var(--fill, #f5f5f7);
  outline: none;
}
.item-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.item-brand-tag {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 6px;
  text-transform: uppercase;
}
.tag-samsung {
  background: #2563eb;
  color: #ffffff;
}
.tag-apple {
  background: #18181b;
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.18);
}
.item-model-name {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--text, #111111);
}
.item-sub {
  font-size: 12px;
  color: var(--mute, #71717a);
}
.item-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.item-date {
  font-size: 11px;
  color: var(--mute, #71717a);
}
.item-select-action {
  font-size: 12px;
  font-weight: 700;
  color: var(--acc2, #111111);
}
.picker-empty {
  padding: 32px;
  text-align: center;
  font-size: 13px;
  color: var(--mute, #71717a);
}
.picker-footer {
  display: flex;
  justify-content: flex-end;
}
.picker-cancel-btn {
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  border-radius: 9999px;
  cursor: pointer;
  color: var(--text2, #52525b);
}
.picker-cancel-btn:hover {
  background: var(--fill2, #f5f5f7);
  color: var(--text, #111111);
}
.spec-help-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  border-radius: 9999px;
  padding: 6px 13px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.spec-help-pill:hover {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
.personal-compare-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  border-radius: 9999px;
  padding: 6px 13px;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}
.personal-compare-pill.active {
  background: #059669;
  border-color: #059669;
  color: #ffffff;
}
.personal-summary-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(16, 185, 129, 0.09);
  border: 1px solid rgba(16, 185, 129, 0.34);
  font-size: 13px;
}
.personal-summary-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}
.personal-summary-badge {
  padding: 2px 9px;
  border-radius: 9999px;
  background: #059669;
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 700;
}
.personal-summary-chip {
  padding: 2px 9px;
  border-radius: 9999px;
  background: var(--card, #ffffff);
  border: 1px solid rgba(16, 185, 129, 0.32);
  font-size: 12px;
  font-weight: 600;
}
.personal-owned-tag {
  font-size: 12px;
  color: var(--text2, #52525b);
  font-weight: 600;
}
.personal-off-btn {
  background: transparent;
  border: none;
  font-size: 12px;
  font-weight: 650;
  color: var(--sem-ok-ink, #047857);
  cursor: pointer;
}
.personal-login-link {
  font-weight: 700;
  color: var(--sem-ok-ink, #047857);
}
.personal-report-card {
  margin-top: 18px;
  margin-bottom: 16px;
  padding: 16px 20px;
  border-radius: 14px;
  border: 1.5px solid rgba(16, 185, 129, 0.42);
  border-left: 4px solid #10b981;
  background: var(--card, #ffffff);
}
.personal-report-eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.06em;
  color: var(--sem-ok-ink, #047857);
  margin-bottom: 3px;
}
.personal-report-head h3 {
  margin: 0 0 10px;
  font-size: 16px;
  font-weight: 750;
  line-height: 1.4;
}
.personal-report-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 720px) {
  .personal-report-grid { grid-template-columns: 1fr; }
}
.personal-report-col strong {
  display: block;
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 4px;
}
.personal-report-col ul {
  margin: 0;
  padding-left: 16px;
  font-size: 12.5px;
  line-height: 1.55;
}
.personal-report-col p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
}
.personal-report-more {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--line, #e5e5e7);
  font-size: 12.5px;
}
.personal-report-more summary {
  cursor: pointer;
  font-weight: 650;
  color: var(--sem-ok-ink, #047857);
}
.personal-report-more-body ul {
  margin: 6px 0 0;
  padding-left: 16px;
  line-height: 1.55;
  color: var(--text2, #52525b);
}
.compare-handoff-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 12px 16px;
  margin-bottom: 14px;
  border-radius: 12px;
  background: var(--card, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  font-size: 13px;
  color: var(--text, #111111);
}
.compare-to-recommend-link {
  font-weight: 700;
  color: var(--acc, #111111);
  white-space: nowrap;
}
.spec-qmark {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(56, 189, 248, 0.22);
  color: var(--acc2, #0077ff);
  font-size: 11px;
  font-weight: 800;
}
.spec-guide-intro {
  margin: 0 0 14px;
  font-size: 13px;
  color: var(--mute, #71717a);
  line-height: 1.5;
}
.spec-guide-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 600px) {
  .toolbar-right {
    width: 100%;
    justify-content: space-between;
  }
  .quick-field {
    width: 100%;
    min-width: 0;
  }
  .quick-select {
    min-width: 0;
    flex: 1;
    max-width: 100%;
  }
  .spec-guide-grid {
    grid-template-columns: 1fr;
  }
}
.spec-guide-item {
  padding: 12px 13px;
  border-radius: 12px;
  background: var(--fill, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
}
.spec-guide-item strong {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: var(--acc, #0077ff);
  margin-bottom: 4px;
}
.spec-guide-item p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text2, #52525b);
}
.compare-review-section {
  margin-top: 26px;
}
.compare-review-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.compare-review-tab {
  padding: 7px 14px;
  border-radius: 9999px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
.compare-review-tab.active {
  border-color: var(--acc, #0077ff);
  background: rgba(0, 119, 255, 0.12);
  color: var(--acc, #0077ff);
  font-weight: 700;
}
.detail-compare-float {
  position: fixed;
  z-index: 25;
  right: max(24px, env(safe-area-inset-right, 0px));
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
}
.detail-compare-float .float-diff-btn {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 999px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--glass-s, #ffffff);
  color: var(--text, #111111);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 5px 18px rgba(0, 0, 0, 0.22);
  transition: background-color 0.18s ease, border-color 0.18s ease, transform 0.15s ease, box-shadow 0.18s ease;
}
.detail-compare-float .float-diff-btn:hover {
  transform: translateY(-1px);
}
.detail-compare-float .float-diff-btn[aria-pressed="true"] {
  background: var(--acc, #0077ff);
  border-color: var(--acc, #0077ff);
  color: #ffffff;
  box-shadow: 0 6px 22px rgba(0, 119, 255, 0.36);
}
.float-check-box {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  border: 1.5px solid currentColor;
  font-size: 12px;
  line-height: 1;
}
.float-diff-btn[aria-pressed="true"] .float-check-box {
  background: #ffffff;
  border-color: #ffffff;
  color: var(--acc, #0077ff);
  font-weight: 900;
}
.float-diff-badge {
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 750;
  background: rgba(128, 128, 128, 0.22);
}
.float-diff-btn[aria-pressed="true"] .float-diff-badge {
  background: rgba(255, 255, 255, 0.22);
  color: #ffffff;
}
@media (max-width: 980px) {
  .detail-compare-float {
    inset-inline: 16px;
    max-width: 440px;
    margin-inline: auto;
  }
  .detail-compare-float .float-diff-btn {
    display: flex;
    justify-content: center;
    width: 100%;
  }
}
.compare-page :deep(.mall-price-link:hover),
.compare-page :deep(.mall-price-link:focus-visible),
.compare-page :deep(.ptrend__ext-link:hover) {
  text-decoration: none;
}

</style>
