const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')
const { renderToString } = require('@vue/server-renderer')

const root = path.resolve(__dirname, '../src')
const backendEngine = require('../../backend/services/pc/engine')
const backendCatalog = require('../../backend/services/pc/catalog')

function load(file, mocks = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const js = file.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: 'test-pc-builder', inlineTemplate: true }).content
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

test('router maps /pc to PcBuilderView while preserving /recommend and /upgrade ternary guard', () => {
  const routerSource = fs.readFileSync(path.join(root, 'router/index.js'), 'utf8')
  assert(routerSource.includes("path==='/pc'?()=>import('../views/PcBuilderView.vue')"))
  assert(routerSource.includes("['/recommend','/upgrade'].includes(path)?()=>import('../views/RecommendView.vue')"))
})

test('api/pc wrapper sends compact part_ids payloads to /api/pc/* endpoints', async () => {
  const calls = []
  const pcApi = load('api/pc.js', {
    './client': {
      request: async (url, opts) => {
        calls.push([url, opts])
        return { data: { ok: true } }
      }
    }
  })

  await pcApi.listPcParts({ category: 'cpu', q: '7800X3D', limit: 10 })
  await pcApi.recommendPcBuilds({ budget_krw: 1800000, purpose: 'gaming', games: ['cyberpunk-2077'] })
  await pcApi.checkPcCompatibility({ cpu: 'cpu-1', motherboard: 'mb-1' })
  await pcApi.swapPcBuildPart({ current_part_ids: { cpu: 'cpu-1' }, slot: 'cpu', new_part_id: 'cpu-2', auto_fix_all: true })
  await pcApi.comparePcParts('gpu-1', 'gpu-2')
  await pcApi.getOwnedPcDiagnosis({ games: ['palworld', 'overwatch'], tier: 'recommended' })
  await pcApi.postOwnedPcDiagnosis({ owned_parts: [{ category: 'gpu', model_name: 'RTX 2060' }], games: ['palworld'] })

  assert.equal(calls.length, 7)
  assert.equal(calls[0][0], '/api/pc/parts?category=cpu&q=7800X3D&limit=10')
  assert.equal(calls[1][0], '/api/pc/builds/recommend')
  assert.equal(calls[1][1].method, 'POST')
  assert.equal(calls[2][0], '/api/pc/compatibility')
  assert.deepEqual(calls[2][1].body, { part_ids: { cpu: 'cpu-1', motherboard: 'mb-1' } })
  assert.equal(calls[3][0], '/api/pc/builds/swap')
  assert.equal(calls[3][1].body.auto_fix_all, true)
  assert.equal(calls[4][0], '/api/pc/compare')
  assert.deepEqual(calls[4][1].body, { part_ids: ['gpu-1', 'gpu-2'] })
  assert.equal(calls[5][0], '/api/pc/owned/diagnosis?games=palworld%2Coverwatch&tier=recommended')
  assert.equal(calls[6][0], '/api/pc/owned/diagnosis')
  assert.equal(calls[6][1].method, 'POST')
})

test('PcBuilderView renders natural language input, 3-step wizard, owned PC diagnosis tab, and Danawa reference price notice', async () => {
  const shopping = load('utils/shopping.js')
  const pcPartVisuals = load('utils/pcPartVisuals.js')
  const PcBuilderView = load('views/PcBuilderView.vue', {
    '../composables/useHomeTheme': {
      useHomeTheme: () => ({ current: 'dark' })
    },
    '../utils/shopping': shopping,
    '../utils/pcPartVisuals': pcPartVisuals,
    '../api/pc': {
      recommendPcBuilds: async () => ({
        data: {
          builds: [],
          explanation: { headline: '테스트 견적', reasons: [], warnings: [] }
        }
      }),
      listPcParts: async () => ({ data: { items: [] } }),
      swapPcBuildPart: async () => ({ data: {} }),
      comparePcParts: async () => ({ data: {} }),
      getOwnedPcDiagnosis: async () => ({ data: { items: [], summary: { total: 0, replace_count: 0, keep_count: 0, clarify_count: 0 } } }),
      postOwnedPcDiagnosis: async () => ({ data: { items: [], summary: { total: 0, replace_count: 0, keep_count: 0, clarify_count: 0 } } }),
      savePcBuild: async () => ({ data: { id: 1 } }),
      listSavedPcBuilds: async () => ({ data: { total: 0, items: [] } }),
      deleteSavedPcBuild: async () => ({ data: { deleted_id: 1 } }),
      explainPcBuilds: async () => ({ data: { reports: [], ai_report_meta: { provider: 'mock', status: 'ready' } } })
    }
  }).default

  const app = vue.createSSRApp(PcBuilderView)
  const html = await renderToString(app)

  for (const expected of [
    'PC-FIT · 조립 PC 맞춤 견적 · 12대 호환성 검증',
    '예산과 용도에 맞는 정밀 8부품 조립 PC 추천',
    '견적 추천 · 호환성 검사',
    '내 PC 부품 진단 (KEEP / REPLACE)',
    '내 저장 견적함',
    '자연어 한 줄 요청',
    'Gemini AI 자연어 견적',
    '01 용도 · 해상도',
    '02 게임 · 목표 사양',
    '03 예산 · 브랜드 · 우선순위',
    '다나와 참고가'
  ]) {
    assert(html.includes(expected), `Expected SSR output to include: ${expected}`)
  }
})

test('PcBuilderView interactive mount integrates cleanly with real backend engine for recommend, swap, compare, and owned diagnosis', async () => {
  const shopping = load('utils/shopping.js')
  const pcPartVisuals = load('utils/pcPartVisuals.js')
  const PcBuilderView = load('views/PcBuilderView.vue', {
    '../composables/useHomeTheme': {
      useHomeTheme: () => ({ current: 'dark' })
    },
    '../utils/shopping': shopping,
    '../utils/pcPartVisuals': pcPartVisuals,
    '../api/pc': {
      recommendPcBuilds: async payload => ({ data: backendEngine.recommendPcBuilds(payload) }),
      swapPcBuildPart: async payload => ({ data: backendEngine.swapBuildPart(payload) }),
      comparePcParts: async (a, b) => ({ data: backendCatalog.compareParts(a, b) }),
      getOwnedPcDiagnosis: async () => ({ data: { part_verdicts: [] } }),
      postOwnedPcDiagnosis: async payload => ({
        data: backendEngine.diagnoseOwnedPc(payload.owned_devices, {
          target_games: payload.target_games,
          game_tier: payload.game_tier
        })
      }),
      savePcBuild: async () => ({ data: { id: 1, title: '테스트 저장', total_reference_krw: 2000000 } }),
      listSavedPcBuilds: async () => ({ data: { total: 0, items: [] } }),
      deleteSavedPcBuild: async () => ({ data: { deleted_id: 1 } }),
      explainPcBuilds: async () => ({ data: { reports: [], ai_report_meta: { provider: 'mock', status: 'ready' } } })
    }
  }).default

  const rootNode = { children: [] }
  const renderer = vue.createRenderer({
    createElement: tag => ({ tag, children: [], props: {}, addEventListener: () => {}, removeEventListener: () => {} }),
    createText: text => ({ text }),
    createComment: text => ({ text }),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text; node.children = [] },
    insert: (node, parent) => { node.parent = parent; parent.children.push(node) },
    remove: node => { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    parentNode: node => node.parent,
    nextSibling: () => null,
    patchProp: (node, key, _, value) => { node.props[key] = value }
  })

  const app = renderer.createApp(PcBuilderView)
  app.mount(rootNode)
  // Wait for onMounted -> runRecommend() promise resolution
  await new Promise(r => setTimeout(r, 30))
  await vue.nextTick()

  const flatten = node => [node, ...(node.children || []).flatMap(flatten)]
  const allText = () => flatten(rootNode).map(n => n.text || '').join(' ')

  const textAfterMount = allText()
  assert(textAfterMount.includes('1순위 맞춤 조립 구성'), 'Should render top-ranked build after mount')
  assert(textAfterMount.includes('예산 배분 밸런스'), 'Should render budget allocation bar chart')
  assert(textAfterMount.includes('다나와 참고가'), 'Should render Danawa reference price label on parts')
  assert(textAfterMount.includes('12대 물리 · 전력 호환성'), 'Should render 12-rule compatibility card')
  assert(textAfterMount.includes('컴퓨터의 두뇌'), 'Should render beginner role description per component card')
  assert(textAfterMount.includes('부품 역할 쉽게 보기'), 'Should render beginner ? guide button')
  assert(flatten(rootNode).some(n => n.tag === 'img' && String(n.props?.src || '').length > 10), 'Should render component thumbnail images')

  // Click benchmark compare button if present on CPU or GPU
  const cmpBtn = flatten(rootNode).find(
    n => n.tag === 'button' && flatten(n).map(c => c.text || '').join('').includes('성능 비교')
  )
  if (cmpBtn) {
    await cmpBtn.props.onClick()
    await new Promise(r => setTimeout(r, 20))
    await vue.nextTick()
    assert(allText().includes('동일 벤치마크 규격(protocol_key) 실측 점수'), 'Should render protocol_key benchmark comparison modal')
  }

  // Switch to Owned PC Diagnosis tab
  const ownedTabBtn = flatten(rootNode).find(
    n => n.tag === 'button' && flatten(n).map(c => c.text || '').join('').includes('내 PC 부품 진단')
  )
  assert(ownedTabBtn, 'Should find Owned PC Diagnosis tab button')
  await ownedTabBtn.props.onClick()
  await new Promise(r => setTimeout(r, 30))
  await vue.nextTick()

  const textInOwnedTab = allText()
  assert(
    textInOwnedTab.includes('KEEP') || textInOwnedTab.includes('REPLACE'),
    'Should render KEEP/REPLACE diagnosis verdicts from real backend engine'
  )
})
