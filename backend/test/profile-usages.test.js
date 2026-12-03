'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { USAGES, rankingUsages } = require('../services/usage-options');
const member = require('../services/member-validation');
const smartphone = require('../services/smartphone-catalog');
const engine = require('../services/catalog-recommendation-engine');
const validator = require('../services/recommendation-validator');
const parser = require('../services/nl-parser');

test('all ten purposes survive profile and six-category purchase validation', () => {
  const input = { expected_version: 1, common: { usages: [...USAGES], spending_style: 'balanced' }, smartphone: {} };
  assert.deepEqual(member.profile(input).common_json.usages, USAGES);
  const request = { expected_profile_version: 1, hard: { budget_max_krw: 1000000, usages: [...USAGES] } };
  assert.deepEqual(smartphone.validateCandidateInput(request).hard.usages, USAGES);
  for (const category of engine.COMMON_CATEGORIES) {
    assert.deepEqual(engine.validateCatalogRecommendationInput(request, category).hard.usages, USAGES);
  }
  for (const usages of [[], ['music', 'music'], ['unknown'], [...USAGES, 'music']]) {
    assert.throws(() => member.profile({ ...input, common: { ...input.common, usages } }), { code: 'INVALID_INPUT' });
  }
  assert.deepEqual(member.profile({ ...input, common: { ...input.common, usages: ['work', 'video'] } }).common_json.usages, ['work', 'video']);
});

test('AI validation and conversation merge preserve ten purposes without truncation', () => {
  const common = { usages: [...USAGES], spending_style: 'balanced' };
  const profile = validator.validateAnalysisOutput('profile', { draft: { common, smartphone: {} } });
  assert.deepEqual(profile.draft.common.usages, USAGES);
  const legacyMapping = validator.validateAnalysisOutput('profile', { draft: { common: { usages: ['video'] }, smartphone: {} } }, '음악 감상을 해요');
  assert.ok(legacyMapping.draft.common.usages.includes('music'));
  const purchase = validator.validateAnalysisOutput('purchase', { draft: { hard: { usages: [...USAGES] }, soft: {} } });
  assert.deepEqual(purchase.draft.hard.usages, USAGES);
  const merged = parser.applyNaturalLanguageRefinement({ hard: { usages: USAGES.slice(0, 6) }, soft: {} }, '음악 감상, 학습, 운동, 디자인도 해요', 'smartphone');
  assert.deepEqual(merged.draft.hard.usages, USAGES);
});

test('mock AI and canonical parser recognize each new purpose and exclude negated purposes', async () => {
  const adapter = require('../services/ai-adapter').createAiAdapter();
  for (const [usage, text] of [['music', '음악 감상'], ['study', '학습과 필기'], ['fitness', '운동과 건강 관리'], ['creative', '디자인과 콘텐츠 제작']]) {
    assert.ok(parser.extractCanonicalConstraints(text, 'smartphone').hard.usages.includes(usage));
    for (const purpose of ['profile', 'purchase']) {
      const result = await adapter.analyze({ purpose, text }, { AI_PROVIDER: 'mock' });
      const draft = validator.validateAnalysisOutput(purpose, result.output, text).draft;
      assert.ok((draft.common || draft.hard).usages.includes(usage), `${purpose}: ${usage}`);
    }
    assert.ok(parser.detectNegations(`${text.split('과')[0]}은 제외`).negatedUsages.has(usage));
  }
});

test('study and creation reuse productivity metrics without changing original inputs or adding audio scores', () => {
  const original = ['music', 'fitness', 'study', 'creative', 'work'];
  assert.deepEqual(new Set(rankingUsages(original)), new Set(original));
  assert.deepEqual(original, ['music', 'fitness', 'study', 'creative', 'work']);
  assert.deepEqual(rankingUsages(['study']), ['study', 'work']);
  assert.deepEqual(rankingUsages(['creative']), ['creative', 'work']);
  const profile = { common: { spending_style: 'balanced' } };
  const studyWeights = engine.computeCategoryWeights('laptop', profile, { usages: ['study'] });
  const workWeights = engine.computeCategoryWeights('laptop', profile, { usages: ['work'] });
  assert.deepEqual(studyWeights, workWeights);
});

test('profile HTTP save and fresh GET retain new purposes and legacy mobility semantics', async () => {
  const express = require('express');
  const connection = require('../db/connection');
  const originalGetDb = connection.getDatabase;
  const row = {
    version: 1, common_json: { usages: ['work'], spending_style: 'value', mobility: 'high' },
    smartphone_json: {}, confirmed_at: new Date(),
    async update(values) { Object.assign(this, structuredClone(values)); return this; }
  };
  connection.getDatabase = () => ({
    transaction: async fn => fn({ LOCK: { UPDATE: 'UPDATE' } }),
    models: { users: { findByPk: async () => ({ id: '1' }) }, profiles: { findByPk: async () => row } }
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.session = { user_id: '1' }; next(); });
  app.use('/api', require('../routes/member'));
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: { code: err.code } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/profile`;
    const before = (await (await fetch(url)).json()).data;
    const payload = { expected_version: before.version, common: { ...before.common, usages: [...USAGES] }, smartphone: {} };
    const saved = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    assert.equal(saved.status, 200);
    const fresh = (await (await fetch(url)).json()).data;
    assert.deepEqual(fresh.common.usages, USAGES);
    assert.equal(fresh.version, 2);
    assert.equal(fresh.common.mobility, 'high');
    assert.ok(fresh.confirmed_at);
  } finally {
    await new Promise(resolve => server.close(resolve));
    connection.getDatabase = originalGetDb;
  }
});
