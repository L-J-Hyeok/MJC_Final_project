<template>
  <section id="purchase-benefits" class="benefits-section" aria-labelledby="purchase-benefits-title" tabindex="-1">
    <div class="section-wrap">
      <header class="benefits-heading">
        <h2 id="purchase-benefits-title">구매 혜택</h2>
        <p>공식 페이지 확인일 <time :datetime="catalog.checkedOn">{{ formatBenefitDate(catalog.checkedOn) }}</time></p>
      </header>

      <div v-if="offers.length" class="benefits-grid">
        <article v-for="offer in offers" :key="offer.id" class="benefit-card">
          <header>
            <p class="benefit-category">{{ offer.brand }} · {{ offer.devices }}</p>
            <h3>{{ offer.title }}</h3>
          </header>
          <p class="benefit-value">{{ offer.benefit }}</p>
          <p class="benefit-condition">{{ offer.condition }}</p>

          <p v-if="offer.state === 'claim'" class="claim-status">구매 기간 종료 · 신청 가능</p>
          <dl v-if="offer.purchase" class="benefit-dates">
            <div>
              <dt>구매 기간</dt>
              <dd>
                <time :datetime="offer.purchase.start">{{ formatBenefitDate(offer.purchase.start) }}</time>
                ~ <time :datetime="offer.purchase.end">{{ formatBenefitDate(offer.purchase.end) }}</time>
              </dd>
            </div>
            <div v-if="offer.claim">
              <dt>신청 기간</dt>
              <dd>
                <time :datetime="offer.claim.start">{{ formatBenefitDate(offer.claim.start) }}</time>
                ~ <time :datetime="offer.claim.end">{{ formatBenefitDate(offer.claim.end) }}</time>
              </dd>
            </div>
          </dl>
          <p v-else class="program-label">상시 프로그램</p>

          <a :href="offer.sourceUrl" class="benefit-source" target="_blank" rel="noopener noreferrer"
            :aria-label="`${offer.title} 공식 조건 확인 (새 창)`">
            공식 조건 확인 <span aria-hidden="true">↗</span>
          </a>
        </article>
      </div>
      <p v-else role="status" class="benefit-condition">현재 안내할 구매 혜택이 없어요.</p>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import catalog from '../data/purchase-benefits.json'
import { formatBenefitDate, koreaDate, visibleBenefits } from '../utils/purchaseBenefits'

const today = ref(koreaDate())
const offers = computed(() => visibleBenefits(catalog.offers, today.value))
let timer

function refreshDate() {
  today.value = koreaDate()
}

onMounted(() => {
  timer = window.setInterval(refreshDate, 60000)
  window.addEventListener('focus', refreshDate)
})

onUnmounted(() => {
  window.clearInterval(timer)
  window.removeEventListener('focus', refreshDate)
})
</script>

<style scoped>
.benefits-section {
  padding: 64px 0;
  scroll-margin-top: 92px;
  background: #fff;
}
.benefits-heading {
  margin-bottom: 24px;
}
.benefits-heading h2 {
  color: #111;
  font-size: clamp(26px, 3vw, 36px);
  line-height: 1.2;
  letter-spacing: -0.035em;
}
.benefits-heading p, .benefit-category, .program-label {
  color: #52525b;
  font-size: 14px;
}
.benefits-heading p {
  margin-top: 8px;
}
.benefits-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.benefit-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 24px;
  border: 1px solid #e5e5e7;
  border-radius: 16px;
  color: #111;
  word-break: keep-all;
  overflow-wrap: anywhere;
}
.benefit-card h3 {
  margin-top: 4px;
  font-size: 19px;
}
.benefit-value {
  font-weight: 700;
}
.benefit-condition {
  color: #52525b;
  line-height: 1.55;
}
.benefit-dates {
  display: grid;
  gap: 4px;
  font-size: 13px;
  margin: 0;
}
.benefit-dates div {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.benefit-dates dt, .claim-status {
  font-weight: 650;
}
.claim-status {
  font-size: 13px;
}
.benefit-dates dd {
  margin: 0;
  color: #52525b;
}
.benefit-source {
  align-self: flex-start;
  margin-top: auto;
  padding: 6px 0;
  color: #111;
  font-size: 14px;
  font-weight: 650;
  text-underline-offset: 4px;
}
.benefit-source:hover {
  color: #52525b;
}
@media (max-width: 680px) {
  .benefits-section { padding: 44px 0; }
  .benefits-grid { grid-template-columns: minmax(0, 1fr); }
  .benefit-card { padding: 20px; }
}
</style>
