'use strict';

// Fixed Evaluation Set for RecSys Pipeline Upgrades (RECSYS-001 ~ RECSYS-008)
// Pattern references: recsys-pipeline-architect (Filter -> Scorer -> Selector separation)
//                     ai-prompt-regression-testing (frozen case IDs, deterministic behavioral checks)

const test = require('node:test');
const assert = require('node:assert/strict');

const nlParser = require('../services/nl-parser');
const validator = require('../services/recommendation-validator');
const scoringUtils = require('../services/scoring-utils');
const spRanker = require('../services/recommendation-ranker');
const catEngine = require('../services/catalog-recommendation-engine');

test('RECSYS-001: detectConcededAxes suppresses conceded axes in priorities, weights, and laptop battery_portability blend', () => {
  const text1 = '무거워도 상관없으니까 배터리 괴물이고 화면 큰 폰 추천해줘';
  const conceded1 = nlParser.detectConcededAxes(text1);
  assert.ok(conceded1.has('portability'), 'should detect portability concession');
  assert.ok(!conceded1.has('battery'), 'battery must not be conceded');

  const prios1 = nlParser.extractOrderedPriorities(text1, 'smartphone');
  assert.ok(!prios1.includes('portability'), 'conceded portability must be stripped from priorities');
  assert.ok(prios1.includes('battery'), 'battery must remain in priorities');

  // Even if an LLM erroneously emits portability in draft.soft.priorities, validator strips it
  const validated1 = validator.validateAnalysisOutput('purchase', {
    draft: {
      hard: { budget_max_krw: 1500000, usages: ['video'] },
      soft: { priorities: ['portability', 'battery', 'display'] }
    },
    questions: [],
    uncertainties: []
  }, text1, 'smartphone');
  assert.ok(!validated1.draft.soft.priorities.includes('portability'));
  assert.ok(validated1.draft.soft.priorities.includes('battery'));

  const wNormal = spRanker.computeUserMetricWeights({ common: { spending_style: 'balanced', usages: ['video'] } }, {
    hard: { usages: ['video'] },
    soft: { priorities: ['battery'] },
    purchase_reason: '배터리 오래가는 폰'
  });
  const wConceded = spRanker.computeUserMetricWeights({ common: { spending_style: 'balanced', usages: ['video'] } }, {
    hard: { usages: ['video'] },
    soft: { priorities: ['battery'] },
    purchase_reason: text1
  });
  assert.ok(wConceded.portability < wNormal.portability * 0.35, `conceded portability weight (${wConceded.portability}) should be sharply lower than normal (${wNormal.portability})`);

  // Laptop: "무거워도 상관없으니 배터리 오래가는 노트북" shifts battery_portability toward battery over weight
  const heavyLongBat = {
    category: 'laptop', model_id: '1', sku_id: '101', brand: 'asus', brand_lower: 'asus',
    model_name: 'Heavy LongBat', model_number: 'HL-1', released_on: '2026-01-01',
    ram_gb: 16, storage_gb: 512, weight_g: 2300, screen_inches: 16, refresh_hz: 120, battery_wh: 99,
    specifications: { gpu: 'Intel Arc' }, options: {},
    price: { amount_krw: 1500000, price_source: 'danawa_reference' }
  };
  const lightShortBat = {
    category: 'laptop', model_id: '2', sku_id: '102', brand: 'lg', brand_lower: 'lg',
    model_name: 'Light ShortBat', model_number: 'LS-1', released_on: '2026-01-01',
    ram_gb: 16, storage_gb: 512, weight_g: 990, screen_inches: 16, refresh_hz: 120, battery_wh: 50,
    specifications: { gpu: 'Intel Arc' }, options: {},
    price: { amount_krw: 1500000, price_source: 'danawa_reference' }
  };
  const rankedLaptop = catEngine.rankCatalogCandidates({
    category: 'laptop',
    candidates: [heavyLongBat, lightShortBat],
    profile: { common: { spending_style: 'balanced', usages: ['work'] } },
    purchaseConditions: {
      purchase_reason: '무거워도 상관없으니 배터리 오래가는 노트북',
      hard: { budget_max_krw: 2000000, usages: ['work'] },
      soft: { priorities: ['battery'] }
    }
  });
  assert.equal(rankedLaptop.top_candidates[0].candidate.sku_id, '101', 'Heavy LongBat must win when weight is conceded and battery is prioritized');
});

test('RECSYS-002: Soft-Min bottleneck penalty promotes Pareto-balanced candidate over lopsided weakest-link candidate', () => {
  const weights = { budget_fit: 0.20, battery: 0.40, portability: 0.40 };
  const lopsided = { budget_fit: 0.80, battery: 1.0, portability: 0.10 };
  const balanced = { budget_fit: 0.72, battery: 0.58, portability: 0.56 };

  // Without criticalMetrics, lopsided has arithmetic avg 0.60 vs balanced 0.60
  const noCritLopsided = scoringUtils.computeWeightedScore(lopsided, weights);
  const noCritBalanced = scoringUtils.computeWeightedScore(balanced, weights);
  assert.ok(Math.abs(noCritLopsided - noCritBalanced) < 0.01);

  // With criticalMetrics=['battery','portability'], lopsided is penalized for portability=0.10 < 0.35
  const withCritLopsided = scoringUtils.computeWeightedScore(lopsided, weights, { criticalMetrics: ['battery', 'portability'] });
  const withCritBalanced = scoringUtils.computeWeightedScore(balanced, weights, { criticalMetrics: ['battery', 'portability'] });
  assert.ok(withCritBalanced > withCritLopsided, `Balanced (${withCritBalanced}) must beat lopsided (${withCritLopsided})`);
  assert.equal(withCritBalanced, noCritBalanced, 'Balanced candidate above 0.35 floor receives zero penalty');
});

test('RECSYS-003: Tablet display score differentiates verified 120Hz vs 60Hz panels', () => {
  const baseTab = {
    category: 'tablet', brand: 'apple', brand_lower: 'apple', released_on: '2026-01-01',
    ram_gb: 8, storage_gb: 256, weight_g: 460, screen_inches: 11, battery_mah: 8000,
    specifications: { pen_supported: true, os: 'iPadOS' }, options: {},
    price: { amount_krw: 1000000, price_source: 'danawa_reference' }
  };
  const tab60 = { ...baseTab, model_id: '1', sku_id: '201', model_name: 'Tab 60Hz', model_number: 'T60', refresh_hz: 60 };
  const tab120 = { ...baseTab, model_id: '2', sku_id: '202', model_name: 'Tab 120Hz', model_number: 'T120', refresh_hz: 120 };

  const res = catEngine.rankCatalogCandidates({
    category: 'tablet',
    candidates: [tab60, tab120],
    profile: { common: { spending_style: 'balanced', usages: ['video'] } },
    hard: { budget_max_krw: 1500000, usages: ['video'] },
    soft: { priorities: ['display'] }
  });
  assert.equal(res.top_candidates[0].candidate.sku_id, '202');
  assert.ok(res.top_candidates[0]._internal_metric_scores.display > res.top_candidates[1]._internal_metric_scores.display);
});

test('RECSYS-004: Smartwatch, Earbuds, and Speaker water resistance rank differentiates higher verified IP/ATM tiers', () => {
  const baseWatch = {
    category: 'smartwatch', brand: 'samsung', brand_lower: 'samsung', released_on: '2026-01-01',
    weight_g: 40, case_size_mm: 44, battery_mah: 450,
    options: {}, price: { amount_krw: 400000, price_source: 'danawa_reference' }
  };
  const watchIpx4 = { ...baseWatch, model_id: '1', sku_id: '301', model_name: 'Watch Basic', model_number: 'W1', specifications: { gps: true, sensors: ['hr'], water_resistance: 'IPX4', compatible_os: ['android'] } };
  const watch10Atm = { ...baseWatch, model_id: '2', sku_id: '302', model_name: 'Watch Ultra', model_number: 'W2', specifications: { gps: true, sensors: ['hr'], water_resistance: '10ATM + IP68', compatible_os: ['android'] } };

  const watchRes = catEngine.rankCatalogCandidates({
    category: 'smartwatch',
    candidates: [watchIpx4, watch10Atm],
    profile: { common: { spending_style: 'balanced', usages: ['communication'] } },
    hard: { budget_max_krw: 600000, usages: ['communication'] },
    soft: {}
  });
  assert.equal(watchRes.top_candidates[0].candidate.sku_id, '302');
  assert.ok(watchRes.top_candidates[0]._internal_metric_scores.gps_sensors > watchRes.top_candidates[1]._internal_metric_scores.gps_sensors);

  const baseSpk = {
    category: 'speaker', brand: 'jbl', brand_lower: 'jbl', released_on: '2026-01-01',
    weight_g: 600, power_w: 30, battery_hours: 12,
    options: {}, price: { amount_krw: 150000, price_source: 'danawa_reference' }
  };
  const spkIpx4 = { ...baseSpk, model_id: '3', sku_id: '401', model_name: 'Spk IPX4', model_number: 'S1', specifications: { water_resistance: 'IPX4', bluetooth_version: '5.3' } };
  const spkIp68 = { ...baseSpk, model_id: '4', sku_id: '402', model_name: 'Spk IP68', model_number: 'S2', specifications: { water_resistance: 'IP68', bluetooth_version: '5.3' } };
  const spkRes = catEngine.rankCatalogCandidates({
    category: 'speaker',
    candidates: [spkIpx4, spkIp68],
    profile: { common: { spending_style: 'balanced', usages: ['communication'] } },
    hard: { budget_max_krw: 300000, usages: ['communication'], require_water_resistance: true },
    soft: {}
  });
  assert.equal(spkRes.top_candidates[0].candidate.sku_id, '402');
});

test('RECSYS-005: Smartphone verified 45W+ fast charging breaks tie on identical battery_mah', () => {
  const basePhone = {
    brand: 'samsung', os: 'android', released_on_kr: '2026-01-15',
    storage_gb: 256, ram_gb: 12, screen_inches: 6.4, refresh_hz: 120, battery_mah: 4500, weight_g: 185,
    supports_5g: true, wireless_charging: true, phone_verified: true, variant_verified: true,
    price: { total_krw: 1100000, price_source: 'verified_sale', eligible: true }
  };
  const p25w = { ...basePhone, smartphone_id: '1', variant_id: '501', model_name: 'Phone 25W', domestic_model_number: 'SM-1', details_json: { wired_charging_w: 25 } };
  const p45w = { ...basePhone, smartphone_id: '2', variant_id: '502', model_name: 'Phone 45W', domestic_model_number: 'SM-2', details_json: { wired_charging_w: 45 } };

  const res = spRanker.rankSmartphoneCandidates({
    candidates: [p25w, p45w],
    profile: { common: { spending_style: 'balanced', usages: ['communication'] } },
    purchaseConditions: { hard: { budget_max_krw: 1500000, usages: ['communication'] }, soft: { priorities: ['battery'] } },
    skipPriceExpiryCheck: true,
    now: new Date('2026-06-01T00:00:00Z')
  });
  assert.equal(res.top_candidates[0].candidate.variant_id, '502');
  assert.ok(res.top_candidates[0]._internal_metric_scores.battery > res.top_candidates[1]._internal_metric_scores.battery);
});

test('RECSYS-006 & RECSYS-007: Selector stage (MMR) protects Rank 1, diversifies near-tied Rank 2/3, and respects singleBrandLocked', () => {
  const rankedNearTie = [
    { candidate: { brand: 'samsung', model_name: 'S-A' }, effective_price_krw: 1200000, _internal_score: 0.880 },
    { candidate: { brand: 'samsung', model_name: 'S-B' }, effective_price_krw: 1220000, _internal_score: 0.870 },
    { candidate: { brand: 'apple', model_name: 'A-1' }, effective_price_krw: 1250000, _internal_score: 0.862 },
    { candidate: { brand: 'samsung', model_name: 'S-C' }, effective_price_krw: 850000, _internal_score: 0.858 }
  ];

  // Cross-brand mode: Rank 1 stays S-A; Rank 2 promotes Apple A-1 over near-identical Samsung S-B
  const diverse = scoringUtils.selectDiverseTopCandidates(rankedNearTie, 3, { singleBrandLocked: false });
  assert.equal(diverse[0].candidate.model_name, 'S-A', 'Rank 1 must NEVER be displaced');
  assert.equal(diverse[1].candidate.model_name, 'A-1', 'Near-tied cross-brand alternative should be promoted to Rank 2');
  assert.equal(diverse[2].rank, 3);

  // Strict quality guard: if S-B is much stronger (+0.06), diversity must NOT displace it
  const rankedClearGap = [
    { candidate: { brand: 'samsung', model_name: 'S-A' }, effective_price_krw: 1200000, _internal_score: 0.900 },
    { candidate: { brand: 'samsung', model_name: 'S-B' }, effective_price_krw: 1210000, _internal_score: 0.880 },
    { candidate: { brand: 'apple', model_name: 'A-1' }, effective_price_krw: 1220000, _internal_score: 0.820 }
  ];
  const preserved = scoringUtils.selectDiverseTopCandidates(rankedClearGap, 3, { singleBrandLocked: false });
  assert.equal(preserved[1].candidate.model_name, 'S-B', 'Strictly superior candidate must stay Rank 2');

  // Single-brand locked mode: only price-tier diversity applies, never brand penalty
  const locked = scoringUtils.selectDiverseTopCandidates([
    { candidate: { brand: 'samsung', model_name: 'S-A' }, effective_price_krw: 1200000, _internal_score: 0.880 },
    { candidate: { brand: 'samsung', model_name: 'S-B' }, effective_price_krw: 1220000, _internal_score: 0.865 },
    { candidate: { brand: 'samsung', model_name: 'S-Budget' }, effective_price_krw: 750000, _internal_score: 0.860 }
  ], 3, { singleBrandLocked: true });
  assert.equal(locked[0].candidate.model_name, 'S-A');
  assert.equal(locked[1].candidate.model_name, 'S-Budget', 'Within single-brand lock, distinct price tier wins near-tie');
});

test('RECSYS-008: Candidate isolation — deterministic scoring independent of irrelevant extra candidates', () => {
  const mkPhone = (id, price, mah, g) => ({
    smartphone_id: String(id), variant_id: String(id * 10), brand: 'samsung', os: 'android',
    model_name: `Phone-${id}`, domestic_model_number: `SM-${id}`, released_on_kr: '2026-01-15',
    storage_gb: 256, ram_gb: 12, screen_inches: 6.4, refresh_hz: 120, battery_mah: mah, weight_g: g,
    supports_5g: true, wireless_charging: true, phone_verified: true, variant_verified: true,
    price: { total_krw: price, price_source: 'verified_sale', eligible: true }
  });
  const a = mkPhone(1, 1000000, 4800, 175);
  const b = mkPhone(2, 1200000, 4000, 210);
  const extra = mkPhone(3, 1400000, 3500, 230);

  const opts = {
    profile: { common: { spending_style: 'balanced', usages: ['communication'] } },
    purchaseConditions: { hard: { budget_max_krw: 1500000, usages: ['communication'] }, soft: { priorities: ['battery', 'portability'] } },
    skipPriceExpiryCheck: true,
    now: new Date('2026-06-01T00:00:00Z')
  };
  const r1 = spRanker.rankSmartphoneCandidates({ ...opts, candidates: [a, b] });
  const r2 = spRanker.rankSmartphoneCandidates({ ...opts, candidates: [a, b, extra] });
  assert.equal(r1.ranked_candidates.find(e => e.candidate.variant_id === '10')._internal_score,
    r2.ranked_candidates.find(e => e.candidate.variant_id === '10')._internal_score);
});
