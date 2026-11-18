'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../services/smartphone-catalog');

test('T05: 3-year KST calendar release window and leap-day handling', () => {
  // Reference D = 2026-11-09 in KST -> [2023-11-09, 2026-11-09] inclusive
  const ref = new Date('2026-11-09T12:00:00+09:00');
  const win = catalog.releaseWindowKst(ref);
  assert.deepEqual(win, { minDate: '2023-11-09', maxDate: '2026-11-09' });

  assert.equal(catalog.isWithinReleaseWindow('2023-11-09', ref), true);
  assert.equal(catalog.isWithinReleaseWindow('2026-11-09', ref), true);
  assert.equal(catalog.isWithinReleaseWindow('2023-11-08', ref), false);
  assert.equal(catalog.isWithinReleaseWindow('2026-11-10', ref), false);
  assert.equal(catalog.isWithinReleaseWindow(null, ref), false);

  // Leap day D = 2028-02-29 -> target year 2025 is non-leap, minDate = 2025-02-28
  const leapWin = catalog.releaseWindowKst('2028-02-29');
  assert.deepEqual(leapWin, { minDate: '2025-02-28', maxDate: '2028-02-29' });
  assert.equal(catalog.isWithinReleaseWindow('2025-02-28', '2028-02-29'), true);
  assert.equal(catalog.isWithinReleaseWindow('2025-02-27', '2028-02-29'), false);
});

test('T06/T08/T15: last normal price retention, seller latest-normal rule, and shipping-included total', () => {
  const now = new Date('2026-11-09T12:00:00.000Z');
  const baseObs = {
    id: '10',
    variant_id: '100',
    source_name: 'TestSource',
    source_url: 'https://example.invalid/price',
    seller_name: 'SellerA',
    amount_krw: 997000,
    shipping_krw: 3000,
    observed_at: '2026-11-08T12:00:01.000Z', // 23h 59m 59s ago
    expires_at: '2026-11-09T12:00:01.000Z',
    conditions_text: '무조건 자급제 신품',
    unconditional: true,
    in_stock: true,
    is_new: true,
    is_unlocked: true
  };

  // Just under 24h -> eligible, total = 1,000,000
  const justUnder = catalog.evaluateObservation(baseObs, now);
  assert.equal(justUnder.eligible, true);
  assert.equal(justUnder.is_expired, false);
  assert.equal(justUnder.total_krw, 1000000);

  // An old expiry timestamp marks is_expired=true and purchase_verified=false,
  // while keeping retained_observation=true so the last normal price remains displayable.
  const exact24h = catalog.evaluateObservation({
    ...baseObs,
    observed_at: '2026-11-08T12:00:00.000Z',
    expires_at: '2026-11-09T12:00:00.000Z'
  }, now);
  assert.equal(exact24h.eligible, true);
  assert.equal(exact24h.retained_observation, true);
  assert.equal(exact24h.is_expired, true);
  assert.equal(exact24h.purchase_verified, false);

  // Fresh observation takes priority over an older expired observation; expired remains retained when alone
  const expiredOnlySelection = catalog.selectBestPrice([
    { ...baseObs, id: '11', observed_at: '2026-11-08T08:00:00.000Z', expires_at: '2026-11-09T08:00:00.000Z' }
  ], now);
  assert.ok(expiredOnlySelection.selected);
  assert.equal(expiredOnlySelection.selected.is_expired, true);
  assert.equal(expiredOnlySelection.selected.retained_observation, true);
  assert.equal(expiredOnlySelection.selected.purchase_verified, false);
  const freshOverExpired = catalog.selectBestPrice([
    { ...baseObs, id: '11', seller_name: 'SellerOld', amount_krw: 800000, shipping_krw: 0, observed_at: '2026-11-08T08:00:00.000Z', expires_at: '2026-11-09T08:00:00.000Z' },
    { ...baseObs, id: '12', seller_name: 'SellerFresh', amount_krw: 950000, shipping_krw: 0, observed_at: '2026-11-09T11:00:00.000Z', expires_at: '2026-11-10T11:00:00.000Z' }
  ], now);
  assert.equal(freshOverExpired.selected.seller_name, 'SellerFresh');
  assert.equal(freshOverExpired.selected.is_expired, false);

  // Future observed_at -> ineligible
  const futureObs = catalog.evaluateObservation({
    ...baseObs,
    observed_at: '2026-11-09T12:00:01.000Z',
    expires_at: '2026-11-10T12:00:01.000Z'
  }, now);
  assert.equal(futureObs.eligible, false);

  // Unknown shipping (null) -> ineligible
  const unknownShipping = catalog.evaluateObservation({ ...baseObs, shipping_krw: null }, now);
  assert.equal(unknownShipping.eligible, false);
  assert.equal(unknownShipping.total_krw, null);

  // Conditional discount / out of stock / used / carrier locked -> ineligible
  for (const flag of ['unconditional', 'in_stock', 'is_new', 'is_unlocked']) {
    const res = catalog.evaluateObservation({ ...baseObs, [flag]: false }, now);
    assert.equal(res.eligible, false, `Expected ${flag}=false to be ineligible`);
  }

  // An unusable new observation does not displace SellerA's last normal price.
  // If that older observation is explicitly invalidated, use SellerB instead.
  const observations = [
    {
      ...baseObs,
      id: '1',
      seller_name: 'SellerA',
      amount_krw: 900000,
      shipping_krw: 0,
      observed_at: '2026-11-09T08:00:00.000Z',
      expires_at: '2026-11-10T08:00:00.000Z',
      in_stock: true
    },
    {
      ...baseObs,
      id: '2',
      seller_name: 'SellerA',
      amount_krw: 900000,
      shipping_krw: 0,
      observed_at: '2026-11-09T10:00:00.000Z',
      expires_at: '2026-11-10T10:00:00.000Z',
      in_stock: false
    },
    {
      ...baseObs,
      id: '3',
      seller_name: 'SellerB',
      amount_krw: 947500,
      shipping_krw: 2500,
      observed_at: '2026-11-09T09:00:00.000Z',
      expires_at: '2026-11-10T09:00:00.000Z',
      in_stock: true
    }
  ];

  const best = catalog.selectBestPrice(observations, now);
  assert.ok(best.selected);
  assert.equal(best.selected.seller_name, 'SellerA');
  assert.equal(best.selected.total_krw, 900000);
  assert.equal(best.latest_by_seller.length, 2);
  const withoutInvalid = catalog.selectBestPrice([
    { ...observations[0], status: 'invalid' }, ...observations.slice(1)
  ], now);
  assert.equal(withoutInvalid.selected.seller_name, 'SellerB');
  assert.equal(withoutInvalid.selected.total_krw, 950000);
});

test('T07/T09/T14: hard vs soft condition validation, null spec rejection, and clarify questions', () => {
  // Missing budget or usages returns clarify questions, not 422
  const missingBudget = catalog.validateCandidateInput({
    expected_profile_version: 2,
    hard: { usages: ['video'] }
  });
  assert.equal(missingBudget.clarify_questions.length, 1);

  // Contradictory brand + OS returns clarify question
  const contradiction = catalog.validateCandidateInput({
    expected_profile_version: 2,
    hard: { budget_max_krw: 1000000, usages: ['video'], allowed_brands: ['samsung'], required_os: 'ios' }
  });
  assert.ok(contradiction.clarify_questions.length > 0);

  // Invalid type (string budget, invalid enum, unknown key) throws 422 INVALID_INPUT
  for (const invalid of [
    { expected_profile_version: 2, hard: { budget_max_krw: '1000000', usages: ['video'] } },
    { expected_profile_version: 2, hard: { budget_max_krw: 0, usages: ['video'] } },
    { expected_profile_version: 2, hard: { budget_max_krw: 1000000, usages: ['invalid_usage'] } },
    { expected_profile_version: 2, hard: { budget_max_krw: 1000000, usages: ['video'] }, unknown_field: true }
  ]) {
    assert.throws(() => catalog.validateCandidateInput(invalid), { code: 'INVALID_INPUT' });
  }

  // Hard condition matching: null spec fails when hard requirement is set, soft condition never filters out candidate
  const now = new Date('2026-11-09T12:00:00.000Z');
  const parsed = catalog.validateCandidateInput({
    expected_profile_version: 2,
    hard: {
      budget_max_krw: 1000000,
      usages: ['coding'],
      min_storage_gb: 256,
      max_weight_g: 200,
      min_refresh_hz: 120,
      require_5g: true,
      require_wireless_charging: true
    },
    soft: { preferred_brands: ['samsung'], preferred_os: 'android' }
  });

  const baseCandidate = {
    brand: 'apple', // Does not match soft preferred_brands=['samsung'], but MUST still pass hard filter
    phone_verified: true,
    variant_verified: true,
    domestic_model_number: 'A3102-KR',
    released_on_kr: '2025-09-20',
    os: 'ios',
    storage_gb: 256,
    weight_g: 187,
    refresh_hz: 120,
    supports_5g: true,
    wireless_charging: true,
    price: { eligible: true, total_krw: 1000000 }
  };

  assert.equal(catalog.matchesHardConditions(baseCandidate, parsed.hard, now), true);
  // 1 KRW over budget -> rejected
  assert.equal(catalog.matchesHardConditions({ ...baseCandidate, price: { eligible: true, total_krw: 1000001 } }, parsed.hard, now), false);
  // NULL weight when max_weight_g is required -> rejected
  assert.equal(catalog.matchesHardConditions({ ...baseCandidate, weight_g: null }, parsed.hard, now), false);
  // NULL wireless_charging when require_wireless_charging=true -> rejected
  assert.equal(catalog.matchesHardConditions({ ...baseCandidate, wireless_charging: null }, parsed.hard, now), false);
});

test('T10/T11/T12: eligible_reasons only include verified catalog comparisons and factual specs', () => {
  const candidate = {
    brand: 'samsung',
    os: 'android',
    storage_gb: 256,
    weight_g: 168,
    refresh_hz: 120,
    price: { eligible: true, total_krw: 890000 }
  };
  const hard = { budget_max_krw: 1000000, min_storage_gb: 256 };
  const soft = { preferred_brands: ['samsung'], preferred_os: 'android' };

  // Manual replacement device must NOT produce lighter_than_owned or higher_refresh_than_owned
  const manualOwned = {
    source: 'manual',
    product: null
  };
  const reasonsWithManual = catalog.buildEligibleReasons(candidate, hard, soft, manualOwned);
  assert.deepEqual(reasonsWithManual.map(r => r.code), [
    'storage_meets_requirement',
    'budget_headroom',
    'preferred_brand_match',
    'preferred_os_match'
  ]);

  // Verified catalog replacement device with heavier weight (200g) and lower refresh rate (60Hz)
  const catalogOwned = {
    source: 'catalog',
    product: { verified: true, weight_g: 200, refresh_hz: 60 }
  };
  const reasonsWithCatalog = catalog.buildEligibleReasons(candidate, hard, soft, catalogOwned);
  assert.deepEqual(reasonsWithCatalog.map(r => r.code), [
    'storage_meets_requirement',
    'budget_headroom',
    'preferred_brand_match',
    'preferred_os_match',
    'lighter_than_owned',
    'higher_refresh_than_owned'
  ]);
});

test('Price retention and expiration status: expired prices stay displayed as reference without purchase_verified', () => {
  const preview = require('../services/smartphone-price-preview');
  const now = new Date('2026-11-18T12:00:00.000Z');
  const row = {
    variant_id: '500',
    phone_verified: true,
    variant_verified: true,
    brand: 'samsung',
    model_name: 'Galaxy S25',
    storage_gb: 256,
    ram_gb: 12,
    color: '블랙'
  };

  // 1. Expired verified_sale stays displayed as retained reference_sale with is_expired=true & purchase_verified=false
  const expiredSale = {
    id: '501',
    variant_id: '500',
    source_name: 'TestSource',
    source_url: 'https://www.samsung.com/sec/smartphones/',
    seller_name: '삼성닷컴',
    amount_krw: 1090000,
    shipping_krw: 0,
    observed_at: '2026-11-16T12:00:00.000Z',
    expires_at: '2026-11-17T12:00:00.000Z',
    conditions_text: '무조건 자급제 신품',
    unconditional: true,
    in_stock: true,
    is_new: true,
    is_unlocked: true
  };
  const expiredPreview = preview.buildCandidatePriceObject(row, [expiredSale], { NODE_ENV: 'production' }, now);
  assert.ok(expiredPreview.selected);
  assert.equal(expiredPreview.selected.total_krw, 1090000);
  assert.equal(expiredPreview.selected.is_expired, true);
  assert.equal(expiredPreview.selected.retained_observation, true);
  assert.equal(expiredPreview.selected.purchase_verified, false);
  assert.equal(expiredPreview.selected.price_source, 'reference_sale');

  // selectPrice in production rejects expired or >24h TTL observations as verified_sale
  const freshSale = {
    ...expiredSale,
    id: '502',
    observed_at: '2026-11-18T10:00:00.000Z',
    expires_at: '2026-11-19T10:00:00.000Z'
  };
  const over24hTtlSale = {
    ...freshSale,
    id: '503',
    expires_at: '2026-11-20T10:00:00.000Z'
  };
  assert.equal(preview.selectPrice({ candidate: row, observations: [freshSale], environment: 'production', now }).price_source, 'verified_sale');
  assert.equal(preview.selectPrice({ candidate: row, observations: [expiredSale], environment: 'production', now }).price_source, null);
  assert.equal(preview.selectPrice({ candidate: row, observations: [over24hTtlSale], environment: 'production', now }).price_source, null);

  // 2. Expired danawa_reference stays displayed with is_expired=true & retained_observation=true
  const expiredDanawa = {
    id: '504',
    variant_id: '500',
    source_name: 'danawa-cli',
    source_url: 'https://prod.danawa.com/info/?pcode=12345678',
    seller_name: '다나와 기준 최저가',
    amount_krw: 980000,
    shipping_krw: null,
    observed_at: '2026-11-12T18:00:00.000Z',
    expires_at: '2026-11-13T18:00:00.000Z',
    conditions_text: '다나와 기준 최저가 [scope:capacity_common]',
    unconditional: false,
    in_stock: false,
    is_new: true,
    is_unlocked: true
  };
  const danawaPreview = preview.buildCandidatePriceObject(row, [expiredDanawa], { NODE_ENV: 'production' }, now);
  assert.ok(danawaPreview.selected);
  assert.equal(danawaPreview.selected.amount_krw, 980000);
  assert.equal(danawaPreview.selected.price_source, 'danawa_reference');
  assert.equal(danawaPreview.selected.is_expired, true);
  assert.equal(danawaPreview.selected.retained_observation, true);
  assert.equal(danawaPreview.selected.purchase_verified, false);
  assert.equal(catalog.effectiveBudgetPriceKrw(danawaPreview.selected, now), 980000);
});
