<template>
  <section v-if="items.length" class="headline" aria-label="주요 기사" @focusin="focusEntered" @focusout="leaveFocus">
    <div class="headline-copy">
      <span class="section-kicker">주요 소식</span>
      <h1>IT 뉴스</h1>
      <p class="headline-intro">새로운 기기와 소프트웨어 업데이트 소식을 전합니다.</p>
      <div v-if="state.active" class="current-story" aria-live="off">
        <span class="current-category">{{ labels[state.active.product_category] || 'IT 소식' }}</span>
        <h2><router-link :to="articlePath(state.active)" class="headline-cta">{{ state.active.title }}</router-link></h2>
        <p>{{ intro(state.active) }}</p>
      </div>
    </div>
    <div ref="stage" class="card-stage" :class="{ 'is-flowing': canFlow, 'is-single-column': columns.length === 1, 'reduced-motion': state.reduced }"
      role="group" aria-label="헤드라인 카드">
      <div v-for="(column, columnIndex) in columns" :key="columnIndex" class="headline-track" :class="{ 'track-down': columnIndex === 1 }">
        <router-link v-for="(item, rowIndex) in column" :key="item.id" :to="articlePath(item)" class="headline-card"
          :class="{ 'is-front': item.id === state.active?.id && (columnIndex === 0 || !canFlow) }"
          :aria-current="item.id === state.active?.id && isReadable(columnIndex, rowIndex) ? 'true' : undefined"
          :tabindex="isReadable(columnIndex, rowIndex) ? undefined : -1"
          :aria-hidden="isReadable(columnIndex, rowIndex) ? undefined : 'true'">
          <NewsArticleImage :article="item" editorial hide-caption eager class="headline-photo" @unavailable="emit('photo-unavailable', $event)" />
          <div class="card-copy">
            <div class="card-heading">
              <span class="card-category-mark">{{ labels[item.product_category] || 'IT 소식' }}</span>
              <span class="card-open" aria-hidden="true">↗</span>
            </div>
            <span class="card-header-title">{{ item.title }}</span>
          </div>
        </router-link>
      </div>
    </div>
  </section>
</template>
<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import NewsArticleImage from './NewsArticleImage.vue'
import { createHeadlineRotation, isHeadlineReadingTarget } from '../utils/headlineRotation'
const props=defineProps({items:{type:Array,default:()=>[]},labels:{type:Object,default:()=>({})}})
const emit = defineEmits(['photo-unavailable'])
const state=ref({index:0,active:null,reduced:false})
const stage = ref(null)
const secondHalf = ref(false)
let progress = 0

function paintProgress(value) {
  progress = value
  secondHalf.value = value >= .5
  stage.value?.style.setProperty('--headline-flow-progress', value)
}

function scheduleMotion(advance, duration) {
  const clock = { frame: null, previousTime: null }
  function tick(time) {
    const delta = time - (clock.previousTime ?? time)
    clock.previousTime = time
    paintProgress(Math.min(1, progress + delta / duration))
    if (progress === 1) advance()
    else clock.frame = window.requestAnimationFrame(tick)
  }
  clock.frame = window.requestAnimationFrame(tick)
  return clock
}

const rotation = createHeadlineRotation({
  delay: 4500,
  schedule: scheduleMotion,
  cancel: clock => window.cancelAnimationFrame(clock.frame),
  onChange(next) {
    if (state.value.active?.id !== next.active?.id) paintProgress(0)
    state.value = next
  },
})
watch(() => props.items, items => {
  paintProgress(0)
  rotation.setItems(items)
}, { immediate: true })

const canFlow = computed(() => props.items.length >= 4)
const columns = computed(() => {
  const { items } = props
  if (!canFlow.value) return [items.slice(0, 2), items.slice(2)].filter(column => column.length)

  const { index } = state.value
  const articleAt = offset => items[(index + offset) % items.length]
  const right = items.length >= 6 ? 4 : 3
  // Both tracks advance by one card per tick. The third row is the incoming buffer.
  return [[0, 1, 2].map(articleAt), [right + 1, right, right - 1].map(articleAt)]
})

function isReadable(columnIndex, rowIndex) {
  if (!canFlow.value) return true
  const from = Number(columnIndex === 0 ? secondHalf.value : !secondHalf.value)
  return rowIndex >= from && rowIndex < from + 2
}
const articlePath=item=>'/news/'+encodeURIComponent(item.id)
const intro=item=>(item.excerpt||item.body||'').split(/\n\s*\n/)[0].replace(/^##\s+/,'')
function focusEntered(event) {
  rotation.setFlag('focused', event.target?.matches?.(':focus-visible') && isHeadlineReadingTarget(event.target))
}
function leaveFocus(event){if(!event.currentTarget.contains(event.relatedTarget))rotation.setFlag('focused',false)}
let media
const visibilityChanged=()=>rotation.setFlag('hidden',document.hidden)
const motionChanged = event => {
  rotation.setFlag('reduced', event.matches)
  if (event.matches) paintProgress(0)
}
onMounted(() => {
  media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  if (media) {
    motionChanged(media)
    media.addEventListener?.('change', motionChanged)
  }
  document.addEventListener('visibilitychange', visibilityChanged)
  visibilityChanged()
  rotation.setFlag('running', true)
})
onBeforeUnmount(() => {
  rotation.dispose()
  media?.removeEventListener?.('change', motionChanged)
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>
<style scoped>
.headline { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 12px; margin-bottom: 36px; padding: 26px 0 18px; min-width: 0; }
.headline-copy { min-width: 0; overflow-wrap: anywhere; }
.section-kicker, .current-category { color: var(--acc2); font-size: 12px; font-weight: 700; }
.headline h1 { margin: 8px 0 10px; color: var(--text); font-size: clamp(34px, 4.5vw, 52px); letter-spacing: -.045em; line-height: 1.15; }
.headline-intro, .current-story p { margin: 0; color: var(--text-sub); font-size: 14px; line-height: 1.7; }
.current-story { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line); }
.current-story h2 { margin: 6px 0 8px; color: var(--text); font-size: clamp(19px, 2.15vw, 25px); line-height: 1.45; letter-spacing: -.03em; }
.headline-cta { color: inherit; text-decoration: none; }
.headline-cta:hover, .headline-card:hover .card-header-title { text-decoration: underline; text-underline-offset: 3px; }

.card-stage {
  --headline-card-gap: 12px;
  --headline-card-height: clamp(172px, 43vw, 192px);
  --headline-card-step: calc(var(--headline-card-height) + var(--headline-card-gap));
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--headline-card-gap);
  min-width: 0;
}
.card-stage.is-flowing {
  block-size: calc(2 * var(--headline-card-height) + var(--headline-card-gap));
  overflow: hidden;
  overflow: clip;
  mask-image: linear-gradient(to bottom, transparent, #000 14px, #000 calc(100% - 14px), transparent);
}
.headline-track {
  display: grid;
  grid-auto-rows: var(--headline-card-height);
  align-self: start;
  gap: var(--headline-card-gap);
  min-width: 0;
}
.is-flowing .headline-track {
  transform: translate3d(0, calc(-1 * var(--headline-card-step) * var(--headline-flow-progress, 0)), 0);
}
.is-flowing .track-down {
  transform: translate3d(0, calc(var(--headline-card-step) * (var(--headline-flow-progress, 0) - 1)), 0);
}
.is-flowing .track-down { display: none; }
.headline-card {
  position: relative;
  display: grid;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--line2);
  border-radius: 16px;
  background: var(--surface-white);
  color: var(--text);
  text-decoration: none;
  overflow-wrap: anywhere;
  transition: border-color .2s ease, box-shadow .2s ease;
}
.headline-card.is-front {
  border-color: var(--acc2);
  border-color: color-mix(in srgb, var(--acc2) 68%, var(--line2));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--acc2) 10%, transparent);
}
.headline-card:hover, .headline-card:focus-visible { border-color: var(--acc2); }
/* Preserve room for longer headlines on narrow cards. */
.headline-card:has(.headline-photo) {
  grid-template-rows: minmax(0, 7fr) minmax(max-content, 3fr);
}
.headline-card .headline-photo {
  contain: size;
  min-width: 0;
  background: var(--fill);
  border-bottom: 1px solid var(--line);
}
.headline-photo :deep(img) { box-sizing: border-box; object-fit: contain; }
.card-copy { display: grid; align-content: center; min-width: 0; gap: 2px; padding: 5px 10px 6px; }
.headline-card:not(:has(.headline-photo)) .card-copy { gap: 7px; padding: 14px; }
.card-heading { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.card-category-mark { color: var(--acc2); font-size: 10px; font-weight: 750; line-height: 1.2; }
.card-header-title { color: var(--text); font-size: 14px; font-weight: 700; line-height: 1.25; word-break: keep-all; }
.headline-card:not(:has(.headline-photo)) .card-header-title { font-size: 16px; }
.card-open { color: var(--acc2); font-size: 13px; line-height: 1; }
.headline :focus-visible { outline: 2px solid var(--acc2); outline-offset: 3px; }
.headline .headline-card:focus-visible { outline-offset: -3px; }
.card-stage:focus-within, .card-stage.reduced-motion { mask-image: none; }
@media (min-width: 761px) {
  .headline { grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); align-items: center; gap: clamp(20px, 4vw, 48px); padding-top: 36px; }
  .card-stage { --headline-card-height: clamp(180px, 18vw, 204px); grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .card-stage.is-single-column { grid-template-columns: minmax(0, 1fr); }
  .is-flowing .track-down { display: grid; }
}
.reduced-motion .headline-card { transition: none; }
@media (prefers-reduced-motion: reduce) {
  .card-stage .headline-card { transition: none; }
}
</style>
