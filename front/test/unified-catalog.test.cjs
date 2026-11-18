const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { transformSync } = require('@babel/core')

const root = path.resolve(__dirname, '../src')

function loadModule(relPath, cache = {}) {
  if (cache[relPath]) return cache[relPath]
  const absPath = path.join(root, relPath)
  const source = fs.readFileSync(absPath, 'utf8')
  if (relPath.endsWith('.json')) {
    cache[relPath] = JSON.parse(source)
    return cache[relPath]
  }
  const code = transformSync(source, {
    configFile: false,
    babelrc: false,
    plugins: ['@babel/plugin-transform-modules-commonjs'],
  }).code
  const module = { exports: {} }
  const customRequire = (reqPath) => {
    if (reqPath.startsWith('.')) {
      let target = path.resolve(path.dirname(absPath), reqPath)
      if (!fs.existsSync(target) && fs.existsSync(target + '.js')) target += '.js'
      return loadModule(path.relative(root, target), cache)
    }
    return require(reqPath)
  }
  new Function('require', 'module', 'exports', code)(customRequire, module, module.exports)
  cache[relPath] = module.exports
  return module.exports
}

const unifiedCatalog = loadModule('api/unifiedCatalog.js')
const catalogStore = loadModule('composables/useCatalogStore.js')
const catalogSearch = loadModule('utils/catalogSearch.js')

test('mapSmartphoneGroups extracts price from row.price object and launch_price_krw fallback', () => {
  const rows = [
    {
      variant_id: '90001522',
      smartphone_id: '101',
      brand: 'apple',
      model_name: 'iPhone 17 Pro',
      domestic_model_number: 'A3714',
      released_on_kr: '2025-09-19',
      storage_gb: 256,
      chipset: 'Apple A19 Pro',
      screen_inches: 6.3,
      verified: true,
      is_test: false,
      price: {
        price_source: 'official_launch',
        development_only: true,
        budget_basis_krw: 1550000,
        amount_krw: 1550000,
      },
      launch_price_krw: 1550000,
    },
    {
      variant_id: '90001523',
      smartphone_id: '101',
      brand: 'apple',
      model_name: 'iPhone 17 Pro',
      domestic_model_number: 'A3714',
      released_on_kr: '2025-09-19',
      storage_gb: 512,
      chipset: 'Apple A19 Pro',
      screen_inches: 6.3,
      verified: true,
      is_test: false,
      price: {
        price_source: 'official_launch',
        development_only: true,
        budget_basis_krw: 1850000,
        amount_krw: 1850000,
      },
      launch_price_krw: 1850000,
    },
    {
      variant_id: '90001600',
      smartphone_id: '102',
      brand: 'samsung',
      model_name: 'Galaxy S25 Ultra',
      domestic_model_number: 'SM-S938N',
      released_on_kr: '2025-02-07',
      storage_gb: 256,
      chipset: 'Snapdragon 8 Elite',
      screen_inches: 6.9,
      verified: true,
      is_test: false,
      price: null,
      launch_price_krw: 1698400,
    },
  ]

  const mapped = unifiedCatalog.mapSmartphoneGroups(rows)
  assert.equal(mapped.length, 2)
  assert.equal(mapped[0].name, 'iPhone 17 Pro')
  assert.equal(mapped[0].currentLowestPriceKrw, 1550000)
  assert.equal(mapped[0].defaultVariantId, '90001522')
  assert.equal(mapped[0].baseModelNumber, 'A3714')

  assert.equal(mapped[1].name, 'Galaxy S25 Ultra')
  assert.equal(mapped[1].currentLowestPriceKrw, 1698400)
})

test('mapCatalogModel builds keySpecText from backend specifications when model price is null', () => {
  const catDef = { slug: 'laptop', dbCategory: 'laptop', name: '노트북' }
  const model = {
    model_id: '2',
    brand: 'apple',
    model_name: 'MacBook Air 13 (M5)',
    model_number: 'A3413',
    released_on: '2026-03-01',
    weight_g: 1240,
    image_url: null,
    specifications: {
      cpu: 'Apple M5',
      screen_inches: 13.6,
    },
  }

  const mapped = unifiedCatalog.mapCatalogModel(catDef, model)
  assert.equal(mapped.baseModelNumber, 'A3413')
  assert.equal(mapped.currentLowestPriceKrw, null)
  assert.equal(mapped.keySpecText, 'Apple M5 · 13.6인치')
  assert.deepEqual(mapped.compareRoute, {
    path: '/compare',
    query: { category: 'laptop', model_id: '2' },
  })
})

test('useCompareStore builds 3-item compare routes for both smartphones and non-smartphones', () => {
  const store = catalogStore.useCompareStore()
  store.clear()

  // 1. Non-smartphone 3-item selection (e.g. laptops)
  store.toggle({ id: 'laptop-2', slug: 'mba-13', name: 'MacBook Air 13', category: 'laptop', modelId: '2' })
  store.toggle({ id: 'laptop-34', slug: 'mbp-16', name: 'MacBook Pro 16', category: 'laptop', modelId: '34' })
  store.toggle({ id: 'laptop-15', slug: 'gram-16', name: 'LG gram Pro 16', category: 'laptop', modelId: '15' })

  assert.equal(store.count, 3)
  assert.deepEqual(store.toCompareRoute(), {
    path: '/compare',
    query: {
      category: 'laptop',
      model_id: '2',
      peer_model_id: '34',
      third_model_id: '15',
    },
  })

  // 2. Smartphone 3-item selection
  store.clear()
  store.toggle({ id: 'sp-1', slug: 'ip-17', name: 'iPhone 17', category: 'smartphone', variantId: '901' })
  store.toggle({ id: 'sp-2', slug: 's25', name: 'Galaxy S25', category: 'smartphone', variantId: '902' })
  store.toggle({ id: 'sp-3', slug: 's25u', name: 'Galaxy S25 Ultra', category: 'smartphone', variantId: '903' })

  assert.deepEqual(store.toCompareRoute(), {
    path: '/compare',
    query: {
      category: 'smartphone',
      variants: '901,902,903',
    },
  })
  store.clear()
})

test('catalogSearch supports bilingual Korean/English, prefix, choseong, and avoids tablet->tab false positives', () => {
  const sample = [
    { name: 'iPhone 17 Pro Max', brand: { name: 'Apple', slug: 'apple' }, series: 'iPhone', category: { name: '스마트폰' }, baseModelNumber: 'A3526', keySpecText: '6.9인치 120Hz' },
    { name: 'Galaxy S25 Ultra', brand: { name: 'Samsung', slug: 'samsung' }, series: 'Galaxy S', category: { name: '스마트폰' }, baseModelNumber: 'SM-S938N', keySpecText: 'Snapdragon 8 Elite' },
    { name: 'iPad Pro 13 (M4)', brand: { name: 'Apple', slug: 'apple' }, series: 'iPad', category: { name: '태블릿' }, baseModelNumber: 'A2925', keySpecText: 'M4 OLED' },
    { name: 'LG gram Pro 16', brand: { name: 'LG', slug: 'lg' }, series: 'LG Gram', category: { name: '노트북' }, baseModelNumber: '16Z90SP', keySpecText: 'Core Ultra 7' },
    { name: 'Galaxy Buds3 Pro', brand: { name: 'Samsung', slug: 'samsung' }, series: 'Galaxy Buds', category: { name: '이어버드' }, baseModelNumber: 'SM-R630', keySpecText: 'ANC' },
  ].map((p) => ({ ...p, _searchMeta: catalogSearch.buildProductSearchMeta(p) }))

  const searchNames = (q) =>
    sample
      .map((p) => ({ name: p.name, score: catalogSearch.scoreSearchMatch(p, q) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.name)

  assert.deepEqual(searchNames('아이폰'), ['iPhone 17 Pro Max'])
  assert.deepEqual(searchNames('i'), ['iPhone 17 Pro Max', 'iPad Pro 13 (M4)'])
  assert.deepEqual(searchNames('아이폰17'), ['iPhone 17 Pro Max'])
  assert.ok(searchNames('ㅇㅇㅍ').includes('iPhone 17 Pro Max'))
  assert.deepEqual(searchNames('갤럭시'), ['Galaxy S25 Ultra', 'Galaxy Buds3 Pro'])
  assert.deepEqual(searchNames('그램'), ['LG gram Pro 16'])
})

test('App.vue route watcher tracks route.path (not route.fullPath) and skips stealing focus from active inputs', () => {
  const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.vue'), 'utf8')
  assert.match(appSource, /watch\(\s*\(\)\s*=>\s*route\.path\b/)
  assert.equal(/watch\(\s*\(\)\s*=>\s*route\.fullPath\b/.test(appSource), false)
  assert.match(appSource, /tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT'/)
})
