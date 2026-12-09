<script setup>
import { ref } from 'vue'
import { resolveSavedItemIds, useCompareStore, useSavedStore } from '../../composables/useCatalogStore.js'
import PriceTrendChart from '../common/PriceTrendChart.vue'

const savedStore = useSavedStore()
const compareStore = useCompareStore()
const feedbackMsg = ref('')

function toggleCompare(item) {
  feedbackMsg.value = compareStore.toggleFromSaved(item)
}

function formatKrw(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) <= 0) {
    return '가격 정보 없음'
  }
  return `${Math.round(Number(value)).toLocaleString('ko-KR')}원`
}
</script>

<template>
  <section id="saved-devices" class="section-card">
    <div class="section-head">
      <h2>비교함 · 찜목록 <span v-if="savedStore.count" class="saved-count">{{ savedStore.count }}</span></h2>
      <div class="saved-head-links">
        <router-link to="/products" class="link-btn">전체 기기 보기</router-link>
        <button
          v-if="savedStore.count"
          type="button"
          class="link-btn link-btn--mute"
          @click="savedStore.clear()"
        >
          비우기
        </button>
      </div>
    </div>

    <!-- Active Compare Queue Summary -->
    <div class="compare-row">
      <div class="compare-row-info">
        <strong class="compare-names">
          {{ compareStore.count ? compareStore.items.map(i => i.name).join(' · ') : '비교함에 담긴 기기가 없어요' }}
        </strong>
        <span class="compare-sub">비교함 {{ compareStore.count }} / 3</span>
      </div>
      <router-link :to="compareStore.toCompareRoute()" class="rail-btn rail-btn--primary">
        비교하기
      </router-link>
    </div>

    <p v-if="feedbackMsg" class="saved-feedback" role="status">{{ feedbackMsg }}</p>

    <div v-if="!savedStore.items.length" class="saved-empty">
      <p>아직 찜한 기기가 없어요. 카탈로그에서 북마크 버튼을 눌러 관심 기기를 모아보세요.</p>
      <router-link to="/products" class="rail-btn">기기 둘러보기</router-link>
    </div>

    <div v-else class="saved-list">
      <article v-for="item in savedStore.items" :key="item.slug" class="saved-item-wrap">
        <div class="saved-item">
          <div class="saved-thumb">
            <img v-if="item.thumbnailUrl" :src="item.thumbnailUrl" :alt="item.name" loading="lazy" />
            <span v-else class="saved-thumb-fallback">{{ item.categoryName || '기기' }}</span>
          </div>

          <div class="saved-item-text">
            <strong>{{ item.name }}</strong>
            <small>
              {{ item.brandName || '공식 모델' }}
              <template v-if="item.categoryName"> · {{ item.categoryName }}</template>
              · {{ formatKrw(item.priceKrw) }}
            </small>
          </div>

          <div class="saved-item-btns">
            <button
              type="button"
              :class="['rail-btn', { 'rail-btn--active': compareStore.has(item.slug) }]"
              @click="toggleCompare(item)"
            >
              {{ compareStore.has(item.slug) ? '담김' : '비교 담기' }}
            </button>
            <router-link v-if="item.compareRoute" :to="item.compareRoute" class="rail-btn">
              스펙
            </router-link>
            <button type="button" class="rail-btn rail-btn--mute" @click="savedStore.remove(item.slug)">
              해제
            </button>
          </div>
        </div>

        <PriceTrendChart
          v-if="resolveSavedItemIds(item).variantId || resolveSavedItemIds(item).modelId"
          :category="resolveSavedItemIds(item).category"
          :variant-id="resolveSavedItemIds(item).variantId"
          :model-id="resolveSavedItemIds(item).modelId"
        />
      </article>
    </div>
  </section>
</template>

<style scoped>
.section-card {
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 14px;
  padding: 22px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.section-head h2 {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text, #111827);
  margin: 0;
}

.saved-count {
  color: var(--acc3-ink, var(--acc, #0066ff));
  margin-left: 3px;
}

.saved-head-links {
  display: flex;
  align-items: center;
  gap: 12px;
}

.link-btn {
  font-size: 13px;
  font-weight: 600;
  color: var(--acc2, #0066ff);
  text-decoration: none;
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
  white-space: nowrap;
}

.link-btn:hover { text-decoration: underline; }
.link-btn--mute { color: var(--mute, #6b7280); }

.compare-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--line, #e5e7eb);
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.compare-row-info {
  min-width: 0;
  flex: 1;
}

.compare-names {
  display: block;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text, #111827);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.compare-sub {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
  margin-top: 2px;
}

.saved-feedback {
  margin: 10px 0 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--acc3-ink, #c2410c);
}

.saved-empty {
  margin-top: 14px;
  padding: 16px;
  border-radius: 10px;
  border: 1px dashed var(--line2, #d4d4d8);
  background: var(--fill, #f5f6f8);
  text-align: center;
  font-size: 13px;
  color: var(--mute, #6b7280);
}

.saved-empty .rail-btn {
  margin-top: 10px;
}

.saved-list {
  margin-top: 4px;
}

.saved-item-wrap {
  padding: 12px 0;
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.saved-item-wrap:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.saved-item {
  display: flex;
  align-items: center;
  gap: 10px;
}

.saved-thumb {
  width: 42px;
  height: 42px;
  border-radius: 8px;
  background: var(--fill, #f4f5f7);
  border: 1px solid var(--line, #e5e7eb);
  display: grid;
  place-items: center;
  padding: 3px;
  flex-shrink: 0;
}

.saved-thumb img {
  max-width: 100%;
  max-height: 36px;
  object-fit: contain;
}

.saved-thumb-fallback {
  font-size: 10.5px;
  color: var(--mute, #6b7280);
}

.saved-item-text {
  flex: 1;
  min-width: 0;
}

.saved-item-text strong {
  display: block;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text, #111827);
  overflow-wrap: anywhere;
}

.saved-item-text small {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
  margin-top: 2px;
}

.saved-item-btns {
  display: flex;
  gap: 5px;
  flex-shrink: 0;
}

.rail-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--line2, #d1d5db);
  background: var(--card-inner, #ffffff);
  color: var(--text, #111827);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}

.rail-btn--primary {
  background: var(--acc, #0066ff);
  border-color: var(--acc, #0066ff);
  color: #ffffff;
}

.rail-btn--active {
  background: var(--a15, rgba(0, 102, 255, 0.12));
  border-color: var(--acc, #0066ff);
  color: var(--acc2, #0066ff);
}

.rail-btn--mute {
  color: var(--mute, #6b7280);
}

@media (max-width: 600px) {
  .saved-item { flex-wrap: wrap; }
  .saved-item-btns { width: 100%; justify-content: flex-end; }
}
</style>
