'use strict';

// Legacy standalone ranking helper kept for unit-test compatibility.
// Production smartphone recommendation ranking is unified on ./recommendation-ranker.js.

const { effectiveBudgetPriceKrw } = require('./smartphone-catalog');
const officialCatalog = require('../data/smartphone-official-specs-2026-11-16.json');

const POLICY_VERSION = 'smartphone-ranking-v2';
const LABELS = { performance: '성능', camera: '카메라', battery: '배터리 용량', portability: '휴대성', display: '화면 주사율' };
const PRIORITY_WEIGHTS = [80, 12, 4];
const SPEC_PROXY = {
  battery: candidate => candidate.battery_mah,
  portability: candidate => candidate.weight_g > 0 ? 1 / candidate.weight_g : null,
  display: candidate => candidate.refresh_hz
};

// Scores are internal. Only reviewed measurements with the same series, version
// and protocol can be compared. Performance measurements must match the SKU.
function readMeasurements(details, variantId) {
  if (typeof details === 'string') {
    try { details = JSON.parse(details); } catch { return {}; }
  }
  const evidence = details?.recommendation_evidence;
  const measurements = {};
  for (const key of ['performance', 'camera']) {
    const row = key === 'performance' ? evidence?.performance_by_variant?.[variantId] : evidence?.camera;
    if (!row || row.verified !== true || !Number.isFinite(row.score) || row.score <= 0 ||
        ![row.series, row.version, row.protocol].every(value => typeof value === 'string' && value.trim()) ||
        typeof row.checked_at !== 'string' || !Number.isFinite(Date.parse(row.checked_at)) ||
        typeof row.source_url !== 'string' || !URL.canParse(row.source_url)) continue;
    const url = new URL(row.source_url);
    if (url.protocol !== 'https:' || url.username || url.password) continue;
    if (key === 'camera' && row.variant_id != null && row.variant_id !== String(variantId)) continue;
    measurements[key] = {
      score: row.score,
      series: row.series,
      version: row.version,
      protocol: row.protocol,
      checked_at: row.checked_at,
      source_url: url.href
    };
  }
  return measurements;
}

function dominantPreference(devices, field) {
  const counts = new Map();
  for (const device of devices) {
    const value = device[field];
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  for (const [value, count] of counts) {
    if (count > devices.length / 2) return value;
  }
  return null;
}

function effectivePriorities(hard, soft) {
  if (soft.value_focus) return [soft.value_focus];
  if (soft.priorities?.length) return soft.priorities;
  const selected = [];
  if (hard.usages.includes('gaming')) selected.push('performance');
  if (hard.usages.includes('camera')) selected.push('camera');
  return selected;
}

function makeDimension(key, entries, measurements, valueOriented) {
  const comparable = new Map();
  const variants = new Map();
  const proxy = SPEC_PROXY[key];
  for (const { candidate, id, price } of entries) {
    const evidence = measurements.get(id)?.[key];
    const value = proxy ? proxy(candidate) : evidence?.score;
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!proxy) {
      const group = JSON.stringify([evidence.series, evidence.version, evidence.protocol]);
      comparable.set(group, (comparable.get(group) || new Set()).add(String(candidate.smartphone_id)));
    }
    const score = valueOriented && !proxy ? value / price : value;
    if (Number.isFinite(score) && score > 0) variants.set(id, score);
  }
  if ((!proxy && (comparable.size !== 1 || [...comparable.values()][0].size < 2)) || !variants.size) return null;
  return normalizeScores(variants);
}

function normalizeScores(variants) {
  const max = Math.max(...variants.values());
  return new Map([...variants].map(([id, score]) => [id, score / max]));
}

function officialCameraDimension(entries) {
  const ratios = new Map();
  const models = new Set();
  for (const { candidate, id, price } of entries) {
    if (!candidate.price.development_only || candidate.price.price_source !== 'official_launch') continue;
    const model = officialCatalog.models.find(row => row.brand === candidate.brand &&
      row.domestic_model_number === candidate.domestic_model_number && row.chipset === candidate.chipset);
    const option = officialCatalog.variants.find(row => row.model_key === model?.key &&
      row.storage_gb === candidate.storage_gb && row.ram_gb === candidate.ram_gb && row.color === candidate.color);
    const specs = model?.details_json;
    if (option?.launch_price.amount_krw !== price || !(specs?.main_camera_mp > 0) ||
        !Array.isArray(specs.telephoto_cameras)) continue;
    // Equal credit for distinct physical rear-camera options. Sensor size,
    // megapixels and digital crop do not increase this count.
    const telephoto = new Set(specs.telephoto_cameras.filter(lens => lens.mp > 0 && lens.optical_zoom_x > 1)
      .map(lens => lens.optical_zoom_x));
    const lenses = 1 + Number(specs.ultrawide_camera_mp > 0) + telephoto.size;
    models.add(model.key);
    ratios.set(id, lenses / price);
  }
  return models.size >= 2 ? normalizeScores(ratios) : null;
}

function rankSmartphones({ candidates, hard, soft, spendingStyle, measurements, ownedModels, allowDevelopmentPrices = false }) {
  const effectiveStyle = soft?.spending_intent || spendingStyle || 'balanced';
  const isPremium = effectiveStyle === 'premium' && !soft?.value_focus;
  const isBudgetSaver = effectiveStyle === 'budget_saver' && !soft?.value_focus;
  const valueOriented = !isPremium && (Boolean(soft?.value_focus) || effectiveStyle === 'value' || isBudgetSaver);
  const hasBudgetLimit = !hard?.budget_unlimited && Number.isFinite(hard?.budget_max_krw) && hard.budget_max_krw > 0;
  const entries = candidates.flatMap(candidate => {
    const price = effectiveBudgetPriceKrw({ ...candidate.price, eligible: candidate.price?.eligible !== false });
    return price !== null && (!hasBudgetLimit || price <= hard.budget_max_krw)
      ? [{ id: String(candidate.variant_id), candidate, price }]
      : [];
  });
  const maxObservedPrice = entries.length > 0 ? Math.max(...entries.map(entry => entry.price)) : 0;
  const budgetCeiling = hasBudgetLimit ? hard.budget_max_krw : (maxObservedPrice > 0 ? maxObservedPrice : 1);
  const priorities = effectivePriorities(hard, soft);
  const dimensions = priorities.map(key => makeDimension(key, entries, measurements, valueOriented));
  const primary = priorities[0];
  const performanceOrCamera = primary === 'performance' || primary === 'camera';
  const officialCameraScores = allowDevelopmentPrices && soft.value_focus === 'camera' && !dimensions[0]
    ? officialCameraDimension(entries) : null;
  if (officialCameraScores) dimensions[0] = officialCameraScores;
  const ownedBrand = dominantPreference(ownedModels, 'brand');
  const ownedOs = dominantPreference(ownedModels, 'os');

  for (const entry of entries) {
    const { id, candidate, price } = entry;
    const brandMatch = soft.preferred_brands?.includes(candidate.brand);
    const osMatch = soft.preferred_os === candidate.os;
    const ownedMatch = Boolean(
      (!soft.preferred_brands?.length && ownedBrand === candidate.brand) ||
      (!soft.preferred_os && !hard.required_os && ownedOs === candidate.os)
    );
    let priceComponent;
    if (isBudgetSaver) {
      priceComponent = (1 - price / budgetCeiling) * 120;
    } else if (isPremium) {
      // 프리미엄 모드는 가격 자체가 아닌 실제 플래그십 하드웨어 스펙(RAM·저장용량·배터리·주사율)으로 우위를 판정
      priceComponent = ((candidate.ram_gb || 0) / 16) * 10 +
        ((candidate.storage_gb || 0) / 512) * 8 +
        ((candidate.battery_mah || 0) / 5000) * 5 +
        ((candidate.refresh_hz || 60) / 120) * 4;
    } else {
      priceComponent = (1 - price / budgetCeiling) * (valueOriented ? 16 : 8);
    }
    entry.score = priceComponent +
      (brandMatch ? 5 : 0) + (osMatch ? 4 : 0) + (ownedMatch ? 1 : 0);
    if (!isBudgetSaver) {
      for (const [index, scores] of dimensions.entries()) {
        entry.score += (scores?.get(id) || 0) * PRIORITY_WEIGHTS[index];
      }
    }
    entry.primaryScore = dimensions[0]?.get(id) || 0;
    entry.hasPrimaryEvidence = isBudgetSaver || !performanceOrCamera || entry.primaryScore > 0;
  }

  entries.sort((a, b) => Number(b.hasPrimaryEvidence) - Number(a.hasPrimaryEvidence) ||
    (soft.value_focus ? b.primaryScore - a.primaryScore : 0) ||
    b.score - a.score || a.price - b.price || a.id.length - b.id.length ||
    (a.id < b.id ? -1 : Number(a.id > b.id)));

  const notes = new Map();
  for (const entry of entries.slice(0, 3)) {
    if (isBudgetSaver) {
      notes.set(entry.id, { reason: '필수 조건을 충족하는 후보 중 가장 낮은 가격(최저가·예산 절약)을 최우선으로 반영했습니다.' });
    } else if (officialCameraScores?.has(entry.id)) {
      notes.set(entry.id, {
        reason: '공식 출고가 대비 후면 카메라 렌즈 구성(기본·초광각·광학 망원)을 순위에 반영했습니다.',
        caution: '개발용 참고 비교입니다. 렌즈 구성으로 비교했으며 실제 사진·영상 화질은 평가하지 않았습니다.'
      });
    } else if (isPremium && primary && dimensions[0]?.has(entry.id)) {
      notes.set(entry.id, { reason: `예산 한도 내에서 최고 수준의 ${LABELS[primary]} 사양·실측 점수를 최우선으로 반영했습니다.` });
    } else if (primary && dimensions[0]?.has(entry.id)) {
      const basis = performanceOrCamera && valueOriented ? '가격 대비 ' : '';
      notes.set(entry.id, { reason: `우선 평가 항목인 ${basis}${LABELS[primary]} 비교 결과를 순위에 반영했습니다.` });
    } else if (primary) {
      notes.set(entry.id, { caution: `비교 가능한 ${LABELS[primary]} 자료가 없어 이 제품에는 해당 점수를 반영하지 않았습니다.` });
    }
  }
  return {
    selectedIds: entries.slice(0, 3).map(entry => entry.id),
    notes
  };
}

module.exports = { POLICY_VERSION, readMeasurements, rankSmartphones };
