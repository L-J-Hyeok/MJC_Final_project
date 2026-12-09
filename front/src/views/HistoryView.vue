<template>
  <section class="member-page section-wrap history-page">
    <header class="member-heading">
      <span class="eyebrow">MY RECOMMENDATIONS</span>
      <h1>나의 추천 이력</h1>
      <p>저장된 과거 AI 기기 추천 및 업그레이드 진단 기록입니다. (최근 90일 보관 정책 반영)</p>
    </header>

    <!-- Loading State -->
    <p v-if="loading && !items.length" role="status" class="loading-status">
      추천 이력을 불러오고 있어요...
    </p>

    <!-- Error State -->
    <v-alert v-if="error" type="error" variant="tonal" role="alert" class="mb-4">
      {{ error }}
      <v-btn variant="text" size="small" @click="loadInitial">다시 시도</v-btn>
    </v-alert>

    <!-- Empty State -->
    <div v-if="!loading && !items.length && !error" class="member-card empty-history">
      <v-icon icon="mdi-history" size="48" class="mb-3" />
      <h2>저장된 추천 이력이 없어요</h2>
      <p>나의 생활스타일과 구매 성향에 꼭 맞는 IT 기기 추천을 받아보세요.</p>
      <div class="mt-4">
        <AppButton to="/recommend">AI 제품 추천 받기</AppButton>
      </div>
    </div>

    <!-- Category Filter Bar -->
    <div v-if="items.length" class="history-cat-tabs" role="tablist" aria-label="제품군 필터">
      <button
        v-for="tab in categoryTabs"
        :key="tab.code"
        type="button"
        role="tab"
        class="history-cat-tab"
        :class="{ active: selectedCategory === tab.code }"
        :aria-selected="selectedCategory === tab.code"
        @click="selectedCategory = tab.code"
      >
        {{ tab.label }}
      </button>
    </div>

    <!-- Filtered Empty State -->
    <div v-if="items.length && !filteredItems.length" class="member-card empty-history">
      <h2>{{ categoryLabel(selectedCategory) }} 추천 이력이 없어요</h2>
      <p>선택한 제품군의 저장된 추천 기록이 없습니다. 전체 보기를 선택하거나 새 추천을 받아보세요.</p>
      <div class="mt-4" style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <AppButton secondary @click="selectedCategory = 'all'">전체 보기</AppButton>
        <AppButton :to="`/recommend?category=${selectedCategory}`">{{ categoryLabel(selectedCategory) }} 추천 받기</AppButton>
      </div>
    </div>

    <!-- History List -->
    <div v-if="filteredItems.length" class="history-list">
      <v-card v-for="rec in filteredItems" :key="rec.id" class="member-card history-item-card">
        <div class="history-card-header">
          <div class="header-left">
            <span class="category-badge">
              <v-icon :icon="categoryIcon(resolveCategory(rec))" size="13" class="mr-1" />
              {{ categoryLabel(resolveCategory(rec)) }}
            </span>
            <span class="status-badge" :class="`status-${rec.status}`">
              {{ statusLabel(rec.status) }}
            </span>
            <span class="history-date">{{ formatDate(rec.created_at) }}</span>
          </div>
          <button
            type="button"
            class="delete-btn"
            title="이력 삭제"
            :aria-label="`${formatDate(rec.created_at)} 추천 이력 삭제`"
            :disabled="deletingId === rec.id"
            @click="deleteItem(rec.id)"
          >
            {{ deletingId === rec.id ? '삭제 중…' : '삭제' }}
          </button>
        </div>

        <!-- Input Conditions Summary -->
        <div class="history-conditions">
          <span class="cond-item">
            <strong>예산:</strong> {{ formatBudget(rec.input_snapshot?.hard) }}
          </span>
          <span class="cond-item">
            <strong>사용 목적:</strong> {{ formatUsages(rec.input_snapshot?.hard?.usages) }}
          </span>
          <span class="cond-item" v-if="showAllowedBrands(rec)">
            <strong>필수 제조사:</strong> {{ formatBrands(rec.input_snapshot?.hard?.allowed_brands) }}
          </span>
          <span class="cond-item" v-else-if="rec.input_snapshot?.soft?.preferred_brands?.length">
            <strong>선호 제조사:</strong> {{ formatBrands(rec.input_snapshot?.soft?.preferred_brands) }}
          </span>
          <span class="cond-item" v-if="rec.input_snapshot?.hard?.excluded_brands?.length">
            <strong>제외 제조사:</strong> {{ formatBrands(rec.input_snapshot?.hard?.excluded_brands) }}
          </span>
          <span class="cond-item" v-if="formatPriorities(rec.input_snapshot?.soft)">
            <strong>{{ rec.input_snapshot?.soft?.priority_mode === 'equal' ? '우선순위(동등):' : '우선순위:' }}</strong> {{ formatPriorities(rec.input_snapshot?.soft) }}
          </span>
          <span class="cond-item" v-if="formatExtraSpecs(rec.input_snapshot?.hard)">
            <strong>세부 조건:</strong> {{ formatExtraSpecs(rec.input_snapshot?.hard) }}
          </span>
        </div>

        <!-- Recommended Devices Summary or Status Note -->
        <div class="history-summary-box">
          <template v-if="rec.status === 'recommend' && rec.items?.length">
            <span class="summary-label">추천 기기 ({{ rec.items.length }}종):</span>
            <div class="device-pill-list">
              <span v-for="item in rec.items" :key="item.variant_id || item.sku_id" class="device-pill">
                <v-icon :icon="categoryIcon(resolveCategory(rec))" size="14" class="mr-1" />
                {{ item.product?.model_name || categoryLabel(resolveCategory(rec)) }}
                <small v-if="item.product?.storage_gb">({{ item.product.storage_gb >= 1024 ? `${item.product.storage_gb / 1024}TB` : `${item.product.storage_gb}GB` }})</small>
              </span>
            </div>
          </template>
          <p v-else-if="rec.status === 'no_match'" class="status-desc">
            입력하신 예산과 조건에 유효한 가격으로 일치하는 제품이 없었습니다.
          </p>
          <p v-else-if="rec.status === 'keep'" class="status-desc">
            현재 기기를 계속 사용하는 것이 경제적이고 효율적인 선택으로 권장되었습니다.
          </p>
          <p v-else-if="rec.status === 'clarify'" class="status-desc">
            조건을 구체화하기 위한 추가 안내 질문이 제공되었습니다.
          </p>
          <p v-else-if="rec.status === 'defer'" class="status-desc">
            지금 바로 구매하기보다 추가 정보 확인 및 구매 보류가 권장되었습니다.
          </p>
          <p v-else class="status-desc">
            추천 응답 결과를 확인해 주세요.
          </p>
        </div>

        <!-- Detail Action Link -->
        <div class="history-card-actions">
          <router-link :to="`/recommend?category=${resolveCategory(rec)}`" class="rerun-link">
            이 카테고리로 다시 추천받기
          </router-link>
          <router-link :to="`/recommendations/${rec.id}`" class="detail-link">
            상세 추천 결과 및 근거 보기 →
          </router-link>
        </div>
      </v-card>

      <!-- Load More Button -->
      <div v-if="nextCursor" class="load-more-wrap">
        <AppButton secondary :loading="loadingMore" @click="loadMore">
          이전 추천 이력 더 보기
        </AppButton>
      </div>
    </div>
  </section>
</template>

<script setup>
import { USAGE_LABELS } from '../constants/usages'
const OS_MAP = { ios: 'iOS', ipados: 'iPadOS', macos: 'macOS', android: 'Android', windows: 'Windows', watchos: 'watchOS', wearos: 'Wear OS' }
const PORT_MAP = { thunderbolt: '썬더볼트', 'usb-c': 'USB-C', usbc: 'USB-C', 'usb-a': 'USB-A', usba: 'USB-A', hdmi: 'HDMI', sd: 'SD 카드' }
const PRIO_MAP = { battery: '배터리', camera: '카메라', portability: '휴대성', performance: '성능', display: '디스플레이', price: '가격 · 가성비', value: '가격 · 가성비', weight: '무게 · 휴대성', storage: '저장 용량', ram: '메모리(RAM)', sound: '음질', anc: '노이즈 캔슬링', durability: '내구성 · 방수', gaming: '게임 성능', health: '건강 · 피트니스', connectivity: '연결성' }
const formatOsLabel = v => OS_MAP[String(v || '').trim().toLowerCase()] || String(v || '').trim()
const formatPortLabel = v => PORT_MAP[String(v || '').trim().toLowerCase()] || String(v || '').trim()
const formatPriorityLabel = k => PRIO_MAP[String(k || '').trim().toLowerCase()] || k
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import AppButton from '../components/AppButton.vue'
import { useMemberApi } from '../composables/useMemberApi'
import { createRecommendationApi, recommendationMessage } from '../api/recommendations'

const props = defineProps({
  initialItems: { type: Array, default: () => [] }
})

const api = createRecommendationApi(useMemberApi())

const items = ref([...props.initialItems])
const nextCursor = ref(null)
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const deletingId = ref(null)

const controller = new AbortController()

const purposes = USAGE_LABELS

const brands = {
  samsung: '삼성',
  apple: 'Apple',
  lg: 'LG',
  asus: 'ASUS',
  lenovo: '레노버',
  hp: 'HP',
  dell: 'Dell',
  acer: 'Acer',
  msi: 'MSI',
  sony: '소니',
  bose: '보스',
  sennheiser: '젠하이저',
  jbl: 'JBL',
  'harman kardon': 'Harman Kardon'
}

const categoryLabels = {
  smartphone: '스마트폰',
  tablet: '태블릿',
  laptop: '노트북',
  smartwatch: '스마트워치',
  earbuds: '무선이어폰',
  speaker: '스피커'
}
const categoryTabs = [
  { code: 'all', label: '전체' },
  { code: 'smartphone', label: '스마트폰' },
  { code: 'tablet', label: '태블릿' },
  { code: 'laptop', label: '노트북' },
  { code: 'smartwatch', label: '스마트워치' },
  { code: 'earbuds', label: '무선이어폰' },
  { code: 'speaker', label: '스피커' },
]
const selectedCategory = ref('all')
const filteredItems = computed(() => {
  if (selectedCategory.value === 'all') return items.value
  return items.value.filter(rec => {
    const c = resolveCategory(rec)
    return (c === 'watch' ? 'smartwatch' : c) === selectedCategory.value
  })
})

function resolveCategory(rec) {
  return rec?.category || rec?.input_snapshot?.category || rec?.items?.[0]?.category || 'smartphone'
}

function categoryLabel(cat) {
  return categoryLabels[cat] || '스마트폰'
}

function categoryIcon(cat) {
  return ({
    smartphone: 'mdi-cellphone',
    tablet: 'mdi-tablet',
    laptop: 'mdi-laptop',
    smartwatch: 'mdi-watch-variant',
    earbuds: 'mdi-headphones',
    speaker: 'mdi-speaker'
  })[cat] || 'mdi-devices'
}

function statusLabel(status) {
  const map = {
    recommend: '추천 완료',
    no_match: '조건 일치 없음',
    clarify: '조건 구체화',
    keep: '기기 유지 권장',
    defer: '구매 보류 권장'
  }
  return map[status] || '추천 기록'
}

function formatDate(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatBudget(valOrHard) {
  if (valOrHard && typeof valOrHard === 'object') {
    if (valOrHard.budget_unlimited) return '예산 제한 없음'
    const min = Number(valOrHard.budget_min_krw)
    const max = Number(valOrHard.budget_max_krw)
    if (min > 0 && max > 0) return `${min.toLocaleString('ko-KR')}원 ~ ${max.toLocaleString('ko-KR')}원`
    if (max > 0) return `${max.toLocaleString('ko-KR')}원 이하`
    return '정보 없음'
  }
  if (typeof valOrHard !== 'number' || !Number.isFinite(valOrHard)) return '정보 없음'
  return `${valOrHard.toLocaleString('ko-KR')}원`
}

function formatPriorities(soft) {
  if (!soft || !Array.isArray(soft.priorities) || !soft.priorities.length) return ''
  if (soft.priority_mode === 'equal') {
    return soft.priorities.map(p => formatPriorityLabel(p)).join(' = ')
  }
  return soft.priorities.map((p, i) => `${i + 1}.${formatPriorityLabel(p)}`).join(' > ')
}

function formatExtraSpecs(hard) {
  if (!hard || typeof hard !== 'object') return ''
  const parts = []
  if (hard.required_os) parts.push(`OS ${formatOsLabel(hard.required_os)}`)
  if (hard.compatible_os) parts.push(`${formatOsLabel(hard.compatible_os)} 호환`)
  if (Number(hard.min_ram_gb) > 0) parts.push(`RAM ${hard.min_ram_gb}GB+`)
  if (Number(hard.min_storage_gb) > 0) {
    parts.push(hard.min_storage_gb >= 1024 ? `용량 ${hard.min_storage_gb / 1024}TB+` : `용량 ${hard.min_storage_gb}GB+`)
  }
  if (Number(hard.max_weight_g) > 0) parts.push(`${hard.max_weight_g}g 이하`)
  if (Number(hard.min_refresh_hz) > 0) parts.push(`${hard.min_refresh_hz}Hz+`)
  if (Number(hard.min_screen_inches) > 0) parts.push(`${hard.min_screen_inches}인치+`)
  if (Number(hard.max_screen_inches) > 0) parts.push(`${hard.max_screen_inches}인치 이하`)
  if (Number(hard.min_battery_mah) > 0) parts.push(`${hard.min_battery_mah}mAh+`)
  if (Number(hard.min_battery_wh) > 0) parts.push(`${hard.min_battery_wh}Wh+`)
  if (Number(hard.min_battery_hours) > 0) parts.push(`${hard.min_battery_hours}시간+`)
  if (Number(hard.min_wired_charging_w) > 0) parts.push(`충전 ${hard.min_wired_charging_w}W+`)
  if (Number(hard.min_power_w) > 0) parts.push(`출력 ${hard.min_power_w}W+`)
  if (Number(hard.min_gpu_tier) > 0) parts.push(`RTX ${hard.min_gpu_tier}+`)
  if (Number(hard.min_case_size_mm) > 0 || Number(hard.max_case_size_mm) > 0) {
    parts.push(hard.min_case_size_mm && hard.max_case_size_mm ? `${hard.min_case_size_mm}~${hard.max_case_size_mm}mm` : `${hard.min_case_size_mm || hard.max_case_size_mm}mm`)
  }
  if (Number(hard.min_release_year) > 0) parts.push(`${hard.min_release_year}년+`)
  if (Array.isArray(hard.required_codecs) && hard.required_codecs.length) parts.push(hard.required_codecs.join('/'))
  if (Array.isArray(hard.required_ports) && hard.required_ports.length) parts.push(hard.required_ports.map(p => formatPortLabel(p)).join('/'))
  if (hard.require_pen) parts.push('펜 지원')
  if (hard.require_anc) parts.push('ANC')
  if (hard.require_discrete_gpu) parts.push('외장 GPU')
  if (hard.require_water_resistance) parts.push('방수')
  if (hard.require_gps) parts.push('GPS')
  if (hard.require_cellular) parts.push('셀룰러')
  if (hard.require_multipoint) parts.push('멀티포인트')
  if (hard.require_transparency_mode) parts.push('주변소리')
  if (hard.require_multipairing) parts.push('멀티페어링')
  if (hard.exclude_foldable) parts.push('폴더블 제외')
  return parts.join(' · ')
}

function formatUsages(arr) {
  if (!Array.isArray(arr) || !arr.length) return '선택 없음'
  return arr.map(u => purposes[u] || u).join(', ')
}

function showAllowedBrands(rec) {
  const allowed = rec?.input_snapshot?.hard?.allowed_brands
  if (!Array.isArray(allowed) || !allowed.length) return false
  const cat = rec?.category || rec?.result_json?.category || 'smartphone'
  if (cat === 'smartphone' && allowed.length >= 2) return false
  return true
}

function formatBrands(arr) {
  if (!Array.isArray(arr) || !arr.length) return '전체'
  return arr.map(b => brands[String(b).toLowerCase()] || b).join(', ')
}

async function loadInitial() {
  loading.value = true
  error.value = ''
  try {
    const res = await api.history(null, controller.signal)
    items.value = Array.isArray(res.data) ? res.data : []
    nextCursor.value = res.next_cursor || null
  } catch (e) {
    if (e.name !== 'AbortError') {
      error.value = recommendationMessage(e)
    }
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (!nextCursor.value || loadingMore.value) return
  loadingMore.value = true
  try {
    const res = await api.history(nextCursor.value, controller.signal)
    const nextItems = Array.isArray(res.data) ? res.data : []
    items.value = [...items.value, ...nextItems]
    nextCursor.value = res.next_cursor || null
  } catch (e) {
    if (e.name !== 'AbortError') {
      error.value = recommendationMessage(e)
    }
  } finally {
    loadingMore.value = false
  }
}

async function deleteItem(id) {
  if (!id || deletingId.value) return
  if (!window.confirm('이 추천 기록을 삭제할까요? 삭제 후에는 복구할 수 없습니다.')) return
  deletingId.value = id
  try {
    await api.deleteRecommendation(id, controller.signal)
    items.value = items.value.filter(x => x.id !== id)
  } catch (e) {
    if (e.name !== 'AbortError') {
      error.value = recommendationMessage(e)
    }
  } finally {
    deletingId.value = null
  }
}

onMounted(loadInitial)
onBeforeUnmount(() => controller.abort())
</script>

<style scoped>
.history-page {
  padding-top: 56px;
  padding-bottom: 88px;
}
.history-cat-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}
.history-cat-tab {
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.history-cat-tab.active {
  background: var(--acc, #0077ff);
  border-color: var(--acc, #0077ff);
  color: #ffffff;
}
.loading-status {
  padding: 24px 0;
  color: var(--text2, #52525b);
}
.empty-history {
  padding: 56px 24px !important;
  text-align: center;
  border-radius: 16px;
}
.empty-history h2 {
  font-size: 20px;
  font-weight: 750;
  color: var(--text, #111111);
  margin-bottom: 8px;
}
.empty-history p {
  color: var(--text2, #52525b);
  font-size: 14px;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.history-item-card {
  padding: 24px 28px !important;
  border: 1px solid var(--line, #e5e5e7) !important;
  border-radius: 16px !important;
  margin: 0 !important;
  box-shadow: none !important;
  transition: border-color .15s ease;
}
.history-item-card:hover {
  border-color: var(--acc, #111111) !important;
}
.history-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.status-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 9999px;
}
.category-badge {
  display: inline-flex;
  align-items: center;
  font-size: 11.5px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 9999px;
  background: var(--fill2, #f4f4f5);
  color: var(--text, #111111);
  border: 1px solid var(--line, #e5e5e7);
}
.status-recommend {
  background: var(--acc, #111111);
  color: #ffffff;
}
.status-no_match {
  background: var(--sem-warn-bg, #fffbeb);
  color: var(--sem-warn-ink, #b45309);
  border: 1px solid rgba(245, 158, 11, 0.3);
}
.status-keep {
  background: var(--sem-ok-bg, #ecfdf5);
  color: var(--sem-ok-ink, #047857);
}
.status-clarify {
  background: var(--fill2, #f4f4f5);
  color: var(--text2, #3f3f46);
}
.status-defer {
  background: var(--sem-err-bg, #fef2f2);
  color: var(--sem-err-ink, #b42318);
}
.history-date {
  font-size: 13px;
  font-weight: 500;
  color: var(--mute, #71717a);
}
.delete-btn {
  background: none;
  border: 1px solid transparent;
  font-size: 12px;
  font-weight: 500;
  color: var(--mute, #71717a);
  cursor: pointer;
  padding: 5px 10px;
  border-radius: 9999px;
  transition: all .12s ease;
}
.delete-btn:hover {
  color: var(--sem-err-ink, #b42318);
  background: var(--sem-err-bg, #fef2f2);
  border-color: rgba(239, 68, 68, 0.35);
}
.history-conditions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
  font-size: 14px;
  color: var(--text, #111111);
  background: var(--fill, #f5f5f7);
  padding: 13px 16px;
  border-radius: 10px;
  margin-bottom: 14px;
}
.cond-item strong {
  color: var(--text2, #52525b);
  font-weight: 600;
  margin-right: 6px;
}
.history-summary-box {
  margin: 12px 0;
}
.summary-label {
  display: block;
  font-size: 12px;
  font-weight: 700;
  color: var(--text2, #52525b);
  margin-bottom: 8px;
}
.device-pill-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.device-pill {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  font-weight: 650;
  color: var(--text, #111111);
  background: var(--fill, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  padding: 5px 12px;
  border-radius: 9999px;
}
.device-pill small {
  color: var(--mute, #52525b);
  font-weight: 500;
  margin-left: 4px;
}
.status-desc {
  font-size: 13px;
  color: var(--text2, #52525b);
  margin: 4px 0;
  line-height: 1.5;
}
.history-card-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--line, #f4f4f5);
}
.rerun-link {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text2, #52525b);
  text-decoration: none;
}
.rerun-link:hover {
  color: var(--text, #111111);
  text-decoration: underline;
}
.detail-link {
  font-size: 13px;
  font-weight: 700;
  color: var(--acc2, #111111);
  text-decoration: none;
  border-bottom: 1px solid var(--line2, #d4d4d8);
  padding-bottom: 2px;
}
.detail-link:hover {
  border-bottom-color: var(--acc, #111111);
}
.load-more-wrap {
  display: flex;
  justify-content: center;
  margin-top: 28px;
}
</style>
