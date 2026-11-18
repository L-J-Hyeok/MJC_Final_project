import { computed, reactive, ref } from 'vue'

export const COMPARE_MIN = 2
export const COMPARE_MAX = 3

const COMPARE_KEY = 'gikiroum:compare'
const SAVED_KEY = 'gikiroum:saved'

function readJson(key, fallback) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : fallback
  } catch (_) {
    return fallback
  }
}

function writeJson(key, value) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (_) {
    // ignore storage quota errors
  }
}

/* ============================================================================
   1. Compare Tray Store (2~3 devices within the same DB category)
   ============================================================================ */
const compareItems = ref(
  readJson(COMPARE_KEY, []).filter(
    (entry) =>
      entry &&
      typeof entry.slug === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.category === 'string',
  ),
)

function persistCompare() {
  writeJson(COMPARE_KEY, compareItems.value)
}

const compareCategory = computed(() => compareItems.value[0]?.category ?? null)
const compareSlugs = computed(() => compareItems.value.map((i) => i.slug))
const compareCount = computed(() => compareItems.value.length)
const isCompareFull = computed(() => compareItems.value.length >= COMPARE_MAX)
const canCompare = computed(
  () => compareItems.value.length >= COMPARE_MIN && compareItems.value.length <= COMPARE_MAX,
)

function hasCompare(slug) {
  return compareItems.value.some((i) => i.slug === slug)
}

function canAddCompare(categorySlug) {
  if (compareItems.value.length >= COMPARE_MAX) return false
  if (compareCategory.value && compareCategory.value !== categorySlug) return false
  return true
}

function toggleCompare(item) {
  if (!item || !item.slug) return { ok: false, reason: 'invalid' }
  const idx = compareItems.value.findIndex((i) => i.slug === item.slug)
  if (idx >= 0) {
    compareItems.value.splice(idx, 1)
    persistCompare()
    return { ok: true }
  }
  if (compareCategory.value && compareCategory.value !== item.category) {
    return { ok: false, reason: 'different_category' }
  }
  if (compareItems.value.length >= COMPARE_MAX) {
    return { ok: false, reason: 'max_reached' }
  }
  compareItems.value.push({
    id: item.id,
    slug: item.slug,
    name: item.name,
    category: item.category,
    variantId: item.variantId ?? null,
    modelId: item.modelId ?? null,
  })
  persistCompare()
  return { ok: true }
}

function removeCompare(slug) {
  compareItems.value = compareItems.value.filter((i) => i.slug !== slug)
  persistCompare()
}

function clearCompare() {
  compareItems.value = []
  persistCompare()
}

function toCompareRoute() {
  const list = compareItems.value
  const cat = compareCategory.value || 'smartphone'
  if (!list.length) {
    return { path: '/compare', query: { category: cat } }
  }
  if (cat === 'smartphone') {
    const variants = list
      .map((i) => i.variantId || i.id)
      .filter(Boolean)
      .slice(0, COMPARE_MAX)
      .join(',')
    return {
      path: '/compare',
      query: {
        category: 'smartphone',
        ...(variants ? { variants } : {}),
      },
    }
  }
  const firstModelId = list[0]?.modelId || list[0]?.id
  const secondModelId = list[1]?.modelId || list[1]?.id
  const thirdModelId = list[2]?.modelId || list[2]?.id
  const query = { category: cat }
  if (firstModelId) query.model_id = String(firstModelId)
  if (secondModelId && String(secondModelId) !== String(firstModelId)) {
    query.peer_model_id = String(secondModelId)
  }
  if (
    thirdModelId &&
    String(thirdModelId) !== String(firstModelId) &&
    String(thirdModelId) !== String(secondModelId)
  ) {
    query.third_model_id = String(thirdModelId)
  }
  return { path: '/compare', query }
}

export function resolveSavedItemIds(item) {
  const query = item?.compareRoute?.query || {}
  const category = item?.categorySlug || query.category || 'smartphone'
  if (category === 'smartphone') {
    const firstVariant = String(item?.variantId || query.variants || '').split(',')[0].trim()
    return { category, variantId: firstVariant || null, modelId: null }
  }
  const modelId = item?.modelId || query.model_id || null
  return { category, variantId: null, modelId: modelId ? String(modelId) : null }
}

function toggleFromSaved(item) {
  if (!item?.slug) return ''
  if (hasCompare(item.slug)) {
    removeCompare(item.slug)
    return ''
  }
  const ids = resolveSavedItemIds(item)
  const res = toggleCompare({
    id: item.id || ids.variantId || ids.modelId || item.slug,
    slug: item.slug,
    name: item.name,
    category: ids.category,
    variantId: ids.variantId,
    modelId: ids.modelId,
  })
  if (res.ok) return ''
  return res.reason === 'different_category'
    ? '동일 제품군 기기끼리만 비교함에 담을 수 있습니다.'
    : '비교함에는 최대 3개 기기까지 담을 수 있습니다.'
}

const compareStoreSingleton = reactive({
  items: compareItems,
  slugs: compareSlugs,
  count: compareCount,
  category: compareCategory,
  isFull: isCompareFull,
  canCompare,
  has: hasCompare,
  canAdd: canAddCompare,
  toggle: toggleCompare,
  toggleFromSaved,
  remove: removeCompare,
  clear: clearCompare,
  toCompareRoute,
})

export function useCompareStore() {
  return compareStoreSingleton
}

/* ============================================================================
   2. Saved (Bookmark / 찜) Store
   ============================================================================ */
const savedItems = ref(
  readJson(SAVED_KEY, []).filter((entry) => entry && typeof entry.slug === 'string'),
)

function persistSaved() {
  writeJson(SAVED_KEY, savedItems.value)
}

const savedCount = computed(() => savedItems.value.length)

function hasSaved(slug) {
  return savedItems.value.some((i) => i.slug === slug)
}

function toggleSaved(item) {
  if (!item || !item.slug) return false
  const idx = savedItems.value.findIndex((i) => i.slug === item.slug)
  if (idx >= 0) {
    savedItems.value.splice(idx, 1)
    persistSaved()
    return false
  }
  savedItems.value.unshift({
    id: item.id ?? null,
    slug: item.slug,
    name: item.name || item.slug,
    brandName: item.brandName || '',
    categorySlug: item.categorySlug || 'smartphone',
    categoryName: item.categoryName || '',
    variantId: item.variantId ?? null,
    modelId: item.modelId ?? null,
    priceKrw: item.priceKrw ?? null,
    thumbnailUrl: item.thumbnailUrl ?? null,
    compareRoute: item.compareRoute ?? null,
    savedAt: new Date().toISOString(),
  })
  persistSaved()
  return true
}

function removeSaved(slug) {
  savedItems.value = savedItems.value.filter((i) => i.slug !== slug)
  persistSaved()
}

function clearSaved() {
  savedItems.value = []
  persistSaved()
}

const savedStoreSingleton = reactive({
  items: savedItems,
  count: savedCount,
  has: hasSaved,
  toggle: toggleSaved,
  remove: removeSaved,
  clear: clearSaved,
})

export function useSavedStore() {
  return savedStoreSingleton
}
