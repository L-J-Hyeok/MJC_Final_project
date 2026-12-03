const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { transformSync } = require('@babel/core')
const vue = require('vue')

const examples = [
  {
    prompt: '150만원 이하 배그 QHD 잘 돌아가는 조립 PC 추천해줘',
    names: ['7500F + RTX 5060 Ti', '5600 + RTX 5060'],
    prices: ['1,460,270원', '1,128,400원'],
    links: ['/pc', '/pc'],
  },
  {
    prompt: '사진 잘 나오고 배터리 오래가는 150만원대 스마트폰 추천해줘',
    names: ['iPhone 16 Pro', 'Galaxy S25 Ultra'],
    prices: ['1,550,000원', '1,698,400원'],
    links: ['/compare?category=smartphone', '/compare?category=smartphone'],
  },
  {
    prompt: '노트북이랑 이어폰 같이 쓰기 좋은 조합 추천해줘',
    names: ['MacBook Air M4', 'Galaxy Buds3 Pro'],
    prices: ['1,590,000원', '279,000원'],
    links: ['/compare?category=laptop', '/compare?category=earbuds'],
  },
]

async function flush() {
  await Promise.resolve()
  await vue.nextTick()
  await Promise.resolve()
}

function mountDemo(t, { paused = false, reducedMotion = false, hidden = false } = {}) {
  const previous = { window: global.window, document: global.document, fetch: global.fetch }
  const jobs = new Map(), motionListeners = new Set(), visibilityListeners = new Set()
  let now = 0, timerId = 0, maxPending = 0, networkCalls = 0
  const motion = {
    matches: reducedMotion,
    addEventListener(type, fn) { assert.equal(type, 'change'); motionListeners.add(fn) },
    removeEventListener(type, fn) { assert.equal(type, 'change'); motionListeners.delete(fn) },
  }
  global.window = { matchMedia: () => motion }
  global.document = {
    hidden,
    addEventListener(type, fn) { assert.equal(type, 'visibilitychange'); visibilityListeners.add(fn) },
    removeEventListener(type, fn) { assert.equal(type, 'visibilitychange'); visibilityListeners.delete(fn) },
  }
  global.fetch = () => { networkCalls++; throw new Error('Demo must never make network requests') }
  let app
  t.after(() => {
    try {
      app?.unmount()
      assert.equal(jobs.size, 0, 'unmount must cancel every timeout')
      assert.equal(motionListeners.size + visibilityListeners.size, 0, 'listeners must be removed')
      assert.equal(networkCalls, 0)
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete global[key]
        else global[key] = value
      }
    }
  })

  function schedule(callback, ms) {
    const id = ++timerId
    jobs.set(id, { callback, at: now + ms })
    maxPending = Math.max(maxPending, jobs.size)
    return id
  }
  const source = fs.readFileSync(path.join(__dirname, '../src/components/home/HomeLiveAiPanel.vue'), 'utf8')
  const js = compileScript(parse(source).descriptor, { id: 'test-home-ai-demo', inlineTemplate: true }).content
  const code = transformSync(js, {
    configFile: false, babelrc: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
  }).code
  const module = { exports: {} }
  new Function('require', 'module', 'exports', 'setTimeout', 'clearTimeout', code)(name => {
    // Loading the panel itself must not load an API client or any other runtime service.
    assert.equal(name, 'vue')
    return vue
  }, module, module.exports, schedule, id => jobs.delete(id))

  const node = type => ({
    type, children: [], props: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 46 }),
  })
  function detach(el) {
    if (!el.parent) return
    el.parent.children.splice(el.parent.children.indexOf(el), 1)
    el.parent = null
  }
  const renderer = vue.createRenderer({
    createElement: node, createText: text => ({ ...node('#text'), text }),
    createComment: text => ({ ...node('#comment'), text }),
    setText: (el, text) => { el.text = text },
    setElementText: (el, text) => { el.text = text; el.children = [] },
    patchProp: (el, key, prev, next) => { el.props[key] = next },
    insert(el, parent, anchor) {
      detach(el)
      const index = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(index < 0 ? parent.children.length : index, 0, el)
      el.parent = parent
    },
    remove: detach, parentNode: el => el.parent,
    nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1],
  })
  const props = vue.reactive({ paused, catalogProducts: [] })
  const root = node('root')
  app = renderer.createApp({ setup: () => () => vue.h(module.exports.default, { ...props }) })
  app.component('router-link', {
    props: ['to'],
    setup(p, { slots }) {
      return () => vue.h('a', {
        href: typeof p.to === 'string' ? p.to : p.to.path + '?' + new URLSearchParams(p.to.query),
      }, slots.default?.())
    },
  })
  app.mount(root)
  const descendants = el => [el, ...el.children.flatMap(descendants)]
  const all = () => descendants(root)
  const hasClass = (el, name) => String(el.props.class || '').split(' ').includes(name)
  const find = name => all().find(el => hasClass(el, name))
  const text = el => el ? el.text ?? el.children.map(text).join('') : ''
  const cards = () => all().filter(el => hasClass(el, 'lai-card'))
  function fire(el, name) {
    const event = { type: name, key: 'Enter', target: el, preventDefault() {} }
    for (let target = el; target; target = target.parent) target.props[name]?.(event)
  }
  async function advance(ms) {
    const target = now + ms
    await flush()
    for (let count = 0; ; count++) {
      assert(count < 10000, 'unexpected runaway animation loop')
      const next = [...jobs.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (!next || next[1].at > target) break
      now = next[1].at
      jobs.delete(next[0])
      next[1].callback()
      await flush()
    }
    now = target
    await flush()
  }
  return {
    props, jobs, motionListeners, visibilityListeners, find, text, cards, all, hasClass, fire, advance,
    maxPending: () => maxPending,
    async pause(value) { props.paused = value; await flush() },
    async reduce(value) { motion.matches = value; for (const fn of motionListeners) fn({ matches: value }); await flush() },
    async hide(value) { global.document.hidden = value; for (const fn of visibilityListeners) fn(); await flush() },
    unmount() { app.unmount(); app = null },
  }
}

test('input and AI answer remain read-only and cannot submit or switch modes', async t => {
  const demo = mountDemo(t)
  await flush()
  const input = demo.find('lai-input'), button = demo.find('lai-submit')
  assert(Object.hasOwn(input.props, 'readonly'))
  assert.equal(input.props.tabindex, '-1')
  assert.equal(button.props.type, 'button')
  assert(Object.hasOwn(button.props, 'disabled'))
  assert(!demo.all().some(el => el.type === 'form'))
  const chips = demo.all().filter(el => demo.hasClass(el, 'lai-chip'))
  assert.equal(chips.length, 3)
  assert(chips.every(el => el.type === 'button' && el.props.type === 'button'))
  for (const el of [input, button]) {
    for (const name of ['onInput', 'onChange', 'onFocus', 'onClick', 'onKeydown', 'onKeyup', 'onSubmit']) {
      assert.equal(el.props[name], undefined)
      demo.fire(el, name)
    }
  }
  await demo.advance(300)
  assert.equal(demo.find('lai-input').props.value, examples[0].prompt.slice(0, 1))
  assert.equal(demo.jobs.size, 1, 'interaction must not stop playback')
  assert.match(demo.text(demo.find('lai-status')), /AUTO DEMO · AI 작동 예시/)
  assert(!demo.text(demo.find('live-ai-panel')).includes('실시간 조건 입력 모드'))
  assert.equal(demo.find('lai-replay-btn'), undefined)
})

test('scenario buttons switch examples during playback and continue the automatic cycle without duplicate timers', async t => {
  const demo = mountDemo(t)
  const chips = () => demo.all().filter(el => demo.hasClass(el, 'lai-chip'))
  await demo.advance(300)
  for (const index of [1, 2, 0, 2]) {
    demo.fire(chips()[index], 'onClick')
    await flush()
    assert.deepEqual(chips().map(el => el.props['aria-pressed']), [0, 1, 2].map(i => i === index))
    assert.equal(demo.find('lai-input').props.value, '')
    await demo.advance(300)
    assert.equal(demo.find('lai-input').props.value, examples[index].prompt.slice(0, 1))
    assert.equal(demo.jobs.size, 1)
  }
  const finishAt = 280 + examples[2].prompt.length * 34 + 380 + 300 + 160 + 520
  await demo.advance(finishAt - 300)
  assert.deepEqual(demo.cards().map(el => el.props.href), examples[2].links)
  await demo.advance(3600 + 280)
  assert.equal(demo.find('lai-input').props.value, examples[0].prompt.slice(0, 1))
  assert.equal(chips()[0].props['aria-pressed'], true)
  assert.equal(demo.maxPending(), 1)
  assert.match(demo.text(demo.find('lai-status')), /AUTO DEMO · AI 작동 예시/)
})

test('scenario selection stays static with reduced motion and while playback is paused', async t => {
  const demo = mountDemo(t, { reducedMotion: true })
  const chips = () => demo.all().filter(el => demo.hasClass(el, 'lai-chip'))
  for (const index of [1, 2, 0]) {
    demo.fire(chips()[index], 'onClick')
    await flush()
    assert.equal(demo.find('lai-input').props.value, examples[index].prompt)
    assert.deepEqual(demo.cards().map(el => el.props.href), examples[index].links)
    assert.equal(demo.jobs.size, 0)
    assert.equal(demo.find('sim-cursor'), undefined)
  }
  await demo.pause(true)
  await demo.reduce(false)
  demo.fire(chips()[1], 'onClick')
  await flush()
  await demo.advance(20000)
  assert.equal(demo.jobs.size, 0)
  assert.equal(demo.find('lai-input').props.value, examples[1].prompt)
  await demo.pause(false)
  await demo.advance(280)
  assert.equal(demo.find('lai-input').props.value, examples[1].prompt.slice(0, 1))
})

test('two full cycles keep PC → smartphone → laptop/earbuds order, typing/click/reply and card links', async t => {
  const demo = mountDemo(t)
  for (let cycle = 0; cycle < 2; cycle++) {
    for (let index = 0; index < examples.length; index++) {
      const example = examples[index]
      await flush()
      assert.equal(demo.find('lai-input').props.value, '')
      assert.equal(demo.cards().length, 0)
      assert(demo.find('sim-cursor'))
      const chips = demo.all().filter(el => demo.hasClass(el, 'lai-chip'))
      assert.deepEqual(chips.map(el => demo.hasClass(el, 'on')), [0, 1, 2].map(i => i === index))
      await demo.advance(280)
      assert.equal(demo.find('lai-input').props.value, example.prompt.slice(0, 1))
      await demo.advance(example.prompt.length * 34)
      assert.equal(demo.find('lai-input').props.value, example.prompt)
      await demo.advance(380)
      assert(demo.hasClass(demo.find('lai-submit'), 'is-primed'))
      await demo.advance(300)
      assert(demo.hasClass(demo.find('lai-submit'), 'is-pressed'))
      assert(demo.hasClass(demo.find('sim-cursor'), 'clicking'))
      await demo.advance(160)
      assert.equal(demo.find('sim-cursor'), undefined)
      await demo.advance(520)
      assert(demo.find('lai-answer'))
      assert.deepEqual(demo.cards().map(el => el.props.href), example.links)
      assert.deepEqual(demo.all().filter(el => demo.hasClass(el, 'lai-card-name')).map(demo.text), example.names)
      assert.deepEqual(demo.all().filter(el => demo.hasClass(el, 'lai-card-price')).map(demo.text), example.prices)
      await demo.advance(3600)
    }
  }
  assert.equal(demo.maxPending(), 1, 'playback must never accumulate active timers')
})

test('parent pause/resume cancels pending work and never starts duplicate playback loops', async t => {
  const demo = mountDemo(t, { paused: true })
  assert.equal(demo.jobs.size, 0)
  for (let i = 0; i < 8; i++) {
    await demo.pause(false)
    await demo.advance(350)
    await demo.pause(true)
    assert.equal(demo.jobs.size, 0)
    assert.equal(demo.find('lai-input').props.value, examples[0].prompt)
    assert(demo.find('lai-answer'))
    assert.equal(demo.find('sim-cursor'), undefined)
    await demo.advance(20000)
    assert.equal(demo.jobs.size, 0)
  }
  await demo.pause(false)
  await demo.advance(280 + examples[0].prompt.length * 34 + 380 + 300 + 160 + 520)
  assert(demo.find('lai-answer'))
  assert.equal(demo.maxPending(), 1)
})

test('reduced-motion starts static and changing the preference mid-animation cancels the loop', async t => {
  const demo = mountDemo(t, { reducedMotion: true })
  assert.equal(demo.jobs.size, 0)
  assert.equal(demo.find('lai-input').props.value, examples[0].prompt)
  assert.equal(demo.cards().length, 2)
  assert.equal(demo.find('sim-cursor'), undefined)
  await demo.advance(60000)
  assert.equal(demo.jobs.size, 0)
  await demo.reduce(false)
  await demo.advance(300)
  assert(demo.find('sim-cursor'))
  await demo.reduce(true)
  await demo.advance(60000)
  assert.equal(demo.jobs.size, 0)
  assert.equal(demo.find('lai-input').props.value, examples[0].prompt)
  assert.equal(demo.find('sim-cursor'), undefined)
  assert.match(demo.text(demo.find('lai-status')), /AUTO DEMO · AI 작동 예시/)
})

test('hidden page cancels timers and resumes only when both page and parent allow playback', async t => {
  const demo = mountDemo(t, { hidden: true })
  assert.equal(demo.jobs.size, 0)
  await demo.hide(false)
  await demo.advance(300)
  assert.equal(demo.jobs.size, 1)
  await demo.hide(true)
  await demo.advance(20000)
  assert.equal(demo.jobs.size, 0)
  await demo.pause(true)
  await demo.hide(false)
  assert.equal(demo.jobs.size, 0)
  await demo.pause(false)
  assert.equal(demo.jobs.size, 1)
})

test('unmount cancels every animation phase and removes visibility/motion listeners', async t => {
  const typingEnd = 280 + examples[0].prompt.length * 34
  for (const at of [0, 300, typingEnd, typingEnd + 380, typingEnd + 680, typingEnd + 840, typingEnd + 1360]) {
    await t.test(`unmount at ${at}ms`, async sub => {
      const demo = mountDemo(sub)
      await demo.advance(at)
      demo.unmount()
      assert.equal(demo.jobs.size, 0)
      assert.equal(demo.motionListeners.size + demo.visibilityListeners.size, 0)
      await demo.advance(60000)
      assert.equal(demo.jobs.size, 0, 'cancelled promises must not schedule more work')
    })
  }
})
