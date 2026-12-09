<template>
  <div class="detailed-toggle-wrap">
    <button
      type="button"
      class="detail-specs-btn"
      aria-haspopup="dialog"
      aria-controls="compare-detailed-specs"
      @click="modal.open($event.currentTarget)"
    >
      <span>상세 사양표 보기</span>
      <span class="btn-meta">({{ sectionCount }}개 영역)</span>
      <span aria-hidden="true">↗</span>
    </button>
  </div>
  <DeviceSpecsModal ref="modal" class="comparison-specs-modal" :model-name="label + ' 비교'" option-label="" id-prefix="compare" wide>
    <div v-if="canFilter" class="compare-spec-tools">
      <button type="button" class="compare-spec-filter" :aria-pressed="diffOnly" @click="diffOnly = !diffOnly">
        차이 있는 항목만 보기
      </button>
    </div>
    <slot />
  </DeviceSpecsModal>
</template>

<script setup>
import { ref } from 'vue'
import DeviceSpecsModal from './DeviceSpecsModal.vue'

defineProps({
  label: { type: String, required: true },
  sectionCount: { type: Number, required: true },
  canFilter: { type: Boolean, default: true }
})
const diffOnly = defineModel('diffOnly', { type: Boolean, default: false })
const modal = ref(null)
</script>

<style scoped>
.detailed-toggle-wrap {
  display: flex;
  justify-content: center;
  padding: 12px 0 32px;
}
.detail-specs-btn,
.compare-spec-filter {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-height: 46px;
  padding: 12px 20px;
  border: 1px solid var(--line2);
  border-radius: 12px;
  background: var(--surface-white);
  color: var(--text);
  font-weight: 650;
  cursor: pointer;
}
.detail-specs-btn { font-size: 15px; }
.btn-meta { color: var(--text-sub); font-size: 13px; }
.detail-specs-btn:hover,
.compare-spec-filter:hover { border-color: var(--acc2); }
.detail-specs-btn:focus-visible,
.compare-spec-filter:focus-visible { outline: 2px solid var(--acc2); outline-offset: 2px; }
.compare-spec-tools { padding: 12px 0; }
.compare-spec-filter { font-size: 14px; }
.compare-spec-filter[aria-pressed="true"] { background: var(--fill2); border-color: var(--acc2); }
.comparison-specs-modal :deep(.comparison-lead-cell) {
  background: var(--compare-lead-cell, #e0f2fe);
  box-shadow: inset 3px 0 0 var(--compare-lead-stroke, #0284c7);
  font-weight: 700;
}
.comparison-specs-modal :deep(.cell-lead-tag) {
  display: inline-flex;
  align-items: center;
  margin-inline: 4px;
  padding: 1px 7px;
  border-radius: 9999px;
  color: #082f49;
  background: var(--compare-lead-badge, #bae6fd);
  font-size: 11px;
  font-weight: 750;
  white-space: nowrap;
}
</style>
