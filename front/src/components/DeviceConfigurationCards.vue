<template>
  <section id="configuration-preview" class="device-configuration-cards" aria-labelledby="configuration-title">
    <h3 id="configuration-title">제품 구성 선택</h3>
    <p class="configuration-instructions">기기로움에 등록된 구성 중 하나를 선택하세요. 구성에 따라 옵션이 함께 달라질 수 있습니다.</p>
    <div v-if="shared.length" class="configuration-shared" :class="{'configuration-shared--stacked':shared.length > 2}">
      <span id="configuration-shared-title" class="configuration-shared-title">공통 사양</span>
      <dl class="configuration-shared-fields" aria-labelledby="configuration-shared-title">
        <div v-for="field in sharedFields" :key="field.key" class="configuration-shared-field">
          <dt>{{ field.label }}</dt>
          <dd>{{ field.text }}</dd>
        </div>
      </dl>
    </div>
    <div id="configuration-card-list" class="configuration-card-list">
      <button v-for="choice in visibleChoices" :key="choice.id" type="button" class="configuration-card"
        :aria-pressed="String(choice.id) === selectedId" :aria-disabled="selecting" @click="!selecting && $emit('choose', choice.id)">
        <span class="configuration-card-content">
          <span class="configuration-card-title">
            <span v-if="choice.color" class="configuration-color" :style="{backgroundColor:getColorSwatchHex(choice.color)}" aria-hidden="true"/>
            <span>{{ choice.title }}</span>
          </span>
          <span v-if="choice.identifier" class="configuration-identifier">{{ choice.identifier }}</span>
        </span>
        <span v-if="String(choice.id) === selectedId" class="configuration-selected" aria-hidden="true">선택됨</span>
      </button>
    </div>
    <button v-if="choices.length > initialCount" type="button" class="configuration-more" :aria-expanded="expanded"
      aria-controls="configuration-card-list" @click="expanded = !expanded">
      {{ expanded ? '구성 접기' : `전체 구성 보기 (${choices.length}개)` }}
    </button>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { getColorSwatchHex } from '../utils/deviceImages'

const props = defineProps({
  choices: { type:Array, required:true },
  shared: { type:Array, required:true },
  selectedId: { type:String, default:'' },
  selecting: Boolean,
})
defineEmits(['choose'])

const initialCount = 4
const expanded = ref(false)
const commonCapacityKeys = ['ram_gb', 'storage_gb']
const sharedFields = computed(() => [
  ...props.shared.filter(field => commonCapacityKeys.includes(field.key)),
  ...props.shared.filter(field => !commonCapacityKeys.includes(field.key)),
])

function fieldTitle(field) {
  if (field.text === '정보 없음') return `${field.label} 정보 없음`
  if (field.key === 'color' || field.key === 'storage_gb') return field.text
  if (field.key === 'gpu') {
    const appleCores = field.text.match(/^Apple M\d+ (\d+코어)(?: GPU)?$/)
    if (appleCores) return `${appleCores[1]} GPU`
  }
  return `${field.label} ${field.text}`
}

const visibleChoices = computed(() => {
  let choices = props.choices
  if (!expanded.value && choices.length > initialCount) {
    const selected = choices.find(choice => String(choice.id) === props.selectedId)
    choices = choices.slice(0, initialCount)
    if (selected && !choices.includes(selected)) choices[initialCount - 1] = selected
  }
  return choices.map(choice => {
    const color = choice.fields.find(field => field.key === 'color')
    const fields = color ? [color, ...choice.fields.filter(field => field !== color)] : choice.fields
    return {
      ...choice,
      color: color?.text === '정보 없음' ? '' : color?.text,
      title: fields.map(fieldTitle).join(' · '),
    }
  })
})
</script>

<style scoped>
.device-configuration-cards{width:100%;min-width:0;margin-bottom:22px;text-align:start;container-type:inline-size}
.device-configuration-cards h3{margin:0 0 6px;font-size:18px;font-weight:750}
.configuration-instructions{margin:0 0 12px;color:var(--text-sub);font-size:14px;line-height:1.6}
.configuration-shared{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin-bottom:12px;line-height:1.5}
.configuration-shared--stacked{flex-direction:column;align-items:stretch}
.configuration-shared-title{color:var(--text-sub);font-size:15px;font-weight:650}
.configuration-shared-fields{display:flex;flex-wrap:wrap;gap:4px 18px;min-width:0;max-width:100%;margin:0}
.configuration-shared:not(.configuration-shared--stacked) .configuration-shared-fields{flex:1 1 0}
.configuration-shared-field{display:flex;align-items:baseline;gap:6px;min-width:0;max-width:100%}
.configuration-shared-field dt{flex:none;color:var(--text-sub);font-size:14px;white-space:nowrap}
.configuration-shared-field dd{min-width:0;margin:0;color:var(--text);font-size:16px;font-weight:650;word-break:keep-all;overflow-wrap:anywhere}
.configuration-card-list{display:grid;gap:10px;grid-template-columns:minmax(0,1fr);grid-auto-rows:1fr}
.configuration-card{
  display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;
  min-width:0;min-height:60px;padding:10px 12px;border:1px solid var(--line2);border-radius:10px;
  background:var(--surface-white);color:var(--text);text-align:start;cursor:pointer;
}
.configuration-card:hover,.configuration-card[aria-pressed='true']{border-color:var(--acc)}
.configuration-card[aria-pressed='true']{background:color-mix(in srgb,var(--acc) 10%,var(--surface-white))}
.configuration-card[aria-disabled='true']{cursor:wait}
.configuration-card:focus-visible,.configuration-more:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.configuration-card-content{display:grid;min-width:0;gap:4px;overflow-wrap:anywhere}
.configuration-card-title{display:flex;align-items:center;gap:8px;min-width:0;font-size:15px;font-weight:700;line-height:1.5;word-break:keep-all}
.configuration-identifier{color:var(--text-sub);font-size:12px;line-height:1.4}
.configuration-color{flex:0 0 14px;height:14px;border:1px solid var(--text-sub);border-radius:50%}
.configuration-selected{
  justify-self:end;padding:3px 7px;border-radius:6px;
  background:color-mix(in srgb,var(--acc) 16%,transparent);color:var(--text);
  font-size:12px;font-weight:650;line-height:1.4;white-space:nowrap;
}
.configuration-more{
  min-height:44px;margin-top:10px;padding:6px 12px;border:1px solid var(--line2);border-radius:10px;
  background:var(--surface-white);color:var(--text);font-size:14px;cursor:pointer;
}
@container(min-width:480px){.configuration-card-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
