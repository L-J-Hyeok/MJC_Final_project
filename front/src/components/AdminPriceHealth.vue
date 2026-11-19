<template>
  <v-card class="member-card price-health">
    <header class="price-health-header">
      <div>
        <h2>제품군별 가격 수집 상태</h2>
        <p>가장 최근에 저장된 관측 시각을 기준으로 확인합니다.</p>
      </div>
      <label>표시
        <select v-model="filter">
          <option value="all">전체 제품군</option>
          <option value="attention">확인 필요</option>
        </select>
      </label>
    </header>
    <p v-if="!rows.length" role="status">가격 수집 지표가 아직 없습니다.</p>
    <p v-else-if="!visibleRows.length" role="status">확인이 필요한 제품군이 없습니다.</p>
    <div v-else class="price-health-table">
      <table aria-label="제품군별 가격 수집 상태">
        <thead><tr><th scope="col">제품군</th><th scope="col">관측치</th><th scope="col">마지막 관측 · KST</th><th scope="col">상태</th></tr></thead>
        <tbody>
          <tr v-for="row in visibleRows" :key="row.code">
            <th scope="row">{{ row.label }}</th>
            <td>{{ numberFormat.format(row.price_points) }}건</td>
            <td>{{ row.observedAt }}</td>
            <td><span class="price-health-badge" :class="{ 'needs-attention': row.needsAttention }">{{ row.status }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </v-card>
</template>

<script setup>
import { computed, ref } from 'vue';

const props = defineProps({
  categories: { type: Array, default: () => [] },
  generatedAt: { type: String, default: '' },
});
const filter = ref('all');
const weekMs = 7 * 24 * 60 * 60 * 1000;
const numberFormat = new Intl.NumberFormat('ko-KR');
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short',
});

const rows = computed(() => {
  const generated = Date.parse(props.generatedAt);
  return props.categories.map(category => {
    const observed = Date.parse(category.latest_observed_at);
    const hasDate = Number.isFinite(observed);
    const stale = hasDate && generated - observed >= weekMs;
    let status;
    if (!hasDate) {
      status = category.price_points ? '시각 미확인' : category.models ? '관측치 없음' : '집계 대상 없음';
    } else {
      status = stale ? '7일 이상 경과' : '최근 7일 내';
    }
    return {
      ...category,
      status,
      observedAt: hasDate ? dateFormat.format(observed) : '—',
      needsAttention: category.models > 0 && (!hasDate || stale),
    };
  });
});
const visibleRows = computed(() => filter.value === 'attention' ? rows.value.filter(row => row.needsAttention) : rows.value);
</script>

<style scoped>
.price-health { color:var(--text); background:var(--panel); }
.price-health-header { display:flex; justify-content:space-between; align-items:center; gap:16px; flex-wrap:wrap; margin-bottom:20px; }
.price-health-header h2 { margin-bottom:4px; }
.price-health p { color:var(--mute); font-size:13px; }
.price-health select { margin-left:8px; padding:8px 12px; border:1px solid var(--divider); border-radius:8px; color:var(--text); background:var(--panel); }
.price-health option { color:var(--text); background:var(--panel); }
.price-health-table { overflow-x:auto; }
.price-health table { width:100%; min-width:575px; border-collapse:collapse; text-align:left; font-size:13px; }
.price-health th,.price-health td { padding:12px 10px; border-bottom:1px solid var(--divider); }
.price-health td:nth-child(2) { font-variant-numeric:tabular-nums; }
.price-health-badge { display:inline-block; padding:4px 9px; border-radius:20px; background:var(--bg); white-space:nowrap; }
.price-health-badge.needs-attention { background:#ffb54725; color:var(--admin-warning,#8c4800); }
:global([data-home-theme="dark"]) .needs-attention { --admin-warning:#ffd18b; }
</style>
