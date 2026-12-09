<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CATEGORY_DEFINITIONS, fetchUnifiedCatalog, filterUnifiedProducts } from '../api/unifiedCatalog.js'
import { useHomeTheme } from '../composables/useHomeTheme.js'
import { useSavedStore } from '../composables/useCatalogStore.js'
import ProductCard from '../components/product/ProductCard.vue'
import RecentDevices from '../components/product/RecentDevices.vue'
import EmptyState from '../components/common/EmptyState.vue'
import '../styles/home-theme.css'

const PAGE_BATCH_SIZE = 24

const route = useRoute()
const router = useRouter()
const themeStore = useHomeTheme()
const savedStore = useSavedStore()

const qInput = ref(typeof route.query.q === 'string' ? route.query.q : '')
const appliedQuery = ref(qInput.value)
const brand = ref(typeof route.query.brand === 'string' ? route.query.brand : '')
const category = ref(typeof route.query.category === 'string' ? route.query.category : '')
const series = ref(typeof route.query.series === 'string' ? route.query.series : '')
const year = ref(typeof route.query.year === 'string' ? route.query.year : '')
const sort = ref(typeof route.query.sort === 'string' ? route.query.sort : 'release_desc')
const savedOnly = ref(route.query.saved === '1' || route.query.saved === 'true')

const allProducts = ref([])
const categoryCounts = ref({})
const failedCategories = ref([])
const failedCategoryNames = computed(() => CATEGORY_DEFINITIONS
  .filter(def => failedCategories.value.includes(def.dbCategory))
  .map(def => def.name)
  .join(', '))
const loading = ref(true)
const errorMsg = ref(null)
const visibleLimit = ref(PAGE_BATCH_SIZE)
const loadMoreSentinel = ref(null)

let filterTimer = null
let urlSyncTimer = null
let isComposing = false
let sentinelObserver = null

const BASE_SERIES_OPTIONS = [
  'iPhone',
  'iPad',
  'MacBook',
  'Apple Watch',
  'AirPods',
  'Galaxy S',
  'Galaxy Z',
  'Galaxy A',
  'Galaxy Tab',
  'Galaxy Book',
  'Galaxy Watch',
  'Galaxy Buds',
  'LG Gram',
]

const contextualProducts = computed(() =>
  allProducts.value.filter((p) => {
    if (brand.value && p.brand?.slug !== brand.value) return false
    if (category.value) {
      if (category.value === 'audio') {
        if (p.category?.dbCategory !== 'earbuds' && p.category?.dbCategory !== 'speaker') return false
      } else if (p.category?.dbCategory !== category.value && p.category?.slug !== category.value) {
        return false
      }
    }
    return true
  }),
)

const brandOptions = computed(() => {
  const pool = allProducts.value
  const map = new Map()
  for (const p of pool) {
    const slug = String(p.brand?.slug || '').trim()
    const label = String(p.brand?.name || '').trim()
    if (!slug || !label || slug === 'brand') continue
    if (!map.has(slug)) map.set(slug, label)
  }
  return Array.from(map.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'))
})

const seriesOptions = computed(() => {
  const pool = contextualProducts.value
  if (!pool.length) return BASE_SERIES_OPTIONS
  const matched = BASE_SERIES_OPTIONS.filter((opt) => {
    const target = opt.toLowerCase()
    return pool.some((p) => `${p.name} ${p.series || ''}`.toLowerCase().includes(target))
  })
  return matched
})

const yearOptions = computed(() => {
  const pool = contextualProducts.value.length ? contextualProducts.value : allProducts.value
  const years = Array.from(
    new Set(pool.map((p) => String(p.releaseYear || '')).filter((y) => /^\d{4}$/.test(y))),
  ).sort((a, b) => b.localeCompare(a))
  return years.length ? years : ['2026', '2025', '2024', '2023']
})

function pruneIncompatibleSubFilters() {
  if (!allProducts.value.length) return
  if (series.value && !seriesOptions.value.includes(series.value)) {
    series.value = ''
  }
  if (year.value && !yearOptions.value.includes(String(year.value))) {
    year.value = ''
  }
}

watch([brand, category], pruneIncompatibleSubFilters)

function buildQueryObject() {
  const nextQuery = {}
  if (qInput.value.trim()) nextQuery.q = qInput.value.trim()
  if (brand.value) nextQuery.brand = brand.value
  if (category.value) nextQuery.category = category.value
  if (series.value) nextQuery.series = series.value
  if (year.value) nextQuery.year = year.value
  if (savedOnly.value) nextQuery.saved = '1'
  if (sort.value && sort.value !== 'release_desc') nextQuery.sort = sort.value
  return nextQuery
}

function queriesEqual(a, b) {
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== '')
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined && b[k] !== '')
  if (keysA.length !== keysB.length) return false
  return keysA.every((k) => String(a[k]) === String(b[k]))
}

function syncQueryToUrl() {
  pruneIncompatibleSubFilters()
  const nextQuery = buildQueryObject()
  if (queriesEqual(nextQuery, route.query || {})) return
  router.replace({ name: 'catalog', query: nextQuery })
}

function scheduleSearchApply() {
  if (filterTimer) clearTimeout(filterTimer)
  filterTimer = setTimeout(() => {
    appliedQuery.value = qInput.value
    visibleLimit.value = PAGE_BATCH_SIZE
  }, 110)

  if (urlSyncTimer) clearTimeout(urlSyncTimer)
  urlSyncTimer = setTimeout(() => {
    syncQueryToUrl()
  }, 380)
}

function onSearchInput() {
  if (isComposing) {
    // 한글 조합 중에도 끊김 없이 즉시 또는 가벼운 간격으로만 반영
    if (filterTimer) clearTimeout(filterTimer)
    filterTimer = setTimeout(() => {
      appliedQuery.value = qInput.value
      visibleLimit.value = PAGE_BATCH_SIZE
    }, 140)
    return
  }
  scheduleSearchApply()
}

function onCompositionStart() {
  isComposing = true
}

function onCompositionEnd() {
  isComposing = false
  scheduleSearchApply()
}

function toggleSavedOnly() {
  savedOnly.value = !savedOnly.value
  visibleLimit.value = PAGE_BATCH_SIZE
  syncQueryToUrl()
}

function selectCategoryChip(catSlug) {
  category.value = catSlug
  visibleLimit.value = PAGE_BATCH_SIZE
  syncQueryToUrl()
}

function resetFilters() {
  if (filterTimer) clearTimeout(filterTimer)
  if (urlSyncTimer) clearTimeout(urlSyncTimer)
  qInput.value = ''
  appliedQuery.value = ''
  brand.value = ''
  category.value = ''
  series.value = ''
  year.value = ''
  savedOnly.value = false
  sort.value = 'release_desc'
  visibleLimit.value = PAGE_BATCH_SIZE
  router.replace({ name: 'catalog', query: {} })
}

async function loadCatalog(force = false) {
  loading.value = true
  errorMsg.value = null
  try {
    const res = await fetchUnifiedCatalog({ force })
    allProducts.value = res.products || []
    categoryCounts.value = res.categoryCounts || {}
    failedCategories.value = res.failedCategories || []
    if (failedCategories.value.length === CATEGORY_DEFINITIONS.length) {
      errorMsg.value = '제품 카탈로그를 불러오지 못했습니다.'
    }
  } catch {
    errorMsg.value = '제품 카탈로그를 불러오지 못했습니다.'
  } finally {
    loading.value = false
  }
}

const filteredProducts = computed(() => {
  const base = filterUnifiedProducts(allProducts.value, {
    category: category.value,
    brand: brand.value,
    q: appliedQuery.value,
    savedOnly: savedOnly.value,
    savedChecker: (slug) => savedStore.has(slug),
    sort: sort.value,
  })
  if (!series.value && !year.value) return base
  const seriesTarget = series.value.toLowerCase()
  return base.filter((p) => {
    if (seriesTarget) {
      const hay = `${p.name} ${p.series || ''}`.toLowerCase()
      if (!hay.includes(seriesTarget)) return false
    }
    if (year.value && String(p.releaseYear) !== String(year.value)) {
      return false
    }
    return true
  })
})

const visibleProducts = computed(() => filteredProducts.value.slice(0, visibleLimit.value))
const hasMoreProducts = computed(() => visibleLimit.value < filteredProducts.value.length)

function showMoreProducts() {
  visibleLimit.value += PAGE_BATCH_SIZE
}

const hasAnyPriceData = computed(() =>
  allProducts.value.some((p) => p.launchPriceKrw !== null || p.currentLowestPriceKrw !== null),
)

const activeFilterCount = computed(() => {
  let c = 0
  if (qInput.value.trim()) c++
  if (brand.value) c++
  if (category.value) c++
  if (series.value) c++
  if (year.value) c++
  if (savedOnly.value) c++
  return c
})

function categoryCountText(code) {
  if (code === 'audio') {
    const failures = ['earbuds', 'speaker'].filter(item => failedCategories.value.includes(item)).length
    if (failures) return failures === 2 ? '조회 실패' : '일부 조회 실패'
    return (categoryCounts.value.earbuds || 0) + (categoryCounts.value.speaker || 0)
  }
  return failedCategories.value.includes(code) ? '조회 실패' : categoryCounts.value[code] || 0
}

const resultsMayBeIncomplete = computed(() => {
  if (!category.value) return failedCategories.value.length > 0
  if (category.value === 'audio') {
    return ['earbuds', 'speaker'].some(code => failedCategories.value.includes(code))
  }
  return failedCategories.value.includes(category.value)
})

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('snap-lock')
  }
  loadCatalog()
  if (typeof IntersectionObserver !== 'undefined') {
    sentinelObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && hasMoreProducts.value) {
          showMoreProducts()
        }
      },
      { rootMargin: '260px 0px' },
    )
    if (loadMoreSentinel.value) sentinelObserver.observe(loadMoreSentinel.value)
  }
})

watch(loadMoreSentinel, (el, prev) => {
  if (!sentinelObserver) return
  if (prev) sentinelObserver.unobserve(prev)
  if (el) sentinelObserver.observe(el)
})

onBeforeUnmount(() => {
  if (filterTimer) clearTimeout(filterTimer)
  if (urlSyncTimer) clearTimeout(urlSyncTimer)
  if (sentinelObserver) sentinelObserver.disconnect()
})

watch(
  () => route.query,
  (q) => {
    const nextQ = typeof q?.q === 'string' ? q.q : ''
    if (!isComposing && nextQ !== qInput.value) {
      qInput.value = nextQ
    }
    appliedQuery.value = nextQ
    brand.value = typeof q?.brand === 'string' ? q.brand : ''
    category.value = typeof q?.category === 'string' ? q.category : ''
    series.value = typeof q?.series === 'string' ? q.series : ''
    year.value = typeof q?.year === 'string' ? q.year : ''
    savedOnly.value = q?.saved === '1' || q?.saved === 'true'
    sort.value = typeof q?.sort === 'string' ? q.sort : 'release_desc'
    visibleLimit.value = PAGE_BATCH_SIZE
  },
)
</script>

<template>
  <div class="mjc-catalog-theme" :data-home-theme="themeStore.current">
    <section class="wrap page">
      <div class="page__head">
        <div>
          <h1 class="page__h1">전체 기기 탐색</h1>
        </div>
        <div class="page__head-actions">
          <button
            type="button"
            class="btn"
            :class="savedOnly ? 'btn--primary' : 'btn--secondary'"
            @click="toggleSavedOnly"
          >
            <span>관심 기종만 보기 ({{ savedStore.count }})</span>
          </button>
          <p class="muted num">{{ resultsMayBeIncomplete ? '조회된' : '총' }} {{ filteredProducts.length }}개 기기</p>
        </div>
      </div>

      <!-- 카테고리 퀵 탭 -->
      <div class="category-pills" role="tablist" aria-label="제품군 빠른 선택">
        <button
          type="button"
          class="cat-pill"
          :class="{ 'is-active': category === '' }"
          @click="selectCategoryChip('')"
        >
          전체 ({{ errorMsg ? '조회 실패' : failedCategoryNames ? '일부 조회 실패' : allProducts.length }})
        </button>
        <button
          type="button"
          class="cat-pill"
          :class="{ 'is-active': category === 'smartphone' }"
          @click="selectCategoryChip('smartphone')"
        >
          스마트폰 ({{ categoryCountText('smartphone') }})
        </button>
        <button
          type="button"
          class="cat-pill"
          :class="{ 'is-active': category === 'tablet' }"
          @click="selectCategoryChip('tablet')"
        >
          태블릿 ({{ categoryCountText('tablet') }})
        </button>
        <button
          type="button"
          class="cat-pill"
          :class="{ 'is-active': category === 'laptop' }"
          @click="selectCategoryChip('laptop')"
        >
          노트북 ({{ categoryCountText('laptop') }})
        </button>
        <button
          type="button"
          class="cat-pill"
          :class="{ 'is-active': category === 'smartwatch' }"
          @click="selectCategoryChip('smartwatch')"
        >
          스마트워치 ({{ categoryCountText('smartwatch') }})
        </button>
        <button
          type="button"
          class="cat-pill"
          :class="{ 'is-active': category === 'audio' || category === 'earbuds' || category === 'speaker' }"
          @click="selectCategoryChip('audio')"
        >
          오디오 ({{ categoryCountText('audio') }})
        </button>
      </div>

      <!-- 검색 및 필터 바 -->
      <div class="filter-bar card">
        <div class="filter-bar__search">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="filter-bar__icon"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <label for="catalog-search" class="sr-only">제품명, 모델명, 시리즈 검색</label>
          <input
            id="catalog-search"
            v-model="qInput"
            type="search"
            class="filter-bar__input"
            placeholder="모델명·브랜드 검색 (예: 아이폰, 갤럭시, 맥북, 그램)"
            autocomplete="off"
            @input="onSearchInput"
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
          />
        </div>

        <div class="filter-bar__controls">
          <div class="field-group">
            <label for="filter-brand" class="label">브랜드</label>
            <select id="filter-brand" v-model="brand" class="select" @change="syncQueryToUrl">
              <option value="">전체 브랜드</option>
              <option v-for="b in brandOptions" :key="b.value" :value="b.value">{{ b.label }}</option>
            </select>
          </div>

          <div class="field-group">
            <label for="filter-category" class="label">카테고리</label>
            <select id="filter-category" v-model="category" class="select" @change="syncQueryToUrl">
              <option value="">전체 카테고리</option>
              <option value="smartphone">스마트폰 ({{ categoryCountText('smartphone') }})</option>
              <option value="tablet">태블릿 ({{ categoryCountText('tablet') }})</option>
              <option value="laptop">노트북 ({{ categoryCountText('laptop') }})</option>
              <option value="smartwatch">스마트워치 ({{ categoryCountText('smartwatch') }})</option>
              <option value="audio">오디오 ({{ categoryCountText('audio') }})</option>
              <option value="earbuds">무선이어폰 ({{ categoryCountText('earbuds') }})</option>
              <option value="speaker">스피커 ({{ categoryCountText('speaker') }})</option>
            </select>
          </div>

          <div class="field-group">
            <label for="filter-series" class="label">시리즈</label>
            <select id="filter-series" v-model="series" class="select" @change="syncQueryToUrl">
              <option value="">전체 시리즈</option>
              <option v-for="s in seriesOptions" :key="s" :value="s">{{ s }}</option>
            </select>
          </div>

          <div class="field-group">
            <label for="filter-year" class="label">출시 연도</label>
            <select id="filter-year" v-model="year" class="select" @change="syncQueryToUrl">
              <option value="">전체 연도</option>
              <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}년</option>
            </select>
          </div>

          <div class="field-group">
            <label for="filter-sort" class="label">정렬</label>
            <select id="filter-sort" v-model="sort" class="select" @change="syncQueryToUrl">
              <option value="release_desc">최신 출시순</option>
              <option value="name_asc">이름순</option>
              <option value="price_asc" :disabled="!hasAnyPriceData">가격 낮은순</option>
              <option value="price_desc" :disabled="!hasAnyPriceData">가격 높은순</option>
            </select>
          </div>

          <button
            v-if="activeFilterCount > 0 || sort !== 'release_desc'"
            type="button"
            class="btn btn--secondary filter-bar__reset"
            @click="resetFilters"
          >
            <span>초기화</span>
          </button>
        </div>
      </div>

      <!-- 상태 및 결과 그리드 -->
      <div v-if="loading && (!failedCategoryNames || !allProducts.length)" class="card state-box" role="status">
        제품 데이터를 불러오는 중입니다…
      </div>

      <div v-else-if="errorMsg" class="card state-box bad">
        <p role="alert">{{ errorMsg }}</p>
        <button type="button" class="btn btn--secondary" style="margin-top: 12px" @click="loadCatalog(true)">
          다시 시도
        </button>
      </div>

      <template v-else>
        <div v-if="failedCategoryNames" class="card catalog-retry">
          <p role="status">{{ failedCategoryNames }} 제품을 불러오지 못했습니다.</p>
          <button type="button" class="btn btn--secondary" :disabled="loading" @click="loadCatalog(true)">
            {{ loading ? '불러오는 중…' : '다시 시도' }}
          </button>
        </div>

        <EmptyState
          v-if="filteredProducts.length === 0 && !resultsMayBeIncomplete"
          title="조건에 맞는 제품이 없습니다"
          description="검색어나 브랜드·카테고리·관심 기종 필터를 변경해 보세요."
        >
          <div>
            <button type="button" class="btn btn--secondary" @click="resetFilters">필터 초기화</button>
          </div>
        </EmptyState>

        <template v-else-if="filteredProducts.length">
          <div class="catalog-grid">
            <ProductCard v-for="item in visibleProducts" :key="item.id" :product="item" />
          </div>
          <div v-if="hasMoreProducts" ref="loadMoreSentinel" class="load-more-wrap">
            <button type="button" class="btn btn--secondary" @click="showMoreProducts">
              더 보기 ({{ filteredProducts.length - visibleProducts.length }}개 더 있음)
            </button>
          </div>
        </template>
      </template>
    </section>
    <RecentDevices placement="catalog" />
  </div>
</template>

<style scoped>
.mjc-catalog-theme {
  min-height: 100vh;
  background: var(--bg);
  background-image: var(--bg-spotlight);
  color: var(--text);
  padding-bottom: 96px;
}

.page {
  padding-top: var(--s-7);
  display: flex;
  flex-direction: column;
  gap: var(--s-5);
}

.page__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: var(--s-4);
  flex-wrap: wrap;
}

.catalog-retry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  padding: 12px 16px;
}

.catalog-retry p {
  margin: 0;
  color: var(--text);
}

.page__head-actions {
  display: flex;
  align-items: center;
  gap: 14px;
}

.page__h1 {
  font-size: var(--t-h2);
  letter-spacing: -0.03em;
  margin: 4px 0 0;
  color: var(--ink);
}

.category-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cat-pill {
  height: 40px;
  padding: 0 18px;
  border-radius: 999px;
  border: 1px solid var(--line2);
  background: var(--fill);
  color: var(--text2);
  font: 600 14.5px var(--font-sans);
  cursor: pointer;
  transition: border-color 0.16s ease, transform 0.16s ease;
}

.cat-pill:hover {
  border-color: var(--acc);
  color: var(--ink);
}

.cat-pill.is-active {
  background: var(--acc);
  border-color: var(--acc);
  color: #ffffff;
}

.filter-bar {
  display: flex;
  flex-direction: column;
  gap: var(--s-4);
  padding: var(--s-5);
}

.filter-bar__search {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  height: 50px;
  padding: 0 var(--s-4);
  background: var(--card-inner);
  border: 1px solid var(--hairline-strong);
  border-radius: var(--r-md);
}

.filter-bar__search:focus-within {
  border-color: var(--action);
}

.filter-bar__icon {
  color: var(--muted);
  flex: none;
}

.filter-bar__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 15px;
  outline: none;
}

.filter-bar__input::placeholder {
  color: var(--muted);
}

.filter-bar__controls {
  display: grid;
  grid-template-columns: repeat(5, 1fr) auto;
  gap: var(--s-3);
  align-items: end;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.select {
  height: 46px;
  padding: 10px var(--s-3);
  line-height: 1.35;
  border-radius: var(--r-sm);
  border: 1px solid var(--hairline-strong);
  background: var(--card-inner);
  color: var(--ink);
  font: inherit;
  font-size: 14.5px;
  cursor: pointer;
}

.select:focus {
  outline: 2px solid var(--action);
  outline-offset: 1px;
}

.filter-bar__reset {
  height: 46px;
  padding: 0 var(--s-4);
  font-size: 14.5px;
}

.catalog-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--grid-gap);
}

.load-more-wrap {
  display: flex;
  justify-content: center;
  padding: 16px 0 8px;
}

.filter-bar {
  backdrop-filter: none !important;
  background: var(--card) !important;
}

.state-box {
  padding: var(--s-7);
  text-align: center;
  color: var(--text2);
}

.bad {
  color: #ef4444;
}

@media (max-width: 1023px) {
  .filter-bar__controls {
    grid-template-columns: repeat(3, 1fr);
  }
  .catalog-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 639px) {
  .filter-bar__controls {
    grid-template-columns: minmax(0, 1fr);
  }
  .catalog-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
