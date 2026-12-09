<script>
let nextChartSeq = 0
</script>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { request } from '../../api/client.js'
import { createSmartphoneApi } from '../../api/smartphones.js'
import { createCatalogApi } from '../../api/catalog.js'

const props = defineProps({
  category: { type: String, default: 'smartphone' },
  variantId: { type: [String, Number], default: null },
  modelId: { type: [String, Number], default: null },
  skuId: { type: [String, Number], default: null },
  launchPriceKrw: { type: [Number, String], default: null },
  danawaUrl: { type: String, default: null },
  defaultOpen: { type: Boolean, default: false },
  alwaysOpen: { type: Boolean, default: false }
})

const RANGES = [
  { key: '1m', label: '1개월' },
  { key: '3m', label: '3개월' },
  { key: '6m', label: '6개월' },
  { key: '12m', label: '12개월' },
  { key: '24m', label: '24개월' }
]

const phoneApi = createSmartphoneApi(request)
const catalogApi = createCatalogApi(request)

const gradId = `ptArea-${++nextChartSeq}`
const isOpen = ref(props.defaultOpen || props.alwaysOpen)
const activeRange = ref('1m')
const loading = ref(false)
const errorMsg = ref('')
const payload = ref(null)
const hoverIndex = ref(null)
const showHelp = ref(false)
const cache = new Map()
let abortCtrl = null

const hasTarget = computed(() => {
  if (props.category === 'smartphone') return Boolean(props.variantId)
  return Boolean(props.modelId)
})

const cacheKey = computed(() => {
  const idPart = props.category === 'smartphone'
    ? String(props.variantId || '')
    : `${props.modelId || ''}:${props.skuId || ''}`
  return `${props.category}|${idPart}|${activeRange.value}`
})

async function fetchTrend() {
  if (abortCtrl) abortCtrl.abort()
  abortCtrl = null
  payload.value = null
  hoverIndex.value = null
  loading.value = false
  if (!isOpen.value || !hasTarget.value || typeof fetch === 'undefined') return

  const key = cacheKey.value
  if (cache.has(key)) {
    loading.value = false
    errorMsg.value = ''
    payload.value = cache.get(key)
    return
  }

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  abortCtrl = ctrl
  loading.value = true
  errorMsg.value = ''
  hoverIndex.value = null

  try {
    const res = props.category === 'smartphone'
      ? await phoneApi.priceHistory(props.variantId, activeRange.value, ctrl?.signal)
      : await catalogApi.priceHistory(
        props.category,
        props.modelId,
        { range: activeRange.value, skuId: props.skuId },
        ctrl?.signal
      )
    if (abortCtrl !== ctrl || ctrl?.signal?.aborted) return
    const data = res?.data || null
    if (data) cache.set(key, data)
    payload.value = data
  } catch (err) {
    if (err?.name !== 'AbortError' && abortCtrl === ctrl) {
      errorMsg.value = '가격 추이 데이터를 불러오지 못했습니다.'
    }
  } finally {
    if (abortCtrl === ctrl) {
      abortCtrl = null
      loading.value = false
    }
  }
}

function toggleOpen() {
  isOpen.value = !isOpen.value
  if (isOpen.value) fetchTrend()
}

function selectRange(rangeKey) {
  if (activeRange.value === rangeKey && payload.value) return
  activeRange.value = rangeKey
  hoverIndex.value = null
  if (isOpen.value) fetchTrend()
}

watch(
  () => [props.category, props.variantId, props.modelId, props.skuId],
  () => {
    hoverIndex.value = null
    fetchTrend()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (abortCtrl) abortCtrl.abort()
})

const effectiveLaunchKrw = computed(() => {
  const raw = payload.value?.launch_price_krw ?? props.launchPriceKrw
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
})

const rawPoints = computed(() => Array.isArray(payload.value?.points) ? payload.value.points : [])

// Plot collected daily points; if only 1 snapshot exists and launch price is known, anchor baseline from launch price
const chartPoints = computed(() => {
  const pts = rawPoints.value
  if (pts.length >= 2) return pts
  if (pts.length === 1 && effectiveLaunchKrw.value) {
    const startLabel = payload.value?.released_on || '출시가'
    return [
      { date: startLabel, price_krw: effectiveLaunchKrw.value, isBaseline: true },
      { date: pts[0].date, price_krw: pts[0].price_krw }
    ]
  }
  return pts
})

const isBaselineOnly = computed(() => rawPoints.value.length === 1 && chartPoints.value.length === 2)

function smoothCurvePath(coords) {
  if (!coords.length) return ''
  if (coords.length === 1) return `M${coords[0].x},${coords[0].y}`
  let d = `M${coords[0].x},${coords[0].y}`
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i]
    const p1 = coords[i + 1]
    const cx = Number(((p0.x + p1.x) / 2).toFixed(1))
    d += ` C${cx},${p0.y} ${cx},${p1.y} ${p1.x},${p1.y}`
  }
  return d
}

const svgMetrics = computed(() => {
  const pts = chartPoints.value
  const W = 340
  const H = 108
  const padL = 6
  const padR = 6
  const padT = 12
  const padB = 10
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const vals = pts.map(p => Number(p.price_krw)).filter(n => Number.isFinite(n) && n > 0)
  if (!vals.length) return { W, H, padL, padR, padT, padB, plotH, coords: [], linePath: '', areaPath: '' }

  const rawMin = Math.min(...vals)
  const rawMax = Math.max(...vals)
  const spread = Math.max(rawMax - rawMin, Math.round(rawMax * 0.08), 10000)
  const minV = Math.max(0, rawMin - spread * 0.22)
  const maxV = rawMax + spread * 0.14
  const denom = Math.max(1, maxV - minV)

  const coords = pts.map((p, idx) => {
    const x = pts.length === 1
      ? padL + plotW / 2
      : Number((padL + (plotW * idx) / (pts.length - 1)).toFixed(1))
    const y = Number((padT + plotH * (1 - (Number(p.price_krw) - minV) / denom)).toFixed(1))
    return { ...p, x, y, idx }
  })

  const linePath = smoothCurvePath(coords)
  const bottomY = padT + plotH
  const areaPath = coords.length >= 2
    ? `${linePath} L${coords[coords.length - 1].x},${bottomY} L${coords[0].x},${bottomY} Z`
    : ''

  return { W, H, padL, padR, padT, padB, plotH, coords, linePath, areaPath }
})

const axisTicks = computed(() => {
  const pts = chartPoints.value
  if (!pts.length) return []
  if (pts.length === 1) return [formatAxisDate(pts[0].date)]
  if (pts.length === 2) return [formatAxisDate(pts[0].date), '현재']
  const mid1 = pts[Math.floor((pts.length - 1) / 3)]
  const mid2 = pts[Math.floor(((pts.length - 1) * 2) / 3)]
  return [
    formatAxisDate(pts[0].date),
    formatAxisDate(mid1.date),
    formatAxisDate(mid2.date),
    '현재'
  ]
})

const activePoint = computed(() => {
  const coords = svgMetrics.value.coords
  if (!coords.length) return null
  if (hoverIndex.value != null && coords[hoverIndex.value]) return coords[hoverIndex.value]
  return coords[coords.length - 1]
})

function onPointerMove(e) {
  const coords = svgMetrics.value.coords
  if (!coords.length || !e.currentTarget) return
  const rect = e.currentTarget.getBoundingClientRect()
  if (!rect.width) return
  const svgX = ((e.clientX - rect.left) / rect.width) * svgMetrics.value.W
  let bestIdx = 0
  let bestDist = Infinity
  for (let i = 0; i < coords.length; i++) {
    const d = Math.abs(coords[i].x - svgX)
    if (d < bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  hoverIndex.value = bestIdx
}

function formatKrw(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '정보 없음'
  return `${Math.round(Number(value)).toLocaleString('ko-KR')}원`
}

function formatAxisDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(isoDate)) {
    return `${isoDate.slice(2, 4)}.${isoDate.slice(5, 7)}.${isoDate.slice(8, 10)}`
  }
  return isoDate
}
</script>

<template>
  <div v-if="hasTarget" class="ptrend">
    <button
      v-if="!alwaysOpen"
      type="button"
      class="ptrend__toggle"
      :aria-expanded="isOpen ? 'true' : 'false'"
      @click="toggleOpen"
    >
      <span>최저가 추이</span>
      <span class="ptrend__caret">{{ isOpen ? '▲' : '▼' }}</span>
    </button>

    <div v-if="isOpen" class="ptrend__card">
      <div class="ptrend__top">
        <div class="ptrend__title-wrap">
          <strong class="ptrend__title">최저가 추이</strong>
          <button
            type="button"
            class="ptrend__help-btn"
            aria-label="가격 추이 안내"
            @click="showHelp = !showHelp"
          >?</button>
        </div>

        <a
          v-if="danawaUrl"
          :href="danawaUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="ptrend__ext-link"
        >
          다나와 보기 ↗
        </a>
      </div>

      <p v-if="showHelp" class="ptrend__help-note">
        수집 시점 참고 가격과 공식 출고가 기준 추이입니다. 일별 스냅샷이 쌓일수록 곡선이 세밀해집니다.
      </p>

      <div class="ptrend__subline">
        <span v-if="effectiveLaunchKrw">출시가 {{ formatKrw(effectiveLaunchKrw) }}</span>
        <span v-else-if="activePoint">수집가 {{ formatKrw(activePoint.price_krw) }}</span>
        <span v-if="hoverIndex !== null && activePoint" class="ptrend__hover-val">
          {{ formatAxisDate(activePoint.date) }} · <b>{{ formatKrw(activePoint.price_krw) }}</b>
        </span>
      </div>

      <p v-if="loading" class="ptrend__state" role="status">추이 데이터를 불러오는 중...</p>
      <div v-else-if="errorMsg" class="ptrend__state ptrend__state--err" role="alert">{{ errorMsg }} <button type="button" class="ptrend__retry" @click="fetchTrend">다시 불러오기</button></div>

      <template v-else-if="payload">
        <div v-if="chartPoints.length >= 2" class="ptrend__plot">
          <svg
            class="ptrend__svg"
            :viewBox="`0 0 ${svgMetrics.W} ${svgMetrics.H}`"
            role="img"
            :aria-label="`${activeRange} 최저가 추이`"
            @mousemove="onPointerMove"
            @mouseleave="hoverIndex = null"
          >
            <defs>
              <linearGradient :id="gradId" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="currentColor" stop-opacity="0.16" />
                <stop offset="100%" stop-color="currentColor" stop-opacity="0.01" />
              </linearGradient>
            </defs>

            <path :d="svgMetrics.areaPath" :fill="`url(#${gradId})`" />
            <path :d="svgMetrics.linePath" class="ptrend__curve" />

            <line
              v-if="hoverIndex !== null && activePoint"
              :x1="activePoint.x"
              :y1="svgMetrics.padT"
              :x2="activePoint.x"
              :y2="svgMetrics.padT + svgMetrics.plotH"
              class="ptrend__guide"
            />
            <circle
              v-if="hoverIndex !== null && activePoint"
              :cx="activePoint.x"
              :cy="activePoint.y"
              r="4"
              class="ptrend__active-dot"
            />
          </svg>

          <div class="ptrend__xaxis">
            <span v-for="(lbl, idx) in axisTicks" :key="`${idx}-${lbl}`">{{ lbl }}</span>
          </div>
          <small v-if="isBaselineOnly" class="ptrend__baseline-hint">
            출시가 기준 · 수집 1일 ({{ formatKrw(rawPoints[0]?.price_krw) }})
          </small>
        </div>

        <div v-else class="ptrend__empty">
          <strong v-if="rawPoints.length === 1">{{ formatKrw(rawPoints[0].price_krw) }}</strong>
          <span>{{ rawPoints.length ? `${formatAxisDate(rawPoints[0].date)} 수집 1건 (시계열 축적 중)` : '아직 수집된 가격 추이가 없습니다.' }}</span>
        </div>
      </template>

      <p v-else class="ptrend__state">아직 수집된 가격 추이가 없습니다.</p>

      <div class="ptrend__ranges" role="tablist" aria-label="기간 선택">
        <button
          v-for="r in RANGES"
          :key="r.key"
          type="button"
          role="tab"
          :aria-selected="activeRange === r.key"
          :class="['ptrend__range-pill', { 'is-active': activeRange === r.key }]"
          @click="selectRange(r.key)"
        >
          {{ r.label }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ptrend {
  width: 100%;
  margin-top: 8px;
}

.ptrend__toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 11px;
  border-radius: 8px;
  border: 1px solid var(--line, #e5e7eb);
  background: var(--fill, #f5f6f8);
  color: var(--text2, #374151);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.ptrend--comparison .ptrend__toggle {
  width: min(100%, 150px);
  margin-inline: auto;
}

.ptrend__toggle:hover {
  border-color: var(--acc, #1d6ef5);
  color: var(--acc, #1d6ef5);
}

.ptrend__caret {
  font-size: 10px;
  opacity: 0.7;
}

.ptrend__card {
  margin-top: 8px;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--line, #e5e7eb);
  background: var(--card-inner, #ffffff);
  text-align: left;
}

.ptrend__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ptrend__title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ptrend__title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text, #111827);
}

.ptrend__help-btn {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid var(--line2, #cbd5e1);
  background: transparent;
  color: var(--mute, #6b7280);
  font-size: 11px;
  font-weight: 700;
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}

.ptrend__ext-link {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--acc2, #1d6ef5);
  text-decoration: none;
}

.ptrend__ext-link:hover {
  text-decoration: underline;
}

.ptrend__help-note {
  margin: 6px 0 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--mute, #6b7280);
}

.ptrend__subline {
  margin-top: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text2, #4b5563);
}

.ptrend__hover-val {
  color: var(--acc2, #1d6ef5);
  font-variant-numeric: tabular-nums;
}

.ptrend__plot {
  margin-top: 8px;
}

.ptrend__svg {
  width: 100%;
  height: auto;
  display: block;
  color: var(--acc, #1d6ef5);
  cursor: crosshair;
}

.ptrend__curve {
  fill: none;
  stroke: var(--acc, #1d6ef5);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ptrend__guide {
  stroke: var(--line2, #cbd5e1);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.ptrend__active-dot {
  fill: var(--acc, #1d6ef5);
  stroke: #ffffff;
  stroke-width: 2;
}

.ptrend__xaxis {
  margin-top: 4px;
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--mute, #6b7280);
  font-variant-numeric: tabular-nums;
}

.ptrend__baseline-hint {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--mute, #6b7280);
}

.ptrend__empty {
  margin: 12px 0;
  padding: 12px;
  border-radius: 8px;
  background: var(--fill, #f5f6f8);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12.5px;
  color: var(--mute, #6b7280);
}

.ptrend__empty strong {
  font-size: 15px;
  color: var(--text, #111827);
}

.ptrend__retry{min-height:44px;padding:8px 12px;border:1px solid var(--line2);border-radius:8px;background:var(--surface-white);color:var(--text);cursor:pointer}

.ptrend__ranges {
  margin-top: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.ptrend__range-pill {
  border: 1.5px solid transparent;
  background: transparent;
  color: var(--mute, #6b7280);
  font-size: 12.5px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
  cursor: pointer;
}

.ptrend__range-pill:hover {
  color: var(--text, #111827);
}

.ptrend__range-pill.is-active {
  border-color: var(--acc, #1d6ef5);
  color: var(--acc, #1d6ef5);
  font-weight: 650;
}

.ptrend__state {
  margin: 12px 0;
  font-size: 12.5px;
  color: var(--mute, #6b7280);
}

.ptrend__state--err {
  color: var(--sem-err-ink, #dc2626);
}
</style>
