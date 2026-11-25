'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const catalogPerf = require('../services/catalog-performance');
const comparison = require('../services/catalog-comparison');
const catalogEngine = require('../services/catalog-recommendation-engine');
const catalogUpgrade = require('../services/catalog-upgrade-advisor');
const { chipsetKey } = require('../services/chipset-performance');

const baseSample = {
  category_code: 'laptop',
  model_id: '10',
  sku_id: '101',
  model_number: '14Z90S-G',
  metric: 'cpu_multi',
  unit: 'score',
  evidence_kind: 'device_measured',
  graphics_api: null,
  method_name: 'Cinebench R24',
  method_version: '2024.1',
  test_conditions: 'AC power, 10min loop',
  device_settings: 'Balanced mode',
  source_name: 'Synthetic Fixture Lab',
  source_url: 'https://example.invalid/laptop-cpu',
  measured_value: 700,
  measured_on: '2025-05-01',
  checked_on: '2025-05-02',
  verification_status: 'verified'
};

test('1. catalog-performance validates inputs, separates protocols by graphics_api/evidence_kind, and gracefully handles missing table', async () => {
  // Invalid inputs rejected
  for (const patch of [
    { category_code: 'smartphone' },
    { evidence_kind: 'chipset_reference', metric: 'sustained' },
    { evidence_kind: 'chipset_reference', metric: 'battery_runtime', unit: 'minutes' },
    { graphics_api: 'opengl' },
    { source_url: 'http://example.invalid/insecure' },
    { measured_value: -5 },
    { unit: 'fps', metric: 'cpu_multi' },
    { checked_on: '2025-04-01' }
  ]) {
    assert.throws(() => catalogPerf.normalizeMeasurement({ ...baseSample, ...patch }), /INVALID_PERFORMANCE/);
  }

  // Protocol separation: Metal vs Vulkan, device_measured vs chipset_reference
  const mMetal = catalogPerf.normalizeMeasurement({ ...baseSample, metric: 'gpu', graphics_api: 'metal', measured_value: 20000 });
  const mVulkan = catalogPerf.normalizeMeasurement({ ...baseSample, metric: 'gpu', graphics_api: 'vulkan', measured_value: 19000 });
  const mChipRef = catalogPerf.normalizeMeasurement({ ...baseSample, evidence_kind: 'chipset_reference' });
  const mDevice = catalogPerf.normalizeMeasurement({ ...baseSample, evidence_kind: 'device_measured' });
  assert.notEqual(mMetal.protocol_key, mVulkan.protocol_key);
  assert.notEqual(mChipRef.protocol_key, mDevice.protocol_key);

  // Missing table (PostgreSQL 42P01 / MySQL ER_NO_SUCH_TABLE) returns []
  const missingPgDb = {
    models: {
      [catalogPerf.TABLE]: {
        findAll: async () => {
          throw Object.assign(new Error('missing'), { original: { code: '42P01' } });
        }
      }
    }
  };
  assert.deepEqual(await catalogPerf.loadVerified(missingPgDb, 'laptop', [{ model_id: '10', sku_id: '101' }]), []);

  // Chipset alias support for tablet/laptop
  assert.equal(chipsetKey('Apple M4 칩'), 'apple m4');
  assert.equal(chipsetKey('인텔 코어 울트라 7 155H'), 'intel core ultra 7 155h');
});

test('2. catalog-comparison produces objective 4-state verdicts for laptop, tablet, and smartphone without personalization', () => {
  const laptopA = {
    model: {
      model_id: '10', brand: 'LG', model_name: 'LG gram 14', model_number: '14Z90S',
      weight_g: 1120,
      specifications: { cpu: 'Core Ultra 5', gpu: 'Intel Arc', screen_inches: 14, refresh_hz: 60, battery_wh: 72, os: 'Windows 11' }
    },
    sku: { sku_id: '101', ram_gb: 16, storage_gb: 512, options: {}, reference_price: { amount_minor: '1500000' } }
  };
  const laptopB = {
    model: {
      model_id: '20', brand: 'LG', model_name: 'LG gram Pro 16', model_number: '16Z90SP',
      weight_g: 1299,
      specifications: { cpu: 'Core Ultra 7', gpu: 'RTX 3050', screen_inches: 16, refresh_hz: 144, battery_wh: 77, os: 'Windows 11' }
    },
    sku: { sku_id: '201', ram_gb: 32, storage_gb: 512, options: {}, reference_price: { amount_minor: '2800000' } }
  };

  const rows = [
    catalogPerf.normalizeMeasurement({ ...baseSample, model_id: '10', sku_id: '101', measured_value: 620 }),
    catalogPerf.normalizeMeasurement({ ...baseSample, model_id: '20', sku_id: '201', measured_value: 930 })
  ];

  const res = comparison.compare('laptop', [laptopA, laptopB], { performanceMeasurements: rows });
  assert.equal(res.summary.personalization_applied, false);

  const byKey = key => res.fields.find(f => f.key === key);
  // RAM: B leads (32 > 16)
  assert.equal(byKey('ram_gb').verdict.status, 'b_leads');
  assert.deepEqual(byKey('ram_gb').higher_sku_ids, ['201']);
  // Storage: tie (512 == 512)
  assert.equal(byKey('storage_gb').verdict.status, 'tie');
  assert.deepEqual(byKey('storage_gb').higher_sku_ids, []);
  // Weight: A leads (lighter 1120g < 1299g)
  assert.equal(byKey('weight_g').verdict.status, 'a_leads');
  assert.deepEqual(byKey('weight_g').higher_sku_ids, ['101']);
  // Refresh rate: B leads (144 > 60)
  assert.equal(byKey('refresh_hz').verdict.status, 'b_leads');
  // Subjective / name-only fields MUST stay not_comparable
  assert.equal(byKey('screen_inches').verdict.status, 'not_comparable');
  assert.equal(byKey('cpu').verdict.status, 'not_comparable');
  assert.equal(byKey('gpu').verdict.status, 'not_comparable');
  assert.equal(byKey('os').verdict.status, 'not_comparable');
  assert.equal(byKey('reference_price').verdict.status, 'not_comparable');

  // Same-protocol CPU measurement: B leads
  assert.equal(res.performance_comparisons.length, 1);
  assert.equal(res.performance_comparisons[0].verdict.status, 'b_leads');
  assert.deepEqual(res.performance_comparisons[0].verdict.leader_sku_ids, ['201']);
  assert.equal(res.summary.performance_protocol_count, 1);

  // Earbuds battery_hours: only comparable when battery_condition matches
  const budsA = {
    model: { model_id: '30', brand: 'Sony', model_name: 'WF-A', model_number: 'A', weight_g: 5.9, specifications: { anc: true, battery_hours: 8, battery_condition: 'ANC ON', bluetooth_version: '5.3', water_resistance: 'IPX4' } },
    sku: { sku_id: '301', options: {} }
  };
  const budsB = {
    model: { model_id: '31', brand: 'Bose', model_name: 'QC-B', model_number: 'B', weight_g: 6.2, specifications: { anc: false, battery_hours: 10, battery_condition: 'ANC OFF', bluetooth_version: '5.4', water_resistance: 'IP68' } },
    sku: { sku_id: '302', options: {} }
  };
  const budsDiffCond = comparison.compare('earbuds', [budsA, budsB]);
  assert.equal(budsDiffCond.fields.find(f => f.key === 'battery_hours').verdict.status, 'not_comparable');
  assert.equal(budsDiffCond.fields.find(f => f.key === 'anc').verdict.status, 'a_leads');
  assert.equal(budsDiffCond.fields.find(f => f.key === 'bluetooth_version').verdict.status, 'b_leads');
  assert.equal(budsDiffCond.fields.find(f => f.key === 'water_resistance').verdict.status, 'b_leads');

  // Smartphone telephoto string vs array normalization + no overall camera quality claim on MP
  const phoneA = {
    model: {
      model_id: '1', brand: 'samsung', model_name: 'Galaxy S25 Ultra', model_number: 'SM-S938N', weight_g: 218,
      specifications: {
        os: 'android', chipset: 'Snapdragon 8 Elite', screen_inches: 6.9, refresh_hz: 120, battery_mah: 5000,
        supports_5g: true, wireless_charging: true,
        details: { main_camera_mp: 200, telephoto_cameras: [{ mp: 50, optical_zoom_x: 5 }, { mp: 10, optical_zoom_x: 3 }], ois: true }
      }
    },
    sku: { sku_id: '11', storage_gb: 256, ram_gb: 12, options: {} }
  };
  const phoneB = {
    model: {
      model_id: '2', brand: 'apple', model_name: 'iPhone 16', model_number: 'A3287', weight_g: 170,
      specifications: {
        os: 'ios', chipset: 'Apple A18', screen_inches: 6.1, refresh_hz: 60, battery_mah: 3561,
        supports_5g: true, wireless_charging: true,
        details: { main_camera_mp: 48, telephoto_cameras: '12MP 광학 2배 줌', ois: true }
      }
    },
    sku: { sku_id: '12', storage_gb: 256, ram_gb: 8, options: {} }
  };
  const phoneComp = comparison.compare('smartphone', [phoneA, phoneB]);
  assert.equal(phoneComp.fields.find(f => f.key === 'main_camera_mp').verdict.status, 'not_comparable');
  assert.deepEqual(phoneComp.fields.find(f => f.key === 'telephoto_cameras').values, ['50MP 광학 5배, 10MP 광학 3배', '12MP 광학 2배 줌']);
  assert.equal(phoneComp.fields.find(f => f.key === 'optical_zoom_x').verdict.status, 'a_leads');
  assert.equal(phoneComp.fields.find(f => f.key === 'ois').verdict.status, 'tie');
});

test('3. catalog-recommendation-engine integrates verified laptop/tablet CPU·GPU measurements without altering zero-measurement baseline', () => {
  const makeLaptop = (id, name, priceKrw) => ({
    category: 'laptop',
    model_id: String(id),
    sku_id: String(id * 10),
    model_name: name,
    model_number: `LAP-${id}`,
    brand: 'LG',
    brand_lower: 'lg',
    released_on: '2025-02-01',
    storage_gb: 512,
    ram_gb: 16,
    weight_g: 1250,
    screen_inches: 15.6,
    refresh_hz: 120,
    battery_wh: 75,
    specifications: { os: 'Windows 11', cpu: 'Core Ultra', gpu: 'Intel Arc' },
    options: {},
    price: { amount_krw: priceKrw, price_source: 'danawa_reference' }
  });

  const lapA = makeLaptop(1, 'Laptop A (same nominal spec)', 1500000);
  const lapB = makeLaptop(2, 'Laptop B (faster measured CPU)', 1550000);
  const baseArgs = {
    category: 'laptop',
    candidates: [lapA, lapB],
    profile: { common: { usages: ['coding', 'gaming'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['coding', 'gaming'] }, soft: { priorities: ['performance'] } }
  };

  // Without measurements: cheaper lapA wins
  const withoutPerf = catalogEngine.rankCatalogCandidates(baseArgs);
  assert.equal(withoutPerf.top_candidates[0].candidate.model_id, '1');

  // With verified same-protocol CPU measurements where lapB is 2x faster: lapB wins!
  const measurements = [
    catalogPerf.normalizeMeasurement({ ...baseSample, model_id: '1', sku_id: '10', measured_value: 500 }),
    catalogPerf.normalizeMeasurement({ ...baseSample, model_id: '2', sku_id: '20', measured_value: 1050 })
  ];
  const withPerf = catalogEngine.rankCatalogCandidates({ ...baseArgs, performanceMeasurements: measurements });
  assert.equal(withPerf.top_candidates[0].candidate.model_id, '2');
  assert.ok(withPerf.top_candidates[0].insufficient_info_notes.some(n => n.includes('검증된 CPU·GPU 실측 성능 지표')));
});

test('4. catalog-upgrade-advisor uses verified device_measured CPU/GPU measurements to prove REPLACE and rejects chipset_reference alone', () => {
  const ownedProd = {
    category: 'tablet',
    model_id: '50',
    sku_id: '500',
    brand: 'Apple',
    brand_lower: 'apple',
    model_name: 'iPad Air (Old)',
    model_number: 'A2588',
    storage_gb: 256,
    ram_gb: 8,
    weight_g: 461,
    screen_inches: 10.9,
    refresh_hz: 60,
    battery_wh: 28.6,
    specifications: { chipset: 'Apple M1', pen_supported: true },
    options: {},
    verified: true
  };
  const candProd = {
    ...ownedProd,
    model_id: '51',
    sku_id: '510',
    model_name: 'iPad Air (New)',
    model_number: 'A2902',
    specifications: { chipset: 'Apple M3', pen_supported: true },
    price: { amount_krw: 950000, price_source: 'danawa_reference' }
  };

  // Without measurements: performance pain_point cannot be verified -> CLARIFY
  const noMeas = catalogUpgrade.evaluateCatalogUpgradeDecision({
    category: 'tablet',
    ownedResolution: { category_mismatch: false, identification_status: 'identified_catalog_sku', owned_device: { id: '1' }, product: ownedProd },
    upgradeContext: { replacement_intent: 'high', pain_points: ['performance'], satisfied_aspects: [] },
    purchaseReason: '성능이 부족해서 교체 고민',
    hard: { budget_max_krw: 1200000, usages: ['gaming'] },
    rankedCandidates: [{ candidate: candProd }]
  });
  assert.equal(noMeas.upgrade_decision, 'CLARIFY');

  // With device_measured verified CPU +45% improvement -> REPLACE!
  const devMeas = [
    catalogPerf.normalizeMeasurement({ ...baseSample, category_code: 'tablet', model_id: '50', sku_id: '500', model_number: 'A2588', measured_value: 2000 }),
    catalogPerf.normalizeMeasurement({ ...baseSample, category_code: 'tablet', model_id: '51', sku_id: '510', model_number: 'A2902', measured_value: 2900 })
  ];
  const withDevMeas = catalogUpgrade.evaluateCatalogUpgradeDecision({
    category: 'tablet',
    ownedResolution: { category_mismatch: false, identification_status: 'identified_catalog_sku', owned_device: { id: '1' }, product: ownedProd },
    upgradeContext: { replacement_intent: 'high', pain_points: ['performance'], satisfied_aspects: [] },
    purchaseReason: '성능이 부족해서 교체 고민',
    hard: { budget_max_krw: 1200000, usages: ['gaming'] },
    rankedCandidates: [{ candidate: candProd }],
    performanceMeasurements: devMeas
  });
  assert.equal(withDevMeas.upgrade_decision, 'REPLACE');
  assert.deepEqual(withDevMeas.eligible_sku_ids, ['510']);

  // With chipset_reference only -> NOT treated as device_measured sustained improvement (stays CLARIFY)
  const chipRefMeas = [
    catalogPerf.normalizeMeasurement({ ...baseSample, category_code: 'tablet', model_id: '50', sku_id: '500', model_number: 'A2588', evidence_kind: 'chipset_reference', measured_value: 2000 }),
    catalogPerf.normalizeMeasurement({ ...baseSample, category_code: 'tablet', model_id: '51', sku_id: '510', model_number: 'A2902', evidence_kind: 'chipset_reference', measured_value: 2900 })
  ];
  const withChipRef = catalogUpgrade.evaluateCatalogUpgradeDecision({
    category: 'tablet',
    ownedResolution: { category_mismatch: false, identification_status: 'identified_catalog_sku', owned_device: { id: '1' }, product: ownedProd },
    upgradeContext: { replacement_intent: 'high', pain_points: ['performance'], satisfied_aspects: [] },
    purchaseReason: '성능이 부족해서 교체 고민',
    hard: { budget_max_krw: 1200000, usages: ['gaming'] },
    rankedCandidates: [{ candidate: candProd }],
    performanceMeasurements: chipRefMeas
  });
  assert.equal(withChipRef.upgrade_decision, 'CLARIFY');
});

test('5. Algorithm audit fixes & upgrades: excluded_brands, exclude_foldable, catalog value_focus, priority ordering, feature_preference zeroing, camera priority, and unlimited budget question guard', async () => {
  const ai = require('../services/ai-adapter');
  const validator = require('../services/recommendation-validator');
  const ranker = require('../services/recommendation-ranker');
  const adapter = ai.createAiAdapter();
  const env = { AI_PROVIDER: 'mock' };

  // 1) Non-smartphone brand exclusion ("중국 브랜드 빼고 / 레노버 말고") actually filters out Lenovo candidates
  const lapText = '200만원 이하 코딩용 노트북, 중국 브랜드 빼고 추천해줘';
  const lapAnalysis = validator.validateAnalysisOutput('purchase', (await adapter.analyze({ purpose: 'purchase', text: lapText, category: 'laptop' }, env)).output, lapText, 'laptop');
  assert.deepEqual(lapAnalysis.draft.hard.excluded_brands, ['lenovo']);

  const lenovoLap = {
    category: 'laptop', model_id: '1', sku_id: '11', model_name: 'ThinkPad X1', model_number: 'TP-1',
    brand: 'Lenovo', brand_lower: 'lenovo', released_on: '2025-02-01', storage_gb: 512, ram_gb: 32,
    weight_g: 1100, screen_inches: 14, refresh_hz: 120, battery_wh: 75,
    specifications: { os: 'Windows 11', cpu: 'Core Ultra 7', gpu: 'Intel Arc' }, options: {},
    price: { amount_krw: 1500000, price_source: 'danawa_reference' }
  };
  const lgLap = {
    ...lenovoLap, model_id: '2', sku_id: '22', model_name: 'LG gram 14', model_number: 'LG-14',
    brand: 'LG', brand_lower: 'lg', ram_gb: 16, price: { amount_krw: 1600000, price_source: 'danawa_reference' }
  };
  const excludedRank = catalogEngine.rankCatalogCandidates({
    category: 'laptop',
    candidates: [lenovoLap, lgLap],
    profile: { common: { usages: ['coding'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { ...lapAnalysis.draft.hard, usages: ['coding'] }, soft: lapAnalysis.draft.soft }
  });
  assert.equal(excludedRank.top_candidates.length, 1);
  assert.equal(excludedRank.top_candidates[0].candidate.brand_lower, 'lg');
  assert.equal(excludedRank.excluded_candidates[0].reason, 'BRAND_EXCLUDED');

  // 2) Common catalog soft.value_focus & feature_preference zeroing & priority ordering & premium weight relaxation
  const wNoPref = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['work'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['work'] }, soft: {} }
  })._internal_weights;
  assert.equal(wNoPref.feature_preference, 0);

  const wWithOsPref = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['work'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['work'] }, soft: { preferred_os: 'windows' } }
  })._internal_weights;
  assert.ok(wWithOsPref.feature_preference > 0.1);

  const wPerfFocus = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['gaming'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['gaming'] }, soft: { value_focus: 'performance' } }
  })._internal_weights;
  const wBalancedGaming = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['gaming'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['gaming'] }, soft: {} }
  })._internal_weights;
  assert.ok(wPerfFocus.budget_fit > wBalancedGaming.budget_fit);

  // Priority ordering: ['battery', 'performance'] vs ['performance', 'battery']
  const wBatFirst = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['work'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['work'] }, soft: { priorities: ['battery', 'performance'] } }
  })._internal_weights;
  const wPerfFirst = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['work'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 2000000, usages: ['work'] }, soft: { priorities: ['performance', 'battery'] } }
  })._internal_weights;
  assert.ok(wBatFirst.battery_portability > wPerfFirst.battery_portability);
  assert.ok(wPerfFirst.cpu_gpu > wBatFirst.cpu_gpu);

  // Premium laptop without portability relaxes battery_portability
  const wPremLaptop = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['gaming'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 3500000, usages: ['gaming'] }, soft: { spending_intent: 'premium' } }
  })._internal_weights;
  assert.ok(wPremLaptop.battery_portability < wBalancedGaming.battery_portability);

  // budget_limit_met + profile_refs includes spending_intent / value_focus
  const exactBudgetRank = catalogEngine.rankCatalogCandidates({
    category: 'laptop', candidates: [lgLap],
    profile: { common: { usages: ['work'], spending_style: 'balanced' } },
    purchaseConditions: { hard: { budget_max_krw: 1600000, usages: ['work'] }, soft: { spending_intent: 'value' } }
  });
  assert.ok(exactBudgetRank.top_candidates[0].candidate.eligible_reasons.some(r => r.code === 'budget_limit_met'));
  const fbOut = catalogEngine.buildCatalogFallbackRecommendationOutput(exactBudgetRank, {
    profile_snapshot: { common: { usages: ['work'], spending_style: 'balanced' } },
    purchase_conditions: { hard: { budget_max_krw: 1600000, usages: ['work'] }, soft: { spending_intent: 'value' } }
  });
  assert.ok(fbOut.items[0].profile_refs.includes('soft.spending_intent'));

  // 3) Smartphone camera priority weight (without value_focus)
  const wPhoneBase = ranker.computeUserMetricWeights({ common: { usages: ['video'], spending_style: 'balanced' } }, { hard: { usages: ['video'] }, soft: {} });
  const wPhoneCamPrio = ranker.computeUserMetricWeights({ common: { usages: ['video'], spending_style: 'balanced' } }, { hard: { usages: ['video'] }, soft: { priorities: ['camera'] } });
  assert.ok(wPhoneCamPrio.storage > wPhoneBase.storage);
  assert.ok(wPhoneCamPrio.display > wPhoneBase.display);

  // 4) Smartphone unlimited budget does NOT trigger redundant budget question
  const unlimText = '예산 상관없이 최고급 게임용 스마트폰 추천해줘';
  const unlimRaw = await adapter.analyze({ purpose: 'purchase', text: unlimText }, env);
  const unlimVal = validator.validateAnalysisOutput('purchase', unlimRaw.output, unlimText);
  assert.equal(unlimVal.draft.hard.budget_unlimited, true);
  assert.equal(unlimVal.questions.some(q => q.includes('최대 예산')), false);

  // 5) Smartphone exclude_foldable actually filters out Galaxy Z Flip / Z Fold
  const noFoldText = '180만원 이하 영상용 스마트폰, 플립이나 폴드 말고 일반 바형으로 추천해줘';
  const noFoldVal = validator.validateAnalysisOutput('purchase', (await adapter.analyze({ purpose: 'purchase', text: noFoldText }, env)).output, noFoldText);
  assert.equal(noFoldVal.draft.hard.exclude_foldable, true);
  const flipCand = {
    variant_id: '901', smartphone_id: '91', brand: 'samsung', model_name: 'Galaxy Z Flip6',
    domestic_model_number: 'SM-F741N', released_on_kr: '2025-01-01', os: 'android',
    storage_gb: 256, ram_gb: 12, screen_inches: 6.7, refresh_hz: 120, battery_mah: 4000, weight_g: 187,
    phone_verified: true, variant_verified: true,
    price: { eligible: true, price_source: 'verified_sale', total_krw: 1200000 }
  };
  const barCand = {
    ...flipCand, variant_id: '902', smartphone_id: '92', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N', weight_g: 162
  };
  const noFoldRank = ranker.rankSmartphoneCandidates({
    candidates: [flipCand, barCand],
    profile: { common: { usages: ['video'], spending_style: 'balanced' } },
    purchaseConditions: { hard: noFoldVal.draft.hard, soft: noFoldVal.draft.soft },
    now: new Date('2026-11-19T00:00:00Z')
  });
  assert.equal(noFoldRank.top_candidates.length, 1);
  assert.equal(noFoldRank.top_candidates[0].candidate.model_name, 'Galaxy S25');
  assert.equal(noFoldRank.excluded_candidates[0].reason, 'FOLDABLE_EXCLUDED');
});

test('6. Water resistance rank comparison distinguishes IP54 vs IP55 vs IP57, dust digits, and ATM/50m formats', () => {
  const { parseWaterResistanceRank } = require('../services/nl-parser');

  assert.ok(parseWaterResistanceRank('IP54') > parseWaterResistanceRank('IPX4'));
  assert.ok(parseWaterResistanceRank('IP55') > parseWaterResistanceRank('IP54'));
  assert.ok(parseWaterResistanceRank('IP57') > parseWaterResistanceRank('IP55'));
  assert.ok(parseWaterResistanceRank('IP57') > parseWaterResistanceRank('IP54'));
  assert.ok(parseWaterResistanceRank('IP67') > parseWaterResistanceRank('IP57'));
  assert.ok(parseWaterResistanceRank('IP68') > parseWaterResistanceRank('IP67'));
  assert.ok(parseWaterResistanceRank('10 ATM / IP68') > parseWaterResistanceRank('5 ATM / IP68'));
  assert.ok(parseWaterResistanceRank('50m 방수 / IP6X') > parseWaterResistanceRank('IP68'));

  const ipCompare = comparison.compare('earbuds', [
    {
      sku: { sku_id: '101', sku_code: 'AP2', options: {} },
      model: { model_id: '10', brand: 'Apple', model_name: 'AirPods Pro 2', model_number: 'A2968', weight_g: 5.3, specifications: { anc: true, battery_hours: 6, battery_condition: 'ANC ON', bluetooth_version: '5.3', water_resistance: 'IP54' } }
    },
    {
      sku: { sku_id: '102', sku_code: 'AP3', options: {} },
      model: { model_id: '11', brand: 'Apple', model_name: 'AirPods Pro 3', model_number: 'A3000', weight_g: 5.55, specifications: { anc: true, battery_hours: 8, battery_condition: 'ANC ON', bluetooth_version: '5.4', water_resistance: 'IP57' } }
    }
  ]);
  const waterField = ipCompare.fields.find(f => f.key === 'water_resistance');
  assert.equal(waterField.verdict.status, 'b_leads');
  assert.deepEqual(waterField.verdict.leader_sku_ids, ['102']);

  // Smartwatch with null battery_mah still uses verified battery_runtime measurement
  const watchApple = {
    category: 'smartwatch', model_id: '70', sku_id: '701', model_name: 'Watch Ultra 2', model_number: 'A2986',
    brand: 'Apple', brand_lower: 'apple', released_on: '2024-09-01', weight_g: 61.4,
    case_size_mm: 49, battery_mah: null, specifications: { gps: true, water_resistance: '100m 방수 / IP6X', compatible_os: ['ios'] },
    options: { case_size_mm: 49 }, price: { amount_krw: 1100000, price_source: 'danawa_reference' }
  };
  const watchSamsung = {
    ...watchApple, model_id: '71', sku_id: '702', model_name: 'Galaxy Watch Ultra', model_number: 'SM-L705N',
    brand: 'Samsung', brand_lower: 'samsung', battery_mah: 590, specifications: { gps: true, water_resistance: '10 ATM / IP68', compatible_os: ['android'] }
  };
  const watchRank = catalogEngine.rankCatalogCandidates({
    category: 'smartwatch',
    candidates: [watchApple, watchSamsung],
    profile: { common: { usages: ['communication'], spending_style: 'premium' } },
    purchaseConditions: { hard: { budget_max_krw: 1200000, usages: ['communication'] }, soft: { priorities: ['battery'] } },
    performanceMeasurements: [
      catalogPerf.normalizeMeasurement({ ...baseSample, category_code: 'smartwatch', model_id: '70', sku_id: '701', model_number: 'A2986', metric: 'battery_runtime', unit: 'minutes', method_name: 'Notebookcheck Runtime', measured_value: 3600 }),
      catalogPerf.normalizeMeasurement({ ...baseSample, category_code: 'smartwatch', model_id: '71', sku_id: '702', model_number: 'SM-L705N', metric: 'battery_runtime', unit: 'minutes', method_name: 'Notebookcheck Runtime', measured_value: 2880 })
    ]
  });
  const appleEntry = watchRank.ranked_candidates.find(e => e.candidate.sku_id === '701');
  assert.ok(Number.isFinite(appleEntry._internal_metric_scores.battery));
  assert.ok(appleEntry.insufficient_info_notes.some(n => n.includes('실측 배터리 사용 시간')));
});

test('7. GET /api/catalog/:category/compare batches model, SKU, price, and performance lookups without N+1 queries', async () => {
  const express = require('express');
  const connection = require('../db/connection');
  const catalogRouter = require('../routes/catalog');
  const origGetDb = connection.getDatabase;
  let queryCount = 0;

  connection.getDatabase = () => ({
    getDialect: () => 'postgres',
    async query(sql) {
      queryCount++;
      const s = String(sql);
      if (s.includes('FROM catalog_models m')) {
        return [
          { model_id: '10', brand: 'Apple', model_name: 'AirPods Pro 2', model_number: 'A2968', released_on: '2023-09-01', weight_g: 5.3, sale_status: 'on_sale', official_product_url: 'https://apple.example', source_name: 'Apple', source_url: 'https://apple.example', verified_at: '2026-11-01', specifications: { anc: true, water_resistance: 'IP54' } },
          { model_id: '11', brand: 'Apple', model_name: 'AirPods Pro 3', model_number: 'A3000', released_on: '2025-09-01', weight_g: 5.55, sale_status: 'on_sale', official_product_url: 'https://apple.example', source_name: 'Apple', source_url: 'https://apple.example', verified_at: '2026-11-01', specifications: { anc: true, water_resistance: 'IP57' } }
        ];
      }
      if (s.includes('FROM catalog_skus k')) {
        return [
          { sku_id: '101', model_id: '10', sku_code: 'AP2', category: 'earbuds', brand: 'Apple', model_name: 'AirPods Pro 2', model_number: 'A2968', manufacturer_part_number: null, storage_gb: null, ram_gb: null, color: 'White', connectivity: null, options: {}, sale_status: 'on_sale', price_group_id: null, source_name: 'Apple', source_url: 'https://apple.example', verified_at: '2026-11-01' },
          { sku_id: '102', model_id: '11', sku_code: 'AP3', category: 'earbuds', brand: 'Apple', model_name: 'AirPods Pro 3', model_number: 'A3000', manufacturer_part_number: null, storage_gb: null, ram_gb: null, color: 'White', connectivity: null, options: {}, sale_status: 'on_sale', price_group_id: null, source_name: 'Apple', source_url: 'https://apple.example', verified_at: '2026-11-01' }
        ];
      }
      if (s.includes('FROM catalog_price_observations p')) {
        return [
          { model_id: '10', target_key: 's:101', observation_id: '1', seller_name: '다나와', amount_minor: '320000', currency: 'KRW', product_url: 'https://prod.danawa.com/info/?pcode=1', observed_at: '2026-11-20T00:00:00Z', checked_at: '2026-11-20T00:00:00Z' },
          { model_id: '11', target_key: 's:102', observation_id: '2', seller_name: '다나와', amount_minor: '350000', currency: 'KRW', product_url: 'https://prod.danawa.com/info/?pcode=2', observed_at: '2026-11-20T00:00:00Z', checked_at: '2026-11-20T00:00:00Z' }
        ];
      }
      return [];
    }
  });

  const app = express();
  app.use('/api/catalog', catalogRouter);
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code || 'ERR' } }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/api/catalog';
    const res = await fetch(base + '/earbuds/compare?items=10:101,11:102');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.items.length, 2);
    assert.equal(body.data.items[0].sku.sku_id, '101');
    assert.equal(body.data.items[1].sku.sku_id, '102');
    assert.ok(queryCount <= 4, `Expected batched <=4 queries, got ${queryCount}`);

    const wrongPair = await fetch(base + '/earbuds/compare?items=10:102,11:101');
    assert.equal(wrongPair.status, 404);
  } finally {
    connection.getDatabase = origGetDb;
    await new Promise(resolve => server.close(resolve));
  }
});
