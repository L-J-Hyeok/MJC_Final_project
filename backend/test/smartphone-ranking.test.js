'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateCandidateInput, buildEligibleReasons, kstDateString } = require('../services/smartphone-catalog');
const { mockRecommend } = require('../services/ai-adapter');
const { validateRecommendationOutput } = require('../services/recommendation-validator');
const { rankSmartphones, readMeasurements } = require('../services/smartphone-ranking');
const official = require('../data/smartphone-official-specs-2026-11-16.json');

const request = { expected_profile_version: 1, hard: { budget_max_krw: 800000, usages: ['gaming', 'camera'] } };

function phone(id, price, brand = 'samsung') {
  return {
    variant_id: id,
    smartphone_id: id,
    model_name: `Test phone ${id}`,
    domestic_model_number: `TEST-${id}`,
    storage_gb: 256,
    brand,
    os: brand === 'samsung' ? 'android' : 'ios',
    price: { total_krw: price, observation_id: id, eligible: true },
    eligible_reasons: [{ code: 'budget_headroom', field: 'total_krw', value: 800000 - price }]
  };
}

function measurement(score, fields = {}) {
  return {
    verified: true,
    score,
    series: 'test-series',
    version: '1',
    protocol: 'controlled-fixture',
    checked_at: '2026-11-12T00:00:00Z',
    source_url: 'https://example.invalid/fixture',
    ...fields
  };
}

function measurementMap() {
  return new Map([
    ['10', readMeasurements({ recommendation_evidence: {
      performance_by_variant: { 10: measurement(120) }, camera: measurement(45)
    } }, '10')],
    ['20', readMeasurements({ recommendation_evidence: {
      performance_by_variant: { 20: measurement(105) }, camera: measurement(85)
    } }, '20')],
    ['30', readMeasurements({ recommendation_evidence: {
      performance_by_variant: { 30: measurement(900) }, camera: measurement(900)
    } }, '30')]
  ]);
}

function officialRows() {
  return official.variants.map((option, index) => {
    const model = official.models.find(row => row.key === option.model_key);
    return {
      ...model, ...option,
      variant_id: String(index + 1), smartphone_id: String(index + 1),
      phone_verified: 1, variant_verified: 1, is_test: 0,
      launch_price_krw: option.launch_price.amount_krw,
      launch_price_metadata_json: { status: 'approved', source_url: model.source_refs.launch.url }
    };
  });
}

test('development camera comparison counts physical lenses, verifies the exact option and keeps measured evidence first', () => {
  const candidates = officialRows().map(row => ({
    ...row, price: { price_source: 'official_launch', development_only: true, budget_basis_krw: row.launch_price_krw }
  }));
  const options = {
    candidates, hard: { ...request.hard, budget_max_krw: 1800000 }, soft: { value_focus: 'camera' },
    allowDevelopmentPrices: true, ownedModels: [], measurements: new Map()
  };
  const ranked = rankSmartphones(options);
  assert.deepEqual(ranked.selectedIds, ['3', '4', '1']);
  assert.match(ranked.notes.get('3').reason, /공식 출고가 대비 후면 카메라 렌즈/);
  assert.match(ranked.notes.get('3').caution, /화질은 평가하지 않았습니다/);
  const oneInBudget = rankSmartphones({ ...options, hard: { ...options.hard, budget_max_krw: 990000 } });
  assert.deepEqual(oneInBudget.selectedIds, ['2']);
  assert.match(oneInBudget.notes.get('2').caution, /비교 가능한 카메라 자료/);
  assert.deepEqual(rankSmartphones({ ...options, allowDevelopmentPrices: false }).selectedIds, ['2', '3', '1']);
  assert.deepEqual(rankSmartphones({ ...options, soft: { value_focus: 'performance' } }).selectedIds, ['2', '3', '1']);
  const mismatched = candidates.map(row => row.variant_id === '3' ? { ...row, chipset: 'Different chipset' } : row);
  assert.deepEqual(rankSmartphones({ ...options, candidates: mismatched }).selectedIds, ['4', '1', '2']);
  const mixedPrices = candidates.map(row => row.variant_id === '3' ? {
    ...row, price: { price_source: 'verified_sale', total_krw: row.launch_price_krw }
  } : row);
  assert.deepEqual(rankSmartphones({ ...options, candidates: mixedPrices }).selectedIds, ['4', '1', '2']);
  const measurements = new Map([['1', { camera: measurement(100) }], ['2', { camera: measurement(80) }]]);
  assert.deepEqual(rankSmartphones({ ...options, measurements }).selectedIds, ['2', '1', '3']);
});

test('explicit value focus changes the winner using measured quality per price and excludes over-budget variants', () => {
  const candidates = [phone('10', 600000), phone('20', 750000, 'apple'), phone('30', 800001)];
  const run = value_focus => {
    const input = validateCandidateInput({ ...request, soft: { value_focus, preferred_brands: ['apple'] } }, { priorities: ['battery'] });
    return rankSmartphones({ candidates, ...input, spendingStyle: 'premium', measurements: measurementMap(), ownedModels: [] });
  };
  assert.deepEqual(run('performance').selectedIds, ['10', '20']);
  assert.deepEqual(run('camera').selectedIds, ['20', '10']);
  assert.match(run('camera').notes.get('20').reason, /가격 대비 카메라/);
  assert.throws(() => run('fake'), { code: 'INVALID_INPUT' });
});

test('quality per price can prefer the lower raw score and accepts the exact budget boundary', () => {
  const hard = { ...request.hard, budget_max_krw: 750000 };
  const candidates = [phone('10', 750000), phone('20', 500000)];
  const result = rankSmartphones({ candidates, hard, soft: { value_focus: 'performance' }, measurements: measurementMap(), ownedModels: [] });
  assert.deepEqual(result.selectedIds, ['20', '10']);
  assert.equal(buildEligibleReasons(candidates[0], { ...hard, min_storage_gb: null }, {}, null)[0].code, 'budget_limit_met');
});

test('unverified, wrong SKU and incompatible measurements do not affect ranks', () => {
  const untrusted = {
    recommendation_evidence: {
      performance_by_variant: { 20: measurement(1000) },
      camera: measurement(1000, { verified: false })
    }
  };
  assert.deepEqual(readMeasurements(JSON.stringify(untrusted), '10'), {});
  assert.deepEqual(readMeasurements('{broken', '10'), {});
  const measurements = measurementMap();
  measurements.get('20').camera.version = '2';
  const result = rankSmartphones({
    candidates: [phone('20', 750000), phone('10', 600000)],
    hard: request.hard, soft: { value_focus: 'camera' }, measurements, ownedModels: []
  });
  assert.deepEqual(result.selectedIds, ['10', '20']);
  assert.match(result.notes.get('10').caution, /비교 가능한 카메라 자료/);
});

test('owned devices help on a tie and an explicit preference takes precedence', () => {
  const options = {
    candidates: [phone('10', 700000), phone('20', 700000, 'apple')],
    hard: { ...request.hard, usages: ['communication'] },
    measurements: new Map(),
    ownedModels: [{ brand: 'apple', os: 'ios' }]
  };
  assert.deepEqual(rankSmartphones({ ...options, soft: {} }).selectedIds, ['20', '10']);
  assert.deepEqual(rankSmartphones({ ...options, soft: { preferred_brands: ['samsung'] } }).selectedIds, ['10', '20']);
});

test('explanation can neither reorder nor remove the locally selected candidates', () => {
  const context = {
    candidates_snapshot: [phone('20', 750000), phone('10', 600000)],
    server_ranked_variant_ids: ['20', '10'],
    purchase_conditions: { hard: request.hard, soft: { value_focus: 'camera' } },
    profile_snapshot: { common: { usages: ['camera'] } }
  };
  const response = mockRecommend({ aiContext: context }).output;
  assert.equal(validateRecommendationOutput(response, context).valid, true);
  assert.deepEqual(validateRecommendationOutput({ ...response, items: response.items.slice().reverse() }, context).errors, ['SERVER_RANK_MISMATCH']);
  assert.deepEqual(validateRecommendationOutput({ ...response, items: response.items.slice(1) }, context).errors, ['SERVER_RANK_MISMATCH']);
  assert.deepEqual(validateRecommendationOutput({ status: 'defer' }, context).errors, ['SERVER_RANK_MISMATCH']);
});

test('recommendation route filters and ranks fixtures via recommendation-ranker, stores the snapshot, and keeps measurement data private', async t => {
  const connection = require('../db/connection');
  const router = require('../routes/recommendations');
  const { normalizeMeasurement } = require('../services/smartphone-performance');
  const now = Date.now();
  const rankEvidence = measurementMap();
  const prices = [600000, 750000, 800001];
  const rows = prices.map((price, index) => {
    const id = String((index + 1) * 10);
    const candidate = phone(id, price);
    const { performance, camera } = rankEvidence.get(id);
    return {
      ...candidate,
      released_on_kr: kstDateString(new Date(now - 86400000)),
      variant_id: id, color: 'black', ram_gb: 8, weight_g: 160, refresh_hz: 60,
      battery_mah: 4000, screen_inches: 6, supports_5g: 1, wireless_charging: 1,
      phone_verified: 1, variant_verified: 1, is_test: 0,
      details_json: { recommendation_evidence: {
        performance_by_variant: { [id]: { ...performance, verified: true } },
        camera: { ...camera, verified: true }
      } }
    };
  });
  const measuredRows = rows.flatMap(row => {
    const { performance, camera } = rankEvidence.get(row.variant_id);
    const common = {
      smartphone_id: row.smartphone_id,
      variant_id: row.variant_id,
      unit: 'score',
      method_name: 'fixture-bench',
      method_version: '1',
      test_conditions: 'controlled-fixture',
      device_settings: 'default',
      source_name: 'FixtureLab',
      source_url: 'https://example.invalid/fixture',
      verification_status: 'verified',
      measured_on: '2026-11-12',
      checked_on: '2026-11-12'
    };
    return [
      normalizeMeasurement({ ...common, metric: 'cpu', measured_value: performance.score }, new Date(now)),
      normalizeMeasurement({ ...common, metric: 'camera_photo', measured_value: camera.score }, new Date(now))
    ];
  });
  const observations = rows.map((row, index) => ({
    id: row.variant_id, variant_id: row.variant_id, seller_name: 'Test seller',
    source_name: 'Fixture', source_url: 'https://example.invalid/fixture',
    amount_krw: prices[index], shipping_krw: 0,
    observed_at: new Date(now - 60000), expires_at: new Date(now + 3600000),
    unconditional: 1, in_stock: 1, is_new: 1, is_unlocked: 1
  }));
  const stored = [];
  const database = {
    transaction: async fn => fn({ LOCK: { UPDATE: true } }),
    models: {
      users: { findByPk: async () => ({ id: '1' }) },
      profiles: { findByPk: async () => ({
        version: 1, confirmed_at: new Date(now), common_json: { usages: ['gaming'], spending_style: 'value' }
      }) },
      smartphone_performance_measurements: {
        findAll: async () => observations.length ? measuredRows : []
      },
      recommendations: {
        create: async data => {
          const row = { ...data, id: String(stored.length + 1), update: async patch => Object.assign(row, patch) };
          stored.push(row);
          return row;
        },
        findOne: async ({ where }) => stored.find(row => row.id === where.id)
      }
    },
    query: async (sql, options) => {
      if (sql.includes('information_schema')) return [];
      if (sql.includes('FROM owned_devices')) {
        assert.equal(options.replacements.uid, '1');
        return [];
      }
      if (sql.includes('FROM price_observations')) return observations;
      return rows;
    }
  };
  t.mock.method(connection, 'getDatabase', () => database);
  router.setAiAdapter({ recommend: async ({ aiContext }) => {
    assert.equal(aiContext.candidates_snapshot.some(c => c.details_json || c.ranking_evidence), false);
    return mockRecommend({ aiContext });
  } });
  t.after(() => router.setAiAdapter());

  const handler = router.stack.find(layer => layer.route?.path === '/recommendations' && layer.route.methods.post).route.stack[0].handle;
  const run = (value_focus, hard = request.hard) => new Promise((resolve, reject) => {
    const response = { status: code => { assert.equal(code, 201); return response; }, json: resolve };
    handler({ session: { user_id: '1' }, body: { ...request, hard, soft: { value_focus } } }, response, reject);
  });
  const performance = (await run('performance', { budget_max_krw: 800000, usages: ['gaming'] })).data;
  const camera = (await run('camera', { budget_max_krw: 800000, usages: ['camera'] })).data;
  assert.deepEqual(performance.items.map(item => item.variant_id), ['10', '20']);
  assert.deepEqual(camera.items.map(item => item.variant_id), ['20', '10']);
  assert.equal(stored[1].input_snapshot.soft.value_focus, 'camera');
  assert.equal(stored[1].result_json.items[0].variant_id, '20');
  assert.equal(JSON.stringify(camera).includes('test-series'), false);

  const flags = ['NODE_ENV', 'ALLOW_DEVELOPMENT_PRICES'];
  const previousFlags = flags.map(key => process.env[key]);
  t.after(() => flags.forEach((key, index) => {
    if (previousFlags[index] === undefined) delete process.env[key];
    else process.env[key] = previousFlags[index];
  }));
  process.env.NODE_ENV = 'development';
  process.env.ALLOW_DEVELOPMENT_PRICES = 'true';
  rows.splice(0, rows.length, ...officialRows());
  observations.length = 0;
  const demo = (await run('camera', { budget_max_krw: 1800000, usages: ['camera'] })).data;
  assert.equal(demo.items.length, 3);
  assert.equal(demo.items[0].price.development_only, true);
  assert.ok(demo.items[0].uncertainties.some(text => /공식 출고가|카메라/.test(text)));
  assert.deepEqual(stored[2].result_json.items[0].uncertainties, demo.items[0].uncertainties);
});
