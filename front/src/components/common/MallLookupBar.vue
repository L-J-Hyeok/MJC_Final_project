<script setup>
import { computed } from 'vue'
import { buildDanawaSearchUrl } from '../../utils/shopping.js'
import { getDanawaProductUrl } from '../../utils/priceDisplay.js'

const props = defineProps({
  name: {
    type: String,
    required: true,
  },
  brand: {
    type: String,
    default: '',
  },
  danawaUrl: {
    type: String,
    default: null,
  },
  compact: {
    type: Boolean,
    default: false,
  },
  stopPropagation: {
    type: Boolean,
    default: false,
  },
})

const link = computed(() => getDanawaProductUrl({ danawa_product_url: props.danawaUrl }) ||
  buildDanawaSearchUrl({ name: props.name, brand: props.brand }))

function onAnchorClick(e) {
  if (props.stopPropagation) {
    e.stopPropagation()
  }
}
</script>

<template>
  <div class="mall-bar" :class="{ 'is-compact': compact }">
    <a
      :href="link"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="실시간 가격조회 · 다나와 새 탭"
      class="mall-price-link"
      @click="onAnchorClick"
    >
      실시간 가격조회
    </a>
  </div>
</template>

<style scoped>
.mall-bar {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 6px 0;
}

.mall-bar.is-compact {
  justify-content: center;
  padding: 4px 0 6px;
}

.mall-price-link {
  display: inline-flex;
  align-items: center;
  padding: 5px 11px;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 9999px;
  background: var(--card-inner, #ffffff);
  color: var(--text2, #3f3f46);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.4;
  text-decoration: none;
  white-space: nowrap;
}

.mall-price-link:hover,
.mall-price-link:focus-visible {
  border-color: var(--acc, #111111);
  color: var(--text, #111111);
  text-decoration: underline;
}

.mall-price-link:focus-visible {
  outline: 2px solid var(--acc2, #0284c7);
  outline-offset: 2px;
}
</style>
