'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ranker = require('../services/recommendation-ranker');
const { buildProfilePreferenceAlternatives } = require('../services/profile-preference-alternatives');

function makeCandidate({ id, smartphoneId, brand, model, modelNo, os, price, battery = 4500, weight = 180, storage = 256, ram = 8 }) {
  return {
    variant_id: String(id),
    smartphone_id: String(smartphoneId),
    brand,
    model_name: model,
    domestic_model_number: modelNo,
    released_on_kr: '2025-02-01',
    os,
    chipset: brand === 'apple' ? 'Apple A18 Pro' : 'Snapdragon 8 Elite',
    screen_inches: 6.2,
    refresh_hz: 120,
    battery_mah: battery,
    weight_g: weight,
    supports_5g: true,
    wireless_charging: true,
    storage_gb: storage,
    ram_gb: ram,
    color: '블랙',
    verified: true,
    is_test: false,
    price: {
      price_source: 'verified_sale',
      purchase_verified: true,
      total_krw: price,
      amount_krw: price,
      observed_at: '2026-12-01T00:00:00.000Z',
      expires_at: '2026-12-31T00:00:00.000Z'
    }
  };
}

const SAMPLE_CANDIDATES = [
  makeCandidate({ id: 101, smartphoneId: 1, brand: 'samsung', model: 'Galaxy S25', modelNo: 'SM-S931N', os: 'Android', price: 1150000, battery: 4000, weight: 162, ram: 12 }),
  makeCandidate({ id: 102, smartphoneId: 2, brand: 'samsung', model: 'Galaxy S25+', modelNo: 'SM-S936N', os: 'Android', price: 1350000, battery: 4900, weight: 190, ram: 12 }),
  makeCandidate({ id: 201, smartphoneId: 3, brand: 'apple', model: 'iPhone 16 Pro', modelNo: 'A3293', os: 'iOS', price: 1450000, battery: 3582, weight: 199, ram: 8 }),
  makeCandidate({ id: 202, smartphoneId: 4, brand: 'apple', model: 'iPhone 16', modelNo: 'A3287', os: 'iOS', price: 1200000, battery: 3561, weight: 170, ram: 8 })
];

const APPLE_PROFILE = {
  common: { usages: ['video', 'camera'], spending_style: 'balanced', ecosystem: 'apple', mobility: 'medium' },
  smartphone: { preferred_brands: ['apple'], preferred_os: 'ios', priorities: ['camera'] }
};

test('NL-first: Apple profile requesting Galaxy recommends only Samsung in main items and offers Apple in collapsible alternatives', () => {
  const conditions = {
    purchase_reason: '150만원 이하 갤럭시 휴대폰 추천해줘',
    hard: { budget_max_krw: 1500000, usages: ['video'], allowed_brands: ['samsung', 'apple'] },
    soft: { preferred_brands: ['samsung'], priorities: [] }
  };
  const ranked = ranker.rankSmartphoneCandidates({
    candidates: SAMPLE_CANDIDATES,
    profile: APPLE_PROFILE,
    purchaseConditions: conditions,
    now: new Date('2026-12-03T00:00:00.000Z')
  });

  assert.equal(ranked.status, 'recommend');
  assert.ok(ranked.top_candidates.length >= 2);
  assert.ok(
    ranked.top_candidates.every(e => e.candidate.brand === 'samsung'),
    'Main recommendations must contain only requested brand (samsung) and never mix in Apple'
  );

  const alt = buildProfilePreferenceAlternatives({
    category: 'smartphone',
    profile: APPLE_PROFILE,
    hard: conditions.hard,
    soft: conditions.soft,
    purchaseReason: conditions.purchase_reason,
    rankedCandidates: ranked.ranked_candidates,
    shownIds: ranked.top_candidates.map(e => e.candidate.variant_id),
    limit: 2
  });

  assert.ok(alt, 'Profile preference alternatives should be generated when NL brand differs from profile');
  assert.deepEqual(alt.preferred_brands, ['apple']);
  assert.match(alt.prompt_text, /Apple/);
  assert.ok(alt.items.length >= 1 && alt.items.length <= 2);
  assert.ok(alt.items.every(i => i.brand === 'apple'));
});

test('NL-first: explicit brand exclusion ("애플 말고") suppresses profile preference alternatives', () => {
  const conditions = {
    purchase_reason: '애플 말고 150만원 이하 갤럭시 추천해줘',
    hard: { budget_max_krw: 1500000, usages: ['video'], excluded_brands: ['apple'] },
    soft: { preferred_brands: ['samsung'], priorities: [] }
  };
  const ranked = ranker.rankSmartphoneCandidates({
    candidates: SAMPLE_CANDIDATES,
    profile: APPLE_PROFILE,
    purchaseConditions: conditions,
    now: new Date('2026-12-03T00:00:00.000Z')
  });

  const alt = buildProfilePreferenceAlternatives({
    category: 'smartphone',
    profile: APPLE_PROFILE,
    hard: conditions.hard,
    soft: conditions.soft,
    purchaseReason: conditions.purchase_reason,
    rankedCandidates: ranked.ranked_candidates,
    shownIds: ranked.top_candidates.map(e => e.candidate.variant_id)
  });

  assert.equal(alt, null);
});

test('NL-first: gift query suppresses profile preference alternatives', () => {
  const conditions = {
    purchase_reason: '부모님 선물용 갤럭시 스마트폰 추천해줘',
    hard: { budget_max_krw: 1500000, usages: ['communication'] },
    soft: { preferred_brands: ['samsung'], priorities: [] }
  };
  const ranked = ranker.rankSmartphoneCandidates({
    candidates: SAMPLE_CANDIDATES,
    profile: APPLE_PROFILE,
    purchaseConditions: conditions,
    now: new Date('2026-12-03T00:00:00.000Z')
  });

  const alt = buildProfilePreferenceAlternatives({
    category: 'smartphone',
    profile: APPLE_PROFILE,
    hard: conditions.hard,
    soft: conditions.soft,
    purchaseReason: conditions.purchase_reason,
    rankedCandidates: ranked.ranked_candidates,
    shownIds: ranked.top_candidates.map(e => e.candidate.variant_id)
  });

  assert.equal(alt, null);
});

test('Profile fallback: when NL has no brand/OS mention, profile ecosystem applies normally and no duplicate alternative is shown', () => {
  const conditions = {
    purchase_reason: '150만원 이하 사진 잘 나오는 폰 추천해줘',
    hard: { budget_max_krw: 1500000, usages: ['camera'] },
    soft: { preferred_brands: [], priorities: [] }
  };
  const ranked = ranker.rankSmartphoneCandidates({
    candidates: SAMPLE_CANDIDATES,
    profile: APPLE_PROFILE,
    purchaseConditions: conditions,
    now: new Date('2026-12-03T00:00:00.000Z')
  });

  assert.equal(ranked.status, 'recommend');
  const alt = buildProfilePreferenceAlternatives({
    category: 'smartphone',
    profile: APPLE_PROFILE,
    hard: conditions.hard,
    soft: conditions.soft,
    purchaseReason: conditions.purchase_reason,
    rankedCandidates: ranked.ranked_candidates,
    shownIds: ranked.top_candidates.map(e => e.candidate.variant_id)
  });

  assert.equal(alt, null);
});
