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
        <button v-for="(item, index) in categories" :id="`dp-tab-${item.code}`" :key="item.code"
          :ref="el => { tabElements[index] = el }" type="button" role="tab"
          :aria-selected="category === item.code" :aria-controls="`dp-panel-${item.code}`"
          :tabindex="category === item.code ? 0 : -1" :class="['dp-tab', { active: category === item.code }]"
          @click="selectCategory(item.code)" @keydown="tabKeydown($event, index)">
          <v-icon aria-hidden="true">{{ item.icon }}</v-icon><strong>{{ item.label }}</strong>
          <span :class="['dp-status', { configured: configured(item.code) }]">{{ configured(item.code) ? '설정됨' : '미설정' }}</span>
        </button>
      </div>

      <div :id="`dp-panel-${category}`" role="tabpanel" :aria-labelledby="`dp-tab-${category}`" class="dp-panel">
        <div :class="['dp-intro', `dp-intro--${category}`]">
          <div class="dp-device-visual" aria-hidden="true"><v-icon>{{ config.icon }}</v-icon><span>{{ config.label }}</span></div>
          <div class="dp-intro-copy"><h4>{{ config.caption }}</h4><p>모든 항목은 선택 사항이에요. 관심 있는 항목만 설정해 주세요.</p></div>
          <button type="button" class="dp-reset" @click="resetCategory">{{ config.label }} 선호 초기화</button>
        </div>

        <fieldset v-if="featured" class="dp-featured">
          <legend>{{ featured.label }}</legend>
          <div class="dp-choice-cards">
            <label :class="['dp-choice-card', { selected: current[featured.key] == null }]">
              <input type="radio" :name="`dp-${category}-${featured.key}`" :checked="current[featured.key] == null" @change="setField(featured.key, null)"><span>선호 없음</span>
            </label>
            <label v-for="option in featured.options" :key="String(option.value)" :class="['dp-choice-card', { selected: current[featured.key] === option.value }]">
              <input type="radio" :name="`dp-${category}-${featured.key}`" :checked="current[featured.key] === option.value" @change="setField(featured.key, option.value)"><span>{{ option.label }}</span>
            </label>
          </div>
          <small v-if="featured.referenceOnly">상담 참고용으로 저장합니다.</small>
        </fieldset>

        <div class="dp-fields">
          <template v-for="field in remainingFields" :key="field.key">
            <fieldset v-if="field.type === 'multi'" class="dp-brand-field">
              <legend>{{ field.label }} <span>· 선택</span></legend>
              <div class="dp-chips"><label v-for="option in field.options" :key="option.value" :class="['dp-chip', { selected: current[field.key]?.includes(option.value) }]">
                <input type="checkbox" :checked="current[field.key]?.includes(option.value) || false" @change="toggleValue(field.key, option.value)">{{ option.label }}
              </label></div>
            </fieldset>
            <div v-else class="dp-field">
              <label :for="`dp-${category}-${field.key}`">{{ field.label }}</label>
              <select :id="`dp-${category}-${field.key}`" :value="current[field.key] ?? ''" @change="selectField(field, $event.target.value)">
                <option value="">선호 없음 · 정하지 않음</option>
                <option v-for="option in field.options" :key="String(option.value)" :value="String(option.value)">{{ option.label }}</option>
              </select>
            </div>
          </template>
        </div>

        <fieldset class="dp-priorities">
          <legend>중요한 항목 <span>· 순서대로 최대 3개</span></legend>
          <div class="dp-chips"><label v-for="item in config.priorities" :key="item.value" :class="['dp-chip', { selected: priorities.includes(item.value) }]">
            <input type="checkbox" :checked="priorities.includes(item.value)" :disabled="priorities.length >= 3 && !priorities.includes(item.value)" @change="togglePriority(item.value)">{{ item.label }}
            <small v-if="!item.metrics.length">참고용</small>
          </label></div>
          <ol v-if="priorities.length" class="dp-priority-order" aria-label="선호 우선순위">
            <li v-for="(value, index) in priorities" :key="value"><span class="dp-rank">{{ index + 1 }}</span><strong>{{ priorityLabel(value) }}</strong>
              <button type="button" :disabled="index === 0" :aria-label="`${priorityLabel(value)} 우선순위 올리기`" @click="movePriority(index, -1)">↑</button>
              <button type="button" :disabled="index === priorities.length - 1" :aria-label="`${priorityLabel(value)} 우선순위 내리기`" @click="movePriority(index, 1)">↓</button>
            </li>
          </ol>
          <p v-else class="dp-empty">아직 정한 우선순위가 없어요.</p>
          <p class="dp-order-help" role="status">{{ priorities.length ? priorities.map(priorityLabel).join(' → ') : '선호 없음' }}</p>
        </fieldset>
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
const priorities = computed(() => current.value.priorities || [])
function configured(category) { return hasPreferences(categoryPreferences(props.smartphone, props.preferences, category)) }
function entries(category) { return preferenceSummary(category, categoryPreferences(props.smartphone, props.preferences, category)) }
function replaceCurrent(value) {
  if (props.category === 'smartphone') emit('update:smartphone', value)
  else emit('update:preferences', { ...props.preferences, [props.category]: value })
}
function setField(key, value) { replaceCurrent({ ...current.value, [key]: value }) }
function selectField(field, value) {
  setField(field.key, value === '' ? null : field.type === 'number' ? Number(value) : field.type === 'boolean' ? value === 'true' : value)
}
function toggleValue(key, value) {
  const list = current.value[key] || []
  setField(key, list.includes(value) ? list.filter(item => item !== value) : [...list, value])
}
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
.device-prefs{margin-top:30px;color:var(--text,#172339)}
.dp-heading{display:flex;justify-content:space-between;gap:20px;align-items:center;margin-bottom:22px}
.dp-eyebrow{font-size:10px;letter-spacing:.16em;color:var(--primary,#0077ff);font-weight:800}
.dp-heading h3{font-size:21px;margin:5px 0 0}.dp-heading p{font-size:12px;color:var(--muted,#61718b);line-height:1.7;margin:0}
.dp-tabs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin-bottom:18px}
.dp-tab{display:flex;flex-direction:column;align-items:center;gap:8px;padding:17px 7px;border:1px solid var(--border,#dce3ef);border-radius:13px;background:var(--surface,#fff);color:inherit;cursor:pointer;min-width:0}
.dp-tab .v-icon{font-size:25px;color:var(--muted,#6f819a)}.dp-tab strong{font-size:13px;white-space:nowrap}
.dp-tab.active{border-color:var(--primary,#0077ff);background:color-mix(in srgb,var(--primary,#0077ff) 7%,var(--surface,#fff))}.dp-tab.active .v-icon{color:var(--primary,#0077ff)}
.dp-status{font-size:10px;color:var(--muted,#71819a);font-weight:500}.dp-status.configured{color:var(--primary,#0077ff)}
.dp-panel{border:1px solid var(--border,#dce3ef);border-radius:16px;overflow:hidden;background:var(--surface,#fff)}
.dp-intro{display:flex;align-items:center;gap:18px;padding:22px 24px;background:color-mix(in srgb,var(--primary,#0077ff) 5%,var(--surface,#fff));border-bottom:1px solid var(--border,#dce3ef)}
.dp-device-visual{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-width:74px;height:78px;color:var(--primary,#0077ff);border:1px solid color-mix(in srgb,var(--primary,#0077ff) 24%,transparent);border-radius:15px;background:var(--surface,#fff)}
.dp-device-visual .v-icon{font-size:37px}.dp-device-visual span{font-size:9px;letter-spacing:.05em}.dp-intro--laptop .dp-device-visual{min-width:94px;height:67px}.dp-intro--smartwatch .dp-device-visual{border-radius:28px;min-width:66px}.dp-intro--earbuds .dp-device-visual{border-radius:32px;min-width:80px}.dp-intro--speaker .dp-device-visual{background:color-mix(in srgb,var(--primary,#0077ff) 12%,var(--surface,#fff))}
.dp-intro-copy{flex:1}.dp-intro h4{font-size:16px;margin:0 0 7px}.dp-intro p,.dp-note,.dp-footnote{font-size:12px;color:var(--muted,#61718b);line-height:1.7;margin:0}
.dp-reset{border:0;background:none;color:var(--muted,#61718b);font-size:11px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.device-prefs fieldset{border:0;padding:0;margin:0;min-width:0}.device-prefs legend{font-size:13px;font-weight:700;margin-bottom:11px}.device-prefs legend span{font-size:11px;font-weight:400;color:var(--muted,#61718b)}
.device-prefs .dp-featured{padding:24px 24px 20px}.dp-choice-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}.dp-choice-card{display:flex;align-items:center;gap:9px;border:1px solid var(--border,#dce3ef);border-radius:10px;padding:15px 12px;cursor:pointer;font-size:12px;line-height:1.5}.dp-choice-card.selected,.dp-chip.selected{border-color:var(--primary,#0077ff);background:color-mix(in srgb,var(--primary,#0077ff) 8%,var(--surface,#fff))}
.dp-featured small{display:block;font-size:11px;margin-top:8px;color:var(--muted,#61718b)}
.dp-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;padding:4px 24px 24px}.dp-brand-field{grid-column:1/-1}.dp-chips{display:flex;flex-wrap:wrap;gap:8px}.dp-chip{display:flex;align-items:center;gap:7px;font-size:12px;cursor:pointer;border:1px solid var(--border,#dce3ef);border-radius:8px;padding:10px 12px}.dp-chip small{font-size:9px;color:var(--muted,#61718b)}.dp-chip:has(input:disabled){opacity:.45;cursor:default}
.dp-field label{display:block;font-size:12px;font-weight:650;margin-bottom:9px}.dp-field select{display:block;width:100%;height:45px;border:1px solid var(--border,#dce3ef);border-radius:9px;padding:0 12px;background:var(--surface,#fff);color:inherit;font-size:12px}
.device-prefs input{accent-color:var(--primary,#0077ff);width:15px;height:15px;flex-shrink:0}.device-prefs input[type=checkbox],.device-prefs input[type=radio]{margin:0}
.device-prefs .dp-priorities{margin:0 24px;padding:23px 0 8px;border-top:1px solid var(--border,#dce3ef)}.dp-priority-order{list-style:none;padding:0;margin:17px 0 7px;display:flex;flex-direction:column;gap:6px}.dp-priority-order li{display:flex;align-items:center;gap:10px;background:color-mix(in srgb,var(--primary,#0077ff) 4%,var(--surface,#fff));padding:8px 10px;border-radius:8px}.dp-rank{display:grid;place-items:center;width:23px;height:23px;border-radius:50%;font-size:11px;font-weight:800;color:var(--primary,#0077ff);background:var(--surface,#fff)}.dp-priority-order strong{font-size:12px;flex:1}.dp-priority-order button{width:30px;height:28px;background:var(--surface,#fff);border:1px solid var(--border,#dce3ef);border-radius:5px;color:inherit;cursor:pointer}.dp-priority-order button:disabled{opacity:.3;cursor:default}.dp-order-help{font-size:11px;color:var(--primary,#0077ff);margin:9px 0}.dp-note{padding:6px 24px 10px}.dp-footnote{padding:12px 24px 19px;font-size:11px}.dp-empty{font-size:12px;color:var(--muted,#71819a);margin:14px 0}
.dp-summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}.dp-summary-card{border:1px solid var(--border,#dce3ef);border-radius:12px;padding:20px;background:var(--surface,#fff)}.dp-summary-card header,.dp-summary-title{display:flex;align-items:center;gap:8px}.dp-summary-card header{justify-content:space-between}.dp-summary-title .v-icon{font-size:20px;color:var(--primary,#0077ff)}.dp-summary-card h4{font-size:14px;margin:0}.dp-summary-card dl{margin:16px 0;font-size:11px}.dp-summary-card dl div{display:grid;grid-template-columns:minmax(90px,.9fr) minmax(0,1.3fr);gap:9px;margin:8px 0}.dp-summary-card dt{color:var(--muted,#61718b)}.dp-summary-card dd{margin:0;word-break:keep-all;line-height:1.6}.dp-link{background:none;border:0;padding:0;font-size:11px;color:var(--primary,#0077ff);cursor:pointer}
.device-prefs button:focus-visible,.device-prefs select:focus-visible,.device-prefs input:focus-visible{outline:2px solid var(--primary,#0077ff);outline-offset:3px}
.dp-summary-note{font-size:10px;color:var(--muted,#61718b);line-height:1.7;margin:12px 0}
.device-prefs .dp-choice-cards label.dp-choice-card{display:flex;margin:0;font-size:12px;font-weight:500;word-break:keep-all;min-height:54px}
.device-prefs .dp-chips label.dp-chip{display:inline-flex;margin:0;font-size:12px;font-weight:500;line-height:1.5;word-break:keep-all}
.device-prefs .dp-fields .dp-field label{margin:0 0 9px;font-size:12px;font-weight:650}
@media(max-width:850px){.dp-tabs{grid-template-columns:repeat(3,minmax(0,1fr))}.dp-choice-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.dp-intro{flex-wrap:wrap}.dp-reset{margin-left:auto}}
@media(max-width:560px){.dp-heading{align-items:flex-start;flex-direction:column;gap:9px}.dp-heading p br{display:none}.dp-tabs{gap:6px}.dp-tab{padding:13px 5px}.dp-tab strong{font-size:11px}.dp-intro{padding:18px 15px;gap:12px}.dp-intro h4{font-size:14px}.dp-device-visual{min-width:58px;height:66px}.dp-intro-copy{min-width:150px}.dp-fields{grid-template-columns:1fr;padding:4px 15px 20px;gap:17px}.device-prefs .dp-featured{padding:20px 15px}.device-prefs .dp-priorities{margin:0 15px}.dp-note,.dp-footnote{padding-left:15px;padding-right:15px}.dp-summary-grid{grid-template-columns:1fr}.dp-summary-card{padding:17px}}
</style>
