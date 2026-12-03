'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const prefs = require('../services/device-preferences');
const member = require('../services/member-validation');
const engine = require('../services/catalog-recommendation-engine');
const ranker = require('../services/recommendation-ranker');
const { USAGES } = require('../services/usage-options');

const devices = {
  tablet: { preferred_brands: ['lenovo'], preferred_os: 'android', screen_size: 'large', min_storage_gb: 256, min_ram_gb: 8, max_weight_g: 600, pen: true, keyboard: false, priorities: ['writing', 'media'] },
  laptop: { preferred_brands: ['lg'], preferred_os: 'windows', weight_preference: 'light', screen_inches: 14, min_ram_gb: 16, cpu_family: 'intel_core', gpu: 'integrated', priorities: ['portability', 'performance'] },
  smartwatch: { preferred_brands: ['samsung'], compatible_os: 'android', size_preference: 'compact', case_size_mm: 40, max_weight_g: 40, min_battery_hours: 24, gps: true, health_sensors: true, water_resistance: true, priorities: ['fitness', 'battery'] },
  earbuds: { preferred_brands: ['sony'], wearing_type: 'in_ear', anc: true, min_battery_hours: 6, multipoint: true, codec: 'ldac', water_resistance: true, priorities: ['anc', 'connection', 'comfort'] },
  speaker: { preferred_brands: ['jbl'], usage_place: 'outdoor', max_weight_g: 1500, max_dimension_cm: 30, power_supply: 'battery', connectivity: 'bluetooth', min_battery_hours: 10, water_resistance: true, min_power_w: 20, priorities: ['portability', 'connection'] }
};
const phone = { preferred_brands: ['apple'], preferred_os: 'ios', priorities: ['battery', 'camera'], min_storage_gb: 512, screen_size: 'compact', max_weight_g: 180 };
const profile = { common: { usages: [...USAGES], spending_style: 'balanced', device_preferences: devices }, smartphone: phone };

test('legacy profiles and six independent device preferences validate without a schema migration', () => {
  const legacy = member.profile({ expected_version: 1, common: { usages: ['work'], spending_style: 'value' }, smartphone: {} });
  assert.deepEqual(legacy.smartphone_json, { preferred_brands: [], preferred_os: null, priorities: [] });
  assert.equal(legacy.common_json.device_preferences, undefined);
  const saved = member.profile({ expected_version: 1, common: profile.common, smartphone: phone });
  assert.deepEqual(saved.common_json.device_preferences, devices);
  assert.deepEqual(saved.smartphone_json, phone);
  assert.deepEqual(saved.common_json.usages, USAGES);
});

test('category-specific fields, enum values, units, numeric bounds and priority order are strict', () => {
  for (const [category, value] of [
    ['laptop', { preferred_os: 'ios' }], ['smartwatch', { min_storage_gb: 128 }],
    ['earbuds', { cpu_family: 'intel_core' }], ['speaker', { min_power_w: -1 }],
    ['laptop', { screen_inches: '14' }], ['laptop', { min_ram_gb: 16.5 }],
    ['smartwatch', { case_size_mm: 100 }], ['tablet', { pen: 'true' }],
    ['smartphone', { preferred_brands: null }], ['smartphone', { priorities: null }],
    ['tablet', { preferred_brands: ['apple', 'apple'] }], ['earbuds', { priorities: ['anc', 'anc'] }],
    ['speaker', { priorities: ['music', 'space', 'battery', 'output'] }], ['smartphone', { priorities: ['fitness'] }]
  ]) assert.throws(() => prefs.validatePreferences(category, value), { code: 'INVALID_INPUT' }, `${category}: ${JSON.stringify(value)}`);
  assert.throws(() => prefs.validateDeviceMap({ smartphone: {} }), { code: 'INVALID_INPUT' });
  assert.throws(() => prefs.validateDeviceMap(JSON.parse('{"__proto__":{}}')), { code: 'INVALID_INPUT' });
  assert.deepEqual(prefs.validatePreferences('laptop', { screen_inches: 13.3, priorities: ['battery', 'portability'] }).priorities, ['battery', 'portability']);
});

test('selected-category soft defaults never leak smartphone preferences or become hard filters', () => {
  const conditions = { hard: { budget_max_krw: 1000000 }, soft: {} };
  const input = structuredClone(conditions);
  for (const category of Object.keys(devices)) {
    const result = prefs.withDeviceDefaults(profile, category, conditions);
    assert.deepEqual(result.soft.preferred_brands, devices[category].preferred_brands);
    assert.deepEqual(result.hard, input.hard);
    assert.equal(result.soft.preferred_os, devices[category].preferred_os);
    const scoped = prefs.scopeProfile(profile, category);
    assert.deepEqual(scoped.smartphone, {});
    assert.deepEqual(Object.keys(scoped.common.device_preferences), [category]);
  }
  assert.deepEqual(conditions, input);
  assert.equal(prefs.withDeviceDefaults(profile, 'smartphone', conditions).soft.preferred_os, 'ios');
  assert.equal(prefs.scopeProfile(profile, 'smartphone').common.device_preferences, undefined);
});

test('explicit purchase brand, OS, specs, priorities and gift context override saved preferences', () => {
  const request = { hard: { required_os: 'macos' }, soft: { preferred_brands: ['apple'], priorities: ['display'] }, purchase_reason: '큰 화면의 맥북' };
  const result = prefs.withDeviceDefaults(profile, 'laptop', request);
  assert.deepEqual(result.soft, request.soft);
  const weights = { battery_portability: 0.2, cpu_gpu: 0.2, memory_storage: 0.2 };
  assert.deepEqual(prefs.applySavedPriorityWeights({ ...weights }, profile, 'laptop', request), weights);
  const explicit = { hard: {}, soft: {}, purchase_reason: '소니 무선이어폰만 추천해줘' };
  assert.equal(prefs.withDeviceDefaults(profile, 'earbuds', explicit).soft.preferred_brands, undefined);
  const phoneCand = { storage_gb: 512, screen_inches: 6.2, weight_g: 170 };
  assert.ok(prefs.preferenceMatchDelta(profile, 'smartphone', phoneCand) > 0);
  assert.equal(prefs.preferenceMatchDelta(profile, 'smartphone', phoneCand, { min_storage_gb: 128, min_screen_inches: 6.7, max_weight_g: 250 }), 0);
  assert.equal(prefs.preferenceMatchDelta(profile, 'smartphone', phoneCand, {}, {}, '부모님 선물용'), 0);
});

test('only known specifications produce bounded preference matches; reference-only fields never invent quality', () => {
  const watch = { case_size_mm: 40, weight_g: 30, battery_hours: 40, specifications: { gps: true, sensors: ['heart_rate'], compatible_os: ['android'], water_resistance: 'IP68' } };
  assert.ok(prefs.preferenceMatchDelta(profile, 'smartwatch', watch) > 0);
  assert.equal(prefs.preferenceMatchDelta(profile, 'smartwatch', {}), 0);
  const reference = { common: { device_preferences: { earbuds: { wearing_type: 'open_ear', priorities: ['music', 'comfort', 'call'] } } } };
  assert.equal(prefs.preferenceMatchDelta(reference, 'earbuds', { model_name: 'amazing audio' }), 0);
  const weights = { anc: 0.2, connectivity_codecs: 0.2 };
  assert.deepEqual(prefs.applySavedPriorityWeights({ ...weights }, reference, 'earbuds'), weights);
  const laptop = { options: { cpu: 'Intel Core Ultra 7', gpu: 'Intel Graphics' }, screen_inches: 14, weight_g: 1200, ram_gb: 16 };
  assert.ok(prefs.preferenceMatchDelta(profile, 'laptop', laptop) > 0);
});

test('actual ranking uses selected preferences while keeping eligible candidates and hard purchase constraints', () => {
  const candidates = ['apple', 'lg'].map((brand, index) => ({
    category: 'laptop', model_id: String(index + 1), sku_id: String(index + 1), variant_id: String(index + 1), brand, brand_lower: brand,
    model_name: `Laptop ${brand}`, released_on: '2026-09-01', storage_gb: 512, ram_gb: 16,
    screen_inches: 14, weight_g: 1200, specifications: { cpu: 'Intel Core Ultra 7', os: 'Windows 11', battery_wh: 60 }, options: {}, price: { amount_krw: 900000, price_source: 'danawa_reference' }
  }));
  const result = engine.rankCatalogCandidates({ category: 'laptop', profile, candidates, hard: { budget_max_krw: 1000000 }, soft: {} });
  assert.equal(result.top_candidates.length, 2);
  assert.equal(result.top_candidates[0].candidate.brand, 'lg');
  const explicit = engine.rankCatalogCandidates({ category: 'laptop', profile, candidates, hard: { budget_max_krw: 1000000, allowed_brands: ['apple'] }, soft: {} });
  assert.equal(explicit.top_candidates.length, 1);
  assert.equal(explicit.top_candidates[0].candidate.brand, 'apple');
  const phoneWeights = ranker.computeUserMetricWeights(profile, { hard: {}, soft: {} });
  assert.ok(phoneWeights.feature_preference > 0);
});

test('AI adapters receive only the active category and keep saved preferences out of mandatory conditions', async () => {
  const adapter = require('../services/ai-adapter').createAiAdapter({
    mockAnalyzeFn: async args => args,
    mockRecommendFn: async args => args
  });
  const result = await adapter.analyze({ purpose: 'purchase', text: '노트북 추천', category: 'laptop', existingProfile: profile });
  assert.deepEqual(result.existingProfile.smartphone, {});
  assert.deepEqual(Object.keys(result.existingProfile.common.device_preferences), ['laptop']);
  const rec = await adapter.recommend({ aiContext: { category: 'earbuds', profile_snapshot: profile } });
  assert.deepEqual(Object.keys(rec.aiContext.profile_snapshot.common.device_preferences), ['earbuds']);
  assert.deepEqual(rec.aiContext.profile_snapshot.smartphone, {});
});

test('profile HTTP save/reload, per-category reset, legacy updates and optimistic version conflicts preserve other devices', async () => {
  const express = require('express');
  const connection = require('../db/connection');
  const getDb = connection.getDatabase;
  const row = { version: 1, common_json: {}, smartphone_json: { _upgrade_state: { snoozed: true } }, confirmed_at: null,
    async update(values) { Object.assign(this, structuredClone(values)); return this; } };
  connection.getDatabase = () => ({ transaction: async fn => fn({ LOCK: { UPDATE: 'UPDATE' } }), models: { users: { findByPk: async () => ({ id: '1' }) }, profiles: { findByPk: async () => row } } });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.session = { user_id: '1' }; next(); });
  app.use('/api', require('../routes/member'));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/profile`;
  const save = body => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const payload = { expected_version: 1, common: profile.common, smartphone: phone };
    assert.equal((await save(payload)).status, 200);
    let loaded = (await (await fetch(url)).json()).data;
    assert.deepEqual(loaded.common.device_preferences, devices);
    assert.deepEqual(loaded.smartphone, phone);
    assert.equal(loaded.smartphone._upgrade_state, undefined);
    assert.deepEqual(row.smartphone_json._upgrade_state, { snoozed: true });
    assert.equal((await save(payload)).status, 409);
    loaded.common.device_preferences.laptop = {};
    assert.equal((await save({ expected_version: loaded.version, common: loaded.common, smartphone: loaded.smartphone })).status, 200);
    loaded = (await (await fetch(url)).json()).data;
    assert.deepEqual(loaded.common.device_preferences.laptop, {});
    assert.deepEqual(loaded.common.device_preferences.tablet, devices.tablet);
    assert.deepEqual(loaded.smartphone, phone);
    const { device_preferences: omitted, ...legacyCommon } = loaded.common;
    assert.equal((await save({ expected_version: loaded.version, common: legacyCommon, smartphone: loaded.smartphone })).status, 200);
    loaded = (await (await fetch(url)).json()).data;
    assert.deepEqual(loaded.common.device_preferences.tablet, devices.tablet);
    assert.deepEqual(loaded.common.usages, USAGES);
    assert.equal((await save({ expected_version: loaded.version, common: { ...loaded.common, device_preferences: { laptop: { screen_inches: '14' } } }, smartphone: phone })).status, 422);
  } finally {
    await new Promise(resolve => server.close(resolve));
    connection.getDatabase = getDb;
  }
});
