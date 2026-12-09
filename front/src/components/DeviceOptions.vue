<template>
  <div ref="optionsPanel" class="variant-selectors-panel">
    <div class="variant-options-grid" :class="{'variant-options-grid--adaptive':category!=='smartphone','variant-options-grid--compact':category==='speaker' || compactWatchOptions,'variant-options-grid--watch':compactWatchOptions,'variant-options-grid--laptop':category==='laptop'}" :style="{'--option-columns':adaptiveLayout.columns}">
      <div v-for="group in optionGroups" :key="group.key" :class="['variant-selector-group',{'variant-selector-group--wide':group.wide}]" :style="{'--option-desktop-span':group.desktopSpan,'--option-mobile-span':group.mobileSpan,'--option-span':group.span}" role="group" :aria-label="modelName+' '+group.label+' 선택'">
        <span class="variant-group-label">{{ group.label }}</span>
        <div class="variant-chip-list" :class="{'variant-chip-list--colors':group.key==='color' && group.values.length>1}" :style="group.key==='color' ? {'--color-columns':colorLayout.columns} : undefined">
          <button v-for="({value,available},index) in group.options" :key="String(value)" type="button"
            :class="['variant-pill-btn',{active:isActive(group.key,value),'is-unavailable':!available,'color-row-start':group.key==='color' && colorLayout.starts.includes(index)}]"
            :aria-pressed="isActive(group.key,value)" :disabled="selecting || !available"
            :title="!available ? '현재 선택한 옵션과 조합할 수 없어요.' : undefined"
            @click="available && !selecting && $emit('choose',group.key,value)">
            <span v-if="group.key==='color'" class="color-swatch-dot" :style="{backgroundColor:getColorSwatchHex(String(value))}" aria-hidden="true"/>
            <span class="variant-option-value">{{ optionText(group.key,value) }}</span>
          </button>
        </div>
      </div>
    </div>
    <p v-if="notice && (sku || !configurationChoices.length)" class="option-notice" role="status">{{ notice }}</p>
    <p v-if="selecting" class="option-notice" role="status">선택한 옵션을 확인하고 있습니다.</p>
    <div v-if="configurationChoices.length" class="exact-options">
      <details class="configuration-picker" :open="configurationChoices.length<=4">
        <summary><span>구성으로 한 번에 선택</span><span class="configuration-count">{{ configurationChoices.length }}개</span><span class="configuration-chevron" aria-hidden="true">⌄</span></summary>
        <p class="configuration-help">옵션 칩으로 구분하기 어려운 구성은 여기에서 선택하세요.</p>
        <div class="configuration-grid" role="group" aria-label="실제 제품 구성 선택">
          <button v-for="choice in configurationChoices" :key="choice.id" type="button" class="variant-pill-btn configuration-btn" :disabled="selecting" :aria-pressed="String(sku?.sku_id) === String(choice.id)" :aria-label="modelName+' · '+choice.description+' 선택'" @click="$emit('choose-exact',choice.id)">
            <span class="configuration-fields"><span v-for="field in choice.fields" :key="field.key" class="configuration-field"><span class="configuration-label">{{ field.label }}</span><span class="configuration-value"><span v-if="field.key==='color'" class="color-swatch-dot" :style="{backgroundColor:getColorSwatchHex(field.text)}" aria-hidden="true"/>{{ field.text }}</span></span></span>
            <span v-if="!choice.fields.length" class="configuration-value">선택한 옵션과 일치하는 구성</span>
            <span v-if="choice.identifier" class="configuration-identifier">{{ choice.identifier }}</span>
            <span class="configuration-action">{{ String(sku?.sku_id) === String(choice.id) ? '선택됨' : '이 구성 선택' }} <span aria-hidden="true">↗</span></span>
          </button>
        </div>
      </details>
    </div>
    <button v-if="canReset" type="button" class="reset-options" :disabled="selecting" @click="$emit('reset')">옵션 다시 선택</button>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { optionText, detailOptionLayout, responsiveDetailOptionLayout, detailExactConfigurationChoices, colorOptionLayout } from '../utils/deviceDetailOptions'
import { getColorSwatchHex } from '../utils/colorSwatch'

const props = defineProps({
  category: {type:String,default:''},
  modelName: {type:String,required:true},
  groups: {type:Array,required:true},
  sku: {type:Object,default:null},
  isActive: {type:Function,required:true},
  plan: {type:Function,required:true},
  selecting: Boolean,
  notice: {type:String,default:''},
  remainingSkus: {type:Array,default:()=>[]},
  hasPending: Boolean,
})
defineEmits(['choose','choose-exact','reset'])
const optionsPanel=ref(null),panelWidth=ref(0)
const compactWatchOptions=computed(()=>props.category==='smartwatch' &&
  props.groups.every(group=>group.values.length===1))
const adaptiveLayout=computed(()=>responsiveDetailOptionLayout(props.groups,panelWidth.value,{
  maxColumns:props.category==='laptop' ? 2 : 4,
}))
const layoutGroups=computed(()=>props.category==='smartphone'?detailOptionLayout(props.groups):adaptiveLayout.value.groups)
const optionGroups=computed(()=>layoutGroups.value.map(group=>({
  ...group,
  options:group.values.map(value=>({value,available:Boolean(props.plan(group.key,value))})),
})))
const canReset=computed(()=>props.hasPending || (props.sku && optionGroups.value.some(group=>
  group.options.some(option=>!option.available),
)))
const colorLayout=computed(()=>{
  const group = layoutGroups.value.find(option => option.key === 'color')
  if (!group) return { columns:1, starts:[] }
  const width = panelWidth.value || 480
  const columns = props.category === 'smartphone' ? (width <= 300 ? 1 : 6) : adaptiveLayout.value.columns
  const span = props.category === 'smartphone' ? (width <= 300 ? 1 : width >= 560 ? group.desktopSpan : group.mobileSpan) : group.span
  // Use the color group's share of the grid, rather than the whole options panel.
  const track = (width - 16 * (columns - 1)) / columns
  const available = props.category === 'speaker' ? width : track * span + 16 * (span - 1)
  return colorOptionLayout(group.values, available)
})
const configurationChoices=computed(()=>detailExactConfigurationChoices(props.groups,props.remainingSkus))
let resizeObserver
function measurePanel(){panelWidth.value=optionsPanel.value?.getBoundingClientRect?.().width || 0}
onMounted(()=>{
  measurePanel()
  if(typeof ResizeObserver!=='undefined'){
    resizeObserver=new ResizeObserver(entries=>{panelWidth.value=entries[0]?.contentRect.width || 0})
    resizeObserver.observe(optionsPanel.value)
  }else if(typeof window!=='undefined')window.addEventListener('resize',measurePanel)
})
onBeforeUnmount(()=>{
  resizeObserver?.disconnect()
  if(typeof window!=='undefined')window.removeEventListener('resize',measurePanel)
})
</script>

<style scoped>
.variant-selectors-panel{
  --option-group-gap:16px;
  --option-label-gap:6px;
  --option-chip-gap:8px;
  --option-chip-padding:10px 15px;
  width:100%;min-width:0;container-type:inline-size;display:grid;gap:var(--option-group-gap);margin-bottom:22px;text-align:start;
}
.variant-options-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:var(--option-group-gap);align-items:start;min-width:0}
.variant-selector-group{grid-column:span var(--option-mobile-span);display:grid;justify-items:start;align-content:start;gap:var(--option-label-gap);min-width:0}
.variant-group-label{min-height:21px;font-size:14px;line-height:1.5;font-weight:650;color:var(--text2);overflow-wrap:anywhere}
.variant-chip-list{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:flex-start;gap:var(--option-chip-gap);min-width:0;max-width:100%}
.variant-chip-list--colors{
  display:grid;
  grid-template-columns:repeat(var(--color-columns),minmax(0,max-content));
  align-items:stretch;
  justify-items:start;
}
.variant-chip-list--colors .color-row-start{grid-column-start:1}
.variant-pill-btn{box-sizing:border-box;display:inline-flex;align-items:center;gap:7px;min-height:44px;min-width:0;max-width:100%;padding:var(--option-chip-padding);border:1px solid var(--line2);background:var(--surface-white);color:var(--text2);font-size:14px;font-weight:600;line-height:1.5;border-radius:10px;white-space:normal;text-align:start;cursor:pointer}
.variant-option-value{min-width:0;word-break:keep-all;overflow-wrap:anywhere}
.variant-pill-btn.active{background:var(--acc,#0077ff);border-color:var(--acc,#0077ff);color:#ffffff}
.variant-pill-btn:not(:disabled):hover{border-color:var(--text-sub)}
.variant-pill-btn:disabled{opacity:.45;cursor:not-allowed}
.variant-pill-btn.is-unavailable{
  background:color-mix(in srgb,var(--surface-white) 90%,var(--text-sub));
  border-color:var(--line);color:var(--text-sub);opacity:1;
}
.variant-pill-btn.active{
  --swatch-outer:#ffffff;
  --swatch-inner:var(--acc,#0077ff);
}
.color-swatch-dot{
  box-sizing:border-box;
  width:16px;
  height:16px;
  flex:0 0 16px;
  border-radius:50%;
  /* The outer ring contrasts with the button. The two tones outline any fill. */
  border:1px solid var(--swatch-outer,var(--text));
  box-shadow:inset 0 0 0 1px var(--swatch-inner,var(--bg));
}
.variant-pill-btn:disabled:has(.color-swatch-dot){opacity:1}
.variant-pill-btn:disabled:not(.is-unavailable):has(.color-swatch-dot) .variant-option-value{
  color:color-mix(in srgb,currentColor 62%,transparent);
}
.configuration-btn:disabled:has(.color-swatch-dot) .configuration-value{
  color:color-mix(in srgb,var(--text2) 62%,transparent);
}
.configuration-btn:disabled:has(.color-swatch-dot) .configuration-label,
.configuration-btn:disabled:has(.color-swatch-dot) .configuration-action,
.configuration-btn:disabled:has(.color-swatch-dot) .configuration-identifier{
  color:color-mix(in srgb,var(--text-sub) 62%,transparent);
}
.option-notice,.exact-options p{font-size:13px;line-height:1.8;color:var(--text-sub);max-width:100%;margin:6px 0;overflow-wrap:anywhere}
.exact-options{min-width:0;border-top:1px solid var(--line);padding-top:16px}
.configuration-picker{min-width:0}
.configuration-picker summary{display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;list-style:none;font-size:14px;font-weight:650;color:var(--text2);border-radius:8px}
.configuration-picker summary::-webkit-details-marker{display:none}
.configuration-count{font-size:12px;font-weight:500;color:var(--text-sub);border:1px solid var(--line2);border-radius:999px;padding:1px 8px}
.configuration-chevron{margin-left:auto;font-size:18px;color:var(--text-sub)}
.configuration-picker[open] .configuration-chevron{transform:rotate(180deg)}
.configuration-help{margin:0 0 12px!important}
.configuration-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;min-width:0}
.configuration-btn{width:100%;height:100%;display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:14px;border-radius:14px;overflow-wrap:anywhere;font-weight:500}
.configuration-btn:not(:disabled):hover{border-color:var(--acc)}
.configuration-fields{display:grid;gap:8px}
.configuration-field{display:grid;gap:3px;min-width:0}
.configuration-label{font-size:12px;font-weight:500;color:var(--text-sub)}
.configuration-value{display:flex;align-items:center;gap:6px;min-width:0;font-size:14px;line-height:1.6;font-weight:650;white-space:normal;overflow-wrap:anywhere}
.configuration-identifier{font-size:12px;line-height:1.6;color:var(--text-sub);overflow-wrap:anywhere}
.configuration-action{display:flex;justify-content:space-between;gap:8px;margin-top:auto;padding-top:8px;border-top:1px solid var(--line);font-size:12px;color:var(--text-sub)}
.configuration-picker summary:focus-visible{outline:2px solid var(--text);outline-offset:4px}
@container(max-width:400px){.configuration-grid{grid-template-columns:minmax(0,1fr)}}
.reset-options{justify-self:start;font-size:13px;min-height:44px;text-decoration:underline;color:var(--text2)}
button:focus-visible{outline:2px solid var(--text);outline-offset:4px}
@container(min-width:560px){.variant-selector-group{grid-column:span var(--option-desktop-span)}}
.variant-options-grid--adaptive{grid-template-columns:repeat(var(--option-columns),minmax(0,1fr))}
.variant-options-grid--adaptive .variant-selector-group{grid-column:span var(--option-span)}
.variant-options-grid--adaptive .variant-pill-btn{padding:10px 12px}
.variant-options-grid--laptop .variant-option-value{text-wrap:balance;word-break:keep-all}
@container(max-width:300px){.variant-options-grid,.variant-options-grid--adaptive{grid-template-columns:minmax(0,1fr)}.variant-options-grid .variant-selector-group{grid-column:auto}}
.variant-options-grid--compact{
  display:flex;
  flex-wrap:wrap;
  align-items:flex-start;
}
.variant-options-grid--compact .variant-selector-group{
  flex:0 0 auto;
  width:max-content;
  max-width:100%;
}
.variant-options-grid--watch{
  column-gap:clamp(8px,3cqi,20px);
}
@container(max-width:380px){
  .variant-options-grid--watch{column-gap:8px}
  .variant-options-grid--watch .variant-group-label{font-size:13px}
  .variant-options-grid--watch .variant-pill-btn{padding-inline:8px}
}
</style>
