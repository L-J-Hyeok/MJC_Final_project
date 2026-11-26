<template>
  <div class="catalog-comparison">
    <div class="compare-toolbar">
      <div class="toolbar-left">
        <span>{{ label }} 비교</span>
        <small>검증된 정규 DB 연동</small>
      </div>

      <div class="toolbar-center">
        <div v-if="models.length" class="quick-pickers">
          <label class="quick-field">
            <span class="quick-label">기기 1</span>
            <select
              :value="slots[0]?.modelId || ''"
              class="quick-select"
              :data-brand="brandSlug(modelFor(slots[0])?.brand)"
              aria-label="기기 1 선택"
              @change="selectModel(0, $event.target.value || null)"
            >
              <option value="">선택 안 됨</option>
              <option v-for="m in models" :key="'q0-' + m.model_id" :value="m.model_id">
                [{{ displayBrand(m.brand) }}] {{ m.model_name }}
              </option>
            </select>
          </label>

          <span class="quick-vs">VS</span>

          <label class="quick-field">
            <span class="quick-label">기기 2</span>
            <select
              :value="slots[1]?.modelId || ''"
              class="quick-select"
              :data-brand="brandSlug(modelFor(slots[1])?.brand)"
              aria-label="기기 2 선택"
              @change="selectModel(1, $event.target.value || null)"
            >
              <option value="">선택 안 됨</option>
              <option v-for="m in models" :key="'q1-' + m.model_id" :value="m.model_id">
                [{{ displayBrand(m.brand) }}] {{ m.model_name }}
              </option>
            </select>
          </label>

          <template v-if="count === 3">
            <span class="quick-vs">VS</span>
            <label class="quick-field">
              <span class="quick-label">기기 3</span>
              <select
                :value="slots[2]?.modelId || ''"
                class="quick-select"
                :data-brand="brandSlug(modelFor(slots[2])?.brand)"
                aria-label="기기 3 선택"
                @change="selectModel(2, $event.target.value || null)"
              >
                <option value="">선택 안 됨</option>
                <option v-for="m in models" :key="'q2-' + m.model_id" :value="m.model_id">
                  [{{ displayBrand(m.brand) }}] {{ m.model_name }}
                </option>
              </select>
            </label>
          </template>
        </div>
      </div>

      <div class="toolbar-right">
        <label class="diff-toggle">
          <input v-model="onlyDifferences" type="checkbox">
          <span>차이 있는 항목만 보기</span>
        </label>
        <div role="group" aria-label="비교 열 수" class="count-buttons">
          <v-btn
            v-for="number in [2, 3]"
            :key="number"
            :variant="count === number ? 'flat' : 'outlined'"
            :color="count === number ? 'primary' : 'secondary'"
            size="small"
            rounded="pill"
            :aria-pressed="count === number"
            @click="setCount(number)"
          >
            {{ number }}개 비교
          </v-btn>
        </div>
      </div>
    </div>

    <v-alert v-if="catalogError" type="error" variant="tonal" role="alert">
      {{ catalogError }} <v-btn variant="text" @click="loadModels">다시 시도</v-btn>
    </v-alert>
    <p v-else-if="loading" role="status">제품 목록을 불러오는 중이에요.</p>
    <p v-else-if="!models.length">등록된 공개 제품이 없어요.</p>
    <template v-else>
      <div class="sticky-compare-bar" role="region" aria-label="비교 중인 제품 고정 헤더">
        <div class="sticky-cols" :class="`cols-${visibleSlots.length}`">
          <div v-for="(slot, index) in visibleSlots" :key="'sticky-' + index" class="sticky-col-item">
            <template v-if="modelFor(slot)">
              <span class="sticky-model-name">{{ modelFor(slot).model_name }}</span>
              <button
                type="button"
                class="sticky-change-link"
                :aria-label="`${modelFor(slot).model_name} 기기 변경`"
                @click="openPicker(index)"
              >
                변경
              </button>
            </template>
            <template v-else>
              <span class="sticky-empty-label">기기 {{ index + 1 }}</span>
              <button
                type="button"
                class="sticky-change-link"
                :aria-label="`기기 ${index + 1} 선택`"
                @click="openPicker(index)"
              >
                선택
              </button>
            </template>
          </div>
        </div>
      </div>
      <div class="device-grid hero-row" :style="columnStyle">
        <article v-for="(slot, index) in visibleSlots" :key="index" class="device-column">
          <div class="col-utility">
            <span>{{ modelFor(slot)?.brand || '기기 ' + (index + 1) }}</span>
            <button v-if="slot.modelId" type="button" @click="selectModel(index, null)">제거</button>
          </div>
          <div class="pedestal">
            <img v-if="imageUrl(slot, index)" :key="imageUrl(slot, index)" :src="imageUrl(slot, index)"
              :alt="modelFor(slot)?.model_name" decoding="async" @error="failedImages.add(index + ':' + imageUrl(slot, index))">
            <template v-else>
              <v-icon :icon="deviceIcons[category]" size="62" aria-hidden="true" />
              <small>{{ slot.modelId ? '제품 이미지 없음' : '선택된 기기 없음' }}</small>
            </template>
          </div>
          <h3 v-if="slot.modelId">{{ modelFor(slot)?.model_name }}</h3>
          <p v-if="slot.modelId" class="muted">{{ modelFor(slot)?.model_number }}</p>
          <div v-if="selectedSku(slot)" class="option-panel">
            <div v-for="group in skuDimensions(category, slot.skus)" :key="group.key" class="option-field">
              <span>{{ fieldLabels[group.key] }}</span>
              <strong v-if="group.values.length === 1">{{ displayValue(group.key, skuValue(selectedSku(slot), group.key)) }}</strong>
              <div v-else class="option-chips" role="group" :aria-label="fieldLabels[group.key]">
                <button v-for="value in group.values" :key="value" type="button"
                  :aria-pressed="skuValue(selectedSku(slot), group.key) === value"
                  :disabled="!optionSku(slot, index, group.key, value)"
                  @click="changeOption(slot, index, group.key, value)">
                  <span v-if="group.key === 'color'" class="color-swatch-dot"
                    :style="{ backgroundColor: getColorSwatchHex(value) }" aria-hidden="true" />
                  <span>{{ displayValue(group.key, value) }}</span>
                </button>
              </div>
            </div>
            <small v-if="slot.notice" role="status">{{ slot.notice }}</small>
          </div>

          <div v-if="selectedSku(slot)" class="hero-price">
            <template v-if="selectedSku(slot).reference_price">
              <strong>{{ priceAmount(selectedSku(slot).reference_price) }}</strong>
              <small>{{ selectedSku(slot).reference_price.price_source === 'danawa_reference' ? DANAWA_REFERENCE_LABEL : '수집 당시 참고 가격' }}<template v-if="formatPriceYearMonth(selectedSku(slot).reference_price)"> ({{ formatPriceYearMonth(selectedSku(slot).reference_price) }})</template></small>
              <small class="seller-price-mini">{{ selectedSku(slot).reference_price.seller_name }} · {{ formatPriceCheckedAt(selectedSku(slot).reference_price) }}</small>
            </template>
            <template v-else>
              <strong>{{ selectedSku(slot).price_status ? priceStatusLabel(selectedSku(slot).price_status) : '국내 신품 최저가 미확인' }}</strong>
              <small>단종·품절 또는 해외직구 모델 · 하단 쇼핑몰에서 실시간 확인</small>
              <small v-if="selectedSku(slot).price_status_reviewed_at" class="seller-price-mini">
                확인 기록 · {{ formatPriceCheckedAt({ checked_at: selectedSku(slot).price_status_reviewed_at }) }}
              </small>
            </template>
            <MallLookupBar
              v-if="modelFor(slot)"
              compact
              :name="modelFor(slot)?.model_name || ''"
              :brand="modelFor(slot)?.brand || ''"
              :danawa-url="danawaUrlForSlot(slot)"
            />
            <small class="seller-price-mini">판매처별 조회 가격 · 구매 조건 확인 필요</small>
            <PriceTrendChart
              v-if="slot.modelId"
              :category="category"
              :model-id="slot.modelId"
              :sku-id="selectedSku(slot)?.sku_id || null"
              :danawa-url="danawaUrlForSlot(slot)"
            />
          </div>

          <button v-if="!slot.modelId" type="button" class="device-select" :aria-label="'기기 ' + (index + 1) + ' 선택'"
            @click="openPicker(index)">기기 선택</button>
          <p v-if="slot.loading" role="status">옵션을 불러오는 중이에요.</p>
          <p v-else-if="slot.error" role="alert">
            {{ slot.error }} <v-btn variant="text" @click="selectModel(index, slot.modelId)">다시 시도</v-btn>
          </p>
          <p v-else-if="slot.modelId && !slot.skuId" role="status">비교에 추가할 수 있는 다른 옵션이 없어요.</p>
        </article>
      </div>
      <v-dialog v-model="pickerOpen" max-width="620">
        <v-card class="picker-card" :data-home-theme="themeStore.current" title="비교할 기기 선택">
          <v-card-text>
            <v-select v-model="pickerBrand" :items="brands" label="제조사" variant="outlined" density="compact" />
            <v-text-field v-model="pickerQuery" label="모델명 또는 모델번호 검색" variant="outlined" density="compact" />
            <div class="picker-list">
              <button v-for="model in filteredModels" :key="model.model_id" type="button" class="picker-item-row" @click="pickModel(model)">
                <span class="item-brand-tag" :class="`tag-${brandSlug(model.brand)}`">{{ displayBrand(model.brand) }}</span>
                <span class="picker-item-info">
                  <strong>{{ model.model_name }}</strong>
                  <small>{{ model.brand }} · {{ model.model_number }}</small>
                </span>
              </button>
              <p v-if="!filteredModels.length">검색 조건에 맞는 기기가 없어요.</p>
            </div>
          </v-card-text>
          <v-card-actions><v-btn variant="text" @click="pickerOpen = false">닫기</v-btn></v-card-actions>
        </v-card>
      </v-dialog>
    </template>

    <p v-if="comparing" role="status">비교할 사양을 불러오는 중이에요.</p>
    <v-alert v-else-if="comparisonError" type="error" variant="tonal" role="alert">
      {{ comparisonError }} <v-btn variant="text" @click="refresh">다시 시도</v-btn>
    </v-alert>
    <template v-else-if="result">
      <div class="apple-section-divider" aria-hidden="true"></div>
      <section class="visual-specs-area" :aria-label="label + ' 핵심 사양 비교'">
        <div v-if="!coreFields.length" class="no-diff-notice">표시할 핵심 사양 차이가 없어요.</div>
        <div v-else class="device-grid specs-matrix" :style="columnStyle">
          <template v-for="field in coreFields" :key="field.key">
            <div v-for="(itemIndex, column) in resultColumns" :key="column" class="visual-spec-block">
              <template v-if="itemIndex !== -1">
                <div class="spec-icon-holder" aria-hidden="true"><v-icon :icon="specIcon(field.key)" size="26" /></div>
                <strong :class="['spec-headline-val', {
                  'is-unknown': field.values[itemIndex] == null,
                  'spec-leading': isHigher(field, itemIndex)
                }]">{{ formatCoreValue(field, itemIndex) }}</strong>
                <span class="spec-sub-caption">{{ fieldLabels[field.key] }}</span>
              </template>
              <span v-else class="cell-empty" aria-hidden="true">—</span>
            </div>
          </template>
        </div>
      </section>
      <div class="detailed-toggle-wrap">
        <button type="button" class="detail-accordion-btn" :aria-expanded="detailsOpen" aria-controls="catalog-detail"
          @click="detailsOpen = !detailsOpen">
          {{ detailsOpen ? '상세 사양 접기' : '상세 사양 보기' }}
          <span class="btn-meta">({{ detailGroups.length }}개 영역)</span>
          <span class="btn-arrow" aria-hidden="true">{{ detailsOpen ? '⌃' : '⌄' }}</span>
        </button>
      </div>
      <div v-if="detailsOpen" id="catalog-detail" class="comparison-table" tabindex="0" role="region" :aria-label="label + ' 상세 사양 비교'">
        <div class="compare-objective-bar">
          <span class="objective-pill">객관적 사양 비교 · 개인화 미적용</span>
          <small>동일 기준의 정형 수치·기능 지원 여부만 우세를 판정하며, 사용 목적에 따라 선호가 갈리는 항목은 비교 불가로 표시합니다.</small>
        </div>
        <table>
          <thead><tr><th scope="col">비교 항목</th>
            <th v-for="({ model, sku }, idx) in result.items" :key="sku.sku_id" scope="col">
              <span class="th-slot-index">기기 {{ idx + 1 }}</span>
              {{ model.model_name }}<small>{{ sku.color }}</small>
            </th>
          </tr></thead>
          <tbody v-for="group in detailGroups" :key="group.label">
            <tr class="group-heading"><th scope="colgroup" :colspan="result.items.length + 1">{{ group.label }}</th></tr>
            <tr v-for="field in group.fields" :key="field.key">
              <th scope="row">
                <div class="row-label-wrap">
                  <span>{{ fieldLabels[field.key] }}</span>
                  <span
                    v-if="field.verdict"
                    :class="['verdict-badge', `verdict-${verdictTone(field.verdict)}`]"
                    :title="field.verdict.basis"
                  >
                    {{ verdictText(field.verdict) }}
                  </span>
                </div>
              </th>
              <td v-for="(value, index) in field.values" :key="index" :class="{ higher: isHigher(field, index) }">
                <span class="cell-val-wrap">
                  <span>{{ formatField(field, value, index) }}</span>
                  <span v-if="isHigher(field, index)" class="cell-lead-tag">우세</span>
                </span>
              </td>
            </tr>
          </tbody>
          <tbody>
            <tr class="group-heading">
              <th scope="colgroup" :colspan="result.items.length + 1">하드웨어 실측 성능 비교 (동일 프로토콜)</th>
            </tr>
            <template v-if="performanceComparisons.length">
              <tr v-for="perf in performanceComparisons" :key="perf.protocol_key">
                <th scope="row">
                  <div class="row-label-wrap">
                    <span>{{ metricLabel(perf.metric) }}</span>
                    <span
                      :class="['verdict-badge', `verdict-${verdictTone(perf.verdict)}`]"
                      :title="perf.verdict.basis"
                    >
                      {{ verdictText(perf.verdict) }}
                    </span>
                  </div>
                  <small class="perf-method-meta">
                    {{ perf.method_name }} {{ perf.method_version }}
                    <template v-if="perf.graphics_api"> · {{ perf.graphics_api.toUpperCase() }}</template>
                    · {{ perf.evidence_kind === 'chipset_reference' ? '칩셋 참고' : '실기기 실측' }}
                  </small>
                </th>
                <td
                  v-for="(val, index) in perf.values"
                  :key="perf.protocol_key + '-' + index"
                  :class="{ higher: isPerfLeader(perf, index) }"
                >
                  <span class="cell-val-wrap">
                    <span>{{ formatPerfValue(val, perf.unit) }}</span>
                    <span v-if="isPerfLeader(perf, index)" class="cell-lead-tag">우세</span>
                  </span>
                  <a
                    v-if="safeLink(perf.sources?.[index]?.source_url)"
                    :href="safeLink(perf.sources[index].source_url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="perf-source-link"
                  >
                    {{ perf.sources[index].source_name }}
                  </a>
                </td>
              </tr>
            </template>
            <tr v-else>
              <td :colspan="result.items.length + 1" class="perf-empty-cell">
                동일 측정 기준의 검증된 하드웨어 실측 성능 데이터가 아직 등록되지 않아 비교 불가 상태입니다. (CPU·GPU 명칭만으로 임의 점수를 생성하지 않습니다.)
              </td>
            </tr>
          </tbody>
          <tbody><tr><th scope="row">사양 출처</th>
            <td v-for="{ model, sku } in result.items" :key="sku.sku_id">
              <a v-if="safeLink(model.source?.url)" :href="safeLink(model.source.url)" target="_blank" rel="noopener noreferrer">모델 사양</a>
              <a v-if="safeLink(sku.source?.url) && sku.source.url !== model.source?.url" :href="safeLink(sku.source.url)"
                target="_blank" rel="noopener noreferrer">옵션 사양</a>
              <span v-if="!safeLink(model.source?.url) && !safeLink(sku.source?.url)">정보 없음</span>
            </td>
          </tr></tbody>
        </table>
      </div>
    </template>
    <p v-else-if="!loading && models.length" role="status">서로 다른 옵션 2개를 선택하면 사양을 비교할 수 있어요.</p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MallLookupBar from './common/MallLookupBar.vue'
import PriceTrendChart from './common/PriceTrendChart.vue'
import { useHomeTheme } from '../composables/useHomeTheme.js'
import { skuDimensions, skuValue, chooseSku, priceStatusLabel } from '../utils/catalogComparison'
import { getColorSwatchHex } from '../utils/deviceImages'
import { memberMessage } from '../composables/useMemberApi'
import { DANAWA_REFERENCE_LABEL, formatPriceCheckedAt, formatPriceYearMonth, getDanawaProductUrl } from '../utils/priceDisplay'

const BRAND_KR_MAP = {
  samsung: '삼성',
  apple: '애플',
  sony: '소니',
  lenovo: '레노버',
  sennheiser: '젠하이저',
  bose: '보스',
  'harman kardon': '하만카돈'
}
function displayBrand(brand) {
  const key = String(brand || '').trim().toLowerCase()
  return BRAND_KR_MAP[key] || brand || ''
}
function brandSlug(brand) {
  return String(brand || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'default'
}

const props = defineProps({
  api: { type: Object, required: true },
  category: { type: String, required: true },
  label: String,
  initialModelId: [String, Number],
  initialSkuId: [String, Number],
  peerModelId: [String, Number],
  peerSkuId: [String, Number],
  thirdModelId: [String, Number],
  thirdSkuId: [String, Number],
  initialVariants: [String, Array]
})
const themeStore = useHomeTheme()
const models = ref([])
const loading = ref(true)
const catalogError = ref('')
const count = ref(2)
const onlyDifferences = ref(false)
const emptySlot = () => ({ modelId: null, skuId: null, skus: [], loading: false, error: '', notice: '' })
const slots = ref(Array.from({ length: 3 }, emptySlot))
const visibleSlots = computed(() => slots.value.slice(0, count.value))
const columnStyle = computed(() => ({ '--columns': count.value, '--tablet-gap': count.value === 3 ? '16px' : '32px', '--tablet-row-gap': count.value === 3 ? '16px' : '42px' }))
const pickerOpen = ref(false)
const pickerSlot = ref(0)
const pickerBrand = ref('전체')
const pickerQuery = ref('')
const brands = computed(() => ['전체', ...new Set(models.value.map(model => model.brand))])
const filteredModels = computed(() => {
  const query = pickerQuery.value.trim().toLowerCase()
  return models.value.filter(model => (pickerBrand.value === '전체' || pickerBrand.value === model.brand) &&
    [model.brand, model.model_name, model.model_number].some(value => value?.toLowerCase().includes(query)))
})
const detailsOpen = ref(false)
const failedImages = ref(new Set())
const deviceIcons = { tablet: 'mdi-tablet', laptop: 'mdi-laptop', smartwatch: 'mdi-watch-variant',
  earbuds: 'mdi-headphones', speaker: 'mdi-speaker' }
const result = ref(null)
const comparisonError = ref('')
const comparing = ref(false)
const requests = new AbortController()
const skuRequests = []
let comparisonRequest

const fieldLabels = {
  battery: '배터리', color: '색상', case_material: '케이스 재질', band: '밴드', released_on: '출시일',
  release_month: '출시월', manufacturer_part_number: '옵션 모델번호', chipset: '칩셋', cpu: 'CPU', gpu: 'GPU', os: '운영체제', compatible_os: '호환 운영체제',
  storage_gb: '저장 용량', ram_gb: 'RAM', display: '디스플레이', screen_inches: '화면 크기', refresh_hz: '주사율',
  pen_supported: '펜 지원', keyboard_supported: '키보드 지원', connectivity: '연결 방식',
  battery_mah: '배터리 용량', battery_wh: '배터리 에너지', battery_hours: '재생 시간', battery_condition: '재생 조건',
  weight_g: '무게', reference_price: '참고 가격', storage_type: '저장 장치', ports: '포트',
  gps: 'GPS', sensors: '센서', case_size_mm: '케이스 크기', water_resistance: '방수·방진',
  anc: '액티브 노이즈 캔슬링', driver: '드라이버', codecs: '코덱', latency_ms: '지연 시간',
  wireless_charging: '무선 충전', bluetooth_version: 'Bluetooth 버전', power_w: '출력',
  audio_configuration: '오디오 구성', audio_formats: '오디오 포맷', power_supply: '전원 방식', dimensions_mm: '기기 크기'
}
const units = { storage_gb: 'GB', ram_gb: 'GB', screen_inches: '인치', refresh_hz: 'Hz',
  battery_mah: 'mAh', battery_wh: 'Wh', battery_hours: '시간', weight_g: 'g', case_size_mm: 'mm',
  latency_ms: 'ms', power_w: 'W', dimensions_mm: 'mm' }
const connections = { wifi: 'Wi-Fi', cellular: '셀룰러', bluetooth: 'Bluetooth', wired: '유선',
  gps: 'GPS', wireless_dongle: '무선 동글', multi: '다중 연결' }

function displayValue(key, value) {
  if (value == null) return '정보 없음'
  if (typeof value === 'boolean') return value ? '지원' : '미지원'
  if (key === 'connectivity') return connections[value] || value
  const formatted = Array.isArray(value) ? value.join(key === 'dimensions_mm' ? ' × ' : ', ') : value
  return units[key] ? formatted + ' ' + units[key] : formatted
}

const preloadedCatalogUrls = new Set()
const safeLink = url => getDanawaProductUrl({ danawa_product_url: url })
const danawaUrlForSlot = slot => {
  const url = safeLink(selectedSku(slot)?.reference_price?.product_url)
  return url && url.includes('danawa.com') ? url : null
}
const modelFor = slot => models.value.find(model => model.model_id === slot.modelId)
const selectedSku = slot => slot.skus.find(sku => sku.sku_id === slot.skuId)

function imageUrl(slot, index) {
  const raw = selectedSku(slot)?.variant_image_url || selectedSku(slot)?.image_url || modelFor(slot)?.image_url
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  const url = trimmed.startsWith('/images/') && !trimmed.includes('..') ? trimmed : safeLink(trimmed)
  return url && !failedImages.value.has(index + ':' + url) ? url : null
}

function openPicker(index) {
  pickerSlot.value = index
  pickerBrand.value = '전체'
  pickerQuery.value = ''
  pickerOpen.value = true
}

function pickModel(model) {
  pickerOpen.value = false
  selectModel(pickerSlot.value, model.model_id)
}

function optionSku(slot, index, key, value) {
  return chooseSku(slot.skus, skuDimensions(props.category, slot.skus), selectedSku(slot), key, value,
    sku => usedInOtherSlot(slot.modelId, sku.sku_id, index))
}

function changeOption(slot, index, key, value) {
  const option = optionSku(slot, index, key, value)
  if (!option) return
  slot.skuId = option.sku.sku_id
  slot.notice = option.changed.map(field => fieldLabels[field] + ' ' + displayValue(field, skuValue(option.sku, field))).join(' · ')
  if (slot.notice) slot.notice = '가능한 구성으로 함께 변경됨 · ' + slot.notice
}

function priceAmount(price) {
  if (!/^\d+$/.test(price.amount_minor)) return '가격 정보 없음'
  if (price.currency === 'KRW') return BigInt(price.amount_minor).toLocaleString('ko-KR') + '원'
  return '가격 정보 없음' // This page requests the API's default KRW observations.
}

function usedInOtherSlot(modelId, skuId, index) {
  return visibleSlots.value.some((slot, pos) => pos !== index && slot.modelId === modelId && slot.skuId === skuId)
}

function setCount(number) {
  if (number === 2) {
    skuRequests[2]?.abort()
    slots.value[2] = emptySlot()
  }
  count.value = number
}

async function applyInitialSelections() {
  if (!models.value.length) return
  if (props.initialModelId && models.value.some(m => String(m.model_id) === String(props.initialModelId))) {
    const hasThird =
      props.thirdModelId && models.value.some(m => String(m.model_id) === String(props.thirdModelId))
    count.value = hasThird ? 3 : 2
    await selectModel(0, props.initialModelId, props.initialSkuId)
    if (props.peerModelId && models.value.some(m => String(m.model_id) === String(props.peerModelId))) {
      await selectModel(1, props.peerModelId, props.peerSkuId)
    } else {
      const other = models.value.find(m => String(m.model_id) !== String(props.initialModelId))
      if (other) await selectModel(1, other.model_id)
    }
    if (hasThird) {
      await selectModel(2, props.thirdModelId, props.thirdSkuId)
    }
  } else if (models.value.length >= 2) {
    await selectModel(0, models.value[0].model_id)
    await selectModel(1, models.value[1].model_id)
  }
}

async function loadModels() {
  loading.value = true
  catalogError.value = ''
  try {
    models.value = await props.api.models(props.category, requests.signal)
    if (!requests.signal.aborted && models.value.length) {
      await applyInitialSelections()
    }
  }
  catch (error) { if (!requests.signal.aborted) catalogError.value = memberMessage(error) }
  finally { loading.value = false }
}

async function selectModel(index, modelId, targetSkuId = null) {
  skuRequests[index]?.abort()
  slots.value[index] = { ...emptySlot(), modelId }
  if (!modelId) return
  const current = new AbortController()
  skuRequests[index] = current
  const slot = slots.value[index]
  slot.loading = true
  try {
    const options = await props.api.skus(props.category, modelId, current.signal)
    if (current.signal.aborted) return
    slot.skus = options
    if (typeof Image !== 'undefined') {
      for (const s of options) {
        const u = s.variant_image_url || s.image_url
        if (u && u.startsWith('/images/') && !preloadedCatalogUrls.has(u)) {
          preloadedCatalogUrls.add(u)
          const img = new Image()
          img.src = u
        }
      }
    }
    if (targetSkuId && options.some(s => String(s.sku_id) === String(targetSkuId))) {
      slot.skuId = options.find(s => String(s.sku_id) === String(targetSkuId)).sku_id
    } else {
      slot.skuId = options.find(sku => !usedInOtherSlot(modelId, sku.sku_id, index))?.sku_id ?? options[0]?.sku_id ?? null
    }
  } catch (error) {
    if (!current.signal.aborted) slot.error = memberMessage(error)
  } finally {
    if (!current.signal.aborted) slot.loading = false
  }
}

const selections = computed(() => visibleSlots.value.flatMap(slot => slot.modelId && slot.skuId ? [slot.modelId + ':' + slot.skuId] : []))
const selectionKey = computed(() => selections.value.join(','))
const coreKeys = {
  tablet: ['display', 'chipset', 'ram_gb', 'storage_gb', 'battery', 'pen_supported', 'weight_g'],
  laptop: ['display', 'cpu', 'gpu', 'ram_gb', 'storage_gb', 'battery_wh', 'weight_g'],
  smartwatch: ['display', 'compatible_os', 'gps', 'sensors', 'battery_mah', 'water_resistance'],
  earbuds: ['anc', 'driver', 'codecs', 'battery_hours', 'wireless_charging', 'water_resistance'],
  speaker: ['power_w', 'connectivity', 'battery_hours', 'water_resistance', 'weight_g']
}
const extraKeys = ['color', 'case_material', 'band', 'released_on', 'release_month', 'manufacturer_part_number']
const extraFields = computed(() => extraKeys.map(key => ({
  key,
  values: (result.value?.items || []).map(({ model, sku }) => skuValue(sku, key) ??
    model[key] ?? model.specifications?.[key] ?? null)
})).filter(field => field.values.some(value => value !== null)))

function specIcon(key) {
  if (key.startsWith('battery')) return 'mdi-battery'
  if (['display', 'screen_inches'].includes(key)) return 'mdi-monitor'
  if (['cpu', 'gpu', 'chipset', 'ram_gb'].includes(key)) return 'mdi-memory'
  if (key === 'storage_gb') return 'mdi-harddisk'
  if (key === 'water_resistance') return 'mdi-water-outline'
  if (key === 'weight_g') return 'mdi-scale'
  if (key === 'gps') return 'mdi-map-marker-outline'
  if (key === 'power_w' || key === 'power_supply') return 'mdi-lightning-bolt-outline'
  return deviceIcons[props.category]
}

function formatField(field, value, index) {
  if (field.key !== 'reference_price') return displayValue(field.key, value)
  return value ? priceAmount(value) : priceStatusLabel(result.value.items[index].sku.price_status)
}

function isHigher(field, index) {
  return field.higher_sku_ids?.includes(result.value.items[index].sku.sku_id)
}

const performanceComparisons = computed(() => Array.isArray(result.value?.performance_comparisons) ? result.value.performance_comparisons : [])

const metricLabels = {
  cpu: 'CPU 종합',
  cpu_single: 'CPU 싱글코어',
  cpu_multi: 'CPU 멀티코어',
  gpu: 'GPU 그래픽',
  sustained: '지속 성능',
  battery_runtime: '실측 배터리 시간',
  anc_attenuation: 'ANC 소음 감쇄',
  camera_photo: '카메라 사진 실측',
  camera_video: '카메라 영상 실측'
}

function metricLabel(metric) {
  return metricLabels[metric] || metric
}

function verdictTone(verdict) {
  if (!verdict) return 'muted'
  if (['a_leads', 'b_leads', 'leader'].includes(verdict.status)) return 'lead'
  if (verdict.status === 'tie') return 'tie'
  return 'muted'
}

function verdictText(verdict) {
  if (!verdict) return '비교 불가'
  if (verdict.status === 'a_leads') return '기기 1 우세'
  if (verdict.status === 'b_leads') return '기기 2 우세'
  if (verdict.status === 'leader') {
    const indices = Array.isArray(verdict.leader_indices) ? verdict.leader_indices : []
    if (indices.length === 1) return `기기 ${indices[0] + 1} 우세`
    return '공동 우세'
  }
  if (verdict.status === 'tie') return '동등'
  return '비교 불가'
}

function isPerfLeader(perf, index) {
  return Array.isArray(perf?.verdict?.leader_indices) && perf.verdict.leader_indices.includes(index)
}

function formatPerfValue(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return '측정값 없음'
  const num = Number(val)
  const unitLabel = { score: '점', fps: 'FPS', minutes: '분', db: 'dB' }[unit] || unit
  return `${num.toLocaleString('ko-KR')} ${unitLabel}`
}

const resultColumns = computed(() => visibleSlots.value.map(slot =>
  result.value?.items.findIndex(({ model, sku }) => model.model_id === slot.modelId && sku.sku_id === slot.skuId) ?? -1))

function formatCoreValue(field, index) {
  return displayValue(field.valueKeys?.[index] ?? field.key, field.values[index])
}

const displayedFields = computed(() => [...(result.value?.fields || []), ...extraFields.value].filter(field => {
  if (!onlyDifferences.value) return true
  const values = field.key === 'reference_price'
    ? field.values.map((price, index) => price ? [price.currency, price.amount_minor] : result.value.items[index].sku.price_status ?? null)
    : field.values
  return new Set(values.map(value => JSON.stringify(value))).size > 1
}))

const coreFields = computed(() => {
  const fields = new Map(result.value?.fields.map(field => [field.key, field]))
  function combined(key, alternatives) {
    const valueKeys = (result.value?.items || []).map((_, index) =>
      alternatives.find(option => fields.get(option)?.values[index] != null))
    return { key, valueKeys, values: valueKeys.map((option, index) => fields.get(option)?.values[index] ?? null) }
  }
  fields.set('display', combined('display', ['screen_inches', 'display']))
  fields.set('battery', combined('battery', ['battery_wh', 'battery_mah']))
  return coreKeys[props.category].map(key => fields.get(key)).filter(field => field &&
    field.values.some(value => value != null) && (!onlyDifferences.value ||
      new Set(field.values.map((value, i) => JSON.stringify([field.valueKeys?.[i], value]))).size > 1))
})
const detailGroups = computed(() => {
  const groups = [
    ['구성 및 모델 정보', ['connectivity', 'cpu', 'gpu', 'chipset', 'ram_gb', 'storage_gb', 'storage_type',
      'case_size_mm', 'color', 'case_material', 'band', 'os', 'compatible_os', ...extraKeys.slice(3)]],
    ['배터리 및 휴대성', ['battery_mah', 'battery_wh', 'battery_hours', 'battery_condition', 'power_supply',
      'weight_g', 'dimensions_mm', 'wireless_charging']],
    ['가격', ['reference_price']]
  ]
  const assigned = new Set(groups.flatMap(([, keys]) => keys))
  groups.splice(1, 0, ['디스플레이 및 기능', displayedFields.value.map(field => field.key).filter(key => !assigned.has(key))])
  return groups.map(([label, keys]) => ({ label, fields: displayedFields.value.filter(field => keys.includes(field.key)) }))
    .filter(group => group.fields.length)
})

async function refresh() {
  comparisonRequest?.abort()
  result.value = null
  comparing.value = false
  comparisonError.value = ''
  if (selections.value.length < 2) return
  if (new Set(selections.value).size !== selections.value.length) {
    comparisonError.value = '같은 모델의 서로 다른 옵션을 선택해 주세요.'
    return
  }
  const current = new AbortController()
  comparisonRequest = current
  comparing.value = true
  try {
    const response = await props.api.compare(props.category, selections.value, current.signal)
    if (!current.signal.aborted) result.value = response.data
  } catch (error) {
    if (!current.signal.aborted) comparisonError.value = memberMessage(error)
  } finally {
    if (!current.signal.aborted) comparing.value = false
  }
}

watch(selectionKey, refresh)
watch(
  () => [props.initialModelId, props.initialSkuId, props.peerModelId, props.peerSkuId, props.thirdModelId, props.thirdSkuId],
  () => {
    if (models.value.length && props.initialModelId) {
      applyInitialSelections()
    }
  }
)
onMounted(loadModels)
onBeforeUnmount(() => {
  requests.abort()
  skuRequests.forEach(request => request.abort())
  comparisonRequest?.abort()
})
</script>

<style scoped>
.catalog-comparison { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; color: var(--text, #111); }
.col-utility { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.compare-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding: 18px 22px;
  background: var(--card, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 16px;
  margin-bottom: 4px;
}
.toolbar-left span { font-size: 16px; font-weight: 750; color: var(--text, #111111); }
.compare-toolbar .toolbar-left small { display: block; font-size: 12.5px; color: var(--mute, #71717a); margin-top: 4px; }
.toolbar-center { display: flex; align-items: center; }
.quick-pickers { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.quick-field { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text2, #52525b); }
.quick-select {
  padding: 8px 12px;
  font-size: 14px;
  font-family: inherit;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 10px;
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  max-width: 220px;
  cursor: pointer;
}
.quick-select[data-brand="samsung"] { border-left: 4px solid #2563eb; }
.quick-select[data-brand="apple"] { border-left: 4px solid #18181b; }
.quick-select[data-brand="lg"] { border-left: 4px solid #a50034; }
.quick-select[data-brand="sony"] { border-left: 4px solid #4338ca; }
.quick-select[data-brand="lenovo"] { border-left: 4px solid #e2231a; }
.quick-select[data-brand="asus"] { border-left: 4px solid #0d9488; }
.quick-select[data-brand="jbl"] { border-left: 4px solid #ff5a00; }
.quick-select[data-brand="bose"] { border-left: 4px solid #6d28d9; }
.quick-select[data-brand="sennheiser"] { border-left: 4px solid #0284c7; }
.quick-select[data-brand="harman-kardon"] { border-left: 4px solid #047857; }
.quick-select[data-brand="hp"] { border-left: 4px solid #0096d6; }
.quick-select[data-brand="dell"] { border-left: 4px solid #007db8; }
.quick-select[data-brand="acer"] { border-left: 4px solid #65a30d; }
.quick-select[data-brand="msi"] { border-left: 4px solid #dc2626; }
.quick-vs { font-size: 13px; font-weight: 800; color: var(--mute, #71717a); }
.toolbar-right { display: flex; align-items: center; gap: 18px; }
.diff-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 600; color: var(--text, #111111); cursor: pointer; user-select: none; white-space: nowrap; }
.diff-toggle input { width: 16px; height: 16px; accent-color: var(--acc3, var(--acc, #111111)); cursor: pointer; }
.count-buttons { display: flex; gap: 6px; }
small, .muted { color: var(--mute, #65656b); font-size: .8rem; font-weight: 400; }
.sticky-compare-bar {
  position: sticky;
  top: 64px;
  z-index: 14;
  background: var(--header-bg, rgba(255, 255, 255, 0.94));
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--divider, var(--line, #e5e5e7));
  padding: 12px 0;
  margin-bottom: 28px;
}
.sticky-cols { display: grid; gap: 32px; }
.sticky-cols.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sticky-cols.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sticky-col-item { display: flex; align-items: center; justify-content: center; gap: 10px; min-width: 0; }
.sticky-model-name {
  font-size: 14px;
  font-weight: 700;
  color: var(--text, #111111);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sticky-empty-label { font-size: 13px; color: var(--mute, #71717a); }
.sticky-change-link {
  background: transparent;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 9999px;
  padding: 2px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text2, #3f3f46);
  cursor: pointer;
  flex-shrink: 0;
}
.sticky-change-link:hover { border-color: var(--acc, #111111); color: var(--text, #111111); }
.device-grid { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); column-gap: 32px; }
.device-column { min-width: 0; text-align: center; overflow-wrap: anywhere; }
.col-utility { min-height: 36px; font-size: .82rem; color: var(--text2, #65656b); }
.col-utility button { text-decoration: underline; }
.pedestal { height: 240px; padding: 18px 20px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 6px; color: #475569; background: radial-gradient(circle at 50% 42%, #ffffff 0%, #f1f5f9 100%); border: 1px solid var(--line, #e5e5e7); border-radius: 18px; margin-bottom: 22px; }
.pedestal img { max-width: 90%; max-height: 92%; object-fit: contain; }
.device-column h3 { font-size: clamp(1rem, 2.2vw, 1.65rem); line-height: 1.2; color: var(--text, #111111); }
.option-panel { display: grid; gap: 8px; text-align: start; margin: 12px 0; }
.option-field { font-size: 13.5px; display: grid; gap: 5px; color: var(--text, #111111); }
.option-field > span { color: var(--mute, #65656b); }
.option-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.option-chips button { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; overflow-wrap: anywhere; border: 1px solid var(--line2, #d4d4d8); background: var(--card-inner, #ffffff); color: var(--text2, #3f3f46); border-radius: 999px; padding: 5px 11px; font-size: 12.5px; cursor: pointer; }
.color-swatch-dot { width: 10px; height: 10px; border-radius: 9999px; flex-shrink: 0; border: 1px solid rgba(148, 163, 184, 0.4); }
.option-chips button[aria-pressed="true"] { background: var(--acc, #111111); color: #ffffff; border-color: var(--acc, #111111); font-weight: 700; }
.option-chips button:disabled { opacity: .45; }
.device-select { border-radius: 999px; border: 1px solid var(--line2, currentColor); color: var(--text, #111111); padding: 7px 14px; margin: 8px 0; background: transparent; cursor: pointer; }
.hero-price { display: grid; gap: 3px; margin: 14px 0; justify-items: center; color: var(--text, #111111); }
.hero-price strong { font-size: clamp(.9rem, 1.7vw, 1.25rem); color: var(--text, #111111); }
.seller-price-mini { font-size: 10.5px; color: var(--mute, #71717a); line-height: 1.4; }
a { color: inherit; text-decoration: underline; font-size: .83rem; }
.apple-section-divider {
  border-top: 1px solid var(--line, #e5e5e7);
  margin: 24px 0 16px;
}

/* 3. Pure Vertical Visual Specs Grid (No borders, no left label col, no badges) */
.visual-specs-area {
  margin-bottom: 28px;
}

.no-diff-notice {
  padding: 40px 24px;
  text-align: center;
  color: var(--text2, #52525b);
  font-size: 14px;
}

.specs-matrix {
  row-gap: 42px;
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

.spec-headline-val.is-unknown {
  font-size: 14.5px;
  font-weight: 500;
  color: var(--mute, #71717a);
}

.spec-sub-caption {
  font-size: 14px;
  line-height: 1.45;
  color: var(--mute, #71717a);
  word-break: keep-all;
}

.cell-empty {
  color: var(--mute, #d4d4d8);
  font-size: 18px;
}

/* 4. Detailed Table Progressive Disclosure Button */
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
  font-size: 14px;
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

.btn-arrow {
  font-size: 16px;
  line-height: 1;
}

.spec-headline-val, .spec-sub-caption { overflow-wrap: anywhere; }
.spec-leading { text-decoration: underline; text-decoration-color: #a1a1aa; text-underline-offset: 4px; }
.higher { font-weight: 700; background: var(--fill2, #f2f2f5); }
.compare-objective-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line, #e5e5e7);
  background: var(--fill, #f8fafc);
}
.objective-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 9999px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text, #111111);
  background: var(--card, #ffffff);
  border: 1px solid var(--line2, #d4d4d8);
}
.th-slot-index {
  display: block;
  font-size: 11px;
  font-weight: 700;
  color: var(--mute, #71717a);
  margin-bottom: 2px;
}
.row-label-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.verdict-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.3;
  white-space: nowrap;
}
.verdict-lead {
  color: var(--sem-ok-ink, #0f766e);
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.12));
}
.verdict-tie {
  color: var(--text2, #52525b);
  background: var(--fill2, #f2f2f5);
}
.verdict-muted {
  color: var(--mute, #71717a);
  border: 1px solid var(--line, #e5e5e7);
  background: transparent;
}
.cell-val-wrap {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.cell-lead-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 9999px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--sem-ok-ink, #0f766e);
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.12));
}
.perf-method-meta {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: var(--mute, #71717a);
  font-weight: 400;
}
.perf-source-link {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--mute, #71717a);
}
.perf-empty-cell {
  font-size: 12.5px;
  color: var(--mute, #71717a);
  text-align: center;
  padding: 16px 12px;
}
@media (max-width: 800px) {
  .device-grid { column-gap: var(--tablet-gap); }
  .specs-matrix { row-gap: var(--tablet-row-gap); }
  .spec-headline-val { font-size: 17px; }
}
@media (max-width: 560px) {
  .device-grid { column-gap: 12px; }
  .specs-matrix { row-gap: 12px; }
  .spec-headline-val { font-size: 15px; }
}
.comparison-table { min-width: 0; overflow-x: auto; border-radius: 16px; border: 1px solid var(--line, #e5e5e7); background: var(--card, #ffffff); }
table { border-collapse: collapse; width: 100%; }
th, td { padding: 12px; text-align: start; border-bottom: 1px solid var(--line, #e5e5e7); color: var(--text, #111111); }
th[scope="row"] { min-width: 106px; background: var(--card-inner, #fafafa); color: var(--text, #111111); }
td { min-width: 114px; overflow-wrap: anywhere; }
td a, th small { display: block; }
.group-heading, .group-heading th { background: var(--fill2, #f5f5f7); color: var(--text, #111111); }
.picker-list { display: grid; max-height: 52vh; overflow-y: auto; }
.picker-list button.picker-item-row {
  text-align: start;
  padding: 12px;
  border-bottom: 1px solid var(--line, #e5e5e7);
  color: var(--text, #111);
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
}
.picker-list button.picker-item-row:hover { background: var(--fill, #f5f5f7); }
.picker-item-info { display: grid; min-width: 0; }
.item-brand-tag {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 6px;
  flex-shrink: 0;
  background: #52525b;
  color: #ffffff;
}
.tag-samsung { background: #2563eb; color: #ffffff; }
.tag-apple { background: #18181b; color: #ffffff; border: 1px solid rgba(255, 255, 255, 0.18); }
.tag-lg { background: #a50034; color: #ffffff; }
.tag-sony { background: #4338ca; color: #ffffff; }
.tag-lenovo { background: #e2231a; color: #ffffff; }
.tag-asus { background: #0d9488; color: #ffffff; }
.tag-jbl { background: #ff5a00; color: #ffffff; }
.tag-bose { background: #6d28d9; color: #ffffff; }
.tag-sennheiser { background: #0284c7; color: #ffffff; }
.tag-harman-kardon { background: #047857; color: #ffffff; }
.tag-hp { background: #0096d6; color: #ffffff; }
.tag-dell { background: #007db8; color: #ffffff; }
.tag-acer { background: #65a30d; color: #ffffff; }
.tag-msi { background: #dc2626; color: #ffffff; }
@media (max-width: 600px) {
  .device-select { padding-inline: 8px; font-size: .8rem; }
  th, td { padding: 8px; }
  .option-chips button { padding-inline: 6px; }
}
</style>
