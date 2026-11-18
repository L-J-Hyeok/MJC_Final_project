<script setup>
import { computed } from 'vue'
import { buildShoppingMallLinks, resolveBrandInfo } from '../../utils/shopping.js'
import TechIcon from './TechIcon.vue'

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

const links = computed(() => {
  const info = resolveBrandInfo(props.brand)
  const baseLinks = buildShoppingMallLinks({
    name: props.name,
    brandName: info.name,
    brandSlug: info.slug,
    officialWebsite: info.officialWebsite,
  }).slice(0, 3)

  if (props.danawaUrl) {
    return baseLinks.map((mall) =>
      mall.id === 'danawa' ? { ...mall, url: props.danawaUrl } : mall,
    )
  }
  return baseLinks
})

function onAnchorClick(e) {
  if (props.stopPropagation) {
    e.stopPropagation()
  }
}
</script>

<template>
  <div class="mall-bar" :class="{ 'is-compact': compact }" aria-label="실시간 쇼핑몰 최저가 자동 검색">
    <span class="mall-bar__label">실시간 가격조회</span>
    <div class="mall-bar__links">
      <a
        v-for="mall in links"
        :key="mall.id"
        :href="mall.url"
        target="_blank"
        rel="noopener noreferrer"
        class="mall-chip"
        @click="onAnchorClick"
      >
        <TechIcon :name="mall.id" :size="11" />
        <span>{{ mall.shortLabel || (mall.id === 'danawa' ? '다나와' : mall.id === 'naver' ? '네이버' : '쿠팡') }}</span>
      </a>
    </div>
  </div>
</template>

<style scoped>
.mall-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  width: 100%;
  flex-wrap: wrap;
}

.mall-bar.is-compact {
  justify-content: center;
  gap: 6px;
  padding: 4px 0 6px;
}

.mall-bar__label {
  font-size: 12px;
  color: var(--mute, #71717a);
  font-weight: 600;
  white-space: nowrap;
}

.mall-bar__links {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  justify-content: center;
}

.mall-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 6px;
  border: 1px solid var(--hairline-strong, var(--line2, rgba(148, 163, 184, 0.28)));
  background: var(--g-alt, var(--card-inner, #f8fafc));
  color: var(--text, #111111);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none !important;
  white-space: nowrap;
  transition: border-color 0.15s ease, color 0.15s ease;
}

.mall-chip:hover {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
</style>
