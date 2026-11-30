<template>
  <main class="device-detail" :class="{'device-detail--compare-visible':showCompareAction}" :aria-busy="loading || selecting">
    <nav class="detail-breadcrumb" aria-label="현재 위치">
      <router-link to="/products">전체 기기</router-link>
      <span aria-hidden="true">/</span>
      <router-link v-if="categoryLink" :to="categoryLink">{{ categoryLabel }}</router-link>
      <span v-else>기기 상세</span>
    </nav>
    <header class="detail-page-heading"><h1>기기 상세 정보</h1></header>
    <p v-if="loading" class="detail-state" role="status">기기 정보를 불러오고 있습니다.</p>
    <section v-else-if="error" class="detail-state" role="alert"><h2>{{ errorTitle }}</h2><p>{{ error }}</p><button v-if="retryable" @click="retry++">다시 불러오기</button><router-link to="/products">전체 기기 탐색</router-link></section>
    <template v-else-if="model">
      <div class="detail-layout">
      <section class="detail-product-column" aria-labelledby="device-title">
        <header class="product-topline">
          <div class="product-title-row">
            <h2 id="device-title" class="hero-model-name">{{ model.model_name }}</h2>
            <button v-if="savedProduct" type="button" class="detail-save-button" :aria-pressed="isSaved"
              :aria-label="model.model_name + ' 찜'" :title="isSaved ? '찜 해제' : '찜하기'"
              :disabled="selecting" @click="toggleSaved">
              <BookmarkIcon :saved="isSaved" />
            </button>
          </div>
          <p v-if="releaseDateLabel" class="release-caption">출시일 {{ releaseDateLabel }}</p>
        </header>
        <div class="product-visual-pedestal">
          <svg v-if="image && !imageFailed && imageFrame" class="product-photo" :viewBox="imageFrame.viewBox" role="img" :aria-label="model.model_name + (sku?.color ? ' · ' + sku.color : '')"><image :href="image" :width="imageFrame.width" :height="imageFrame.height" @error="imageFailed=true"/></svg>
          <img v-else-if="image && !imageFailed" :key="image" class="product-photo" @load="fitImage" :src="image" :alt="model.model_name + (sku?.color ? ' · ' + sku.color : '')" decoding="async" @error="imageFailed=true">
          <div v-else class="detail-placeholder"><v-icon :icon="{smartphone:'mdi-cellphone',tablet:'mdi-tablet',laptop:'mdi-laptop',smartwatch:'mdi-watch',earbuds:'mdi-headphones',speaker:'mdi-speaker'}[model.category]" size="64" aria-hidden="true"/><span>이미지 준비 중</span></div>
          <span v-if="image && !imageFailed && !sku?.variant_image_url" class="reference-caption-pill">대표 이미지 · 선택한 색상과 다를 수 있음</span>
        </div>
        <DeviceConfigurationCards v-if="configurationCards" :key="model.category + ':' + model.model_id"
          :choices="configurationCards.choices" :shared="configurationCards.shared" :selected-id="String(sku?.sku_id ?? '')"
          :selecting="selecting" @choose="chooseExact"/>
        <DeviceOptions v-else-if="skus.length" :category="model.category" :model-name="model.model_name" :groups="optionGroups" :sku="sku" :is-active="optionActive" :plan="optionPlan" :selecting="selecting" :notice="optionNotice" :remaining-skus="remainingSkus" :has-pending="!!Object.keys(pendingChoices).length" @choose="chooseDimension" @choose-exact="chooseExact" @reset="pendingChoices={};optionNotice=''"/>
        <p v-else class="option-notice">현재 공개된 제품 옵션이 없습니다. 모델 사양만 확인할 수 있습니다.</p>

      </section>
      <aside class="detail-insights" aria-label="가격 추이와 관련 뉴스">
        <div class="hero-price-box">
          <template v-if="price"><strong class="hero-price-main">{{ price.text }}</strong><span class="hero-price-note warn">{{ price.scope==='capacity_common' ? '모델·용량 기준 수집 당시 참고 가격' : price.scope==='group' ? '동일 가격 그룹의 수집 당시 참고 가격' : '선택 옵션의 수집 당시 참고 가격' }}</span><small class="seller-price-mini">{{ price.seller_name || '판매처 정보 없음' }} · {{ formatPriceCheckedAt(price) }}</small></template>
          <template v-else><strong class="hero-price-main">{{ selecting ? '선택한 가격 확인 중' : !sku && skus.length ? '옵션을 선택해 주세요' : '가격 정보 없음' }}</strong><span class="hero-price-note">확인되지 않은 가격을 추정해 표시하지 않습니다.</span></template>
          <MallLookupBar compact :name="model.model_name" :brand="model.brand || ''" :danawa-url="safeDeviceLink(price?.product_url)"/>
          <small class="seller-price-mini">조회 당시 참고 정보 · 현재 최저가·재고 보장 아님</small>
        <div v-if="showCompareAction" class="detail-compare-float">
          <router-link class="hero-change-btn" :to="compareRoute">다른 기기와 비교하기 <span aria-hidden="true">↗</span></router-link>
        </div>
        </div>
        <section class="detail-price-panel" aria-label="선택 구성의 최저가 추이">
          <PriceTrendChart v-if="sku" v-show="!selecting" always-open :category="model.category" :model-id="model.model_id" :variant-id="model.category==='smartphone' ? sku.sku_id : null" :sku-id="model.category==='smartphone' ? null : sku.sku_id" :danawa-url="safeDeviceLink(price?.product_url)"/>
          <p v-if="selecting" class="option-notice" role="status">선택한 구성의 가격 추이를 준비하고 있습니다.</p>
          <template v-else-if="!sku"><h2>최저가 추이</h2><p class="option-notice">{{ skus.length ? '옵션을 선택하면 해당 구성의 가격 추이를 확인할 수 있습니다.' : '공개된 제품 옵션이 없어 가격 추이를 표시할 수 없습니다.' }}</p></template>
          <p class="trend-disclaimer">수집 시점의 참고 가격이며 현재 최저가·재고를 보장하지 않습니다.</p>
        </section>
        <DeviceRelatedNews :model="model" />
      </aside>
      <section class="detail-specifications" aria-label="기기 사양과 출처">
      <div class="apple-section-divider" aria-hidden="true"/>
      <section class="visual-specs-area" aria-labelledby="core-specs"><h2 id="core-specs" class="sr-only">핵심 사양</h2>
        <p v-if="!sku && skus.length>1" class="option-notice">모델 공통 사양입니다. 옵션별 정보는 제품 구성을 선택해 확인해 주세요.</p>
        <div class="specs-column">
          <div v-for="item in visualSpecs" :key="item.key" class="visual-spec-block" :class="{'visual-spec-block--listed':item.detailList}">
            <div class="spec-icon-holder" aria-hidden="true"><v-icon :icon="item.icon" size="26"/></div>
            <strong class="spec-headline-val">{{ item.value }}</strong>
            <dl v-if="item.chipDetails" class="spec-chip-details">
              <template v-for="detail in item.chipDetails" :key="detail.label">
                <dt>{{ detail.label }}</dt><dd>{{ detail.text }}</dd>
              </template>
            </dl>
            <ul v-if="item.detailList" class="spec-detail-list" :class="{'spec-detail-list--sensors':item.key==='sensors'}">
              <li v-for="(detail,index) in item.detailList" :key="index">{{ detail }}</li>
            </ul>
            <span v-if="item.caption" class="spec-sub-caption">{{ item.caption }}</span>
          </div>
        </div>
        <p v-if="!visualSpecs.length" class="option-notice">등록된 핵심 사양 정보가 없습니다.</p>
      </section>
      <div class="detailed-toggle-wrap"><button type="button" class="detail-specs-btn" aria-haspopup="dialog" aria-controls="device-detailed-specs" :disabled="selecting" @click="specsModal.open($event.currentTarget)"><span>상세 사양표 보기</span><span class="btn-meta">({{ specRows.length }}개 항목)</span><span aria-hidden="true">↗</span></button></div>
      <DeviceSpecsModal ref="specsModal" :model-name="model.model_name" :option-label="sku ? skuLabel(sku) : '모델 공통 사양'"><dl class="detail-specs"><div v-for="row in specRows" :key="row.key"><dt>{{ row.label }}</dt><dd>{{ row.text }}</dd></div><div><dt>모델 ID</dt><dd>{{ model.model_id }}</dd></div><div v-if="sku"><dt>선택 옵션 ID</dt><dd>{{ sku.sku_id }}</dd></div></dl>
        <footer class="detail-sources"><h3>사양 출처</h3><a v-if="safeDeviceLink(model.source?.url)" :href="safeDeviceLink(model.source.url)" target="_blank" rel="noopener noreferrer">{{ model.source.name || '모델 사양 출처' }} ↗</a><span v-else>모델 출처 링크 정보 없음</span><a v-if="safeDeviceLink(sku?.source?.url) && sku.source.url !== model.source?.url" :href="safeDeviceLink(sku.source.url)" target="_blank" rel="noopener noreferrer">선택 옵션 사양 출처 ↗</a><p>확인일 {{ dateOnly(sku?.source?.verified_at || model.source?.verified_at) }}</p></footer>
      </DeviceSpecsModal>
      <nav class="detail-footer-links" aria-label="기기 관련 페이지"><a v-if="safeDeviceLink(model.official_product_url)" :href="safeDeviceLink(model.official_product_url)" target="_blank" rel="noopener noreferrer">제조사 제품 정보 ↗</a><router-link :to="{path:'/products',query:{category:model.category}}">{{ categoryLabel }} 더 보기</router-link></nav>
      </section>
      </div>
      <ReviewMediaShelf
        mode="device"
        :category="model.category"
        :brand="model.brand || ''"
        :model-name="model.model_name"
      />
    </template>
    <RecentDevices placement="detail"/>
  </main>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { request } from '../api/client'
import { createCatalogApi } from '../api/catalog'
import { CATEGORY_DEFINITIONS, mapCatalogModel, mapSmartphoneGroups } from '../api/unifiedCatalog.js'
import MallLookupBar from '../components/common/MallLookupBar.vue'
import PriceTrendChart from '../components/common/PriceTrendChart.vue'
import DeviceRelatedNews from '../components/DeviceRelatedNews.vue'
import DeviceSpecsModal from '../components/DeviceSpecsModal.vue'
import ReviewMediaShelf from '../components/common/ReviewMediaShelf.vue'
import DeviceOptions from '../components/DeviceOptions.vue'
import DeviceConfigurationCards from '../components/DeviceConfigurationCards.vue'
import RecentDevices from '../components/product/RecentDevices.vue'
import BookmarkIcon from '../components/product/BookmarkIcon.vue'
import { useRecentDevices } from '../composables/useRecentDevices'
import { useSavedStore } from '../composables/useCatalogStore.js'
import { skuValue } from '../utils/catalogComparison'
import { detailConfigurationCards, detailOptionGroups, matchingDetailSkus, planDetailOption } from '../utils/deviceDetailOptions'
import { formatPriceCheckedAt } from '../utils/priceDisplay'
import { deviceCategories, detailSelection, loadDeviceDetail, deviceSpecRows, detailCompareRoute, safeDeviceLink, skuLabel, detailPrice, detailVisualSpecs, detailImageBounds } from '../utils/deviceDetail'

const route = useRoute(), router = useRouter(), api = createCatalogApi(request)
const recentHistory = useRecentDevices()
const savedStore = useSavedStore()
const model = ref(null), sku = ref(null), skus = ref([]), loading = ref(true), error = ref(''), errorTitle = ref(''), retryable = ref(false), retry = ref(0), imageFailed = ref(false)
const categoryLabel = computed(() => Object.hasOwn(deviceCategories, route.params.category) ? deviceCategories[route.params.category] : '')
const categoryLink = computed(() => categoryLabel.value
  ? { path:'/products', query:{ category:route.params.category } }
  : null)
const image = computed(() => safeDeviceLink(sku.value?.variant_image_url || sku.value?.image_url || model.value?.image_url, true))
const imageFrame=ref(null)
watch(image,()=>{imageFrame.value=null;imageFailed.value=false})
function fitImage(event){
  const img=event.currentTarget
  if(!image.value?.startsWith('/images/') || img.getAttribute('src')!==image.value)return
  try {
    const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
    const context=canvas.getContext('2d');if(!context)return
    context.drawImage(img,0,0)
    const bounds=detailImageBounds(context.getImageData(0,0,canvas.width,canvas.height))
    if(bounds && (bounds.width<canvas.width || bounds.height<canvas.height))imageFrame.value={width:canvas.width,height:canvas.height,viewBox:[bounds.x,bounds.y,bounds.width,bounds.height].join(' ')}
  }catch{ /* Keep the original image when pixel inspection is unavailable. */ }
}
const specsModal=ref(null), pendingChoices=ref({}), optionNotice=ref(''), selecting=ref(false)
const optionGroups=computed(()=>model.value ? detailOptionGroups(model.value.category,skus.value) : [])
const configurationCards = computed(() => detailConfigurationCards(optionGroups.value, skus.value))
const remainingSkus=computed(()=>matchingDetailSkus(skus.value,pendingChoices.value))
const visualSpecs=computed(()=>model.value ? detailVisualSpecs(model.value.category,specRows.value) : [])
function optionActive(key,value){return sku.value ? skuValue(sku.value,key)===value : pendingChoices.value[key]===value}
function optionPlan(key,value){return planDetailOption(skus.value,optionGroups.value,sku.value,pendingChoices.value,key,value)}
function chooseDimension(key,value){const plan=optionPlan(key,value);if(!plan)return;pendingChoices.value=plan.pending;optionNotice.value=plan.notice;if(plan.sku)chooseOption(String(plan.sku.sku_id))}
function chooseExact(value){optionNotice.value='';chooseOption(String(value))}
const price = computed(() => selecting.value ? null : detailPrice(sku.value))
const savedProduct = computed(() => {
  const device = model.value
  if (!device) return null
  if (device.category === 'smartphone') {
    const options = sku.value ? [sku.value] : skus.value
    return mapSmartphoneGroups(options.map(option => ({
      smartphone_id: device.model_id,
      variant_id: option.sku_id,
      model_name: device.model_name,
      brand_name: device.brand_name || device.brand,
      price_krw: detailPrice(option)?.amount_minor,
      image_url: safeDeviceLink(option.variant_image_url || option.image_url || device.image_url, true),
    })))[0] ?? null
  }
  const category = CATEGORY_DEFINITIONS.find(item => item.dbCategory === device.category)
  return mapCatalogModel(category, { ...device, image_url: safeDeviceLink(device.image_url, true) })
})
const isSaved = computed(() => Boolean(savedProduct.value && savedStore.has(savedProduct.value.slug)))
function toggleSaved() {
  const product = savedProduct.value
  if (!product || selecting.value) return
  savedStore.toggle({
    id: product.id,
    slug: product.slug,
    name: product.name,
    brandName: product.brand.name,
    categorySlug: product.category.dbCategory,
    categoryName: product.category.name,
    variantId: product.defaultVariantId,
    modelId: product.modelId,
    priceKrw: product.currentLowestPriceKrw,
    thumbnailUrl: product.thumbnailUrl,
    compareRoute: product.compareRoute,
  })
}
const specRows = computed(() => model.value ? deviceSpecRows(model.value.category, model.value, sku.value) : [])
const compareRoute = computed(() => model.value && sku.value ? detailCompareRoute(model.value.category, model.value, sku.value) : null)
const showCompareAction = computed(() => Boolean(compareRoute.value && !loading.value && !selecting.value && !error.value))
const releaseDateLabel = computed(() => {
  const value = model.value?.released_on
  if (typeof value !== 'string') return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return ''
  const [, y, m, d] = match, year = Number(y), month = Number(m), day = Number(d)
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) return ''
  return `${year}년 ${month}월 ${day}일`
})
function dateOnly(value) {
  if (!value) return '정보 없음'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric'}).format(date) : '정보 없음'
}
function chooseOption(value) {
  const key = model.value.category === 'smartphone' ? 'variant' : 'sku'
  const query = value ? {[key]:value} : {}
  if (route.path === '/products/laptop/2' && route.query.preview === 'configuration') query.preview = 'configuration'
  router.replace(configurationCards.value
    ? {path:route.path,query,hash:'#configuration-preview'}
    : {path:route.path,query})
}
watch(() => [route.params.category, route.params.modelId, route.query.variant, route.query.sku, retry.value], async (_, previous, onCleanup) => {
  const controller = new AbortController()
  const visit = recentHistory.beginVisit()
  onCleanup(() => {
    controller.abort()
    recentHistory.finishVisit(visit)
  })
  specsModal.value?.close()
  const sameModel=model.value?.category===route.params.category && String(model.value?.model_id)===route.params.modelId
  loading.value=!sameModel; selecting.value=sameModel; error.value=''; imageFailed.value=false; retryable.value=false
  if(!sameModel){model.value=null;sku.value=null;skus.value=[];pendingChoices.value={};optionNotice.value=''}
  try {
    const selection = detailSelection(route.params, route.query)
    const result = await loadDeviceDetail(api, selection, controller.signal)
    if (!controller.signal.aborted) {
      model.value=result.model; sku.value=result.sku; skus.value=result.skus
      if (result.sku) {
        pendingChoices.value={}
        recentHistory.record(result.model, result.sku, image.value, visit)
      }
    }
  } catch (err) {
    if (controller.signal.aborted) return
    if (err.code === 'INVALID_DEVICE' || err.status === 422) { errorTitle.value='기기 주소를 확인해 주세요'; error.value='제품군 또는 모델·옵션 ID가 올바르지 않습니다.' }
    else if (err.status === 404 || err.status === 403) { errorTitle.value='공개된 기기 정보를 찾을 수 없습니다'; error.value='기기나 옵션이 없거나 삭제·비공개 상태일 수 있습니다. 다른 모델이나 옵션으로 자동 변경하지 않습니다.' }
    else { errorTitle.value='기기 정보를 불러오지 못했습니다'; error.value='잠시 후 다시 시도해 주세요.'; retryable.value=true }
  } finally {
    recentHistory.finishVisit(visit)
    if (!controller.signal.aborted) {loading.value=false;selecting.value=false}
  }
}, {immediate:true})
</script>

<style scoped>
.spec-chip-details{display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:baseline;gap:3px 8px;max-width:100%;margin:0;font-size:14px;line-height:1.5}
.spec-chip-details dt{color:var(--text-sub);font-size:13px;white-space:nowrap;overflow-wrap:normal}
.spec-chip-details dd{min-width:0;margin:0;word-break:keep-all;overflow-wrap:anywhere}
.spec-detail-list{box-sizing:border-box;display:grid;gap:4px 12px;width:100%;margin:0;padding:0 0 0 16px;list-style:disc;color:var(--text2);font-size:14px;line-height:1.55}
.spec-detail-list--sensors{grid-template-columns:repeat(auto-fit,minmax(min(100%,104px),1fr))}
.spec-detail-list li{min-width:0;word-break:keep-all;overflow-wrap:anywhere}
.spec-detail-list li::marker{color:var(--text-sub)}
@media(max-width:480px){.visual-spec-block--listed{grid-column:1/-1}}
.detail-breadcrumb a:hover,
.detail-breadcrumb a:focus-visible{
  text-decoration:underline;
  text-underline-offset:3px;
}
.device-detail{max-width:1160px;margin:0 auto;padding:28px 32px 64px;color:var(--text);overflow-wrap:anywhere;min-width:0}.device-detail a{color:inherit;text-decoration:none}.detail-breadcrumb{display:flex;flex-wrap:wrap;gap:10px;font-size:13px;color:var(--text-sub);margin-bottom:22px}.detail-page-heading{margin-bottom:28px}.detail-page-heading h1{font-size:28px;font-weight:800;letter-spacing:-.04em;margin:8px 0 0}
.detail-layout{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:0 32px;align-items:start}.detail-product-column{grid-column:1;grid-row:1;min-width:0;width:100%;max-width:640px;justify-self:center;display:flex;flex-direction:column;align-items:center;text-align:center}.detail-insights{grid-column:2;grid-row:1 / span 2;min-width:0;width:100%;max-width:360px;justify-self:end;display:grid;gap:20px}.detail-specifications{grid-column:1;grid-row:2;min-width:0;width:100%;max-width:640px;justify-self:center}.product-topline{width:100%;display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-bottom:20px;text-align:start}
.product-visual-pedestal{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:clamp(320px,31vw,420px);padding:24px;background:var(--surface-white);border:1px solid var(--line);border-radius:16px;margin-bottom:24px}.product-photo{display:block;width:100%;height:100%;object-fit:contain;object-position:center}.reference-caption-pill{position:absolute;bottom:8px;max-width:calc(100% - 20px);padding:4px 8px;border-radius:99px;background:var(--surface-white);color:var(--text-sub);font-size:11px}.detail-placeholder{display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--text-sub);font-size:14px}.hero-model-name{font-size:clamp(28px,3vw,38px);font-weight:800;line-height:1.3;letter-spacing:-.035em;margin:0;max-width:100%;word-break:keep-all}.release-caption{font-size:13px;line-height:1.7;color:var(--text-sub);margin:0}
.option-notice{font-size:13px;line-height:1.8;color:var(--text-sub);max-width:100%;margin:6px 0}
.hero-price-box{width:100%;min-width:0;display:flex;flex-direction:column;align-items:start;gap:8px;margin:0;padding-bottom:20px;border-bottom:1px solid var(--line)}.hero-price-main{font-size:clamp(26px,2.6vw,34px);font-weight:800;line-height:1.4;color:var(--text)}.hero-price-note{font-size:13px;line-height:1.7;color:var(--text-sub)}.hero-price-note.warn{color:var(--sem-warn-ink)}.seller-price-mini{font-size:12px;line-height:1.7;color:var(--text-sub);max-width:100%}.hero-change-btn{display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;margin-top:6px;border:1px solid var(--line2);border-radius:999px;font-size:13px;font-weight:650;background:var(--surface-white)}
.detail-price-panel{min-width:0}.detail-price-panel h2{font-size:22px}.trend-disclaimer{font-size:12px;line-height:1.8;color:var(--text-sub);margin-top:12px}.detail-insights :deep(.ptrend){margin-top:0}.detail-insights :deep(.ptrend__card){margin-top:0;padding:14px;background:var(--surface-white)}.detail-insights :deep(.ptrend__title){font-size:17px}.detail-insights :deep(.ptrend__subline){flex-wrap:wrap;font-size:13px}.detail-insights :deep(.ptrend__ranges){flex-wrap:wrap;justify-content:start;gap:4px}.detail-insights :deep(.ptrend__range-pill){min-height:44px;padding:4px 8px;font-size:12px}.detail-insights :deep(.ptrend__state),.detail-insights :deep(.ptrend__empty),.detail-insights :deep(.ptrend__xaxis){font-size:13px;color:var(--text-sub)}.detail-insights :deep(.ptrend__state--err){color:var(--sem-err-ink)}.detail-insights :deep(.ptrend__help-btn){min-width:32px;min-height:32px}.detail-insights :deep(.ptrend__ext-link){font-size:13px}
.apple-section-divider{border-top:1px solid var(--line);margin:32px 0 28px}.visual-specs-area{margin-bottom:28px}.specs-column{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px 24px}.visual-spec-block{display:flex;flex-direction:column;align-items:start;min-width:0;gap:8px}.spec-icon-holder{color:var(--acc2)}.spec-headline-val{font-size:23px;font-weight:750;line-height:1.4;letter-spacing:-.025em;max-width:100%;word-break:keep-all}.spec-sub-caption{font-size:14px;line-height:1.7;color:var(--text-sub);max-width:100%;word-break:keep-all}.detailed-toggle-wrap{padding:12px 0 24px}.detail-specs-btn{display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;min-height:46px;max-width:100%;padding:12px 20px;border:1px solid var(--line2);border-radius:12px;background:var(--surface-white);color:var(--text);font-size:15px;font-weight:650;cursor:pointer}.btn-meta{font-size:13px;color:var(--text-sub)}.detail-specs{border-top:1px solid var(--line)}.detail-specs>div{display:grid;grid-template-columns:minmax(100px,1fr) minmax(0,2fr);gap:18px;padding:15px 0;border-bottom:1px solid var(--line)}.detail-specs dt{font-size:14px;color:var(--text-sub)}.detail-specs dd{margin:0;font-size:15px;line-height:1.8}.detail-sources{margin-top:24px;font-size:14px;line-height:2;color:var(--text-sub)}.detail-sources h3{font-size:15px}.detail-sources a{display:block;text-decoration:underline}.detail-sources p{color:var(--text-sub)}.detail-footer-links{display:flex;flex-wrap:wrap;gap:20px;font-size:14px;color:var(--text-sub)}.detail-state{padding:40px 16px;line-height:2}.detail-state p{color:var(--text-sub)}.detail-state h2{font-size:24px}.detail-state a,.detail-state button{display:inline-block;padding:10px 16px;border:1px solid var(--line);border-radius:99px;margin:12px 12px 0 0}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}a:focus-visible,button:focus-visible{outline:2px solid var(--text);outline-offset:4px}
@media(max-width:980px){.detail-layout{grid-template-columns:minmax(0,1fr);gap:28px}.detail-product-column,.detail-insights,.detail-specifications{grid-column:auto;grid-row:auto}.detail-insights{gap:20px;justify-self:center}.apple-section-divider{margin-top:0}.product-visual-pedestal{height:380px}.detail-page-heading h1{font-size:26px}}
@media(max-width:480px){.product-topline{align-items:center;text-align:center}.device-detail{padding:22px 16px 48px}.product-visual-pedestal{height:300px;padding:18px}.hero-model-name{font-size:29px}.specs-column{gap:24px 16px}.spec-headline-val{font-size:21px}.detail-specs>div{grid-template-columns:minmax(80px,1fr) minmax(0,1.8fr);gap:14px}.detail-insights :deep(.ptrend__card){padding:14px}.detail-specs-btn{padding:12px 16px}}
.detail-compare-float{
  position:fixed;
  z-index:55;
  right:max(32px,calc((100% - 1160px)/2 + 32px));
  bottom:calc(16px + var(--detail-compare-offset,env(safe-area-inset-bottom,0px)));
}
.detail-compare-float .hero-change-btn{
  min-height:48px;
  margin-top:0;
  gap:10px;
  padding:10px 18px;
  background:var(--text);
  color:var(--bg);
  border-color:var(--text);
  box-shadow:0 5px 18px rgba(0,0,0,.22);
}
.detail-compare-float .hero-change-btn:hover{text-decoration:underline;text-underline-offset:3px}
:global(body.has-tray .device-detail){
  --detail-compare-offset:var(--compare-tray-height,84px);
}
:global(body:has(.device-detail--compare-visible)){
  padding-bottom:calc(80px + env(safe-area-inset-bottom,0px));
}
:global(body.has-tray:has(.device-detail--compare-visible)){
  padding-bottom:calc(80px + var(--compare-tray-height,84px));
}
@media(max-width:980px){
  .detail-compare-float{
    inset-inline:16px;
    max-width:440px;
    margin-inline:auto;
  }
  .detail-compare-float .hero-change-btn{
    display:flex;
    justify-content:center;
    width:100%;
  }
}
@media(max-width:639px){
  :global(body.has-tray .device-detail){--detail-compare-offset:var(--compare-tray-height,128px)}
  :global(body.has-tray:has(.device-detail--compare-visible)){padding-bottom:calc(80px + var(--compare-tray-height,128px))}
}
.product-title-row {
  display:flex;
  align-items:center;
  gap:8px;
  max-width:100%;
}
.product-title-row .hero-model-name { min-width:0; overflow-wrap:anywhere; }
.detail-save-button {
  flex:0 0 auto;
  display:grid;
  place-items:center;
  width:34px;
  height:34px;
  padding:0;
  border:1px solid var(--hairline-strong);
  border-radius:9px;
  background:var(--card-inner);
  color:var(--text-sub);
  cursor:pointer;
}
.detail-save-button:hover,.detail-save-button[aria-pressed="true"] {
  border-color:var(--acc);
  color:var(--acc2);
}
.detail-save-button[aria-pressed="true"] { background:var(--action-subtle); }
.detail-save-button:focus-visible { outline:2px solid var(--acc2); outline-offset:3px; }
.detail-save-button:disabled { cursor:wait; }
</style>
