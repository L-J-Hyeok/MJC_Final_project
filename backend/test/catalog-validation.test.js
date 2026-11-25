'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { validateModel, validateSku } = require('../services/catalog-validation');
const memberVal = require('../services/member-validation');
const catalogEngine = require('../services/catalog-recommendation-engine');
const catalogUpgrade = require('../services/catalog-upgrade-advisor');

const baseMeta = {
  brand: 'FixtureCo',
  model_name: 'Fixture Model',
  model_number: 'FIX-001',
  released_on: '2025-05-01',
  weight_g: 250,
  official_product_url: 'https://example.invalid/product',
  source_name: 'Official Spec Fixture',
  source_url: 'https://example.invalid/specs',
  verified_at: new Date('2026-11-25T00:00:00Z'),
  publication_status: 'public',
  verification_status: 'verified'
};

function makeModel(category_code, specs_json, extra = {}) {
  return { ...baseMeta, category_code, specs_json, ...extra };
}

test('1. catalog-validation allows all engine-used specs_json fields across categories and rejects invalid types/bounds', () => {
  // Valid cases: 6 Track B fields + 3 audit-aligned fields
  assert.doesNotThrow(() => validateModel(makeModel('tablet', {
    chipset: 'Apple M4',
    screen_inches: 11,
    refresh_hz: 120,
    pen_supported: true,
    keyboard_supported: true,
    battery_wh: 31.29,
    display: 'Ultra Retina XDR OLED',
    os: 'iPadOS 18',
    ports: ['USB-C (Thunderbolt / USB 4)']
  })));

  assert.doesNotThrow(() => validateModel(makeModel('smartwatch', {
    compatible_os: ['Android 11+'],
    gps: true,
    sensors: ['심박수', 'ECG'],
    battery_mah: 425,
    battery_hours: 40,
    battery_condition: 'AOD 꺼짐, 일반 사용 기준 (제조사 공식)',
    water_resistance: '5ATM + IP68',
    screen_inches: 1.5,
    display: 'Super AMOLED'
  })));

  assert.doesNotThrow(() => validateModel(makeModel('earbuds', {
    anc: true,
    codecs: ['SBC', 'AAC', 'LDAC'],
    battery_hours: 8.5,
    case_battery_hours: 31.5,
    battery_condition: 'ANC ON',
    multipoint: true,
    transparency_mode: true,
    wireless_charging: true,
    water_resistance: 'IPX4',
    bluetooth_version: '5.3'
  })));

  // Speaker multipairing accepts both boolean and descriptive string
  assert.doesNotThrow(() => validateModel(makeModel('speaker', {
    power_w: 35,
    battery_hours: 24,
    battery_condition: '기본 모드 (제조사 공식)',
    multipairing: true,
    water_resistance: 'IP68',
    bluetooth_version: '5.4'
  })));
  assert.doesNotThrow(() => validateModel(makeModel('speaker', {
    power_w: 35,
    multipairing: 'Auracast'
  })));

  // Null values remain allowed for unconfirmed optional specs
  assert.doesNotThrow(() => validateModel(makeModel('tablet', { refresh_hz: null, os: null, ports: null })));
  assert.doesNotThrow(() => validateModel(makeModel('smartwatch', { battery_hours: null, battery_condition: null })));
  assert.doesNotThrow(() => validateModel(makeModel('earbuds', { case_battery_hours: null, multipoint: null, transparency_mode: null })));
  assert.doesNotThrow(() => validateModel(makeModel('speaker', { multipairing: null })));

  // Invalid types / ranges / calendar dates must still throw INVALID_INPUT
  const invalidCases = [
    makeModel('tablet', { refresh_hz: 0 }),
    makeModel('tablet', { refresh_hz: 1001 }),
    makeModel('tablet', { refresh_hz: '120' }),
    makeModel('tablet', { os: '' }),
    makeModel('tablet', { ports: [] }),
    makeModel('smartwatch', { battery_hours: -5 }),
    makeModel('smartwatch', { battery_hours: 1001 }),
    makeModel('smartwatch', { battery_condition: '   ' }),
    makeModel('earbuds', { case_battery_hours: 0 }),
    makeModel('earbuds', { case_battery_hours: '24' }),
    makeModel('earbuds', { multipoint: 'true' }),
    makeModel('earbuds', { transparency_mode: 1 }),
    makeModel('speaker', { multipairing: '' }),
    makeModel('speaker', { multipairing: 2 }),
    makeModel('speaker', { multipairing: ['Auracast'] }),
    makeModel('tablet', { unknown_key: true }),
    makeModel('tablet', { refresh_hz: 120 }, { released_on: '2025-02-30' })
  ];
  for (const bad of invalidCases) {
    assert.throws(() => validateModel(bad), { code: 'INVALID_INPUT' });
  }
});

test('2. All 90 Track B conditional enrichment entries pass catalog-validation.validateModel', () => {
  const condPath = path.join(__dirname, '../data/engine-enrichment-v2-conditional-2026-11-25.json');
  const dataset = JSON.parse(fs.readFileSync(condPath, 'utf8'));
  const updates = dataset.conditional_catalog_model_updates;
  assert.equal(updates.length, 90);

  for (const item of updates) {
    assert.doesNotThrow(
      () => validateModel(makeModel(item.category_code, item.specs_patch, {
        model_name: item.model_name,
        model_number: `TRACKB-${item.model_id}`
      })),
      `Expected Track B model_id=${item.model_id} (${item.category_code}: ${item.model_name}) to pass validateModel`
    );
  }
});

test('3. member-validation accepts multipairing pain point, boolean/string speaker multipairing, and battery_condition', () => {
  const speakerBool = memberVal.device({
    category: 'speaker',
    manual_brand: 'JBL',
    manual_model_name: 'Flip 7',
    pain_points: ['multipairing', 'power'],
    satisfied_aspects: ['water_resistance'],
    manual_specs_json: {
      power_w: 35,
      battery_hours: 14,
      battery_condition: '제조사 공식 기준',
      multipairing: true
    }
  });
  assert.equal(speakerBool.manual_specs_json.multipairing, true);
  assert.equal(speakerBool.manual_specs_json.battery_condition, '제조사 공식 기준');
  assert.deepEqual(speakerBool.manual_specs_json._device_meta.pain_points, ['multipairing', 'power']);

  const speakerText = memberVal.device({
    category: 'speaker',
    manual_brand: 'JBL',
    manual_model_name: 'Charge 6',
    manual_specs_json: { multipairing: 'Auracast' }
  });
  assert.equal(speakerText.manual_specs_json.multipairing, 'Auracast');

  const watchDev = memberVal.device({
    category: 'smartwatch',
    manual_brand: 'Samsung',
    manual_model_name: 'Galaxy Watch7',
    manual_specs_json: {
      battery_hours: 40,
      battery_condition: 'AOD 꺼짐, 일반 사용 기준 (제조사 공식)'
    }
  });
  assert.equal(watchDev.manual_specs_json.battery_condition, 'AOD 꺼짐, 일반 사용 기준 (제조사 공식)');

  assert.throws(() => memberVal.device({
    category: 'speaker',
    manual_brand: 'JBL',
    manual_model_name: 'Bad',
    manual_specs_json: { multipairing: 123 }
  }), { code: 'INVALID_INPUT' });
});

test('4. Recommendation input allows earbuds wireless_dongle connectivity and upgrade advisor handles case_battery_hours & boolean multipairing cleanly', () => {
  // connectivity: wireless_dongle accepted by both validateSku and recommendation input
  assert.doesNotThrow(() => validateSku({
    category_code: 'earbuds',
    sku_code: 'DONGLE-SKU',
    connectivity: 'wireless_dongle',
    options_json: {},
    source_name: baseMeta.source_name,
    source_url: baseMeta.source_url,
    verified_at: baseMeta.verified_at,
    publication_status: 'public',
    verification_status: 'verified'
  }));
  const parsedInput = catalogEngine.validateCatalogRecommendationInput({
    category: 'earbuds',
    expected_profile_version: 1,
    hard: { budget_max_krw: 300000, usages: ['gaming'], connectivity: 'wireless_dongle' }
  });
  assert.equal(parsedInput.hard.connectivity, 'wireless_dongle');

  // Earbuds case_battery_hours comparison works even when candidate has it in specifications
  const ownedBuds = {
    category: 'earbuds',
    model_id: '1',
    sku_id: '10',
    brand: 'Samsung',
    model_name: 'Galaxy Buds2 Pro',
    verified: true,
    battery_hours: 5,
    case_battery_hours: 18,
    specifications: { anc: true, battery_hours: 5, case_battery_hours: 18, battery_condition: 'ANC ON', multipoint: false }
  };
  const nextBuds = {
    category: 'earbuds',
    model_id: '2',
    sku_id: '20',
    brand: 'Sony',
    model_name: 'WF-1000XM5',
    verified: true,
    battery_hours: 8,
    case_battery_hours: 24,
    specifications: { anc: true, battery_hours: 8, case_battery_hours: 24, battery_condition: 'ANC ON', multipoint: true },
    price: { amount_krw: 289000, currency: 'KRW', seller_name: '다나와 기준 최저가' }
  };
  const budsComp = catalogUpgrade.compareCatalogOwnedAndCandidate('earbuds', ownedBuds, nextBuds);
  assert.equal(budsComp.fields.case_battery_hours.status, 'verified_comparison');
  assert.equal(budsComp.fields.case_battery_hours.current, 18);
  assert.equal(budsComp.fields.case_battery_hours.candidate, 24);
  assert.ok(budsComp.improved_needs.includes('multipoint'));

  // Speaker boolean multipairing=true must not print "(true)"
  const ownedSpeaker = {
    category: 'speaker',
    model_id: '3',
    sku_id: '30',
    brand: 'Fixture',
    model_name: 'Old Speaker',
    verified: true,
    power_w: 20,
    specifications: { power_w: 20, multipairing: false }
  };
  const nextSpeaker = {
    category: 'speaker',
    model_id: '4',
    sku_id: '40',
    brand: 'JBL',
    model_name: 'JBL Flip 7',
    verified: true,
    power_w: 35,
    specifications: { power_w: 35, multipairing: true },
    price: { amount_krw: 179000, currency: 'KRW', seller_name: '다나와 기준 최저가' }
  };
  const spkComp = catalogUpgrade.compareCatalogOwnedAndCandidate('speaker', ownedSpeaker, nextSpeaker);
  assert.ok(spkComp.improved_needs.includes('multipairing'));
  assert.ok(!spkComp.improvements.some(msg => msg.includes('(true)')), `Unexpected boolean interpolation: ${spkComp.improvements.join('; ')}`);

  // Smartwatch battery_hours comparison with matching battery_condition
  const ownedWatch = {
    category: 'smartwatch',
    model_id: '5',
    sku_id: '50',
    brand: 'Samsung',
    model_name: 'Galaxy Watch7',
    verified: true,
    battery_hours: 40,
    specifications: { battery_hours: 40, battery_condition: 'AOD 꺼짐, 일반 사용 기준 (제조사 공식)', compatible_os: ['Android'] }
  };
  const nextWatch = {
    category: 'smartwatch',
    model_id: '6',
    sku_id: '60',
    brand: 'Samsung',
    model_name: 'Galaxy Watch Ultra',
    verified: true,
    battery_hours: 80,
    specifications: { battery_hours: 80, battery_condition: 'AOD 꺼짐, 일반 사용 기준 (제조사 공식)', compatible_os: ['Android'] },
    price: { amount_krw: 699000, currency: 'KRW', seller_name: '다나와 기준 최저가' }
  };
  const watchComp = catalogUpgrade.compareCatalogOwnedAndCandidate('smartwatch', ownedWatch, nextWatch);
  assert.equal(watchComp.fields.battery_hours.status, 'verified_comparison');
  assert.equal(watchComp.fields.battery_hours.direction, 'improved');
  assert.ok(watchComp.improved_needs.includes('battery'));
});
