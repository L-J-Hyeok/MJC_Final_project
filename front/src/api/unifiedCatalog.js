import { request } from './client.js'
import { createSmartphoneApi } from './smartphones.js'
import { createCatalogApi } from './catalog.js'
import { resolveDeviceImage } from '../utils/deviceImages.js'
import { getDisplayPriceAmountKrw } from '../utils/priceDisplay.js'
import { resolveBrandInfo } from '../utils/shopping.js'
import { buildProductSearchMeta, scoreSearchMatch } from '../utils/catalogSearch.js'
import { formatStorage } from '../utils/storageCapacity.js'

const smartphoneApi = createSmartphoneApi(request)
const catalogApi = createCatalogApi(request)

export const CATEGORY_DEFINITIONS = [
  { slug: 'smartphone', dbCategory: 'smartphone', name: '스마트폰', shortLabel: '스마트폰', ico: '#ico-phone' },
  { slug: 'laptop', dbCategory: 'laptop', name: '노트북', shortLabel: '노트북', ico: '#ico-laptop' },
  { slug: 'tablet', dbCategory: 'tablet', name: '태블릿', shortLabel: '태블릿', ico: '#ico-tab' },
  { slug: 'earbuds', dbCategory: 'earbuds', name: '이어버드', shortLabel: '이어버드', ico: '#ico-audio' },
  { slug: 'smartwatch', dbCategory: 'smartwatch', name: '스마트워치', shortLabel: '워치', ico: '#ico-watch' },
  { slug: 'speaker', dbCategory: 'speaker', name: '스피커', shortLabel: '스피커', ico: '#ico-speaker' },
]

export const NAV_CATEGORY_FILTER_GROUPS = [
  { slug: '', label: '전체' },
  { slug: 'smartphone', label: '스마트폰' },
  { slug: 'tablet', label: '태블릿' },
  { slug: 'laptop', label: '노트북' },
  { slug: 'smartwatch', label: '스마트워치' },
  { slug: 'audio', label: '오디오 (이어버드·스피커)' },
]

let cachedCatalogPromise = null
let cachedData = null
let cachedAtMs = 0
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000

function slugifyModel(brandName, modelName, fallbackId) {
  const base = `${brandName || ''}-${modelName || ''}`
    .toLowerCase()
    .replace(/\+/g, '-plus-')
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base ? `${base}-${fallbackId}` : `model-${fallbackId}`
}

function parseReleaseYear(releaseDate) {
  if (!releaseDate) return 2025
  const m = String(releaseDate).match(/(\d{4})/)
  return m ? Number(m[1]) : 2025
}

export function extractSmartphonePriceKrw(row) {
  if (!row) return null
  if (typeof row.price === 'object' && row.price !== null) {
    const fromDisplay = getDisplayPriceAmountKrw(row.price)
    if (fromDisplay) return fromDisplay
    const rawObjAmt = Number(
      row.price.budget_basis_krw ?? row.price.total_krw ?? row.price.amount_krw ?? 0,
    )
    if (Number.isFinite(rawObjAmt) && rawObjAmt > 0) return rawObjAmt
  }
  const direct = Number(
    (typeof row.price === 'number' ? row.price : null) ??
      row.launch_price_krw ??
      row.price_krw ??
      row.latest_price_krw ??
      0,
  )
  return Number.isFinite(direct) && direct > 0 ? direct : null
}

function buildCatalogKeySpec(catSlug, item) {
  const specs = item?.specifications || item?.specs || {}
  const parts = []
  if (specs.cpu || specs.chipset) {
    const cleanChip = String(specs.cpu || specs.chipset).replace(/\s*\([^)]*\)/g, '').trim()
    parts.push(cleanChip)
  } else if (specs.driver) {
    parts.push(String(specs.driver))
  } else if (specs.power_w) {
    parts.push(`${specs.power_w}W 출력`)
  }
  if (specs.screen_inches) {
    parts.push(`${specs.screen_inches}인치`)
  } else if (specs.battery_hours) {
    parts.push(`최대 ${specs.battery_hours}시간`)
  }
  const weight = item?.weight_g ?? specs.weight_g
  if (weight && parts.length < 2) {
    parts.push(`${weight}g`)
  }
  return parts.join(' · ') || '상세 스펙 비교 가능'
}

export function mapSmartphoneGroups(rows) {
  const byPhone = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.is_test || row.verified === false) continue
    const sid = row.smartphone_id ?? row.id
    if (!sid) continue
    const price = extractSmartphonePriceKrw(row)
    const variantId = row.variant_id ?? row.id
    const capacityGb = Number(row.storage_gb)
    const storageGb = Number.isSafeInteger(capacityGb) && capacityGb > 0 ? capacityGb : null
    let entry = byPhone.get(sid)
    if (!entry) {
      entry = {
        smartphoneId: sid,
        defaultVariantId: variantId,
        name: row.model_name || row.name || `스마트폰 #${sid}`,
        brandRaw: row.brand_name || row.brand || 'Samsung',
        series: row.series_name || row.series || null,
        releaseDate: row.released_on_kr || row.released_on || row.release_date || null,
        imageUrl: row.image_url || null,
        lowestPriceKrw: price,
        storageGb,
        storageVariants: new Map(),
        chipset: row.chipset || row.details_json?.chipset || null,
        screenInches: row.screen_inches ?? null,
        domesticModelNumber: row.domestic_model_number || null,
      }
      byPhone.set(sid, entry)
    } else if (variantId && price && (!entry.lowestPriceKrw || price < entry.lowestPriceKrw)) {
      entry.lowestPriceKrw = price
      entry.defaultVariantId = variantId
      entry.storageGb = storageGb
    }
    if (!entry.imageUrl && row.image_url) entry.imageUrl = row.image_url
    if (storageGb && variantId) {
      const option = entry.storageVariants.get(storageGb)
      if (!option || (price && (!option.price || price < option.price))) {
        entry.storageVariants.set(storageGb, { variantId, price })
      }
    }
  }

  return Array.from(byPhone.values()).map((entry) => {
    const brand = resolveBrandInfo(entry.brandRaw)
    const slug = slugifyModel(brand.slug, entry.name, `sp-${entry.smartphoneId}`)
    const resolvedImg =
      entry.imageUrl ||
      resolveDeviceImage({
        category: 'smartphone',
        brand: brand.slug,
        brand_name: brand.name,
        model_name: entry.name,
        domestic_model_number: entry.domesticModelNumber,
        image_url: entry.imageUrl,
      })
    const thumb = typeof resolvedImg === 'string' ? resolvedImg : resolvedImg?.src || null
    const specParts = [
      entry.chipset,
      entry.screenInches ? `${entry.screenInches}인치` : null,
    ].filter(Boolean)
    const storageLabel = entry.storageGb ? formatStorage(entry.storageGb) : null

    return {
      id: `sp-${entry.smartphoneId}`,
      slug,
      name: entry.name,
      brand,
      category: {
        slug: 'smartphone',
        dbCategory: 'smartphone',
        name: '스마트폰',
      },
      series: entry.series,
      releaseDate: entry.releaseDate || '2025-01-01',
      releaseYear: parseReleaseYear(entry.releaseDate),
      baseModelNumber: entry.domesticModelNumber || (storageLabel ? `기본 ${storageLabel}` : null),
      keySpecText: [...specParts, storageLabel].filter(Boolean).join(' · ') || '공식 사양 비교 가능',
      smartphoneSpecs: { modelNumber: entry.domesticModelNumber, specParts },
      thumbnailUrl: thumb,
      launchPriceKrw: entry.lowestPriceKrw,
      currentLowestPriceKrw: entry.lowestPriceKrw,
      defaultVariantId: entry.defaultVariantId,
      storageVariants: Object.fromEntries(entry.storageVariants),
      modelId: entry.smartphoneId,
      compareRoute: {
        path: '/compare',
        query: {
          category: 'smartphone',
          variants: String(entry.defaultVariantId),
        },
      },
    }
  })
}

export function mapCatalogModel(catDef, item) {
  const modelId = item.model_id ?? item.id
  const name = item.model_name || item.name || `${catDef.name} #${modelId}`
  const brand = resolveBrandInfo(item.brand_name || item.brand)
  const slug = slugifyModel(brand.slug, name, `${catDef.dbCategory}-${modelId}`)
  const price =
    Number(
      item.reference_price?.amount_minor ??
        item.representative_price_krw ??
        item.latest_price_krw ??
        item.price_krw ??
        item.launch_price_krw ??
        0,
    ) || null

  const resolvedImg =
    item.image_url ||
    resolveDeviceImage({
      category: catDef.dbCategory,
      brand: brand.slug,
      brand_name: brand.name,
      model_name: name,
      model_number: item.model_number,
      image_url: item.image_url,
    })
  const thumb = typeof resolvedImg === 'string' ? resolvedImg : resolvedImg?.src || null
  const releaseDate = item.released_on || item.release_date || '2025-01-01'

  return {
    id: `${catDef.dbCategory}-${modelId}`,
    slug,
    name,
    brand,
    category: {
      slug: catDef.dbCategory,
      dbCategory: catDef.dbCategory,
      uiGroup: catDef.dbCategory === 'earbuds' || catDef.dbCategory === 'speaker' ? 'audio' : catDef.dbCategory,
      name: catDef.name,
    },
    series: item.series_name || item.series || null,
    releaseDate,
    releaseYear: parseReleaseYear(releaseDate),
    baseModelNumber: item.model_number || item.model_code || item.sku_code || null,
    keySpecText: buildCatalogKeySpec(catDef.dbCategory, item),
    thumbnailUrl: thumb,
    launchPriceKrw: price,
    currentLowestPriceKrw: price,
    defaultVariantId: null,
    modelId,
    compareRoute: {
      path: '/compare',
      query: {
        category: catDef.dbCategory,
        model_id: String(modelId),
      },
    },
  }
}

export async function fetchUnifiedCatalog(options = {}) {
  if (cachedCatalogPromise) return cachedCatalogPromise
  const isFresh = cachedData && Date.now() - cachedAtMs < CATALOG_CACHE_TTL_MS
  if (!options.force && isFresh) return cachedData
  if (options.force) cachedData = null

  cachedCatalogPromise = (async () => {
    const nonPhoneDefs = CATEGORY_DEFINITIONS.filter((c) => c.dbCategory !== 'smartphone')

    const [phoneRes, ...catResults] = await Promise.allSettled([
      smartphoneApi.listAll({ only_recommendable: false, comparison: true, limit: 50 }),
      ...nonPhoneDefs.map((c) => catalogApi.models(c.dbCategory)),
    ])

    const phoneRows =
      phoneRes.status === 'fulfilled'
        ? Array.isArray(phoneRes.value?.data)
          ? phoneRes.value.data
          : Array.isArray(phoneRes.value?.items)
            ? phoneRes.value.items
            : Array.isArray(phoneRes.value)
              ? phoneRes.value
              : []
        : []

    const phoneItems = mapSmartphoneGroups(phoneRows)

    const otherItems = []
    nonPhoneDefs.forEach((catDef, idx) => {
      const res = catResults[idx]
      if (res && res.status === 'fulfilled') {
        const rows = Array.isArray(res.value?.items)
          ? res.value.items
          : Array.isArray(res.value?.models)
            ? res.value.models
            : Array.isArray(res.value)
              ? res.value
              : []
        for (const r of rows) {
          otherItems.push(mapCatalogModel(catDef, r))
        }
      }
    })

    const allProducts = [...phoneItems, ...otherItems]
    const failedCategories = nonPhoneDefs
      .filter((_, index) => catResults[index].status === 'rejected')
      .map(def => def.dbCategory)
    if (phoneRes.status === 'rejected') failedCategories.unshift('smartphone')

    const categoryCounts = {}
    for (const def of CATEGORY_DEFINITIONS) {
      categoryCounts[def.dbCategory] = allProducts.filter(
        (p) => p.category.dbCategory === def.dbCategory,
      ).length
    }

    const brandMap = new Map()
    for (const p of allProducts) {
      if (!brandMap.has(p.brand.slug)) {
        brandMap.set(p.brand.slug, p.brand)
      }
    }

    for (const item of allProducts) {
      item._searchMeta = buildProductSearchMeta(item)
    }

    const result = {
      products: allProducts,
      totalCount: allProducts.length,
      categoryCounts,
      brands: Array.from(brandMap.values()),
      categories: CATEGORY_DEFINITIONS.map((def) => ({
        ...def,
        count: categoryCounts[def.dbCategory] || 0,
      })),
      failedCategories,
    }

    if (failedCategories.length === 0) {
      cachedData = result
      cachedAtMs = Date.now()
    }
    return result
  })()

  try {
    return await cachedCatalogPromise
  } finally {
    cachedCatalogPromise = null
  }
}

function smartphoneStorageQuery(query) {
  const pattern = /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*(gb|tb|기가(?:바이트)?|테라(?:바이트)?)(?=$|[\s\-_/()·])/gi
  const sizes = new Set()
  const modelQuery = query.replace(pattern, (_, amount, unit) => {
    const inTb = unit === 'tb' || unit.startsWith('테라')
    sizes.add(Number(amount) * (inTb ? 1024 : 1))
    return ' '
  })
  if (sizes.size !== 1) return null
  const [storageGb] = sizes
  if (!Number.isSafeInteger(storageGb) || storageGb <= 0) return null
  return { storageGb, modelQuery: modelQuery.trim() }
}

export function filterUnifiedProducts(products, filters = {}) {
  const {
    category = '',
    brand = '',
    q = '',
    minPrice = null,
    maxPrice = null,
    savedOnly = false,
    savedChecker = null,
    sort = 'release_desc',
  } = filters

  const normCat = String(category || '').trim().toLowerCase()
  const normBrand = String(brand || '').trim().toLowerCase()
  const normQ = String(q || '').trim().toLowerCase()
  const storageQuery = smartphoneStorageQuery(normQ)

  const matched = []
  for (const product of Array.isArray(products) ? products : []) {
    let item = product
    if (normCat) {
      if (normCat === 'audio') {
        if (item.category.dbCategory !== 'earbuds' && item.category.dbCategory !== 'speaker') {
          continue
        }
      } else if (item.category.dbCategory !== normCat && item.category.slug !== normCat) {
        continue
      }
    }
    if (normBrand && item.brand.slug !== normBrand) {
      continue
    }
    if (savedOnly && typeof savedChecker === 'function' && !savedChecker(item.slug)) {
      continue
    }
    let searchQuery = normQ
    if (storageQuery && item.category.dbCategory === 'smartphone' && item.storageVariants) {
      const option = item.storageVariants[storageQuery.storageGb]
      if (!option) continue
      searchQuery = storageQuery.modelQuery
      const { modelNumber, specParts } = item.smartphoneSpecs
      const storageLabel = formatStorage(storageQuery.storageGb)
      item = {
        ...product,
        baseModelNumber: modelNumber || `기본 ${storageLabel}`,
        keySpecText: [...specParts, storageLabel].join(' · '),
        defaultVariantId: option.variantId,
        launchPriceKrw: option.price,
        currentLowestPriceKrw: option.price,
        compareRoute: {
          ...product.compareRoute,
          query: { ...product.compareRoute.query, variants: String(option.variantId) },
        },
      }
    }
    const price = item.currentLowestPriceKrw ?? item.launchPriceKrw ?? null
    if (minPrice !== null && minPrice !== undefined && price !== null && price < minPrice) {
      continue
    }
    if (maxPrice !== null && maxPrice !== undefined && price !== null && price > maxPrice) {
      continue
    }

    let searchScore = 1
    if (searchQuery) {
      searchScore = scoreSearchMatch(product, searchQuery)
      if (searchScore <= 0) continue
    }
    matched.push({ item, searchScore })
  }

  matched.sort((ea, eb) => {
    const a = ea.item
    const b = eb.item
    if (normQ && sort === 'release_desc' && eb.searchScore !== ea.searchScore) {
      return eb.searchScore - ea.searchScore
    }
    const pa = a.currentLowestPriceKrw ?? a.launchPriceKrw ?? 0
    const pb = b.currentLowestPriceKrw ?? b.launchPriceKrw ?? 0
    if (sort === 'price_asc') return (pa || Number.MAX_SAFE_INTEGER) - (pb || Number.MAX_SAFE_INTEGER)
    if (sort === 'price_desc') return pb - pa
    if (sort === 'name_asc') return a.name.localeCompare(b.name, 'ko')
    return String(b.releaseDate || '').localeCompare(String(a.releaseDate || ''))
  })

  return matched.map((entry) => entry.item)
}
