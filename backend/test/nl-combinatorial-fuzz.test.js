'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAiAdapter } = require('../services/ai-adapter');
const validator = require('../services/recommendation-validator');
const spRanker = require('../services/recommendation-ranker');
const catEngine = require('../services/catalog-recommendation-engine');

// Synthetic offline catalog fixtures (zero DB writes, zero DB round-trips)
const SYNTHETIC_SMARTPHONES = [
  { variant_id: '1', smartphone_id: '10', brand: 'samsung', model_name: 'Galaxy A15', domestic_model_number: 'SM-A155N', released_on_kr: '2025-01-10', os: 'android', chipset: 'Helio G99', screen_inches: 6.5, refresh_hz: 90, battery_mah: 5000, weight_g: 200, supports_5g: false, wireless_charging: false, storage_gb: 128, ram_gb: 6, phone_verified: true, variant_verified: true, price: { amount_krw: 320000, price_source: 'danawa_reference', eligible: true, retained_observation: true } },
  { variant_id: '2', smartphone_id: '11', brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N', released_on_kr: '2025-02-01', os: 'android', chipset: 'Snapdragon 8 Elite', screen_inches: 6.2, refresh_hz: 120, battery_mah: 4000, weight_g: 162, supports_5g: true, wireless_charging: true, storage_gb: 256, ram_gb: 12, phone_verified: true, variant_verified: true, price: { amount_krw: 1120000, price_source: 'danawa_reference', eligible: true, retained_observation: true } },
  { variant_id: '3', smartphone_id: '12', brand: 'samsung', model_name: 'Galaxy S25 Ultra', domestic_model_number: 'SM-S938N', released_on_kr: '2025-02-01', os: 'android', chipset: 'Snapdragon 8 Elite', screen_inches: 6.9, refresh_hz: 120, battery_mah: 5000, weight_g: 218, supports_5g: true, wireless_charging: true, storage_gb: 512, ram_gb: 12, phone_verified: true, variant_verified: true, price: { amount_krw: 1680000, price_source: 'danawa_reference', eligible: true, retained_observation: true } },
  { variant_id: '4', smartphone_id: '13', brand: 'apple', model_name: 'iPhone 16e', domestic_model_number: 'A3409', released_on_kr: '2025-03-01', os: 'ios', chipset: 'Apple A18', screen_inches: 6.1, refresh_hz: 60, battery_mah: 3900, weight_g: 167, supports_5g: true, wireless_charging: true, storage_gb: 128, ram_gb: null, phone_verified: true, variant_verified: true, price: { amount_krw: 990000, price_source: 'danawa_reference', eligible: true, retained_observation: true } },
  { variant_id: '5', smartphone_id: '14', brand: 'apple', model_name: 'iPhone 16 Pro', domestic_model_number: 'A3293', released_on_kr: '2025-01-20', os: 'ios', chipset: 'Apple A18 Pro', screen_inches: 6.3, refresh_hz: 120, battery_mah: 3582, weight_g: 199, supports_5g: true, wireless_charging: true, storage_gb: 256, ram_gb: null, phone_verified: true, variant_verified: true, price: { amount_krw: 1540000, price_source: 'danawa_reference', eligible: true, retained_observation: true } }
];

const SYNTHETIC_CATALOG = {
  tablet: [
    { model_id: '1', sku_id: '101', category_code: 'tablet', brand: 'apple', model_name: 'iPad (A16)', weight_g: 477, storage_gb: 128, ram_gb: 6, specs_json: { os: 'iPadOS', refresh_hz: 60, pen_support: true, screen_inches: 10.9, battery_mah: 7606 }, price: { amount_krw: 540000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '2', sku_id: '102', category_code: 'tablet', brand: 'samsung', model_name: 'Galaxy Tab S10+', weight_g: 571, storage_gb: 256, ram_gb: 12, specs_json: { os: 'Android', refresh_hz: 120, pen_support: true, screen_inches: 12.4, battery_mah: 10090 }, price: { amount_krw: 1290000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '3', sku_id: '103', category_code: 'tablet', brand: 'lenovo', model_name: 'Legion Tab Y700', weight_g: 350, storage_gb: 256, ram_gb: 12, specs_json: { os: 'Android', refresh_hz: 144, pen_support: false, screen_inches: 8.8, battery_mah: 6550 }, price: { amount_krw: 580000, price_source: 'danawa_reference', eligible: true } }
  ],
  laptop: [
    { model_id: '4', sku_id: '104', category_code: 'laptop', brand: 'lg', model_name: 'LG gram 14', weight_g: 999, storage_gb: 512, ram_gb: 16, specs_json: { os: 'Windows 11', refresh_hz: 60, cpu: 'Core Ultra 5', gpu: 'Intel Arc', battery_wh: 72 }, price: { amount_krw: 1450000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '5', sku_id: '105', category_code: 'laptop', brand: 'apple', model_name: 'MacBook Pro 14', weight_g: 1550, storage_gb: 512, ram_gb: 24, specs_json: { os: 'macOS', refresh_hz: 120, cpu: 'M4 Pro', gpu: 'M4 Pro GPU', battery_wh: 72.4 }, price: { amount_krw: 2890000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '6', sku_id: '106', category_code: 'laptop', brand: 'lenovo', model_name: 'Legion Pro 7i', weight_g: 2620, storage_gb: 1024, ram_gb: 32, specs_json: { os: 'Windows 11', refresh_hz: 240, cpu: 'Core i9-14900HX', gpu: 'RTX 4080', battery_wh: 99.9 }, price: { amount_krw: 3900000, price_source: 'danawa_reference', eligible: true } }
  ],
  smartwatch: [
    { model_id: '7', sku_id: '107', category_code: 'smartwatch', brand: 'samsung', model_name: 'Galaxy Watch9 40mm', weight_g: 29, storage_gb: 32, ram_gb: 2, specs_json: { compatible_os: ['Android', 'Wear OS'], battery_hours: 40, gps: true, water_resistance: '5ATM / IP68', case_size_mm: 40 }, price: { amount_krw: 390000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '8', sku_id: '108', category_code: 'smartwatch', brand: 'apple', model_name: 'Apple Watch Ultra 2', weight_g: 61, storage_gb: 64, ram_gb: 2, specs_json: { compatible_os: ['iOS', 'watchOS'], battery_hours: 36, gps: true, water_resistance: '100m / EN13319', case_size_mm: 49 }, price: { amount_krw: 1120000, price_source: 'danawa_reference', eligible: true } }
  ],
  earbuds: [
    { model_id: '9', sku_id: '109', category: 'earbuds', category_code: 'earbuds', brand: 'jbl', brand_lower: 'jbl', model_name: 'JBL Live Beam 3', weight_g: 5, storage_gb: null, ram_gb: null, battery_hours: 12, case_battery_hours: 48, specifications: { anc: true, multipoint: true, codecs: ['SBC', 'AAC', 'LDAC'], case_battery_hours: 48, water_resistance: 'IP55', bluetooth_version: '5.3' }, price: { amount_krw: 143000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '10', sku_id: '110', category: 'earbuds', category_code: 'earbuds', brand: 'apple', brand_lower: 'apple', model_name: 'AirPods Pro 2', weight_g: 5.3, storage_gb: null, ram_gb: null, battery_hours: 6, case_battery_hours: 30, specifications: { anc: true, multipoint: false, codecs: ['SBC', 'AAC'], case_battery_hours: 30, water_resistance: 'IP54', bluetooth_version: '5.3' }, price: { amount_krw: 319000, price_source: 'danawa_reference', eligible: true } }
  ],
  speaker: [
    { model_id: '11', sku_id: '111', category_code: 'speaker', brand: 'jbl', model_name: 'JBL Go 4', weight_g: 190, storage_gb: null, ram_gb: null, specs_json: { water_resistance: 'IP67', battery_hours: 7, multipairing: true }, price: { amount_krw: 41000, price_source: 'danawa_reference', eligible: true } },
    { model_id: '12', sku_id: '112', category_code: 'speaker', brand: 'jbl', model_name: 'JBL Charge 6', weight_g: 960, storage_gb: null, ram_gb: null, specs_json: { water_resistance: 'IP68', battery_hours: 24, multipairing: true }, price: { amount_krw: 189000, price_source: 'danawa_reference', eligible: true } }
  ]
};

test('combinatorial fuzz suite (5,040+ natural-language queries) passes full analyze -> validate -> rank pipeline with zero invariant violations', async (t) => {
  const prevAiProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'mock';
  t.after(() => {
    if (prevAiProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevAiProvider;
  });
  const ai = createAiAdapter({ env: { ...process.env, AI_PROVIDER: 'mock' } });

  const categories = ['smartphone', 'tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'];
  const budgetExprs = [
    { text: '', min: null, max: null },
    { text: '100만원 안짝으로', min: null, max: 1000000 },
    { text: '150만 언더', min: null, max: 1500000 },
    { text: '1백5십만원 이하', min: null, max: 1500000 },
    { text: '120~180만원', min: 1200000, max: 1800000 },
    { text: '100만원대', min: 900000, max: 1900000 },
    { text: '비싸도 상관없어', min: null, max: null }
  ];
  const intentExprs = [
    { text: '대박싼거', expectedIntent: 'budget_saver' },
    { text: '존나 싼거', expectedIntent: 'budget_saver' },
    { text: '개싼', expectedIntent: 'budget_saver' },
    { text: '갓성비 혜자', expectedIntent: null },
    { text: '플래그십 스펙 끝판왕', expectedIntent: 'premium' }
  ];
  const featureExprs = [
    { text: '배터리 괴물', expectedPrio: 'battery' },
    { text: '깃털처럼 가벼운', expectedPrio: 'portability' },
    { text: '벽돌 말고', expectedPrio: 'portability' },
    { text: '렉 없는 고성능', expectedPrio: 'performance' },
    { text: '발열 없는 고성능', expectedPrio: 'performance' },
    { text: '화면 쨍한', expectedPrio: 'display' },
    { text: '사진 잘 나오는', expectedPrio: null }
  ];
  const brandNegExprs = [
    { text: '', excluded: null },
    { text: '삼성꺼 말고', excluded: 'samsung' },
    { text: '삼성보다는', excluded: 'samsung' },
    { text: '애플거 빼고', excluded: 'apple' },
    { text: '애플보단', excluded: 'apple' }
  ];

  let totalCases = 0;
  for (const cat of categories) {
    for (const b of budgetExprs) {
      for (const it of intentExprs) {
        // Avoid contradictory "비싸도 상관없어" + "대박싼거"
        if (b.text === '비싸도 상관없어' && it.expectedIntent === 'budget_saver') continue;
        for (const ft of featureExprs) {
          for (const neg of brandNegExprs) {
            const query = [b.text, neg.text, ft.text, it.text, cat === 'smartphone' ? '스마트폰' : cat === 'tablet' ? '태블릿' : cat === 'laptop' ? '노트북' : cat === 'smartwatch' ? '워치' : cat === 'earbuds' ? '이어폰' : '스피커']
              .filter(Boolean)
              .join(' ');
            totalCases += 1;

            const analyzed = await ai.analyze({ purpose: 'purchase', category: cat, text: query, profile: {}, ownedDevices: [] });
            const validated = validator.validateAnalysisOutput('purchase', analyzed.output, query, cat);
            assert.ok(validated && validated.draft, `Validation failed for: ${query}`);

            const draft = validated.draft;
            if (it.expectedIntent) {
              assert.equal(draft.soft.spending_intent, it.expectedIntent, `Intent mismatch for: ${query}`);
            }
            if (b.max !== null) {
              assert.equal(draft.hard.budget_max_krw, b.max, `Budget max mismatch for: ${query}`);
            }
            if (b.min !== null) {
              assert.equal(draft.hard.budget_min_krw, b.min, `Budget min mismatch for: ${query}`);
            }
            if (neg.excluded && (cat === 'smartphone' || catEngine.COMMON_BRANDS.includes(neg.excluded))) {
              if (cat === 'smartphone') {
                assert.ok(
                  draft.hard.excluded_brands?.includes(neg.excluded) ||
                  (Array.isArray(draft.hard.allowed_brands) && draft.hard.allowed_brands.length > 0 && !draft.hard.allowed_brands.includes(neg.excluded)),
                  `Exclusion missing (${neg.excluded}) for: ${query}`
                );
              } else {
                assert.ok(draft.hard.excluded_brands?.includes(neg.excluded), `Exclusion missing (${neg.excluded}) for: ${query}`);
              }
            }
            if (ft.expectedPrio) {
              assert.ok(draft.soft.priorities?.includes(ft.expectedPrio), `Priority missing (${ft.expectedPrio}) for: ${query}`);
            }

            if (cat === 'smartphone') {
              const ranked = spRanker.rankSmartphoneCandidates({
                candidates: SYNTHETIC_SMARTPHONES,
                purchaseConditions: draft,
                skipPriceExpiryCheck: true,
                trustPreFilteredCandidates: true
              });
              for (const entry of ranked.top_candidates) {
                if (neg.excluded) assert.notEqual(entry.candidate.brand, neg.excluded);
                if (b.max !== null) assert.ok(entry.effective_price_krw <= b.max);
                if (b.min !== null) assert.ok(entry.effective_price_krw >= b.min);
              }
            } else {
              const ranked = catEngine.rankCatalogCandidates({
                category: cat,
                candidates: SYNTHETIC_CATALOG[cat],
                hard: draft.hard,
                soft: draft.soft
              });
              for (const entry of ranked.top_candidates) {
                if (neg.excluded) assert.notEqual(entry.candidate.brand, neg.excluded);
                if (b.max !== null) assert.ok(entry.candidate.price.amount_krw <= b.max);
                if (b.min !== null) assert.ok(entry.candidate.price.amount_krw >= b.min);
              }
            }
          }
        }
      }
    }
  }

  assert.ok(totalCases >= 4500, `Expected >=4500 combinatorial cases, ran ${totalCases}`);
});

test('multi-constraint stacking (6+ simultaneous filters) and sparse Gemini recovery produce exact filtered results', () => {
  // Simulate Gemini returning an almost empty draft on a heavily constrained 7-condition prompt
  const sparseGeminiOutput = {
    draft: { category: 'tablet', hard: {}, soft: {} },
    questions: [],
    uncertainties: []
  };
  const hardPrompt = '삼성꺼 말고 150만원 이하 120Hz 256기가 12기가 램 400g 이하 깃털처럼 가벼운 게이밍 태블릿';
  const recovered = validator.validateAnalysisOutput('purchase', sparseGeminiOutput, hardPrompt, 'tablet');

  assert.deepEqual(recovered.draft.hard.excluded_brands, ['samsung']);
  assert.equal(recovered.draft.hard.budget_max_krw, 1500000);
  assert.equal(recovered.draft.hard.min_refresh_hz, 120);
  assert.equal(recovered.draft.hard.min_storage_gb, 256);
  assert.equal(recovered.draft.hard.min_ram_gb, 12);
  assert.equal(recovered.draft.hard.max_weight_g, 400);
  assert.ok(recovered.draft.soft.priorities.includes('portability'));

  const ranked = catEngine.rankCatalogCandidates({
    category: 'tablet',
    candidates: SYNTHETIC_CATALOG.tablet,
    hard: recovered.draft.hard,
    soft: recovered.draft.soft
  });
  assert.equal(ranked.top_candidates.length, 1);
  assert.equal(ranked.top_candidates[0].candidate.model_name, 'Legion Tab Y700');

  // Verify full boolean/OS/brand recovery when Gemini omits everything on laptop, earbuds, smartwatch
  const sparseLaptop = validator.validateAnalysisOutput(
    'purchase',
    { draft: { category: 'laptop', hard: {}, soft: {} }, questions: [], uncertainties: [] },
    '맥북 말고 윈도우만 RTX 외장그래픽 32기가 램 1TB 400만원 이하 코딩 게이밍 노트북',
    'laptop'
  );
  assert.deepEqual(sparseLaptop.draft.hard.excluded_brands, ['apple']);
  assert.equal(sparseLaptop.draft.hard.required_os, 'windows');
  assert.equal(sparseLaptop.draft.hard.require_discrete_gpu, true);
  assert.equal(sparseLaptop.draft.hard.min_ram_gb, 32);
  assert.equal(sparseLaptop.draft.hard.min_storage_gb, 1024);
  assert.equal(sparseLaptop.draft.hard.budget_max_krw, 4000000);
  assert.ok(sparseLaptop.draft.hard.usages.includes('coding'));
  assert.ok(sparseLaptop.draft.hard.usages.includes('gaming'));

  // Verify fine-grained feature signal matching (LDAC + multipoint earbuds outrank non-LDAC/non-multipoint even under premium intent)
  const ldacPrompt = '음질 끝판왕 LDAC 멀티포인트 되는 노캔 무선이어폰 비싸도 됨';
  const ldacRecovered = validator.validateAnalysisOutput(
    'purchase',
    { draft: { category: 'earbuds', hard: {}, soft: {} }, questions: [], uncertainties: [] },
    ldacPrompt,
    'earbuds'
  );
  assert.equal(ldacRecovered.draft.hard.require_anc, true);
  assert.equal(ldacRecovered.draft.soft.spending_intent, 'premium');
  const earbudsRanked = catEngine.rankCatalogCandidates({
    category: 'earbuds',
    candidates: SYNTHETIC_CATALOG.earbuds,
    purchaseConditions: {
      hard: ldacRecovered.draft.hard,
      soft: ldacRecovered.draft.soft,
      purchase_reason: ldacPrompt
    }
  });
  assert.equal(earbudsRanked.top_candidates[0].candidate.model_name, 'JBL Live Beam 3');

  // Verify slash RAM/storage ("16/512GB"), hybrid numeral budget ("1백5십만 언더"), "1kg대 초반", and contrast ("맥북보다는 윈도우")
  const hybridPrompt = '맥북보다는 윈도우 1백5십만 언더 16/512GB 1kg대 초반 코딩 노트북';
  const hybridRecovered = validator.validateAnalysisOutput(
    'purchase',
    { draft: { category: 'laptop', hard: {}, soft: {} }, questions: [], uncertainties: [] },
    hybridPrompt,
    'laptop'
  );
  assert.deepEqual(hybridRecovered.draft.hard.excluded_brands, ['apple']);
  assert.equal(hybridRecovered.draft.hard.budget_max_krw, 1500000);
  assert.equal(hybridRecovered.draft.hard.min_ram_gb, 16);
  assert.equal(hybridRecovered.draft.hard.min_storage_gb, 512);
  assert.equal(hybridRecovered.draft.hard.max_weight_g, 1350);
  assert.equal(hybridRecovered.draft.soft.preferred_os, 'windows');
});
