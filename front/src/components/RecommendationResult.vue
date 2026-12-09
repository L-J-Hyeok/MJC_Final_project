<template>
  <section aria-label="추천 진행 및 결과" aria-live="polite" :aria-busy="loading">
    <!-- Skeleton Loading State (Prevents layout shift) -->
    <div v-if="loading" class="result-skeleton-wrap" role="status">
      <p class="skeleton-status-text">조건에 맞는 제품을 검토하고 있어요. 잠시 기다려 주세요.</p>
      <div class="recommendation-grid">
        <div v-for="n in 2" :key="'rec-skel-' + n" class="skeleton-result-card">
          <div class="skeleton-block skel-stage"></div>
          <div class="skeleton-block skel-line lg"></div>
          <div class="skeleton-block skel-line sm"></div>
          <div class="skel-stat-row">
            <div class="skeleton-block skel-stat"></div>
            <div class="skeleton-block skel-stat"></div>
            <div class="skeleton-block skel-stat"></div>
          </div>
          <div class="skeleton-block skel-price"></div>
        </div>
      </div>
    </div>

    <!-- Error State -->
    <v-alert v-else-if="error" type="error" variant="tonal" role="alert">{{ error }}</v-alert>

    <!-- Results -->
    <Transition name="reveal" appear>
      <div v-if="!loading && !error && result" class="result-content-wrap">
        <div class="result-header-band"><p v-if="result.validity_note">{{ result.validity_note }}</p>
          <h2 tabindex="-1">{{ resultHeading }}</h2>
          <p v-if="result.status === 'no_match'" class="status-lead">
            현재 예산·필수 조건과 유효한 가격을 모두 충족하는 제품이 없어요. 조건은 자동으로 완화하지 않았습니다.
          </p>
          <p v-if="result.status === 'clarify'" class="status-lead">
            아래 내용을 참고해 조건을 구체화한 뒤 다시 요청해 주세요.
          </p>
          <p v-if="result.status === 'keep'" class="status-lead">
            현재 기기를 계속 사용하는 선택도 고려해 보세요.
          </p>
          <p v-if="result.status === 'defer'" class="status-lead">
            지금 바로 구매하기보다 추가 정보를 확인해 주세요.
          </p>
        </div>

        <div
          v-if="result.questions?.length || result.keep_reasons?.length || result.keep_cautions?.length"
          class="decision-notes-card"
        >
          <ul v-if="result.questions?.length" class="notes-list">
            <li v-for="(question, i) in result.questions" :key="'q-' + i">{{ question }}</li>
          </ul>
          <ul v-if="result.keep_reasons?.length" class="notes-list">
            <li v-for="(reason, i) in result.keep_reasons" :key="'kr-' + i">{{ text(reason) }}</li>
          </ul>
          <ul v-if="result.keep_cautions?.length" class="notes-list">
            <li v-for="(reason, i) in result.keep_cautions" :key="'kc-' + i">{{ text(reason) }}</li>
          </ul>
        </div>

        <section v-if="result.status === 'no_match' && result.budget_alternatives?.length"
          aria-labelledby="budget-alternatives-title" class="decision-notes-card">
          <h3 id="budget-alternatives-title">예산 초과 대안</h3>
          <p>다른 필수 조건을 충족하는 제품입니다. 금액은 조회 당시 참고 가격입니다.</p>
          <ul class="notes-list">
            <li v-for="item in result.budget_alternatives" :key="item.sku_id">
              <strong>{{ item.model_name }}</strong>
              <span v-if="item.storage_gb"> · {{ item.storage_gb }}GB</span>
              <span v-if="item.ram_gb"> · RAM {{ item.ram_gb }}GB</span>
              <p>{{ item.price_krw.toLocaleString('ko-KR') }}원 · 예산보다 {{ item.over_budget_krw.toLocaleString('ko-KR') }}원 높음</p>
              <p v-if="item.pros?.length">{{ item.pros.join(' · ') }}</p>
              <p v-if="item.cons?.length">{{ item.cons.join(' · ') }}</p>
            </li>
          </ul>
        </section>

        <!-- Product Spotlight Cards -->
        <div v-if="result.status === 'recommend'" class="recommendation-grid">
          <v-card v-for="(item, idx) in result.items || []" :key="item.variant_id" class="member-card result-card">
            <!-- Top Product Showcase Header -->
            <div class="product-stage-band">
              <span class="rank-pill">추천 0{{ idx + 1 }}</span>
              <img v-if="selectedImage(item)" :src="selectedImage(item)" class="spotlight-phone-svg" alt="" />
              <svg v-else viewBox="0 0 80 124" class="spotlight-phone-svg" aria-hidden="true">
                <rect x="6" y="4" width="68" height="116" rx="14" fill="#ffffff" stroke="#71717a" stroke-width="2" />
                <rect x="12" y="14" width="56" height="94" rx="7" fill="#f5f5f7" stroke="#d4d4d8" stroke-width="1.2" />
                <circle cx="40" cy="9" r="2" fill="#52525b" />
                <rect x="30" y="112" width="20" height="2.5" rx="1.25" fill="#a1a1aa" />
              </svg>
            </div>

            <div class="card-body-pad">
              <div class="model-head">
                <h3>{{ item.product?.model_name || '제품 정보 없음' }}</h3>
                <p class="model-number">{{ item.product?.domestic_model_number || '모델번호 정보 없음' }}</p>
              </div>

              <!-- Key Specs Stat Strip -->
              <dl class="spec-stat-grid">
                <template v-if="!item.category || item.category === 'smartphone'">
                  <div
                    v-for="tile in smartphoneStatTiles(item)"
                    :key="tile.label"
                    :class="['stat-tile', { 'is-stat-win': tile.win }]"
                  >
                    <dt>
                      {{ tile.label }}
                      <span v-if="tile.win" class="stat-win-badge">우세</span>
                    </dt>
                    <dd :title="tile.value">{{ tile.value }}</dd>
                  </div>
                </template>
                <template v-else-if="item.category === 'tablet'">
                  <div :class="['stat-tile', { 'is-stat-win': isMetricWinner(item, 'screen_inches') }]">
                    <dt>화면<span v-if="isMetricWinner(item, 'screen_inches')" class="stat-win-badge">우세</span></dt>
                    <dd>{{ spec(item.product?.specifications?.screen_inches || item.specifications?.screen_inches, '인치') }}</dd>
                  </div>
                  <div :class="['stat-tile', { 'is-stat-win': isMetricWinner(item, 'storage_ram') }]">
                    <dt>저장 / RAM<span v-if="isMetricWinner(item, 'storage_ram')" class="stat-win-badge">우세</span></dt>
                    <dd>{{ spec(item.product?.storage_gb, 'GB') }} / {{ spec(item.product?.ram_gb, 'GB') }}</dd>
                  </div>
                  <div
                    v-for="tile in extraCatalogStatTiles(item)"
                    :key="tile.label"
                    :class="['stat-tile', { 'is-stat-win': tile.win }]"
                  >
                    <dt>{{ tile.label }}<span v-if="tile.win" class="stat-win-badge">우세</span></dt>
                    <dd :title="tile.value">{{ tile.value }}</dd>
                  </div>
                </template>
                <template v-else-if="item.category === 'laptop'">
                  <div class="stat-tile">
                    <dt>CPU</dt>
                    <dd :title="item.product?.options?.cpu || item.options?.cpu || item.product?.processor_model || '정보 없음'">{{ item.product?.options?.cpu || item.options?.cpu || item.product?.processor_model || '정보 없음' }}</dd>
                  </div>
                  <div :class="['stat-tile', { 'is-stat-win': isMetricWinner(item, 'storage_ram') }]">
                    <dt>RAM / 저장<span v-if="isMetricWinner(item, 'storage_ram')" class="stat-win-badge">우세</span></dt>
                    <dd>{{ spec(item.product?.ram_gb, 'GB') }} / {{ formatStorage(item.product?.storage_gb) }}</dd>
                  </div>
                  <div
                    v-for="tile in extraCatalogStatTiles(item)"
                    :key="tile.label"
                    :class="['stat-tile', { 'is-stat-win': tile.win }]"
                  >
                    <dt>{{ tile.label }}<span v-if="tile.win" class="stat-win-badge">우세</span></dt>
                    <dd :title="tile.value">{{ tile.value }}</dd>
                  </div>
                </template>
                <template v-else-if="item.category === 'smartwatch'">
                  <div v-if="smartwatchCaseSize(item)" class="stat-tile">
                    <dt>케이스 크기</dt>
                    <dd>{{ smartwatchCaseSize(item) }}mm</dd>
                  </div>
                  <div class="stat-tile">
                    <dt>호환 OS</dt>
                    <dd>{{ formatCompatibleOs(item) }}</dd>
                  </div>
                  <div class="stat-tile">
                    <dt>연결</dt>
                    <dd>{{ item.product?.connectivity === 'cellular' ? '셀룰러+GPS' : formatConnectivity(item.product?.connectivity) }}</dd>
                  </div>
                  <div
                    v-for="tile in extraCatalogStatTiles(item)"
                    :key="tile.label"
                    :class="['stat-tile', { 'is-stat-win': tile.win }]"
                  >
                    <dt>{{ tile.label }}<span v-if="tile.win" class="stat-win-badge">우세</span></dt>
                    <dd :title="tile.value">{{ tile.value }}</dd>
                  </div>
                </template>
                <template v-else-if="item.category === 'earbuds'">
                  <div class="stat-tile">
                    <dt>노이즈캔슬링</dt>
                    <dd>{{ item.product?.specifications?.anc || item.specifications?.anc ? 'ANC 지원' : '일반' }}</dd>
                  </div>
                  <div :class="['stat-tile', { 'is-stat-win': isMetricWinner(item, 'battery_hours') }]">
                    <dt>재생 시간<span v-if="isMetricWinner(item, 'battery_hours')" class="stat-win-badge">우세</span></dt>
                    <dd>{{ item.product?.specifications?.battery_hours ? `${item.product.specifications.battery_hours}시간` : '정보 없음' }}</dd>
                  </div>
                  <div
                    v-for="tile in extraCatalogStatTiles(item)"
                    :key="tile.label"
                    :class="['stat-tile', { 'is-stat-win': tile.win }]"
                  >
                    <dt>{{ tile.label }}<span v-if="tile.win" class="stat-win-badge">우세</span></dt>
                    <dd :title="tile.value">{{ tile.value }}</dd>
                  </div>
                </template>
                <template v-else-if="item.category === 'speaker'">
                  <div :class="['stat-tile', { 'is-stat-win': isMetricWinner(item, 'power_w') }]">
                    <dt>정격 출력<span v-if="isMetricWinner(item, 'power_w')" class="stat-win-badge">우세</span></dt>
                    <dd>{{ spec(item.product?.specifications?.power_w ?? item.specifications?.power_w ?? item.power_w, 'W') }}</dd>
                  </div>
                  <div :class="['stat-tile', { 'is-stat-win': isMetricWinner(item, 'battery_hours') }]">
                    <dt>방수 / 배터리<span v-if="isMetricWinner(item, 'battery_hours')" class="stat-win-badge">우세</span></dt>
                    <dd>{{ item.product?.specifications?.water_resistance || item.specifications?.water_resistance || '정보 없음' }} / {{ (item.product?.specifications?.battery_hours || item.specifications?.battery_hours) ? `${item.product?.specifications?.battery_hours || item.specifications?.battery_hours}시간` : '정보 없음' }}</dd>
                  </div>
                  <div
                    v-for="tile in extraCatalogStatTiles(item)"
                    :key="tile.label"
                    :class="['stat-tile', { 'is-stat-win': tile.win }]"
                  >
                    <dt>{{ tile.label }}<span v-if="tile.win" class="stat-win-badge">우세</span></dt>
                    <dd :title="tile.value">{{ tile.value }}</dd>
                  </div>
                </template>
                <div class="stat-tile">
                  <dt>색상</dt>
                  <dd>
                    <select v-if="item.color_options?.length > 1" class="color-select" aria-label="색상 선택"
                      :value="selectedVariant(item).variant_id" @change="chooseColor(item, $event.target.value)">
                      <option v-for="option in item.color_options" :key="option.variant_id" :value="option.variant_id">
                        {{ option.color }}
                      </option>
                    </select>
                    <span v-else>{{ selectedVariant(item).color || '정보 없음' }}</span>
                  </dd>
                </div>
              </dl>

              <!-- Price Block with Semantic Warnings Preserved -->
              <div :class="['price-block', { 'is-price-win': isMetricWinner(item, 'price') }]">
                <div class="price-head-row">
                  <strong :class="['price-type-label', { verified: isVerifiedPrice(item.price) }]">
                    {{ priceLabel(item.price) }}
                  </strong>
                  <span v-if="isMetricWinner(item, 'price')" class="stat-win-badge">최저가</span>
                </div>
                <p class="price-amount">{{ money(priceAmount(item.price)) }}</p>
                <p v-if="isDanawaRef(item.price)" class="price-dev-notice">
                  다나와 수집 당시 참고 가격입니다. 실제 최종 결제가격과 다를 수 있으며, 판매 가격은 구매 조건에 따라 달라질 수 있습니다.
                </p>
                <p v-else-if="development(item.price)" class="price-dev-notice">
                  실제 구매 가능 가격이 아닙니다. 배송비·재고·구매 조건은 확인이 필요합니다.
                </p>
                <p v-if="item.price?.warning && !isDanawaRef(item.price)" class="price-warning" role="note">{{ item.price.warning }}</p>
                <div class="price-meta-foot">
                  <p v-if="item.price?.source_name" class="price-source">출처: {{ item.price.source_name }}</p>
                  <small class="price-date">{{ formatPriceBasis(item.price) }}</small>
                  <a
                    v-if="danawaUrl(item.price)"
                    :href="danawaUrl(item.price)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="compare-handoff-link"
                  >
                    실시간 가격조회 →
                  </a>
                </div>
              </div>

              <section v-if="item.comparison_with_owned" class="reasons-section owned-compare-panel">
                <div class="owned-compare-head">
                  <h4>현재 기기와 비교</h4>
                  <router-link :to="compareUrl(item)" class="compare-handoff-btn">제품 사양 직접 비교 →</router-link>
                </div>
                <p v-if="!item.comparison_with_owned.comparable" class="owned-incomparable">{{ item.comparison_with_owned.reason }}</p>

                <template v-else>
                  <div class="owned-compare-grid">
                    <div
                      v-for="[key, value] in structuredComparisonEntries(item.comparison_with_owned.fields)"
                      :key="key"
                      class="owned-metric-card"
                    >
                      <span class="owned-metric-label">{{ comparisonLabels[key] || key }}</span>
                      <strong v-if="key === 'price' && value.candidate_total_krw != null" class="owned-metric-val">
                        {{ value.candidate_total_krw.toLocaleString('ko-KR') }}원
                        <small class="owned-metric-sub">{{ value.price_source === 'danawa_reference' ? '다나와 참고가' : '참고가' }}</small>
                      </strong>
                      <strong v-else class="owned-metric-val">
                        {{ formatComparisonValue(value.current) }} → {{ formatComparisonValue(value.candidate) }}
                        <span v-if="value.unit" class="owned-metric-unit">{{ formatUnit(value.unit) }}</span>
                      </strong>
                    </div>
                  </div>

                  <div v-if="noteComparisonEntries(item.comparison_with_owned.fields).length" class="owned-note-box">
                    <div
                      v-for="[key, value] in noteComparisonEntries(item.comparison_with_owned.fields)"
                      :key="'note-' + key"
                      class="owned-note-row"
                    >
                      <span class="owned-note-key">{{ comparisonLabels[key] || key }}</span>
                      <div class="owned-note-body">
                        <span v-if="key === 'chipset'" class="owned-note-chipset">
                          {{ value.current || '정보 없음' }} → {{ value.candidate || '정보 없음' }}
                        </span>
                        <span class="owned-note-text">{{ value.note || '비교 불가: 검증된 자료 부족' }}</span>
                      </div>
                    </div>
                  </div>

                  <ul
                    v-if="comparisonSummaryItems(item.comparison_with_owned).length"
                    class="owned-summary-list"
                  >
                    <li
                      v-for="(entry, idx) in comparisonSummaryItems(item.comparison_with_owned)"
                      :key="'sum-' + idx"
                      :class="['owned-summary-item', `is-${entry.kind}`]"
                    >
                      <span class="owned-summary-pill">{{ entry.label }}</span>
                      <span>{{ entry.text }}</span>
                    </li>
                  </ul>
                </template>
              </section>
              <!-- Recommendation Reasons -->
              <div class="reasons-section">
                <h4>추천 근거</h4>
                <ul class="reasons-list">
                  <li v-for="(reason, i) in item.reasons || []" :key="'r-' + i">{{ text(reason) }}</li>
                </ul>
                <ul v-if="item.uncertainties?.length" class="uncertainties">
                  <li v-for="(note, i) in item.uncertainties" :key="'u-' + i">{{ note }}</li>
                </ul>
                <div v-if="!item.comparison_with_owned && (item.variant_id || item.sku_id)" class="result-card-actions">
                  <router-link :to="compareUrl(item)" class="compare-handoff-link">이 제품 사양 직접 비교 →</router-link>
                </div>
              </div>
            </div>
          </v-card>
        </div>

        <p v-if="result.status === 'recommend' && !result.items?.length" class="empty-items-note">
          표시할 제품 정보가 없습니다. 잠시 후 다시 확인해 주세요.
        </p>

        <section
          v-if="result.status === 'recommend' && result.profile_preference_alternatives?.items?.length"
          class="profile-alt-box"
          aria-labelledby="profile-alt-toggle"
        >
          <button
            id="profile-alt-toggle"
            type="button"
            class="profile-alt-trigger"
            :aria-expanded="profileAltOpen ? 'true' : 'false'"
            @click="profileAltOpen = !profileAltOpen"
          >
            <span class="profile-alt-badge">내 성향 참고</span>
            <span class="profile-alt-prompt">{{ result.profile_preference_alternatives.prompt_text }}</span>
            <span class="profile-alt-chevron" aria-hidden="true">{{ profileAltOpen ? '접기 ▴' : '열어보기 ▾' }}</span>
          </button>
          <div v-if="profileAltOpen" class="profile-alt-panel">
            <ul class="profile-alt-list">
              <li
                v-for="alt in result.profile_preference_alternatives.items"
                :key="'alt-' + (alt.variant_id || alt.sku_id)"
                class="profile-alt-item"
              >
                <div class="profile-alt-thumb">
                  <img
                    v-if="altImage(alt)"
                    :src="altImage(alt)"
                    :alt="`${alt.brand || ''} ${alt.model_name || ''}`.trim()"
                    class="profile-alt-img"
                    loading="lazy"
                  >
                  <span v-else class="profile-alt-thumb-fallback" aria-hidden="true">
                    {{ (alt.brand || 'IT').slice(0, 2).toUpperCase() }}
                  </span>
                </div>
                <div class="profile-alt-info">
                  <div class="profile-alt-title-row">
                    <span class="profile-alt-brand">{{ alt.brand }}</span>
                    <strong class="profile-alt-name">{{ alt.model_name }}</strong>
                    <span v-if="alt.domestic_model_number || alt.model_number" class="profile-alt-model-no">
                      {{ alt.domestic_model_number || alt.model_number }}
                    </span>
                  </div>
                  <p v-if="alt.spec_summary" class="profile-alt-spec">{{ alt.spec_summary }}</p>
                  <div class="profile-alt-footer">
                    <span class="profile-alt-price">
                      {{ money(alt.effective_price_krw ?? priceAmount(alt.price)) }}
                    </span>
                    <router-link :to="compareUrl(alt)" class="profile-alt-compare">
                      추천 제품과 비교 →
                    </router-link>
                  </div>
                </div>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </Transition>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { resolveDeviceImage } from '../utils/deviceImages.js'
const CONN_MAP = { wifi: 'Wi-Fi', 'wi-fi': 'Wi-Fi', cellular: '셀룰러', bluetooth: 'Bluetooth', gps: 'GPS', lte: 'LTE', '5g': '5G', wired: '유선', wireless: '무선' }
const formatConnectivity = (value) => {
  const raw = String(value || '').trim()
  if (!raw) return 'Wi-Fi / 블루투스'
  return raw.split(/[,/|]+/).map(p => CONN_MAP[p.trim().toLowerCase()] || p.trim()).filter(Boolean).join(' · ')
}
const formatPriceBasis = (price) => {
  if (!price || isExpired(price)) return '가격 기준 시각 미확인'
  const raw = price.observed_at || price.checked_at
  if (!raw) return '가격 기준 시각 미확인'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return '가격 기준 시각 미확인'
  const parts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' }).formatToParts(date)
  const val = t => Number(parts.find(p => p.type === t)?.value)
  return `${val('year')}년 ${val('month')}월 ${val('day')}일 ${val('hour')}시 가격 기준`
}

const props = defineProps({ result: Object, loading: Boolean, error: String, ownedVariantId: [String, Number] })

const selectedColors = reactive({})
const profileAltOpen = ref(false)
watch(() => props.result, () => {
  profileAltOpen.value = false
  for (const key of Object.keys(selectedColors)) delete selectedColors[key]
})

function selectedVariant(item) {
  const itemKey = item.variant_id || item.sku_id
  return item.color_options?.find(option => (option.variant_id || option.sku_id) === selectedColors[itemKey])
    || { variant_id: item.variant_id || item.sku_id, sku_id: item.sku_id, color: item.product?.color }
}

function chooseColor(item, variantId) {
  const itemKey = item.variant_id || item.sku_id
  if (item.color_options?.some(option => (option.variant_id || option.sku_id) === variantId)) {
    selectedColors[itemKey] = variantId
  }
}

function selectedImage(item) {
  return resolveDeviceImage({ ...item.product, ...selectedVariant(item) })
}

function altImage(alt) {
  if (!alt) return null
  return resolveDeviceImage({
    brand: alt.brand,
    model_name: alt.model_name,
    domestic_model_number: alt.domestic_model_number || alt.model_number,
    model_number: alt.model_number || alt.domestic_model_number,
    color: alt.color,
    category: alt.category || props.result?.category || 'smartphone',
    thumbnail_url: alt.thumbnail_url,
    image_url: alt.image_url
  })
}

function resolveOwnedVariantId() {
  const raw =
    props.ownedVariantId ||
    props.result?.owned_variant_id ||
    props.result?.input_snapshot?.owned_device_snapshot?.product?.variant_id
  return raw ? String(raw) : ''
}

function compareUrl(item) {
  const selected = selectedVariant(item)
  const candidateId = selected.variant_id ? String(selected.variant_id) : (selected.sku_id ? String(selected.sku_id) : '')
  const ownedId = resolveOwnedVariantId()
  const ids = []
  if (ownedId && ownedId !== candidateId) ids.push(ownedId)
  if (candidateId) ids.push(candidateId)

  let peer = null
  if (!ownedId && candidateId && Array.isArray(props.result?.items)) {
    peer = props.result.items.find(other => {
      const otherId = other?.variant_id || other?.sku_id
      const thisId = item?.variant_id || item?.sku_id
      return otherId && String(otherId) !== String(thisId)
    })
    if (peer) {
      const peerSelected = selectedVariant(peer)
      const peerId = peerSelected.variant_id ? String(peerSelected.variant_id) : (peerSelected.sku_id ? String(peerSelected.sku_id) : '')
      if (peerId) ids.push(peerId)
    }
  }

  const params = new URLSearchParams()
  const cat = props.result?.category || item?.category
  if (cat && cat !== 'smartphone') params.set('category', cat)
  if (item?.model_id) params.set('model_id', String(item.model_id))
  if (selected?.sku_id || item?.sku_id) params.set('sku_id', String(selected?.sku_id || item.sku_id))
  if (peer?.model_id) params.set('peer_model_id', String(peer.model_id))
  if (peer) {
    const peerSku = selectedVariant(peer)?.sku_id || peer.sku_id
    if (peerSku) params.set('peer_sku_id', String(peerSku))
  }
  if (ids.length) params.set('variants', ids.join(','))
  if (ownedId) params.set('owned_variant_id', ownedId)
  if (candidateId) params.set('variant_id', candidateId)
  const qs = params.toString()
  return qs ? `/compare?${qs}` : '/compare'
}

const formatStorage = gb => {
  const n = Number(gb)
  if (!Number.isFinite(n) || n <= 0) return '정보 없음'
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024}TB`
  return `${n}GB`
}

const formatCameraStat = cam => {
  if (!cam || typeof cam !== 'object') return null
  const parts = []
  if (cam.main_camera_mp) parts.push(`메인 ${cam.main_camera_mp}MP`)
  if (cam.ultrawide_camera_mp) parts.push(`초광각 ${cam.ultrawide_camera_mp}MP`)
  else if (cam.front_camera_mp) parts.push(`전면 ${cam.front_camera_mp}MP`)
  return parts.length ? parts.join(' · ') : null
}

const extractMetricNumber = (item, metric) => {
  const p = item?.product || {}
  const specs = p.specifications || item?.specifications || {}
  const num = v => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  switch (metric) {
    case 'battery_mah': return num(p.battery_mah ?? specs.battery_mah)
    case 'battery_wh': return num(specs.battery_wh)
    case 'battery_hours': return num(specs.battery_hours)
    case 'camera_mp': return num(p.camera_specs?.main_camera_mp)
    case 'display': {
      const hz = num(p.refresh_hz ?? specs.refresh_hz) || 0
      const inch = num(p.screen_inches ?? specs.screen_inches) || 0
      return (hz || inch) ? (hz * 100 + inch) : null
    }
    case 'screen_inches': return num(p.screen_inches ?? specs.screen_inches)
    case 'weight_g': return num(p.weight_g ?? specs.weight_g)
    case 'storage_gb': return num(p.storage_gb)
    case 'ram_gb': return num(p.ram_gb)
    case 'storage_ram': {
      const st = num(p.storage_gb) || 0
      const rm = num(p.ram_gb) || 0
      return (st || rm) ? (st + rm * 100) : null
    }
    case 'power_w': return num(specs.power_w ?? item?.power_w)
    case 'price': {
      const pr = item?.price || {}
      return num(pr.total_krw ?? pr.amount_krw ?? pr.budget_basis_krw)
    }
    default: return null
  }
}

const LOWER_IS_BETTER_METRICS = new Set(['weight_g', 'price'])

const isMetricWinner = (item, metric) => {
  const items = Array.isArray(props.result?.items) ? props.result.items : []
  if (items.length < 2) return false
  const myVal = extractMetricNumber(item, metric)
  if (myVal === null) return false
  // 업그레이드 모드에서는 보유 기기보다 열세이거나 동일한 항목(예: 5000mAh 보유 중인데 5000mAh/4900mAh 추천)에 '우세' 배지를 붙이지 않음
  const ownedFields = item?.comparison_with_owned?.fields
  if (ownedFields && typeof ownedFields === 'object') {
    const fieldKey = metric === 'storage_ram' ? 'storage_gb' : metric
    const comp = ownedFields[fieldKey]
    const curVal = Number(comp?.current)
    const candVal = Number(comp?.candidate)
    if (Number.isFinite(curVal) && Number.isFinite(candVal) && curVal > 0 && candVal > 0) {
      if (LOWER_IS_BETTER_METRICS.has(metric) ? candVal >= curVal : candVal <= curVal) return false
    }
  }
  const vals = items.map(it => extractMetricNumber(it, metric)).filter(v => v !== null)
  if (vals.length < 2) return false
  const best = LOWER_IS_BETTER_METRICS.has(metric) ? Math.min(...vals) : Math.max(...vals)
  const worst = LOWER_IS_BETTER_METRICS.has(metric) ? Math.max(...vals) : Math.min(...vals)
  if (best === worst) return false
  return myVal === best
}

const smartphoneStatTiles = item => {
  const p = item?.product || {}
  const applied = props.result?.applied_conditions || props.result?.input_snapshot || {}
  const priorities = Array.isArray(applied?.soft?.priorities) ? applied.soft.priorities : []
  const usages = Array.isArray(applied?.hard?.usages) ? applied.hard.usages : []
  const hard = applied?.hard || {}

  const order = [...priorities]
  if (hard.min_battery_mah != null && !order.includes('battery')) order.push('battery')
  if (usages.includes('camera') && !order.includes('camera')) order.push('camera')
  if ((hard.min_refresh_hz != null || hard.min_screen_inches != null) && !order.includes('display')) order.push('display')
  if ((usages.includes('gaming') || usages.includes('coding')) && !order.includes('performance')) order.push('performance')
  if (hard.max_weight_g != null && !order.includes('portability')) order.push('portability')

  const tiles = []
  const seen = new Set()
  const addTile = (label, value, win = false) => {
    if (!label || seen.has(label)) return
    seen.add(label)
    tiles.push({ label, value, win })
  }

  for (const key of order) {
    if (tiles.length >= 2) break
    if (key === 'battery' && p.battery_mah != null) {
      addTile('배터리', `${Number(p.battery_mah).toLocaleString('ko-KR')}mAh`, isMetricWinner(item, 'battery_mah'))
    } else if (key === 'camera') {
      const camText = formatCameraStat(p.camera_specs)
      if (camText) addTile('카메라', camText, isMetricWinner(item, 'camera_mp'))
    } else if (key === 'display' && (p.screen_inches != null || p.refresh_hz != null)) {
      const parts = []
      if (p.screen_inches != null) parts.push(`${p.screen_inches}형`)
      if (p.refresh_hz != null) parts.push(`${p.refresh_hz}Hz`)
      addTile('디스플레이', parts.join(' · '), isMetricWinner(item, 'display'))
    } else if (key === 'performance' && p.chipset) {
      addTile('칩셋', p.chipset, false)
    } else if (key === 'portability' && p.weight_g != null) {
      addTile('무게', `${p.weight_g}g`, isMetricWinner(item, 'weight_g'))
    } else if (key === 'storage' && p.storage_gb != null) {
      addTile('저장 용량', spec(p.storage_gb, 'GB'), isMetricWinner(item, 'storage_gb'))
    }
  }

  // 기본 저장 용량 / RAM 타일은 우선순위 타일이 2개 미만일 때 보완 (우선순위 타일이 있어도 용량·RAM 요약 유지)
  if (tiles.length === 0) {
    addTile('저장 용량', spec(p.storage_gb, 'GB'), isMetricWinner(item, 'storage_gb'))
    addTile('RAM', spec(p.ram_gb, 'GB'), isMetricWinner(item, 'ram_gb'))
  } else {
    addTile('저장 / RAM', `${spec(p.storage_gb, 'GB')} / ${spec(p.ram_gb, 'GB')}`, isMetricWinner(item, 'storage_ram'))
  }
  return tiles
}

const smartwatchCaseSize = item => {
  return item?.product?.case_size_mm ?? item?.product?.options?.case_size_mm ?? item?.options?.case_size_mm ?? null
}

const extraCatalogStatTiles = item => {
  const p = item?.product || {}
  const specs = p.specifications || item?.specifications || {}
  const opts = p.options || item?.options || {}
  const applied = props.result?.applied_conditions || props.result?.input_snapshot || {}
  const priorities = Array.isArray(applied?.soft?.priorities) ? applied.soft.priorities : []
  const usages = Array.isArray(applied?.hard?.usages) ? applied.hard.usages : []
  const hard = applied?.hard || {}
  const tiles = []
  const cat = item?.category

  if (cat === 'laptop') {
    const gpu = opts.gpu || specs.gpu
    if ((hard.require_discrete_gpu || usages.includes('gaming') || priorities.includes('performance')) && gpu) {
      tiles.push({ label: 'GPU', value: String(gpu), win: false })
    } else if ((priorities.includes('display') || hard.min_screen_inches != null || hard.max_screen_inches != null) && specs.screen_inches != null) {
      const hz = specs.refresh_hz ? ` · ${specs.refresh_hz}Hz` : ''
      tiles.push({ label: '화면', value: `${specs.screen_inches}인치${hz}`, win: isMetricWinner(item, 'display') })
    }
  } else if (cat === 'tablet') {
    if (hard.require_pen && specs.pen_supported != null) {
      tiles.push({ label: '펜 입력', value: specs.pen_supported ? '지원' : '미지원', win: false })
    }
  } else if (cat === 'smartwatch') {
    if ((priorities.includes('battery') || hard.min_battery_hours != null) && (specs.battery_hours != null || specs.battery_mah != null)) {
      if (specs.battery_hours != null) tiles.push({ label: '배터리', value: `최대 ${specs.battery_hours}시간`, win: isMetricWinner(item, 'battery_hours') })
      else tiles.push({ label: '배터리', value: `${Number(specs.battery_mah).toLocaleString('ko-KR')}mAh`, win: isMetricWinner(item, 'battery_mah') })
    } else if (specs.water_resistance) {
      tiles.push({ label: '방수 등급', value: String(specs.water_resistance), win: false })
    }
  } else if (cat === 'earbuds') {
    if (Array.isArray(specs.codecs) && specs.codecs.length && (Array.isArray(hard.required_codecs) && hard.required_codecs.length || priorities.includes('sound'))) {
      tiles.push({ label: '지원 코덱', value: specs.codecs.slice(0, 3).join(', '), win: false })
    } else if (specs.water_resistance) {
      tiles.push({ label: '방수 등급', value: String(specs.water_resistance), win: false })
    }
  } else if (cat === 'speaker') {
    if ((priorities.includes('portability') || hard.max_weight_g != null) && (p.weight_g ?? specs.weight_g) != null) {
      const w = Number(p.weight_g ?? specs.weight_g)
      tiles.push({ label: '무게', value: w >= 1000 ? `${(w / 1000).toFixed(2)}kg` : `${w}g`, win: isMetricWinner(item, 'weight_g') })
    } else if (specs.multipairing === true) {
      tiles.push({ label: '멀티페어링', value: '지원', win: false })
    }
  }

  if (!tiles.length && (priorities.includes('portability') || hard.max_weight_g != null) && (p.weight_g ?? specs.weight_g) != null) {
    const w = Number(p.weight_g ?? specs.weight_g)
    tiles.push({ label: '무게', value: w >= 1000 ? `${(w / 1000).toFixed(2)}kg` : `${w}g`, win: isMetricWinner(item, 'weight_g') })
  } else if (!tiles.length && (priorities.includes('battery') || hard.min_battery_wh != null || hard.min_battery_mah != null)) {
    if (specs.battery_wh != null) tiles.push({ label: '배터리', value: `${specs.battery_wh}Wh`, win: isMetricWinner(item, 'battery_wh') })
    else if (specs.battery_mah != null) tiles.push({ label: '배터리', value: `${Number(specs.battery_mah).toLocaleString('ko-KR')}mAh`, win: isMetricWinner(item, 'battery_mah') })
  }
  return tiles.slice(0, 1)
}

const comparisonLabels={
  screen_inches:'화면 크기',
  refresh_hz:'주사율',
  storage_gb:'저장 용량',
  ram_gb:'RAM',
  weight_g:'무게',
  battery_mah:'배터리 용량',
  battery_wh:'배터리 (Wh)',
  battery_hours:'재생 시간',
  wireless_charging:'무선 충전',
  chipset:'칩셋',
  cpu:'CPU',
  gpu:'GPU',
  os:'운영체제',
  camera:'카메라',
  pen_support:'펜 지원',
  anc:'노이즈 캔슬링',
  water_resistance:'방수 등급',
  power_w:'정격 출력',
  output_power_w:'정격 출력',
  usage_performance:'용도별 성능',
  price:'구매 비용 (위 가격 안내 참고)'
}
const titles = {
  recommend: '스마트폰 추천',
  no_match: '조건에 맞는 추천 결과가 없어요',
  clarify: '추천 조건을 더 알려 주세요',
  keep: '현재 기기를 유지해도 좋아요',
  defer: '구매를 잠시 보류해 보세요'
}

const categoryTitles = {
  smartphone: '스마트폰 추천',
  tablet: '태블릿 추천',
  laptop: '노트북 추천',
  smartwatch: '스마트워치 추천',
  watch: '스마트워치 추천',
  earbuds: '무선이어폰 추천',
  speaker: '스피커 추천'
}

const resultHeading = computed(() => {
  if (!props.result) return ''
  if (props.result.status === 'recommend') {
    if (props.result.items?.some(i => i.comparison_with_owned)) {
      return '교체 추천 · 확인된 개선 비교'
    }
    const cat = props.result.category || props.result.items?.[0]?.category || 'smartphone'
    return categoryTitles[cat] || '스마트폰 추천'
  }
  return titles[props.result.status] || '추천 응답을 확인해 주세요'
})

const text = x => typeof x === 'string' ? x : (x?.description || x?.message || '')

function formatComparisonValue(val) {
  if (val === true) return '지원'
  if (val === false) return '미지원'
  if (val === null || val === undefined || val === '') return '정보 없음'
  return val
}

function formatUnit(unit) {
  if (!unit) return ''
  return unit === 'inches' ? '인치' : unit
}

function structuredComparisonEntries(fields) {
  if (!fields || typeof fields !== 'object') return []
  return Object.entries(fields).filter(([key, val]) =>
    val && (val.status === 'verified_comparison' || (key === 'price' && val.candidate_total_krw != null))
  )
}

function noteComparisonEntries(fields) {
  if (!fields || typeof fields !== 'object') return []
  return Object.entries(fields).filter(([key, val]) =>
    val && !(val.status === 'verified_comparison' || (key === 'price' && val.candidate_total_krw != null))
  )
}

function comparisonSummaryItems(comp) {
  if (!comp) return []
  return [
    ...(comp.improvements || []).map(text => ({ kind: 'good', label: '개선', text })),
    ...(comp.tradeoffs || []).map(text => ({ kind: 'warn', label: '체크', text })),
    ...(comp.cautions || []).map(text => ({ kind: 'info', label: '참고', text }))
  ]
}
const spec = (value, unit) => value == null ? '정보 없음' : `${value}${unit}`
const valid = value => typeof value === 'number' && Number.isFinite(value) && value > 0
const money = value => valid(value) ? `${value.toLocaleString('ko-KR')}원` : '현재 판매가 정보 없음'
const isExpired = p => {
  if (p?.retained_observation || !p?.expires_at) return false
  const expMs = new Date(p.expires_at).getTime()
  return !Number.isFinite(expMs) || Date.now() >= expMs
}
const isDanawaRef = p => !isExpired(p) && (p?.price_source === 'danawa_reference' || p?.is_reference_price === true)
const development = p => !isExpired(p) && !isDanawaRef(p) && (p?.development_only === true || ['reference_sale', 'official_launch'].includes(p?.price_source))
const isVerifiedPrice = p => !isExpired(p) && p?.price_source === 'verified_sale' && p?.purchase_verified === true && !development(p) && !isDanawaRef(p)

function danawaUrl(p) {
  if (!p || isExpired(p) || typeof p.danawa_product_url !== 'string') return null
  try {
    const parsed = new URL(p.danawa_product_url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  } catch {
    return null
  }
}

function checkedAt(p) {
  if (!p || isExpired(p)) return '정보 없음'
  const raw = p.observed_at || p.checked_at
  if (!raw) return '정보 없음'
  const d = new Date(raw)
  return Number.isNaN(d.getTime())
    ? '정보 없음'
    : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function priceAmount(p) {
  if (!p || isExpired(p)) return null
  if (isDanawaRef(p)) return valid(p.amount_krw) ? p.amount_krw : null
  if (development(p)) return valid(p.budget_basis_krw) ? p.budget_basis_krw : (valid(p.amount_krw) ? p.amount_krw : null)
  return isVerifiedPrice(p) && valid(p.total_krw) ? p.total_krw : null
}

function formatCompatibleOs(item) {
  const raw = item.product?.specifications?.compatible_os
    ?? item.specifications?.compatible_os
    ?? item.product?.specifications?.os_compatibility
    ?? item.specifications?.os_compatibility
  if (Array.isArray(raw)) {
    const joined = raw.map(v => String(v || '').trim()).filter(Boolean).join(' / ')
    if (joined) return joined
  } else if (typeof raw === 'string' && raw.trim()) {
    return raw.trim()
  }
  const brand = String(item.product?.brand || '').toLowerCase()
  return brand === 'apple' ? 'iOS' : 'Android'
}

function priceLabel(p) {
  if (!p || isExpired(p)) return '현재 판매가 정보 없음'
  if (isDanawaRef(p)) return '다나와 수집 당시 참고 가격'
  if (p.price_source === 'official_launch') return '공식 출고가 참고 · 현재 판매가 아님'
  if (p.price_source === 'reference_sale') return '참고 판매가 · 구매 조건 미검증'
  if (development(p)) return '참고 가격 · 실제 판매가 아님'
  return isVerifiedPrice(p) ? '수집 당시 참고 가격 · 배송비 포함' : '현재 판매가 정보 없음'
}
</script>

<style scoped>
/* Skeleton Loading */
.result-skeleton-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.skeleton-status-text {
  font-size: 14px;
  font-weight: 600;
  color: var(--text2, #52525b);
  margin: 0;
}

.skeleton-result-card {
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 18px;
  padding: 24px;
  background: var(--card, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.skel-stage {
  width: 100%;
  height: 132px;
}

.skel-line.lg {
  width: 65%;
  height: 22px;
}

.skel-line.sm {
  width: 38%;
  height: 14px;
}

.skel-stat-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.skel-stat {
  height: 54px;
}

.skel-price {
  width: 100%;
  height: 92px;
}

/* Header & Decision Notes */
.result-header-band h2 {
  font-size: clamp(24px, 3vw, 30px);
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--text, #111111);
  margin-bottom: 10px;
  word-break: keep-all;
}

.result-header-band h2:focus {
  outline: none;
}

.status-lead {
  font-size: 15px;
  color: var(--text2, #52525b);
  margin-bottom: 20px;
  word-break: keep-all;
}

.decision-notes-card {
  background: var(--card, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 14px;
  padding: 20px 24px;
  margin-bottom: 24px;
}

.notes-list {
  padding-left: 18px;
  margin: 6px 0;
}

.notes-list li {
  font-size: 14px;
  color: var(--text, #111111);
  line-height: 1.6;
  margin: 6px 0;
}

/* Product Cards Grid */
.recommendation-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  gap: 28px;
  margin-top: 28px;
}

.result-card {
  min-width: 0;
  height: 100%;
  overflow-wrap: anywhere;
  margin: 0 !important;
  padding: 0 !important;
  background: var(--card, #ffffff) !important;
  color: var(--text, #111111) !important;
  border: 1px solid var(--line, #e5e5e7) !important;
  border-radius: 20px !important;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.product-stage-band {
  background: radial-gradient(circle at 50% 44%, #ffffff 0%, #f1f5f9 100%);
  padding: 36px 24px 26px;
  min-height: 230px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  border-bottom: 1px solid var(--line, #e5e5e7);
}

.rank-pill {
  position: absolute;
  top: 16px;
  left: 18px;
  font-size: 12px;
  font-weight: 700;
  color: #ffffff;
  background: var(--acc, #111111);
  padding: 4px 12px;
  border-radius: 9999px;
}

.spotlight-phone-svg {
  width: auto;
  max-width: 82%;
  height: 180px;
  object-fit: contain;
  mix-blend-mode: multiply;
  filter: drop-shadow(0 8px 16px rgba(15, 23, 42, 0.08));
}

.card-body-pad {
  padding: 26px 28px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  flex: 1;
}

.model-head {
  min-height: 56px;
}

.model-head h3 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.025em;
  color: var(--text, #111111);
  word-break: keep-all;
  margin-bottom: 4px;
}

.model-number {
  font-size: 13px;
  color: var(--mute, #71717a);
  margin: 0;
}

.spec-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
}

.stat-tile {
  background: var(--fill, #f5f5f7);
  border: 1px solid transparent;
  border-radius: 12px;
  padding: 12px 14px;
  min-height: 76px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.stat-tile.is-stat-win {
  background: rgba(16, 185, 129, 0.13);
  border: 1.5px solid rgba(16, 185, 129, 0.52);
  border-left: 4px solid #10b981;
}

.stat-tile dt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 12px;
  color: var(--mute, #71717a);
  font-weight: 600;
  margin-bottom: 5px;
}

.stat-tile.is-stat-win dt {
  color: var(--sem-ok-ink, #0f766e);
  font-weight: 700;
}

.stat-win-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 9999px;
  font-size: 10.5px;
  font-weight: 800;
  line-height: 1.4;
  color: #ffffff;
  background: #10b981;
  letter-spacing: -0.01em;
}

.stat-tile dd {
  margin: 0;
  font-size: 15px;
  font-weight: 750;
  line-height: 1.38;
  color: var(--text, #111111);
  word-break: keep-all;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  max-width: 100%;
}

/* Price Block */
.price-block {
  padding: 18px 20px;
  background: var(--card-inner, #fafafa);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 14px;
}

.price-block.is-price-win {
  background: rgba(16, 185, 129, 0.09);
  border: 1.5px solid rgba(16, 185, 129, 0.45);
  border-left: 4px solid #10b981;
}

.price-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.price-type-label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: var(--sem-warn-ink, #b45309);
  line-height: 1.4;
  word-break: keep-all;
}

.price-type-label.verified {
  color: var(--sem-ok-ink, #176b50);
}

.price-amount {
  font-size: 27px;
  font-weight: 800;
  letter-spacing: -0.025em;
  margin: 8px 0;
  color: var(--text, #111111);
  word-break: break-all;
}

.price-dev-notice {
  font-size: 12.5px;
  color: var(--text2, #52525b);
  margin: 6px 0;
  word-break: keep-all;
  line-height: 1.55;
}

.price-warning {
  margin: 10px 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--sem-warn-bg, #fffbeb);
  border: 1px solid rgba(245, 158, 11, 0.35);
  color: var(--sem-warn-ink, #92400e);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
  word-break: keep-all;
}

.price-meta-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 8px;
}

.price-source,
.price-date {
  font-size: 11px;
  color: var(--mute, #71717a);
  margin: 0;
}

/* Reasons */
.reasons-section {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.reasons-section h4 {
  font-size: 15px;
  font-weight: 750;
  color: var(--text, #111111);
  margin: 0 0 10px;
}

.reasons-list {
  padding-left: 18px;
  margin: 0;
}

.reasons-list li {
  font-size: 14px;
  line-height: 1.65;
  color: var(--text2, #3f3f46);
  margin: 7px 0;
  word-break: keep-all;
}

.uncertainties {
  padding-left: 18px;
  margin: 10px 0 0;
  font-size: 12.5px;
  color: var(--mute, #71717a);
}

.result-card-actions {
  margin-top: auto;
  padding-top: 14px;
}

.compare-handoff-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding: 8px 14px;
  border-radius: 10px;
  background: rgba(37, 99, 235, 0.08);
  font-size: 14px;
  font-weight: 700;
  color: var(--acc2, #2563eb);
  text-decoration: none;
  white-space: nowrap;
  transition: background-color 0.15s ease;
}

.compare-handoff-link:hover {
  background: rgba(37, 99, 235, 0.15);
  text-decoration: none;
}

.empty-items-note {
  font-size: 14px;
  color: var(--text2, #52525b);
  margin-top: 16px;
}

.color-select {
  width: 100%;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card, #ffffff);
  color: var(--text, #111111);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.owned-compare-panel {
  padding: 16px;
  border-radius: 14px;
  background: var(--card-inner, #fafafa);
  border: 1px solid var(--line, #e5e5e7);
}

.owned-compare-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.owned-compare-head h4 {
  margin: 0;
}

.compare-handoff-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--acc, #0077ff);
  background: rgba(0, 119, 255, 0.08);
  color: var(--acc2, #2563eb);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.compare-handoff-btn:hover {
  background: rgba(0, 119, 255, 0.16);
}

.owned-incomparable {
  margin: 0;
  font-size: 13px;
  color: var(--text2, #52525b);
  line-height: 1.5;
}

.owned-compare-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.owned-metric-card {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e5e5e7);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.owned-metric-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--mute, #71717a);
}

.owned-metric-val {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--text, #111111);
  line-height: 1.35;
}

.owned-metric-unit,
.owned-metric-sub {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--mute, #71717a);
  margin-left: 3px;
}

.owned-note-box {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--fill, #f4f4f5);
  border: 1px solid var(--line, #e5e5e7);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.owned-note-row {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  font-size: 12px;
  line-height: 1.45;
}

.owned-note-key {
  font-weight: 700;
  color: var(--text2, #52525b);
}

.owned-note-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.owned-note-chipset {
  font-weight: 700;
  color: var(--text, #111111);
}

.owned-note-text {
  color: var(--mute, #71717a);
  word-break: keep-all;
}

.owned-summary-list {
  list-style: none;
  padding: 0;
  margin: 12px 0 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.owned-summary-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e5e5e7);
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--text2, #3f3f46);
  word-break: keep-all;
}

.owned-summary-pill {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 750;
}

.owned-summary-item.is-good .owned-summary-pill {
  background: rgba(16, 185, 129, 0.14);
  color: var(--sem-ok-ink, #047857);
}

.owned-summary-item.is-warn .owned-summary-pill {
  background: rgba(245, 158, 11, 0.16);
  color: var(--sem-warn-ink, #b45309);
}

.owned-summary-item.is-info .owned-summary-pill {
  background: rgba(59, 130, 246, 0.14);
  color: var(--acc2, #2563eb);
}

.profile-alt-box {
  margin-top: 24px;
  border: 1px solid var(--line, rgba(148, 163, 184, 0.32));
  border-radius: 16px;
  background: var(--fill, rgba(148, 163, 184, 0.06));
  overflow: hidden;
}
.profile-alt-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  background: transparent;
  border: 0;
  color: var(--text, #0f172a);
  font-size: 15px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.16s ease;
}
.profile-alt-trigger:hover { background: var(--a08, rgba(37, 99, 235, 0.07)); }
.profile-alt-badge {
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--a15, rgba(37, 99, 235, 0.14));
  color: var(--acc2, #2563eb);
}
.profile-alt-prompt { flex: 1 1 auto; line-height: 1.5; color: var(--text, #0f172a); }
.profile-alt-chevron {
  flex: 0 0 auto;
  font-size: 13px;
  font-weight: 700;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--line2, rgba(37, 99, 235, 0.28));
  background: var(--chip, rgba(255, 255, 255, 0.7));
  color: var(--acc2, #2563eb);
  white-space: nowrap;
}
.profile-alt-panel { border-top: 1px solid var(--line, rgba(148, 163, 184, 0.24)); padding: 18px 20px; }
.profile-alt-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
.profile-alt-item { display: flex; align-items: center; gap: 16px; padding: 16px; border-radius: 14px; background: var(--chip, rgba(255, 255, 255, 0.78)); border: 1px solid var(--line, rgba(148, 163, 184, 0.24)); }
.profile-alt-thumb { flex: 0 0 92px; width: 92px; height: 92px; border-radius: 12px; background: var(--fill, rgba(148, 163, 184, 0.08)); border: 1px solid var(--line, rgba(148, 163, 184, 0.18)); display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 6px; }
.profile-alt-img { width: 100%; height: 100%; object-fit: contain; display: block; }
.profile-alt-thumb-fallback { font-size: 15px; font-weight: 800; color: var(--text2, #64748b); letter-spacing: 0.04em; }
.profile-alt-info { flex: 1 1 auto; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.profile-alt-title-row { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.profile-alt-brand { font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--text2, #64748b); }
.profile-alt-name { font-size: 17px; font-weight: 800; color: var(--text, #0f172a); line-height: 1.3; }
.profile-alt-model-no { font-size: 12px; color: var(--text2, #64748b); }
.profile-alt-spec { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--text2, #475569); }
.profile-alt-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
.profile-alt-price { font-size: 17px; font-weight: 800; color: var(--acc2, #2563eb); }
.profile-alt-compare { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line2, rgba(37, 99, 235, 0.3)); background: var(--a08, rgba(37, 99, 235, 0.06)); font-size: 13px; font-weight: 700; color: var(--acc2, #2563eb); text-decoration: none; white-space: nowrap; }
.profile-alt-compare:hover { background: var(--a15, rgba(37, 99, 235, 0.14)); }

@media (max-width: 650px) {
  .price-amount {
    font-size: 20px;
  }

  .spec-stat-grid,
  .owned-compare-grid {
    grid-template-columns: 1fr 1fr;
  }

  .owned-note-row {
    grid-template-columns: 1fr;
    gap: 2px;
  }

  .profile-alt-trigger,
  .profile-alt-item {
    flex-wrap: wrap;
  }
}
</style>
