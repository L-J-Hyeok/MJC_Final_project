'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeNaturalLanguage } = require('../services/nl-normalizer');
const nlParser = require('../services/nl-parser');

test('nl-normalizer normalizes colloquial cheapest expressions into budget_saver consistently', () => {
  const inputs = [
    '대박싼거 스마트폰 추천해줘',
    '존나 싼거 하나만 골라줘',
    '개싼거 아무거나',
    '최고로 싼거 노트북 추천',
    '가격 제일 안 나가는 태블릿',
    '무조건 저렴한 폰으로'
  ];
  for (const text of inputs) {
    assert.equal(nlParser.detectSpendingIntent(text), 'budget_saver', `Expected budget_saver for: ${text}`);
  }
});

test('nl-normalizer normalizes flagship/premium slang and value slang accurately', () => {
  for (const text of [
    '돈 상관없이 제일 쩌는 노트북',
    '스펙 끝판왕 스마트폰 추천',
    '플래그십 태블릿 추천해줘'
  ]) {
    assert.equal(nlParser.detectSpendingIntent(text), 'premium', `Expected premium for: ${text}`);
  }

  const valueNorm = normalizeNaturalLanguage('갓성비 혜자스러운 이어폰, 창렬 말고');
  assert.ok(valueNorm.normalizedText.includes('가성비 좋은'));
  assert.equal(valueNorm.signals.valueHint, true);
});

test('nl-normalizer + extractOrderedPriorities + detectNegations handle colloquial priority & anti-heavy slang', () => {
  const neg = nlParser.detectNegations('벽돌 같은거 말고 가벼운거');
  assert.equal(neg.dislikesHeavy, true);

  const prios = nlParser.extractOrderedPriorities('렉 없는 고성능에 배터리 괴물이고 깃털처럼 가벼운 노트북', 'laptop');
  assert.ok(prios.includes('performance'));
  assert.ok(prios.includes('battery'));
  assert.ok(prios.includes('portability'));

  const camDisplay = nlParser.extractOrderedPriorities('사진 잘 나오는 카메라랑 화면 쨍한 스마트폰', 'smartphone');
  assert.ok(camDisplay.includes('camera'));
  assert.ok(camDisplay.includes('display'));
});

test('full analyze + validator pipeline handles slang negations, slim-wrist watch, tablet pen/drawing, and budget typos', async (t) => {
  const prevAiProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'mock';
  t.after(() => {
    if (prevAiProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevAiProvider;
  });
  const { createAiAdapter } = require('../services/ai-adapter');
  const validator = require('../services/recommendation-validator');
  const ai = createAiAdapter({ env: { ...process.env, AI_PROVIDER: 'mock' } });

  // 1. "삼성꺼 말고" -> excluded_brands: ['samsung'], NOT preferred
  const tabExcl = await ai.analyze({ purpose: 'purchase', category: 'tablet', text: '삼성꺼 말고 깃털처럼 가벼운 태블릿', profile: {}, ownedDevices: [] });
  const tabExclVal = validator.validateAnalysisOutput('purchase', tabExcl.output, '삼성꺼 말고 깃털처럼 가벼운 태블릿', 'tablet');
  assert.deepEqual(tabExclVal.draft.hard.excluded_brands, ['samsung']);
  assert.ok(!tabExclVal.draft.soft.preferred_brands?.includes('samsung'));
  assert.ok(tabExclVal.draft.soft.priorities.includes('portability'));

  // 2. "80만원대 아패" + "굿노트 필기" -> apple + require_pen
  const ipadRes = await ai.analyze({ purpose: 'purchase', category: 'tablet', text: '인강이랑 굿노트 필기할 80만원대 아패 추천', profile: {}, ownedDevices: [] });
  const ipadVal = validator.validateAnalysisOutput('purchase', ipadRes.output, '인강이랑 굿노트 필기할 80만원대 아패 추천', 'tablet');
  assert.deepEqual(ipadVal.draft.soft.preferred_brands, ['apple']);
  assert.equal(ipadVal.draft.hard.require_pen, true);
  assert.equal(ipadVal.draft.hard.budget_min_krw, 700000);
  assert.equal(ipadVal.draft.hard.budget_max_krw, 900000);

  // 3. "100만원 안짝으로" -> budget_max_krw: 1000000
  const typoBudget = await ai.analyze({ purpose: 'purchase', category: 'smartphone', text: '갓성비 지리는 삼성 폰 100만원 안짝으로', profile: {}, ownedDevices: [] });
  const typoVal = validator.validateAnalysisOutput('purchase', typoBudget.output, '갓성비 지리는 삼성 폰 100만원 안짝으로', 'smartphone');
  assert.equal(typoVal.draft.hard.budget_max_krw, 1000000);

  // 4. "손목 얇아서 작은 워치" -> portability
  const watchRes = await ai.analyze({ purpose: 'purchase', category: 'smartwatch', text: '여친 선물용 40만원대 손목 얇아서 작은 워치', profile: {}, ownedDevices: [] });
  const watchVal = validator.validateAnalysisOutput('purchase', watchRes.output, '여친 선물용 40만원대 손목 얇아서 작은 워치', 'smartwatch');
  assert.ok(watchVal.draft.soft.priorities.includes('portability'));
});
