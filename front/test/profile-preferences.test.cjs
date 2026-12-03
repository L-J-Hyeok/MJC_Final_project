const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')
const { renderToString } = require('@vue/server-renderer')
const root = path.resolve(__dirname, '../src')
const stub = { render: () => null }

function load(file, mocks = {}, expose = '') {
  let source = fs.readFileSync(path.join(root, file), 'utf8')
  if (expose) source = source.replace('</script>', `defineExpose({ ${expose} })\n</script>`)
  const js = file.endsWith('.vue')
    ? compileScript(parse(source).descriptor, { id: 'profile-preferences', inlineTemplate: true }).content
    : source
  const code = transformSync(js, { configFile: false, babelrc: false, plugins: ['@babel/plugin-transform-modules-commonjs'] }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(name => {
    if (mocks[name]) return mocks[name]
    if (name.endsWith('/DevicePreferences.vue')) return load('components/profile/DevicePreferences.vue', mocks)
    if (name.endsWith('.json')) return require(path.resolve(root, path.dirname(file), name))
    if (name.startsWith('.') && name.endsWith('.vue')) return { default: stub, __esModule: true }
    if (name.startsWith('.')) {
      const rel = path.relative(root, path.resolve(root, path.dirname(file), name))
      return load(rel.endsWith('.js') ? rel : `${rel}.js`, mocks)
    }
    return require(name)
  }, module, module.exports)
  return module.exports
}

test('all new purposes pass frontend request building for every supported category', () => {
  const { USAGES } = load('constants/usages.js')
  const { buildRecommendationRequest } = load('api/recommendations.js', { './client': {} })
  for (const category of ['smartphone', 'tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker']) {
    const request = buildRecommendationRequest({ category, budget: 1000000, usages: USAGES, brands: [] }, 2)
    assert.deepEqual(request.hard.usages, USAGES)
    assert.throws(() => buildRecommendationRequest({ category, budget: 1000000, usages: ['unknown'], brands: [] }, 2))
  }
})

test('profile editor saves new purposes and fresh summary renders Korean labels with smartphone scope', async () => {
  let persisted = { version: 1, common: { usages: ['work'], spending_style: 'balanced', mobility: 'high' }, smartphone: {}, confirmed_at: '2026-12-03T00:00:00Z' }
  const calls = []
  const api = async (url, opts = {}) => {
    calls.push([url, opts])
    if (opts.method === 'PUT') {
      assert.equal(opts.body.expected_version, persisted.version)
      persisted = { version: persisted.version + 1, common: structuredClone(opts.body.common), smartphone: structuredClone(opts.body.smartphone), confirmed_at: persisted.confirmed_at }
    }
    return { data: structuredClone(persisted) }
  }
  const store = { state: { user: { email: 'test@example.invalid' } } }
  const mocks = {
    'vue-router': { useRoute: () => ({ hash: '#preferences' }) },
    vuex: { useStore: () => store },
    '../composables/useMemberApi': { useMemberApi: () => api, memberMessage: e => e.message },
    '../api/recommendations': { createRecommendationApi: () => ({ history: async () => ({ data: [] }) }) },
    '../composables/useCatalogStore': { useCompareStore: () => ({ count: 0, items: [], toCompareRoute: () => '/compare' }), useSavedStore: () => ({ count: 0, items: [] }) }
  }
  async function render(editing) {
    let state
    const component = load('views/ProfileView.vue', mocks, 'form, load, save, editingProfile, switchTab, error').default
    const setup = component.setup
    component.setup = (props, ctx) => {
      const output = setup(props, { ...ctx, expose: value => { state = value } })
      vue.onServerPrefetch(async () => {
        await state.load()
        state.editingProfile.value = editing
        state.switchTab('prefs')
      })
      return output
    }
    const app = vue.createSSRApp(component)
    app.component('router-link', { render: () => null })
    app.component('v-icon', { render: () => null })
    return { html: await renderToString(app), state }
  }
  const editor = await render(true)
  const { USAGES, USAGE_LABELS } = load('constants/usages.js')
  for (const label of Object.values(USAGE_LABELS)) assert.ok(editor.html.includes(label), label)
  assert.ok(editor.html.includes('IT기기 선호'))
  assert.ok(editor.html.includes('평소 취향을 기기별로 저장하세요.'))
  assert.ok(editor.html.includes('이용 빈도'))
  assert.ok(!editor.html.includes('이동 빈도'))
  editor.state.form.value.common.usages = [...USAGES]
  await editor.state.save()
  assert.equal(editor.state.error.value, '')
  assert.equal(calls.filter(([, opts]) => opts.method === 'PUT').length, 1)
  const summary = await render(false)
  for (const label of Object.values(USAGE_LABELS)) assert.ok(summary.html.includes(label), label)
  assert.equal(summary.state.form.value.expected_version, 2)
  assert.equal(summary.state.form.value.common.mobility, 'high')
  assert.ok(summary.html.includes('스마트폰 선호 설정'))
})

test('signup length errors use plain Korean while Unicode length and whitespace policy remain', async () => {
  const requests = []
  const component = load('views/AuthView.vue', {
    'vue-router': { useRoute: () => ({ path: '/register', query: {} }), useRouter: () => ({ replace: async () => {} }) },
    vuex: { useStore: () => ({}) },
    '../api/client': { request: async (...args) => { requests.push(args) } }
  }, 'email, password, confirm, submit, message').default
  let state
  const setup = component.setup
  component.setup = (props, ctx) => setup(props, { ...ctx, expose: value => { state = value } })
  const app = vue.createSSRApp(component)
  for (const tag of ['v-card', 'router-link']) app.component(tag, { render() { return vue.h('div', this.$slots.default?.()) } })
  await renderToString(app)
  state.email.value = 'test@example.invalid'
  for (const password of ['short', 'a'.repeat(129), '😀'.repeat(129)]) {
    state.password.value = password
    state.confirm.value = password
    await state.submit()
    assert.equal(state.message.value, '비밀번호는 8~128자로 입력해 주세요.')
    assert.ok(!/UTF|바이트/.test(state.message.value))
  }
  assert.equal(requests.length, 0)
  for (const password of ['😀'.repeat(128), '        ']) {
    state.password.value = password
    state.confirm.value = password
    await state.submit()
    assert.equal(state.message.value, '')
    assert.equal(requests.at(-1)[1].body.password, password)
  }
})

test('category tabs retain drafts, show distinct fields, reorder priorities and reset only the active category', async () => {
  const model = vue.reactive({
    category: 'smartphone',
    smartphone: { preferred_brands: ['apple'], preferred_os: 'ios', priorities: ['battery', 'camera'], min_storage_gb: 256 },
    preferences: { tablet: { pen: true }, speaker: { connectivity: 'wifi' } }
  })
  let state
  const component = load('components/profile/DevicePreferences.vue', {}, 'setField, selectCategory, movePriority, resetCategory, togglePriority, tabKeydown, selectField').default
  const setup = component.setup
  component.setup = (props, ctx) => setup(props, { ...ctx, expose: value => { state = value } })
  const renderer = vue.createRenderer({
    createElement: tag => ({ tag, children: [], props: {}, focus() { this.focused = true } }),
    createText: text => ({ text }), createComment: text => ({ text }),
    setText: (node, text) => { node.text = text },
    setElementText: (node, text) => { node.text = text; node.children = [] },
    insert: (node, parent, anchor) => {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = parent
      const index = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
    },
    remove: node => { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    parentNode: node => node.parent,
    nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    patchProp: (node, key, _, value) => { node.props[key] = value }
  })
  const tree = { children: [] }
  const app = renderer.createApp({ setup: () => () => vue.h(component, {
    ...model,
    'onUpdate:smartphone': value => { model.smartphone = value },
    'onUpdate:preferences': value => { model.preferences = value },
    'onUpdate:category': value => { model.category = value }
  }) })
  app.component('v-icon', stub)
  app.mount(tree)
  const flatten = node => [node, ...(node.children || []).flatMap(flatten)]
  const text = () => flatten(tree).map(node => node.text || '').join(' ')
  const select = async category => { state.selectCategory(category); await vue.nextTick() }
  assert.equal(flatten(tree).filter(node => node.props?.role === 'tab').length, 6)
  assert.ok(text().includes('카메라'))
  await select('laptop')
  assert.ok(text().includes('선호 CPU 계열'))
  assert.ok(text().includes('선호 화면 크기'))
  assert.ok(!text().includes('노이즈 캔슬링'))
  state.setField('cpu_family', 'intel_core')
  await vue.nextTick()
  state.setField('min_ram_gb', 16)
  await vue.nextTick()
  state.togglePriority('portability')
  await vue.nextTick()
  state.togglePriority('battery')
  await vue.nextTick()
  state.togglePriority('graphics')
  await vue.nextTick()
  state.togglePriority('display')
  await vue.nextTick()
  assert.deepEqual([...model.preferences.laptop.priorities], ['portability', 'battery', 'graphics'])
  state.movePriority(1, -1)
  await vue.nextTick()
  assert.deepEqual([...model.preferences.laptop.priorities], ['battery', 'portability', 'graphics'])
  await select('smartwatch')
  assert.ok(text().includes('선호 케이스 크기'))
  assert.ok(text().includes('40mm'))
  assert.ok(!text().includes('선호 CPU 계열'))
  state.setField('case_size_mm', 40)
  await vue.nextTick()
  await select('earbuds')
  assert.ok(text().includes('선호 착용 형태'))
  assert.ok(text().includes('코덱 지원'))
  state.selectField({ key: 'anc', type: 'boolean' }, 'false')
  await vue.nextTick()
  assert.equal(model.preferences.earbuds.anc, false)
  await select('laptop')
  assert.equal(model.preferences.laptop.cpu_family, 'intel_core')
  assert.equal(model.preferences.laptop.min_ram_gb, 16)
  state.resetCategory()
  await vue.nextTick()
  assert.deepEqual({ ...model.preferences.laptop }, {})
  assert.equal(model.preferences.tablet.pen, true)
  assert.equal(model.preferences.smartwatch.case_size_mm, 40)
  assert.equal(model.preferences.speaker.connectivity, 'wifi')
  assert.equal(model.smartphone.preferred_os, 'ios')
  let prevented = false
  state.tabKeydown({ key: 'End', preventDefault() { prevented = true } }, 2)
  await vue.nextTick()
  assert.ok(prevented)
  assert.equal(model.category, 'speaker')
  const selectedTab = flatten(tree).find(node => node.props?.role === 'tab' && node.props['aria-selected'] === true)
  assert.equal(selectedTab.props.id, 'dp-tab-speaker')
  app.unmount()
})

test('all six category summaries render saved values, reference-only notes and edit targets', async () => {
  const helper = load('constants/devicePreferences.js')
  assert.equal(helper.hasPreferences({ anc: false }), true)
  assert.equal(helper.hasPreferences({ priorities: [], preferred_os: null }), false)
  const component = load('components/profile/DevicePreferences.vue').default
  const properties = {
    summary: true,
    smartphone: { preferred_os: 'ios', min_storage_gb: 256 },
    preferences: { laptop: { cpu_family: 'amd_ryzen', screen_inches: 14, priorities: ['battery', 'graphics'] }, smartwatch: { case_size_mm: 40 }, earbuds: { anc: false } }
  }
  const app = vue.createSSRApp(component, properties)
  app.component('v-icon', stub)
  const html = await renderToString(app)
  for (const label of ['스마트폰', '태블릿', '노트북', '스마트워치', '무선이어폰', '스피커', 'AMD Ryzen', '14인치', '40mm', '선호하지 않아요', '배터리 → 그래픽 성능']) assert.ok(html.includes(label), label)
  assert.ok(html.includes('태블릿 선호 설정'))
  assert.ok(html.includes('노트북 선호 수정'))
})

test('device preference editor uses chip buttons with 상관없음 and no select dropdowns', async () => {
  const model = vue.reactive({
    category: 'smartphone',
    smartphone: { preferred_brands: ['samsung'], preferred_os: 'android', priorities: ['camera'], min_storage_gb: 256 },
    preferences: {}
  })
  let state
  const component = load('components/profile/DevicePreferences.vue', {}, 'clearMultiField, toggleFieldOption, clearPriorities, selectCategory').default
  const setup = component.setup
  component.setup = (props, ctx) => setup(props, { ...ctx, expose: value => { state = value } })
  const app = vue.createSSRApp({
    setup: () => () => vue.h(component, {
      ...model,
      'onUpdate:smartphone': value => { model.smartphone = value },
      'onUpdate:preferences': value => { model.preferences = value },
      'onUpdate:category': value => { model.category = value }
    })
  })
  app.component('v-icon', stub)
  const html = await renderToString(app)
  assert.ok(!html.includes('<select'), 'editor should not render <select> dropdowns')
  assert.ok(html.includes('dp-chip-btn'))
  assert.ok(html.includes('상관없음'))
  assert.ok(html.includes('삼성'))
  assert.ok(html.includes('애플'))

  state.clearMultiField('preferred_brands')
  assert.deepEqual([...model.smartphone.preferred_brands], [])
  state.toggleFieldOption({ key: 'preferred_os' }, 'android')
  assert.equal(model.smartphone.preferred_os, null)
  state.toggleFieldOption({ key: 'preferred_os' }, 'ios')
  assert.equal(model.smartphone.preferred_os, 'ios')
  state.clearPriorities()
  assert.deepEqual([...model.smartphone.priorities], [])
})
