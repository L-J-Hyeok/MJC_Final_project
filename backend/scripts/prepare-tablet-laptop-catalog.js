'use strict';

const assert = require('node:assert/strict');
const catalog = require('../data/tablet-laptop-catalog-2026-11-16.json');

const variantTypes = {
  tablet: ['wifi', 'cellular_lte', 'cellular_5g'],
  laptop: ['clamshell', 'convertible']
};
const manufacturerHosts = {
  apple: ['www.apple.com', 'support.apple.com'],
  samsung: ['www.samsung.com', 'news.samsung.com', 'samsung.aiibook.net']
};

function textField(value, maxLength) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength &&
    value === value.trim().normalize('NFC') && !/[\u0000-\u001f\u007f]/u.test(value);
}

function officialSources(refs, required, allowedHosts) {
  assert.ok(refs && typeof refs === 'object' && !Array.isArray(refs) && refs[required], 'MISSING_SOURCE');
  for (const link of Object.values(refs)) {
    assert.ok(textField(link, 2048) && URL.canParse(link), 'INVALID_SOURCE_URL');
    const url = new URL(link);
    assert.ok(url.protocol === 'https:' && allowedHosts.includes(url.hostname) &&
      !url.username && !url.password && !url.port, 'UNAPPROVED_SOURCE');
  }
}

function unique(set, value, error) {
  assert.ok(!set.has(value), error);
  set.add(value);
}

function validateCatalog(data) {
  assert.equal(data.schema_version, 1);
  assert.equal(data.market, 'KR');
  assert.equal(data.mode, 'offline_preparation_only');
  assert.equal(data.production_approved, false);
  assert.match(data.checked_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(data.checked_at).toISOString().slice(0, 10), data.checked_at);

  const modelKeys = new Set();
  const modelNames = new Set();
  for (const model of data.models) {
    assert.ok(Object.hasOwn(variantTypes, model.category) && Object.hasOwn(manufacturerHosts, model.brand), 'INVALID_MODEL_CATEGORY_OR_BRAND');
    assert.ok(textField(model.model_key, 80) && /^[a-z0-9-]+$/.test(model.model_key), 'INVALID_MODEL_KEY');
    assert.ok(textField(model.model_name, 120), 'INVALID_MODEL_NAME');
    unique(modelKeys, model.model_key, 'DUPLICATE_MODEL_KEY');
    unique(modelNames, JSON.stringify([model.category, model.brand, model.model_name.toLowerCase()]), 'DUPLICATE_MODEL_NAME');
    officialSources(model.source_refs, 'specs', manufacturerHosts[model.brand]);
  }

  const optionKeys = new Set();
  const optionFacts = new Set();
  const skus = new Set();
  for (const option of data.variants) {
    const parent = data.models.find(model => model.model_key === option.model_key);
    assert.ok(parent && variantTypes[parent.category].includes(option.variant_type), 'OPTION_CATEGORY_MISMATCH');
    assert.ok(textField(option.variant_key, 100) && /^[a-z0-9-]+$/.test(option.variant_key), 'INVALID_OPTION_KEY');
    assert.ok(textField(option.domestic_model_number, 80) && textField(option.color, 40), 'INVALID_OPTION_IDENTITY');
    assert.ok(Number.isInteger(option.storage_gb) && option.storage_gb > 0 && option.storage_gb <= 4294967295, 'INVALID_STORAGE');
    assert.ok(option.ram_gb === null || (Number.isInteger(option.ram_gb) && option.ram_gb > 0 && option.ram_gb <= 65535), 'INVALID_MEMORY');
    assert.ok(option.chipset === null || textField(option.chipset, 120), 'INVALID_CHIPSET');
    assert.ok(parent.category !== 'laptop' || (option.chipset && option.ram_gb), 'LAPTOP_SPECS_REQUIRED');
    assert.ok(option.os === null || textField(option.os, 16), 'INVALID_OS');
    unique(optionKeys, option.variant_key, 'DUPLICATE_OPTION_KEY');
    unique(optionFacts, JSON.stringify([option.model_key, option.domestic_model_number.toUpperCase(),
      option.variant_type, option.storage_gb, option.color.toLowerCase(), option.chipset?.toLowerCase() || '',
      option.ram_gb || 0, option.os?.toLowerCase() || '']), 'DUPLICATE_OPTION');
    if (option.retail_sku !== null) {
      assert.ok(textField(option.retail_sku, 80), 'INVALID_RETAIL_SKU');
      unique(skus, JSON.stringify([option.model_key, option.retail_sku.toUpperCase()]), 'DUPLICATE_RETAIL_SKU');
    }
    officialSources(option.source_refs, 'configuration', manufacturerHosts[parent.brand]);
    if (option.certification !== null) {
      const { number, model_role, registry_url } = option.certification;
      assert.match(number, /^R-[A-Z]-[A-Z0-9-]+$/);
      if (model_role === 'manufacturer_declared') assert.equal(registry_url, null);
      else {
        assert.ok(['primary', 'derived'].includes(model_role), 'INVALID_CERTIFICATION_ROLE');
        officialSources({ registry: registry_url }, 'registry', ['www.rra.go.kr']);
        assert.equal(new URL(registry_url).searchParams.get('key_no'), number);
      }
    }
  }
  return {
    models: modelKeys.size,
    tablet_variants: data.variants.filter(row => variantTypes.tablet.includes(row.variant_type)).length,
    laptop_variants: data.variants.filter(row => variantTypes.laptop.includes(row.variant_type)).length
  };
}

if (require.main === module) console.log(JSON.stringify(validateCatalog(catalog), null, 2));
module.exports = { validateCatalog };
