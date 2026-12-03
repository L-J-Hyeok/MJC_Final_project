<template>
  <section class="device-prefs" aria-label="제품군별 IT기기 선호">
    <header class="dp-heading">
      <div><span class="dp-eyebrow">MY DEVICE PREFERENCES</span><h3>IT기기 선호</h3></div>
      <p>평소 취향을 기기별로 저장하세요.<br>이번 구매의 조건은 추천 요청에서 우선 적용됩니다.</p>
    </header>

    <div v-if="summary" class="dp-summary-grid">
      <article v-for="item in categories" :key="item.code" class="dp-summary-card">
        <header>
          <div class="dp-summary-title"><v-icon aria-hidden="true">{{ item.icon }}</v-icon><h4>{{ item.label }}</h4></div>
          <span :class="['dp-status', { configured: configured(item.code) }]">{{ configured(item.code) ? '설정됨' : '미설정' }}</span>
        </header>
        <dl v-if="configured(item.code)">
          <div v-for="entry in entries(item.code)" :key="entry.label"><dt>{{ entry.label }}</dt><dd>{{ entry.value }}</dd></div>
        </dl>
        <p v-else class="dp-empty">아직 저장한 선호가 없어요.</p>
        <p v-if="configured(item.code) && item.note" class="dp-summary-note">{{ item.note }}</p>
        <button type="button" class="dp-link" @click="$emit('edit', item.code)">{{ item.label }} 선호 {{ configured(item.code) ? '수정' : '설정' }} →</button>
      </article>
    </div>

    <template v-else>
      <div class="dp-tabs" role="tablist" aria-label="선호를 설정할 기기">
        <button
          v-for="(item, index) in categories"
          :id="`dp-tab-${item.code}`"
          :key="item.code"
          :ref="el => { tabElements[index] = el }"
          type="button"
          role="tab"
          :aria-selected="category === item.code"
          :aria-controls="`dp-panel-${item.code}`"
          :tabindex="category === item.code ? 0 : -1"
          :class="['dp-tab', { active: category === item.code }]"
          @click="selectCategory(item.code)"
          @keydown="tabKeydown($event, index)"
        >
          <v-icon aria-hidden="true">{{ item.icon }}</v-icon>
          <strong>{{ item.label }}</strong>
          <span :class="['dp-status', { configured: configured(item.code) }]">{{ configured(item.code) ? '설정됨' : '미설정' }}</span>
        </button>
      </div>

      <div :id="`dp-panel-${category}`" role="tabpanel" :aria-labelledby="`dp-tab-${category}`" class="dp-panel">
        <div :class="['dp-intro', `dp-intro--${category}`]">
          <div class="dp-device-visual" aria-hidden="true"><v-icon>{{ config.icon }}</v-icon><span>{{ config.label }}</span></div>
          <div class="dp-intro-copy">
            <h4>{{ config.caption }}</h4>
            <p>모든 항목은 선택 사항이에요. 버튼으로 원하는 조건만 가볍게 골라 주세요.</p>
          </div>
          <button type="button" class="dp-reset" @click="resetCategory">{{ config.label }} 선호 초기화</button>
        </div>

        <div class="dp-blocks-grid">
          <fieldset
            v-for="field in allFields"
            :key="field.key"
            :class="['dp-block', { 'is-wide': isWideField(field) }]"
          >
            <div class="dp-block-head">
              <legend class="dp-legend">{{ field.label }}</legend>
              <span
                class="dp-badge"
                :class="{ 'is-active': isFieldSelected(field) }"
              >
                {{ fieldBadgeLabel(field) }}
              </span>
            </div>

            <!-- Multi-select chip buttons (e.g., preferred_brands) -->
            <div
              v-if="field.type === 'multi'"
              class="dp-chip-group"
              role="group"
              :aria-label="field.label"
            >
              <button
                type="button"
                class="dp-chip-btn"
                :class="{ 'is-on': !(current[field.key]?.length) }"
                :aria-pressed="!(current[field.key]?.length)"
                @click="clearMultiField(field.key)"
              >
                상관없음
              </button>
              <button
                v-for="option in field.options"
                :key="String(option.value)"
                type="button"
                class="dp-chip-btn"
                :class="{ 'is-on': current[field.key]?.includes(option.value) }"
                :aria-pressed="Boolean(current[field.key]?.includes(option.value))"
                @click="toggleValue(field.key, option.value)"
              >
                {{ option.label }}
              </button>
            </div>

            <!-- Single-select / number / boolean chip buttons -->
            <div
              v-else
              class="dp-chip-group"
              role="group"
              :aria-label="field.label"
            >
              <button
                type="button"
                class="dp-chip-btn"
                :class="{ 'is-on': current[field.key] == null }"
                :aria-pressed="current[field.key] == null"
                @click="setField(field.key, null)"
              >
                상관없음
              </button>
              <button
                v-for="option in field.options"
                :key="String(option.value)"
                type="button"
                class="dp-chip-btn"
                :class="{ 'is-on': current[field.key] === option.value }"
                :aria-pressed="current[field.key] === option.value"
                @click="toggleFieldOption(field, option.value)"
              >
                {{ option.label }}
              </button>
            </div>

            <small v-if="field.referenceOnly" class="dp-field-hint">상담 참고용으로 저장합니다.</small>
          </fieldset>

          <!-- Priorities block -->
          <fieldset class="dp-block is-wide dp-priorities-block">
            <div class="dp-block-head">
              <legend class="dp-legend">중요한 항목 <span class="dp-legend-sub">· 순서대로 최대 3개</span></legend>
              <span class="dp-badge" :class="{ 'is-active': priorities.length > 0 }">
                {{ priorities.length ? `${priorities.length} / 3 선택` : '선택' }}
              </span>
            </div>

            <div class="dp-chip-group" role="group" aria-label="중요한 항목">
              <button
                type="button"
                class="dp-chip-btn"
                :class="{ 'is-on': priorities.length === 0 }"
                :aria-pressed="priorities.length === 0"
                @click="clearPriorities"
              >
                상관없음
              </button>
              <button
                v-for="item in config.priorities"
                :key="item.value"
                type="button"
                class="dp-chip-btn"
                :class="{ 'is-on': priorities.includes(item.value) }"
                :aria-pressed="priorities.includes(item.value)"
                :disabled="priorities.length >= 3 && !priorities.includes(item.value)"
                @click="togglePriority(item.value)"
              >
                <span v-if="priorities.includes(item.value)" class="dp-chip-rank">{{ priorities.indexOf(item.value) + 1 }}</span>
                <span>{{ item.label }}</span>
                <small v-if="!item.metrics.length" class="dp-chip-ref">참고용</small>
              </button>
            </div>

            <ol v-if="priorities.length" class="dp-priority-order" aria-label="선호 우선순위">
              <li v-for="(value, index) in priorities" :key="value">
                <span class="dp-rank">{{ index + 1 }}</span>
                <strong>{{ priorityLabel(value) }}</strong>
                <button type="button" :disabled="index === 0" :aria-label="`${priorityLabel(value)} 우선순위 올리기`" @click="movePriority(index, -1)">↑</button>
                <button type="button" :disabled="index === priorities.length - 1" :aria-label="`${priorityLabel(value)} 우선순위 내리기`" @click="movePriority(index, 1)">↓</button>
              </li>
            </ol>
            <p v-else class="dp-empty">아직 정한 우선순위가 없어요.</p>
            <p class="dp-order-help" role="status">{{ priorities.length ? priorities.map(priorityLabel).join(' → ') : '선호 없음' }}</p>
          </fieldset>
        </div>

        <p v-if="config.note" class="dp-note">{{ config.note }}</p>
        <p class="dp-footnote">카테고리를 바꿔도 입력은 유지돼요. 아래 ‘전체 성향 저장’을 눌러 한 번에 저장하세요.</p>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { DEVICE_PREFERENCE_SCHEMA, PREFERENCE_CATEGORIES, categoryPreferences, hasPreferences, preferenceSummary } from '../../constants/devicePreferences'

const props = defineProps({ smartphone: { type: Object, default: () => ({}) }, preferences: { type: Object, default: () => ({}) }, category: { type: String, default: 'smartphone' }, summary: Boolean })
const emit = defineEmits(['update:smartphone', 'update:preferences', 'update:category', 'edit'])
const categories = PREFERENCE_CATEGORIES
const tabElements = ref([])
const config = computed(() => DEVICE_PREFERENCE_SCHEMA[props.category] || DEVICE_PREFERENCE_SCHEMA.smartphone)
const current = computed(() => categoryPreferences(props.smartphone, props.preferences, props.category))
const featured = computed(() => config.value.fields.find(field => field.featured))
const remainingFields = computed(() => config.value.fields.filter(field => !field.featured))
const allFields = computed(() => featured.value ? [featured.value, ...remainingFields.value] : remainingFields.value)
const priorities = computed(() => current.value.priorities || [])

function configured(category) { return hasPreferences(categoryPreferences(props.smartphone, props.preferences, category)) }
function entries(category) { return preferenceSummary(category, categoryPreferences(props.smartphone, props.preferences, category)) }
function isWideField(field) {
  return Boolean(field.featured || field.type === 'multi' || (field.options?.length || 0) >= 5)
}
function isFieldSelected(field) {
  const val = current.value[field.key]
  if (field.type === 'multi') return Array.isArray(val) && val.length > 0
  return val != null
}
function fieldBadgeLabel(field) {
  const val = current.value[field.key]
  if (field.type === 'multi') {
    const count = Array.isArray(val) ? val.length : 0
    return count ? `${count}개 선택` : '선택 · 복수 가능'
  }
  return val != null ? '선택됨' : '선택'
}
function replaceCurrent(value) {
  if (props.category === 'smartphone') emit('update:smartphone', value)
  else emit('update:preferences', { ...props.preferences, [props.category]: value })
}
function setField(key, value) { replaceCurrent({ ...current.value, [key]: value }) }
function toggleFieldOption(field, value) {
  setField(field.key, current.value[field.key] === value ? null : value)
}
function selectField(field, value) {
  setField(field.key, value === '' ? null : field.type === 'number' ? Number(value) : field.type === 'boolean' ? value === 'true' : value)
}
function clearMultiField(key) { setField(key, []) }
function toggleValue(key, value) {
  const list = current.value[key] || []
  setField(key, list.includes(value) ? list.filter(item => item !== value) : [...list, value])
}
function clearPriorities() { setField('priorities', []) }
function togglePriority(value) {
  if (!priorities.value.includes(value) && priorities.value.length >= 3) return
  toggleValue('priorities', value)
}
function movePriority(index, delta) {
  const target = index + delta
  if (target < 0 || target >= priorities.value.length) return
  const list = [...priorities.value]
  ;[list[index], list[target]] = [list[target], list[index]]
  setField('priorities', list)
}
function resetCategory() { replaceCurrent(props.category === 'smartphone' ? { preferred_brands: [], preferred_os: null, priorities: [], min_storage_gb: null } : {}) }
function priorityLabel(value) { return config.value.priorities.find(item => item.value === value)?.label || value }
function selectCategory(category) { emit('update:category', category) }
function tabKeydown(event, index) {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const target = event.key === 'Home' ? 0 : event.key === 'End' ? categories.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + categories.length) % categories.length
  selectCategory(categories[target].code)
  nextTick(() => tabElements.value[target]?.focus())
}
</script>

<style scoped>
.device-prefs {
  margin-top: 30px;
  color: var(--text, #172339);
}

.dp-heading {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  align-items: center;
  margin-bottom: 22px;
}

.dp-eyebrow {
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--acc, var(--primary, #0077ff));
  font-weight: 800;
}

.dp-heading h3 {
  font-size: 21px;
  margin: 5px 0 0;
}

.dp-heading p {
  font-size: 12px;
  color: var(--mute, var(--muted, #61718b));
  line-height: 1.7;
  margin: 0;
}

.dp-tabs {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 18px;
}

.dp-tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 17px 7px;
  border: 1px solid var(--line, var(--border, #dce3ef));
  border-radius: 13px;
  background: var(--card, var(--surface, #ffffff));
  color: inherit;
  cursor: pointer;
  min-width: 0;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.dp-tab .v-icon {
  font-size: 25px;
  color: var(--mute, var(--muted, #6f819a));
}

.dp-tab strong {
  font-size: 13px;
  white-space: nowrap;
}

.dp-tab.active {
  border-color: var(--acc, var(--primary, #0077ff));
  background: color-mix(in srgb, var(--acc, var(--primary, #0077ff)) 8%, var(--card, var(--surface, #ffffff)));
}

.dp-tab.active .v-icon {
  color: var(--acc, var(--primary, #0077ff));
}

.dp-status {
  font-size: 10px;
  color: var(--mute, var(--muted, #71819a));
  font-weight: 500;
}

.dp-status.configured {
  color: var(--acc, var(--primary, #0077ff));
  font-weight: 700;
}

.dp-panel {
  border: 1px solid var(--line, var(--border, #dce3ef));
  border-radius: 16px;
  overflow: hidden;
  background: var(--card, var(--surface, #ffffff));
}

.dp-intro {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 20px 24px;
  background: color-mix(in srgb, var(--acc, var(--primary, #0077ff)) 5%, var(--card, var(--surface, #ffffff)));
  border-bottom: 1px solid var(--line, var(--border, #dce3ef));
}

.dp-device-visual {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 74px;
  height: 76px;
  color: var(--acc, var(--primary, #0077ff));
  border: 1px solid color-mix(in srgb, var(--acc, var(--primary, #0077ff)) 24%, transparent);
  border-radius: 15px;
  background: var(--card, var(--surface, #ffffff));
}

.dp-device-visual .v-icon {
  font-size: 36px;
}

.dp-device-visual span {
  font-size: 9px;
  letter-spacing: 0.05em;
}

.dp-intro--laptop .dp-device-visual {
  min-width: 92px;
  height: 66px;
}

.dp-intro--smartwatch .dp-device-visual {
  border-radius: 28px;
  min-width: 66px;
}

.dp-intro--earbuds .dp-device-visual {
  border-radius: 32px;
  min-width: 80px;
}

.dp-intro--speaker .dp-device-visual {
  background: color-mix(in srgb, var(--acc, var(--primary, #0077ff)) 12%, var(--card, var(--surface, #ffffff)));
}

.dp-intro-copy {
  flex: 1;
}

.dp-intro h4 {
  font-size: 16px;
  margin: 0 0 6px;
}

.dp-intro p,
.dp-note,
.dp-footnote {
  font-size: 12px;
  color: var(--mute, var(--muted, #61718b));
  line-height: 1.7;
  margin: 0;
}

.dp-reset {
  border: 1px solid var(--line, var(--border, #dce3ef));
  border-radius: 999px;
  padding: 6px 12px;
  background: var(--card, var(--surface, #ffffff));
  color: var(--mute, var(--muted, #61718b));
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease;
}

.dp-reset:hover {
  border-color: var(--acc, var(--primary, #0077ff));
  color: var(--acc, var(--primary, #0077ff));
}

.device-prefs fieldset {
  min-width: 0;
}

/* f203779 RecommendationQuestions-style card blocks + pill chip buttons */
.dp-blocks-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  padding: 20px 24px 16px;
}

.dp-block {
  border: 1px solid var(--line, var(--border, #e5e5e7));
  background: var(--fill, #f5f5f7);
  border-radius: 12px;
  padding: 14px 16px;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dp-block.is-wide {
  grid-column: 1 / -1;
}

.dp-block-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.dp-legend {
  display: block;
  padding: 0;
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text, #111111);
  word-break: keep-all;
}

.dp-legend-sub {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--mute, var(--muted, #61718b));
}

.dp-badge {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.18);
  color: var(--mute, var(--muted, #71717a));
}

.dp-badge.is-active {
  background: rgba(0, 119, 255, 0.14);
  color: var(--acc, var(--primary, #0077ff));
}

.dp-chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.dp-chip-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--line2, var(--line, #d4d4d8));
  background: var(--card, var(--surface, #ffffff));
  color: var(--text, #111111);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  word-break: keep-all;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.12s ease;
}

.dp-chip-btn:hover:not(:disabled) {
  border-color: var(--acc, var(--primary, #0077ff));
}

.dp-chip-btn.is-on {
  background: var(--acc, var(--primary, #0077ff));
  border-color: var(--acc, var(--primary, #0077ff));
  color: #ffffff;
}

.dp-chip-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.dp-chip-rank {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 800;
  background: rgba(255, 255, 255, 0.24);
  color: #ffffff;
}

.dp-chip-ref {
  font-size: 10px;
  font-weight: 500;
  opacity: 0.78;
}

.dp-field-hint {
  display: block;
  font-size: 11px;
  color: var(--mute, var(--muted, #61718b));
}

.dp-priority-order {
  list-style: none;
  padding: 0;
  margin: 4px 0 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dp-priority-order li {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--card, var(--surface, #ffffff));
  border: 1px solid var(--line, var(--border, #e5e5e7));
  padding: 7px 10px;
  border-radius: 9px;
}

.dp-rank {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 800;
  color: #ffffff;
  background: var(--acc, var(--primary, #0077ff));
}

.dp-priority-order strong {
  font-size: 12.5px;
  flex: 1;
}

.dp-priority-order button {
  width: 28px;
  height: 26px;
  background: var(--fill, #f5f5f7);
  border: 1px solid var(--line, var(--border, #dce3ef));
  border-radius: 6px;
  color: inherit;
  cursor: pointer;
}

.dp-priority-order button:disabled {
  opacity: 0.3;
  cursor: default;
}

.dp-order-help {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--acc, var(--primary, #0077ff));
  margin: 2px 0 0;
}

.dp-note {
  padding: 0 24px 10px;
}

.dp-footnote {
  padding: 4px 24px 20px;
  font-size: 11.5px;
}

.dp-empty {
  font-size: 12px;
  color: var(--mute, var(--muted, #71819a));
  margin: 2px 0 0;
}

/* Summary view */
.dp-summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 13px;
}

.dp-summary-card {
  border: 1px solid var(--line, var(--border, #dce3ef));
  border-radius: 12px;
  padding: 20px;
  background: var(--card, var(--surface, #ffffff));
}

.dp-summary-card header,
.dp-summary-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dp-summary-card header {
  justify-content: space-between;
}

.dp-summary-title .v-icon {
  font-size: 20px;
  color: var(--acc, var(--primary, #0077ff));
}

.dp-summary-card h4 {
  font-size: 14px;
  margin: 0;
}

.dp-summary-card dl {
  margin: 16px 0;
  font-size: 11.5px;
}

.dp-summary-card dl div {
  display: grid;
  grid-template-columns: minmax(90px, 0.9fr) minmax(0, 1.3fr);
  gap: 9px;
  margin: 8px 0;
}

.dp-summary-card dt {
  color: var(--mute, var(--muted, #61718b));
}

.dp-summary-card dd {
  margin: 0;
  word-break: keep-all;
  line-height: 1.6;
}

.dp-link {
  background: none;
  border: 0;
  padding: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--acc, var(--primary, #0077ff));
  cursor: pointer;
}

.device-prefs button:focus-visible {
  outline: 2px solid var(--acc, var(--primary, #0077ff));
  outline-offset: 2px;
}

.dp-summary-note {
  font-size: 10.5px;
  color: var(--mute, var(--muted, #61718b));
  line-height: 1.7;
  margin: 12px 0;
}

@media (max-width: 850px) {
  .dp-tabs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dp-intro {
    flex-wrap: wrap;
  }

  .dp-reset {
    margin-left: auto;
  }
}

@media (max-width: 640px) {
  .dp-heading {
    align-items: flex-start;
    flex-direction: column;
    gap: 9px;
  }

  .dp-heading p br {
    display: none;
  }

  .dp-tabs {
    gap: 6px;
  }

  .dp-tab {
    padding: 13px 5px;
  }

  .dp-tab strong {
    font-size: 11px;
  }

  .dp-intro {
    padding: 16px 15px;
    gap: 12px;
  }

  .dp-intro h4 {
    font-size: 14px;
  }

  .dp-device-visual {
    min-width: 58px;
    height: 66px;
  }

  .dp-intro-copy {
    min-width: 150px;
  }

  .dp-blocks-grid {
    grid-template-columns: 1fr;
    padding: 14px 14px 12px;
    gap: 10px;
  }

  .dp-block {
    padding: 12px 13px;
  }

  .dp-chip-btn {
    padding: 6px 12px;
    font-size: 12.5px;
  }

  .dp-note,
  .dp-footnote {
    padding-left: 15px;
    padding-right: 15px;
  }

  .dp-summary-grid {
    grid-template-columns: 1fr;
  }

  .dp-summary-card {
    padding: 17px;
  }
}
</style>
