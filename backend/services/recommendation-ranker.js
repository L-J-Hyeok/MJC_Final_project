'use strict';
const { withDeviceDefaults, applySavedPriorityWeights, preferenceMatchDelta } = require('./device-preferences');
const { rankingUsages } = require('./usage-options');

const catalog = require('./smartphone-catalog');
const { isGiftQuery, isFoldableModel, extractCanonicalConstraints, detectConcededAxes } = require('./nl-parser');
const gameReqService = require('./game-requirements');
const { performanceDimensions } = require('./chipset-performance');
const { comparableScores, partialScoreAdjustments } = require('./smartphone-performance');
const {
  clamp01,
  toFiniteNumber,
  normalizeWeights,
  computeWeightedScore: computeWeightedScoreBase,
  computeBudgetHeadroomRatio,
  selectDiverseTopCandidates,
  resolvePriorityPolicy,
  summarizeExclusionDiagnostics
} = require('./scoring-utils');

const RANKING_POLICY_VERSION = 'smartphone-ranker-v2';
const MAX_RECOMMENDED_ITEMS = 3;

const PRICE_SOURCE_RELIABILITY = {
  verified_sale: 1.0,
  danawa_reference: 0.96,
  reference_sale: 0.90,
  dev_launch_price_fallback: 0.85
};

const PRICE_SOURCE_RANK_PRIORITY = {
  verified_sale: 4,
  danawa_reference: 3,
  reference_sale: 2,
  dev_launch_price_fallback: 1
};

const BASE_METRIC_WEIGHTS = {
  budget_fit: 0.25,
  storage: 0.15,
  portability: 0.15,
  display: 0.15,
  battery: 0.15,
  memory_spec: 0.05,
  feature_preference: 0.10
};

function getEffectivePriceKrw(price) {
  if (!price || typeof price !== 'object') return null;
  if (price.eligible === false && price.price_source !== 'danawa_reference') return null;
  if (Number.isSafeInteger(price.total_krw) && price.total_krw > 0) return price.total_krw;
  if (Number.isSafeInteger(price.budget_basis_krw) && price.budget_basis_krw > 0) return price.budget_basis_krw;
  if (Number.isSafeInteger(price.amount_krw) && price.amount_krw > 0) return price.amount_krw;
  return null;
}

function isPriceExpired(price, now = new Date()) {
  if (!price || typeof price !== 'object') return true;
  if (price.development_only === true || price.price_source === 'dev_launch_price_fallback') {
    return false;
  }
  if (price.retained_observation || !price.expires_at) return false;
  const expMs = new Date(price.expires_at).getTime();
  if (!Number.isFinite(expMs)) return true;
  return now.getTime() >= expMs;
}

function computeUserMetricWeights(profile = {}, purchaseConditions = {}) {
  purchaseConditions = withDeviceDefaults(profile, 'smartphone', purchaseConditions);
  const common = profile?.common || {};
  const soft = purchaseConditions?.soft || {};
  const hard = purchaseConditions?.hard || {};

  const weights = { ...BASE_METRIC_WEIGHTS };

  const reasonIntent = purchaseConditions?.purchase_reason
    ? extractCanonicalConstraints(purchaseConditions.purchase_reason, 'smartphone', 'purchase').soft?.spending_intent
    : null;
  const effectiveStyle = soft.spending_intent || reasonIntent || common.spending_style || 'balanced';

  // 1. Spending style & Value focus adjustments
  if (soft.value_focus === 'performance') {
    if (effectiveStyle === 'value') weights.budget_fit += 0.15;
    weights.memory_spec += 0.14;
    weights.display += 0.06;
  } else if (soft.value_focus === 'camera') {
    if (effectiveStyle === 'value') weights.budget_fit += 0.15;
    weights.storage += 0.08;
    weights.display += 0.06;
    weights.battery += 0.05;
    weights.feature_preference += 0.05;
  }
  if (effectiveStyle === 'budget_saver') {
    weights.budget_fit += 1.50;
    weights.display -= 0.08;
    weights.memory_spec -= 0.04;
  } else if (effectiveStyle === 'value') {
    weights.budget_fit += 0.18;
    weights.storage += 0.02;
    weights.battery += 0.02;
    weights.display -= 0.05;
    weights.memory_spec -= 0.02;
  } else if (effectiveStyle === 'premium') {
    weights.budget_fit = 0.04;
    weights.storage += 0.14;
    weights.display += 0.16;
    weights.memory_spec += 0.14;
    weights.battery += 0.08;
    // 프리미엄 최상위 라인업(Ultra/Pro Max 등)이 휴대성 미요청 상태에서 무게 때문에 불리해지지 않도록 기본 휴대성 가중치 완화
    weights.portability = Math.max(0.04, weights.portability - 0.10);
  } else if (hard.budget_unlimited === true && !soft.value_focus) {
    // 예산 제한 없음 선택 시 가격 역차별(저가 보급기 우대) 방지
    weights.budget_fit = 0.04;
    weights.storage += 0.06;
    weights.display += 0.06;
    weights.memory_spec += 0.05;
    weights.battery += 0.04;
  } else if (effectiveStyle === 'balanced' && Number.isFinite(hard.budget_max_krw) && hard.budget_max_krw >= 1400000) {
    // 고예산(140만원 이상) 균형 추천에서 저가 보급기(40~50만원대)가 budget_fit 점수만으로 플래그십을 역전하는 현상 방지
    weights.budget_fit = Math.min(weights.budget_fit, 0.08);
    weights.display += 0.06;
    weights.memory_spec += 0.06;
    weights.storage += 0.05;
    weights.battery += 0.03;
  }

  // 2. Mobility adjustments
  if (common.mobility === 'high') {
    weights.portability += 0.12;
    weights.battery += 0.06;
    weights.budget_fit -= 0.04;
  } else if (common.mobility === 'low') {
    weights.portability -= 0.06;
    weights.display += 0.06;
  }

  // 3. Usage adjustments (explicit hard.usages overrides profile.common.usages)
  const usages = rankingUsages(Array.isArray(hard.usages) && hard.usages.length ? hard.usages : (Array.isArray(common.usages) ? common.usages : []));

  for (const usage of usages) {
    if (usage === 'video') {
      weights.display += 0.07;
      weights.battery += 0.04;
    } else if (usage === 'gaming') {
      weights.display += 0.08;
      weights.memory_spec += 0.06;
      weights.battery += 0.05;
    } else if (usage === 'coding' || usage === 'work') {
      weights.memory_spec += 0.05;
      weights.storage += 0.05;
      weights.battery += 0.04;
    } else if (usage === 'communication') {
      weights.battery += 0.04;
      weights.portability += 0.04;
    }
  }

  // 4. Priority boosts (ordered preference + SSOT priority_mode policy)
  const priorities = Array.isArray(soft.priorities) ? soft.priorities : [];
  const prioPolicy = resolvePriorityPolicy(soft.priority_mode);
  priorities.forEach((prio, idx) => {
    const boost = prioPolicy.smartphoneBoosts[idx] ?? prioPolicy.smartphoneDefaultBoost;
    if (prio === 'portability') weights.portability += 2 * boost;
    else if (prio === 'battery') weights.battery += boost;
    else if (prio === 'display') weights.display += boost;
    else if (prio === 'performance') weights.memory_spec += boost * 0.5;
    else if (prio === 'camera') {
      weights.storage += boost * 0.4;
      weights.display += boost * 0.35;
      weights.battery += boost * 0.25;
    }
  });

  // 5. Feature/brand/OS preferences (자연어 명시 브랜드/OS가 1순위, 미언급 시에만 프로필 생태계 폴백; 타인 선물용 요청 시 생태계 간섭 차단)
  const giftRequest = isGiftQuery(purchaseConditions?.purchase_reason);
  const hasBrandPref = Array.isArray(soft.preferred_brands) && soft.preferred_brands.length > 0;
  const hasOsPref = Boolean(soft.preferred_os);
  const hasStrictAllowedBrands = Array.isArray(hard.allowed_brands) && hard.allowed_brands.length === 1;
  const hasExplicitBrandOrOs = hasBrandPref || hasOsPref ||
    hasStrictAllowedBrands ||
    (Array.isArray(hard.excluded_brands) && hard.excluded_brands.length > 0) ||
    Boolean(hard.required_os);
  const hasEcoPref = !giftRequest && !hasExplicitBrandOrOs && (common.ecosystem === 'apple' || common.ecosystem === 'android');
  if (!hasBrandPref && !hasOsPref && !hasEcoPref) {
    weights.feature_preference = 0;
  } else {
    weights.feature_preference += 0.06;
  }

  // 6. Conceded / Indifferent Axes Suppression ("무거워도 상관없어", "배터리 안 중요", "비싸도 괜찮아")
  const conceded = purchaseConditions?.purchase_reason ? detectConcededAxes(purchaseConditions.purchase_reason) : new Set();
  if (Array.isArray(soft.conceded_axes)) {
    for (const ax of soft.conceded_axes) conceded.add(ax);
  }
  if (conceded.has('portability') && !priorities.includes('portability')) weights.portability = Math.min(weights.portability, 0.02);
  if (conceded.has('battery') && !priorities.includes('battery')) weights.battery = Math.min(weights.battery, 0.02);
  if (conceded.has('display') && !priorities.includes('display')) weights.display = Math.min(weights.display, 0.02);
  if (conceded.has('performance') && !priorities.includes('performance')) weights.memory_spec *= 0.4;
  if (conceded.has('price') && effectiveStyle !== 'budget_saver') weights.budget_fit = Math.min(weights.budget_fit, 0.03);

  // Clamp and normalize to sum = 1.0
  return normalizeWeights(applySavedPriorityWeights(weights, profile, 'smartphone', purchaseConditions));
}

function validateCandidateEligibility(cand, hard = {}, upgradeDecision = null, now = new Date(), options = {}) {
  if (!cand || typeof cand !== 'object') {
    return { eligible: false, reason: 'INVALID_CANDIDATE' };
  }
  if (!cand.variant_id || !cand.smartphone_id) {
    return { eligible: false, reason: 'MISSING_IDENTITY' };
  }
  if (cand.phone_verified === false || cand.variant_verified === false) {
    return { eligible: false, reason: 'UNVERIFIED_PRODUCT' };
  }
  if (!options.trustPreFilteredCandidates) {
    if (!cand.domestic_model_number || !cand.released_on_kr || !cand.os || !cand.storage_gb) {
      return { eligible: false, reason: 'INCOMPLETE_IDENTITY_SPECS' };
    }
    if (!catalog.isWithinReleaseWindow(cand.released_on_kr, now)) {
      return { eligible: false, reason: 'OUTSIDE_RELEASE_WINDOW' };
    }
  } else if (cand.released_on_kr && !catalog.isWithinReleaseWindow(cand.released_on_kr, now)) {
    return { eligible: false, reason: 'OUTSIDE_RELEASE_WINDOW' };
  }
  const specCheck = catalog.checkSmartphoneSpecHardConditions(cand, hard);
  if (!specCheck.eligible) return specCheck;

  const rawPriceKrw = getEffectivePriceKrw(cand.price);
  const priceExpired = rawPriceKrw !== null && !options.skipPriceExpiryCheck && isPriceExpired(cand.price, now);
  const validPriceKrw = rawPriceKrw !== null && !priceExpired ? rawPriceKrw : null;

  // 엄격한 예산 상한 조건이 있는 경우, 가격 누락·만료 후보는 조건 충족 근거가 없으므로 제외
  if ((hard.budget_unlimited || hard.budget_max_krw != null || hard.budget_min_krw != null) && validPriceKrw === null) {
    return { eligible: false, reason: 'PRICE_MISSING_OR_EXPIRED' };
  }
  if (hard.budget_min_krw != null && validPriceKrw < hard.budget_min_krw) {
    return { eligible: false, reason: 'UNDER_BUDGET' };
  }
  if (hard.budget_max_krw != null && validPriceKrw > hard.budget_max_krw) {
    return { eligible: false, reason: 'OVER_BUDGET' };
  }

  if (upgradeDecision?.status === 'recommend' && Array.isArray(upgradeDecision.eligible_variant_ids)) {
    if (!upgradeDecision.eligible_variant_ids.includes(String(cand.variant_id))) {
      return { eligible: false, reason: 'NOT_IN_UPGRADE_ELIGIBLE' };
    }
  }

  return { eligible: true, priceKrw: validPriceKrw, priceExpired };
}

// Reward meeting a recommendation target, then taper the benefit of extra capacity.
function capacityFit(value, target) {
  if (value <= target) return 0.8 * value / target;
  return 1 - 0.2 * target / value;
}

function evaluateCandidateMetrics(cand, priceKrw, profile = {}, purchaseConditions = {}, maxObservedPrice = null, priceExpired = false) {
  const common = profile?.common || {};
  const hard = purchaseConditions?.hard || {};
  const soft = purchaseConditions?.soft || {};
  const priorities = Array.isArray(soft.priorities) ? soft.priorities : [];
  const usages = rankingUsages(Array.isArray(hard.usages) && hard.usages.length ? hard.usages : (Array.isArray(common.usages) ? common.usages : []));

  const missingMetrics = [];
  const insufficientInfoNotes = [];
  let priceCaution = null;

  const reasonIntentForEval = purchaseConditions?.purchase_reason
    ? extractCanonicalConstraints(purchaseConditions.purchase_reason, 'smartphone', 'purchase').soft?.spending_intent
    : null;
  const effectiveStyleEval = soft.spending_intent || reasonIntentForEval || common.spending_style || 'balanced';

  // 1. Budget fit & price source reliability (가격 누락·만료 시 0점 치환 없이 null 유지 및 정보 부족 표시)
  const priceSource = priceKrw !== null ? (cand.price?.price_source || 'verified_sale') : null;
  let budget_fit = null;
  if (priceKrw !== null) {
    const reliability = PRICE_SOURCE_RELIABILITY[priceSource] ?? 0.90;
    const effectiveStyle = effectiveStyleEval;
    const headroomRatio = computeBudgetHeadroomRatio(priceKrw, hard, maxObservedPrice, {
      spendingStyle: effectiveStyle,
      valueFocus: soft.value_focus || null,
      ceilingMultiplier: 1.0,
      emptyRatio: 0.5
    });
    if (effectiveStyle === 'budget_saver' && !soft.value_focus) {
      budget_fit = clamp01((0.1 + 0.9 * headroomRatio) * reliability);
    } else if (effectiveStyle === 'premium' && !soft.value_focus) {
      // 프리미엄 지향 시 비싸기만 한 동일 스펙 모델에 가점을 주지 않고 가격 신뢰도·동급 합리성만 소폭 반영
      budget_fit = clamp01((0.90 + 0.10 * headroomRatio) * reliability);
    } else if (effectiveStyle === 'balanced' && Number.isFinite(hard.budget_max_krw) && hard.budget_max_krw >= 1400000) {
      // 고예산 균형 모드에서는 저가 편향 기울기를 완화해 플래그십/상위 기종이 정상 평가되도록 보정
      budget_fit = clamp01((0.72 + 0.28 * headroomRatio) * reliability);
    } else {
      budget_fit = clamp01((0.3 + 0.7 * headroomRatio) * reliability);
    }

    if (priceSource === 'danawa_reference') {
      priceCaution = '다나와 수집 당시 참고 가격이며, 배송비 및 실제 구매 조건에 따라 가격이 달라질 수 있습니다.';
    } else if (cand.price?.development_only || priceSource === 'dev_launch_price_fallback') {
      priceCaution = '개발용 국내 공식 출고가 참고치이며 현재 실제 판매가가 아닙니다.';
    }
  } else {
    missingMetrics.push('budget_fit');
    insufficientInfoNotes.push('유효한 가격 정보가 없어 가성비·예산 적합도 평가에서 제외되었습니다.');
    priceCaution = priceExpired
      ? '가격 관측치가 만료되어 현재 유효한 가격으로 평가할 수 없습니다.'
      : '확인된 가격 정보가 없어 가성비 평가가 보류되었습니다.';
  }

  // 2. Storage (objective GB)
  const isPremiumSpecs = effectiveStyleEval === 'premium' && !soft.value_focus;
  const storageGb = toFiniteNumber(cand.storage_gb);
  let storage = null;
  if (storageGb !== null && storageGb > 0) {
    const baseline = isPremiumSpecs
      ? 512
      : (usages.some(usage => ['camera', 'gaming', 'coding', 'work'].includes(usage)) ? 256 : 128);
    const target = Math.max(baseline, hard.min_storage_gb || 0);
    storage = capacityFit(storageGb, target);
  } else {
    missingMetrics.push('storage');
    insufficientInfoNotes.push('저장 용량 정보가 없어 저장 공간 평가에서 제외되었습니다.');
  }

  // 3. Portability (weight_g + context-aware screen_inches; bigger screen is NOT always better)
  const featureSignals = purchaseConditions?.purchase_reason
    ? extractCanonicalConstraints(purchaseConditions.purchase_reason, 'smartphone', 'purchase').featureSignals
    : null;
  const weightG = toFiniteNumber(cand.weight_g);
  const screenInches = toFiniteNumber(cand.screen_inches);
  let portability = null;
  if (weightG !== null && weightG > 0) {
    const weightScore = 1 - clamp01((weightG - 130) / (260 - 130));
    if (screenInches !== null && screenInches > 0) {
      const compactPreferred = common.mobility === 'high' || priorities.includes('portability') || Boolean(featureSignals?.wants_compact_screen);
      const screenFit = Number.isFinite(featureSignals?.target_screen_inches) && featureSignals.target_screen_inches <= 7.2
        ? 1 - clamp01(Math.abs(screenInches - featureSignals.target_screen_inches) / 0.8)
        : compactPreferred
          ? 1 - clamp01((screenInches - 6.1) / 0.9)
          : 1 - Math.min(1, Math.abs(screenInches - 6.4) / 1.0);
      portability = compactPreferred
        ? (weightScore + screenFit + 2 * Math.min(weightScore, screenFit)) / 4
        : 0.75 * weightScore + 0.25 * screenFit;
    } else {
      if (priorities.includes('portability') || common.mobility === 'high') {
        insufficientInfoNotes.push('화면 크기 정보가 없어 작은 기기 선호를 완전히 평가할 수 없습니다.');
      }
      portability = priorities.includes('portability') || common.mobility === 'high' ? weightScore * 0.5 : weightScore;
    }
  } else {
    missingMetrics.push('portability');
    insufficientInfoNotes.push('무게(g) 정보가 없어 휴대성 정량 평가에서 제외되었습니다.');
  }

  // 4. Display (refresh_hz + usage-appropriate screen_inches)
  const refreshHz = toFiniteNumber(cand.refresh_hz);
  let display = null;
  const displayParts = [];
  if (refreshHz !== null && refreshHz > 0) {
    displayParts.push(clamp01((refreshHz - 60) / 60));
  } else {
    insufficientInfoNotes.push('화면 주사율(Hz) 정보가 누락되어 있습니다.');
  }
  if (screenInches !== null && screenInches > 0) {
    const largeMediaUsage = (usages.includes('video') || usages.includes('gaming') || priorities.includes('display') || Boolean(featureSignals?.wants_large_screen)) && !priorities.includes('portability') && !featureSignals?.wants_compact_screen;
    const screenDisplayScore = Number.isFinite(featureSignals?.target_screen_inches) && featureSignals.target_screen_inches <= 7.2
      ? 1 - clamp01(Math.abs(screenInches - featureSignals.target_screen_inches) / 0.8)
      : featureSignals?.wants_large_screen
        ? clamp01((screenInches - 5.8) / 2.2)
        : largeMediaUsage
          ? clamp01((screenInches - 5.8) / 1.0)
          : 1 - Math.min(1, Math.max(0, Math.abs(screenInches - 6.4) - 0.3) / 0.7);
    displayParts.push(screenDisplayScore);
  }
  if (displayParts.length > 0) {
    display = displayParts.reduce((a, b) => a + b, 0) / displayParts.length;
  } else {
    missingMetrics.push('display');
    insufficientInfoNotes.push('화면 사양 정보가 없어 디스플레이 평가에서 제외되었습니다.');
  }

  // 5. Battery (diminishing returns on battery_mah + verified fast-charging bonus, never equated with real-world SOT)
  const batteryMah = toFiniteNumber(cand.battery_mah);
  const wiredChargingW = toFiniteNumber(cand.details_json?.wired_charging_w);
  let battery = null;
  if (batteryMah !== null && batteryMah > 0) {
    const fastChargeBonus = wiredChargingW !== null && wiredChargingW >= 45 ? 0.03 : 0;
    battery = clamp01((batteryMah - 2800) / (5000 - 2800) + fastChargeBonus);
    insufficientInfoNotes.push('배터리 용량(mAh)은 실사용 시간 측정값이 아닙니다.');
  } else {
    missingMetrics.push('battery');
    insufficientInfoNotes.push('배터리 용량(mAh) 정보가 없어 배터리 평가에서 제외되었습니다.');
  }

  // 6. Memory spec (RAM GB only; NEVER fabricate chipset/camera scores)
  const ramGb = toFiniteNumber(cand.ram_gb);
  let memory_spec = null;
  if (ramGb !== null && ramGb > 0) {
    const target = isPremiumSpecs
      ? Math.max(12, hard.min_ram_gb || 0)
      : Math.max(usages.some(usage => ['gaming', 'coding', 'work'].includes(usage)) ? 8 : 6, hard.min_ram_gb || 0);
    memory_spec = capacityFit(ramGb, target);
  } else {
    missingMetrics.push('memory_spec');
    insufficientInfoNotes.push('RAM 용량 정보가 없어 메모리 사양 평가에서 제외되었습니다.');
  }

  if (priorities.includes('camera') || usages.includes('camera')) {
    insufficientInfoNotes.push('카메라 실사용 화질의 정량 비교 자료는 포함되어 있지 않습니다.');
  }
  if (performanceIntent(profile, purchaseConditions)) {
    insufficientInfoNotes.push('칩셋 벤치마크 실측 점수가 없어 RAM·주사율 등 확인된 사양 위주로 비교했습니다.');
  }

  // 7. Feature / brand / OS / ecosystem preferences (자연어 1순위, 미언급 시에만 프로필 생태계 폴백)
  const giftRequest = isGiftQuery(purchaseConditions?.purchase_reason);
  const prefChecks = [];
  const hasBrandPref = Array.isArray(soft.preferred_brands) && soft.preferred_brands.length > 0;
  const hasOsPref = Boolean(soft.preferred_os);
  const hasStrictAllowedBrands = Array.isArray(hard.allowed_brands) && hard.allowed_brands.length === 1;
  const hasExplicitBrandOrOs = hasBrandPref || hasOsPref ||
    hasStrictAllowedBrands ||
    (Array.isArray(hard.excluded_brands) && hard.excluded_brands.length > 0) ||
    Boolean(hard.required_os);
  if (hasBrandPref) {
    prefChecks.push(soft.preferred_brands.includes(cand.brand) ? 1 : 0);
  }
  if (hasOsPref) {
    prefChecks.push(cand.os === soft.preferred_os ? 1 : 0);
  }
  if (!giftRequest && !hasExplicitBrandOrOs && common.ecosystem === 'apple') {
    prefChecks.push(cand.os === 'ios' ? 1 : 0);
  } else if (!giftRequest && !hasExplicitBrandOrOs && common.ecosystem === 'android') {
    prefChecks.push(cand.os === 'android' ? 1 : 0);
  }
  const feature_preference = prefChecks.length > 0
    ? prefChecks.reduce((a, b) => a + b, 0) / prefChecks.length
    : null;

  return {
    metric_scores: {
      budget_fit,
      storage,
      portability,
      display,
      battery,
      memory_spec,
      feature_preference
    },
    missing_metrics: missingMetrics,
    insufficient_info: missingMetrics.length > 0 || insufficientInfoNotes.length > 0,
    insufficient_info_notes: [...new Set(insufficientInfoNotes)],
    price_caution: priceCaution
  };
}

function resolveSmartphoneCriticalMetrics(priorities = []) {
  if (!Array.isArray(priorities) || priorities.length < 2) return [];
  const map = {
    battery: 'battery',
    portability: 'portability',
    display: 'display',
    performance: 'memory_spec',
    camera: 'camera_quality'
  };
  return [...new Set(priorities.map(p => map[p]).filter(Boolean))];
}

function computeWeightedScore(metricScores, weights, criticalMetrics = [], priorityMode = 'auto') {
  const { weakestLinkThreshold, weakestLinkMaxPenalty } = resolvePriorityPolicy(priorityMode);
  return computeWeightedScoreBase(metricScores, weights, {
    coverageFloor: 0.75,
    criticalMetrics,
    weakestLinkThreshold,
    weakestLinkMaxPenalty
  });
}

function compareRankedEntries(a, b) {
  const hasPriceA = a.effective_price_krw !== null ? 1 : 0;
  const hasPriceB = b.effective_price_krw !== null ? 1 : 0;
  if (hasPriceA !== hasPriceB) {
    return hasPriceB - hasPriceA;
  }
  if (a._internal_score !== b._internal_score) {
    return b._internal_score - a._internal_score;
  }
  const prioA = PRICE_SOURCE_RANK_PRIORITY[a.price_source] || 0;
  const prioB = PRICE_SOURCE_RANK_PRIORITY[b.price_source] || 0;
  if (prioA !== prioB) {
    return prioB - prioA;
  }
  if (a.effective_price_krw !== null && b.effective_price_krw !== null && a.effective_price_krw !== b.effective_price_krw) {
    return a.effective_price_krw - b.effective_price_krw;
  }
  if (a.released_on_kr !== b.released_on_kr) {
    return a.released_on_kr > b.released_on_kr ? -1 : 1;
  }
  const idA = BigInt(a.candidate.variant_id);
  const idB = BigInt(b.candidate.variant_id);
  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

function stripInternalRankingFields(entry) {
  return {
    variant_id: String(entry.candidate.variant_id),
    smartphone_id: String(entry.candidate.smartphone_id),
    rank: entry.rank,
    insufficient_info_notes: entry.insufficient_info_notes,
    price_caution: entry.price_caution
  };
}

function performanceIntent(profile, purchaseConditions) {
  return performanceDimensions(purchaseConditions, profile).length > 0;
}

function rankSmartphoneCandidates({
  candidates = [],
  profile = {},
  purchaseConditions = {},
  upgradeDecision = null,
  performanceMeasurements = [],
  gameRequirements = [],
  now = new Date(),
  skipPriceExpiryCheck = false,
  trustPreFilteredCandidates = false
}) {
  purchaseConditions = withDeviceDefaults(profile, 'smartphone', purchaseConditions);
  const hard = purchaseConditions?.hard || {};
  const softForGame = purchaseConditions?.soft || {};
  const activeGameReqs = Array.isArray(gameRequirements) ? gameRequirements : [];
  const desiredGameTier = softForGame.game_tier || 'recommended';
  const weights = computeUserMetricWeights(profile, purchaseConditions);

  const eligibleEntries = [];
  const excludedCandidates = [];

  for (const cand of Array.isArray(candidates) ? candidates : []) {
    const check = validateCandidateEligibility(cand, hard, upgradeDecision, now, {
      skipPriceExpiryCheck,
      trustPreFilteredCandidates
    });
    if (!check.eligible) {
      excludedCandidates.push({
        variant_id: cand?.variant_id ? String(cand.variant_id) : null,
        reason: check.reason
      });
      continue;
    }
    const gameEval = activeGameReqs.length
      ? gameReqService.evaluateDeviceForGames(cand, 'smartphone', activeGameReqs, desiredGameTier)
      : null;
    if (gameEval?.has_unsupported_platform) {
      excludedCandidates.push({
        variant_id: cand?.variant_id ? String(cand.variant_id) : null,
        reason: 'GAME_PLATFORM_UNSUPPORTED'
      });
      continue;
    }
    eligibleEntries.push({ cand, priceKrw: check.priceKrw, priceExpired: Boolean(check.priceExpired), gameEval });
  }

  if (eligibleEntries.length === 0) {
    return {
      policy_version: RANKING_POLICY_VERSION,
      status: 'no_match',
      ranked_candidates: [],
      top_candidates: [],
      public_ranking: [],
      excluded_candidates: excludedCandidates,
      _internal_weights: weights
    };
  }

  const pricedValues = eligibleEntries.map(e => e.priceKrw).filter(v => v !== null);
  const maxObservedPrice = pricedValues.length > 0 ? Math.max(...pricedValues) : null;

  const products = eligibleEntries.map(entry => entry.cand);
  const soft = purchaseConditions.soft || {};
  const priorities = soft.priorities || [];
  const usages = hard.usages || profile.common?.usages || [];
  const dimensionsRequested = performanceDimensions(purchaseConditions, profile);
  const performanceMetrics = dimensionsRequested.includes('sustained')
    ? ['cpu', 'gpu', 'sustained'] : dimensionsRequested.length ? ['cpu', 'gpu'] : [];
  const concededAxes = new Set(Array.isArray(soft.conceded_axes) ? soft.conceded_axes : []);
  const cameraMetrics = !concededAxes.has('camera') && (priorities.includes('camera') || usages.includes('camera') || soft.value_focus === 'camera')
    ? ['camera_photo', 'camera_video', 'camera'] : [];
  const batteryMetrics = ['battery_runtime'];
  const performanceScores = comparableScores(performanceMeasurements, products, performanceMetrics);
  const photoScores = comparableScores(performanceMeasurements, products, cameraMetrics);
  const batteryScores = comparableScores(performanceMeasurements, products, batteryMetrics);
  const partialPerformance = performanceScores.size ? new Map()
    : partialScoreAdjustments(performanceMeasurements, products, performanceMetrics);
  const partialAdjustments = [
    [photoScores, cameraMetrics, 0.15],
    [batteryScores, batteryMetrics, weights.battery]
  ].map(([sharedScores, metrics, weight]) => [
    sharedScores.size ? new Map() : partialScoreAdjustments(performanceMeasurements, products, metrics), weight
  ]);
  partialAdjustments.push([partialPerformance, weights.memory_spec]);
  const dimensions = products.map(product => product.dimensions_mm);
  const compact = (priorities.includes('portability') || profile.common?.mobility === 'high') &&
    dimensions.every(size => Array.isArray(size) && size.length === 3 &&
      size.every(value => Number.isFinite(value) && value > 0));
  const capacity = size => size.reduce((volume, value) => volume * value, 1);
  const minVolume = compact ? Math.min(...dimensions.map(capacity)) : null;
  if (photoScores.size) {
    // Reserve a camera weight only when all eligible options have comparable evidence.
    const cameraRank1 = soft.priority_mode === 'ranked' && priorities[0] === 'camera';
    const cameraFactor = soft.value_focus === 'camera' ? 0.6 : (cameraRank1 ? 0.68 : 0.85);
    for (const metric of Object.keys(weights)) weights[metric] *= cameraFactor;
    weights.camera_quality = soft.value_focus === 'camera' ? 0.40 : (cameraRank1 ? 0.32 : 0.15);
  }

  const hasGameFit = eligibleEntries.some(entry => entry.gameEval && entry.gameEval.game_fit_score !== null);
  if (hasGameFit) {
    for (const metric of Object.keys(weights)) weights[metric] *= 0.78;
    weights.game_fit = 0.22;
  }

  const prepared = eligibleEntries.map(({ cand, priceKrw, priceExpired, gameEval }) => {
    const evaluation = evaluateCandidateMetrics(cand, priceKrw, profile, purchaseConditions, maxObservedPrice, priceExpired);
    const scores = evaluation.metric_scores;
    if (gameEval) {
      if (gameEval.game_fit_score !== null) {
        scores.game_fit = gameEval.game_fit_score;
      }
      for (const note of gameEval.cautions) {
        if (!evaluation.insufficient_info_notes.includes(note)) evaluation.insufficient_info_notes.push(note);
      }
    }
    const id = String(cand.variant_id);
    const mId = String(cand.smartphone_id);
    const blend = (spec, measured) => spec == null ? measured : (spec + measured) / 2;
    const perfScore = performanceScores.get(id) ?? performanceScores.get(mId);
    if (perfScore != null) {
      scores.memory_spec = blend(scores.memory_spec, perfScore);
      evaluation.insufficient_info_notes = evaluation.insufficient_info_notes.filter(note => !note.startsWith('칩셋 벤치마크'));
      evaluation.insufficient_info_notes.push(performanceMetrics.includes('sustained')
        ? '동일 기준의 CPU·GPU·게임 벤치마크 지표는 반영했습니다(용도별 실측 자료와는 별도).'
        : '동일 기준의 CPU·GPU 벤치마크 지표는 반영했습니다(용도별 실측 자료와는 별도).');
    }
    if (partialPerformance.has(id)) {
      evaluation.insufficient_info_notes = evaluation.insufficient_info_notes.filter(note => !note.startsWith('칩셋 벤치마크'));
      evaluation.insufficient_info_notes.push('같은 시험으로 비교할 수 있는 일부 제품의 성능 자료를 제한적으로 반영했습니다.');
    }
    if (batteryScores.has(id)) scores.battery = blend(scores.battery, batteryScores.get(id));
    const photoScore = photoScores.get(id) ?? photoScores.get(mId);
    if (photoScore != null) {
      scores.camera_quality = photoScore;
      evaluation.insufficient_info_notes = evaluation.insufficient_info_notes.filter(note => !note.startsWith('카메라 실사용'));
    }
    if (compact && scores.portability != null) {
      scores.portability = 0.8 * scores.portability + 0.2 * minVolume / capacity(cand.dimensions_mm);
    }
    return { cand, priceKrw, evaluation, gameEval };
  });

  const hasComparableMeasurements = Boolean(performanceScores.size || photoScores.size || batteryScores.size);
  const nonPriceWeights = { ...weights, budget_fit: 0 };
  const values = hasComparableMeasurements && prepared.every(row => row.priceKrw > 0)
    ? prepared.map(row => computeWeightedScore(row.evaluation.metric_scores, nonPriceWeights) / row.priceKrw)
    : [];
  const bestValue = values.length ? Math.max(...values) : 0;
  const criticalMetrics = resolveSmartphoneCriticalMetrics(priorities);
  const scored = prepared.map(({ cand, priceKrw, evaluation: evalResult, gameEval }, index) => {
    if (bestValue > 0 && evalResult.metric_scores.budget_fit != null) {
      evalResult.metric_scores.budget_fit = 0.75 * evalResult.metric_scores.budget_fit + 0.25 * values[index] / bestValue;
    }
    // Partial evidence is a bounded correction; it does not renormalize anyone's
    // baseline metrics or affect price-to-performance for uncovered models.
    const measuredDelta = partialAdjustments.reduce((sum, [adjustments, weight]) =>
      sum + (adjustments.get(String(cand.variant_id)) ?? 0) * weight * 0.5, 0);
    const correction = Math.max(-0.025, Math.min(0.025, measuredDelta));
    const internalScore = clamp01(computeWeightedScore(evalResult.metric_scores, weights, criticalMetrics, soft.priority_mode || 'auto') + correction + preferenceMatchDelta(profile, 'smartphone', cand, hard, soft, purchaseConditions.purchase_reason));
    return {
      candidate: gameEval?.results?.length ? { ...cand, game_compatibility: gameEval.results } : cand,
      effective_price_krw: priceKrw,
      price_source: priceKrw !== null ? (cand.price?.price_source || 'verified_sale') : null,
      released_on_kr: cand.released_on_kr,
      missing_metrics: evalResult.missing_metrics,
      insufficient_info: evalResult.insufficient_info,
      insufficient_info_notes: evalResult.insufficient_info_notes,
      price_caution: evalResult.price_caution,
      ...(gameEval?.results?.length ? { game_compatibility: gameEval.results } : {}),
      _internal_metric_scores: evalResult.metric_scores,
      _internal_score: internalScore
    };
  });

  scored.sort(compareRankedEntries);

  const ranked = scored.map((entry, idx) => ({
    ...entry,
    rank: idx + 1
  }));

  const seenModels = new Set();
  const dedupedModels = [];
  for (const entry of ranked) {
    const { smartphone_id, domestic_model_number } = entry.candidate;
    const modelKey = JSON.stringify([String(smartphone_id), domestic_model_number]);
    if (seenModels.has(modelKey)) continue;
    seenModels.add(modelKey);
    dedupedModels.push(entry);
  }
  const preferredBrands = !purchaseConditions._devicePreferenceDefaults?.brands && Array.isArray(soft.preferred_brands) ? soft.preferred_brands.map(b => String(b).toLowerCase()) : [];
  const preferredPool = preferredBrands.length > 0
    ? dedupedModels.filter(entry => preferredBrands.includes(String(entry.candidate.brand || '').toLowerCase()))
    : [];
  const selectionPool = preferredPool.length > 0 ? preferredPool : dedupedModels;
  const singleBrandLocked = (Array.isArray(hard.allowed_brands) && hard.allowed_brands.length === 1) ||
    (preferredBrands.length === 1 && preferredPool.length > 0);
  const top = selectDiverseTopCandidates(selectionPool, MAX_RECOMMENDED_ITEMS, { singleBrandLocked });
  top.forEach((entry, idx) => { entry.rank = idx + 1; });

  return {
    policy_version: RANKING_POLICY_VERSION,
    status: 'recommend',
    ranked_candidates: ranked,
    top_candidates: top,
    public_ranking: top.map(stripInternalRankingFields),
    excluded_candidates: excludedCandidates,
    _internal_weights: weights
  };
}

function buildFallbackItemText(entry, soft = {}) {
  const cand = entry.candidate;
  const priceText = entry.effective_price_krw
    ? `${entry.effective_price_krw.toLocaleString('ko-KR')}원`
    : '가격 확인 필요';
  const specParts = [`${cand.storage_gb}GB`];
  if (cand.ram_gb != null) specParts.push(`RAM ${cand.ram_gb}GB`);
  if (cand.screen_inches != null) specParts.push(`${cand.screen_inches}형`);
  if (cand.refresh_hz != null) specParts.push(`${cand.refresh_hz}Hz`);
  if (cand.battery_mah != null) specParts.push(`${cand.battery_mah}mAh`);
  if (cand.weight_g != null) specParts.push(`${cand.weight_g}g`);

  const pros = [];
  if (Array.isArray(cand.game_compatibility)) {
    for (const g of cand.game_compatibility) {
      if (['meets_target_tier', 'meets_recommended', 'meets_minimum'].includes(g.status) && g.summary_note) {
        pros.push(g.summary_note);
      }
    }
  }
  if (soft?.value_focus === 'performance') pros.push('가격 대비 성능 우수');
  else if (soft?.value_focus === 'camera') pros.push('가격 대비 카메라 우수');
  for (const r of (cand.eligible_reasons || []).slice(0, 3)) {
    if (r.code === 'budget_headroom') pros.push(`예산 대비 ${Number(r.value).toLocaleString('ko-KR')}원 여유`);
    else if (r.code === 'budget_limit_met') pros.push(`예산 상한(${Number(r.value).toLocaleString('ko-KR')}원)에 딱 맞는 구성`);
    else if (r.code === 'storage_meets_requirement') pros.push(`저장 용량 ${r.value}GB 조건 충족`);
    else if (r.code === 'preferred_brand_match') pros.push(`선호 제조사(${r.value}) 일치`);
    else if (r.code === 'preferred_os_match') pros.push(`선호 운영체제(${r.value}) 일치`);
    else if (r.code === 'lighter_than_owned') pros.push(`기존 기기보다 가벼운 무게(${r.value}g)`);
    else if (r.code === 'higher_refresh_than_owned') pros.push(`기존 기기보다 높은 주사율(${r.value}Hz)`);
  }
  if (!pros.length) {
    pros.push(`필수 조건을 모두 충족하는 검증 모델 (${specParts.join(' · ')})`);
  }

  const cons = [...entry.insufficient_info_notes];
  if (Array.isArray(cand.game_compatibility)) {
    for (const g of cand.game_compatibility) {
      if (g.status === 'below_minimum' && g.summary_note && !cons.includes(g.summary_note)) {
        cons.push(g.summary_note);
      }
    }
  }
  if (entry.price_caution) cons.push(entry.price_caution);

  const explanation = `${entry.rank}순위 추천: ${cand.model_name} (${specParts.join(', ')}) — 확인된 가격 ${priceText} 기준으로 요청 조건과 성향 가중치에 가장 잘 부합합니다.`;

  return { explanation, pros, cons };
}

function buildFallbackRecommendationOutput(rankingResult, aiContext) {
  const common = aiContext?.profile_snapshot?.common || {};
  const soft = aiContext?.purchase_conditions?.soft || {};

  const profileRefs = [];
  if (common.spending_style) profileRefs.push('common.spending_style');
  if (Array.isArray(common.usages) && common.usages.length) profileRefs.push('common.usages');
  if (Array.isArray(soft.preferred_brands) && soft.preferred_brands.length) profileRefs.push('soft.preferred_brands');
  if (soft.preferred_os) profileRefs.push('soft.preferred_os');
  if (Array.isArray(soft.priorities) && soft.priorities.length) profileRefs.push('soft.priorities');
  if (soft.value_focus) profileRefs.push('soft.value_focus');
  if (soft.spending_intent) profileRefs.push('soft.spending_intent');
  if (!profileRefs.length) profileRefs.push('common.usages');

  const items = (rankingResult?.top_candidates || []).map(entry => {
    const cand = entry.candidate;
    const reasonCodes = (cand.eligible_reasons || []).map(r => r.code).slice(0, 3);
    const evidence = [];
    if (entry.effective_price_krw !== null) {
      evidence.push({
        variant_id: String(cand.variant_id),
        field: 'price',
        price_observation_id: cand.price?.observation_id ?? null,
        total_krw: entry.effective_price_krw
      });
    }
    evidence.push({
      variant_id: String(cand.variant_id),
      field: 'storage_gb',
      value: cand.storage_gb
    });
    if (cand.weight_g !== null && cand.weight_g !== undefined) {
      evidence.push({ variant_id: String(cand.variant_id), field: 'weight_g', value: cand.weight_g });
    }

    const uncertainties = [...entry.insufficient_info_notes];
    if (entry.price_caution && !uncertainties.includes(entry.price_caution)) {
      uncertainties.push(entry.price_caution);
    }
    for (const caution of (aiContext?.upgrade_decision?.unverified_cautions || [])) {
      if (typeof caution === 'string' && caution.trim() && !uncertainties.includes(caution.trim())) {
        uncertainties.push(caution.trim().slice(0, 300));
      }
    }

    const text = buildFallbackItemText(entry, soft);
    return {
      variant_id: String(cand.variant_id),
      rank: entry.rank,
      profile_refs: profileRefs,
      reason_codes: reasonCodes,
      evidence,
      uncertainties,
      explanation: text.explanation,
      pros: text.pros,
      cons: text.cons
    };
  });

  return {
    status: 'recommend',
    items,
    questions: []
  };
}

module.exports = {
  RANKING_POLICY_VERSION,
  performanceIntent,
  MAX_RECOMMENDED_ITEMS,
  BASE_METRIC_WEIGHTS,
  PRICE_SOURCE_RELIABILITY,
  computeUserMetricWeights,
  validateCandidateEligibility,
  evaluateCandidateMetrics,
  computeWeightedScore,
  rankSmartphoneCandidates,
  stripInternalRankingFields,
  buildFallbackRecommendationOutput
};
