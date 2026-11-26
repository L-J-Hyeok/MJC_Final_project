'use strict';

// AI 출력 스키마·사실성·근거(evidence & reason_code) 검증기 및 객관 설명 템플릿 생성기
const catalog = require('./smartphone-catalog');
const catalogEngine = require('./catalog-recommendation-engine');
const nlParser = require('./nl-parser');
const { isPlainObject } = require('./scoring-utils');

const USAGES = ['communication', 'video', 'coding', 'gaming', 'camera', 'work'];
const SPENDING_STYLES = ['value', 'balanced', 'premium'];
const MOBILITIES = ['low', 'medium', 'high'];
const ECOSYSTEMS = ['none', 'android', 'apple', 'mixed'];
const BRANDS = ['samsung', 'apple'];
const OS_VALUES = ['android', 'ios'];
const COMMON_OS_VALUES = ['android', 'ios', 'macos', 'windows'];
const PRIORITIES = ['battery', 'camera', 'performance', 'portability', 'display'];

const ALLOWED_REASON_CODES = [
  'storage_meets_requirement',
  'lighter_than_owned',
  'budget_headroom',
  'budget_limit_met',
  'eligible_price',
  'preferred_brand_match',
  'preferred_os_match',
  'higher_refresh_than_owned'
];

const ALLOWED_PROFILE_REFS = [
  'common.usages',
  'common.spending_style',
  'common.mobility',
  'common.ecosystem',
  'smartphone.preferred_brands',
  'smartphone.priorities',
  'smartphone.preferred_os',
  'soft.preferred_brands',
  'soft.priorities',
  'soft.preferred_os',
  'soft.value_focus',
  'soft.spending_intent'
];

const ALLOWED_EVIDENCE_FIELDS = [
  'price',
  'storage_gb',
  'ram_gb',
  'screen_inches',
  'refresh_hz',
  'battery_mah',
  'weight_g',
  'supports_5g',
  'wireless_charging',
  'brand',
  'os'
];

function validateAnalysisInput(body) {
  catalog.object(body, ['purpose', 'text', 'category']);
  if (!['profile', 'purchase'].includes(body.purpose)) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  if (typeof body.text !== 'string' || !body.text.trim() || [...body.text.trim()].length > 2000) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  let category;
  if (body.category !== undefined && body.category !== null) {
    if (typeof body.category !== 'string' || !['smartphone', ...catalogEngine.COMMON_CATEGORIES].includes(body.category.trim().toLowerCase())) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    category = body.category.trim().toLowerCase();
  }
  return { purpose: body.purpose, text: body.text.trim(), ...(category ? { category } : {}) };
}

function cleanStringArray(arr, maxItems = 10, maxLen = 300) {
  if (!Array.isArray(arr) || arr.length > maxItems) throw catalog.fail('AI_INVALID_RESULT', 502);
  const out = [];
  for (const item of arr) {
    if (typeof item !== 'string' || !item.trim() || [...item.trim()].length > maxLen) {
      throw catalog.fail('AI_INVALID_RESULT', 502);
    }
    out.push(item.trim());
  }
  return out;
}

function cleanEnumArray(arr, allowed, maxItems) {
  if (arr === undefined || arr === null) return undefined;
  if (!Array.isArray(arr) || arr.length > maxItems) throw catalog.fail('AI_INVALID_RESULT', 502);
  const dedup = [...new Set(arr)];
  if (dedup.some(v => !allowed.includes(v))) throw catalog.fail('AI_INVALID_RESULT', 502);
  return dedup;
}

function cleanOptionalEnum(val, allowed) {
  if (val === undefined || val === null) return undefined;
  if (!allowed.includes(val)) throw catalog.fail('AI_INVALID_RESULT', 502);
  return val;
}

function cleanOptionalInt(val, min, max) {
  if (val === undefined || val === null) return undefined;
  if (!Number.isInteger(val) || val < min || val > max) throw catalog.fail('AI_INVALID_RESULT', 502);
  return val;
}

function cleanOptionalBool(val) {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'boolean') throw catalog.fail('AI_INVALID_RESULT', 502);
  return val;
}

// Express 검증: AI가 반환한 자연어 분석 초안 JSON 스키마·허용 enum·수치 범위 확인
function validateAnalysisOutput(purpose, aiOutput, sourceText, requestedCategory = null) {
  if (!isPlainObject(aiOutput) || !isPlainObject(aiOutput.draft)) {
    throw catalog.fail('AI_INVALID_RESULT', 502);
  }
  const questions = cleanStringArray(aiOutput.questions || [], 10, 300);
  const uncertainties = cleanStringArray(aiOutput.uncertainties || [], 10, 300);

  const neg = sourceText ? nlParser.detectNegations(sourceText) : {
    negatedBrands: new Set(),
    negatedOs: new Set(),
    negatedUsages: new Set(),
    dislikesHeavy: false,
    excludesBudgetTier: false,
    excludesFoldable: false
  };

  if (purpose === 'profile') {
    const rawCommon = aiOutput.draft.common || {};
    const rawPhone = aiOutput.draft.smartphone || {};
    if (!isPlainObject(rawCommon) || !isPlainObject(rawPhone)) {
      throw catalog.fail('AI_INVALID_RESULT', 502);
    }
    const common = {};
    const usages = (cleanEnumArray(rawCommon.usages, USAGES, 6) || []).filter(u => !neg.negatedUsages.has(u));
    if (usages.length) common.usages = usages;
    const spending = cleanOptionalEnum(rawCommon.spending_style, SPENDING_STYLES);
    if (spending) common.spending_style = spending;
    const mobility = cleanOptionalEnum(rawCommon.mobility, MOBILITIES) || (neg.dislikesHeavy ? 'high' : undefined);
    if (mobility) common.mobility = mobility;
    const ecosystem = cleanOptionalEnum(rawCommon.ecosystem, ECOSYSTEMS);
    if (ecosystem) common.ecosystem = ecosystem;

    const smartphone = {};
    const prefBrands = (cleanEnumArray(rawPhone.preferred_brands, BRANDS, 2) || []).filter(b => !neg.negatedBrands.has(b));
    if (prefBrands.length) smartphone.preferred_brands = prefBrands;
    const priorities = cleanEnumArray(rawPhone.priorities, PRIORITIES, 3) || [];
    if (neg.dislikesHeavy && !priorities.includes('portability')) priorities.unshift('portability');
    if (priorities.length) smartphone.priorities = priorities.slice(0, 3);
    const prefOs = cleanOptionalEnum(rawPhone.preferred_os, OS_VALUES);
    if (prefOs && !neg.negatedOs.has(prefOs)) smartphone.preferred_os = prefOs;

    return {
      draft: { common, smartphone },
      questions,
      uncertainties
    };
  }

  // purpose === 'purchase'
  const rawHard = aiOutput.draft.hard || {};
  const rawSoft = aiOutput.draft.soft || {};
  if (!isPlainObject(rawHard) || !isPlainObject(rawSoft)) {
    throw catalog.fail('AI_INVALID_RESULT', 502);
  }

  const draftCategoryRaw = typeof aiOutput.draft.category === 'string'
    ? aiOutput.draft.category.trim().toLowerCase()
    : null;
  if (draftCategoryRaw && !['smartphone', ...catalogEngine.COMMON_CATEGORIES].includes(draftCategoryRaw)) {
    throw catalog.fail('AI_INVALID_RESULT', 502);
  }
  const detectedCategory = requestedCategory
    || (draftCategoryRaw && catalogEngine.COMMON_CATEGORIES.includes(draftCategoryRaw) ? draftCategoryRaw : null)
    || catalogEngine.detectCategoryFromText(sourceText);

  if (catalogEngine.COMMON_CATEGORIES.includes(detectedCategory)) {
    const hard = {};
    const unsupported = cleanStringArray(rawHard.unsupported_requirements ?? [], 10, 200);
    if (sourceText) {
      const detectedUnsup = nlParser.detectUnsupportedRequirements(sourceText, detectedCategory);
      for (const req of detectedUnsup) {
        if (!unsupported.includes(req)) unsupported.push(req);
      }
    }
    const explicitLimit = /필수|반드시|무조건|절대|이하|미만|이상|초과|아니면|만\s*(가능|원해|추천)/;
    const optionalPortability = /가볍|작은|작고|휴대성|가벼/;
    const supportedEarbudsCodecRx = /\b(?:LDAC|aptX|SSC|LC3)\b|고음질|오디오\s*코덱|블루투스\s*코덱|무손실/i;
    const requirements = unsupported.filter(condition =>
      !(detectedCategory === 'earbuds' && supportedEarbudsCodecRx.test(condition)) &&
      !(optionalPortability.test(condition) && !explicitLimit.test(condition) &&
        !/(?:가볍|작은|작고|휴대성|가벼).{0,18}(?:필수|반드시|무조건|조건|이어야)|(?:반드시|무조건).{0,18}(?:가볍|작은|작고|휴대성|가벼)/.test(sourceText || '')));
    if (requirements.length) hard.unsupported_requirements = [...new Set(requirements)].slice(0, 10);

    const rawBudget = cleanOptionalInt(rawHard.budget_max_krw, 1, 20000000);
    const budget = rawBudget !== undefined && (rawBudget + 1) % 10000 === 0 && rawBudget < 20000000 ? rawBudget + 1 : rawBudget;
    const rawMinBudget = cleanOptionalInt(rawHard.budget_min_krw, 1, 20000000);
    const text = sourceText || '';
    const parsedRange = text ? nlParser.parseBudgetRangeKrw(text) : { minKrw: null, maxKrw: null };
    const parsedMin = parsedRange.minKrw !== null && parsedRange.minKrw >= 1 && parsedRange.minKrw <= 20000000 ? parsedRange.minKrw : undefined;
    const parsedMax = parsedRange.maxKrw !== null && parsedRange.maxKrw >= 1 && parsedRange.maxKrw <= 20000000 ? parsedRange.maxKrw : undefined;
    const explicitlyUnlimited = /(?:가격|예산)(?:은|이|에)?\s*(?:상관\s*없|관계\s*없|제한(?:이|은)?\s*없|무제한)/.test(text);
    if (explicitlyUnlimited && !/\d[\d,.]*\s*(?:만\s*원|원)/.test(text)) hard.budget_unlimited = true;
    else if (parsedMax !== undefined && (parsedMin !== undefined || budget === undefined)) hard.budget_max_krw = parsedMax;
    else if (budget !== undefined) hard.budget_max_krw = budget;
    const resolvedMin = parsedMin !== undefined ? parsedMin : rawMinBudget;
    if (resolvedMin !== undefined && (hard.budget_max_krw === undefined || resolvedMin <= hard.budget_max_krw)) {
      hard.budget_min_krw = resolvedMin;
    }

    const persona = sourceText
      ? nlParser.detectImplicitPersonaScenarios(sourceText, detectedCategory, neg)
      : { inferredUsages: [], fallbackUsages: [], inferredPriorities: [], inferredFlags: {} };

    const usages = (cleanEnumArray(rawHard.usages, USAGES, 6) || []).filter(u => !neg.negatedUsages.has(u));
    for (const u of persona.inferredUsages) {
      if (!usages.includes(u)) usages.push(u);
    }
    if (usages.length === 0) {
      for (const fu of persona.fallbackUsages) {
        if (!usages.includes(fu)) usages.push(fu);
      }
    }
    if (usages.length) hard.usages = usages.slice(0, 6);

    const normalizedAllowedBrands = Array.isArray(rawHard.allowed_brands)
      ? rawHard.allowed_brands.map(b => typeof b === 'string' ? b.trim().toLowerCase() : b)
      : rawHard.allowed_brands;
    const allowedBrands = (cleanEnumArray(normalizedAllowedBrands, catalogEngine.COMMON_BRANDS, catalogEngine.COMMON_BRANDS.length) || []).filter(b => !neg.negatedBrands.has(b));
    if (allowedBrands.length) hard.allowed_brands = allowedBrands;

    const normalizedExcludedBrands = Array.isArray(rawHard.excluded_brands)
      ? rawHard.excluded_brands.map(b => typeof b === 'string' ? b.trim().toLowerCase() : b)
      : rawHard.excluded_brands;
    const excludedBrands = [
      ...new Set([
        ...(cleanEnumArray(normalizedExcludedBrands, catalogEngine.COMMON_BRANDS, catalogEngine.COMMON_BRANDS.length) || []),
        ...[...neg.negatedBrands].filter(b => catalogEngine.COMMON_BRANDS.includes(b))
      ])
    ].filter(b => !allowedBrands.includes(b));
    if (excludedBrands.length) hard.excluded_brands = excludedBrands;

    const reqOs = cleanOptionalEnum(
      typeof rawHard.required_os === 'string' ? rawHard.required_os.trim().toLowerCase() : rawHard.required_os,
      COMMON_OS_VALUES
    );
    if (reqOs !== undefined && !neg.negatedOs.has(reqOs)) hard.required_os = reqOs;

    const compatOs = cleanOptionalEnum(
      typeof rawHard.compatible_os === 'string' ? rawHard.compatible_os.trim().toLowerCase() : rawHard.compatible_os,
      OS_VALUES
    );
    if (compatOs !== undefined) hard.compatible_os = compatOs;
    else if (detectedCategory === 'smartwatch' && sourceText) {
      if (!neg.negatedOs.has('ios') && !neg.negatedBrands.has('apple') && /아이폰|iOS|아이오에스|애플\s*(?:폰|생태계)/i.test(sourceText)) {
        hard.compatible_os = 'ios';
      } else if (!neg.negatedOs.has('android') && !neg.negatedBrands.has('samsung') && /갤럭시\s*(?:[SZA]\d*|폰|스마트폰|쓰|사용|유저)|안드로이드|\bandroid\b/i.test(sourceText)) {
        hard.compatible_os = 'android';
      }
    }

    const minStorage = cleanOptionalInt(rawHard.min_storage_gb, 1, 8192);
    if (minStorage !== undefined) hard.min_storage_gb = minStorage;
    const minRam = cleanOptionalInt(rawHard.min_ram_gb, 1, 512);
    if (minRam !== undefined) hard.min_ram_gb = minRam;

    const maxWeight = cleanOptionalInt(rawHard.max_weight_g, 1, 10000);
    const statedWeightG = Array.from(text.matchAll(/(\d{1,4})\s*(?:g|그램)\s*(?:이하|미만)/gi), match => Number(match[1]))
      .filter(weight => weight >= 1 && weight <= 10000);
    const statedWeightKg = Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*kg\s*(?:이하|미만)/gi), match => Math.round(Number(match[1]) * 1000))
      .filter(weight => weight >= 100 && weight <= 10000);
    const allWeights = [...statedWeightG, ...statedWeightKg];
    if (allWeights.length || maxWeight !== undefined) {
      hard.max_weight_g = Math.min(maxWeight ?? 10000, ...allWeights);
    }

    const minRefresh = cleanOptionalInt(rawHard.min_refresh_hz, 1, 1000);
    if (minRefresh !== undefined) hard.min_refresh_hz = minRefresh;

    const reqPen = cleanOptionalBool(rawHard.require_pen);
    if (reqPen !== undefined) hard.require_pen = reqPen;
    else if (persona.inferredFlags.require_pen) hard.require_pen = true;
    const reqKeyboard = cleanOptionalBool(rawHard.require_keyboard);
    if (reqKeyboard !== undefined) hard.require_keyboard = reqKeyboard;
    const reqAnc = cleanOptionalBool(rawHard.require_anc);
    if (reqAnc !== undefined) hard.require_anc = reqAnc;
    else if (persona.inferredFlags.require_anc) hard.require_anc = true;
    const reqCellular = cleanOptionalBool(rawHard.require_cellular ?? rawHard.require_5g);
    if (reqCellular !== undefined) hard.require_cellular = reqCellular;
    const reqWater = cleanOptionalBool(rawHard.require_water_resistance);
    if (reqWater !== undefined) hard.require_water_resistance = reqWater;
    else if (persona.inferredFlags.require_water_resistance) hard.require_water_resistance = true;
    const reqGps = cleanOptionalBool(rawHard.require_gps);
    if (reqGps !== undefined) hard.require_gps = reqGps;
    else if (persona.inferredFlags.require_gps) hard.require_gps = true;
    const reqDgpu = cleanOptionalBool(rawHard.require_discrete_gpu);
    if (reqDgpu !== undefined) hard.require_discrete_gpu = reqDgpu;
    const reqWireless = cleanOptionalBool(rawHard.require_wireless_charging);
    if (reqWireless !== undefined) hard.require_wireless_charging = reqWireless;

    const soft = {};
    const normalizedPrefBrands = Array.isArray(rawSoft.preferred_brands)
      ? rawSoft.preferred_brands.map(b => typeof b === 'string' ? b.trim().toLowerCase() : b)
      : rawSoft.preferred_brands;
    const prefBrands = (cleanEnumArray(normalizedPrefBrands, catalogEngine.COMMON_BRANDS, catalogEngine.COMMON_BRANDS.length) || []).filter(b => !neg.negatedBrands.has(b));
    if (prefBrands.length) soft.preferred_brands = prefBrands;

    const priorities = cleanEnumArray(rawSoft.priorities, PRIORITIES, 5) || [];
    for (const p of (text ? nlParser.extractOrderedPriorities(text, detectedCategory, neg) : [])) {
      if (!priorities.includes(p)) priorities.push(p);
    }
    if ((optionalPortability.test(text) || neg.dislikesHeavy) && !priorities.includes('portability')) priorities.unshift('portability');
    for (const p of persona.inferredPriorities) {
      if (!priorities.includes(p)) priorities.push(p);
    }
    if (priorities.length) soft.priorities = priorities.slice(0, 5);

    const prefOs = cleanOptionalEnum(
      typeof rawSoft.preferred_os === 'string' ? rawSoft.preferred_os.trim().toLowerCase() : rawSoft.preferred_os,
      COMMON_OS_VALUES
    );
    if (prefOs !== undefined && !neg.negatedOs.has(prefOs)) soft.preferred_os = prefOs;
    const focus = cleanOptionalEnum(rawSoft.value_focus, ['performance', 'camera']);
    const spendIntent = cleanOptionalEnum(rawSoft.spending_intent, ['budget_saver', 'value', 'balanced', 'premium'])
      || (sourceText ? nlParser.detectSpendingIntent(sourceText) : undefined)
      || undefined;
    if (spendIntent) {
      soft.spending_intent = spendIntent;
    }
    const blocksValueFocus = spendIntent === 'budget_saver' || spendIntent === 'premium';
    if (focus !== undefined && !blocksValueFocus && !(focus === 'camera' && neg.negatedUsages.has('camera')) && !(focus === 'performance' && neg.negatedUsages.has('gaming'))) {
      soft.value_focus = focus;
    }
    if (!neg.negatedUsages.has('gaming')) {
      const extractedGames = sourceText ? nlParser.extractTargetGames(sourceText, detectedCategory) : { target_games: [], game_tier: null };
      const rawGames = Array.isArray(rawSoft.target_games)
        ? rawSoft.target_games.map(s => (typeof s === 'string' ? s.trim().toLowerCase() : '')).filter(s => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))
        : [];
      const mergedGames = [...new Set([...rawGames, ...extractedGames.target_games])].slice(0, 5);
      if (mergedGames.length) {
        soft.target_games = mergedGames;
        const gTier = cleanOptionalEnum(rawSoft.game_tier, ['minimum', 'recommended', 'high', 'ultra']) || extractedGames.game_tier;
        if (gTier) soft.game_tier = gTier;
      }
    }

    const rawUpgrade = aiOutput.draft.upgrade;
    let upgrade;
    if (rawUpgrade != null) {
      if (!isPlainObject(rawUpgrade)) throw catalog.fail('AI_INVALID_RESULT', 502);
      const allowedPainPoints = ['battery', 'camera', 'performance', 'portability', 'display', 'storage', 'ram', 'gpu', 'pen', 'keyboard', 'anc', 'codec', 'multipoint', 'water_resistance', 'gps', 'cellular', 'power', 'multipairing', 'os_ecosystem', 'price'];
      const replacement_intent = cleanOptionalEnum(rawUpgrade.replacement_intent, ['low_or_keep_if_okay', 'moderate', 'high']);
      const pain_points = cleanEnumArray(rawUpgrade.pain_points, allowedPainPoints, 8);
      const reason = rawUpgrade.reason == null ? null : cleanStringArray([rawUpgrade.reason], 1, 300)[0];
      upgrade = { replacement_intent, pain_points, reason };
    }

    const { conflictUncertainties, conflictQuestions } = nlParser.detectLogicalConflicts({
      category: detectedCategory,
      hard,
      soft
    });
    for (const u of conflictUncertainties) {
      if (!uncertainties.includes(u) && uncertainties.length < 10) uncertainties.push(u);
    }
    for (const q of conflictQuestions) {
      if (!questions.includes(q) && questions.length < 10) questions.push(q);
    }

    return {
      draft: { category: detectedCategory, hard, soft, ...(upgrade ? { upgrade } : {}) },
      questions,
      uncertainties
    };
  }

  const hard = {};
  const unsupported = cleanStringArray(rawHard.unsupported_requirements ?? [], 10, 200);
  if (catalog.requiresFlagship(sourceText) && !unsupported.some(catalog.requiresFlagship)) {
    unsupported.unshift('플래그십 필수');
  }
  if (sourceText) {
    const detectedUnsup = nlParser.detectUnsupportedRequirements(sourceText, 'smartphone');
    for (const req of detectedUnsup) {
      if (!unsupported.includes(req)) unsupported.push(req);
    }
  }
  const explicitLimit = /필수|반드시|무조건|절대|이하|미만|이상|초과|아니면|만\s*(가능|원해|추천)/;
  const optionalPortability = /가볍|작은|작고|휴대성|가벼/;
  const requirements = unsupported.filter(condition =>
    !(optionalPortability.test(condition) && !explicitLimit.test(condition) &&
      !/(?:가볍|작은|작고|휴대성|가벼).{0,18}(?:필수|반드시|무조건|조건|이어야)|(?:반드시|무조건).{0,18}(?:가볍|작은|작고|휴대성|가벼)/.test(sourceText || '')));
  if (requirements.length) hard.unsupported_requirements = [...new Set(requirements)].slice(0, 10);
  const rawBudget = cleanOptionalInt(rawHard.budget_max_krw, 1, 10000000);
  const budget = rawBudget !== undefined && (rawBudget + 1) % 10000 === 0 && rawBudget < 10000000 ? rawBudget + 1 : rawBudget;
  const rawMinBudget = cleanOptionalInt(rawHard.budget_min_krw, 1, 10000000);
  const text = sourceText || '';
  const parsedRange = text ? nlParser.parseBudgetRangeKrw(text) : { minKrw: null, maxKrw: null };
  const parsedMin = parsedRange.minKrw !== null && parsedRange.minKrw >= 1 && parsedRange.minKrw <= 10000000 ? parsedRange.minKrw : undefined;
  const parsedMax = parsedRange.maxKrw !== null && parsedRange.maxKrw >= 1 && parsedRange.maxKrw <= 10000000 ? parsedRange.maxKrw : undefined;
  const explicitlyUnlimited = /(?:가격|예산)(?:은|이|에)?\s*(?:상관\s*없|관계\s*없|제한(?:이|은)?\s*없|무제한)/.test(text);
  if (explicitlyUnlimited && !/\d[\d,.]*\s*(?:만\s*원|원)/.test(text)) hard.budget_unlimited = true;
  else if (parsedMax !== undefined && (parsedMin !== undefined || budget === undefined)) hard.budget_max_krw = parsedMax;
  else if (budget !== undefined) hard.budget_max_krw = budget;
  const resolvedMin = parsedMin !== undefined ? parsedMin : rawMinBudget;
  if (resolvedMin !== undefined && (hard.budget_max_krw === undefined || resolvedMin <= hard.budget_max_krw)) {
    hard.budget_min_krw = resolvedMin;
  }
  const persona = sourceText
    ? nlParser.detectImplicitPersonaScenarios(sourceText, 'smartphone', neg)
    : { inferredUsages: [], fallbackUsages: [], inferredPriorities: [], inferredFlags: {} };
  const usages = (cleanEnumArray(rawHard.usages, USAGES, 6) || []).filter(u => !neg.negatedUsages.has(u));
  for (const u of persona.inferredUsages) {
    if (!usages.includes(u)) usages.push(u);
  }
  if (usages.length === 0) {
    for (const fu of persona.fallbackUsages) {
      if (!usages.includes(fu)) usages.push(fu);
    }
  }
  if (usages.length) hard.usages = usages.slice(0, 6);
  let allowedBrands = (cleanEnumArray(rawHard.allowed_brands, BRANDS, 2) || []).filter(b => !neg.negatedBrands.has(b));
  if (!allowedBrands.length && neg.negatedBrands.has('apple') && !neg.negatedBrands.has('samsung')) allowedBrands = ['samsung'];
  else if (!allowedBrands.length && neg.negatedBrands.has('samsung') && !neg.negatedBrands.has('apple')) allowedBrands = ['apple'];
  if (allowedBrands.length) hard.allowed_brands = allowedBrands;
  let reqOs = cleanOptionalEnum(rawHard.required_os, OS_VALUES);
  if (reqOs && neg.negatedOs.has(reqOs)) reqOs = undefined;
  if (!reqOs && neg.negatedOs.has('ios') && !neg.negatedOs.has('android')) reqOs = 'android';
  else if (!reqOs && neg.negatedOs.has('android') && !neg.negatedOs.has('ios')) reqOs = 'ios';
  if (reqOs !== undefined) hard.required_os = reqOs;
  const minStorage = cleanOptionalInt(rawHard.min_storage_gb, 1, 4096);
  if (minStorage !== undefined) hard.min_storage_gb = minStorage;
  const maxWeight = cleanOptionalInt(rawHard.max_weight_g, 1, 2000);
  const statedWeight = Array.from(text.matchAll(/(\d{1,4})\s*(?:g|그램)\s*(?:이하|미만)/gi), match => Number(match[1]))
    .filter(weight => weight >= 1 && weight <= 2000);
  if (statedWeight.length || maxWeight !== undefined) hard.max_weight_g = Math.min(maxWeight ?? 2000, ...statedWeight);
  const minRefresh = cleanOptionalInt(rawHard.min_refresh_hz, 1, 1000);
  if (minRefresh !== undefined) hard.min_refresh_hz = minRefresh;
  const req5g = cleanOptionalBool(rawHard.require_5g);
  if (req5g !== undefined) hard.require_5g = req5g;
  const reqWireless = cleanOptionalBool(rawHard.require_wireless_charging);
  if (reqWireless !== undefined) hard.require_wireless_charging = reqWireless;
  const excludeFoldable = cleanOptionalBool(rawHard.exclude_foldable);
  if (excludeFoldable === true || neg.excludesFoldable) hard.exclude_foldable = true;

  const soft = {};
  const prefBrands = (cleanEnumArray(rawSoft.preferred_brands, BRANDS, 2) || []).filter(b => !neg.negatedBrands.has(b));
  if (prefBrands.length) soft.preferred_brands = prefBrands;
  const priorities = cleanEnumArray(rawSoft.priorities, PRIORITIES, 3) || [];
  for (const p of (text ? nlParser.extractOrderedPriorities(text, 'smartphone', neg) : [])) {
    if (!priorities.includes(p)) priorities.push(p);
  }
  if ((optionalPortability.test(text) || neg.dislikesHeavy) && !priorities.includes('portability')) priorities.unshift('portability');
  for (const p of persona.inferredPriorities) {
    if (!priorities.includes(p)) priorities.push(p);
  }
  if (priorities.length) soft.priorities = priorities.slice(0, 3);
  const prefOs = cleanOptionalEnum(rawSoft.preferred_os, OS_VALUES);
  if (prefOs !== undefined && !neg.negatedOs.has(prefOs)) soft.preferred_os = prefOs;
  const focus = cleanOptionalEnum(rawSoft.value_focus, ['performance', 'camera']);
  const spendIntent = cleanOptionalEnum(rawSoft.spending_intent, ['budget_saver', 'value', 'balanced', 'premium'])
    || (sourceText ? nlParser.detectSpendingIntent(sourceText) : undefined)
    || undefined;
  if (spendIntent) {
    soft.spending_intent = spendIntent;
  }
  const blocksValueFocus = spendIntent === 'budget_saver' || spendIntent === 'premium';
  if (focus !== undefined && !blocksValueFocus && !(focus === 'camera' && neg.negatedUsages.has('camera')) && !(focus === 'performance' && neg.negatedUsages.has('gaming'))) {
    soft.value_focus = focus;
  }
  if (!neg.negatedUsages.has('gaming')) {
    const extractedGames = sourceText ? nlParser.extractTargetGames(sourceText, 'smartphone') : { target_games: [], game_tier: null };
    const rawGames = Array.isArray(rawSoft.target_games)
      ? rawSoft.target_games.map(s => (typeof s === 'string' ? s.trim().toLowerCase() : '')).filter(s => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))
      : [];
    const mergedGames = [...new Set([...rawGames, ...extractedGames.target_games])].slice(0, 5);
    if (mergedGames.length) {
      soft.target_games = mergedGames;
      const gTier = cleanOptionalEnum(rawSoft.game_tier, ['minimum', 'recommended', 'high', 'ultra']) || extractedGames.game_tier;
      if (gTier) soft.game_tier = gTier;
    }
  }

  const rawUpgrade = aiOutput.draft.upgrade;
  let upgrade;
  if (rawUpgrade != null) {
    if (!isPlainObject(rawUpgrade)) throw catalog.fail('AI_INVALID_RESULT', 502);
    const replacement_intent = cleanOptionalEnum(rawUpgrade.replacement_intent, ['low_or_keep_if_okay', 'moderate', 'high']);
    const pain_points = cleanEnumArray(rawUpgrade.pain_points, ['battery', 'camera', 'performance', 'portability', 'display', 'storage', 'price', 'os_ecosystem'], 6);
    const reason = rawUpgrade.reason == null ? null : cleanStringArray([rawUpgrade.reason], 1, 300)[0];
    upgrade = { replacement_intent, pain_points, reason };
  }

  const { conflictUncertainties, conflictQuestions } = nlParser.detectLogicalConflicts({
    category: 'smartphone',
    hard,
    soft
  });
  for (const u of conflictUncertainties) {
    if (!uncertainties.includes(u) && uncertainties.length < 10) uncertainties.push(u);
  }
  for (const q of conflictQuestions) {
    if (!questions.includes(q) && questions.length < 10) questions.push(q);
  }

  return {
    draft: { hard, soft, ...(upgrade ? { upgrade } : {}) },
    questions,
    uncertainties
  };
}

// 서버 템플릿: 검증된 reason_code와 후보 사양으로 객관적 사용자 설명 문장 생성 (AI 자유문장 배제)
function renderReasonTemplate(reason, candidate, hard, replacementDevice) {
  switch (reason.code) {
    case 'storage_meets_requirement':
      return `저장 용량이 ${candidate.storage_gb}GB로 필수 기준(${hard.min_storage_gb}GB 이상)을 충족합니다.`;
    case 'eligible_price':
      return '유효한 가격 정보가 있는 구매 구성입니다. 구매 조건은 판매 페이지에서 확인해 주세요.';
    case 'budget_headroom': {
      const price = candidate.price || {};
      const basisPrice = Number.isSafeInteger(price.total_krw) && price.total_krw > 0
        ? price.total_krw
        : (Number.isSafeInteger(price.budget_basis_krw) && price.budget_basis_krw > 0 ? price.budget_basis_krw : price.amount_krw);
      const headroom = hard.budget_max_krw - basisPrice;
      if (price.development_only === true || (price.price_source && price.price_source !== 'verified_sale')) {
        let label = '개발용 국내 공식 출고가 폴백(현재 실제 판매가 아님';
        if (price.price_source === 'danawa_reference') {
          label = '다나와 수집 당시 참고 가격(구매 조건 미검증';
        } else if (price.price_source === 'reference_sale') {
          label = '개발용 참고 판매가(배송비·실시간 재고 미검증';
        }
        return `${label}: ${basisPrice.toLocaleString('ko-KR')}원)이 예산 상한 대비 ${headroom.toLocaleString('ko-KR')}원 여유가 있습니다.`;
      }
      return `수집 당시 배송비 포함 가격(${basisPrice.toLocaleString('ko-KR')}원)가 예산 상한 대비 ${headroom.toLocaleString('ko-KR')}원 여유가 있습니다.`;
    }
    case 'budget_limit_met': {
      const price = candidate.price || {};
      const basisPrice = Number.isSafeInteger(price.total_krw) && price.total_krw > 0
        ? price.total_krw
        : (Number.isSafeInteger(price.budget_basis_krw) && price.budget_basis_krw > 0 ? price.budget_basis_krw : price.amount_krw);
      if (price.development_only === true || (price.price_source && price.price_source !== 'verified_sale')) {
        let label = '개발용 국내 공식 출고가 폴백(현재 실제 판매가 아님';
        if (price.price_source === 'danawa_reference') {
          label = '다나와 수집 당시 참고 가격(구매 조건 미검증';
        } else if (price.price_source === 'reference_sale') {
          label = '개발용 참고 판매가(배송비·실시간 재고 미검증';
        }
        return `${label}: ${basisPrice.toLocaleString('ko-KR')}원)이 설정하신 예산 상한과 정확히 일치합니다.`;
      }
      return `수집 당시 배송비 포함 가격(${basisPrice.toLocaleString('ko-KR')}원)이 설정하신 예산 상한과 정확히 일치합니다.`;
    }
    case 'preferred_brand_match':
      return `선호하시는 제조사(${candidate.brand === 'samsung' ? '삼성전자' : '애플'}) 제품입니다.`;
    case 'preferred_os_match':
      return `선호하시는 운영체제(${candidate.os === 'android' ? 'Android' : 'iOS'})를 지원합니다.`;
    case 'lighter_than_owned': {
      const ownedW = replacementDevice?.product?.weight_g;
      return `기존 보유 기기(${ownedW}g)보다 가벼운 ${candidate.weight_g}g으로 휴대성이 개선됩니다.`;
    }
    case 'higher_refresh_than_owned': {
      const ownedHz = replacementDevice?.product?.refresh_hz;
      return `기존 보유 기기(${ownedHz}Hz)보다 높은 ${candidate.refresh_hz}Hz 주사율을 지원합니다.`;
    }
    default:
      return '';
  }
}

function buildObjectiveSpecSummary(candidate) {
  const parts = [`${candidate.model_name} (${candidate.domestic_model_number})`, `${candidate.storage_gb}GB`];
  if (candidate.ram_gb) parts.push(`RAM ${candidate.ram_gb}GB`);
  if (candidate.screen_inches) parts.push(`${candidate.screen_inches}인치`);
  if (candidate.refresh_hz) parts.push(`${candidate.refresh_hz}Hz`);
  if (candidate.weight_g) parts.push(`${candidate.weight_g}g`);
  if (candidate.battery_mah) parts.push(`${candidate.battery_mah}mAh`);
  return parts.join(' · ');
}

// Express 검증: AI 추천 응답이 후보 목록·예산·사양·근거(evidence & reason_code)와 100% 일치하는지 확인
function validateRecommendationOutput(aiOutput, aiContext, { trustedExplanation = false } = {}) {
  if (aiContext?.category && catalogEngine.COMMON_CATEGORIES.includes(aiContext.category)) {
    return catalogEngine.validateCatalogRecommendationOutput(aiOutput, aiContext);
  }
  const errors = [];
  if (!isPlainObject(aiOutput)) {
    return { valid: false, errors: ['OUTPUT_NOT_OBJECT'] };
  }

  const rankedIds = aiContext.server_ranked_variant_ids;
  if (rankedIds && (aiOutput.status !== 'recommend' ||
    !Array.isArray(aiOutput.items) || aiOutput.items.length !== rankedIds.length ||
    rankedIds.some((id, index) => String(aiOutput.items[index]?.variant_id) !== id))) {
    return { valid: false, errors: ['SERVER_RANK_MISMATCH'] };
  }

  const fixedRanking = Boolean(aiContext.server_ranking?.items?.length);
  // Compatibility with earlier provider responses. The full evidence check still applies.
  if (fixedRanking && aiOutput.status === 'success') aiOutput = { ...aiOutput, status: 'recommend' };
  if (fixedRanking && aiOutput.status !== 'recommend') return { valid: false, errors: ['INVALID_STATUS'] };
  const decision = aiContext.upgrade_decision;
  if (decision && aiOutput.status === 'recommend' && (decision.status !== 'recommend' || (!Array.isArray(aiOutput.items) || aiOutput.items.some(i => !i || !decision.eligible_variant_ids.includes(String(i.variant_id)))))) {
    return { valid: false, errors: ['UNVERIFIED_UPGRADE_BENEFIT'] };
  }
  const status = aiOutput.status;
  if (!['recommend', 'keep', 'defer', 'clarify'].includes(status)) {
    return { valid: false, errors: ['INVALID_STATUS'] };
  }

  const candidateMap = new Map();
  for (const c of aiContext.candidates_snapshot || []) {
    candidateMap.set(String(c.variant_id), c);
  }

  if (status === 'keep' || status === 'defer' || status === 'clarify') {
    const keepEval = aiContext.keep_current_evaluation;
    if (status === 'keep') {
      if (!aiContext.replacement_device || !keepEval || !keepEval.recommend_keep) {
        return { valid: false, errors: ['UNVERIFIED_KEEP_RECOMMENDATION'] };
      }
    }
    const questions = Array.isArray(aiOutput.questions)
      ? aiOutput.questions.filter(q => typeof q === 'string' && q.trim()).map(q => q.trim().slice(0, 300))
      : [];
    return {
      valid: true,
      result: {
        status,
        items: [],
        questions,
        keep_reasons: status === 'keep' ? (keepEval.reasons || []) : [],
        keep_cautions: status === 'keep' ? (keepEval.cautions || []) : []
      }
    };
  }

  // status === 'recommend'
  if (!Array.isArray(aiOutput.items) || aiOutput.items.length < 1 || aiOutput.items.length > 3) {
    return { valid: false, errors: ['INVALID_ITEMS_COUNT'] };
  }

  // 서버 확정 순위(server_ranking)가 있으면 AI가 제품 ID·순위·개수를 변경하지 못하도록 엄격 차단
  const serverRankingItems = Array.isArray(aiContext?.server_ranking?.items)
    ? aiContext.server_ranking.items
    : null;
  if (serverRankingItems && serverRankingItems.length > 0) {
    if (aiOutput.items.length !== serverRankingItems.length) {
      return { valid: false, errors: ['SERVER_RANKING_COUNT_MISMATCH'] };
    }
    for (let i = 0; i < serverRankingItems.length; i++) {
      const expected = serverRankingItems[i];
      const actual = aiOutput.items[i];
      if (
        !isPlainObject(actual) ||
        String(actual.variant_id || '') !== String(expected.variant_id) ||
        actual.rank !== expected.rank
      ) {
        return { valid: false, errors: [`SERVER_RANKING_MISMATCH:${i + 1}`] };
      }
    }
  }

  const seenVariants = new Set();
  const seenRanks = new Set();
  const validatedItems = [];

  for (let idx = 0; idx < aiOutput.items.length; idx++) {
    const item = aiOutput.items[idx];
    if (!isPlainObject(item)) {
      errors.push(`ITEM_${idx}_NOT_OBJECT`);
      continue;
    }

    if (fixedRanking && (typeof item.variant_id !== 'string' || !Number.isInteger(item.rank) ||
      !Array.isArray(item.reason_codes) || item.reason_codes.some(code => typeof code !== 'string'))) {
      errors.push('ITEM_SCHEMA_MISMATCH');
      continue;
    }
    const variantId = String(item.variant_id || '');
    const candidate = candidateMap.get(variantId);
    if (!candidate) {
      errors.push(`VARIANT_NOT_IN_CANDIDATES:${variantId}`);
      continue;
    }
    if (item.smartphone_id !== undefined && String(item.smartphone_id) !== String(candidate.smartphone_id)) {
      errors.push(`MODEL_ID_MISMATCH:${variantId}`);
      continue;
    }
    if (seenVariants.has(variantId)) {
      errors.push(`DUPLICATE_VARIANT:${variantId}`);
      continue;
    }
    seenVariants.add(variantId);

    const expectedRank = idx + 1;
    if (!Number.isInteger(item.rank) || item.rank !== expectedRank || seenRanks.has(item.rank)) {
      errors.push(`INVALID_RANK:${item.rank}`);
      continue;
    }
    seenRanks.add(item.rank);

    // profile_refs 검증
    if (!Array.isArray(item.profile_refs) || item.profile_refs.length === 0) {
      errors.push(`EMPTY_PROFILE_REFS:${variantId}`);
      continue;
    }
    const invalidRef = item.profile_refs.find(r => !ALLOWED_PROFILE_REFS.includes(r));
    if (invalidRef) {
      errors.push(`INVALID_PROFILE_REF:${invalidRef}`);
      continue;
    }

    // reason_codes 검증: 허용 코드이자 해당 후보의 eligible_reasons에 실제로 존재하는 사실이어야 함
    const eligibleMap = new Map((candidate.eligible_reasons || []).map(r => [r.code, r]));
    const rawReasonCodes = Array.isArray(item.reason_codes)
      ? item.reason_codes
      : Array.isArray(item.reasons)
        ? item.reasons.map(r => (typeof r === 'string' ? r : r?.code))
        : [];

    if (rawReasonCodes.length === 0) {
      errors.push(`EMPTY_REASONS:${variantId}`);
      continue;
    }

    const verifiedReasons = [];
    const seenReasons = new Set();
    for (const code of rawReasonCodes) {
      if (!ALLOWED_REASON_CODES.includes(code)) {
        errors.push(`DISALLOWED_REASON_CODE:${code}`);
        continue;
      }
      const matchedReason = eligibleMap.get(code);
      if (!matchedReason) {
        errors.push(`UNVERIFIED_REASON_FOR_CANDIDATE:${variantId}:${code}`);
        continue;
      }
      if (!seenReasons.has(code)) {
        seenReasons.add(code);
        verifiedReasons.push({
          code: matchedReason.code,
          field: matchedReason.field,
          value: matchedReason.value,
          description: renderReasonTemplate(
            matchedReason,
            candidate,
            aiContext.purchase_conditions.hard,
            aiContext.replacement_device
          )
        });
      }
    }

    if (verifiedReasons.length === 0) {
      errors.push(`NO_VALID_REASONS:${variantId}`);
      continue;
    }

    // evidence 검증: 후보 스냅샷의 실제 필드·수치·가격과 엄격 비교 (수동 기기나 허위 수치 차단)
    if (!Array.isArray(item.evidence) || item.evidence.length === 0) {
      errors.push(`EMPTY_EVIDENCE:${variantId}`);
      continue;
    }

    const verifiedEvidence = [];
    for (const ev of item.evidence) {
      if (!isPlainObject(ev) || (fixedRanking && (typeof ev.variant_id !== 'string' ||
        (ev.field === 'price' ? (!Number.isSafeInteger(ev.total_krw) || (ev.price_observation_id != null && typeof ev.price_observation_id !== 'string')) : typeof ev.value !== 'number'))) || String(ev.variant_id) !== variantId || !ALLOWED_EVIDENCE_FIELDS.includes(ev.field)) {
        errors.push(`INVALID_EVIDENCE_ENTRY:${variantId}`);
        continue;
      }
      if (ev.field === 'price') {
        const expectedObsId = candidate.price.observation_id === null || candidate.price.observation_id === undefined
          ? null
          : String(candidate.price.observation_id);
        const evObsId = ev.price_observation_id === null || ev.price_observation_id === undefined
          ? null
          : String(ev.price_observation_id);
        const expectedBasisKrw = Number.isSafeInteger(candidate.price.total_krw) && candidate.price.total_krw > 0
          ? Number(candidate.price.total_krw)
          : Number(candidate.price.budget_basis_krw ?? candidate.price.amount_krw);
        const evPriceKrw = ev.total_krw !== null && ev.total_krw !== undefined
          ? Number(ev.total_krw)
          : Number(ev.value);
        if (evObsId !== expectedObsId || evPriceKrw !== expectedBasisKrw) {
          errors.push(`PRICE_EVIDENCE_MISMATCH:${variantId}`);
          continue;
        }
        verifiedEvidence.push({
          variant_id: variantId,
          field: 'price',
          price_observation_id: expectedObsId,
          total_krw: candidate.price.total_krw !== null && candidate.price.total_krw !== undefined
            ? Number(candidate.price.total_krw)
            : null,
          budget_basis_krw: expectedBasisKrw,
          price_source: candidate.price.price_source || 'verified_sale',
          development_only: Boolean(candidate.price.development_only)
        });
      } else {
        const actualVal = candidate[ev.field];
        if (actualVal === null || actualVal === undefined || Number(ev.value) !== Number(actualVal)) {
          errors.push(`SPEC_EVIDENCE_MISMATCH:${variantId}:${ev.field}`);
          continue;
        }
        verifiedEvidence.push({
          variant_id: variantId,
          field: ev.field,
          value: actualVal
        });
      }
    }

    if (errors.length > 0) continue;

    const uncertainties = trustedExplanation && Array.isArray(item.uncertainties)
      ? item.uncertainties.filter(u => typeof u === 'string' && u.trim()).map(u => u.trim().slice(0, 300))
      : (serverRankingItems?.[idx]?.insufficient_info_notes || []);
    const explanation = trustedExplanation && typeof item.explanation === 'string' && item.explanation.trim()
      ? item.explanation.trim().slice(0, 600)
      : verifiedReasons.map(reason => reason.description).join(' ');
    const pros = trustedExplanation && Array.isArray(item.pros) ? item.pros : [];
    const cons = trustedExplanation && Array.isArray(item.cons) ? item.cons : [];

    validatedItems.push({
      variant_id: candidate.variant_id,
      smartphone_id: candidate.smartphone_id,
      rank: item.rank,
      product: {
        brand: candidate.brand,
        model_name: candidate.model_name,
        domestic_model_number: candidate.domestic_model_number,
        released_on_kr: candidate.released_on_kr,
        os: candidate.os,
        storage_gb: candidate.storage_gb,
        ram_gb: candidate.ram_gb,
        color: candidate.color,
        screen_inches: candidate.screen_inches,
        refresh_hz: candidate.refresh_hz,
        battery_mah: candidate.battery_mah,
        weight_g: candidate.weight_g,
        objective_summary: buildObjectiveSpecSummary(candidate),
        sources: candidate.sources
      },
      price: {
        observation_id: candidate.price.observation_id ?? null,
        price_source: candidate.price.price_source || 'verified_sale',
        price_label: candidate.price.price_label ?? (candidate.price.price_source === 'danawa_reference' ? '다나와 수집 당시 참고 가격' : null),
        is_reference_price: Boolean(candidate.price.is_reference_price || candidate.price.price_source === 'danawa_reference'),
        total_krw: candidate.price.total_krw ?? null,
        amount_krw: candidate.price.amount_krw ?? null,
        shipping_krw: candidate.price.shipping_krw ?? null,
        budget_basis_krw: candidate.price.budget_basis_krw ?? candidate.price.total_krw ?? candidate.price.amount_krw ?? null,
        purchase_verified: candidate.price.purchase_verified !== undefined
          ? Boolean(candidate.price.purchase_verified)
          : candidate.price.observation_id !== null && candidate.price.observation_id !== undefined,
        development_only: Boolean(candidate.price.development_only),
        source_name: candidate.price.source_name ?? null,
        source_url: candidate.price.source_url ?? null,
        danawa_product_url: candidate.price.danawa_product_url ?? null,
        seller_name: candidate.price.seller_name ?? null,
        observed_at: candidate.price.observed_at ?? null,
        expires_at: candidate.price.expires_at ?? null,
        retained_observation: candidate.price.retained_observation === true,
        checked_at: candidate.price.checked_at ?? candidate.price.observed_at ?? null,
        conditions_text: candidate.price.conditions_text ?? null,
        warning: candidate.price.warning ?? null
      },
      profile_refs: [...new Set(item.profile_refs)],
      reasons: verifiedReasons,
      evidence: verifiedEvidence,
      comparison_with_owned: candidate.comparison_with_owned || null,
      uncertainties,
      ...(explanation ? { explanation } : {}),
      ...(pros.length ? { pros } : {}),
      ...(cons.length ? { cons } : {})
    });
  }

  if (errors.length > 0 || validatedItems.length === 0) {
    return { valid: false, errors: errors.length ? errors : ['NO_VALIDATED_ITEMS'] };
  }

  return {
    valid: true,
    result: {
      status: 'recommend',
      items: validatedItems,
      questions: []
    }
  };
}

module.exports = {
  ALLOWED_REASON_CODES,
  ALLOWED_PROFILE_REFS,
  validateAnalysisInput,
  validateAnalysisOutput,
  validateRecommendationOutput
};
