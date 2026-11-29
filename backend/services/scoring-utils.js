'use strict';

// 추천·업그레이드·PC-FIT 엔진 공용 순수 수치·객체·가중치 정규화 유틸리티

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeWeights(weights) {
  let sum = 0;
  for (const key of Object.keys(weights)) {
    weights[key] = Math.max(0, weights[key]);
    sum += weights[key];
  }
  if (sum > 0) {
    for (const key of Object.keys(weights)) {
      weights[key] = Number((weights[key] / sum).toFixed(6));
    }
  }
  return weights;
}

function computeWeightedScore(metricScores, weights, {
  coverageFloor = 0.75,
  criticalMetrics = [],
  weakestLinkThreshold = 0.35,
  weakestLinkMaxPenalty = 0.18
} = {}) {
  let weightedSum = 0;
  let availableWeightSum = 0;
  let objectiveWeightSum = 0;

  for (const [metric, weight] of Object.entries(weights)) {
    if (!weight || weight <= 0) continue;
    const val = metricScores[metric];
    if (metric !== 'feature_preference') objectiveWeightSum += weight;
    if (val === null || val === undefined || !Number.isFinite(val)) continue;
    if (metric === 'feature_preference') objectiveWeightSum += weight;
    availableWeightSum += weight;
    weightedSum += weight * val;
  }

  if (availableWeightSum <= 0) return 0;
  const rawAvg = weightedSum / availableWeightSum;
  const coverageRatio = objectiveWeightSum > 0 ? Math.min(1, availableWeightSum / objectiveWeightSum) : 1;
  let score = rawAvg * (coverageFloor + (1 - coverageFloor) * coverageRatio);

  // Soft-Min Weakest-Link Penalty: 사용자가 2개 이상의 핵심 우선순위를 동시 지정했을 때
  // 한 축이 극단적으로 낮아 평균에 묻히는 비균형 후보를 후보 격리(Candidate Isolation) 방식으로 감점
  if (Array.isArray(criticalMetrics) && criticalMetrics.length >= 2) {
    const critVals = [...new Set(criticalMetrics)]
      .map(m => metricScores[m])
      .filter(v => v !== null && v !== undefined && Number.isFinite(v));
    if (critVals.length >= 2) {
      const minCrit = Math.min(...critVals);
      if (minCrit < weakestLinkThreshold) {
        const slope = weakestLinkThreshold > 0 ? (weakestLinkMaxPenalty / weakestLinkThreshold) * 0.9 : 0.45;
        const penalty = Math.min(weakestLinkMaxPenalty, (weakestLinkThreshold - minCrit) * Math.max(0.45, slope));
        score *= (1 - penalty);
      }
    }
  }

  return Number(score.toFixed(6));
}

function computeBudgetHeadroomRatio(priceKrw, hard = {}, maxObservedPrice = null, {
  spendingStyle = 'balanced',
  valueFocus = null,
  ceilingMultiplier = 1.0,
  emptyRatio = 0.5
} = {}) {
  const minKrw = !hard.budget_unlimited && Number.isFinite(hard.budget_min_krw) && hard.budget_min_krw > 0
    ? hard.budget_min_krw
    : null;
  const maxKrw = !hard.budget_unlimited && Number.isFinite(hard.budget_max_krw) && hard.budget_max_krw > 0
    ? hard.budget_max_krw
    : null;
  const ceiling = maxKrw !== null
    ? maxKrw
    : (maxObservedPrice && maxObservedPrice > 0 ? maxObservedPrice * ceilingMultiplier : priceKrw);
  const headroom = ceiling > 0 ? clamp01((ceiling - priceKrw) / ceiling) : emptyRatio;

  if (minKrw === null || (spendingStyle === 'budget_saver' && !valueFocus)) {
    return headroom;
  }
  if (maxKrw !== null && maxKrw > minKrw) {
    const halfSpan = Math.max(1, (maxKrw - minKrw) / 2);
    const mid = (minKrw + maxKrw) / 2;
    const bandFit = clamp01(1 - 0.30 * (Math.abs(priceKrw - mid) / halfSpan));
    return (spendingStyle === 'value' || valueFocus)
      ? clamp01(0.65 * bandFit + 0.35 * headroom)
      : bandFit;
  }
  const span = Math.max(minKrw, ceiling - minKrw, 1);
  const aboveMin = clamp01((priceKrw - minKrw) / span);
  return clamp01(0.90 - 0.25 * aboveMin);
}

function selectDiverseTopCandidates(dedupedRanked, maxItems = 3, {
  diversityLambda = 0.022,
  singleBrandLocked = false
} = {}) {
  if (!Array.isArray(dedupedRanked) || dedupedRanked.length === 0) return [];
  if (dedupedRanked.length <= 1 || maxItems <= 1) {
    return dedupedRanked.slice(0, maxItems).map((e, i) => ({ ...e, rank: i + 1 }));
  }

  // Rank 1 is ALWAYS the pure highest-scoring candidate (never displaced by diversity)
  const selected = [dedupedRanked[0]];
  const remaining = dedupedRanked.slice(1);

  const brandOf = (entry) => String(entry?.candidate?.brand_lower || entry?.candidate?.brand || '').toLowerCase();
  const priceOf = (entry) => Number(entry?.effective_price_krw || 0);

  while (selected.length < maxItems && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const baseScore = Number(cand._internal_score || 0);
      let maxSim = 0;
      const cBrand = brandOf(cand);
      const cPrice = priceOf(cand);

      for (const picked of selected) {
        const sameBrand = (!singleBrandLocked && cBrand && cBrand === brandOf(picked)) ? 1 : 0;
        const pPrice = priceOf(picked);
        const closePrice = (cPrice > 0 && pPrice > 0)
          ? (Math.abs(cPrice - pPrice) / Math.max(cPrice, pPrice) < 0.12 ? 1 : 0)
          : 0;
        const sim = singleBrandLocked ? closePrice * 0.5 : (0.65 * sameBrand + 0.35 * closePrice);
        if (sim > maxSim) maxSim = sim;
      }

      const mmr = baseScore - diversityLambda * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }

    selected.push(remaining.splice(bestIdx, 1)[0]);
  }

  return selected.map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

const PRIORITY_MODES = Object.freeze(['auto', 'ranked', 'equal']);

// 스마트폰·5개 카탈로그·조립 PC 공용 우선순위 모드 정책(SSOT)
function resolvePriorityPolicy(mode) {
  const normalized = mode === 'ranked' || mode === 'equal' ? mode : 'auto';
  if (normalized === 'ranked') {
    return {
      mode: 'ranked',
      smartphoneBoosts: [0.24, 0.10, 0.04, 0.02, 0.02],
      smartphoneDefaultBoost: 0.02,
      catalogScale: [1.45, 0.70, 0.35, 0.20, 0.15],
      catalogDefaultScale: 0.20,
      pcScale: [1.55, 0.70, 0.35, 0.20, 0.15],
      pcDefaultScale: 0.20,
      weakestLinkThreshold: 0.28,
      weakestLinkMaxPenalty: 0.10
    };
  }
  if (normalized === 'equal') {
    return {
      mode: 'equal',
      smartphoneBoosts: [0.12, 0.12, 0.12, 0.10, 0.10],
      smartphoneDefaultBoost: 0.10,
      catalogScale: [0.85, 0.85, 0.85, 0.85, 0.85],
      catalogDefaultScale: 0.85,
      pcScale: [0.85, 0.85, 0.85, 0.85, 0.85],
      pcDefaultScale: 0.85,
      weakestLinkThreshold: 0.42,
      weakestLinkMaxPenalty: 0.24
    };
  }
  return {
    mode: 'auto',
    smartphoneBoosts: [0.14, 0.09, 0.05],
    smartphoneDefaultBoost: 0.04,
    catalogScale: [1.0, 0.72, 0.48, 0.35, 0.25],
    catalogDefaultScale: 0.25,
    pcScale: [1.0, 0.72, 0.48, 0.35, 0.25],
    pcDefaultScale: 0.25,
    weakestLinkThreshold: 0.35,
    weakestLinkMaxPenalty: 0.18
  };
}

// 탈락 사유 목록을 병목 진단 객체(filter_diagnostics)로 요약(SSOT)
function summarizeExclusionDiagnostics(excludedCandidates = [], totalEvaluated = 0, eligibleCount = 0) {
  const counts = {};
  for (const ex of Array.isArray(excludedCandidates) ? excludedCandidates : []) {
    const code = String(ex?.reason || 'UNKNOWN');
    counts[code] = (counts[code] || 0) + 1;
  }
  const topBottlenecks = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([reason, count]) => ({ reason, count }));
  return {
    total_evaluated: totalEvaluated,
    eligible_count: eligibleCount,
    excluded_count: Array.isArray(excludedCandidates) ? excludedCandidates.length : 0,
    top_bottlenecks: topBottlenecks
  };
}

module.exports = {
  PRIORITY_MODES,
  isPlainObject,
  clamp01,
  toFiniteNumber,
  normalizeWeights,
  computeWeightedScore,
  computeBudgetHeadroomRatio,
  selectDiverseTopCandidates,
  resolvePriorityPolicy,
  summarizeExclusionDiagnostics
};
