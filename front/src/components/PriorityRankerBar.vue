<template>
  <section
    v-if="visible"
    :class="['priority-ranker-card', { 'is-compact': compact, 'is-open': isOpen, 'is-dirty': isDirty }]"
    role="region"
    aria-label="우선순위 순서 조정"
  >
    <div class="priority-ranker-head">
      <div class="priority-head-left">
        <div class="priority-title-line">
          <span class="priority-pill-badge">핵심 우선순위</span>
          <h3 class="priority-heading">
            {{ priorityMode === 'equal' ? '모든 조건을 비슷하게 반영해요' : '가장 중요한 조건부터 1 · 2 · 3순위를 정해보세요' }}
          </h3>
        </div>
        <div class="priority-summary-pills" aria-label="현재 적용된 우선순위 순서">
          <template v-for="(key, idx) in localPriorities" :key="key">
            <span
              :class="[
                'summary-rank-chip',
                priorityMode === 'equal' ? 'is-equal' : (idx === 0 ? 'is-first' : idx === 1 ? 'is-second' : 'is-rest')
              ]"
            >
              <em class="summary-rank-num">{{ priorityMode === 'equal' ? '동등' : `${idx + 1}순위` }}</em>
              <strong>{{ labelFor(key) }}</strong>
            </span>
            <span v-if="idx < localPriorities.length - 1" class="summary-sep" aria-hidden="true">
              {{ priorityMode === 'equal' ? '=' : '›' }}
            </span>
          </template>
        </div>
      </div>

      <div class="priority-head-actions">
        <button
          type="button"
          :class="['priority-toggle-btn', { 'is-expanded': isOpen }]"
          :aria-expanded="String(isOpen)"
          :disabled="disabled"
          @click="isOpen = !isOpen"
        >
          {{ isOpen ? '순서 설정 접기 ▲' : '우선순위 순서 바꾸기 ▼' }}
        </button>
      </div>
    </div>

    <div v-show="isOpen" class="priority-ranker-body">
      <div class="priority-mode-row" role="group" aria-label="우선순위 반영 방식">
        <button
          type="button"
          :class="['mode-seg-btn', { active: priorityMode !== 'equal' }]"
          :disabled="disabled"
          @click="setMode('ranked')"
        >
          순서대로 중요 (1 &gt; 2 &gt; 3)
        </button>
        <button
          type="button"
          :class="['mode-seg-btn', { active: priorityMode === 'equal' }]"
          :disabled="disabled"
          @click="setMode('equal')"
        >
          모두 비슷하게 중요
        </button>
        <button
          v-if="hasChangesFromInitial"
          type="button"
          class="mode-reset-link"
          :disabled="disabled"
          @click="resetToInitial"
        >
          AI 기본 순서로 되돌리기
        </button>
      </div>

      <ol class="priority-rank-list" :aria-label="priorityMode === 'equal' ? '균등 우선순위 목록' : '사용자 지정 우선순위 목록'">
        <li
          v-for="(key, idx) in localPriorities"
          :key="key"
          :class="[
            'priority-rank-item',
            {
              'is-top': idx === 0 && priorityMode !== 'equal',
              'is-second': idx === 1 && priorityMode !== 'equal',
              'is-equal': priorityMode === 'equal',
              'is-dragging': dragIndex === idx,
              'is-drag-over': dragOverIndex === idx && dragIndex !== idx
            }
          ]"
          :draggable="!disabled && priorityMode !== 'equal'"
          @dragstart="onDragStart(idx, $event)"
          @dragover.prevent="onDragOver(idx)"
          @dragleave="onDragLeave(idx)"
          @drop.prevent="onDrop(idx)"
          @dragend="onDragEnd"
        >
          <span v-if="priorityMode !== 'equal'" class="drag-handle" aria-hidden="true" title="드래그해 순서 변경">⋮⋮</span>
          <span :class="['rank-medal', priorityMode === 'equal' ? 'medal-equal' : `medal-${idx + 1}`]">
            {{ priorityMode === 'equal' ? '동등' : `${idx + 1}순위` }}
          </span>
          <div class="rank-label-wrap">
            <strong class="rank-label">{{ labelFor(key) }}</strong>
            <span v-if="idx === 0 && priorityMode !== 'equal'" class="rank-lead-tag">최우선 반영</span>
            <span v-else-if="idx === 1 && priorityMode !== 'equal'" class="rank-sub-tag">핵심 보조</span>
          </div>

          <div v-if="priorityMode !== 'equal'" class="rank-controls">
            <button
              v-if="idx > 0"
              type="button"
              class="rank-btn rank-top-btn"
              :disabled="disabled"
              :aria-label="`${labelFor(key)} 1순위로 올리기`"
              @click="promoteToTop(idx)"
            >
              ★ 1순위로
            </button>
            <button
              type="button"
              class="rank-btn"
              :disabled="disabled || idx === 0"
              :aria-label="`${labelFor(key)} 순위 올리기`"
              @click="moveItem(idx, idx - 1)"
            >
              ↑
            </button>
            <button
              type="button"
              class="rank-btn"
              :disabled="disabled || idx === localPriorities.length - 1"
              :aria-label="`${labelFor(key)} 순위 내리기`"
              @click="moveItem(idx, idx + 1)"
            >
              ↓
            </button>
          </div>
        </li>
      </ol>

      <div v-if="tradeoffHint" class="priority-tradeoff-box" role="note">
        <span class="tradeoff-badge">반영 안내</span>
        <p class="priority-tradeoff-note">{{ tradeoffHint }}</p>
      </div>

      <div v-if="showApplyButton" class="priority-apply-row">
        <span :class="['priority-apply-caption', { 'is-dirty-text': isDirty }]">
          {{ isDirty ? '변경된 우선순위가 준비됐어요. 아래 버튼을 눌러 즉시 다시 추천받으세요.' : '순서를 바꾼 뒤 버튼만 누르면 즉시 다시 추천해 드려요.' }}
        </span>
        <button
          type="button"
          :class="['priority-apply-btn', { 'is-ready': isDirty }]"
          :disabled="disabled || !isDirty"
          @click="emitApply"
        >
          {{ applyLabel }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, watch } from 'vue'

const EXTRA_PRIORITY_LABELS = Object.freeze({
  price: '가격 · 가성비', value: '가격 · 가성비', weight: '무게 · 휴대성', storage: '저장 용량',
  ram: '메모리(RAM)', sound: '음질', anc: '노이즈 캔슬링', durability: '내구성 · 방수',
  gaming: '게임 성능', health: '건강 · 피트니스', connectivity: '연결성',
})

const CATEGORY_PRIORITY_LABELS = {
  smartphone: {
    battery: '배터리',
    camera: '카메라',
    portability: '휴대성 · 무게',
    performance: '성능',
    display: '디스플레이'
  },
  tablet: {
    battery: '배터리',
    camera: '카메라',
    portability: '휴대성 · 무게',
    performance: '성능 · 메모리',
    display: '디스플레이'
  },
  laptop: {
    battery: '배터리',
    camera: '카메라',
    portability: '휴대성 · 무게',
    performance: '성능 (CPU/GPU)',
    display: '디스플레이'
  },
  smartwatch: {
    battery: '배터리',
    camera: '카메라',
    portability: '착용감 · 크기',
    performance: '센서 · GPS',
    display: '디스플레이'
  },
  earbuds: {
    battery: '배터리 · 재생시간',
    camera: '카메라',
    portability: '휴대성 · 무게',
    performance: '음질 · 코덱 · ANC',
    display: '디스플레이'
  },
  speaker: {
    battery: '배터리 · 방수',
    camera: '카메라',
    portability: '휴대성 · 무게',
    performance: '출력 · 음질',
    display: '디스플레이'
  },
  pc: {
    performance: '최대 성능 (CPU · GPU)',
    quiet: '저소음 · 쿨링 여유',
    upgradeability: '향후 업그레이드성',
    budget_efficiency: '가성비 · 예산 절약',
    compact_size: '컴팩트 · 작은 본체'
  }
}

const props = defineProps({
  priorities: { type: Array, default: () => [] },
  initialPriorities: { type: Array, default: () => [] },
  mode: { type: String, default: 'auto' },
  category: { type: String, default: 'smartphone' },
  disabled: { type: Boolean, default: false },
  compact: { type: Boolean, default: true },
  defaultOpen: { type: Boolean, default: false },
  showApplyButton: { type: Boolean, default: true },
  applyLabel: { type: String, default: '이 우선순위로 다시 추천' }
})

const emit = defineEmits(['apply', 'change'])

const isOpen = ref(Boolean(props.defaultOpen))
const localPriorities = ref([...props.priorities])
const priorityMode = ref(props.mode === 'equal' || props.mode === 'ranked' ? props.mode : 'auto')
const dragIndex = ref(null)
const dragOverIndex = ref(null)

watch(
  () => [props.priorities, props.mode],
  ([nextPrios, nextMode]) => {
    localPriorities.value = Array.isArray(nextPrios) ? [...nextPrios] : []
    priorityMode.value = nextMode === 'equal' || nextMode === 'ranked' ? nextMode : 'auto'
  },
  { deep: true }
)

const visible = computed(() => Array.isArray(localPriorities.value) && localPriorities.value.length >= 2)

function labelFor(key) {
  const catMap = CATEGORY_PRIORITY_LABELS[props.category] || CATEGORY_PRIORITY_LABELS.smartphone
  return catMap[key] || EXTRA_PRIORITY_LABELS[String(key || '').toLowerCase()] || key
}

const baseInitial = computed(() => {
  return Array.isArray(props.initialPriorities) && props.initialPriorities.length
    ? props.initialPriorities
    : props.priorities
})

const hasChangesFromInitial = computed(() => {
  const sameOrder =
    localPriorities.value.length === baseInitial.value.length &&
    localPriorities.value.every((k, i) => k === baseInitial.value[i])
  return !sameOrder || priorityMode.value === 'equal'
})

const isDirty = computed(() => {
  const sameOrder =
    localPriorities.value.length === props.priorities.length &&
    localPriorities.value.every((k, i) => k === props.priorities[i])
  const propNormMode = props.mode === 'equal' || props.mode === 'ranked' ? props.mode : 'auto'
  return !sameOrder || priorityMode.value !== propNormMode
})

const tradeoffHint = computed(() => {
  if (priorityMode.value === 'equal') {
    return '선택한 모든 조건을 균형 있게 반영해 한쪽이 지나치게 약한 기기를 피해 추천해요.'
  }
  const top2 = localPriorities.value.slice(0, 2)
  if (top2.length < 2) return ''
  const [first, second] = top2
  const pair = new Set([first, second])
  const firstLabel = labelFor(first)
  if (pair.has('portability') && pair.has('battery')) {
    return `가벼운 무게와 대용량 배터리는 보통 반비례해요. 1순위인 '${firstLabel}' 쪽에 더 무게를 두고 추천할게요.`
  }
  if (pair.has('portability') && pair.has('performance')) {
    return `초경량 기기는 발열·성능 한계가 있을 수 있어요. 1순위인 '${firstLabel}' 기준으로 균형을 맞춰 추천할게요.`
  }
  if (pair.has('portability') && pair.has('display')) {
    return `큰 화면은 무게가 늘어날 수 있어요. 1순위인 '${firstLabel}' 조건을 더 우선해 추천할게요.`
  }
  if (pair.has('performance') && pair.has('budget_efficiency')) {
    return `최대 성능과 예산 절약은 서로 트레이드오프가 있어요. 1순위인 '${firstLabel}' 기준으로 견적을 최적화할게요.`
  }
  if (pair.has('performance') && pair.has('quiet')) {
    return `고성능 부품은 발열·소음이 늘어날 수 있어요. 1순위인 '${firstLabel}' 쪽에 무게를 두고 쿨러와 부품을 맞출게요.`
  }
  if (pair.has('compact_size') && pair.has('upgradeability')) {
    return `작은 본체(ITX/mATX)는 확장 슬롯에 제약이 있을 수 있어요. 1순위인 '${firstLabel}' 기준으로 구성할게요.`
  }
  return `1순위 '${firstLabel}'의 비중을 가장 높여 추천 순위를 계산해요.`
})

function notifyChange() {
  emit('change', {
    priorities: [...localPriorities.value],
    priority_mode: priorityMode.value
  })
}

function moveItem(fromIdx, toIdx) {
  if (toIdx < 0 || toIdx >= localPriorities.value.length || fromIdx === toIdx) return
  const next = [...localPriorities.value]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)
  localPriorities.value = next
  priorityMode.value = 'ranked'
  notifyChange()
}

function promoteToTop(idx) {
  moveItem(idx, 0)
}

function setMode(nextMode) {
  priorityMode.value = nextMode
  notifyChange()
}

function resetToInitial() {
  localPriorities.value = [...baseInitial.value]
  priorityMode.value = 'auto'
  notifyChange()
}

function onDragStart(idx, event) {
  dragIndex.value = idx
  if (event?.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(idx))
  }
}

function onDragOver(idx) {
  dragOverIndex.value = idx
}

function onDragLeave(idx) {
  if (dragOverIndex.value === idx) dragOverIndex.value = null
}

function onDrop(targetIdx) {
  if (dragIndex.value !== null && dragIndex.value !== targetIdx) {
    moveItem(dragIndex.value, targetIdx)
  }
  dragIndex.value = null
  dragOverIndex.value = null
}

function onDragEnd() {
  dragIndex.value = null
  dragOverIndex.value = null
}

function emitApply() {
  emit('apply', {
    priorities: [...localPriorities.value],
    priority_mode: priorityMode.value === 'auto' ? 'ranked' : priorityMode.value
  })
}
</script>

<style scoped>
.priority-ranker-card {
  margin-top: 14px;
  padding: 18px 20px;
  border-radius: 16px;
  border: 1.5px solid var(--a40, rgba(0, 119, 255, 0.38));
  border-left: 5px solid var(--acc, #0077ff);
  background: linear-gradient(135deg, var(--a08, rgba(0, 119, 255, 0.08)) 0%, var(--card, #ffffff) 62%);
  box-shadow: 0 10px 28px -18px rgba(0, 119, 255, 0.45);
  display: flex;
  flex-direction: column;
  gap: 14px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.priority-ranker-card.is-dirty {
  border-color: var(--acc, #0077ff);
  box-shadow: 0 14px 32px -16px rgba(0, 119, 255, 0.55);
}

.priority-ranker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 16px;
}

.priority-head-left {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.priority-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.priority-pill-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 11px;
  border-radius: 9999px;
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.02em;
}

.priority-heading {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--text, #0b1324);
  line-height: 1.35;
}

.priority-summary-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.summary-rank-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 9999px;
  font-size: 13px;
  border: 1px solid var(--line2, #cbd5e1);
  background: var(--card, #ffffff);
  color: var(--text, #0b1324);
}

.summary-rank-chip.is-first {
  background: var(--a15, rgba(0, 119, 255, 0.14));
  border-color: var(--acc, #0077ff);
  color: var(--text, #0b1324);
}

.summary-rank-chip.is-first .summary-rank-num {
  color: var(--acc2, #0077ff);
  font-weight: 850;
}

.summary-rank-chip.is-second .summary-rank-num {
  color: var(--acc3-ink, #ea580c);
  font-weight: 800;
}

.summary-rank-num {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 750;
  color: var(--text2, #475569);
}

.summary-sep {
  font-size: 15px;
  font-weight: 800;
  color: var(--mute, #94a3b8);
}

.priority-toggle-btn {
  padding: 9px 18px;
  border-radius: 9999px;
  border: 1.5px solid var(--acc, #0077ff);
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 750;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.priority-toggle-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 18px -8px var(--a60, rgba(0, 119, 255, 0.6));
}

.priority-toggle-btn.is-expanded {
  background: transparent;
  color: var(--acc2, #0077ff);
}

.priority-ranker-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--line2, #e2e8f0);
}

.priority-mode-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
}

.mode-seg-btn {
  padding: 7px 15px;
  border-radius: 9999px;
  border: 1.5px solid var(--line2, #cbd5e1);
  background: var(--card, #ffffff);
  color: var(--text2, #475569);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.mode-seg-btn.active {
  background: var(--acc, #0077ff);
  border-color: var(--acc, #0077ff);
  color: #ffffff;
  box-shadow: 0 6px 14px -8px var(--a60, rgba(0, 119, 255, 0.6));
}

.mode-reset-link {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--text2, #64748b);
  font-size: 12.5px;
  font-weight: 650;
  text-decoration: underline;
  cursor: pointer;
}

.mode-reset-link:hover:not(:disabled) {
  color: var(--text, #0b1324);
}

.priority-rank-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.priority-rank-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 15px;
  border-radius: 12px;
  border: 1.5px solid var(--line, #e2e8f0);
  background: var(--card, #ffffff);
  color: var(--text, #0b1324);
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.priority-rank-item.is-top {
  padding: 15px 17px;
  border: 2px solid var(--acc, #0077ff);
  background: linear-gradient(90deg, var(--a15, rgba(0, 119, 255, 0.14)) 0%, var(--card, #ffffff) 68%);
  box-shadow: 0 8px 22px -14px rgba(0, 119, 255, 0.55);
}

.priority-rank-item.is-second {
  border-color: var(--acc3-border, rgba(234, 88, 12, 0.35));
}

.priority-rank-item.is-dragging {
  opacity: 0.55;
}

.priority-rank-item.is-drag-over {
  border-style: dashed;
  border-color: var(--acc2, #38bdf8);
  transform: scale(1.01);
}

.drag-handle {
  color: var(--mute, #94a3b8);
  font-size: 16px;
  cursor: grab;
  user-select: none;
}

.rank-medal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  padding: 5px 11px;
  border-radius: 9999px;
  font-size: 12.5px;
  font-weight: 850;
  letter-spacing: -0.01em;
  flex-shrink: 0;
}

.medal-1 {
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 13px;
  box-shadow: 0 4px 12px -4px rgba(0, 119, 255, 0.65);
}

.medal-2 {
  background: var(--acc3-soft, rgba(234, 88, 12, 0.14));
  color: var(--acc3-ink, #c2410c);
  border: 1px solid var(--acc3-border, rgba(234, 88, 12, 0.36));
}

.medal-3,
.medal-4,
.medal-5,
.medal-equal {
  background: var(--fill2, #f1f5f9);
  color: var(--text, #334155);
  border: 1px solid var(--line2, #cbd5e1);
}

.rank-label-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-right: auto;
}

.rank-label {
  font-size: 15px;
  font-weight: 800;
  color: var(--text, #0b1324);
  letter-spacing: -0.015em;
}

.priority-rank-item.is-top .rank-label {
  font-size: 16.5px;
}

.rank-lead-tag {
  padding: 2px 9px;
  border-radius: 9999px;
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 11px;
  font-weight: 800;
}

.rank-sub-tag {
  padding: 2px 8px;
  border-radius: 9999px;
  background: var(--acc3-soft, rgba(234, 88, 12, 0.12));
  color: var(--acc3-ink, #c2410c);
  font-size: 11px;
  font-weight: 750;
}

.rank-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.rank-btn {
  padding: 6px 11px;
  border-radius: 9px;
  border: 1.5px solid var(--line2, #cbd5e1);
  background: var(--card-inner, #f8fafc);
  color: var(--text, #0b1324);
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}

.rank-btn:hover:not(:disabled) {
  border-color: var(--acc, #0077ff);
  color: var(--acc2, #0077ff);
  background: var(--a08, rgba(0, 119, 255, 0.08));
}

.rank-btn:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.rank-top-btn {
  border-color: var(--a40, rgba(0, 119, 255, 0.4));
  background: var(--a08, rgba(0, 119, 255, 0.08));
  color: var(--acc2, #0284c7);
}

.priority-tradeoff-box {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 14px;
  border-radius: 11px;
  background: var(--fill, rgba(15, 23, 42, 0.04));
  border-left: 3.5px solid var(--acc2, #38bdf8);
}

.tradeoff-badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--a15, rgba(0, 119, 255, 0.15));
  color: var(--acc2, #0284c7);
  font-size: 11px;
  font-weight: 800;
}

.priority-tradeoff-note {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.55;
  color: var(--text, #1e293b);
}

.priority-apply-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding-top: 10px;
  border-top: 1px dashed var(--line2, #cbd5e1);
}

.priority-apply-caption {
  font-size: 13px;
  font-weight: 600;
  color: var(--text2, #64748b);
}

.priority-apply-caption.is-dirty-text {
  color: var(--acc2, #0284c7);
  font-weight: 750;
}

.priority-apply-btn {
  padding: 10px 22px;
  border-radius: 9999px;
  border: 0;
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
}

.priority-apply-btn.is-ready:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 10px 24px -8px var(--a60, rgba(0, 119, 255, 0.65));
}

.priority-apply-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

@media (max-width: 640px) {
  .priority-ranker-card {
    padding: 14px 14px;
  }
  .priority-heading {
    font-size: 15px;
  }
  .priority-rank-item {
    flex-wrap: wrap;
    gap: 8px;
  }
  .rank-controls {
    width: 100%;
    justify-content: flex-end;
  }
  .priority-apply-btn {
    width: 100%;
  }
}
</style>
