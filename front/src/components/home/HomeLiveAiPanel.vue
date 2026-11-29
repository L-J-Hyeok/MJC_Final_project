<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { request } from '../../api/client.js'

const props = defineProps({
  user: {
    type: Object,
    default: null,
  },
  catalogProducts: {
    type: Array,
    default: () => [],
  },
  paused: {
    type: Boolean,
    default: false,
  },
})

const PC_SVG_1 =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect x="12" y="6" width="40" height="52" rx="6" fill="#0f172a" stroke="#0096ff" stroke-width="2.5"/><rect x="18" y="12" width="28" height="30" rx="3" fill="#1e293b"/><circle cx="27" cy="23" r="5" stroke="#38bdf8" stroke-width="2"/><circle cx="37" cy="23" r="5" stroke="#34d399" stroke-width="2"/><rect x="20" y="33" width="24" height="5" rx="2" fill="#38bdf8"/></svg>',
  )
const PC_SVG_2 =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect x="12" y="6" width="40" height="52" rx="6" fill="#0f172a" stroke="#34d399" stroke-width="2.5"/><rect x="18" y="12" width="28" height="30" rx="3" fill="#1e293b"/><circle cx="32" cy="24" r="7" stroke="#34d399" stroke-width="2"/><rect x="20" y="34" width="24" height="4" rx="2" fill="#34d399"/></svg>',
  )

const DEMO_SCENARIOS = [
  {
    chip: '🖥️ 150만 게이밍 PC',
    prompt: '150만원 이하 배그 QHD 잘 돌아가는 조립 PC 추천해줘',
    pill: 'PC-FIT · 12대 호환성 검증',
    summary: '150만원 QHD 배그 기준으로는 Ryzen 5 7500F + RTX 5060 Ti 16GB 조합이 가장 쾌적합니다.',
    cards: [
      {
        rank: '1안 · 밸런스 추천',
        name: '7500F + RTX 5060 Ti',
        price: '₩1,460,270',
        spec: 'QHD 높음 144Hz · 12대 통과',
        img: PC_SVG_1,
        to: '/pc',
      },
      {
        rank: '2안 · 예산 절약',
        name: '5600 + RTX 5060',
        price: '₩1,128,400',
        spec: '예산 33만원 절약 견적',
        img: PC_SVG_2,
        to: '/pc',
      },
    ],
  },
  {
    chip: '📱 150만 카메라 폰',
    prompt: '사진 잘 나오고 배터리 오래가는 150만원대 스마트폰 추천해줘',
    pill: '스마트폰 AI 추천',
    summary: '카메라·배터리 최우선 기준으로는 iPhone 16 Pro와 Galaxy S25 Ultra를 가장 먼저 비교해 보세요.',
    cards: [
      {
        rank: '후보 A · 카메라/배터리',
        name: 'iPhone 16 Pro',
        price: '₩1,550,000',
        spec: '48MP 트리플 · A18 Pro',
        img: '/images/official/variants/smartphone/a3102/black-titanium.jpg',
        to: { path: '/compare', query: { category: 'smartphone' } },
      },
      {
        rank: '후보 B · 줌/대화면',
        name: 'Galaxy S25 Ultra',
        price: '₩1,698,400',
        spec: '200MP · 5배 줌 · S펜',
        img: '/images/official/variants/smartphone/sm-s938n/titanium-black.png',
        to: { path: '/compare', query: { category: 'smartphone' } },
      },
    ],
  },
  {
    chip: '💻 노트북·이어폰 조합',
    prompt: '노트북이랑 이어폰 같이 쓰기 좋은 조합 추천해줘',
    pill: '생태계 연동 · AI 추천',
    summary: '이동 작업·통근에는 초경량 무소음 MacBook Air M4와 적응형 ANC 이어폰 조합이 안정적입니다.',
    cards: [
      {
        rank: '노트북 추천',
        name: 'MacBook Air M4',
        price: '₩1,590,000',
        spec: '1.24kg · 15시간 배터리',
        img: '/images/official/variants/laptop/a3240/midnight.png',
        to: { path: '/compare', query: { category: 'laptop' } },
      },
      {
        rank: '이어폰 추천',
        name: 'Galaxy Buds3 Pro',
        price: '₩279,000',
        spec: '24bit Hi-Fi · 적응형 ANC',
        img: '/images/official/variants/earbuds/sm-r530/silver.png',
        to: { path: '/compare', query: { category: 'earbuds' } },
      },
    ],
  },
]

const panelRef = ref(null)
const inputRef = ref(null)
const btnRef = ref(null)

const isAutoDemo = ref(true)
const activeScenarioIdx = ref(0)
const promptText = ref(DEMO_SCENARIOS[0].prompt)
const phase = ref('answer') // 'typing' | 'thinking' | 'answer'
const btnPrimed = ref(false)
const btnPressed = ref(false)
const cursorVisible = ref(false)
const cursorClicking = ref(false)
const cursorPos = ref({ x: 80, y: 80 })

const liveLoading = ref(false)
const liveError = ref('')
const livePcBuilds = ref([])

let timerIds = []
let loopToken = 0

function clearTimers() {
  for (const id of timerIds) clearTimeout(id)
  timerIds = []
}

function sleep(ms) {
  return new Promise((resolve) => {
    const id = setTimeout(resolve, ms)
    timerIds.push(id)
  })
}

function formatKrw(n) {
  const num = Number(n)
  if (!Number.isFinite(num) || num <= 0) return '가격 확인 중'
  return `₩${Math.round(num).toLocaleString('ko-KR')}`
}

function moveCursorTo(el, xRatio = 0.5, yRatio = 0.5) {
  const p = panelRef.value
  if (!p || !el) return
  const pr = p.getBoundingClientRect()
  const er = el.getBoundingClientRect()
  cursorPos.value = {
    x: Math.max(12, er.left - pr.left + er.width * xRatio),
    y: Math.max(12, er.top - pr.top + er.height * yRatio),
  }
}

async function runAutoDemo(startIdx = 0) {
  if (typeof window === 'undefined') return
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduceMotion) {
    isAutoDemo.value = false
    phase.value = 'answer'
    return
  }

  clearTimers()
  const myToken = ++loopToken
  isAutoDemo.value = true
  let idx = startIdx

  while (isAutoDemo.value && !props.paused && myToken === loopToken) {
    const sc = DEMO_SCENARIOS[idx]
    activeScenarioIdx.value = idx
    livePcBuilds.value = []
    liveError.value = ''

    // 1. Auto type natural language query
    promptText.value = ''
    phase.value = 'thinking'
    moveCursorTo(inputRef.value, 0.25, 0.55)
    cursorVisible.value = true

    await sleep(280)
    if (!isAutoDemo.value || props.paused || myToken !== loopToken) break

    for (let i = 1; i <= sc.prompt.length; i++) {
      if (!isAutoDemo.value || props.paused || myToken !== loopToken) break
      promptText.value = sc.prompt.slice(0, i)
      await sleep(34)
    }
    if (!isAutoDemo.value || props.paused || myToken !== loopToken) break

    // 2. Move cursor to submit button, grow button, click
    moveCursorTo(btnRef.value, 0.52, 0.56)
    await sleep(380)
    if (!isAutoDemo.value || props.paused || myToken !== loopToken) break

    btnPrimed.value = true
    await sleep(300)
    if (!isAutoDemo.value || props.paused || myToken !== loopToken) break

    cursorClicking.value = true
    btnPrimed.value = false
    btnPressed.value = true
    await sleep(160)
    cursorClicking.value = false
    btnPressed.value = false
    cursorVisible.value = false

    // 3. Brief AI thinking -> reveal answer with real product images
    phase.value = 'thinking'
    await sleep(520)
    if (!isAutoDemo.value || props.paused || myToken !== loopToken) break

    phase.value = 'answer'
    await sleep(3600)
    idx = (idx + 1) % DEMO_SCENARIOS.length
  }
}

function stopAutoDemo() {
  isAutoDemo.value = false
  loopToken += 1
  clearTimers()
  btnPrimed.value = false
  btnPressed.value = false
  cursorVisible.value = false
  cursorClicking.value = false
}

const currentScenario = computed(() => DEMO_SCENARIOS[activeScenarioIdx.value] ?? DEMO_SCENARIOS[0])

const displayCards = computed(() => {
  if (livePcBuilds.value.length) {
    return livePcBuilds.value.slice(0, 2).map((b, idx) => ({
      rank: b.label || b.title || `실시간 견적 ${idx + 1}안`,
      name: `${b.parts?.cpu?.name || 'CPU'} · ${b.parts?.gpu?.name || 'GPU'}`,
      price: formatKrw(b.total_reference_krw ?? b.total_price_krw),
      spec: '12대 호환성 검증 통과 · 다나와 참고가',
      img: idx === 0 ? PC_SVG_1 : PC_SVG_2,
      to: '/pc',
    }))
  }

  // Resolve matching live catalog thumbnails for smartphone/laptop/earbuds if loaded
  return currentScenario.value.cards.map((c) => {
    const matched = props.catalogProducts.find(
      (p) =>
        p?.thumbnailUrl &&
        String(p.name || '').toLowerCase().includes(String(c.name).toLowerCase().split(' ')[0]),
    )
    return {
      ...c,
      img: matched?.thumbnailUrl || c.img,
    }
  })
})

async function handleManualSubmit() {
  stopAutoDemo()
  const q = promptText.value.trim()
  if (!q || liveLoading.value) return
  liveError.value = ''
  livePcBuilds.value = []

  const isPcQuery = q.includes('PC') || q.includes('pc') || q.includes('배그') || q.includes('조립') || q.includes('그래픽')
  if (isPcQuery) {
    activeScenarioIdx.value = 0
    liveLoading.value = true
    phase.value = 'thinking'
    try {
      const res = await request('/api/pc/builds/recommend', {
        method: 'POST',
        body: { prompt: q, defer_ai_report: true },
      })
      if (Array.isArray(res?.data?.builds) && res.data.builds.length) {
        livePcBuilds.value = res.data.builds.slice(0, 2)
      }
    } catch (err) {
      liveError.value = err?.message || '잠시 후 다시 시도해 주세요.'
    } finally {
      liveLoading.value = false
      phase.value = 'answer'
    }
    return
  }

  activeScenarioIdx.value = q.includes('노트북') || q.includes('이어폰') ? 2 : 1
  phase.value = 'thinking'
  await sleep(320)
  phase.value = 'answer'
}

function selectChip(idx) {
  stopAutoDemo()
  activeScenarioIdx.value = idx
  promptText.value = DEMO_SCENARIOS[idx].prompt
  livePcBuilds.value = []
  liveError.value = ''
  phase.value = 'answer'
}

watch(
  () => props.paused,
  (isPaused) => {
    if (isPaused) {
      clearTimers()
      cursorVisible.value = false
    } else if (isAutoDemo.value) {
      runAutoDemo(activeScenarioIdx.value)
    }
  },
)

onMounted(() => {
  if (!props.paused) {
    runAutoDemo(0)
  }
})

onBeforeUnmount(() => {
  loopToken += 1
  clearTimers()
})
</script>

<template>
  <div id="aiPanel" ref="panelRef" class="glass live-ai-panel">
    <!-- Simulated Pointer Cursor -->
    <svg
      v-if="cursorVisible"
      class="sim-cursor"
      :class="{ clicking: cursorClicking }"
      :style="{ left: `${cursorPos.x}px`, top: `${cursorPos.y}px` }"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 2L20 12.5L12.5 14.5L9.5 21.5L4 2Z"
        fill="#ffffff"
        stroke="#0f172a"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
    </svg>

    <div class="lai-head">
      <span class="lai-status" :class="{ paused: !isAutoDemo }">
        <i class="lai-dot" />
        {{ isAutoDemo ? 'AUTO DEMO · AI 작동 예시' : '실시간 조건 입력 모드' }}
      </span>
      <button
        v-if="!isAutoDemo"
        type="button"
        class="lai-replay-btn"
        @click="runAutoDemo(0)"
      >
        ↻ 데모 다시 재생
      </button>
    </div>

    <form class="lai-form" @submit.prevent="handleManualSubmit">
      <input
        ref="inputRef"
        v-model="promptText"
        type="text"
        class="lai-input"
        :class="{ 'is-typing': isAutoDemo && phase === 'thinking' }"
        placeholder="예: 150만원 이하 배그 QHD PC / 사진 잘 나오는 폰"
        aria-label="AI 자연어 조건 입력"
        @focus="stopAutoDemo"
      />
      <button
        ref="btnRef"
        type="submit"
        class="lai-submit"
        :class="{ 'is-primed': btnPrimed, 'is-pressed': btnPressed }"
        :disabled="liveLoading"
      >
        {{ liveLoading ? '분석 중…' : 'AI 답변' }}
      </button>
    </form>

    <div class="lai-chips">
      <button
        v-for="(sc, idx) in DEMO_SCENARIOS"
        :key="sc.chip"
        type="button"
        class="lai-chip"
        :class="{ on: activeScenarioIdx === idx }"
        @click="selectChip(idx)"
      >
        {{ sc.chip }}
      </button>
    </div>

    <p v-if="liveError" class="lai-error" role="alert">{{ liveError }}</p>

    <div class="lai-reply">
      <div v-if="phase === 'thinking'" class="lai-thinking">
        <div class="lai-dots"><span /><span /><span /></div>
        <span>AI가 조건을 해석하고 최적 후보를 찾는 중…</span>
      </div>

      <div v-else class="lai-answer">
        <span class="lai-pill">
          {{ livePcBuilds.length ? '실시간 PC-FIT AI · 12대 호환성 통과' : currentScenario.pill }}
        </span>
        <p class="lai-summary">{{ currentScenario.summary }}</p>

        <div class="lai-cards">
          <router-link
            v-for="c in displayCards"
            :key="c.name"
            :to="c.to"
            class="lai-card"
          >
            <div class="lai-thumb">
              <img :src="c.img" :alt="c.name" loading="lazy" decoding="async" />
            </div>
            <div class="lai-card-body">
              <span class="lai-card-rank">{{ c.rank }}</span>
              <strong class="lai-card-name">{{ c.name }}</strong>
              <span class="lai-card-price">{{ c.price }}</span>
              <span class="lai-card-spec">{{ c.spec }}</span>
            </div>
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.live-ai-panel {
  position: relative;
  padding: clamp(18px, 2.2vw, 24px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
}

.sim-cursor {
  position: absolute;
  z-index: 25;
  pointer-events: none;
  width: 22px;
  height: 22px;
  transition: left 0.45s cubic-bezier(0.22, 1, 0.36, 1), top 0.45s cubic-bezier(0.22, 1, 0.36, 1), transform 0.14s;
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.45));
}

.sim-cursor.clicking {
  transform: scale(0.82);
}

.lai-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.lai-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: 700 11px var(--font-mono);
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.14));
  color: var(--sem-ok-ink, #34d399);
}

.lai-status.paused {
  background: var(--fill, rgba(255, 255, 255, 0.06));
  color: var(--mute, #94a3b8);
}

.lai-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.lai-replay-btn {
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.24));
  background: var(--fill, rgba(255, 255, 255, 0.05));
  color: var(--text2, #cbd5e1);
  font: 700 11.5px var(--font-sans);
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
}

.lai-form {
  display: flex;
  gap: 8px;
}

.lai-input {
  flex: 1;
  min-width: 0;
  height: 46px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1.5px solid var(--line2, rgba(148, 163, 184, 0.24));
  background: var(--card-inner, rgba(15, 25, 48, 0.65));
  color: var(--text, #f8fafc);
  font: 500 13.5px var(--font-sans);
  transition: border-color 0.2s, box-shadow 0.2s;
}

.lai-input.is-typing,
.lai-input:focus {
  outline: none;
  border-color: var(--acc2, #38bdf8);
  box-shadow: 0 0 0 3px var(--a15, rgba(56, 189, 248, 0.14));
}

.lai-submit {
  height: 46px;
  padding: 0 18px;
  border: 0;
  border-radius: 12px;
  background: var(--acc, #0096ff);
  color: #ffffff;
  font: 700 13.5px var(--font-sans);
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.22s;
}

.lai-submit.is-primed {
  transform: scale(1.09);
  box-shadow: 0 0 0 4px var(--a25, rgba(56, 189, 248, 0.28)), 0 10px 24px var(--a40, rgba(0, 150, 255, 0.36));
}

.lai-submit.is-pressed {
  transform: scale(0.95);
}

.lai-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.lai-chip {
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.22));
  background: var(--fill, rgba(255, 255, 255, 0.04));
  color: var(--text2, #cbd5e1);
  font: 600 12px var(--font-sans);
  padding: 6px 11px;
  border-radius: 999px;
  cursor: pointer;
  transition: border-color 0.16s, background 0.16s, color 0.16s;
}

.lai-chip:hover,
.lai-chip.on {
  border-color: var(--acc2, #38bdf8);
  background: var(--a15, rgba(0, 150, 255, 0.14));
  color: var(--acc2, #38bdf8);
}

.lai-error {
  font: 600 12.5px var(--font-sans);
  color: var(--sem-err-ink, #f87171);
  background: var(--sem-err-bg, rgba(239, 68, 68, 0.12));
  padding: 8px 12px;
  border-radius: 10px;
}

.lai-reply {
  padding: 15px;
  border-radius: 15px;
  background: var(--card-inner, rgba(15, 25, 48, 0.55));
  border: 1px solid var(--line, rgba(148, 163, 184, 0.14));
  min-height: 176px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.lai-thinking {
  display: flex;
  align-items: center;
  gap: 10px;
  font: 600 13px var(--font-sans);
  color: var(--acc2, #38bdf8);
}

.lai-dots span {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--acc2, #38bdf8);
  margin-right: 4px;
  animation: laiBounce 0.9s infinite ease-in-out;
}
.lai-dots span:nth-child(2) { animation-delay: 0.15s; }
.lai-dots span:nth-child(3) { animation-delay: 0.3s; }

@keyframes laiBounce {
  0%, 80%, 100% { transform: translateY(0); opacity: 0.4; }
  40% { transform: translateY(-5px); opacity: 1; }
}

.lai-pill {
  display: inline-block;
  font: 700 11px var(--font-mono);
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.14));
  color: var(--sem-ok-ink, #34d399);
  margin-bottom: 7px;
}

.lai-summary {
  margin: 0;
  font: 500 13.5px/1.6 var(--font-sans);
  color: var(--text2, #cbd5e1);
}

.lai-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.lai-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 11px;
  border-radius: 13px;
  text-decoration: none;
  background: var(--card, rgba(10, 18, 36, 0.85));
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.2));
  transition: border-color 0.18s, transform 0.18s;
}

.lai-card:hover {
  border-color: var(--acc2, #38bdf8);
  transform: translateY(-1px);
}

.lai-thumb {
  width: 52px;
  height: 52px;
  border-radius: 10px;
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px;
  flex-shrink: 0;
  overflow: hidden;
}

.lai-thumb img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.lai-card-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lai-card-rank {
  font: 700 10.5px var(--font-mono);
  color: var(--acc2, #38bdf8);
}

.lai-card-name {
  font: 700 13.5px var(--font-sans);
  color: var(--text, #f8fafc);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lai-card-price {
  font: 700 12px var(--font-mono);
  color: var(--sem-ok-ink, #34d399);
}

.lai-card-spec {
  font: 500 11px var(--font-sans);
  color: var(--mute, #94a3b8);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 640px) {
  .lai-cards {
    grid-template-columns: 1fr;
  }
}
</style>
