<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  wheelImpulse: {
    type: Number,
    default: 0,
  },
  totalCount: {
    type: Number,
    default: 183,
  },
  pcTotalCount: {
    type: Number,
    default: 358,
  },
})

const trackRef = ref(null)
const paused = ref(false)

const notices = [
  { tag: '공지', tone: 'accent', text: '다나와 24시간 자동 시세 동기화 가동 · 최신 실측 최저가 반영', to: '/products' },
  { tag: 'PC-FIT', tone: 'blue', text: '조립 PC 맞춤 견적 · 12대 호환성 자동 검증 & 다나와 실측 연동', to: '/pc' },
  { tag: '비교', tone: 'mint', text: '6개 제품군 공식 스튜디오 이미지 · 개인화 ON/OFF & AI 리포트 지원', to: '/compare' },
  { tag: 'AI', tone: 'blue', text: '보유 기기 기반 KEEP / REPLACE / DEFER 업그레이드 정직 판정', to: '/upgrade' },
]

let rafId = 0
let offset = 0
let halfWidth = 0
let baseSpeed = 0.55
let boost = 0
let direction = -1
let lastScrollY = 0
let lastScrollTime = 0
let reducedMotion = false
let resizeObserver = null

function measureHalfWidth() {
  const el = trackRef.value
  if (!el) return
  const next = el.scrollWidth / 2
  if (next > 0) halfWidth = next
}

function onScroll() {
  if (typeof window === 'undefined' || reducedMotion) return
  const now = performance.now()
  const dy = window.scrollY - lastScrollY
  const dt = Math.max(16, now - lastScrollTime)
  if (Math.abs(dy) > 0.5) {
    direction = dy > 0 ? -1 : 1
    boost = Math.min(8, Math.abs(dy / dt) * 4.0)
  }
  lastScrollY = window.scrollY
  lastScrollTime = now
}

watch(
  () => props.wheelImpulse,
  (val) => {
    if (!val || reducedMotion) return
    direction = val > 0 ? -1 : 1
    boost = Math.min(8.5, Math.max(boost, 3.8))
  },
)

function tick() {
  if (paused.value || reducedMotion || (typeof document !== 'undefined' && document.hidden)) {
    rafId = 0
    return
  }
  const el = trackRef.value
  if (el) {
    if (halfWidth <= 0) measureHalfWidth()
    if (halfWidth > 0) {
      offset += direction * (baseSpeed + boost)
      if (offset <= -halfWidth) offset += halfWidth
      if (offset >= 0) offset -= halfWidth
      el.style.transform = `translate3d(${offset}px, 0, 0)`
      boost *= 0.92
      if (boost < 0.01) boost = 0
    }
  }
  rafId = requestAnimationFrame(tick)
}

function onVisibilityChange() {
  if (typeof document === 'undefined') return
  if (document.hidden) {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  } else if (!paused.value && !reducedMotion && !rafId) {
    rafId = requestAnimationFrame(tick)
  }
}

function setPaused(val) {
  paused.value = val
  if (!val && !reducedMotion && !rafId && typeof window !== 'undefined') {
    rafId = requestAnimationFrame(tick)
  }
}

onMounted(() => {
  if (typeof window === 'undefined') return
  reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  lastScrollY = window.scrollY
  lastScrollTime = performance.now()
  measureHalfWidth()
  if (typeof ResizeObserver === 'function' && trackRef.value) {
    resizeObserver = new ResizeObserver(measureHalfWidth)
    resizeObserver.observe(trackRef.value)
  }
  window.addEventListener('resize', measureHalfWidth, { passive: true })
  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (!reducedMotion) {
    rafId = requestAnimationFrame(tick)
  }
})

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId)
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', measureHalfWidth)
    window.removeEventListener('scroll', onScroll)
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
})
</script>

<template>
  <aside
    class="notice-ticker"
    aria-label="서비스 주요 공지사항"
    @mouseenter="setPaused(true)"
    @mouseleave="setPaused(false)"
    @focusin="setPaused(true)"
    @focusout="setPaused(false)"
  >
    <div class="notice-viewport">
      <div ref="trackRef" class="notice-track">
        <template v-for="rep in 4" :key="rep">
          <router-link
            v-for="(item, idx) in notices"
            :key="`${rep}-${idx}`"
            :to="item.to"
            class="notice-item"
          >
            <span class="notice-badge" :class="`tone-${item.tone}`">{{ item.tag }}</span>
            <span class="notice-text">{{ item.text }}</span>
            <span class="notice-sep" aria-hidden="true">·</span>
          </router-link>
        </template>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.notice-ticker {
  position: fixed;
  top: 65px;
  left: 0;
  right: 0;
  height: 36px;
  z-index: 42;
  background: var(--header-bg, rgba(3, 8, 18, 0.92));
  border-bottom: 1px solid var(--line, rgba(148, 163, 184, 0.14));
  display: flex;
  align-items: center;
  overflow: hidden;
}

.notice-viewport {
  width: 100%;
  overflow: hidden;
  mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent);
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent);
}

.notice-track {
  display: flex;
  align-items: center;
  gap: 14px;
  width: max-content;
  will-change: transform;
}

.notice-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  text-decoration: none;
  color: var(--text2, #cbd5e1);
  font: 600 12.5px var(--font-sans);
  white-space: nowrap;
  padding: 4px 2px;
  transition: color 0.18s ease;
}

.notice-item:hover,
.notice-item:focus-visible {
  color: var(--acc2, #38bdf8);
  outline: none;
}

.notice-badge {
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  letter-spacing: -0.01em;
}

.notice-badge.tone-accent {
  background: var(--acc3-soft, rgba(249, 115, 22, 0.14));
  color: var(--acc3-ink, #fb923c);
  border: 1px solid var(--acc3-border, rgba(251, 146, 60, 0.36));
}

.notice-badge.tone-mint {
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.15));
  color: var(--sem-ok-ink, #34d399);
  border: 1px solid rgba(16, 185, 129, 0.32);
}

.notice-badge.tone-blue {
  background: var(--a15, rgba(0, 150, 255, 0.15));
  color: var(--acc2, #38bdf8);
  border: 1px solid var(--a40, rgba(0, 150, 255, 0.35));
}

.notice-sep {
  margin-left: 6px;
  color: var(--dim, #64748b);
}

@media (max-width: 900px) {
  .notice-ticker {
    height: 32px;
  }
  .notice-item {
    font-size: 12px;
  }
}
</style>
