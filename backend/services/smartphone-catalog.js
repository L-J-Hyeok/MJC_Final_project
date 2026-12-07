'use strict';

const { isFoldableModel, isGiftQuery } = require('./nl-parser');

const appError = require('../http/app-error');
function fail(code = 'INVALID_INPUT', status = 422) {
  return appError(code, status);
}

function isPlainObject(x) {
  return Boolean(x) && typeof x === 'object' && !Array.isArray(x);
}

function object(x, keys) {
  if (!isPlainObject(x) || Object.keys(x).some(k => !keys.includes(k))) throw fail();
}

function id(x) {
  if (typeof x !== 'string' || !/^(?:[1-9][0-9]{0,19})$/.test(x) || BigInt(x) > 18446744073709551615n) throw fail();
  return x;
}

function integer(x, min = 1, max = 1000000) {
  if (!Number.isInteger(x) || x < min || x > max) throw fail();
  return x;
}

function str(x, max, nullable = false) {
  if (nullable && (x === undefined || x === null)) return null;
  if (typeof x !== 'string' || !x.trim() || [...x.trim()].length > max) throw fail();
  return x.trim();
}

function option(x, values) {
  if (x === undefined || x === null) return null;
  if (!values.includes(x)) throw fail();
  return x;
}

function boolOption(x) {
  if (x === undefined || x === null) return null;
  if (typeof x !== 'boolean') throw fail();
  return x;
}

function list(x, values, min, max) {
  if (!Array.isArray(x) || x.length < min || x.length > max || new Set(x).size !== x.length || x.some(v => !values.includes(v))) throw fail();
  return x;
}

const { USAGES } = require('./usage-options');
const BRANDS = ['samsung', 'apple'];
const OS_VALUES = ['android', 'ios'];
const PRIORITIES = ['battery', 'camera', 'performance', 'portability', 'display'];

const BRAND_OS = { samsung: 'android', apple: 'ios' };

// Date boundary: D in Asia/Seoul, inclusive [D - 3 calendar years, D]. Leap day Feb 29 -> Feb 28 in target year.
function kstDateString(nowInput = new Date()) {
  const d = nowInput instanceof Date ? nowInput : new Date(nowInput);
  if (Number.isNaN(d.getTime())) throw fail();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return fmt.format(d);
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
}

function releaseWindowKst(nowInput = new Date()) {
  const maxDate = typeof nowInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(nowInput)
    ? nowInput
    : kstDateString(nowInput);
  const [yStr, mStr, dStr] = maxDate.split('-');
  const targetYear = Number(yStr) - 3;
  const month = Number(mStr);
  let day = Number(dStr);
  if (month === 2 && day === 29 && !isLeapYear(targetYear)) {
    day = 28;
  }
  const minDate = `${String(targetYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { minDate, maxDate };
}

function isWithinReleaseWindow(releasedOnKr, nowInput = new Date()) {
  if (!releasedOnKr || typeof releasedOnKr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(releasedOnKr)) return false;
  const { minDate, maxDate } = releaseWindowKst(nowInput);
  return releasedOnKr >= minDate && releasedOnKr <= maxDate;
}


function observationColorScope(conditionsText) {
  return conditionsText?.match(/\[scope:(capacity_common|exact_color)\](?: \[color_origin:[^\]]+\])?$/)?.[1] || null;
}

function compareObservationRecency(a, b) {
  const elapsed = new Date(b.observed_at) - new Date(a.observed_at);
  if (elapsed !== 0) return elapsed;
  const left = BigInt(String(a.id));
  const right = BigInt(String(b.id));
  return left === right ? 0 : left > right ? -1 : 1;
}

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

// Evaluate a single price observation against reference timestamp `now`
function evaluateObservation(obs, nowInput = new Date(), { pending = false } = {}) {
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const nowMs = now.getTime();
  const observedAt = obs.observed_at instanceof Date ? obs.observed_at : new Date(obs.observed_at);
  const expiresAt = obs.expires_at instanceof Date ? obs.expires_at : new Date(obs.expires_at);
  const obsMs = observedAt.getTime();
  const expMs = expiresAt.getTime();

  const amount = Number(obs.amount_krw);
  const shippingKnown = obs.shipping_krw !== null && obs.shipping_krw !== undefined;
  const shipping = shippingKnown ? Number(obs.shipping_krw) : null;
  const total = shippingKnown && Number.isInteger(amount) && amount > 0 && Number.isInteger(shipping) && shipping >= 0
    ? amount + shipping
    : null;

  const observed = obs.observed_at != null && Number.isFinite(obsMs) && obsMs <= nowMs;
  const hasValidExpiry = obs.expires_at != null && Number.isFinite(expMs) && Number.isFinite(obsMs) && expMs > obsMs;
  const ttlWithin24h = hasValidExpiry && (expMs - obsMs) <= TWENTY_FOUR_HOURS_MS;
  const isExpired = Boolean(
    !Number.isFinite(obsMs) ||
    !hasValidExpiry ||
    expMs <= nowMs ||
    (nowMs - obsMs) >= TWENTY_FOUR_HOURS_MS
  );

  const flagsOk = ['unconditional', 'in_stock', 'is_new', 'is_unlocked'].every(key => obs[key] === true || obs[key] === 1);
  let metadata = obs.price_metadata_json || null;
  if (typeof metadata === 'string') { try { metadata = JSON.parse(metadata); } catch (_) { metadata = {}; } }
  const sellerPolicy = require('./danawa-seller-prices');
  const designated = !metadata || sellerPolicy.isAllowedSeller(metadata.seller_key);
  const priceSource = metadata?.price_type || (
    obs.seller_name === '다나와 기준 최저가'
      ? 'danawa_reference'
      : obs.source_name === 'admin_snapshot'
        ? 'reference_sale'
        : 'verified_sale'
  );
  let validUrl = false;
  try {
    const url = new URL(obs.source_url);
    validUrl = ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  } catch (_) { /* Missing or malformed observation source. */ }
  const invalid = [obs, metadata].some(row => row && (
    row.invalidated_at || row.voided_at || row.cancelled_at || row.revoked_at ||
    row.valid === false || row.invalidated === true ||
    ['invalid', 'voided', 'cancelled', 'revoked', 'rejected'].includes(row.status)
  ));
  const usable = observed && !invalid && (pending || /^[1-9]\d*$/.test(String(obs.id))) &&
    obs.variant_id != null && typeof obs.source_name === 'string' && obs.source_name.trim() &&
    validUrl && Number.isSafeInteger(amount) && amount > 0;
  const referenceUsable = Boolean(usable && priceSource === 'danawa_reference' &&
    [obs.is_new, obs.is_unlocked].every(flag => flag === true || flag === 1));
  const eligible = Boolean(usable && priceSource === 'verified_sale' && flagsOk && total !== null
    && designated && (!metadata || (metadata.version === 1 && metadata.price_type === 'verified_sale')));
  const purchaseVerified = Boolean(eligible && !isExpired && ttlWithin24h);

  return {
    observation_id: String(obs.id),
    variant_id: String(obs.variant_id),
    source_name: obs.source_name,
    source_url: obs.source_url,
    seller_name: obs.seller_name,
    amount_krw: amount,
    shipping_krw: shipping,
    total_krw: total,
    observed_at: Number.isFinite(obsMs) ? observedAt.toISOString() : null,
    expires_at: Number.isFinite(expMs) ? expiresAt.toISOString() : null,
    price_source: priceSource,
    observation_usable: Boolean(usable),
    reference_usable: referenceUsable,
    retained_observation: eligible || referenceUsable,
    color_scope: observationColorScope(obs.conditions_text),
    danawa_product_url: metadata?.danawa_product_url || null,
    seller_product_url: metadata?.seller_product_url || null,
    danawa_product_code: metadata?.product_code || null,
    seller_key: metadata?.seller_key || null,
    designated_seller: designated,
    purchase_verified: purchaseVerified,
    warning: metadata ? '조회 시점의 참고 정보입니다. 배송비·판매 조건에 따라 실제 결제금액이 달라질 수 있습니다.' : null,
    conditions_text: obs.conditions_text,
    unconditional: obs.unconditional == null ? null : Boolean(obs.unconditional),
    in_stock: obs.in_stock == null ? null : Boolean(obs.in_stock),
    is_new: obs.is_new == null ? null : Boolean(obs.is_new),
    is_unlocked: obs.is_unlocked == null ? null : Boolean(obs.is_unlocked),
    is_expired: isExpired,
    eligible
  };
}

// Group by (source_name, seller_name), pick latest by (observed_at DESC, id DESC) per seller+source,
// then select lowest total_krw among eligible latest observations.
function selectBestPrice(observations, nowInput = new Date()) {
  if (!Array.isArray(observations) || observations.length === 0) {
    return { selected: null, latest_by_seller: [] };
  }
  const latestMap = new Map();
  for (const raw of observations) {
    const evaluated = evaluateObservation(raw, nowInput);
    if (!evaluated.retained_observation && !(evaluated.observation_usable && evaluated.price_source === 'reference_sale')) continue;
    const key = `${observationColorScope(raw.conditions_text) === 'capacity_common' ? 'common' : 'direct'}\u0000${raw.source_name}\u0000${raw.seller_name}`;
    const current = latestMap.get(key);
    if (!current) {
      latestMap.set(key, raw);
      continue;
    }
    if (compareObservationRecency(raw, current) < 0) {
      latestMap.set(key, raw);
    }
  }

  const evaluatedLatest = [];
  for (const raw of latestMap.values()) {
    evaluatedLatest.push(evaluateObservation(raw, nowInput));
  }

  evaluatedLatest.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.is_expired !== b.is_expired) return a.is_expired ? 1 : -1;
    if (a.total_krw !== null && b.total_krw !== null && a.total_krw !== b.total_krw) {
      return a.total_krw - b.total_krw;
    }
    const tA = new Date(a.observed_at).getTime();
    const tB = new Date(b.observed_at).getTime();
    if (tA !== tB) return tB - tA;
    return BigInt(a.observation_id) < BigInt(b.observation_id) ? -1 : 1;
  });

  const eligibleList = evaluatedLatest.filter(x => x.eligible);
  return {
    selected: eligibleList.length > 0 ? eligibleList[0] : null,
    latest_by_seller: evaluatedLatest
  };
}

function validateCatalogQuery(q) {
  object(q, ['brand', 'os', 'storage_gb', 'only_recommendable', 'include_test', 'limit', 'cursor', 'comparison']);
  let limit = 20;
  if (q.limit !== undefined) {
    if (typeof q.limit !== 'string' || !/^[1-9][0-9]?$/.test(q.limit)) throw fail();
    limit = integer(Number(q.limit), 1, 50);
  }
  const cursor = q.cursor === undefined ? '0' : id(q.cursor);
  const brand = q.brand === undefined ? null : option(q.brand, BRANDS);
  const os = q.os === undefined ? null : option(q.os, OS_VALUES);
  let storage_gb = null;
  if (q.storage_gb !== undefined) {
    if (typeof q.storage_gb !== 'string' || !/^[1-9][0-9]{0,3}$/.test(q.storage_gb)) throw fail();
    storage_gb = integer(Number(q.storage_gb), 1, 4096);
  }
  let only_recommendable = true;
  if (q.only_recommendable !== undefined) {
    if (q.only_recommendable !== 'true' && q.only_recommendable !== 'false') throw fail();
    only_recommendable = q.only_recommendable === 'true';
  }
  let include_test = false;
  if (q.include_test !== undefined) {
    if (q.include_test !== 'true' && q.include_test !== 'false') throw fail();
    include_test = q.include_test === 'true';
    if (include_test && process.env.NODE_ENV !== 'test') throw fail();
  }
  if (q.comparison !== undefined && !['true', 'false'].includes(q.comparison)) throw fail();
  return { brand, os, storage_gb, only_recommendable, include_test, limit, cursor, comparison: q.comparison === 'true' };
}

// Preserve explicit flagship-only requirements even when analysis omits them.
function requiresFlagship(text) {
  return typeof text === 'string' && /(?:플래그십|flagship)(?:\s*(?:스마트폰|모델|제품|기종))?(?:은|이|를)?\s*(?:필수|만(?=\s|추천|$))|(?:필수|반드시|무조건)\s*(?:고성능\s*)?(?:플래그십|flagship)/iu.test(text);
}

// Validate candidate search / recommendation input body.
// Semantic missing budget_max_krw or usages returns clarify questions instead of 422,
// while invalid types/ranges/unknown keys throw 422 INVALID_INPUT.
function validateCandidateInput(body, profileSmartphone = {}) {
  object(body, ['expected_profile_version', 'hard', 'soft', 'replacement_device_id', 'purchase_reason', 'upgrade_context', 'include_test']);
  const expected_profile_version = integer(body.expected_profile_version, 1, 4294967295);
  if (!isPlainObject(body.hard)) throw fail();
  object(body.hard, [
    'budget_min_krw',
    'budget_max_krw',
    'budget_unlimited',
    'unsupported_requirements',
    'usages',
    'allowed_brands',
    'excluded_brands',
    'required_os',
    'min_storage_gb',
    'min_ram_gb',
    'max_weight_g',
    'min_refresh_hz',
    'min_screen_inches',
    'max_screen_inches',
    'min_battery_mah',
    'min_wired_charging_w',
    'min_release_year',
    'require_5g',
    'require_wireless_charging',
    'exclude_foldable'
  ]);

  const h = body.hard;
  const questions = [];

  const budgetUnlimited = boolOption(h.budget_unlimited) === true;
  if (budgetUnlimited && h.budget_max_krw != null) throw fail();
  let budget_max_krw = null;
  if (h.budget_max_krw === undefined || h.budget_max_krw === null) {
    if (!budgetUnlimited) questions.push('최대 예산(원)을 확인해 주세요.');
  } else {
    budget_max_krw = integer(h.budget_max_krw, 1, 10000000);
  }
  const budget_min_krw = h.budget_min_krw === undefined || h.budget_min_krw === null ? null : integer(h.budget_min_krw, 1, 10000000);
  if (budget_min_krw !== null && budget_max_krw !== null && budget_min_krw > budget_max_krw) {
    questions.push('최소 예산이 최대 예산보다 큽니다. 예산 범위를 다시 확인해 주세요.');
  }

  let usages = null;
  if (h.usages === undefined || h.usages === null || (Array.isArray(h.usages) && h.usages.length === 0)) {
    questions.push('이번 구매의 주요 사용 목적을 1개 이상 선택해 주세요.');
  } else {
    usages = list(h.usages, USAGES, 1, USAGES.length);
  }

  const allowed_brands = h.allowed_brands === undefined || h.allowed_brands === null
    ? ['samsung', 'apple']
    : list(h.allowed_brands, BRANDS, 1, 2);
  const excluded_brands = h.excluded_brands === undefined || h.excluded_brands === null
    ? []
    : list(h.excluded_brands, BRANDS, 0, 2);

  const required_os = option(h.required_os, OS_VALUES);
  const min_storage_gb = h.min_storage_gb === undefined || h.min_storage_gb === null ? null : integer(h.min_storage_gb, 1, 4096);
  const min_ram_gb = h.min_ram_gb === undefined || h.min_ram_gb === null ? null : integer(h.min_ram_gb, 1, 128);
  const max_weight_g = h.max_weight_g === undefined || h.max_weight_g === null ? null : integer(h.max_weight_g, 1, 2000);
  const min_refresh_hz = h.min_refresh_hz === undefined || h.min_refresh_hz === null ? null : integer(h.min_refresh_hz, 1, 1000);
  const min_screen_inches = h.min_screen_inches === undefined || h.min_screen_inches === null ? null : Number(h.min_screen_inches);
  const max_screen_inches = h.max_screen_inches === undefined || h.max_screen_inches === null ? null : Number(h.max_screen_inches);
  if ((min_screen_inches !== null && (!Number.isFinite(min_screen_inches) || min_screen_inches <= 0 || min_screen_inches > 20)) ||
      (max_screen_inches !== null && (!Number.isFinite(max_screen_inches) || max_screen_inches <= 0 || max_screen_inches > 20))) {
    throw fail();
  }
  const min_battery_mah = h.min_battery_mah === undefined || h.min_battery_mah === null ? null : integer(h.min_battery_mah, 100, 30000);
  const min_wired_charging_w = h.min_wired_charging_w === undefined || h.min_wired_charging_w === null ? null : integer(h.min_wired_charging_w, 5, 300);
  const min_release_year = h.min_release_year === undefined || h.min_release_year === null ? null : integer(h.min_release_year, 2015, 2030);
  const require_5g = boolOption(h.require_5g) === true;
  const require_wireless_charging = boolOption(h.require_wireless_charging) === true;
  const exclude_foldable = boolOption(h.exclude_foldable) === true;

  // Check contradictory hard conditions (e.g., Samsung only + iOS, or Apple only + Android)
  if (required_os) {
    const compatibleBrands = allowed_brands.filter(b => BRAND_OS[b] === required_os);
    if (compatibleBrands.length === 0) {
      questions.push('선택한 필수 제조사와 필수 운영체제(OS) 조건이 서로 충돌합니다. 조건을 확인해 주세요.');
    }
  }

  let softInput = {};
  if (body.soft !== undefined && body.soft !== null) {
    object(body.soft, ['preferred_brands', 'priorities', 'priority_mode', 'preferred_os', 'value_focus', 'spending_intent', 'conceded_axes', 'target_games', 'game_tier']);
    softInput = body.soft;
  }

  const giftQuery = isGiftQuery(body.purchase_reason);
  const hasExplicitBrandConstraint = (h.allowed_brands != null && allowed_brands.length === 1) || excluded_brands.length > 0;
  const mergedSoft = {
    preferred_brands: softInput.preferred_brands !== undefined
      ? list(softInput.preferred_brands === null ? [] : softInput.preferred_brands, BRANDS, 0, 2)
      : (!giftQuery && !hasExplicitBrandConstraint && Array.isArray(profileSmartphone.preferred_brands) ? profileSmartphone.preferred_brands : []),
    priorities: softInput.priorities !== undefined
      ? list(softInput.priorities === null ? [] : softInput.priorities, PRIORITIES, 0, 3)
      : (!giftQuery && Array.isArray(profileSmartphone.priorities) ? profileSmartphone.priorities : []),
    preferred_os: softInput.preferred_os !== undefined
      ? option(softInput.preferred_os, OS_VALUES)
      : (!giftQuery && !hasExplicitBrandConstraint ? (profileSmartphone.preferred_os || null) : null)
  };
  if (softInput.priority_mode !== undefined && softInput.priority_mode !== null) {
    mergedSoft.priority_mode = option(softInput.priority_mode, ['auto', 'ranked', 'equal']);
  }
  if (softInput.value_focus !== undefined) {
    mergedSoft.value_focus = option(softInput.value_focus, ['performance', 'camera']);
  }
  if (softInput.spending_intent !== undefined) {
    mergedSoft.spending_intent = option(softInput.spending_intent, ['budget_saver', 'value', 'balanced', 'premium']);
  }
  if (softInput.conceded_axes !== undefined && softInput.conceded_axes !== null) {
    const ca = list(softInput.conceded_axes, ['battery', 'camera', 'performance', 'portability', 'display', 'price'], 0, 6);
    if (ca.length) mergedSoft.conceded_axes = ca;
  }
  if (softInput.target_games !== undefined && softInput.target_games !== null) {
    if (!Array.isArray(softInput.target_games) || softInput.target_games.length > 5 ||
        softInput.target_games.some(s => typeof s !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))) {
      throw fail();
    }
    if (softInput.target_games.length > 0) mergedSoft.target_games = [...new Set(softInput.target_games)];
  }
  if (softInput.game_tier !== undefined && softInput.game_tier !== null) {
    mergedSoft.game_tier = option(softInput.game_tier, ['minimum', 'recommended', 'high', 'ultra']);
  }

  const replacement_device_id = body.replacement_device_id === undefined || body.replacement_device_id === null
    ? null
    : id(body.replacement_device_id);
  const purchase_reason = str(body.purchase_reason, 300, true);
  const unsupported = h.unsupported_requirements === undefined ? [] : h.unsupported_requirements;
  if (!Array.isArray(unsupported) || unsupported.length > 10) throw fail();
  const unsupported_requirements = [...new Set(unsupported.map(item => str(item, 200)))];
  if (requiresFlagship(purchase_reason) && !unsupported_requirements.some(requiresFlagship)) {
    unsupported_requirements.push('플래그십 필수');
  }
  for (const requirement of unsupported_requirements) {
    questions.push(`현재 카탈로그에서 필수 조건 “${requirement}”을(를) 검증할 수 없습니다. 검증 가능한 조건으로 구체화하거나 이 조건을 완화할지 알려 주세요.`);
  }
  const upgrade_context = body.upgrade_context === undefined ? null : body.upgrade_context;

  let include_test = false;
  if (body.include_test !== undefined) {
    if (typeof body.include_test !== 'boolean') throw fail();
    if (body.include_test && process.env.NODE_ENV !== 'test') throw fail();
    include_test = body.include_test;
  }

  return {
    expected_profile_version,
    hard: {
      ...(budget_min_krw !== null ? { budget_min_krw } : {}),
      budget_max_krw,
      ...(budgetUnlimited ? { budget_unlimited: true } : {}),
      ...(unsupported_requirements.length ? { unsupported_requirements } : {}),
      usages,
      allowed_brands,
      ...(excluded_brands.length ? { excluded_brands } : {}),
      required_os,
      min_storage_gb,
      ...(min_ram_gb !== null ? { min_ram_gb } : {}),
      max_weight_g,
      min_refresh_hz,
      ...(min_screen_inches !== null ? { min_screen_inches } : {}),
      ...(max_screen_inches !== null ? { max_screen_inches } : {}),
      ...(min_battery_mah !== null ? { min_battery_mah } : {}),
      ...(min_wired_charging_w !== null ? { min_wired_charging_w } : {}),
      ...(min_release_year !== null ? { min_release_year } : {}),
      require_5g,
      require_wireless_charging,
      ...(exclude_foldable ? { exclude_foldable: true } : {})
    },
    soft: mergedSoft,
    replacement_device_id,
    purchase_reason,
    upgrade_context,
    include_test,
    clarify_questions: questions
  };
}

function effectiveBudgetPriceKrw(price, now = new Date()) {
  if (!price || (price.is_expired && !price.retained_observation)) return null;
  if (!price.retained_observation && price.expires_at != null) {
    const expiry = Date.parse(price.expires_at);
    if (!Number.isFinite(expiry) || expiry <= new Date(now).getTime()) return null;
  }
  if (price.eligible) {
    if (Number.isSafeInteger(price.total_krw) && price.total_krw > 0) return price.total_krw;
    if (price.development_only === true && Number.isSafeInteger(price.budget_basis_krw) && price.budget_basis_krw > 0) {
      return price.budget_basis_krw;
    }
  }
  if (price.price_source === 'danawa_reference' && (!price.is_expired || price.retained_observation) && price.observation_id) {
    const basis = Number(price.budget_basis_krw || price.amount_krw);
    if (Number.isSafeInteger(basis) && basis > 0) return basis;
  }
  return null;
}

// 스마트폰 18종 물리·스펙 Hard-Filter 단일 판정 함수(SSOT): matchesHardConditions와 recommendation-ranker 공용
function checkSmartphoneSpecHardConditions(candidate, hard = {}) {
  if (Array.isArray(hard.allowed_brands) && hard.allowed_brands.length && !hard.allowed_brands.includes(candidate.brand)) {
    return { eligible: false, reason: 'BRAND_FILTER_MISMATCH' };
  }
  if (Array.isArray(hard.excluded_brands) && hard.excluded_brands.length && hard.excluded_brands.includes(candidate.brand)) {
    return { eligible: false, reason: 'BRAND_EXCLUDED' };
  }
  if (hard.required_os && candidate.os !== hard.required_os) {
    return { eligible: false, reason: 'OS_FILTER_MISMATCH' };
  }
  if (hard.min_storage_gb != null) {
    if (candidate.storage_gb == null || Number(candidate.storage_gb) < hard.min_storage_gb) {
      return { eligible: false, reason: 'STORAGE_BELOW_MIN' };
    }
  }
  if (hard.min_ram_gb != null) {
    const r = Number(candidate.ram_gb);
    if (candidate.ram_gb == null || !Number.isFinite(r) || r < hard.min_ram_gb) {
      return { eligible: false, reason: 'RAM_BELOW_MIN' };
    }
  }
  if (hard.max_weight_g != null) {
    const w = Number(candidate.weight_g);
    if (candidate.weight_g == null || !Number.isFinite(w) || w > hard.max_weight_g) {
      return { eligible: false, reason: 'WEIGHT_ABOVE_MAX' };
    }
  }
  if (hard.min_refresh_hz != null) {
    const hz = Number(candidate.refresh_hz);
    if (candidate.refresh_hz == null || !Number.isFinite(hz) || hz < hard.min_refresh_hz) {
      return { eligible: false, reason: 'REFRESH_BELOW_MIN' };
    }
  }
  if (hard.min_screen_inches != null) {
    const sc = Number(candidate.screen_inches);
    if (candidate.screen_inches == null || !Number.isFinite(sc) || sc < hard.min_screen_inches) {
      return { eligible: false, reason: 'SCREEN_SIZE_BELOW_MIN' };
    }
  }
  if (hard.max_screen_inches != null) {
    const sc = Number(candidate.screen_inches);
    if (candidate.screen_inches == null || !Number.isFinite(sc) || sc > hard.max_screen_inches) {
      return { eligible: false, reason: 'SCREEN_SIZE_ABOVE_MAX' };
    }
  }
  if (hard.min_battery_mah != null) {
    const bat = Number(candidate.battery_mah);
    if (candidate.battery_mah == null || !Number.isFinite(bat) || bat < hard.min_battery_mah) {
      return { eligible: false, reason: 'BATTERY_MAH_BELOW_MIN' };
    }
  }
  if (hard.min_wired_charging_w != null) {
    const rawCw = candidate.details_json?.wired_charging_w ?? candidate.wired_charging_w;
    const cw = Number(rawCw);
    if (rawCw == null || !Number.isFinite(cw) || cw < hard.min_wired_charging_w) {
      return { eligible: false, reason: 'WIRED_CHARGING_BELOW_MIN' };
    }
  }
  if (hard.min_release_year != null) {
    const yr = Number(String(candidate.released_on_kr || '').slice(0, 4));
    if (!Number.isFinite(yr) || yr < hard.min_release_year) {
      return { eligible: false, reason: 'RELEASE_YEAR_BELOW_MIN' };
    }
  }
  if (hard.require_5g && candidate.supports_5g !== true && candidate.supports_5g !== 1) {
    return { eligible: false, reason: 'MISSING_5G' };
  }
  if (hard.require_wireless_charging && candidate.wireless_charging !== true && candidate.wireless_charging !== 1) {
    return { eligible: false, reason: 'MISSING_WIRELESS_CHARGING' };
  }
  if (hard.exclude_foldable && isFoldableModel(candidate.model_name)) {
    return { eligible: false, reason: 'FOLDABLE_EXCLUDED' };
  }
  return { eligible: true };
}

function matchesHardConditions(candidate, hard, nowInput = new Date()) {
  if (!BRANDS.includes(candidate.brand)) return false;
  if (!candidate.phone_verified || !candidate.variant_verified) return false;
  if (!candidate.domestic_model_number || !candidate.released_on_kr || !candidate.os) return false;
  if (!isWithinReleaseWindow(candidate.released_on_kr, nowInput)) return false;
  if (!checkSmartphoneSpecHardConditions(candidate, hard).eligible) return false;
  const basisPrice = effectiveBudgetPriceKrw(candidate.price, nowInput);
  if (basisPrice === null) return false;
  if (hard.budget_min_krw != null && basisPrice < hard.budget_min_krw) return false;
  if (hard.budget_max_krw !== null && basisPrice > hard.budget_max_krw) return false;
  return true;
}

// Compute verified objective reason codes that AI can later reference without hallucinating
function buildEligibleReasons(candidate, hard, soft, replacementDevice, now = new Date()) {
  const reasons = [];
  if (hard.min_storage_gb !== null && Number(candidate.storage_gb) >= hard.min_storage_gb) {
    reasons.push({ code: 'storage_meets_requirement', field: 'storage_gb', value: Number(candidate.storage_gb) });
  }
  const basisPrice = effectiveBudgetPriceKrw(candidate.price, now);
  if (hard.budget_max_krw !== null && basisPrice !== null && basisPrice < hard.budget_max_krw) {
    reasons.push({ code: 'budget_headroom', field: 'total_krw', value: hard.budget_max_krw - basisPrice });
  }
  if (hard.budget_max_krw !== null && basisPrice !== null && basisPrice === hard.budget_max_krw) {
    reasons.push({ code: 'budget_limit_met', field: 'budget_basis_krw', value: basisPrice });
  }
  if (hard.budget_unlimited && basisPrice !== null) reasons.push({ code: 'eligible_price', field: 'total_krw', value: basisPrice });
  if (Array.isArray(soft.preferred_brands) && soft.preferred_brands.includes(candidate.brand)) {
    reasons.push({ code: 'preferred_brand_match', field: 'brand', value: candidate.brand });
  }
  if (soft.preferred_os && candidate.os === soft.preferred_os) {
    reasons.push({ code: 'preferred_os_match', field: 'os', value: candidate.os });
  }
  // Only compare with owned device if the owned device is a verified catalog smartphone
  if (replacementDevice && replacementDevice.source === 'catalog' && replacementDevice.product && replacementDevice.product.verified) {
    const ownedWeight = replacementDevice.product.weight_g !== null && replacementDevice.product.weight_g !== undefined
      ? Number(replacementDevice.product.weight_g)
      : null;
    const candWeight = candidate.weight_g !== null && candidate.weight_g !== undefined
      ? Number(candidate.weight_g)
      : null;
    if (ownedWeight !== null && candWeight !== null && candWeight < ownedWeight) {
      reasons.push({ code: 'lighter_than_owned', field: 'weight_g', value: candWeight });
    }
    const ownedRefresh = replacementDevice.product.refresh_hz !== null && replacementDevice.product.refresh_hz !== undefined
      ? Number(replacementDevice.product.refresh_hz)
      : null;
    const candRefresh = candidate.refresh_hz !== null && candidate.refresh_hz !== undefined
      ? Number(candidate.refresh_hz)
      : null;
    if (ownedRefresh !== null && candRefresh !== null && candRefresh > ownedRefresh) {
      reasons.push({ code: 'higher_refresh_than_owned', field: 'refresh_hz', value: candRefresh });
    }
  }
  return reasons;
}

function buildRelaxationQuestions(hard) {
  const questions = ['조건을 모두 만족하는 스마트폰 후보가 없습니다. 완화가 가능한 조건을 선택해 주세요.'];
  if (hard.budget_min_krw != null) {
    questions.push(`최소 예산(${hard.budget_min_krw.toLocaleString('ko-KR')}원) 조건을 낮출 수 있나요?`);
  }
  if (hard.budget_max_krw !== null) {
    questions.push(`예산 상한(${hard.budget_max_krw.toLocaleString('ko-KR')}원)을 조정할 수 있나요?`);
  }
  if (hard.min_storage_gb !== null) {
    questions.push(`최소 저장 용량(${hard.min_storage_gb}GB) 조건을 낮출 수 있나요?`);
  }
  if (hard.min_ram_gb != null) {
    questions.push(`최소 RAM(${hard.min_ram_gb}GB) 조건을 낮출 수 있나요?`);
  }
  if (hard.max_weight_g !== null) {
    questions.push(`최대 무게(${hard.max_weight_g}g) 제한을 완화할 수 있나요?`);
  }
  if (hard.min_refresh_hz !== null) {
    questions.push(`최소 주사율(${hard.min_refresh_hz}Hz) 제한을 완화할 수 있나요?`);
  }
  if (hard.min_screen_inches != null) {
    questions.push(`최소 화면 크기(${hard.min_screen_inches}인치 이상) 조건을 낮출 수 있나요?`);
  }
  if (hard.max_screen_inches != null) {
    questions.push(`최대 화면 크기(${hard.max_screen_inches}인치 이하) 제한을 완화할 수 있나요?`);
  }
  if (hard.min_battery_mah != null) {
    questions.push(`최소 배터리 용량(${hard.min_battery_mah}mAh) 조건을 낮출 수 있나요?`);
  }
  if (hard.min_wired_charging_w != null) {
    questions.push(`최소 유선 충전 출력(${hard.min_wired_charging_w}W) 조건을 낮출 수 있나요?`);
  }
  if (hard.min_release_year != null) {
    questions.push(`출시 연도(${hard.min_release_year}년 이후) 조건을 이전 연도 모델까지 넓힐 수 있나요?`);
  }
  if (hard.allowed_brands.length === 1 || hard.required_os !== null) {
    questions.push('제조사 또는 운영체제(OS) 범위를 넓힐 수 있나요?');
  }
  if (hard.exclude_foldable) {
    questions.push('폴더블(플립·폴드) 제외 조건을 완화할 수 있나요?');
  }
  return questions;
}

module.exports = {
  TWENTY_FOUR_HOURS_MS,
  fail,
  id,
  integer,
  str,
  object,
  kstDateString,
  releaseWindowKst,
  isWithinReleaseWindow,
  evaluateObservation,
  observationColorScope,
  compareObservationRecency,
  selectBestPrice,
  effectiveBudgetPriceKrw,
  validateCatalogQuery,
  validateCandidateInput,
  requiresFlagship,
  checkSmartphoneSpecHardConditions,
  matchesHardConditions,
  buildEligibleReasons,
  buildRelaxationQuestions
};
