<template>
  <dialog
    :id="`${idPrefix}-detailed-specs`"
    ref="dialog"
    class="spec-modal"
    :class="{ 'spec-modal--wide': wide }"
    aria-modal="true"
    :aria-labelledby="`${idPrefix}-specs-title`"
    :aria-describedby="optionLabel ? `${idPrefix}-specs-option` : undefined"
    @cancel.prevent="close"
    @close="restore"
    @click="backdrop"
  >
    <header class="spec-modal-header">
      <div class="spec-modal-heading">
        <h2 :id="`${idPrefix}-specs-title`">{{ modelName }} 상세 사양</h2>
        <p v-if="optionLabel" :id="`${idPrefix}-specs-option`">{{ optionLabel }}</p>
      </div>
      <button ref="closeButton" type="button" class="spec-modal-close" aria-label="상세 사양표 닫기" autofocus @click="close"><span aria-hidden="true">×</span></button>
    </header>
    <div class="spec-modal-body" tabindex="0" role="region" aria-label="상세 사양과 출처"><slot/></div>
  </dialog>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'

defineProps({
  modelName: { type: String, required: true },
  optionLabel: { type: String, default: '모델 공통 사양' },
  idPrefix: { type: String, default: 'device' },
  wide: { type: Boolean, default: false }
})
const dialog = ref(null), closeButton = ref(null)
let trigger = null, unlock = null

function open(button) {
  if (!dialog.value || dialog.value.open) return
  trigger = button || document.activeElement
  const x = window.scrollX, y = window.scrollY
  // Native modal dialogs keep focus inside and make the rest of the page inert.
  // Keep the dialog in the page tree so live theme tokens are inherited.
  dialog.value.showModal()
  const root = document.documentElement, body = document.body
  const save = (style, keys) => keys.map(key => [key, style.getPropertyValue(key), style.getPropertyPriority(key)])
  const bodyStyles = save(body.style, ['position', 'top', 'left', 'width', 'overflow', 'box-sizing', 'padding-right'])
  const rootStyles = save(root.style, ['overflow', 'scroll-behavior'])
  const scrollbar = Math.max(0, window.innerWidth - root.clientWidth)
  const padding = window.getComputedStyle(body).paddingRight
  root.style.setProperty('overflow', 'hidden')
  root.style.setProperty('scroll-behavior', 'auto')
  body.style.setProperty('position', 'fixed')
  body.style.setProperty('top', `${-y}px`)
  body.style.setProperty('left', `${-x}px`)
  body.style.setProperty('width', '100%')
  body.style.setProperty('overflow', 'hidden')
  body.style.setProperty('box-sizing', 'border-box')
  if (scrollbar) body.style.setProperty('padding-right', `calc(${padding} + ${scrollbar}px)`)
  unlock = () => {
    const reset = (style, values) => values.forEach(([key, value, priority]) => value ? style.setProperty(key, value, priority) : style.removeProperty(key))
    reset(body.style, bodyStyles)
    // Restore the position before restoring a possible smooth-scroll setting.
    window.scrollTo(x, y)
    reset(root.style, rootStyles)
  }
  closeButton.value?.focus({ preventScroll: true })
}
function restore() {
  if (!unlock || dialog.value?.open) return
  const release = unlock
  unlock = null
  release()
  if (trigger?.isConnected) trigger.focus({ preventScroll: true })
  trigger = null
}
function close() {
  if (dialog.value?.open) dialog.value.close()
  restore()
}
function backdrop(event) {
  if (event.target !== dialog.value) return
  const bounds = dialog.value.getBoundingClientRect()
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close()
}
onBeforeUnmount(close)
defineExpose({ open, close })
</script>

<style scoped>
.spec-modal{width:min(760px,calc(100% - 32px));max-width:none;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);margin:auto;padding:0;border:1px solid var(--line2);border-radius:20px;background:var(--surface-white);color:var(--text);font:inherit;overflow:hidden;overflow-wrap:anywhere}
.spec-modal--wide{width:min(1120px,calc(100% - 32px))}
.spec-modal[open]{display:flex;flex-direction:column}
.spec-modal::backdrop{background:color-mix(in srgb,var(--bg) 78%,transparent)}
.spec-modal-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-shrink:0;padding:24px;border-bottom:1px solid var(--line)}
.spec-modal-heading{min-width:0}.spec-modal-heading h2{margin:0;font-size:22px;line-height:1.5;letter-spacing:-.025em}.spec-modal-heading p{margin:6px 0 0;font-size:14px;line-height:1.7;color:var(--text-sub)}
.spec-modal-close{display:grid;place-items:center;flex-shrink:0;width:44px;height:44px;border:1px solid var(--line2);border-radius:50%;background:var(--surface-white);color:var(--text);font-size:28px;line-height:1;cursor:pointer}.spec-modal-close:hover{border-color:var(--acc2);color:var(--acc2)}
.spec-modal-body{min-height:0;padding:0 24px 24px;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
.spec-modal-close:focus-visible,.spec-modal-body:focus-visible{outline:2px solid var(--acc2);outline-offset:-4px}
@media(max-width:480px){.spec-modal{width:calc(100% - 20px);max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);border-radius:16px}.spec-modal-header{padding:16px;gap:12px}.spec-modal-heading h2{font-size:19px}.spec-modal-body{padding:0 16px 16px}}
</style>
