<template>
  <div class="review-desk">
    <section class="report-panel" aria-labelledby="report-title">
      <div class="panel-heading">
        <div>
          <h2 id="report-title">후보 검증 보고서</h2>
          <p>제품 등록 현황과 별도로 관리하는 후보 목록입니다.</p>
        </div>
        <small v-if="checkedAt">보고서 기준 {{ date(checkedAt) }}</small>
      </div>
      <div class="report-states" role="group" aria-label="공식 근거 상태">
        <button v-for="choice in reportChoices" :key="choice.value" type="button" :disabled="busy"
          :aria-pressed="filters.verification_status === choice.value" @click="filter({ verification_status: choice.value })">
          <span>{{ choice.label }}</span><strong>{{ count(choice.count) }}</strong>
        </button>
      </div>
      <p class="report-note">공식 근거 확인은 자료 확인 단계이며, 관리자 결정은 별도로 기록됩니다.</p>
    </section>

    <section v-if="!showDetail || !selected" class="review-list" aria-labelledby="queue-title">
      <div class="panel-heading">
        <div>
          <h2 id="queue-title" ref="queueHeading" tabindex="-1">후보 목록</h2>
          <p aria-live="polite">{{ count(total) }} · {{ pageRange }}</p>
        </div>
      </div>
      <form class="review-search" @submit.prevent="filter({ q: search.trim() })">
        <label>모델명 · 모델번호 · 색상<input v-model="search" type="search" placeholder="검색어 입력" maxlength="120" :disabled="busy" /></label>
        <label>후보 유형<select :value="filters.kind" :disabled="busy" @change="filter({ kind: $event.target.value })">
          <option v-for="(label, value) in kinds" :key="value" :value="value">{{ label }}</option>
        </select></label>
        <label>제조사<select :value="filters.brand" :disabled="busy" @change="filter({ brand: $event.target.value })">
          <option value="all">전체 제조사</option><option value="samsung">삼성전자</option><option value="apple">애플</option>
        </select></label>
        <label>관리자 결정<select :value="filters.admin_status" :disabled="busy" @change="filter({ admin_status: $event.target.value })">
          <option value="all">전체 결정</option><option v-for="(label, value) in decisions" :key="value" :value="value">{{ label }}</option>
        </select></label>
        <v-btn size="small" class="review-search-btn" type="submit" variant="tonal" :disabled="busy">검색</v-btn>
      </form>
      <p v-if="loading" class="report-note" role="status">후보를 불러오는 중입니다.</p>
      <p v-else-if="!items.length" class="report-note">선택한 조건에 해당하는 후보가 없습니다.</p>
      <ul v-else class="candidate-ledger">
        <li v-for="item in items" :key="item.candidate_id">
          <button type="button" :disabled="busy" @click="openDetail(item)">
            <span class="candidate-name"><strong>{{ item.model_name }}</strong><small>{{ modelMetadata(item) }}</small></span>
            <span class="reason-chip" :data-tone="verificationTone(item.verification_status)">{{ verificationLabel(item.verification_status) }}</span>
            <small class="candidate-decision">{{ decisionLabel(item.admin_review?.admin_status) }}</small>
            <span aria-hidden="true">→</span>
          </button>
        </li>
      </ul>
      <div v-if="total > filters.limit" class="paging">
        <v-btn variant="text" :disabled="busy || !filters.offset" @click="emit('page', -1)">이전</v-btn>
        <span>{{ Math.floor(filters.offset / filters.limit) + 1 }} / {{ Math.ceil(total / filters.limit) }}</span>
        <v-btn variant="text" :disabled="busy || filters.offset + items.length >= total" @click="emit('page', 1)">다음</v-btn>
      </div>
    </section>

    <section v-else class="review-case" aria-labelledby="case-title">
      <div class="panel-heading">
        <div>
          <button type="button" class="back-to-queue" :disabled="saving" @click="backToQueue">← 후보 목록으로</button>
          <h2 id="case-title" ref="detailHeading" tabindex="-1">{{ selected.model_name }}</h2>
          <p>{{ modelMetadata(selected) }} · {{ kindLabel(selected.candidate_kind) }}</p>
        </div>
        <span class="reason-chip" :data-tone="verificationTone(selected.verification_status)">{{ verificationLabel(selected.verification_status) }}</span>
      </div>
      <div class="case-details">
        <section>
          <h3>보고서에 기록된 사양</h3>
          <dl class="case-specs">
            <div><dt>국내 출시일</dt><dd>{{ selected.released_on_kr || '미확인' }}</dd></div>
            <div><dt>저장 용량</dt><dd>{{ size(selected.storage_gb) }}</dd></div>
            <div><dt>메모리</dt><dd>{{ size(selected.ram_gb) }}</dd></div>
            <div><dt>색상</dt><dd>{{ selected.color || '미확인' }}</dd></div>
            <div><dt>판매 옵션 번호</dt><dd>{{ selected.sku_example || '미확인' }}</dd></div>
            <div><dt>출고가</dt><dd>{{ selected.launch_price_krw ? count(selected.launch_price_krw, '원') : '미확인' }}</dd></div>
            <div v-if="selected.target_smartphone_id"><dt>기본 모델 번호</dt><dd>#{{ selected.target_smartphone_id }}</dd></div>
          </dl>
        </section>
        <section>
          <h3>근거와 대조 결과</h3>
          <p>{{ evidenceText }}</p>
          <p>{{ duplicateText }}</p>
          <ul v-if="sources.length" class="review-sources">
            <li v-for="(url, index) in sources" :key="url"><a v-if="safeDeviceLink(url)" :href="safeDeviceLink(url)" target="_blank" rel="noopener noreferrer">공식 출처 {{ index + 1 }} ↗</a><span v-else>{{ url }}</span></li>
          </ul>
          <p v-else>연결된 공식 출처가 없습니다.</p>
        </section>
      </div>
      <div class="case-actions">
        <section>
          <div class="panel-heading">
            <h3>관리자 결정</h3><span class="reason-chip">{{ decisionLabel(selected.admin_review?.admin_status) }}</span>
          </div>
          <label for="review-desk-reason">검수 사유 (2~500자)</label>
          <textarea id="review-desk-reason" :value="reason" rows="3" maxlength="500"
            :disabled="!canMutate || busy" @input="emit('update:reason', $event.target.value)" />
          <p v-if="!canMutate" class="report-note">이 환경에서는 검수 결정을 저장할 수 없습니다.</p>
          <p v-else-if="!canApprove" class="report-note">공식 근거가 확인되고 중복 조건을 통과해야 승인할 수 있습니다.</p>
          <p v-if="canMutate && reasonTooShort" class="report-note decision-hint" role="status">
            {{ canApprove ? '검수 사유를 2자 이상 입력하면 후보 승인·보류·반려를 선택할 수 있습니다.' : '검수 사유를 2자 이상 입력하면 보류·반려를 선택할 수 있습니다.' }}
          </p>
          <div class="decision-actions">
            <v-btn size="small" class="decision-btn decision-btn--primary" variant="flat" :disabled="busy || !canApprove || reasonTooShort" @click="emit('decide', 'approve')">후보 승인</v-btn>
            <v-btn size="small" class="decision-btn decision-btn--secondary" variant="outlined" :disabled="busy || !canMutate || reasonTooShort" @click="emit('decide', 'hold')">보류</v-btn>
            <v-btn size="small" class="decision-btn decision-btn--secondary" variant="outlined" :disabled="busy || !canMutate || reasonTooShort" @click="emit('decide', 'reject')">반려</v-btn>
          </div>
        </section>
        <section>
          <h3>카탈로그 등록</h3>
          <p>후보 승인은 검수 결정만 기록합니다. 사용자 기기 목록에 표시하려면 별도의 공개 승인 절차가 필요합니다.</p>
          <p>{{ registrationText }}</p>
          <p v-if="selected.registration?.status === 'registered' && selected.registration.inserted_id">
            등록 번호 #{{ selected.registration.inserted_id }} · {{ dateTime(selected.registration.registered_at) }}
          </p>
          <v-btn v-if="canRegister && !offline" size="small" class="decision-btn decision-btn--primary" variant="flat" :disabled="busy || !canMutate" @click="emit('register')">비공개로 등록</v-btn>
          <details class="case-history">
            <summary>검수 이력 {{ selected.admin_review?.history?.length || 0 }}건</summary>
            <ul v-if="selected.admin_review?.history?.length">
              <li v-for="event in selected.admin_review.history" :key="event.history_id">
                <strong>{{ decisionLabel(event.to_admin_status) }}</strong> <time>{{ dateTime(event.reviewed_at) }}</time>
                <span v-if="event.actor_email"> · {{ event.actor_email }}</span>
                <p>{{ event.reason }}</p>
              </li>
            </ul>
            <p v-else>저장된 검수 이력이 없습니다.</p>
          </details>
        </section>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { safeDeviceLink } from '../utils/deviceDetail'

const props = defineProps({
  items: { type: Array, required: true },
  filters: { type: Object, required: true },
  summary: { type: Object, default: null },
  checkedAt: { type: String, default: '' },
  total: { type: Number, default: 0 },
  selected: { type: Object, default: null },
  reason: { type: String, default: '' },
  offline: Boolean,
  canMutate: Boolean,
  canApprove: Boolean,
  canRegister: Boolean,
  loading: Boolean,
  saving: Boolean,
})
const emit = defineEmits(['filter', 'page', 'select', 'update:reason', 'decide', 'register'])
const showDetail = ref(false)
const search = ref(props.filters.q)
const detailHeading = ref(null)
const queueHeading = ref(null)
watch(() => props.filters.q, value => { search.value = value })

const verification = {
  VERIFIED: { label: '공식 근거 확인', tone: 'checked' },
  REVIEW_REQUIRED: { label: '자료 보완 필요', tone: 'follow-up' },
  REJECTED: { label: '검증 기준 미충족', tone: 'excluded' },
}
const decisions = { pending: '검토 대기', approved: '후보 승인', held: '보류', rejected: '반려' }
const kinds = { all: '전체 유형', new_model: '신규 모델', new_variant: '기존 모델의 추가 옵션', review_model: '추가 검토 모델', db_pending: '미공개 등록 항목' }

const reportChoices = computed(() => [
  { value: 'all', label: '보고서 후보', count: props.summary?.total },
  ...Object.entries(verification).map(([value, item]) => ({
    value, label: item.label, count: props.summary?.by_verification_status?.[value],
  })),
])
const busy = computed(() => props.loading || props.saving)
const reasonTooShort = computed(() => props.reason.trim().length < 2)
const pageRange = computed(() => props.items.length
  ? (props.filters.offset + 1) + '–' + (props.filters.offset + props.items.length) + '번째 표시'
  : '표시할 항목 없음')
const sources = computed(() => [...new Set((props.selected?.official_sources || [])
  .filter(value => typeof value === 'string' && value.startsWith('https://')))])

const evidenceReasons = {
  OFFICIAL_KR_SINGLE_SKU_VERIFIED: '공식 자료에서 국내 모델번호, 출시일, 판매 옵션과 주요 사양을 확인했습니다.',
  OFFICIAL_KR_LINEUP_VERIFIED: '공식 자료에서 국내 판매 옵션 조합을 확인했습니다.',
  OFFICIAL_KR_SKU_VERIFIED: '공식 판매 옵션 번호와 국내 판매 근거를 확인했습니다.',
  PARENT_MODEL_PENDING_REVIEW: '기본 모델 검토가 끝나면 이 판매 옵션을 다시 확인해야 합니다.',
  PARENT_IDENTIFICATION_HOLD: '국내 모델 식별과 주요 사양을 다시 확인해야 합니다.',
  SAMSUNG_DOTCOM_SKU_VERIFICATION_REQUIRED: '전용 색상의 개별 판매 옵션 번호를 확인해야 합니다.',
  UNRELEASED_STORAGE_COLOR_COMBINATION: '공식 판매 옵션에서 이 용량과 색상 조합을 확인할 수 없습니다.',
  PARENT_PENDING_COLOR_CONFLICT: '등록된 색상과 공식 자료의 색상이 달라 추가 확인이 필요합니다.',
  MISSING_OFFICIAL_SPECS_OR_OPTIONS: '공식 사양 또는 판매 옵션의 자료가 부족합니다.',
  MISSING_OFFICIAL_KR_RELEASE_DATE: '공식 국내 출시일 자료가 필요합니다.',
  DB_PENDING_OFFICIAL_SOURCE_OR_SPEC_GAP: '등록 항목에 공식 출처 또는 확인된 사양이 빠져 있습니다.',
  DB_PENDING_COLOR_CONFLICT: '공식 출처와 색상 조합을 보완해야 합니다.',
  DB_PENDING_IDENTIFICATION_HOLD: '국내 모델 식별 근거와 공식 출처를 보완해야 합니다.',
  DB_PENDING_PARENT_OR_URL_REVIEW_REQUIRED: '기본 모델의 검토 상태와 공식 출처를 확인해야 합니다.',
  DUPLICATE_IN_EXISTING_DB: '이미 등록된 모델 또는 판매 옵션과 겹치는 항목입니다.',
}
const evidenceText = computed(() =>
  evidenceReasons[props.selected?.verification_reason_code] || '자세한 근거는 연결된 공식 자료에서 확인해 주세요.')
const duplicateText = computed(() => {
  const check = props.selected?.duplicate_check
  if (typeof check?.is_duplicate !== 'boolean' || check.match_strategy === 'no_live_index') return '중복 대조 결과가 없습니다.'
  if (check.match_strategy === 'parent_model_missing_in_live_db') return '기본 모델을 찾을 수 없어 판매 옵션을 대조하지 못했습니다.'
  if (check.match_strategy === 'existing_db_pending_row') {
    return props.offline ? '보고서에 비공개 등록 항목으로 기록돼 있습니다.' : '카탈로그에 비공개로 저장된 항목입니다.'
  }
  if (props.offline) return check.is_duplicate ? '보고서에 중복으로 표시돼 있습니다.' : '보고서에 중복 표시가 없습니다.'
  return check.is_duplicate ? '기존 카탈로그와 중복됩니다.' : '기존 카탈로그에 중복된 항목이 없습니다.'
})
const blockedReasons = {
  APPROVAL_REQUIRED: '관리자 승인 후 등록할 수 있습니다.',
  VERIFICATION_REQUIRED: '공식 근거 확인 후 등록할 수 있습니다.',
  MISSING_OFFICIAL_SKU: '해당 색상의 공식 판매 옵션 번호를 확인해 주세요.',
  UNVERIFIED_SOURCE_URL: '모델별 공식 페이지의 주소가 필요합니다.',
  IDENTIFICATION_HOLD: '국내 출시 모델과 사양을 다시 확인해 주세요.',
  PARENT_MODEL_NOT_FOUND: '기본 모델을 카탈로그에서 확인할 수 없습니다.',
  PARENT_MODEL_NOT_READY: '기본 모델의 검토와 공개 승인이 필요합니다.',
}
const registrationText = computed(() => {
  if (props.selected?.registration?.status === 'registered') return '비공개로 등록된 항목입니다.'
  if (props.offline) return '격리 시연에서는 비공개 등록을 실행할 수 없습니다.'
  if (!props.canMutate) return '이 환경에서는 후보를 등록할 수 없습니다.'
  if (props.canRegister) return '비공개로 등록할 수 있습니다. 공개 승인 전에는 사용자 화면에 표시되지 않습니다.'
  return blockedReasons[props.selected?.registration_readiness?.code] || '공식 근거 확인과 관리자 승인 상태를 확인해 주세요.'
})

const num = new Intl.NumberFormat('ko-KR')
const day = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' })
const time = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })
function count(value, unit = '건') { return value == null ? '—' : num.format(value) + unit }
function formattedDate(value, format) {
  const stamp = Date.parse(value)
  return Number.isFinite(stamp) ? format.format(stamp) : '미확인'
}
function date(value) { return formattedDate(value, day) }
function dateTime(value) { return formattedDate(value, time) }
function size(value) { return value == null ? '미확인' : num.format(value) + 'GB' }
function verificationLabel(key) { return verification[key]?.label || '상태 미확인' }
function verificationTone(key) { return verification[key]?.tone }
function decisionLabel(key) { return decisions[key || 'pending'] || '상태 미확인' }
function kindLabel(key) { return kinds[key] || (key?.startsWith('db_pending') ? kinds.db_pending : '유형 미확인') }
function modelMetadata(item) {
  const brand = { samsung: '삼성전자', apple: '애플' }[item.brand]
  return [brand, item.domestic_model_number, item.storage_gb ? size(item.storage_gb) : null, item.color].filter(Boolean).join(' · ')
}
function filter(fields) {
  showDetail.value = false
  emit('filter', fields)
}
async function openDetail(item) {
  emit('select', item)
  showDetail.value = true
  await nextTick()
  detailHeading.value?.focus()
}
async function backToQueue() {
  showDetail.value = false
  await nextTick()
  queueHeading.value?.focus()
}
</script>

<style scoped>
.review-desk { display:grid; gap:16px; }
.report-panel,.review-list,.review-case { padding:clamp(14px,2vw,24px); border:1px solid var(--divider,var(--line)); border-radius:14px; background:var(--card); }
.panel-heading { display:flex; align-items:center; justify-content:space-between; gap:8px 14px; flex-wrap:wrap; }
.panel-heading h2 { font-size:20px; overflow-wrap:anywhere; }
.panel-heading p,.panel-heading small,.report-note,.case-details section p,.case-actions p { color:var(--mute,var(--muted)); font-size:13px; }
.report-states { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; margin:14px 0 10px; }
.report-states button { min-width:0; padding:9px 10px; border-radius:8px; border:1px solid var(--divider,var(--line)); text-align:start; }
.report-states button[aria-pressed="true"] { border-color:var(--acc,var(--blue)); background:color-mix(in srgb,var(--acc) 12%,transparent); }
.report-states span,.report-states strong { display:block; }
.report-states span { font-size:12px; }
.report-states strong { font-size:21px; margin-top:3px; }
.review-search { display:grid; grid-template-columns:minmax(120px,1.5fr) repeat(3,minmax(95px,1fr)) auto; align-items:end; gap:10px; margin:14px 0; }
.review-search label,.case-actions label { display:grid; gap:5px; font-size:12px; }
.review-search input,.review-search select,.case-actions textarea {
  width:100%; min-width:0; padding:7px 8px; color:var(--text,var(--ink)); background:var(--bg); border:1px solid var(--divider,var(--line)); border-radius:7px;
}
.review-search option { color:var(--text,var(--ink)); background:var(--bg); }
.candidate-ledger,.case-history ul { margin:0; padding:0; list-style:none; }
.candidate-ledger li { border-top:1px solid var(--divider,var(--line)); }
.candidate-ledger button { width:100%; padding:10px 5px; display:grid; gap:8px 12px; grid-template-columns:minmax(0,1fr) 130px 86px 20px; align-items:center; text-align:start; }
.candidate-ledger button:hover { color:var(--acc,var(--blue)); }
.candidate-name { min-width:0; overflow-wrap:anywhere; }
.candidate-name small { display:block; color:var(--mute,var(--muted)); font-size:12px; margin-top:2px; }
.candidate-decision,.reason-chip { justify-self:start; font-size:12px; white-space:nowrap; }
.reason-chip { padding:4px 7px; border-radius:7px; background:color-mix(in srgb,var(--acc) 10%,transparent); }
[data-tone="checked"] { background:color-mix(in srgb,#1fc59d 15%,transparent); }
[data-tone="follow-up"] { background:color-mix(in srgb,#edac28 17%,transparent); }
[data-tone="excluded"] { background:color-mix(in srgb,#fd6674 16%,transparent); }
.paging,.decision-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.paging { justify-content:center; margin-top:12px; font-size:13px; }
.back-to-queue,.review-sources a { color:var(--acc,var(--blue)); font-size:13px; }
.back-to-queue { margin-bottom:8px; }
.case-details,.case-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:15px; }
.case-details>section,.case-actions>section { border-top:1px solid var(--divider,var(--line)); padding-top:12px; min-width:0; }
.case-details h3,.case-actions h3 { font-size:16px; margin-bottom:8px; }
.case-specs { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.case-specs dt { color:var(--mute,var(--muted)); font-size:12px; }
.case-specs dd { font-size:14px; font-weight:650; overflow-wrap:anywhere; }
.review-sources { display:flex; flex-wrap:wrap; gap:8px; list-style:none; margin:8px 0 0; padding:0; }
.case-actions textarea { resize:vertical; margin:5px 0; }
.case-actions .v-btn,.case-history { margin-top:8px; }
.decision-hint { margin-top:4px; color:var(--acc,var(--blue)) !important; font-weight:600; }
.review-search-btn {
  background: var(--a15, rgba(0, 150, 255, 0.16)) !important;
  color: var(--text, var(--ink)) !important;
  border: 1px solid var(--a40, rgba(0, 150, 255, 0.36)) !important;
}
.decision-btn {
  min-height: 36px !important;
  padding-inline: 14px !important;
  font-weight: 700 !important;
}
.decision-btn--primary {
  background: var(--acc, #0077ff) !important;
  color: #ffffff !important;
  border: 1px solid transparent !important;
}
.decision-btn--primary:hover:not(:disabled) {
  filter: brightness(1.08);
}
.decision-btn--primary:disabled {
  background: var(--fill2, rgba(148, 163, 184, 0.18)) !important;
  color: var(--text, var(--ink)) !important;
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.34)) !important;
  opacity: 0.58 !important;
}
.decision-btn--secondary {
  background: var(--fill, rgba(148, 163, 184, 0.08)) !important;
  color: var(--text, var(--ink)) !important;
  border-color: var(--line2, rgba(148, 163, 184, 0.34)) !important;
}
.decision-btn--secondary:hover:not(:disabled) {
  border-color: var(--acc, #0077ff) !important;
  background: var(--a08, rgba(0, 150, 255, 0.1)) !important;
}
.decision-btn--secondary:disabled {
  color: var(--text, var(--ink)) !important;
  border-color: var(--line, rgba(148, 163, 184, 0.24)) !important;
  opacity: 0.5 !important;
}
.decision-btn:focus-visible,
.review-search-btn:focus-visible {
  outline: 2px solid var(--acc, #0077ff) !important;
  outline-offset: 2px !important;
}
.case-history summary { cursor:pointer; font-size:13px; font-weight:650; }
.case-history li { margin-top:8px; font-size:12px; }
@media (max-width:1000px) { .review-search { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media (max-width:640px) {
  .report-states { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .candidate-ledger button { grid-template-columns:minmax(0,1fr) auto 14px; }
  .candidate-name { grid-column:1/-1; }
  .case-details,.case-actions { grid-template-columns:1fr; }
}
</style>
