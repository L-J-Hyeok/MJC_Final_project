<template>
  <div v-if="section === 'overview'" class="operations-home">
    <section class="operations-queue" aria-labelledby="shift-title">
      <div class="section-intro">
        <h2 id="shift-title">먼저 확인할 일</h2>
        <p>검수 대기와 추천 결과를 한곳에서 확인합니다.</p>
      </div>
      <ul>
        <li v-for="task in tasks" :key="task.label">
          <button type="button" @click="emit('open', task.destination, task)">
            <span><strong>{{ task.label }}</strong><small>{{ task.note }}</small></span>
            <span class="task-result"><b>{{ count(task.count) }}</b><span aria-hidden="true">→</span></span>
          </button>
        </li>
      </ul>
    </section>
    <aside class="operations-context">
      <section class="work-links" aria-label="운영 바로가기">
        <h2>운영 도구</h2>
        <button type="button" @click="emit('open', 'price-health')">가격 수집 상태 <span aria-hidden="true">→</span></button>
        <button type="button" @click="emit('open', 'editorial')">콘텐츠 발행 <span aria-hidden="true">→</span></button>
        <button type="button" @click="emit('open', 'operations')">이용 추이 <span aria-hidden="true">→</span></button>
      </section>
      <section class="service-totals" aria-label="서비스 요약">
        <h2>서비스 요약</h2>
        <dl>
          <div><dt>회원</dt><dd>{{ count(overview?.users?.total, '명') }}</dd></div>
          <div><dt>공개 모델</dt><dd>{{ count(overview?.catalog?.total_models, '개') }}</dd></div>
          <div><dt>가격 수집 기록</dt><dd>{{ count(overview?.price_monitoring?.total_observations) }}</dd></div>
          <div><dt>누적 추천 요청</dt><dd>{{ count(overview?.recommendations?.total) }}</dd></div>
        </dl>
      </section>
    </aside>
  </div>

  <section v-else class="recommend-audit" aria-label="추천 결과 집계">
    <p v-if="!recommendations" class="empty-state">추천 결과를 불러오면 여기에 표시됩니다.</p>
    <template v-else>
      <div class="audit-strip">
        <div><span>누적 추천 요청</span><strong>{{ count(recommendations.total) }}</strong></div>
        <div><span>지난 7일 요청</span><strong>{{ count(recommendations.recent_7d) }}</strong></div>
        <div><span>최근 요청 평균 예산</span><strong>{{ count(recommendations.avg_budget_krw, '원') }}</strong></div>
      </div>
      <p class="aggregation-note">평균 예산은 최근 최대 300건 중 예산이 입력된 요청을 기준으로 계산합니다.</p>
      <section class="audit-breakdown" aria-labelledby="audit-results">
        <div class="section-intro">
          <h2 id="audit-results">결과별 집계</h2>
          <p>위 건수는 누적 집계입니다. 결과를 선택하면 아래 최근 최대 8건에서 같은 상태를 확인합니다.</p>
        </div>
        <div class="audit-results">
          <button
            v-for="outcome in outcomeRows"
            :key="outcome.key"
            type="button"
            :data-tone="outcome.tone"
            :aria-pressed="status === outcome.key"
            @click="toggleOutcome(outcome.key)"
          >
            <span>{{ outcome.label }}</span>
            <strong>{{ count(outcome.value) }}</strong>
          </button>
        </div>
        <p v-if="recommendations.total > reportedTotal" class="aggregation-note">
          그 외 상태 {{ count(recommendations.total - reportedTotal) }}
        </p>
      </section>
      <section class="latest-runs" aria-labelledby="audit-latest">
        <div class="section-intro">
          <h2 id="audit-latest">최근 처리 기록</h2>
          <button v-if="status" type="button" class="reset-filter" @click="status = ''">전체 보기</button>
        </div>
        <p class="aggregation-note" aria-live="polite">최근 최대 8건 중 {{ status ? statusLabel(status) : '전체' }} {{ recentRuns.length }}건</p>
        <p v-if="!recentRuns.length" class="empty-state">조건에 맞는 최근 기록이 없습니다.</p>
        <ul v-else>
          <li v-for="run in recentRuns" :key="run.id">
            <span class="result-status" :data-tone="outcomes.find(item => item.key === run.status)?.tone">{{ statusLabel(run.status) }}</span>
            <span class="run-budget">예산 {{ run.budget_krw == null ? '미입력' : count(run.budget_krw, '원') }}</span>
            <time>{{ dateTime(run.created_at) }}</time>
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'

const props = defineProps({
  section: { type: String, required: true },
  overview: { type: Object, default: null },
  summary: { type: Object, default: null },
  initialOutcome: { type: String, default: '' },
})
const emit = defineEmits(['open'])

const outcomes = [
  { key: 'recommend', label: '추천 제공', tone: 'good' },
  { key: 'keep', label: '현재 기기 유지', tone: 'neutral' },
  { key: 'defer', label: '교체 보류', tone: 'neutral' },
  { key: 'no_match', label: '조건에 맞는 기기 없음', tone: 'attention' },
  { key: 'clarify', label: '추가 질문 필요', tone: 'attention' },
  { key: 'failed', label: '처리 실패', tone: 'critical' },
]
const recommendations = computed(() => props.overview?.recommendations)
const status = ref(props.initialOutcome)
const outcomeRows = computed(() => outcomes.map(item => ({
  ...item,
  value: recommendations.value?.by_status?.[item.key],
})))
const reportedTotal = computed(() => outcomeRows.value.reduce((total, item) => total + (item.value ?? 0), 0))
const recentRuns = computed(() => {
  const runs = recommendations.value?.recent || []
  return status.value ? runs.filter(run => run.status === status.value) : runs
})
const tasks = computed(() => [
  {
    label: '검토 대기 후보', note: '관리자가 아직 검수하지 않은 후보', count: props.summary?.by_admin_status?.pending,
    destination: 'moderation', filter: { admin_status: 'pending' },
  },
  {
    label: '자료 보완 필요', note: '추가 근거가 필요한 보고서 항목', count: props.summary?.by_verification_status?.REVIEW_REQUIRED,
    destination: 'moderation', filter: { verification_status: 'REVIEW_REQUIRED' },
  },
  {
    label: '조건에 맞는 기기 없음', note: '조건을 충족하는 후보를 반환하지 못한 누적 요청', count: recommendations.value?.by_status?.no_match,
    destination: 'analytics', outcome: 'no_match',
  },
])

const numbers = new Intl.NumberFormat('ko-KR')
const dates = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })
function count(value, unit = '건') {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return numbers.format(value) + unit
}
function dateTime(value) {
  const stamp = Date.parse(value)
  return Number.isFinite(stamp) ? dates.format(stamp) : '시각 미확인'
}
function statusLabel(key) {
  return outcomes.find(item => item.key === key)?.label || '그 외 상태'
}
function toggleOutcome(key) {
  status.value = status.value === key ? '' : key
}
</script>

<style scoped>
.operations-home { display:grid; grid-template-columns:minmax(0,1.65fr) minmax(0,1fr); gap:20px; align-items:start; }
.operations-queue,.operations-context>section,.audit-breakdown,.latest-runs,.audit-strip {
  border:1px solid var(--divider,var(--line));
  border-radius:14px;
  background:var(--card);
}
.operations-queue,.operations-context>section,.audit-breakdown,.latest-runs { padding:clamp(14px,2vw,24px); }
.operations-context { display:grid; gap:14px; }
.section-intro { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:5px 14px; }
.section-intro h2,.operations-context h2 { font-size:18px; }
.section-intro p,.task-result span,.operations-queue small,.service-totals dt,.aggregation-note,.run-budget,.latest-runs time {
  color:var(--mute,var(--muted)); font-size:13px;
}
.operations-queue ul,.latest-runs ul { list-style:none; padding:0; margin:14px 0 0; }
.operations-queue li,.latest-runs li { border-top:1px solid var(--divider,var(--line)); }
.operations-queue button,.work-links button { display:flex; width:100%; justify-content:space-between; align-items:center; gap:12px; text-align:start; padding:14px 0; }
.operations-queue button:hover,.work-links button:hover,.reset-filter { color:var(--acc,var(--blue)); }
.operations-queue button strong,.operations-queue button small { display:block; }
.operations-queue button strong { font-size:15px; }
.operations-queue button small { margin-top:4px; }
.task-result { display:flex; align-items:center; gap:10px; white-space:nowrap; font-variant-numeric:tabular-nums; }
.task-result b { font-size:20px; }
.work-links button { border-bottom:1px solid var(--divider,var(--line)); font-size:14px; }
.work-links button:last-child { border-bottom:none; padding-bottom:0; }
.service-totals dl { display:grid; gap:10px; margin-top:15px; }
.service-totals dl>div { display:flex; justify-content:space-between; gap:8px; align-items:center; }
.service-totals dd { font-weight:700; }
.recommend-audit { display:grid; gap:16px; }
.audit-strip { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); padding:6px 0; }
.audit-strip>div { min-width:0; padding:12px clamp(10px,1.8vw,24px); }
.audit-strip>div+div { border-inline-start:1px solid var(--divider,var(--line)); }
.audit-strip span,.audit-strip strong { display:block; }
.audit-strip span { font-size:12px; color:var(--mute,var(--muted)); }
.audit-strip strong { margin-top:5px; font-size:clamp(15px,2vw,26px); overflow-wrap:anywhere; }
.audit-results { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-top:14px; }
.audit-results button { padding:12px 10px; min-width:0; border:1px solid var(--divider,var(--line)); border-radius:9px; text-align:start; }
.audit-results button[aria-pressed="true"] { border-color:var(--acc,var(--blue)); background:color-mix(in srgb,var(--acc) 12%,transparent); }
.audit-results button:hover { border-color:var(--acc,var(--blue)); }
.audit-results button span,.audit-results button strong { display:block; font-size:13px; }
.audit-results button strong { margin-top:3px; font-size:19px; }
.result-status { justify-self:start; padding:4px 8px; border-radius:6px; font-weight:650; font-size:12px; }
[data-tone="good"] { background:color-mix(in srgb,#1fc59d 12%,transparent); }
[data-tone="attention"] { background:color-mix(in srgb,#edac28 13%,transparent); }
[data-tone="critical"] { background:color-mix(in srgb,#fd6674 12%,transparent); }
.latest-runs li { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) auto; gap:7px 14px; align-items:center; padding:10px 0; }
.aggregation-note { margin-top:5px; }
.empty-state { color:var(--mute,var(--muted)); font-size:13px; padding:14px 0; }
.reset-filter { font-size:13px; text-decoration:underline; }
@media (max-width:1000px) { .operations-home { grid-template-columns:1fr; } }
@media (max-width:600px) {
  .audit-results { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .latest-runs li { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .latest-runs time { grid-column:1 / -1; }
}
</style>
