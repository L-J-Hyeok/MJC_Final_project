'use strict';

const fs = require('fs');
const path = require('path');
const imageMap = require('../data/product-image-map.json');

const PUBLIC_ROOT = path.resolve(__dirname, '../../front/public');
const COLOR_MAP_PATH = path.resolve(__dirname, '../../front/src/data/product-color-image-map.json');

const COLOR_MAP_STAT_TTL_MS = 5000;
const ASSET_VERIFY_TTL_MS = 30000;
const ASSET_CACHE_MAX = 2000;

let cachedColorMap = null;
let cachedColorMapMtimeMs = null;
let cachedColorMapCheckedAt = 0;
const verifiedAssetCache = new Map();

function getColorImageMap() {
  const now = Date.now();
  if (cachedColorMap && now - cachedColorMapCheckedAt < COLOR_MAP_STAT_TTL_MS) {
    return cachedColorMap;
  }
  try {
    const stat = fs.statSync(COLOR_MAP_PATH);
    cachedColorMapCheckedAt = now;
    if (!cachedColorMap || stat.mtimeMs !== cachedColorMapMtimeMs) {
      cachedColorMap = JSON.parse(fs.readFileSync(COLOR_MAP_PATH, 'utf8'));
      cachedColorMapMtimeMs = stat.mtimeMs;
    }
    return cachedColorMap;
  } catch {
    return { byModelColor: {}, colorAliases: {} };
  }
}

function normalizeModelKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\+/g, ' plus ')
    .replace(/wi-fi|wifi|bluetooth|anc/gi, '')
    .replace(/[^a-z0-9가-힣]+/g, '');
}

function normalizeColorKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '');
}

function resolveColorCandidates(color, colorAliases = {}) {
  const norm = normalizeColorKey(color);
  if (!norm) return [];
  const candidates = [norm];
  for (const [canonical, list] of Object.entries(colorAliases)) {
    if (!Array.isArray(list)) continue;
    const ck = normalizeColorKey(canonical);
    if (ck !== norm && !list.some(a => normalizeColorKey(a) === norm)) continue;
    for (const raw of [ck, ...list]) {
      const k = normalizeColorKey(raw);
      if (k && !candidates.includes(k)) candidates.push(k);
    }
  }
  return candidates;
}

function verifyLocalAsset(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/images/') || trimmed.includes('..')) return null;
  const now = Date.now();
  const cached = verifiedAssetCache.get(trimmed);
  if (cached && now - cached.checkedAt < ASSET_VERIFY_TTL_MS) {
    return cached.value;
  }
  const rel = trimmed.replace(/^\/+/, '').split('/').join(path.sep);
  const fullPath = path.resolve(PUBLIC_ROOT, rel);
  if (!fullPath.startsWith(PUBLIC_ROOT + path.sep)) return null;
  let resolved = null;
  try {
    resolved = fs.statSync(fullPath).isFile() ? trimmed : null;
  } catch {
    resolved = null;
  }
  if (verifiedAssetCache.size >= ASSET_CACHE_MAX) verifiedAssetCache.clear();
  verifiedAssetCache.set(trimmed, { value: resolved, checkedAt: now });
  return resolved;
}

function resolveProductColorImageUrl({ category, brand, model_number, model_name, color } = {}) {
  const cat = String(category || '').trim().toLowerCase();
  if (!cat) return null;
  const colorMap = getColorImageMap();
  const colorCandidates = resolveColorCandidates(color, colorMap.colorAliases);
  if (!colorCandidates.length) return null;

  const byModelColor = colorMap.byModelColor || {};
  const code = String(model_number || '').trim().toUpperCase();
  const brandKey = String(brand || '').trim().toLowerCase();
  const modelKey = normalizeModelKey(model_name);

  for (const ck of colorCandidates) {
    if (code) {
      const entry = byModelColor[`${cat}::${code}::${ck}`];
      const verified = verifyLocalAsset(typeof entry === 'string' ? entry : entry?.url);
      if (verified) return verified;
    }
    if (brandKey && modelKey) {
      const entry = byModelColor[`${cat}::${brandKey}::${modelKey}::${ck}`];
      const verified = verifyLocalAsset(typeof entry === 'string' ? entry : entry?.url);
      if (verified) return verified;
    }
  }
  return null;
}

function resolveProductFallbackUrl({ category, brand, model_number, model_name } = {}) {
  const cat = String(category || '').trim().toLowerCase();
  if (!cat) return null;

  const code = String(model_number || '').trim().toUpperCase();
  if (code) {
    const byCode = imageMap.byModelCode?.[`${cat}::${code}`];
    const verified = verifyLocalAsset(byCode);
    if (verified) return verified;
  }

  const brandKey = String(brand || '').trim().toLowerCase();
  const modelKey = normalizeModelKey(model_name);
  if (brandKey && modelKey) {
    const byName = imageMap.byBrandModel?.[`${cat}::${brandKey}::${modelKey}`];
    const verified = verifyLocalAsset(byName);
    if (verified) return verified;
  }

  return null;
}

function resolveProductImages(params = {}) {
  const variantImageUrl = params.color ? resolveProductColorImageUrl(params) : null;
  const imageUrl = variantImageUrl || resolveProductFallbackUrl(params);
  return { variant_image_url: variantImageUrl, image_url: imageUrl };
}

function resolveProductImageUrl(params = {}) {
  return resolveProductImages(params).image_url;
}

module.exports = {
  resolveProductImageUrl,
  resolveProductColorImageUrl,
  resolveProductImages,
  normalizeColorKey,
  normalizeModelKey
};
