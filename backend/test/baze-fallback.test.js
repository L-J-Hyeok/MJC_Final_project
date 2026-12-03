'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const aiAdapter = require('../services/ai-adapter');

test('BAZE gateway uses gemini-4-hydrogen first and falls back to free Gemini model on credit exhaustion', async () => {
  const originalFetch = globalThis.fetch;
  const prevEnv = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    BAZE_API_KEY: process.env.BAZE_API_KEY,
    BAZE_MODEL: process.env.BAZE_MODEL,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL
  };

  try {
    process.env.AI_PROVIDER = 'gemini';
    process.env.BAZE_API_KEY = 'test-baze-key';
    process.env.BAZE_MODEL = 'gemini-4-hydrogen';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
    aiAdapter.resetBazeCooldown();
    aiAdapter.resetGeminiCircuitBreaker();

    const calledUrls = [];
    let bazeStatus = 200;

    globalThis.fetch = async (url) => {
      calledUrls.push(String(url));
      if (String(url).includes('mindlogic.ai')) {
        if (bazeStatus !== 200) {
          return {
            ok: false,
            status: bazeStatus,
            json: async () => ({ error: { message: 'Insufficient credits' } })
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  draft: {
                    common: { usages: ['camera'], spending_style: 'value' },
                    smartphone: { preferred_brands: ['samsung'], priorities: ['camera'] }
                  },
                  questions: [],
                  uncertainties: []
                })
              }
            }],
            usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }
          })
        };
      }

      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            finishReason: 'STOP',
            content: {
              parts: [{
                text: JSON.stringify({
                  draft: {
                    common: { usages: ['camera'], spending_style: 'value' },
                    smartphone: { preferred_brands: ['samsung'], priorities: ['camera'] }
                  },
                  questions: [],
                  uncertainties: []
                })
              }]
            }
          }],
          usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 40, totalTokenCount: 130 }
        })
      };
    };

    const adapter = aiAdapter.createAiAdapter();

    // 1. BAZE 정상 동작 시 gemini-4-hydrogen 우선 사용
    const res1 = await adapter.analyze({
      purpose: 'profile',
      text: '삼성 폰으로 사진 많이 찍고 가성비 좋아해요',
      existingProfile: {}
    });
    assert.equal(res1.model_name, 'gemini-4-hydrogen');
    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('mindlogic.ai'));

    // 2. BAZE 토큰/크레딧 소진(402) 시 기존 무료 Gemini 모델로 자동 폴백
    bazeStatus = 402;
    const res2 = await adapter.analyze({
      purpose: 'profile',
      text: '삼성 폰으로 사진 많이 찍고 가성비 좋아해요',
      existingProfile: {}
    });
    assert.equal(res2.model_name, 'gemini-3.5-flash-lite');
    assert.equal(calledUrls.length, 3);
    assert.ok(calledUrls[1].includes('mindlogic.ai'));
    assert.ok(calledUrls[2].includes('generativelanguage.googleapis.com'));

    // 3. 쿨다운 중에는 BAZE 재시도 없이 바로 무료 Gemini 모델 호출
    const res3 = await adapter.analyze({
      purpose: 'profile',
      text: '삼성 폰으로 사진 많이 찍고 가성비 좋아해요',
      existingProfile: {}
    });
    assert.equal(res3.model_name, 'gemini-3.5-flash-lite');
    assert.equal(calledUrls.length, 4);
    assert.ok(calledUrls[3].includes('generativelanguage.googleapis.com'));
  } finally {
    globalThis.fetch = originalFetch;
    aiAdapter.resetBazeCooldown();
    aiAdapter.resetGeminiCircuitBreaker();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
