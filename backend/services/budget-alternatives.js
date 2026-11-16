'use strict';

function alternativeHard(hard, env = process.env) {
  const extra = env.RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW;
  if (!Number.isSafeInteger(hard?.budget_max_krw) || hard.budget_max_krw <= 0 || hard.budget_unlimited ||
      typeof extra !== 'string' || !/^[1-9][0-9]*$/.test(extra)) return null;
  const ceiling = hard.budget_max_krw + Number(extra);
  if (!Number.isSafeInteger(ceiling)) return null;
  return { ...hard, budget_max_krw: ceiling };
}

async function build({ candidates, conditions, profile, hard, rank, explain, verify, priceOf }) {
  if (!hard || !candidates?.length) return {};
  const budget = conditions.hard.budget_max_krw;
  const eligible = candidates.filter(candidate => {
    const price = priceOf(candidate);
    return Number.isSafeInteger(price) && price > budget && price <= hard.budget_max_krw &&
      !candidate.price?.development_only && candidate.price?.price_source !== 'official_launch';
  });
  if (!eligible.length) return {};

  // The configured ceiling bounds selection. Ranking uses the existing no-ceiling price policy
  // so the explanation cannot claim headroom against the user's original budget.
  const purchaseConditions = { ...conditions, hard: { ...hard, budget_max_krw: null, budget_unlimited: true } };
  const ranking = rank({ candidates: eligible, profile, purchaseConditions });
  if (!ranking.top_candidates.length || !await verify(ranking.top_candidates.map(entry => entry.candidate), hard)) return {};
  const explanation = explain(ranking, { profile_snapshot: profile, purchase_conditions: purchaseConditions });
  return {
    budget_alternatives: ranking.top_candidates.map(({ candidate }, index) => {
      const price = priceOf(candidate);
      const { pros, cons } = explanation.items[index];
      return {
        model_name: candidate.model_name,
        model_id: String(candidate.model_id ?? candidate.smartphone_id),
        sku_id: String(candidate.sku_id ?? candidate.variant_id),
        storage_gb: candidate.storage_gb ?? null,
        ram_gb: candidate.ram_gb ?? null,
        budget_krw: budget,
        price_krw: price,
        over_budget_krw: price - budget,
        price_source: candidate.price.price_source ?? null,
        pros,
        cons: ['요청한 예산을 초과합니다.', ...cons]
      };
    })
  };
}

module.exports = { alternativeHard, build };
