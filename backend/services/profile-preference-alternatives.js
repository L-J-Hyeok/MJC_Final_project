'use strict';

const { getPreferences } = require('./device-preferences');
const { isGiftQuery } = require('./nl-parser');

const BRAND_LABELS = Object.freeze({
  samsung: '삼성',
  apple: 'Apple',
  lg: 'LG',
  lenovo: '레노버',
  asus: 'ASUS',
  hp: 'HP',
  dell: 'Dell',
  acer: 'Acer',
  msi: 'MSI',
  sony: '소니',
  bose: '보스',
  sennheiser: '젠하이저',
  jbl: 'JBL',
  'harman kardon': 'Harman Kardon'
});

function formatBrandLabel(brand, ecosystemHint = null) {
  const b = String(brand || '').toLowerCase();
  if (b === 'apple' && ecosystemHint === 'apple') return 'Apple(iOS)';
  if (b === 'samsung' && ecosystemHint === 'android') return '삼성(Android)';
  return BRAND_LABELS[b] || brand;
}

function resolveProfilePreferredBrands(category, profile = {}) {
  const common = profile?.common || {};
  const smartphone = getPreferences(profile, category);
  if (category !== 'smartphone' && smartphone.preferred_brands?.length) {
    return { brands: [...smartphone.preferred_brands], ecosystemHint: null };
  }
  const brands = [];
  let ecosystemHint = null;

  if (category === 'smartphone') {
    if (Array.isArray(smartphone.preferred_brands) && smartphone.preferred_brands.length > 0) {
      for (const b of smartphone.preferred_brands) {
        const norm = String(b || '').toLowerCase();
        if (norm && !brands.includes(norm)) brands.push(norm);
      }
    }
    if (!brands.length && smartphone.preferred_os === 'ios') {
      brands.push('apple');
      ecosystemHint = 'apple';
    } else if (!brands.length && smartphone.preferred_os === 'android') {
      brands.push('samsung');
      ecosystemHint = 'android';
    }
  }

  if (!brands.length) {
    if (common.ecosystem === 'apple') {
      brands.push('apple');
      ecosystemHint = category === 'smartphone' ? 'apple' : null;
    } else if (common.ecosystem === 'android') {
      brands.push('samsung');
      ecosystemHint = category === 'smartphone' ? 'android' : null;
    }
  } else if (category === 'smartphone' && !ecosystemHint) {
    if (brands.length === 1 && brands[0] === 'apple' && common.ecosystem === 'apple') ecosystemHint = 'apple';
    if (brands.length === 1 && brands[0] === 'samsung' && common.ecosystem === 'android') ecosystemHint = 'android';
  }

  return { brands, ecosystemHint };
}

function buildSpecSummary(cand, category) {
  const parts = [];
  if (category === 'smartphone') {
    if (cand.storage_gb != null) parts.push(`${cand.storage_gb}GB`);
    if (cand.ram_gb != null) parts.push(`RAM ${cand.ram_gb}GB`);
    if (cand.screen_inches != null) parts.push(`${cand.screen_inches}형`);
    if (cand.battery_mah != null) parts.push(`${cand.battery_mah}mAh`);
    if (cand.weight_g != null) parts.push(`${cand.weight_g}g`);
  } else {
    if (cand.ram_gb != null) parts.push(`RAM ${cand.ram_gb}GB`);
    if (cand.storage_gb != null) parts.push(`${cand.storage_gb}GB`);
    if (cand.screen_inches != null) parts.push(`${cand.screen_inches}형`);
    if (cand.weight_g != null) parts.push(`${cand.weight_g}g`);
    if (cand.battery_hours != null) parts.push(`최대 ${cand.battery_hours}시간`);
    if (cand.case_size_mm != null) parts.push(`${cand.case_size_mm}mm`);
    if (cand.power_w != null) parts.push(`${cand.power_w}W`);
  }
  return parts.join(' · ');
}

function buildProfilePreferenceAlternatives({
  category = 'smartphone',
  profile = {},
  hard = {},
  soft = {},
  purchaseReason = '',
  rankedCandidates = [],
  shownIds = [],
  limit = 2
} = {}) {
  if (!Array.isArray(rankedCandidates) || rankedCandidates.length === 0) return null;
  if (isGiftQuery(purchaseReason)) return null;

  const rawAllowed = Array.isArray(hard.allowed_brands)
    ? hard.allowed_brands.map(b => String(b || '').toLowerCase()).filter(Boolean)
    : [];
  // smartphone-catalog.js는 미입력 시 ['samsung', 'apple'] 전체 허용 기본값을 채우므로, 2개 전부 허용은 명시적 브랜드 제한으로 보지 않음
  const explicitAllowed = (category === 'smartphone' && rawAllowed.length >= 2) ? [] : rawAllowed;
  const requestedBrands = [
    ...explicitAllowed,
    ...(Array.isArray(soft.preferred_brands) ? soft.preferred_brands : [])
  ].map(b => String(b || '').toLowerCase()).filter(Boolean);
  const requestedOs = hard.required_os || soft.preferred_os || null;

  // 자연어에 브랜드/OS가 명시되지 않은 경우 이미 프로필 성향이 메인 추천에 반영되었으므로 중복 제안하지 않음
  if (requestedBrands.length === 0 && !requestedOs) return null;

  const excludedSet = new Set(
    (Array.isArray(hard.excluded_brands) ? hard.excluded_brands : [])
      .map(b => String(b || '').toLowerCase())
  );

  const { brands: profileBrands, ecosystemHint } = resolveProfilePreferredBrands(category, profile);
  if (!profileBrands.length) return null;

  // 사용자가 명시적으로 제외한 브랜드 또는 이미 요청한 브랜드는 제외
  const requestedSet = new Set(requestedBrands);
  const targetBrands = profileBrands.filter(b => !excludedSet.has(b) && !requestedSet.has(b));
  if (!targetBrands.length) return null;

  // 요청 OS와 충돌하지 않는 동일 계열이면 제안 불필요
  if (requestedOs === 'ios' && targetBrands.every(b => b === 'apple')) return null;
  if (requestedOs === 'android' && targetBrands.every(b => b === 'samsung')) return null;

  const shownSet = new Set((shownIds || []).map(id => String(id)));
  const seenModels = new Set();
  const picked = [];

  for (const entry of rankedCandidates) {
    const cand = entry?.candidate;
    if (!cand) continue;
    const brandLower = String(cand.brand_lower || cand.brand || '').toLowerCase();
    if (!targetBrands.includes(brandLower)) continue;

    const id = String(cand.variant_id ?? cand.sku_id ?? '');
    if (!id || shownSet.has(id)) continue;

    const modelKey = category === 'smartphone'
      ? `${cand.smartphone_id}:${cand.domestic_model_number}`
      : `${cand.model_id}:${cand.model_number}`;
    if (seenModels.has(modelKey)) continue;
    seenModels.add(modelKey);

    picked.push({
      variant_id: id,
      sku_id: cand.sku_id != null ? String(cand.sku_id) : id,
      model_id: cand.model_id != null ? String(cand.model_id) : null,
      category,
      brand: cand.brand,
      model_name: cand.model_name,
      domestic_model_number: cand.domestic_model_number ?? null,
      model_number: cand.model_number ?? null,
      thumbnail_url: cand.thumbnail_url ?? null,
      image_url: cand.image_url ?? null,
      storage_gb: cand.storage_gb ?? null,
      ram_gb: cand.ram_gb ?? null,
      color: cand.color ?? null,
      price: cand.price || null,
      effective_price_krw: entry.effective_price_krw ?? null,
      price_source: entry.price_source ?? null,
      price_caution: entry.price_caution ?? null,
      spec_summary: buildSpecSummary(cand, category)
    });

    if (picked.length >= limit) break;
  }

  if (!picked.length) return null;

  const preferredLabel = targetBrands.map(b => formatBrandLabel(b, ecosystemHint)).join(' · ');
  const requestedLabel = requestedBrands.length
    ? [...new Set(requestedBrands)].map(b => formatBrandLabel(b)).join(' · ')
    : (requestedOs === 'ios' ? 'iOS' : requestedOs === 'android' ? 'Android' : requestedOs);

  return {
    preferred_brands: targetBrands,
    preferred_label: preferredLabel,
    requested_label: requestedLabel || null,
    prompt_text: `저장된 성향은 ${preferredLabel} 선호예요. 같은 예산·조건의 ${preferredLabel} 제품도 함께 볼까요?`,
    items: picked
  };
}

module.exports = {
  buildProfilePreferenceAlternatives,
  resolveProfilePreferredBrands
};
