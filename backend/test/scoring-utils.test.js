'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isPlainObject,
  clamp01,
  toFiniteNumber,
  normalizeWeights,
  computeWeightedScore
} = require('../services/scoring-utils');

test('isPlainObject distinguishes plain objects from arrays, null, and primitives', () => {
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject({ a: 1 }), true);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject(undefined), false);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject('str'), false);
  assert.equal(isPlainObject(42), false);
});

test('clamp01 bounds finite numbers to [0, 1] and maps non-finite values to 0', () => {
  assert.equal(clamp01(-0.5), 0);
  assert.equal(clamp01(0), 0);
  assert.equal(clamp01(0.42), 0.42);
  assert.equal(clamp01(1), 1);
  assert.equal(clamp01(2.5), 1);
  assert.equal(clamp01(NaN), 0);
  assert.equal(clamp01(Infinity), 0);
  assert.equal(clamp01(-Infinity), 0);
});

test('toFiniteNumber parses numeric strings/numbers and rejects empty/null/non-finite values', () => {
  assert.equal(toFiniteNumber(120), 120);
  assert.equal(toFiniteNumber('6.7'), 6.7);
  assert.equal(toFiniteNumber(0), 0);
  assert.equal(toFiniteNumber(null), null);
  assert.equal(toFiniteNumber(undefined), null);
  assert.equal(toFiniteNumber(''), null);
  assert.equal(toFiniteNumber('abc'), null);
  assert.equal(toFiniteNumber(Infinity), null);
});

test('normalizeWeights clamps negative weights to 0 and normalizes sum to 1.0', () => {
  const normalized = normalizeWeights({ a: 0.5, b: -0.2, c: 1.5 });
  assert.equal(normalized.b, 0);
  assert.equal(normalized.a, 0.25);
  assert.equal(normalized.c, 0.75);
  assert.equal(Number((normalized.a + normalized.b + normalized.c).toFixed(6)), 1);

  const allZero = normalizeWeights({ a: 0, b: -1 });
  assert.deepEqual(allZero, { a: 0, b: 0 });
});

test('computeWeightedScore handles missing specs with coverageFloor without substituting 0', () => {
  const weights = { budget_fit: 0.5, display: 0.25, battery: 0.25, feature_preference: 0.1 };
  // Full coverage (excluding optional null feature_preference)
  const full = computeWeightedScore(
    { budget_fit: 0.8, display: 0.8, battery: 0.8, feature_preference: null },
    weights,
    { coverageFloor: 0.75 }
  );
  assert.equal(full, 0.8);

  // Sparse specs: only budget_fit available (0.5 / 1.0 = 0.5 coverageRatio)
  const sparsePhone = computeWeightedScore(
    { budget_fit: 1.0, display: null, battery: undefined, feature_preference: null },
    weights,
    { coverageFloor: 0.75 }
  );
  // 1.0 * (0.75 + 0.25 * 0.5) = 0.875
  assert.equal(sparsePhone, 0.875);

  const sparseCatalog = computeWeightedScore(
    { budget_fit: 1.0, display: null, battery: NaN, feature_preference: null },
    weights,
    { coverageFloor: 0.78 }
  );
  // 1.0 * (0.78 + 0.22 * 0.5) = 0.89
  assert.equal(sparseCatalog, 0.89);

  // All metrics missing returns 0
  assert.equal(computeWeightedScore({ budget_fit: null, display: null }, { budget_fit: 0.5, display: 0.5 }), 0);
});
