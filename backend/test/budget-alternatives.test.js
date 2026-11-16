'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { alternativeHard, build } = require('../services/budget-alternatives');

const original = { budget_max_krw: 100000, allowed_brands: ['sony'], require_anc: true };
const env = { RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW: '20000' };

test('overrun policy requires an explicit safe positive amount and preserves other hard conditions', () => {
  assert.deepEqual(alternativeHard(original, env), { ...original, budget_max_krw: 120000 });
  for (const value of [undefined, '0', '1.5', '-20', '50000000000000000000']) {
    assert.equal(alternativeHard(original, { RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW: value }), null);
  }
  assert.equal(alternativeHard({ ...original, budget_unlimited: true }, env), null);
  assert.equal(original.budget_max_krw, 100000);
});

test('separate alternatives exclude unknown and development prices, preserve requirements and omit ranking internals', async () => {
  const candidate = (sku_id, amount_krw, extra = {}) => ({
    sku_id, model_id: sku_id, model_name: 'Fixture', price: { amount_krw, price_source: 'danawa_reference', ...extra }
  });
  const eligible = candidate('1', 120000);
  const args = {
    candidates: [eligible, candidate('2', 120001), candidate('3', 100000), candidate('4', null),
      candidate('5', 110000, { development_only: true }),
      candidate('6', 110000, { price_source: 'official_launch' })],
    conditions: { hard: original }, hard: alternativeHard(original, env),
    rank({ candidates, purchaseConditions }) {
      assert.deepEqual(candidates, [eligible]);
      assert.deepEqual(purchaseConditions.hard.allowed_brands, ['sony']);
      assert.equal(purchaseConditions.hard.require_anc, true);
      return { top_candidates: [{ candidate: eligible, _internal_score: 0.8 }] };
    },
    verify: async (candidates, hard) => {
      assert.deepEqual(candidates, [eligible]);
      assert.equal(hard.budget_max_krw, 120000);
      return true;
    },
    explain: () => ({ items: [{ pros: ['ANC 지원'], cons: [] }] }),
    priceOf: c => c.price.amount_krw
  };
  const response = await build(args);
  assert.equal(response.budget_alternatives[0].over_budget_krw, 20000);
  assert.ok(!JSON.stringify(response).includes('score'));
  assert.deepEqual(await build({ ...args, verify: async () => false }), {});
  assert.deepEqual(await build({ ...args, hard: null }), {});
});
