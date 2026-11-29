'use strict';

function alternativeHard(hard, env = process.env) {
  const extra = env.RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW;
  if (hard?.budget_unlimited || typeof extra !== 'string' || !/^[1-9][0-9]*$/.test(extra)) return null;
  const delta = Number(extra);
  if (Number.isSafeInteger(hard?.budget_max_krw) && hard.budget_max_krw > 0) {
    const ceiling = hard.budget_max_krw + delta;
    if (!Number.isSafeInteger(ceiling)) return null;
    return { ...hard, budget_max_krw: ceiling };
  }
  if (Number.isSafeInteger(hard?.budget_min_krw) && hard.budget_min_krw > 1) {
    return { ...hard, budget_min_krw: Math.max(1, hard.budget_min_krw - delta) };
  }
  return null;
}

async function build({ candidates, conditions, profile, hard, rank, explain, verify, priceOf }) {
  if (!hard || !candidates?.length) return {};
  const budget = conditions.hard.budget_max_krw;
  const minBudget = conditions.hard.budget_min_krw;
  const isLowerBoundOnly = !(Number.isSafeInteger(budget) && budget > 0) && Number.isSafeInteger(minBudget) && minBudget > 0;
  const eligible = candidates.filter(candidate => {
    const price = priceOf(candidate);
    if (!Number.isSafeInteger(price) || candidate.price?.development_only || candidate.price?.price_source === 'official_launch') {
      return false;
    }
    if (isLowerBoundOnly) {
      return price < minBudget && price >= hard.budget_min_krw;
    }
    return price > budget && price <= hard.budget_max_krw;
  });
  if (!eligible.length) return {};

  // The configured ceiling bounds selection. Ranking uses the existing no-ceiling price policy
  // so the explanation cannot claim headroom against the user's original budget.
  const purchaseConditions = {
    ...conditions,
    hard: isLowerBoundOnly
      ? { ...hard, budget_min_krw: null }
      : { ...hard, budget_max_krw: null, budget_unlimited: true }
  };
  const ranking = rank({ candidates: eligible, profile, purchaseConditions });
  if (!ranking.top_candidates.length || !await verify(ranking.top_candidates.map(entry => entry.candidate), hard)) return {};
  const explanation = explain(ranking, { profile_snapshot: profile, purchase_conditions: purchaseConditions });
  return {
    budget_alternatives: ranking.top_candidates.map(({ candidate }, index) => {
      const price = priceOf(candidate);
      const overBudget = isLowerBoundOnly ? 0 : price - budget;
      const underBudget = isLowerBoundOnly ? minBudget - price : 0;
      const { pros, cons } = explanation.items[index];
      const specHighlights = [];
      if (candidate.ram_gb) specHighlights.push(`RAM ${candidate.ram_gb}GB`);
      if (candidate.storage_gb) specHighlights.push(`저장 용량 ${candidate.storage_gb}GB`);
      if (candidate.refresh_hz && candidate.refresh_hz >= 120) specHighlights.push(`${candidate.refresh_hz}Hz 고주사율`);
      const valueHighlight = isLowerBoundOnly
        ? `최소 예산 기준보다 ${underBudget.toLocaleString('ko-KR')}원 낮은 구간 대안 모델`
        : specHighlights.length
          ? `예산을 ${overBudget.toLocaleString('ko-KR')}원 추가하면 ${specHighlights.join(' · ')} 사양 구성 선택 가능`
          : `예산 대비 ${overBudget.toLocaleString('ko-KR')}원 초과 구간 대안 모델`;
      const enrichedPros = [valueHighlight, ...pros].slice(0, 4);
      return {
        model_name: candidate.model_name,
        model_id: String(candidate.model_id ?? candidate.smartphone_id),
        sku_id: String(candidate.sku_id ?? candidate.variant_id),
        storage_gb: candidate.storage_gb ?? null,
        ram_gb: candidate.ram_gb ?? null,
        budget_krw: isLowerBoundOnly ? minBudget : budget,
        price_krw: price,
        over_budget_krw: overBudget,
        ...(isLowerBoundOnly ? { under_budget_krw: underBudget } : {}),
        price_source: candidate.price.price_source ?? null,
        pros: enrichedPros,
        cons: [
          isLowerBoundOnly
            ? `요청한 최소 예산(${minBudget.toLocaleString('ko-KR')}원)보다 ${underBudget.toLocaleString('ko-KR')}원 낮습니다.`
            : `요청한 예산을 ${overBudget.toLocaleString('ko-KR')}원 초과합니다.`,
          ...cons
        ]
      };
    })
  };
}

module.exports = { alternativeHard, build };
