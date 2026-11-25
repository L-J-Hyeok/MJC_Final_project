<template>
  <main class="device-detail" :aria-busy="loading || selecting">
    <nav class="detail-breadcrumb" aria-label="현재 위치"><router-link to="/products">전체 기기</router-link><span aria-hidden="true">/</span><span>{{ categoryLabel || '기기 상세' }}</span></nav>
    <header class="detail-page-heading"><span>DEVICE DETAIL</span><h1>기기 상세 정보</h1><p>선택한 기기의 사양과 제품 구성을 자세히 살펴보세요.</p></header>
    <p v-if="loading" class="detail-state" role="status">기기 정보를 불러오고 있습니다.</p>
    <section v-else-if="error" class="detail-state" role="alert"><h2>{{ errorTitle }}</h2><p>{{ error }}</p><button v-if="retryable" @click="retry++">다시 불러오기</button><router-link to="/products">전체 기기 탐색</router-link></section>
    <template v-else-if="model">
      <section class="detail-product-column" aria-labelledby="device-title">
        <p class="brand-caption">{{ categoryLabel }} · {{ model.brand }}</p>
        <div class="product-visual-pedestal">
          <img v-if="image && !imageFailed" class="product-photo" :src="image" :alt="model.model_name + (sku?.color ? ' · ' + sku.color : '')" decoding="async" @error="imageFailed=true">
          <div v-else class="detail-placeholder"><v-icon :icon="{smartphone:'mdi-cellphone',tablet:'mdi-tablet',laptop:'mdi-laptop',smartwatch:'mdi-watch',earbuds:'mdi-headphones',speaker:'mdi-speaker'}[model.category]" size="64" aria-hidden="true"/><span>이미지 준비 중</span></div>
          <span v-if="image && !imageFailed && !sku?.variant_image_url" class="reference-caption-pill">대표 이미지 · 선택한 색상과 다를 수 있음</span>
        </div>
        <h2 id="device-title" class="hero-model-name">{{ model.model_name }}</h2>
        <p class="hero-model-sub">{{ model.model_number || '모델번호 없음' }}<template v-if="sku?.storage_gb"> · {{ sku.storage_gb }}GB</template><template v-if="sku?.color"> · {{ sku.color }}</template></p>
        <p v-if="model.released_on" class="release-caption">출시일 {{ dateOnly(model.released_on) }}</p>
        <div v-if="skus.length" class="variant-selectors-panel">
          <div v-for="group in optionGroups" :key="group.key" class="variant-selector-group" role="group" :aria-label="model.model_name+' '+group.label+' 선택'">
            <span class="variant-group-label">{{ group.label }}</span>
            <div class="variant-chip-list"><button v-for="value in group.values" :key="String(value)" type="button" :class="['variant-pill-btn',{active:optionActive(group.key,value),'is-cross-option':!!optionPlan(group.key,value)?.notice && !!sku}]" :aria-pressed="optionActive(group.key,value)" :disabled="selecting || !optionPlan(group.key,value)" :title="sku ? optionPlan(group.key,value)?.notice || undefined : undefined" @click="chooseDimension(group.key,value)"><span v-if="group.key==='color'" class="color-swatch-dot" :style="{backgroundColor:getColorSwatchHex(String(value))}" aria-hidden="true"/>{{ optionText(group.key,value) }}</button></div>
          </div>
          <p v-if="optionNotice" class="option-notice" role="status">{{ optionNotice }}</p><p v-if="selecting" class="option-notice" role="status">선택한 옵션을 확인하고 있습니다.</p>
          <p v-if="sku" class="selected-configuration">선택한 구성 · {{ skuLabel(sku) }}</p>
          <div v-else class="exact-options"><p>옵션을 선택해 주세요. 일치하는 실제 구성 {{ remainingSkus.length }}개</p><div class="variant-chip-list" role="group" aria-label="실제 제품 구성 선택"><button v-for="option in remainingSkus" :key="option.sku_id" type="button" class="variant-pill-btn configuration-btn" :disabled="selecting" @click="chooseExact(option.sku_id)">{{ skuLabel(option) }}</button></div><button v-if="Object.keys(pendingChoices).length" type="button" class="reset-options" @click="pendingChoices={};optionNotice=''">옵션 선택 초기화</button></div>
        </div>
        <p v-else class="option-notice">현재 공개된 제품 옵션이 없습니다. 모델 사양만 확인할 수 있습니다.</p>
        <div class="hero-price-box">
          <template v-if="price"><strong class="hero-price-main">{{ price.text }}</strong><span class="hero-price-note warn">{{ price.scope==='capacity_common' ? '모델·용량 기준 수집 당시 참고 가격' : price.scope==='group' ? '동일 가격 그룹의 수집 당시 참고 가격' : '선택 옵션의 수집 당시 참고 가격' }}</span><small class="seller-price-mini">{{ price.seller_name || '판매처 정보 없음' }} · {{ formatPriceCheckedAt(price) }}</small></template>
          <template v-else><strong class="hero-price-main">{{ !sku && skus.length ? '옵션을 선택해 주세요' : '가격 정보 없음' }}</strong><span class="hero-price-note">확인되지 않은 가격을 추정해 표시하지 않습니다.</span></template>
          <MallLookupBar compact :name="model.model_name" :brand="model.brand || ''" :danawa-url="safeDeviceLink(price?.product_url)"/>
          <small class="seller-price-mini">조회 당시 참고 정보 · 현재 최저가·재고 보장 아님</small>
          <PriceTrendChart v-if="sku" :category="model.category" :model-id="model.model_id" :variant-id="model.category==='smartphone' ? sku.sku_id : null" :sku-id="model.category==='smartphone' ? null : sku.sku_id" :danawa-url="safeDeviceLink(price?.product_url)"/>
        </div>
        <router-link v-if="sku" class="hero-change-btn" :to="compareRoute">다른 기기와 비교하기 ↗</router-link>
      </section>
      <div class="apple-section-divider" aria-hidden="true"/>
      <section class="visual-specs-area" aria-labelledby="core-specs"><h2 id="core-specs" class="sr-only">핵심 사양</h2>
        <p v-if="!sku && skus.length>1" class="option-notice">모델 공통 사양입니다. 옵션별 정보는 제품 구성을 선택해 확인해 주세요.</p>
        <div class="specs-column"><div v-for="item in visualSpecs" :key="item.key" class="visual-spec-block"><div class="spec-icon-holder" aria-hidden="true"><v-icon :icon="item.icon" size="26"/></div><strong class="spec-headline-val">{{ item.value }}</strong><span class="spec-sub-caption">{{ item.caption }}</span></div></div><p v-if="!visualSpecs.length" class="option-notice">등록된 핵심 사양 정보가 없습니다.</p>
      </section>
      <div class="detailed-toggle-wrap"><button type="button" class="detail-accordion-btn" :aria-expanded="detailsExpanded" aria-controls="device-detailed-specs" @click="detailsExpanded=!detailsExpanded"><span>{{ detailsExpanded ? '상세 사양표 접기' : '상세 사양표 모두 보기' }}</span><span class="btn-meta">({{ specRows.length }}개 항목)</span><span aria-hidden="true">{{ detailsExpanded ? '⌃' : '⌄' }}</span></button></div>
      <section v-show="detailsExpanded" id="device-detailed-specs" class="detailed-panel" :aria-hidden="!detailsExpanded" :inert="!detailsExpanded" aria-labelledby="all-specs"><h2 id="all-specs">상세 사양</h2><dl class="detail-specs"><div v-for="row in specRows" :key="row.key"><dt>{{ row.label }}</dt><dd>{{ row.text }}</dd></div><div><dt>모델 ID</dt><dd>{{ model.model_id }}</dd></div><div v-if="sku"><dt>선택 옵션 ID</dt><dd>{{ sku.sku_id }}</dd></div></dl>
        <footer class="detail-sources"><h3>사양 출처</h3><a v-if="safeDeviceLink(model.source?.url)" :href="safeDeviceLink(model.source.url)" target="_blank" rel="noopener noreferrer">{{ model.source.name || '모델 사양 출처' }} ↗</a><span v-else>모델 출처 링크 정보 없음</span><a v-if="safeDeviceLink(sku?.source?.url) && sku.source.url !== model.source?.url" :href="safeDeviceLink(sku.source.url)" target="_blank" rel="noopener noreferrer">선택 옵션 사양 출처 ↗</a><p>확인일 {{ dateOnly(sku?.source?.verified_at || model.source?.verified_at) }}</p></footer>
      </section>
      <nav class="detail-footer-links" aria-label="기기 관련 페이지"><a v-if="safeDeviceLink(model.official_product_url)" :href="safeDeviceLink(model.official_product_url)" target="_blank" rel="noopener noreferrer">제조사 제품 정보 ↗</a><router-link :to="{path:'/products',query:{category:model.category}}">{{ categoryLabel }} 더 보기</router-link></nav>
    </template>
  </main>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { request } from '../api/client'
import { createCatalogApi } from '../api/catalog'
import MallLookupBar from '../components/common/MallLookupBar.vue'
import PriceTrendChart from '../components/common/PriceTrendChart.vue'
import { getColorSwatchHex } from '../utils/deviceImages'
import { skuValue } from '../utils/catalogComparison'
import { detailOptionGroups, optionText, matchingDetailSkus, planDetailOption } from '../utils/deviceDetailOptions'
import { formatPriceCheckedAt } from '../utils/priceDisplay'
import { deviceCategories, detailSelection, loadDeviceDetail, deviceSpecRows, detailCompareRoute, safeDeviceLink, skuLabel, detailPrice, detailVisualSpecs } from '../utils/deviceDetail'

const route = useRoute(), router = useRouter(), api = createCatalogApi(request)
const model = ref(null), sku = ref(null), skus = ref([]), loading = ref(true), error = ref(''), errorTitle = ref(''), retryable = ref(false), retry = ref(0), imageFailed = ref(false)
const categoryLabel = computed(() => Object.hasOwn(deviceCategories, route.params.category) ? deviceCategories[route.params.category] : '')
const image = computed(() => safeDeviceLink(sku.value?.variant_image_url || sku.value?.image_url || model.value?.image_url, true))
const detailsExpanded=ref(false), pendingChoices=ref({}), optionNotice=ref(''), selecting=ref(false)
const optionGroups=computed(()=>model.value ? detailOptionGroups(model.value.category,skus.value) : [])
const remainingSkus=computed(()=>matchingDetailSkus(skus.value,pendingChoices.value))
const visualSpecs=computed(()=>model.value ? detailVisualSpecs(model.value.category,specRows.value) : [])
function optionActive(key,value){return sku.value ? skuValue(sku.value,key)===value : pendingChoices.value[key]===value}
function optionPlan(key,value){return planDetailOption(skus.value,optionGroups.value,sku.value,pendingChoices.value,key,value)}
function chooseDimension(key,value){const plan=optionPlan(key,value);if(!plan)return;pendingChoices.value=plan.pending;optionNotice.value=plan.notice;if(plan.sku)chooseOption(String(plan.sku.sku_id))}
function chooseExact(value){optionNotice.value='';chooseOption(String(value))}
const price = computed(() => detailPrice(sku.value))
const specRows = computed(() => model.value ? deviceSpecRows(model.value.category, model.value, sku.value) : [])
const compareRoute = computed(() => model.value && sku.value ? detailCompareRoute(model.value.category, model.value, sku.value) : null)
function dateOnly(value) {
  if (!value) return '정보 없음'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'}).format(date) : '정보 없음'
}
function chooseOption(value) {
  const key = model.value.category === 'smartphone' ? 'variant' : 'sku'
  router.replace({path:route.path,query:value ? {[key]:value} : {}})
}
watch(() => [route.params.category, route.params.modelId, route.query.variant, route.query.sku, retry.value], async (_, previous, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  const sameModel=model.value?.category===route.params.category && String(model.value?.model_id)===route.params.modelId
  loading.value=!sameModel; selecting.value=sameModel; error.value=''; imageFailed.value=false; retryable.value=false
  if(!sameModel){model.value=null;sku.value=null;skus.value=[];pendingChoices.value={};optionNotice.value='';detailsExpanded.value=false}
  try {
    const selection = detailSelection(route.params, route.query)
    const result = await loadDeviceDetail(api, selection, controller.signal)
    if (!controller.signal.aborted) { model.value=result.model; sku.value=result.sku; skus.value=result.skus; if(result.sku)pendingChoices.value={} }
  } catch (err) {
    if (controller.signal.aborted) return
    if (err.code === 'INVALID_DEVICE' || err.status === 422) { errorTitle.value='기기 주소를 확인해 주세요'; error.value='제품군 또는 모델·옵션 ID가 올바르지 않습니다.' }
    else if (err.status === 404 || err.status === 403) { errorTitle.value='공개된 기기 정보를 찾을 수 없습니다'; error.value='기기나 옵션이 없거나 삭제·비공개 상태일 수 있습니다. 다른 모델이나 옵션으로 자동 변경하지 않습니다.' }
    else { errorTitle.value='기기 정보를 불러오지 못했습니다'; error.value='잠시 후 다시 시도해 주세요.'; retryable.value=true }
  } finally { if (!controller.signal.aborted) {loading.value=false;selecting.value=false} }
}, {immediate:true})
</script>

<style scoped>
/* Scoped presentation copied from SpecComparison; existing comparison stays untouched. */
.product-visual-pedestal {
  position: relative;
  width: 100%;
  height: 224px;
  background: radial-gradient(circle at 50% 42%, #ffffff 0%, #f1f5f9 100%);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 18px;
  box-shadow: none;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 22px;
  padding: 20px;
}
.product-photo {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  object-position: center;
  border-radius: 0;
  display: block;
}
.hero-model-name {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--text, #111111);
  margin: 0 0 6px;
  word-break: keep-all;
}
.hero-model-sub {
  font-size: 14px;
  color: var(--text2, #52525b);
  margin: 0 0 12px;
  min-height: 20px;
}
.variant-selectors-panel {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin: 0 0 16px;
}
.variant-selector-group {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}
.variant-group-label {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--mute, #71717a);
  letter-spacing: -0.01em;
}
.variant-chip-list {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}
.variant-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #3f3f46);
  font-size: 12.5px;
  font-weight: 600;
  padding: 5px 11px;
  border-radius: 9999px;
  cursor: pointer;
  line-height: 1.4;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
}
.color-swatch-dot {
  width: 10px;
  height: 10px;
  border-radius: 9999px;
  flex-shrink: 0;
  border: 1px solid rgba(148, 163, 184, 0.4);
}
.variant-pill-btn.active {
  background: var(--acc, #111111);
  border-color: var(--acc, #111111);
  color: #ffffff;
}
.variant-pill-btn:hover {
  border-color: var(--acc, #111111);
  color: var(--text, #111111);
}
.variant-pill-btn.is-cross-option {
  border-style: dashed;
  color: var(--mute, #71717a);
  background: var(--fill, #fafafa);
}
.hero-price-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  margin-bottom: 18px;
}
.hero-price-main {
  font-size: 17px;
  font-weight: 750;
  color: var(--text, #111111);
}
.hero-price-note {
  font-size: 11px;
  color: var(--mute, #71717a);
}
.hero-price-note.warn {
  color: var(--sem-warn-ink, #92400e);
}
.hero-change-btn {
  background: transparent;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 9999px;
  padding: 8px 20px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text, #111111);
  cursor: pointer;
}
.apple-section-divider {
  border-top: 1px solid var(--line, #e5e5e7);
  margin: 44px 0 36px;
}
.visual-specs-area {
  margin-bottom: 48px;
}
.visual-spec-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 4px 12px;
}
.spec-icon-holder {
  color: var(--acc2, #111111);
  margin-bottom: 12px;
}
.spec-headline-val {
  font-size: 21px;
  font-weight: 750;
  letter-spacing: -0.025em;
  line-height: 1.3;
  color: var(--text, #111111);
  margin-bottom: 4px;
  word-break: keep-all;
}
.spec-sub-caption {
  font-size: 14px;
  line-height: 1.45;
  color: var(--mute, #71717a);
  word-break: keep-all;
}
.detailed-toggle-wrap {
  display: flex;
  justify-content: center;
  padding: 12px 0 32px;
}
.detail-accordion-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 13px 28px;
  border-radius: 9999px;
  border: 1px solid var(--acc, #111111);
  background: var(--card, #ffffff);
  color: var(--text, #111111);
  font-size: 15px;
  font-weight: 650;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.detail-accordion-btn:hover {
  background: var(--acc, #111111);
  color: #ffffff;
}
.btn-meta {
  font-size: 12px;
  font-weight: 500;
  opacity: 0.72;
}
.device-detail{max-width:1080px;margin:0 auto;padding:32px 24px 64px;color:var(--text,#111);overflow-wrap:anywhere;min-width:0}.device-detail a{color:inherit;text-decoration:none}.detail-breadcrumb{display:flex;gap:10px;font-size:12px;color:var(--mute,#71717a);margin-bottom:26px}.detail-page-heading{margin-bottom:32px}.detail-page-heading>span{font-size:11px;letter-spacing:.14em;color:var(--mute,#71717a)}.detail-page-heading h1{font-size:30px;font-weight:800;letter-spacing:-.04em;margin:8px 0}.detail-page-heading p{font-size:13px;color:var(--mute,#71717a)}
.detail-product-column{width:100%;max-width:600px;margin:0 auto;display:flex;flex-direction:column;align-items:center;text-align:center;min-width:0}.brand-caption{font-size:13px;font-weight:600;color:var(--text2,#52525b);margin:0 0 12px}.product-visual-pedestal{height:300px;padding:18px 20px}.product-photo{max-width:90%}.reference-caption-pill{position:absolute;bottom:8px;max-width:calc(100% - 20px);padding:3px 8px;border-radius:99px;background:rgba(255,255,255,.9);color:#52525b;font-size:10px}.detail-placeholder{display:flex;flex-direction:column;align-items:center;gap:12px;color:#71717a;font-size:12px}.hero-model-name,.spec-headline-val,.spec-sub-caption{max-width:100%}.hero-model-sub{line-height:1.6}.release-caption{font-size:11px;color:var(--mute,#71717a);margin:0 0 14px}.variant-chip-list{max-width:100%}.variant-pill-btn{max-width:100%;padding:7px 11px}.variant-pill-btn:disabled{opacity:.45;cursor:not-allowed}.option-notice,.exact-options p,.selected-configuration{font-size:12px;line-height:1.7;color:var(--mute,#71717a);text-align:center;max-width:100%;margin:6px 0}.exact-options{width:100%;margin-top:6px}.configuration-btn{border-radius:12px;white-space:normal;overflow-wrap:anywhere}.reset-options{font-size:12px;text-decoration:underline;margin-top:12px;color:var(--text2,#52525b)}.hero-price-box{width:100%}.hero-price-note{line-height:1.6}.seller-price-mini{font-size:10.5px;line-height:1.5;color:var(--mute,#71717a);max-width:100%}
.specs-column{display:flex;flex-direction:column;gap:42px;width:100%;max-width:600px;margin:0 auto}.visual-spec-block{min-width:0}.spec-icon-holder{color:var(--acc2,var(--acc,#111))}.detail-accordion-btn{flex-wrap:wrap;justify-content:center;max-width:100%}.detailed-panel{max-width:800px;width:100%;margin:0 auto 32px}.detailed-panel h2{font-size:19px;margin-bottom:20px}.detail-specs{border-top:1px solid var(--line,#e5e5e7)}.detail-specs>div{display:grid;grid-template-columns:minmax(110px,1fr) minmax(0,3fr);gap:20px;padding:16px 14px;border-bottom:1px solid var(--line,#e5e5e7);align-items:baseline}.detail-specs dt{font-size:12px;color:var(--mute,#71717a)}.detail-specs dd{margin:0;font-size:14px;line-height:1.7}.detail-sources{margin-top:24px;font-size:12px;line-height:2;color:var(--mute,#71717a)}.detail-sources h3{font-size:13px}.detail-sources a{display:block;text-decoration:underline}.detail-footer-links{display:flex;flex-wrap:wrap;justify-content:center;gap:20px;font-size:12px;color:var(--mute,#71717a)}.detail-state{padding:40px 16px;line-height:2}.detail-state h2{font-size:24px}.detail-state a,.detail-state button{display:inline-block;padding:8px 16px;border:1px solid var(--line,#ddd);border-radius:99px;margin:12px 12px 0 0}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}a:focus-visible,button:focus-visible{outline:3px solid var(--acc,#0077ff);outline-offset:4px}
@media(max-width:768px){.detail-product-column,.specs-column{max-width:540px}.product-visual-pedestal{height:280px}.detail-page-heading h1{font-size:27px}}
@media(max-width:480px){.device-detail{padding:24px 16px 48px}.product-visual-pedestal{height:250px;padding:16px}.hero-model-name{font-size:22px}.spec-headline-val{font-size:20px}.specs-column{gap:36px}.detail-specs>div{grid-template-columns:minmax(80px,1fr) minmax(0,1.8fr);gap:14px;padding:14px 4px}.detail-accordion-btn{padding:12px 18px;font-size:14px}.variant-pill-btn{padding:8px 11px;min-height:34px}}
@media(prefers-reduced-motion:reduce){.variant-pill-btn{transition:none}}
</style>
