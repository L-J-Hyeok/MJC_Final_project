'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveProductImageUrl,
  resolveProductColorImageUrl,
  normalizeColorKey
} = require('../services/product-image-resolver');

test('resolveProductColorImageUrl returns exact colorway render when available', () => {
  const s26Black = resolveProductColorImageUrl({
    category: 'smartphone',
    brand: 'samsung',
    model_number: 'SM-S942N',
    model_name: 'Galaxy S26',
    color: '블랙'
  });
  const s26Sky = resolveProductColorImageUrl({
    category: 'smartphone',
    brand: 'samsung',
    model_number: 'SM-S942N',
    model_name: 'Galaxy S26',
    color: '스카이 블루'
  });
  assert.equal(s26Black, '/images/official/variants/smartphone/sm-s942n/black.jpg');
  assert.equal(s26Sky, '/images/official/variants/smartphone/sm-s942n/skyblue.jpg');
  assert.notEqual(s26Black, s26Sky);
});

test('resolveProductColorImageUrl matches spacing/English color aliases cleanly', () => {
  assert.equal(normalizeColorKey(' 코발트  바이올렛 '), '코발트바이올렛');
  const viaEnglish = resolveProductColorImageUrl({
    category: 'smartphone',
    brand: 'apple',
    model_number: 'A3714',
    model_name: 'iPhone 18 Pro',
    color: 'Burgundy'
  });
  assert.equal(viaEnglish, '/images/official/variants/smartphone/a3714/burgundy.png');
});

test('resolveProductImageUrl prefers exact color image and falls back to model image for unmapped color', () => {
  const exact = resolveProductImageUrl({
    category: 'speaker',
    brand: 'JBL',
    model_number: 'FLIP 7',
    model_name: 'JBL Flip 7',
    color: '블루'
  });
  assert.equal(exact, '/images/official/variants/speaker/flip-7/blue.png');

  const fallback = resolveProductImageUrl({
    category: 'speaker',
    brand: 'JBL',
    model_number: 'FLIP 7',
    model_name: 'JBL Flip 7',
    color: '존재하지않는색상'
  });
  assert.equal(fallback, '/images/products/jbl-flip-7.png');
});
