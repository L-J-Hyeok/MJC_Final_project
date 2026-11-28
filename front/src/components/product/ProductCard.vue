<script setup>
import { computed, ref } from 'vue'
import { useCompareStore, useSavedStore } from '../../composables/useCatalogStore.js'
import MallLookupBar from '../common/MallLookupBar.vue'
import TechIcon from '../common/TechIcon.vue'
import { deviceInfoRoute } from '../../utils/communityPresentation'

const props = defineProps({
  product: {
    type: Object,
    required: true,
  },
})

const compareStore = useCompareStore()
const savedStore = useSavedStore()
const feedbackMsg = ref(null)
const hasImgError = ref(false)

const inCompare = computed(() => compareStore.has(props.product.slug))
const dbCategory = computed(
  () => props.product.category?.dbCategory || props.product.category?.slug || 'smartphone',
)
const isCategoryLocked = computed(
  () => compareStore.category !== null && compareStore.category !== dbCategory.value,
)
const detailRoute = computed(() => deviceInfoRoute({
  category: dbCategory.value,
  model_id: props.product.modelId,
  variant_id: props.product.defaultVariantId,
  sku_id: props.product.compareRoute?.query?.sku_id,
}))
const isSaved = computed(() => savedStore.has(props.product.slug))

function formatKrw(amount) {
  if (amount === null || amount === undefined) return '가격 정보 확인 중'
  return `₩${Number(amount).toLocaleString('ko-KR')}`
}

function toggleCompare(e) {
  e.preventDefault()
  e.stopPropagation()

  if (inCompare.value) {
    compareStore.remove(props.product.slug)
    feedbackMsg.value = null
    return
  }

  const res = compareStore.toggle({
    id: props.product.id,
    slug: props.product.slug,
    name: props.product.name,
    category: dbCategory.value,
    variantId: props.product.defaultVariantId,
    modelId: props.product.modelId,
  })

  if (!res.ok) {
    if (res.reason === 'different_category') {
      feedbackMsg.value = '동일 제품군 기기끼리만 비교함에 담을 수 있습니다.'
    } else if (res.reason === 'max_reached') {
      feedbackMsg.value = '비교함에는 최대 3개 기기까지 담을 수 있습니다.'
    }
  } else {
    feedbackMsg.value = null
  }
}

function toggleBookmark(e) {
  e.preventDefault()
  e.stopPropagation()
  savedStore.toggle({
    id: props.product.id,
    slug: props.product.slug,
    name: props.product.name,
    brandName: props.product.brand?.name,
    categorySlug: dbCategory.value,
    categoryName: props.product.category?.name,
    variantId: props.product.defaultVariantId ?? null,
    modelId: props.product.modelId ?? null,
    priceKrw: props.product.currentLowestPriceKrw ?? props.product.launchPriceKrw ?? null,
    thumbnailUrl: props.product.thumbnailUrl,
    compareRoute: props.product.compareRoute,
  })
}
</script>

<template>
  <article class="pcard" :class="{ 'is-selected': inCompare }">
    <RouterLink :to="detailRoute" class="pcard__link">
      <div class="pcard__stage" :data-brand="product.brand?.slug">
        <div class="pcard__stage-top">
          <span class="pcard__brand" :data-brand="product.brand?.slug">
            <TechIcon :name="product.brand?.slug || 'os'" :size="12" />
            <span>{{ product.brand?.name }}</span>
          </span>
          <span class="pcard__code num">{{ product.baseModelNumber || product.series || product.category?.name }}</span>
        </div>

        <img
          v-if="product.thumbnailUrl && !hasImgError"
          :src="product.thumbnailUrl"
          :alt="product.name"
          class="pcard__img"
          loading="lazy"
          decoding="async"
          @error="hasImgError = true"
        />

        <!-- Hardware CAD Silhouette Render when official image is not attached or fails -->
        <div v-else class="pcard__cad" aria-hidden="true">
          <svg
            v-if="dbCategory === 'smartphone'"
            viewBox="0 0 120 140"
            class="cad-svg"
            fill="none"
          >
            <rect x="31" y="10" width="58" height="120" rx="10" stroke="currentColor" stroke-width="1.5" />
            <rect x="35" y="14" width="50" height="112" rx="7" stroke="currentColor" stroke-opacity="0.35" />
            <rect x="51" y="18" width="18" height="4" rx="2" fill="currentColor" fill-opacity="0.45" />
            <circle cx="44" cy="28" r="4" stroke="currentColor" stroke-opacity="0.5" />
            <circle cx="44" cy="39" r="4" stroke="currentColor" stroke-opacity="0.5" />
          </svg>

          <svg
            v-else-if="dbCategory === 'tablet'"
            viewBox="0 0 160 120"
            class="cad-svg"
            fill="none"
          >
            <rect x="18" y="14" width="124" height="92" rx="8" stroke="currentColor" stroke-width="1.5" />
            <rect x="24" y="20" width="112" height="80" rx="4" stroke="currentColor" stroke-opacity="0.35" />
            <circle cx="80" cy="17" r="1.5" fill="currentColor" fill-opacity="0.6" />
          </svg>

          <svg
            v-else-if="dbCategory === 'laptop'"
            viewBox="0 0 160 120"
            class="cad-svg"
            fill="none"
          >
            <rect x="30" y="15" width="100" height="66" rx="4" stroke="currentColor" stroke-width="1.5" />
            <rect x="34" y="19" width="92" height="58" rx="2" stroke="currentColor" stroke-opacity="0.35" />
            <path d="M 18,85 L 142,85 L 150,98 L 10,98 Z" stroke="currentColor" stroke-width="1.5" />
            <rect x="65" y="88" width="30" height="6" rx="1.5" stroke="currentColor" stroke-opacity="0.5" />
          </svg>

          <svg
            v-else-if="dbCategory === 'earbuds' || dbCategory === 'speaker' || dbCategory === 'audio'"
            viewBox="0 0 140 140"
            class="cad-svg"
            fill="none"
          >
            <path d="M 35,70 C 35,30 105,30 105,70" stroke="currentColor" stroke-width="2" />
            <rect x="25" y="65" width="20" height="36" rx="10" stroke="currentColor" stroke-width="1.5" />
            <rect x="95" y="65" width="20" height="36" rx="10" stroke="currentColor" stroke-width="1.5" />
          </svg>

          <svg v-else viewBox="0 0 120 140" class="cad-svg" fill="none">
            <path d="M46 12H74L77 34H43L46 12Z" stroke="currentColor" stroke-opacity="0.4" />
            <path d="M43 106H77L74 128H46L43 106Z" stroke="currentColor" stroke-opacity="0.4" />
            <rect x="34" y="32" width="52" height="74" rx="14" stroke="currentColor" stroke-width="1.5" />
            <rect x="39" y="37" width="42" height="64" rx="10" stroke="currentColor" stroke-opacity="0.35" />
            <rect x="86" y="48" width="3" height="12" rx="1.5" fill="currentColor" fill-opacity="0.6" />
          </svg>
        </div>
      </div>

      <div class="pcard__body">
        <div class="pcard__kicker">
          <span>{{ product.category?.name }}<template v-if="product.series"> · {{ product.series }}</template></span>
          <span class="num">{{ product.releaseDate }}</span>
        </div>

        <h3 class="pcard__title">{{ product.name }}</h3>

        <dl class="pcard__specs">
          <div class="pcard__spec-item">
            <dt>모델 번호 / 구분</dt>
            <dd class="num">{{ product.baseModelNumber || product.category?.name || '공식 모델' }}</dd>
          </div>
          <div v-if="product.currentLowestPriceKrw || product.launchPriceKrw" class="pcard__spec-item">
            <dt>공식/참고 가격</dt>
            <dd class="num pcard__price">{{ formatKrw(product.currentLowestPriceKrw ?? product.launchPriceKrw) }}</dd>
          </div>
          <div v-else class="pcard__spec-item">
            <dt>공식/참고 가격</dt>
            <dd class="num pcard__price-muted">실시간 시세 확인</dd>
          </div>
        </dl>
      </div>
    </RouterLink>

    <div class="pcard__foot">
      <div class="pcard__malls">
        <MallLookupBar
          :name="product.name"
          :brand="product.brand?.name || product.brand?.slug || ''"
          stop-propagation
        />
      </div>

      <div class="pcard__action-row">
        <RouterLink :to="product.compareRoute" class="btn btn--secondary pcard__compare-link" :aria-label="product.name + ' 비교하기'">비교하기</RouterLink>
        <button
          type="button"
          class="btn pcard__compare-btn"
          :class="inCompare ? 'btn--primary' : 'btn--secondary'"
          :disabled="!inCompare && isCategoryLocked"
          :title="isCategoryLocked ? '비교함에 담긴 제품군과 동일한 제품군만 함께 선택할 수 있습니다' : ''"
          @click="toggleCompare"
        >
          <!-- Check SVG -->
          <svg
            v-if="inCompare"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.3"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <!-- Plus SVG -->
          <svg
            v-else
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span>{{ inCompare ? '비교함 담김' : isCategoryLocked ? '다른 제품군' : '비교 담기' }}</span>
        </button>

        <button
          type="button"
          class="btn pcard__save-btn"
          :class="{ 'is-saved': isSaved }"
          :aria-label="`${product.name} 관심 기종 찜하기`"
          :title="isSaved ? '관심 기종 찜 해제' : '관심 기종으로 찜하기'"
          @click="toggleBookmark"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            :fill="isSaved ? 'currentColor' : 'none'"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
          </svg>
        </button>
      </div>
      <p v-if="feedbackMsg" class="pcard__feedback">{{ feedbackMsg }}</p>
    </div>
  </article>
</template>

<style scoped>
.pcard {
  background: var(--card);
  border: 1px solid var(--hairline);
  border-radius: var(--r-md);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  content-visibility: auto;
  contain-intrinsic-size: auto 390px;
  transition:
    transform 0.2s var(--ease),
    border-color 0.2s ease;
}

.pcard.is-selected {
  border-color: var(--action);
}

@media (hover: hover) and (pointer: fine) {
  .pcard:hover {
    transform: translateY(-2px);
    border-color: var(--hairline-strong);
  }
}

.pcard__link {
  display: flex;
  flex-direction: column;
  flex: 1;
  text-decoration: none;
  color: inherit;
}

.pcard__stage {
  position: relative;
  height: 196px;
  padding: var(--s-3) var(--s-4);
  background: radial-gradient(circle at 50% 42%, #ffffff 0%, #f1f5f9 100%);
  border-bottom: 1px solid var(--hairline);
  border-radius: calc(var(--r-md) - 1px) calc(var(--r-md) - 1px) 0 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.pcard__stage-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  z-index: 1;
}

.pcard__brand {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  padding: 3px 8px;
  border-radius: 5px;
  background: #f1f5f9;
  color: #0f172a;
}

.pcard__brand[data-brand='samsung'] {
  background: #eff6ff;
  color: #1d4ed8;
}

.pcard__code {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}

.pcard__img {
  max-height: 136px;
  max-width: 86%;
  width: auto;
  margin: auto;
  object-fit: contain;
  mix-blend-mode: multiply;
  transition: transform 180ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .pcard:hover .pcard__img {
    transform: scale(1.03);
  }
}

.pcard__cad {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #334155;
  opacity: 0.72;
}

.cad-svg {
  height: 112px;
  width: auto;
}

.pcard__body {
  padding: var(--s-4) var(--s-5);
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
}

.pcard__kicker {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: var(--muted);
}

.pcard__title {
  font-size: 18.5px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--ink);
  margin: 0;
}

.pcard__specs {
  margin: var(--s-2) 0 0;
  padding-top: var(--s-3);
  border-top: 1px solid var(--hairline);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.pcard__spec-item {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  font-size: 14px;
}

.pcard__spec-item dt {
  color: var(--muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.pcard__spec-item dd {
  margin: 0;
  color: var(--c-text);
  min-width: 0;
}

.pcard__price {
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink) !important;
}

.pcard__price-muted {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--mute, #71717a) !important;
}

.pcard__spec-highlight {
  font-size: 14px;
  font-weight: 600;
  color: var(--acc2) !important;
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pcard__foot {
  padding: 0 var(--s-5) var(--s-4);
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
}

.pcard__malls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-top: 1px solid var(--hairline);
}

.pcard__malls-label {
  font-size: 11px;
  color: var(--muted);
  font-weight: 500;
}

.pcard__malls-links {
  display: flex;
  gap: 4px;
}

.pcard__mall-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 4px;
  border: 1px solid var(--hairline-strong);
  background: var(--g-alt);
  color: var(--c-text);
  font-size: 11px;
  font-weight: 600;
  text-decoration: none;
  transition:
    border-color 150ms ease,
    color 150ms ease;
}

.pcard__mall-chip:hover {
  border-color: var(--action);
  color: var(--action);
}

.pcard__action-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.pcard__compare-link {
  min-height: 40px;
  padding: 8px 12px;
  font-size: 14px;
}

.pcard__compare-btn {
  flex: 1;
  height: 40px;
  font-size: 14px;
}

.pcard__save-btn {
  width: 38px;
  height: 38px;
  padding: 0;
  border-radius: 10px;
  border: 1px solid var(--hairline-strong);
  background: var(--card-inner);
  color: var(--text-sub);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.pcard__save-btn.is-saved {
  border-color: var(--acc);
  background: var(--action-subtle);
  color: var(--acc2);
}

.pcard__compare-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.pcard__feedback {
  font-size: 12px;
  color: #f59e0b;
  margin: 0;
}
</style>
