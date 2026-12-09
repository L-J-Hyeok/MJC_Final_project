<template>
  <section class="member-page section-wrap detail-page">
    <div class="nav-back-wrap">
      <router-link to="/history" class="nav-back-link">
        ← 나의 추천 이력 목록으로 돌아가기
      </router-link>
    </div>

    <!-- Loading State -->
    <p v-if="loading" role="status" class="loading-status">
      저장된 추천 상세 결과를 불러오고 있어요...
    </p>

    <!-- Error State -->
    <v-alert v-else-if="error" :type="isNotFound ? 'warning' : 'error'" variant="tonal" role="alert" class="mb-6">
      <div class="alert-content">
        <p><strong>{{ error }}</strong></p>
        <p v-if="isNotFound" class="mt-1">
          추천 이력은 개인정보 보호 및 데이터 정책에 따라 생성일로부터 90일 동안 보관됩니다.
        </p>
        <div class="mt-3">
          <AppButton to="/history" secondary size="small">이력 목록으로 돌아가기</AppButton>
          <AppButton v-if="!isNotFound" size="small" class="ml-2" @click="loadDetail">다시 시도</AppButton>
        </div>
      </div>
    </v-alert>

    <!-- Detail Content -->
    <template v-else-if="record">
      <header class="member-heading detail-header">
        <span class="eyebrow">SAVED RECOMMENDATION</span>
        <h1>{{ categoryLabel(resolvedCategory) }} 추천 결과 상세</h1>
        <div class="header-meta">
          <span class="meta-tag">{{ categoryLabel(resolvedCategory) }}</span>
          <span><strong>추천 일시:</strong> {{ formatDate(record.created_at) }}</span>
          <span v-if="record.model_name" class="meta-tag">모델: {{ record.model_name }}</span>
        </div>
      </header>

      <!-- Snapshot Conditions Card -->
      <v-card class="member-card conditions-card">
        <h2>당시 요청 조건</h2>
        <div class="conditions-grid">
          <div class="condition-box">
            <span class="box-label">예산 조건</span>
            <strong class="box-value">{{ formatBudget(record.input_snapshot?.hard) }}</strong>
          </div>
          <div class="condition-box">
            <span class="box-label">주요 사용 목적</span>
            <strong class="box-value">{{ formatUsages(record.input_snapshot?.hard?.usages) }}</strong>
          </div>
          <div class="condition-box">
            <span class="box-label">{{ record.input_snapshot?.hard?.allowed_brands?.length ? '필수 제조사' : '선호 제조사' }}</span>
            <strong class="box-value">{{ formatBrands(record.input_snapshot?.hard?.allowed_brands?.length ? record.input_snapshot?.hard?.allowed_brands : record.input_snapshot?.soft?.preferred_brands) }}</strong>
          </div>
        </div>
        <div v-if="snapshotDetailChips.length" class="snapshot-chips-row" aria-label="당시 적용된 세부 제약 조건">
          <span v-for="chip in snapshotDetailChips" :key="chip.id" class="snapshot-detail-chip">
            <small>{{ chip.group }}</small>
            <strong>{{ chip.label }}</strong>
          </span>
        </div>
        <p v-if="record.input_snapshot?.purchase_reason" class="purchase-reason-quote">
          “{{ record.input_snapshot.purchase_reason }}”
        </p>
        <p class="conditions-notice">
          ※ 이 추천은 추천 당시 저장된 프로필(v{{ record.profile_version }})과 당시 유효했던 기기 카탈로그를 바탕으로 분석된 결과입니다.
        </p>
      </v-card>

      <!-- Reused Recommendation Result Component -->
      <div class="result-container">
        <RecommendationResult
          :result="record"
          :owned-variant-id="record.input_snapshot?.owned_device_snapshot?.product?.variant_id || ''"
          :loading="false"
        />
      </div>

      <!-- Footer Navigation Actions -->
      <div class="detail-footer-actions">
        <AppButton to="/history" secondary>목록으로 돌아가기</AppButton>
        <AppButton :to="`/recommend?category=${resolvedCategory}`">새 {{ categoryLabel(resolvedCategory) }} 추천 받기</AppButton>
      </div>
    </template>
  </section>
</template>

<script setup>
import { USAGE_LABELS } from '../constants/usages'
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import AppButton from '../components/AppButton.vue'
import RecommendationResult from '../components/RecommendationResult.vue'
import { useMemberApi } from '../composables/useMemberApi'
import { createRecommendationApi, recommendationMessage } from '../api/recommendations'
const OS_MAP = { ios: 'iOS', ipados: 'iPadOS', macos: 'macOS', android: 'Android', windows: 'Windows', watchos: 'watchOS', wearos: 'Wear OS' }
const PORT_MAP = { thunderbolt: '썬더볼트', 'usb-c': 'USB-C', usbc: 'USB-C', 'usb-a': 'USB-A', usba: 'USB-A', hdmi: 'HDMI', sd: 'SD 카드' }
const PRIO_MAP = { battery: '배터리', camera: '카메라', portability: '휴대성', performance: '성능', display: '디스플레이', price: '가격 · 가성비', value: '가격 · 가성비', weight: '무게 · 휴대성', storage: '저장 용량', ram: '메모리(RAM)', sound: '음질', anc: '노이즈 캔슬링', durability: '내구성 · 방수', gaming: '게임 성능', health: '건강 · 피트니스', connectivity: '연결성' }
const formatOsLabel = v => OS_MAP[String(v || '').trim().toLowerCase()] || String(v || '').trim()
const formatPortLabel = v => PORT_MAP[String(v || '').trim().toLowerCase()] || String(v || '').trim()
const formatPriorityLabel = k => PRIO_MAP[String(k || '').trim().toLowerCase()] || k

const props = defineProps({
  initialData: { type: Object, default: null }
})

const route = useRoute()
const api = createRecommendationApi(useMemberApi())

const record = ref(props.initialData || null)
const loading = ref(false)
const error = ref('')
const isNotFound = ref(false)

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

const resolvedCategory = computed(() => {
  const r = record.value
  return r?.category || r?.input_snapshot?.category || r?.items?.[0]?.category || 'smartphone'
})

function categoryLabel(cat) {
  return categoryLabels[cat] || '스마트폰'
}

const snapshotDetailChips = computed(() => {
  const h = record.value?.input_snapshot?.hard || {}
  const s = record.value?.input_snapshot?.soft || {}
  const chips = []
  if (Array.isArray(h.excluded_brands) && h.excluded_brands.length) {
    chips.push({ id: 'ex_brand', group: '제외 제조사', label: formatBrands(h.excluded_brands) })
  }
  if (h.required_os) chips.push({ id: 'os', group: '필수 OS', label: formatOsLabel(h.required_os) })
  if (h.compatible_os) chips.push({ id: 'cos', group: '호환 OS', label: `${formatOsLabel(h.compatible_os)} 연동` })
  if (Number(h.min_ram_gb) > 0) chips.push({ id: 'ram', group: 'RAM', label: `${h.min_ram_gb}GB 이상` })
  if (Number(h.min_storage_gb) > 0) {
    chips.push({ id: 'storage', group: '저장용량', label: h.min_storage_gb >= 1024 ? `${h.min_storage_gb / 1024}TB 이상` : `${h.min_storage_gb}GB 이상` })
  }
  if (Number(h.max_weight_g) > 0) chips.push({ id: 'weight', group: '무게 상한', label: `${h.max_weight_g}g 이하` })
  if (Number(h.min_refresh_hz) > 0) chips.push({ id: 'hz', group: '주사율', label: `${h.min_refresh_hz}Hz 이상` })
  if (Number(h.min_screen_inches) > 0) chips.push({ id: 'sc_min', group: '화면 하한', label: `${h.min_screen_inches}인치 이상` })
  if (Number(h.max_screen_inches) > 0) chips.push({ id: 'sc_max', group: '화면 상한', label: `${h.max_screen_inches}인치 이하` })
  if (Number(h.min_battery_mah) > 0) chips.push({ id: 'bat_mah', group: '배터리', label: `${h.min_battery_mah}mAh 이상` })
  if (Number(h.min_battery_wh) > 0) chips.push({ id: 'bat_wh', group: '배터리', label: `${h.min_battery_wh}Wh 이상` })
  if (Number(h.min_battery_hours) > 0) chips.push({ id: 'bat_hr', group: '재생 시간', label: `${h.min_battery_hours}시간 이상` })
  if (Number(h.min_wired_charging_w) > 0) chips.push({ id: 'chg_w', group: '고속 충전', label: `${h.min_wired_charging_w}W 이상` })
  if (Number(h.min_power_w) > 0) chips.push({ id: 'pwr_w', group: '정격 출력', label: `${h.min_power_w}W 이상` })
  if (Number(h.min_gpu_tier) > 0) chips.push({ id: 'gpu_tier', group: 'GPU 등급', label: `RTX ${h.min_gpu_tier} 이상` })
  if (Number(h.min_case_size_mm) > 0 || Number(h.max_case_size_mm) > 0) {
    chips.push({ id: 'case_mm', group: '워치 크기', label: h.min_case_size_mm && h.max_case_size_mm ? `${h.min_case_size_mm}~${h.max_case_size_mm}mm` : `${h.min_case_size_mm || h.max_case_size_mm}mm` })
  }
  if (Number(h.min_release_year) > 0) chips.push({ id: 'rel_yr', group: '출시 연도', label: `${h.min_release_year}년 이후` })
  if (Array.isArray(h.required_codecs) && h.required_codecs.length) chips.push({ id: 'codecs', group: '필수 코덱', label: h.required_codecs.join(', ') })
  if (Array.isArray(h.required_ports) && h.required_ports.length) chips.push({ id: 'ports', group: '필수 포트', label: h.required_ports.map(p => formatPortLabel(p)).join(', ') })
  if (h.require_pen) chips.push({ id: 'pen', group: '필수 기능', label: '스타일러스 펜' })
  if (h.require_anc) chips.push({ id: 'anc', group: '필수 기능', label: '노이즈캔슬링(ANC)' })
  if (h.require_discrete_gpu) chips.push({ id: 'dgpu', group: '필수 기능', label: '외장 GPU' })
  if (h.require_water_resistance) chips.push({ id: 'water', group: '필수 기능', label: '방수 지원' })
  if (h.require_gps) chips.push({ id: 'gps', group: '필수 기능', label: '단독 GPS' })
  if (h.require_cellular) chips.push({ id: 'cell', group: '필수 기능', label: '셀룰러' })
  if (h.require_multipoint) chips.push({ id: 'mp', group: '필수 기능', label: '멀티포인트' })
  if (h.require_transparency_mode) chips.push({ id: 'trans', group: '필수 기능', label: '주변소리 듣기' })
  if (h.require_multipairing) chips.push({ id: 'mpair', group: '필수 기능', label: '멀티페어링' })
  if (h.exclude_foldable) chips.push({ id: 'nofold', group: '필수 기능', label: '폴더블 제외' })
  if (s.spending_intent) {
    const map = { budget_strict: '최저가 우선', value: '가성비 중심', flagship: '플래그십 우선' }
    if (map[s.spending_intent]) chips.push({ id: 'intent', group: '소비 성향', label: map[s.spending_intent] })
  }
  if (Array.isArray(s.priorities) && s.priorities.length) {
    const isEqual = s.priority_mode === 'equal'
    chips.push({
      id: 'prio',
      group: isEqual ? '우선순위 (동등)' : '우선순위',
      label: isEqual
        ? s.priorities.map(p => formatPriorityLabel(p)).join(' = ')
        : s.priorities.map((p, i) => `${i + 1}.${formatPriorityLabel(p)}`).join(' > ')
    })
  }
  if (Array.isArray(s.target_games) && s.target_games.length) {
    chips.push({ id: 'games', group: '타겟 게임', label: s.target_games.join(', ') })
  }
  return chips
})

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

function formatUsages(arr) {
  if (!Array.isArray(arr) || !arr.length) return '선택 없음'
  return arr.map(u => purposes[u] || u).join(', ')
}

function formatBrands(arr) {
  if (!Array.isArray(arr) || !arr.length) return '전체'
  return arr.map(b => brands[String(b).toLowerCase()] || b).join(', ')
}

async function loadDetail() {
  const id = route.params.id
  if (!id) {
    error.value = '추천 이력 ID를 확인할 수 없습니다.'
    return
  }
  loading.value = true
  error.value = ''
  isNotFound.value = false
  try {
    const res = await api.getRecommendation(id, controller.signal)
    if (!res || !res.data) throw { code: 'NOT_FOUND', status: 404 }
    record.value = res.data
  } catch (e) {
    if (e.name !== 'AbortError') {
      if (e.code === 'NOT_FOUND' || e.status === 404) {
        isNotFound.value = true
      }
      error.value = recommendationMessage(e)
    }
  } finally {
    loading.value = false
  }
}

onMounted(loadDetail)
onBeforeUnmount(() => controller.abort())
</script>

<style scoped>
.detail-page {
  padding-top: 48px;
  padding-bottom: 88px;
}
.nav-back-wrap {
  margin-bottom: 24px;
}
.nav-back-link {
  font-size: 13px;
  font-weight: 650;
  color: var(--text, #111111);
  text-decoration: none;
  border-bottom: 1px solid var(--line2, #d4d4d8);
  padding-bottom: 2px;
}
.nav-back-link:hover {
  border-bottom-color: var(--acc, #111111);
}
.loading-status {
  padding: 32px 0;
  color: var(--text2, #52525b);
}
.detail-header {
  margin-bottom: 28px;
}
.header-meta {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 10px;
  font-size: 13px;
  color: var(--text2, #52525b);
  flex-wrap: wrap;
}
.meta-tag {
  background: var(--fill2, #f5f5f7);
  color: var(--text, #111111);
  padding: 3px 10px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 600;
}
.conditions-card {
  padding: 28px !important;
  background: var(--card, #f5f5f7) !important;
  border: 1px solid var(--line, #e5e5e7) !important;
  border-radius: 16px !important;
  margin-bottom: 32px !important;
  box-shadow: none !important;
}
.conditions-card h2 {
  font-size: 17px;
  font-weight: 750;
  margin-bottom: 16px;
  color: var(--text, #111111);
}
.conditions-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
  margin-bottom: 14px;
}
.condition-box {
  background: var(--card-inner, #ffffff);
  border: 1px solid var(--line, #e5e5e7);
  padding: 14px 18px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.box-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--mute, #71717a);
}
.box-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--text, #111111);
}
.conditions-notice {
  font-size: 12px;
  color: var(--text2, #52525b);
  margin-top: 10px;
  line-height: 1.5;
}
.snapshot-chips-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.snapshot-detail-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 11px;
  border-radius: 9999px;
  background: var(--card-inner, #ffffff);
  border: 1px solid var(--line2, #d4d4d8);
  font-size: 12px;
}
.snapshot-detail-chip small {
  color: var(--mute, #71717a);
  font-size: 11px;
}
.purchase-reason-quote {
  margin: 8px 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--card-inner, #ffffff);
  border-left: 3px solid var(--acc, #111111);
  font-size: 13px;
  color: var(--text, #111111);
}
.result-container {
  margin-top: 28px;
}
.detail-footer-actions {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-top: 44px;
  padding-top: 28px;
  border-top: 1px solid var(--line, #e5e5e7);
  flex-wrap: wrap;
}
</style>
