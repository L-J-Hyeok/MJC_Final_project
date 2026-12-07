'use strict';
const { withDeviceDefaults, applySavedPriorityWeights, preferenceMatchDelta } = require('./device-preferences');

const { QueryTypes } = require('sequelize');
const catalog = require('./smartphone-catalog');
const { categories } = require('./catalog-validation');
const {
  ALLOWED_CATALOG_REASON_CODES,
  ALLOWED_CATALOG_EVIDENCE_FIELDS,
  inferSmartwatchCompatibleOs,
  buildEligibleReasonsForCatalog,
  renderCatalogReasonDescription,
  buildCatalogEvidenceForCandidate,
  buildCatalogFallbackRecommendationOutput,
  validateCatalogRecommendationOutput,
  buildCatalogRelaxationQuestions,
  attachColorOptionsToCatalogItems
} = require('./catalog-explainer');
const catalogPerformance = require('./catalog-performance');
const gameReqService = require('./game-requirements');
const { isGiftQuery, parseWaterResistanceRank, extractCanonicalConstraints, detectConcededAxes } = require('./nl-parser');
const {
  isPlainObject,
  clamp01,
  normalizeWeights,
  computeWeightedScore: computeWeightedScoreBase,
  computeBudgetHeadroomRatio,
  selectDiverseTopCandidates,
  resolvePriorityPolicy,
  summarizeExclusionDiagnostics
} = require('./scoring-utils');

const COMMON_CATEGORIES = ['tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'];
const ALL_CATEGORIES = ['smartphone', ...COMMON_CATEGORIES];
const COMMON_BRANDS = ['apple', 'samsung', 'lg', 'lenovo', 'asus', 'hp', 'dell', 'acer', 'msi', 'sony', 'bose', 'sennheiser', 'jbl', 'harman kardon', 'marshall'];
const { USAGES, rankingUsages } = require('./usage-options');
const PRIORITIES = ['battery', 'camera', 'performance', 'portability', 'display'];
const MAX_RECOMMENDED_ITEMS = 3;

const POLICY_VERSIONS = Object.freeze({
  tablet: 'tablet-ranker-v1',
  laptop: 'laptop-ranker-v1',
  smartwatch: 'smartwatch-ranker-v1',
  earbuds: 'earbuds-ranker-v1',
  speaker: 'speaker-ranker-v1'
});

const BRAND_DISPLAY_NAMES = Object.freeze({
  apple: 'Apple',
  samsung: '삼성전자',
  lg: 'LG전자',
  lenovo: 'Lenovo',
  asus: 'ASUS',
  hp: 'HP',
  dell: 'Dell',
  acer: 'Acer',
  msi: 'MSI',
  sony: 'Sony',
  bose: 'Bose',
  sennheiser: 'Sennheiser',
  jbl: 'JBL',
  'harman kardon': 'Harman Kardon'
});

function detectCategoryFromText(text) {
  const raw = String(text || '');
  const t = raw.replace(/(?:게이밍\s*)?(?:태블릿|타블렛|아이패드|갤럭시\s*탭|갤탭|노트북|랩탑|맥북|그램|갤럭시\s*북|갤북|스마트워치|애플워치|갤럭시\s*워치|갤워치|이어폰|에어팟|버즈|스피커|스마트폰|휴대폰|핸드폰|아이폰|갤럭시\s*폰)(?:은|는|이|가|을|를|이랑|랑|하고|와|과)?\s*(?:말고|제외|빼고|대신|보다는?|보단|연결해서\s*쓸|연동해서\s*쓸|연결용|연동용|같이\s*쓸|호환되는)/gi, ' ');
  if (/(?:스마트폰|휴대폰|핸드폰|아이폰|갤럭시\s*폰|(?<![가-힣])폰)(?:만|을|도|으로)?\s*(?:추천|구매|사려|살|찾|골라)/i.test(t) || /기존\s*워치\s*호환|워치\s*호환\s*필수/i.test(t)) {
    return 'smartphone';
  }
  if (/스마트\s*워치|스마트워치|애플\s*워치|갤럭시\s*워치|갤워치|apple\s*watch|galaxy\s*watch|(?<![가-힣])워치(?![가-힣a-z])/i.test(t)) {
    return 'smartwatch';
  }
  if (/무선\s*이어폰|블루투스\s*이어폰|이어폰|에어팟|갤럭시\s*버즈|버즈\s*(?:프로|라이브|FE|\d)?|이어버드|링크버즈|모멘텀\s*트루|wf-1000xm5|wh-1000xm\d|헤드폰|헤드셋|오버이어|\bairpods\b|\bearbuds\b|\bheadphones?\b/i.test(t)) {
    return 'earbuds';
  }
  if (/블루투스\s*스피커|휴대용\s*스피커|무선\s*스피커|스피커|\bjbl\b|\bflip\s*7\b/i.test(t)) {
    return 'speaker';
  }
  if (/태블릿|테블릿|아이패드|아패|갤럭시\s*탭|갤탭|레노버\s*탭|리전\s*탭|\bipad\b|galaxy\s*tab|legion\s*tab/i.test(t)) {
    return 'tablet';
  }
  if (/노트북|노트븍|놋북|랩탑|맥북|맥프|맥에|갤럭시\s*북|갤북|그램|그렘|울트라기어|씽크패드|리전\s*프로|요가\s*슬림|젠북|제피러스|비보북|아이디어패드|\blaptop\b|\bnotebook\b|\bmacbook\b|galaxy\s*book|\bthinkpad\b|\bzenbook\b|\bzephyrus\b/i.test(t)) {
    return 'laptop';
  }
  return 'smartphone';
}

function inferLaptopOrTabletOsFamily(category, model, specs) {
  const osText = String(specs?.os || '');
  const brandLower = String(model.brand || '').toLowerCase();
  if (category === 'laptop') {
    if (/macos/i.test(osText) || brandLower === 'apple') return 'macos';
    if (/windows/i.test(osText)) return 'windows';
    return null;
  }
  if (category === 'tablet') {
    if (/ipados|\bios\b/i.test(osText) || brandLower === 'apple') return 'ios';
    if (/android|zui|one\s*ui/i.test(osText) || ['samsung', 'lenovo'].includes(brandLower)) return 'android';
    return null;
  }
  return null;
}

function validateCatalogRecommendationInput(body, defaultCategory = null) {
  if (!isPlainObject(body)) throw catalog.fail('INVALID_INPUT', 422);
  const allowedTopKeys = [
    'category',
    'expected_profile_version',
    'hard',
    'soft',
    'replacement_device_id',
    'purchase_reason',
    'upgrade_context',
    'include_test'
  ];
  catalog.object(body, allowedTopKeys);

  const category = body.category ?? defaultCategory;
  if (!COMMON_CATEGORIES.includes(category)) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  if (!Number.isInteger(body.expected_profile_version) || body.expected_profile_version < 1) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  if (!isPlainObject(body.hard)) {
    throw catalog.fail('INVALID_INPUT', 422);
  }

  const allowedHardKeys = [
    'budget_min_krw',
    'budget_max_krw',
    'budget_unlimited',
    'usages',
    'allowed_brands',
    'excluded_brands',
    'required_os',
    'compatible_os',
    'min_storage_gb',
    'min_ram_gb',
    'max_weight_g',
    'min_refresh_hz',
    'min_screen_inches',
    'max_screen_inches',
    'min_battery_mah',
    'min_battery_wh',
    'min_battery_hours',
    'min_power_w',
    'min_water_resistance_rank',
    'min_gpu_tier',
    'min_case_size_mm',
    'max_case_size_mm',
    'min_release_year',
    'required_codecs',
    'required_ports',
    'require_multipoint',
    'require_transparency_mode',
    'require_multipairing',
    'require_5g',
    'require_cellular',
    'require_lte',
    'require_wireless_charging',
    'require_pen',
    'require_keyboard',
    'require_anc',
    'require_water_resistance',
    'require_gps',
    'require_discrete_gpu',
    'connectivity',
    'unsupported_requirements'
  ];
  catalog.object(body.hard, allowedHardKeys);

  const h = body.hard;
  const clarify_questions = [];

  if (Array.isArray(h.unsupported_requirements) && h.unsupported_requirements.length > 0) {
    for (const reqText of h.unsupported_requirements) {
      if (typeof reqText === 'string' && reqText.trim()) {
        clarify_questions.push(`"${reqText.trim()}" 조건은 카탈로그에서 정량 검증할 수 없습니다. 조건을 완화하거나 제외할까요?`);
      }
    }
  }

  const budget_unlimited = h.budget_unlimited === true;
  let budget_max_krw = null;
  if (budget_unlimited) {
    if (h.budget_max_krw !== undefined && h.budget_max_krw !== null) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
  } else if (h.budget_max_krw === undefined || h.budget_max_krw === null) {
    clarify_questions.push('최대 예산(원)을 확인해 주세요.');
  } else {
    if (!Number.isInteger(h.budget_max_krw) || h.budget_max_krw < 1 || h.budget_max_krw > 20000000) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    budget_max_krw = h.budget_max_krw;
  }

  let budget_min_krw = null;
  if (h.budget_min_krw !== undefined && h.budget_min_krw !== null) {
    if (!Number.isInteger(h.budget_min_krw) || h.budget_min_krw < 1 || h.budget_min_krw > 20000000) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    budget_min_krw = h.budget_min_krw;
  }
  if (budget_min_krw !== null && budget_max_krw !== null && budget_min_krw > budget_max_krw) {
    clarify_questions.push('최소 예산이 최대 예산보다 큽니다. 예산 범위를 다시 확인해 주세요.');
  }

  let usages = null;
  if (h.usages === undefined || h.usages === null || (Array.isArray(h.usages) && h.usages.length === 0)) {
    clarify_questions.push('이번 구매의 주요 사용 목적을 1개 이상 선택해 주세요.');
  } else {
    if (!Array.isArray(h.usages) || h.usages.length < 1 || h.usages.length > USAGES.length || new Set(h.usages).size !== h.usages.length || h.usages.some(u => !USAGES.includes(u))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    usages = [...h.usages];
  }

  let allowed_brands = null;
  if (h.allowed_brands !== undefined && h.allowed_brands !== null) {
    if (!Array.isArray(h.allowed_brands) || h.allowed_brands.length < 1 || h.allowed_brands.length > COMMON_BRANDS.length) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    const normalized = h.allowed_brands.map(b => typeof b === 'string' ? b.trim().toLowerCase() : '');
    if (new Set(normalized).size !== normalized.length || normalized.some(b => !COMMON_BRANDS.includes(b))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    allowed_brands = normalized;
  }

  let excluded_brands = null;
  if (h.excluded_brands !== undefined && h.excluded_brands !== null) {
    if (!Array.isArray(h.excluded_brands) || h.excluded_brands.length > COMMON_BRANDS.length) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    const normalizedEx = h.excluded_brands.map(b => typeof b === 'string' ? b.trim().toLowerCase() : '');
    if (new Set(normalizedEx).size !== normalizedEx.length || normalizedEx.some(b => !COMMON_BRANDS.includes(b))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    if (normalizedEx.length > 0) excluded_brands = normalizedEx;
  }

  const validOsValues = ['android', 'ios', 'macos', 'windows'];
  let required_os = null;
  if (h.required_os !== undefined && h.required_os !== null) {
    const osVal = typeof h.required_os === 'string' ? h.required_os.trim().toLowerCase() : '';
    if (!validOsValues.includes(osVal)) throw catalog.fail('INVALID_INPUT', 422);
    required_os = osVal;
  }

  let compatible_os = null;
  if (h.compatible_os !== undefined && h.compatible_os !== null) {
    const compatVal = typeof h.compatible_os === 'string' ? h.compatible_os.trim().toLowerCase() : '';
    if (!['android', 'ios'].includes(compatVal)) throw catalog.fail('INVALID_INPUT', 422);
    compatible_os = compatVal;
  } else if (category === 'smartwatch' && required_os && ['android', 'ios'].includes(required_os)) {
    compatible_os = required_os;
  }

  // Check brand <-> OS contradiction on smartwatch / tablet / laptop
  if (category === 'smartwatch' && allowed_brands && compatible_os) {
    if (compatible_os === 'ios' && !allowed_brands.includes('apple')) {
      clarify_questions.push('iPhone(iOS) 호환 필수 조건과 선택한 필수 제조사 조건이 서로 충돌합니다.');
    } else if (compatible_os === 'android' && allowed_brands.length === 1 && allowed_brands[0] === 'apple') {
      clarify_questions.push('Android 호환 필수 조건과 Apple 단독 필수 제조사 조건이 서로 충돌합니다.');
    }
  }

  const checkOptInt = (val, min, max) => {
    if (val === undefined || val === null) return null;
    if (!Number.isInteger(val) || val < min || val > max) throw catalog.fail('INVALID_INPUT', 422);
    return val;
  };
  const checkOptBool = val => {
    if (val === undefined || val === null) return false;
    if (typeof val !== 'boolean') throw catalog.fail('INVALID_INPUT', 422);
    return val;
  };

  const min_storage_gb = checkOptInt(h.min_storage_gb, 1, 8192);
  const min_ram_gb = checkOptInt(h.min_ram_gb, 1, 512);
  const max_weight_g = checkOptInt(h.max_weight_g, 1, 10000);
  const min_refresh_hz = checkOptInt(h.min_refresh_hz, 1, 1000);
  const checkOptFloat = (val, min, max) => {
    if (val === undefined || val === null) return null;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) throw catalog.fail('INVALID_INPUT', 422);
    return val;
  };
  const min_screen_inches = checkOptFloat(h.min_screen_inches, 1, 40);
  const max_screen_inches = checkOptFloat(h.max_screen_inches, 1, 40);
  const min_battery_mah = checkOptInt(h.min_battery_mah, 50, 1048576);
  const min_battery_wh = checkOptFloat(h.min_battery_wh, 1, 1000);
  const min_battery_hours = checkOptFloat(h.min_battery_hours, 1, 1000);
  const min_power_w = checkOptFloat(h.min_power_w, 1, 100000);
  const min_water_resistance_rank = checkOptInt(h.min_water_resistance_rank, 1, 200);
  const min_gpu_tier = checkOptInt(h.min_gpu_tier, 1000, 9999);
  const min_case_size_mm = checkOptFloat(h.min_case_size_mm, 20, 100);
  const max_case_size_mm = checkOptFloat(h.max_case_size_mm, 20, 100);
  const min_release_year = checkOptInt(h.min_release_year, 2015, 2030);
  const required_codecs = Array.isArray(h.required_codecs)
    ? [...new Set(h.required_codecs.map(c => String(c || '').trim().toUpperCase()).filter(Boolean))].slice(0, 6)
    : null;
  const required_ports = Array.isArray(h.required_ports)
    ? [...new Set(h.required_ports.map(p => String(p || '').trim().toLowerCase()).filter(Boolean))].slice(0, 6)
    : null;
  const require_multipoint = checkOptBool(h.require_multipoint);
  const require_transparency_mode = checkOptBool(h.require_transparency_mode);
  const require_multipairing = checkOptBool(h.require_multipairing);
  const require_cellular = checkOptBool(h.require_cellular) || checkOptBool(h.require_lte) || checkOptBool(h.require_5g) || h.connectivity === 'cellular';
  const require_wireless_charging = checkOptBool(h.require_wireless_charging);
  const require_pen = checkOptBool(h.require_pen);
  const require_keyboard = checkOptBool(h.require_keyboard);
  const require_anc = checkOptBool(h.require_anc);
  const require_water_resistance = checkOptBool(h.require_water_resistance);
  const require_gps = checkOptBool(h.require_gps);
  const require_discrete_gpu = checkOptBool(h.require_discrete_gpu);

  let connectivity = null;
  if (h.connectivity !== undefined && h.connectivity !== null) {
    if (typeof h.connectivity !== 'string' || !['wifi', 'cellular', 'bluetooth', 'gps', 'wired', 'wireless_dongle', 'multi'].includes(h.connectivity)) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    connectivity = h.connectivity;
  }

  // Validate soft preferences
  const rawSoft = body.soft === undefined || body.soft === null ? {} : body.soft;
  if (!isPlainObject(rawSoft)) throw catalog.fail('INVALID_INPUT', 422);
  catalog.object(rawSoft, ['preferred_brands', 'priorities', 'priority_mode', 'preferred_os', 'value_focus', 'spending_intent', 'conceded_axes', 'target_games', 'game_tier']);

  let preferred_brands = [];
  if (rawSoft.preferred_brands !== undefined && rawSoft.preferred_brands !== null) {
    if (!Array.isArray(rawSoft.preferred_brands) || rawSoft.preferred_brands.length > COMMON_BRANDS.length) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    const normPref = rawSoft.preferred_brands.map(b => typeof b === 'string' ? b.trim().toLowerCase() : '');
    if (new Set(normPref).size !== normPref.length || normPref.some(b => !COMMON_BRANDS.includes(b))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    preferred_brands = normPref;
  }

  let priorities = [];
  if (rawSoft.priorities !== undefined && rawSoft.priorities !== null) {
    if (!Array.isArray(rawSoft.priorities) || rawSoft.priorities.length > 5 || new Set(rawSoft.priorities).size !== rawSoft.priorities.length || rawSoft.priorities.some(p => !PRIORITIES.includes(p))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    priorities = [...rawSoft.priorities];
  }

  let priority_mode;
  if (rawSoft.priority_mode !== undefined && rawSoft.priority_mode !== null) {
    if (!['auto', 'ranked', 'equal'].includes(rawSoft.priority_mode)) throw catalog.fail('INVALID_INPUT', 422);
    priority_mode = rawSoft.priority_mode;
  }

  let preferred_os = null;
  if (rawSoft.preferred_os !== undefined && rawSoft.preferred_os !== null) {
    const pOs = typeof rawSoft.preferred_os === 'string' ? rawSoft.preferred_os.trim().toLowerCase() : '';
    if (!validOsValues.includes(pOs)) throw catalog.fail('INVALID_INPUT', 422);
    preferred_os = pOs;
  }

  let value_focus;
  if (rawSoft.value_focus !== undefined && rawSoft.value_focus !== null) {
    if (!['performance', 'camera'].includes(rawSoft.value_focus)) throw catalog.fail('INVALID_INPUT', 422);
    value_focus = rawSoft.value_focus;
  }

  let spending_intent;
  if (rawSoft.spending_intent !== undefined && rawSoft.spending_intent !== null) {
    if (!['budget_saver', 'value', 'balanced', 'premium'].includes(rawSoft.spending_intent)) throw catalog.fail('INVALID_INPUT', 422);
    spending_intent = rawSoft.spending_intent;
  }

  let conceded_axes;
  if (rawSoft.conceded_axes !== undefined && rawSoft.conceded_axes !== null) {
    const allowedConceded = ['battery', 'camera', 'performance', 'portability', 'display', 'price'];
    if (!Array.isArray(rawSoft.conceded_axes) || rawSoft.conceded_axes.length > 6 ||
        rawSoft.conceded_axes.some(a => !allowedConceded.includes(a))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    if (rawSoft.conceded_axes.length > 0) conceded_axes = [...new Set(rawSoft.conceded_axes)];
  }

  let target_games;
  if (rawSoft.target_games !== undefined && rawSoft.target_games !== null) {
    if (!Array.isArray(rawSoft.target_games) || rawSoft.target_games.length > 5 ||
        rawSoft.target_games.some(s => typeof s !== 'string' || !gameReqService.SLUG_REGEX.test(s))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    if (rawSoft.target_games.length > 0) target_games = [...new Set(rawSoft.target_games)];
  }

  let game_tier;
  if (rawSoft.game_tier !== undefined && rawSoft.game_tier !== null) {
    if (!gameReqService.TIERS.includes(rawSoft.game_tier)) throw catalog.fail('INVALID_INPUT', 422);
    game_tier = rawSoft.game_tier;
  }

  const replacement_device_id = body.replacement_device_id === undefined || body.replacement_device_id === null
    ? null
    : catalog.id(String(body.replacement_device_id));

  let upgrade_context = null;
  if (body.upgrade_context !== undefined && body.upgrade_context !== null) {
    if (!isPlainObject(body.upgrade_context)) throw catalog.fail('INVALID_INPUT', 422);
    catalog.object(body.upgrade_context, ['satisfied_aspects', 'pain_points', 'replacement_intent', 'no_pain_confirmed']);
    const allowedAspects = ['battery', 'camera', 'performance', 'portability', 'display', 'storage', 'ram', 'gpu', 'pen', 'keyboard', 'anc', 'codec', 'multipoint', 'water_resistance', 'gps', 'cellular', 'power', 'multipairing', 'os_ecosystem', 'price'];
    const cleanAspects = val => {
      if (val === undefined || val === null) return [];
      if (!Array.isArray(val) || val.length > 8 || new Set(val).size !== val.length || val.some(v => typeof v !== 'string' || !allowedAspects.includes(v))) {
        throw catalog.fail('INVALID_INPUT', 422);
      }
      return [...val];
    };
    const satisfied_aspects = cleanAspects(body.upgrade_context.satisfied_aspects);
    const pain_points = cleanAspects(body.upgrade_context.pain_points);
    const replacement_intent = body.upgrade_context.replacement_intent === undefined || body.upgrade_context.replacement_intent === null
      ? 'moderate'
      : ['high', 'moderate', 'low_or_keep_if_okay'].includes(body.upgrade_context.replacement_intent)
        ? body.upgrade_context.replacement_intent
        : (() => { throw catalog.fail('INVALID_INPUT', 422); })();
    if (body.upgrade_context.no_pain_confirmed !== undefined && (typeof body.upgrade_context.no_pain_confirmed !== 'boolean' || (body.upgrade_context.no_pain_confirmed && pain_points.length > 0))) {
      throw catalog.fail('INVALID_INPUT', 422);
    }
    upgrade_context = {
      satisfied_aspects,
      pain_points,
      replacement_intent,
      ...(body.upgrade_context.no_pain_confirmed ? { no_pain_confirmed: true } : {})
    };
  }

  return {
    category,
    expected_profile_version: body.expected_profile_version,
    hard: {
      ...(budget_min_krw !== null ? { budget_min_krw } : {}),
      budget_max_krw,
      ...(budget_unlimited ? { budget_unlimited: true } : {}),
      usages,
      allowed_brands,
      ...(excluded_brands ? { excluded_brands } : {}),
      required_os,
      compatible_os,
      min_storage_gb,
      min_ram_gb,
      max_weight_g,
      min_refresh_hz,
      ...(min_screen_inches !== null ? { min_screen_inches } : {}),
      ...(max_screen_inches !== null ? { max_screen_inches } : {}),
      ...(min_battery_mah !== null ? { min_battery_mah } : {}),
      ...(min_battery_wh !== null ? { min_battery_wh } : {}),
      ...(min_battery_hours !== null ? { min_battery_hours } : {}),
      ...(min_power_w !== null ? { min_power_w } : {}),
      ...(min_water_resistance_rank !== null ? { min_water_resistance_rank } : {}),
      ...(min_gpu_tier !== null ? { min_gpu_tier } : {}),
      ...(min_case_size_mm !== null ? { min_case_size_mm } : {}),
      ...(max_case_size_mm !== null ? { max_case_size_mm } : {}),
      ...(min_release_year !== null ? { min_release_year } : {}),
      ...(required_codecs && required_codecs.length ? { required_codecs } : {}),
      ...(required_ports && required_ports.length ? { required_ports } : {}),
      ...(require_multipoint ? { require_multipoint } : {}),
      ...(require_transparency_mode ? { require_transparency_mode } : {}),
      ...(require_multipairing ? { require_multipairing } : {}),
      require_cellular,
      require_wireless_charging,
      require_pen,
      require_keyboard,
      require_anc,
      require_water_resistance,
      require_gps,
      require_discrete_gpu,
      connectivity
    },
    soft: {
      preferred_brands,
      priorities,
      ...(priority_mode ? { priority_mode } : {}),
      preferred_os,
      ...(value_focus ? { value_focus } : {}),
      ...(spending_intent ? { spending_intent } : {}),
      ...(conceded_axes ? { conceded_axes } : {}),
      ...(target_games ? { target_games } : {}),
      ...(game_tier ? { game_tier } : {})
    },
    replacement_device_id,
    upgrade_context,
    purchase_reason: typeof body.purchase_reason === 'string' ? body.purchase_reason.trim().slice(0, 300) : null,
    clarify_questions
  };
}

async function fetchPublicCatalogCandidates(db, category, priceCurrency = 'KRW', { skuIds = null } = {}) {
  const normalizedSkuIds = Array.isArray(skuIds) ? [...new Set(skuIds.map(id => String(id)).filter(Boolean))] : null;
  if (normalizedSkuIds && normalizedSkuIds.length === 0) {
    return { allCandidates: [], priceAvailability: { total_public_skus: 0, priced_skus: 0, missing_price_skus: 0 } };
  }
  const skuFilterSql = normalizedSkuIds ? '\n      AND k.id IN (:skuIds)' : '';
  const rows = await db.query(`
    SELECT
      NULLIF(CONCAT('', m.id), '') AS model_id,
      m.category_code,
      m.brand,
      m.model_name,
      m.model_number,
      m.released_on,
      m.weight_g AS model_weight_g,
      m.official_product_url,
      m.specs_json,
      m.sale_status AS model_sale_status,
      m.source_name AS model_source_name,
      m.source_url AS model_source_url,
      m.verified_at AS model_verified_at,
      NULLIF(CONCAT('', k.id), '') AS sku_id,
      k.sku_code,
      k.manufacturer_part_number,
      k.storage_gb,
      k.ram_gb,
      k.color,
      k.connectivity,
      k.options_json,
      k.sale_status AS sku_sale_status,
      NULLIF(CONCAT('', k.price_group_id), '') AS price_group_id,
      k.source_name AS sku_source_name,
      k.source_url AS sku_source_url,
      k.verified_at AS sku_verified_at
    FROM catalog_models m
    JOIN catalog_skus k ON k.model_id = m.id
    WHERE m.category_code = :category
      AND m.publication_status = 'public'
      AND m.verification_status = 'verified'
      AND m.is_test IS FALSE
      AND k.publication_status = 'public'
      AND k.verification_status = 'verified'${skuFilterSql}
    ORDER BY m.id ASC, k.id ASC
  `, { replacements: normalizedSkuIds ? { category, skuIds: normalizedSkuIds } : { category }, type: QueryTypes.SELECT });

  if (!rows.length) {
    return { allCandidates: [], priceAvailability: { total_public_skus: 0, priced_skus: 0, missing_price_skus: 0 } };
  }

  const modelIds = [...new Set(rows.map(r => String(r.model_id)))];
  const priceRows = await db.query(`
    SELECT
      NULLIF(CONCAT('', model_id), '') AS model_id,
      target_key,
      NULLIF(CONCAT('', id), '') AS observation_id,
      seller_name,
      NULLIF(CONCAT('', amount_minor), '') AS amount_minor,
      currency,
      product_url,
      observed_at,
      checked_at
    FROM (
      SELECT p.*, ROW_NUMBER() OVER (PARTITION BY model_id, target_key ORDER BY observed_at DESC, id DESC) AS price_rank
      FROM catalog_price_observations p
      WHERE model_id IN (:modelIds)
        AND currency = :priceCurrency
        AND status = 'normal'
        AND observed_at <= CURRENT_TIMESTAMP(3)
        AND checked_at <= CURRENT_TIMESTAMP(3)
    ) ranked
    WHERE price_rank = 1
  `, { replacements: { modelIds, priceCurrency }, type: QueryTypes.SELECT });

  const priceMap = new Map();
  for (const p of priceRows) {
    const isDanawa = (() => {
      try { return new URL(p.product_url).hostname === 'prod.danawa.com'; } catch (_) { return false; }
    })();
    priceMap.set(`${p.model_id}:${p.target_key}`, {
      observation_id: String(p.observation_id),
      seller_name: p.seller_name,
      amount_minor: String(p.amount_minor),
      amount_krw: Number(p.amount_minor),
      budget_basis_krw: Number(p.amount_minor),
      total_krw: null,
      shipping_krw: null,
      currency: p.currency,
      product_url: p.product_url,
      danawa_product_url: isDanawa ? p.product_url : null,
      source_url: p.product_url,
      source_name: isDanawa ? 'danawa-cli' : p.seller_name,
      observed_at: p.observed_at instanceof Date ? p.observed_at.toISOString() : String(p.observed_at),
      checked_at: p.checked_at instanceof Date ? p.checked_at.toISOString() : String(p.checked_at),
      expires_at: null,
      retained_observation: true,
      is_reference_price: true,
      purchase_verified: false,
      development_only: false,
      eligible: true,
      price_missing: false,
      scope: p.target_key === 'model' ? 'model' : p.target_key.startsWith('s:') ? 'sku' : 'group',
      price_label: '수집 당시 참고 가격',
      price_source: isDanawa ? 'danawa_reference' : 'seller_reference',
      warning: '다나와 기준 참고 최저가로, 실제 구매 조건·배송비에 따라 가격이 달라질 수 있습니다.'
    });
  }

  let pricedCount = 0;
  let missingCount = 0;

  const allCandidates = rows.map(r => {
    const specs = typeof r.specs_json === 'string' ? JSON.parse(r.specs_json) : (r.specs_json || {});
    const options = typeof r.options_json === 'string' ? JSON.parse(r.options_json) : (r.options_json || {});
    const price =
      priceMap.get(`${r.model_id}:s:${r.sku_id}`) ||
      (r.price_group_id ? priceMap.get(`${r.model_id}:g:${r.price_group_id}`) : null) ||
      null;

    if (price && Number.isSafeInteger(price.amount_krw) && price.amount_krw > 0) {
      pricedCount += 1;
    } else {
      missingCount += 1;
    }

    const weightG = options.weight_g != null
      ? Number(options.weight_g)
      : (r.model_weight_g != null ? Number(r.model_weight_g) : null);

    return {
      category: r.category_code,
      model_id: String(r.model_id),
      sku_id: String(r.sku_id),
      variant_id: String(r.sku_id),
      smartphone_id: String(r.model_id),
      sku_code: r.sku_code,
      manufacturer_part_number: r.manufacturer_part_number || null,
      brand: r.brand,
      brand_lower: String(r.brand || '').toLowerCase(),
      model_name: r.model_name,
      model_number: r.model_number,
      domestic_model_number: r.model_number,
      released_on: r.released_on || null,
      released_on_kr: r.released_on || (specs.release_month ? `${specs.release_month}-01` : null),
      storage_gb: r.storage_gb != null ? Number(r.storage_gb) : null,
      ram_gb: r.ram_gb != null ? Number(r.ram_gb) : null,
      color: r.color || null,
      connectivity: r.connectivity || null,
      weight_g: weightG,
      screen_inches: specs.screen_inches != null ? Number(specs.screen_inches) : null,
      refresh_hz: specs.refresh_hz != null ? Number(specs.refresh_hz) : null,
      battery_mah: specs.battery_mah != null ? Number(specs.battery_mah) : null,
      battery_wh: specs.battery_wh != null ? Number(specs.battery_wh) : null,
      battery_hours: specs.battery_hours != null ? Number(specs.battery_hours) : null,
      case_battery_hours: specs.case_battery_hours != null ? Number(specs.case_battery_hours) : null,
      case_size_mm: options.case_size_mm != null ? Number(options.case_size_mm) : null,
      power_w: specs.power_w != null ? Number(specs.power_w) : null,
      official_product_url: r.official_product_url || null,
      specifications: specs,
      options,
      price,
      sources: {
        model: {
          name: r.model_source_name,
          url: r.model_source_url,
          verified_at: r.model_verified_at instanceof Date ? r.model_verified_at.toISOString() : String(r.model_verified_at)
        },
        sku: {
          name: r.sku_source_name,
          url: r.sku_source_url,
          verified_at: r.sku_verified_at instanceof Date ? r.sku_verified_at.toISOString() : String(r.sku_verified_at)
        }
      }
    };
  });

  return {
    allCandidates,
    priceAvailability: {
      total_public_skus: rows.length,
      priced_skus: pricedCount,
      missing_price_skus: missingCount,
      missing_price_policy: 'excluded_from_budget_and_value_evaluation'
    }
  };
}

function checkHardEligibility(cand, hard = {}) {
  const specs = cand.specifications || cand.specs_json || {};
  const opts = cand.options || cand.options_json || {};

  // 1. Price & Budget check: missing prices are NEVER eligible for budget/purchase recommendations
  const priceKrw = cand.price && Number.isSafeInteger(cand.price.amount_krw) && cand.price.amount_krw > 0
    ? cand.price.amount_krw
    : null;
  if (priceKrw === null) {
    return { eligible: false, reason: 'MISSING_PRICE' };
  }
  if (hard.budget_min_krw != null && priceKrw < hard.budget_min_krw) {
    return { eligible: false, reason: 'UNDER_BUDGET' };
  }
  if (!hard.budget_unlimited && hard.budget_max_krw != null && priceKrw > hard.budget_max_krw) {
    return { eligible: false, reason: 'OVER_BUDGET' };
  }

  // 2. Brand check
  if (Array.isArray(hard.allowed_brands) && hard.allowed_brands.length > 0) {
    if (!hard.allowed_brands.includes(cand.brand_lower)) {
      return { eligible: false, reason: 'BRAND_MISMATCH' };
    }
  }
  if (Array.isArray(hard.excluded_brands) && hard.excluded_brands.length > 0) {
    const candBrandLower = cand.brand_lower || String(cand.brand || '').toLowerCase();
    if (hard.excluded_brands.includes(candBrandLower)) {
      return { eligible: false, reason: 'BRAND_EXCLUDED' };
    }
  }

  // 3. Storage & RAM check
  if (hard.min_storage_gb != null) {
    if (cand.storage_gb === null || cand.storage_gb < hard.min_storage_gb) {
      return { eligible: false, reason: 'STORAGE_BELOW_MIN' };
    }
  }
  if (hard.min_ram_gb != null) {
    if (cand.ram_gb === null || cand.ram_gb < hard.min_ram_gb) {
      return { eligible: false, reason: 'RAM_BELOW_MIN' };
    }
  }

  // 4. Weight & Refresh rate check
  if (hard.max_weight_g != null) {
    if (cand.weight_g === null || cand.weight_g > hard.max_weight_g) {
      return { eligible: false, reason: 'WEIGHT_ABOVE_MAX' };
    }
  }
  if (hard.min_refresh_hz != null) {
    const hz = cand.refresh_hz ?? specs.refresh_hz ?? null;
    if (hz === null || Number(hz) < hard.min_refresh_hz) {
      return { eligible: false, reason: 'REFRESH_BELOW_MIN' };
    }
  }
  if (hard.min_screen_inches != null) {
    const sc = cand.screen_inches ?? specs.screen_inches ?? null;
    if (sc === null || Number(sc) < hard.min_screen_inches) {
      return { eligible: false, reason: 'SCREEN_SIZE_BELOW_MIN' };
    }
  }
  if (hard.max_screen_inches != null) {
    const sc = cand.screen_inches ?? specs.screen_inches ?? null;
    if (sc === null || Number(sc) > hard.max_screen_inches) {
      return { eligible: false, reason: 'SCREEN_SIZE_ABOVE_MAX' };
    }
  }
  if (hard.min_battery_mah != null) {
    const bMah = cand.battery_mah ?? specs.battery_mah ?? null;
    if (bMah === null || Number(bMah) < hard.min_battery_mah) {
      return { eligible: false, reason: 'BATTERY_MAH_BELOW_MIN' };
    }
  }
  if (hard.min_battery_wh != null) {
    const bWh = cand.battery_wh ?? specs.battery_wh ?? null;
    if (bWh === null || Number(bWh) < hard.min_battery_wh) {
      return { eligible: false, reason: 'BATTERY_WH_BELOW_MIN' };
    }
  }
  if (hard.min_battery_hours != null) {
    const bHrs = cand.battery_hours ?? specs.battery_hours ?? cand.case_battery_hours ?? specs.case_battery_hours ?? null;
    if (bHrs === null || Number(bHrs) < hard.min_battery_hours) {
      return { eligible: false, reason: 'BATTERY_HOURS_BELOW_MIN' };
    }
  }
  if (hard.min_power_w != null) {
    const pw = cand.power_w ?? specs.power_w ?? null;
    if (pw === null || Number(pw) < hard.min_power_w) {
      return { eligible: false, reason: 'POWER_W_BELOW_MIN' };
    }
  }
  if (hard.min_water_resistance_rank != null) {
    const wRank = parseWaterResistanceRank(specs.water_resistance);
    if (wRank === null || wRank < hard.min_water_resistance_rank) {
      return { eligible: false, reason: 'WATER_RESISTANCE_BELOW_RANK' };
    }
  }
  if (hard.min_gpu_tier != null) {
    const GPU_TIER_ORDER = {
      3050: 10, 4050: 20, 3060: 25, 5050: 25, 4060: 30, 3070: 35,
      5060: 40, 4070: 45, 3080: 45, 5070: 55, 4080: 60, 5080: 70, 4090: 75, 5090: 85
    };
    const gpuStr = String(opts.gpu || specs.gpu || '');
    const m = gpuStr.match(/RTX\s*(3050|3060|3070|3080|4050|4060|4070|4080|4090|5050|5060|5070|5080|5090)/i);
    const tier = m ? Number(m[1]) : null;
    const candRank = tier !== null ? (GPU_TIER_ORDER[tier] ?? tier) : null;
    const reqRank = GPU_TIER_ORDER[hard.min_gpu_tier] ?? hard.min_gpu_tier;
    if (candRank === null || candRank < reqRank) {
      return { eligible: false, reason: 'GPU_TIER_BELOW_MIN' };
    }
  }
  if (hard.min_case_size_mm != null || hard.max_case_size_mm != null) {
    const cMm = cand.case_size_mm ?? opts.case_size_mm ?? specs.case_size_mm ?? null;
    if (cMm === null) {
      return { eligible: false, reason: 'CASE_SIZE_OUT_OF_RANGE' };
    }
    if (hard.min_case_size_mm != null && Number(cMm) < hard.min_case_size_mm) {
      return { eligible: false, reason: 'CASE_SIZE_OUT_OF_RANGE' };
    }
    if (hard.max_case_size_mm != null && Number(cMm) > hard.max_case_size_mm) {
      return { eligible: false, reason: 'CASE_SIZE_OUT_OF_RANGE' };
    }
  }
  if (hard.min_release_year != null) {
    const yrStr = String(cand.released_on || cand.released_on_kr || specs.release_month || '').slice(0, 4);
    const yr = Number(yrStr);
    if (!Number.isFinite(yr) || yr < hard.min_release_year) {
      return { eligible: false, reason: 'RELEASE_YEAR_BELOW_MIN' };
    }
  }
  if (Array.isArray(hard.required_codecs) && hard.required_codecs.length > 0) {
    const candCodecs = Array.isArray(specs.codecs) ? specs.codecs.map(c => String(c || '').toUpperCase()) : [];
    const allMet = hard.required_codecs.every(reqC => {
      const normReq = String(reqC).toUpperCase();
      return candCodecs.some(cc => cc.includes(normReq));
    });
    if (!allMet) {
      return { eligible: false, reason: 'CODEC_NOT_SUPPORTED' };
    }
  }
  if (Array.isArray(hard.required_ports) && hard.required_ports.length > 0) {
    const candPorts = Array.isArray(specs.ports)
      ? specs.ports.join(' ').toLowerCase()
      : (typeof specs.ports === 'string' ? specs.ports.toLowerCase() : '');
    const portMet = hard.required_ports.every(reqP => {
      if (reqP === 'thunderbolt') return /thunderbolt|썬더볼트|\btb[45]\b/i.test(candPorts);
      if (reqP === 'hdmi') return /\bhdmi\b/i.test(candPorts);
      if (reqP === 'sd') return /\bsd\b|microsd/i.test(candPorts);
      if (reqP === 'usb-a') return /usb-?a/i.test(candPorts);
      return candPorts.includes(reqP);
    });
    if (!portMet) {
      return { eligible: false, reason: 'PORT_NOT_SUPPORTED' };
    }
  }
  if (hard.require_multipoint && specs.multipoint !== true) {
    return { eligible: false, reason: 'MULTIPOINT_REQUIRED' };
  }
  if (hard.require_transparency_mode && specs.transparency_mode !== true) {
    return { eligible: false, reason: 'TRANSPARENCY_MODE_REQUIRED' };
  }
  if (hard.require_multipairing && !specs.multipairing) {
    return { eligible: false, reason: 'MULTIPAIRING_REQUIRED' };
  }

  // 5. Category-specific hard conditions & OS compatibility
  if (hard.require_pen) {
    const hasPen = specs.pen_supported === true || (Array.isArray(specs.ports) && specs.ports.some(p => /S펜|펜/i.test(p)));
    if (!hasPen) {
      return { eligible: false, reason: 'PEN_SUPPORT_UNVERIFIED_OR_FALSE' };
    }
  }
  if (hard.require_keyboard) {
    if (specs.keyboard_supported !== true) {
      return { eligible: false, reason: 'KEYBOARD_SUPPORT_UNVERIFIED_OR_FALSE' };
    }
  }
  if (hard.require_anc) {
    if (specs.anc !== true) {
      return { eligible: false, reason: 'ANC_UNVERIFIED_OR_FALSE' };
    }
  }
  if (hard.require_cellular) {
    if (cand.connectivity !== 'cellular') {
      return { eligible: false, reason: 'CELLULAR_NOT_SUPPORTED' };
    }
  }
  if (hard.connectivity && cand.connectivity !== hard.connectivity) {
    return { eligible: false, reason: 'CONNECTIVITY_MISMATCH' };
  }
  if (hard.require_wireless_charging) {
    if (specs.wireless_charging !== true) {
      return { eligible: false, reason: 'WIRELESS_CHARGING_UNVERIFIED_OR_FALSE' };
    }
  }
  if (hard.require_water_resistance) {
    const rawWater = typeof specs.water_resistance === 'string' ? specs.water_resistance.trim() : '';
    const isNegativeWater = !rawWater || /^(?:미지원|없음|불가|none|no|n\/a|-)$/i.test(rawWater);
    if (isNegativeWater || parseWaterResistanceRank(rawWater) === null && !/방수|IP|ATM|수영/i.test(rawWater)) {
      return { eligible: false, reason: 'WATER_RESISTANCE_UNVERIFIED' };
    }
  }
  if (hard.require_gps) {
    if (specs.gps !== true) {
      return { eligible: false, reason: 'GPS_UNVERIFIED' };
    }
  }
  if (hard.require_discrete_gpu) {
    const gpuStr = String(opts.gpu || specs.gpu || '');
    if (!/NVIDIA|RTX|GeForce|Radeon\s+RX/i.test(gpuStr)) {
      return { eligible: false, reason: 'DISCRETE_GPU_REQUIRED' };
    }
  }

  if (cand.category === 'smartwatch' && hard.compatible_os) {
    const supportedOs = inferSmartwatchCompatibleOs(cand, specs);
    if (!supportedOs.has(hard.compatible_os)) {
      return { eligible: false, reason: `OS_INCOMPATIBLE:${hard.compatible_os}` };
    }
  } else if ((cand.category === 'laptop' || cand.category === 'tablet') && hard.required_os) {
    const osFamily = inferLaptopOrTabletOsFamily(cand.category, cand, specs);
    if (osFamily !== hard.required_os) {
      return { eligible: false, reason: `OS_MISMATCH:${hard.required_os}` };
    }
  }

  return { eligible: true, priceKrw };
}

function computeBudgetFitScore(priceKrw, hard, spendingStyle, maxObservedPrice, valueFocus = null) {
  if (priceKrw === null || priceKrw <= 0) return null;
  const headroom = computeBudgetHeadroomRatio(priceKrw, hard, maxObservedPrice, {
    spendingStyle,
    valueFocus,
    ceilingMultiplier: 1.1,
    emptyRatio: 0.5
  });
  if (spendingStyle === 'budget_saver' && !valueFocus) return clamp01(0.15 + 0.85 * headroom);
  if (spendingStyle === 'premium' && !valueFocus) return clamp01(0.88 + 0.12 * headroom);
  if (spendingStyle === 'value' || valueFocus) return clamp01(0.45 + 0.55 * headroom);
  return clamp01(0.66 + 0.34 * headroom);
}

function normalizeOutlierScale(value, maxVal) {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(maxVal) || maxVal <= 0) return null;
  const linear = clamp01(value / maxVal);
  const logScaled = clamp01(Math.log1p(value) / Math.log1p(maxVal));
  return clamp01(0.45 * linear + 0.55 * logScaled);
}

function isModelOlderThanYears(releasedOn, years = 3, now = new Date()) {
  if (typeof releasedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(releasedOn)) return false;
  const relMs = Date.parse(`${releasedOn}T00:00:00Z`);
  if (!Number.isFinite(relMs)) return false;
  return (now.getTime() - relMs) >= years * 365 * 86400000;
}

function resolveBatteryPortabilityRatio(priorities = [], conceded = [], priorityMode = 'auto', defaultBatW = 0.50) {
  if (conceded.includes('portability') && !priorities.includes('portability')) return 0.90;
  if (conceded.includes('battery') && !priorities.includes('battery')) return 0.10;
  if (priorityMode === 'equal') return 0.50;
  const batIdx = priorities.indexOf('battery');
  const portIdx = priorities.indexOf('portability');
  if (batIdx !== -1 && (portIdx === -1 || batIdx < portIdx)) {
    return priorityMode === 'ranked' ? 0.80 : 0.72;
  }
  if (portIdx !== -1 && (batIdx === -1 || portIdx < batIdx)) {
    return priorityMode === 'ranked' ? 0.20 : 0.28;
  }
  return defaultBatW;
}

function evaluateTabletMetrics({ cand, specs, common, usages, priorities, priorityMode = 'auto', featureSignals, stats, metricScores, missingMetrics, notes }) {
  // 1. Pen & productivity
  if (specs.pen_supported === true) {
    metricScores.pen_productivity = specs.keyboard_supported === true ? 1.0 : 0.9;
  } else if (specs.pen_supported === false) {
    metricScores.pen_productivity = 0.2;
  } else {
    metricScores.pen_productivity = null;
    missingMetrics.push('pen_supported');
    notes.push('제조사 사양표에 펜 지원 여부가 정형화되어 있지 않아 펜 항목 점수에서 제외했습니다.');
  }

  // 2. Memory & Storage (chipset benchmark is never fabricated)
  const storageNorm = cand.storage_gb != null ? clamp01(Math.log2(Math.max(32, cand.storage_gb) / 32) / 4) : null;
  const ramNorm = cand.ram_gb != null ? clamp01((cand.ram_gb - 4) / 12) : null;
  if (storageNorm !== null && ramNorm !== null) {
    metricScores.memory_storage = clamp01(0.55 * ramNorm + 0.45 * storageNorm);
  } else if (storageNorm !== null) {
    metricScores.memory_storage = storageNorm;
    missingMetrics.push('ram_gb');
    notes.push('제조사 공식 사양에서 RAM 용량이 비공개(null)여서 저장 용량 기준으로만 메모리 항목을 평가했습니다.');
  } else {
    metricScores.memory_storage = null;
  }
  if (priorities.includes('performance') || usages.includes('gaming')) {
    notes.push('칩셋 이름만으로 임의 벤치마크 점수를 생성하지 않고 확인된 RAM·저장 용량 사양을 반영했습니다.');
  }

  // 3. Display (explicit screen_inches target or compact/large preference + verified refresh_hz)
  const hzScore = cand.refresh_hz != null ? clamp01((cand.refresh_hz - 60) / 60) : null;
  if (cand.screen_inches != null) {
    const targetInch = featureSignals?.target_screen_inches;
    let screenScore;
    if (Number.isFinite(targetInch) && targetInch >= 7 && targetInch <= 16) {
      screenScore = clamp01(1 - Math.abs(cand.screen_inches - targetInch) / 3.0);
    } else if (featureSignals?.wants_compact_screen) {
      screenScore = clamp01(1 - Math.max(0, cand.screen_inches - 9.0) / 5.5);
    } else if (featureSignals?.wants_large_screen) {
      screenScore = clamp01((cand.screen_inches - 10.0) / 4.6);
    } else {
      const wantCompact = priorities.includes('portability') || common.mobility === 'high';
      screenScore = wantCompact
        ? clamp01(1 - Math.abs(cand.screen_inches - 10.5) / 6)
        : clamp01((cand.screen_inches - 8) / 6.6);
    }
    metricScores.display = hzScore !== null
      ? clamp01(0.65 * screenScore + 0.35 * hzScore)
      : screenScore;
  } else if (hzScore !== null) {
    metricScores.display = hzScore;
    missingMetrics.push('screen_inches');
  } else {
    metricScores.display = null;
    missingMetrics.push('screen_inches');
  }

  // 4. Battery & Weight
  let batScore = null;
  if (cand.battery_mah != null && stats.maxBatteryMah > 0) {
    batScore = normalizeOutlierScale(cand.battery_mah, stats.maxBatteryMah);
  } else if (cand.battery_wh != null && stats.maxBatteryWh > 0) {
    batScore = normalizeOutlierScale(cand.battery_wh, stats.maxBatteryWh);
  } else {
    missingMetrics.push('battery');
    notes.push('배터리 용량(mAh/Wh) 정보가 없어 배터리 정량 비교에서 제외했습니다.');
  }
  const weightScore = cand.weight_g != null ? clamp01((800 - cand.weight_g) / 520) : null;
  if (batScore !== null && weightScore !== null) {
    const conceded = Array.isArray(featureSignals?.conceded_axes) ? featureSignals.conceded_axes : [];
    const batW = resolveBatteryPortabilityRatio(priorities, conceded, priorityMode, 0.50);
    metricScores.battery_portability = clamp01(batW * batScore + (1 - batW) * weightScore);
  } else {
    metricScores.battery_portability = batScore ?? weightScore;
  }
}

function evaluateLaptopMetrics({ cand, specs, opts, common, priorities, priorityMode = 'auto', featureSignals, stats, metricScores, notes }) {
  const ramNorm = cand.ram_gb != null ? clamp01((cand.ram_gb - 8) / 40) : null;
  const storageNorm = cand.storage_gb != null ? clamp01(Math.log2(Math.max(128, cand.storage_gb) / 128) / 3) : null;
  metricScores.memory_storage = (ramNorm !== null && storageNorm !== null)
    ? clamp01(0.6 * ramNorm + 0.4 * storageNorm)
    : (ramNorm ?? storageNorm);

  const gpuStr = String(opts.gpu || specs.gpu || '');
  const hasDiscreteGpu = /NVIDIA|RTX|GeForce|Radeon\s+RX/i.test(gpuStr);
  const hasIntegratedGpu = Boolean(gpuStr);
  let gpuScore = hasDiscreteGpu ? 1.0 : (hasIntegratedGpu ? 0.72 : 0.60);
  if (featureSignals?.target_gpu_tier) {
    if (hasDiscreteGpu) {
      const rtxNumMatch = gpuStr.match(/RTX\s*(3050|4050|4060|4070|4080|4090|5060|5070|5080|5090)/i);
      const candGpuTier = rtxNumMatch ? Number(rtxNumMatch[1]) : 4060;
      if (candGpuTier < featureSignals.target_gpu_tier) gpuScore = 0.45;
      else if (candGpuTier === featureSignals.target_gpu_tier) gpuScore = 1.0;
    } else {
      gpuScore *= 0.30;
    }
  }
  metricScores.cpu_gpu = gpuScore;
  notes.push('CPU·GPU 명칭으로 임의 벤치마크 점수를 생성하지 않고 확인된 코어·외장그래픽 구성과 RAM·SSD 용량을 반영했습니다.');

  const hzScore = cand.refresh_hz != null ? clamp01((cand.refresh_hz - 60) / 180) : 0.2;
  const targetInch = featureSignals?.target_screen_inches;
  const wantCompactLaptop = priorities.includes('portability') || common.mobility === 'high' || featureSignals?.wants_compact_screen;
  const screenScore = cand.screen_inches != null
    ? (Number.isFinite(targetInch) && targetInch >= 12 && targetInch <= 18
      ? clamp01(1 - Math.abs(cand.screen_inches - targetInch) / 2.2)
      : featureSignals?.wants_large_screen
        ? clamp01((cand.screen_inches - 13.5) / 3.8)
        : (wantCompactLaptop && !priorities.includes('display')
          ? clamp01(1 - Math.abs(cand.screen_inches - 14.0) / 3.5)
          : clamp01((cand.screen_inches - 13) / 4.3)))
    : 0.5;
  metricScores.display = clamp01(0.6 * screenScore + 0.4 * hzScore);

  const batScore = cand.battery_wh != null && stats.maxBatteryWh > 0 ? clamp01(cand.battery_wh / stats.maxBatteryWh) : null;
  const weightScore = cand.weight_g != null ? clamp01((2700 - cand.weight_g) / 1750) : null;
  if (batScore !== null && weightScore !== null) {
    const conceded = Array.isArray(featureSignals?.conceded_axes) ? featureSignals.conceded_axes : [];
    const batW = resolveBatteryPortabilityRatio(priorities, conceded, priorityMode, 0.45);
    metricScores.battery_portability = clamp01(batW * batScore + (1 - batW) * weightScore);
  } else {
    metricScores.battery_portability = batScore ?? weightScore;
  }
}

function evaluateSmartwatchMetrics({ cand, specs, common, hard, priorities, featureSignals, giftRequest, stats, metricScores, missingMetrics, notes }) {
  const supportedOs = inferSmartwatchCompatibleOs(cand, specs);
  const activeEco = !giftRequest && !hard.compatible_os && ['apple', 'android'].includes(common.ecosystem)
    ? (common.ecosystem === 'apple' ? 'ios' : 'android')
    : null;
  if (supportedOs.size > 0 && activeEco && !supportedOs.has(activeEco)) {
    metricScores.os_compatibility = 0;
    notes.push(`프로필의 스마트폰 생태계(${common.ecosystem})와 호환되지 않는 스마트워치일 수 있으므로 사용 중인 폰 OS(iOS/Android) 호환 여부를 반드시 확인해 주세요.`);
  } else {
    metricScores.os_compatibility = supportedOs.size > 0 ? 1.0 : null;
  }

  let sensorScore = specs.gps === true ? 0.60 : 0.2;
  if (Array.isArray(specs.sensors) && specs.sensors.length > 0) sensorScore += 0.2;
  const watchWaterRank = parseWaterResistanceRank(specs.water_resistance);
  const watchWaterRaw = typeof specs.water_resistance === 'string' ? specs.water_resistance.trim() : '';
  if (watchWaterRank !== null) {
    sensorScore += 0.08 + 0.12 * clamp01((watchWaterRank - 40) / 66);
  } else if (watchWaterRaw && !/^(?:미지원|없음|불가|none|no|n\/a|-)$/i.test(watchWaterRaw)) {
    sensorScore += 0.10;
  }
  metricScores.gps_sensors = clamp01(sensorScore);

  if (cand.battery_mah != null && stats.maxBatteryMah > 0) {
    metricScores.battery = normalizeOutlierScale(cand.battery_mah, stats.maxBatteryMah);
  } else if (cand.battery_hours != null && stats.maxBatteryHours > 0) {
    metricScores.battery = normalizeOutlierScale(cand.battery_hours, stats.maxBatteryHours);
  } else {
    metricScores.battery = null;
    missingMetrics.push('battery_mah');
    notes.push('제조사 공식 사양에 배터리 용량(mAh)이 비공개(null)여서 배터리 용량 점수 계산에서 제외했습니다.');
  }
  if (featureSignals?.min_battery_hours && cand.battery_hours != null && metricScores.battery != null) {
    if (cand.battery_hours < featureSignals.min_battery_hours) metricScores.battery *= 0.45;
  }

  const weightScore = cand.weight_g != null ? clamp01((65 - cand.weight_g) / 40) : null;
  const targetMm = featureSignals?.target_case_size_mm;
  const wantSmallWatch = priorities.includes('portability') || featureSignals?.wants_compact_screen;
  const wantLargeWatch = (priorities.includes('display') || featureSignals?.wants_large_screen) && !wantSmallWatch;
  const sizeScore = cand.case_size_mm != null
    ? (Number.isFinite(targetMm)
      ? clamp01(1 - Math.abs(cand.case_size_mm - targetMm) / 6)
      : wantSmallWatch
        ? clamp01(1 - Math.max(0, cand.case_size_mm - 40) / 8)
        : wantLargeWatch
          ? clamp01((cand.case_size_mm - 38) / 9)
          : clamp01(1 - Math.abs(cand.case_size_mm - 44) / 12))
    : null;
  metricScores.size_portability = (weightScore !== null && sizeScore !== null)
    ? clamp01(0.6 * weightScore + 0.4 * sizeScore)
    : (weightScore ?? sizeScore);
}

function evaluateEarbudsMetrics({ cand, specs, usages, featureSignals, stats, metricScores, missingMetrics, notes }) {
  if (specs.anc === true) metricScores.anc = 1.0;
  else if (specs.anc === false) metricScores.anc = featureSignals?.wants_open_ear ? 0.75 : 0.2;
  else {
    metricScores.anc = null;
    missingMetrics.push('anc');
  }

  const btVer = parseFloat(specs.bluetooth_version || '5.0');
  let connScore = Number.isFinite(btVer) ? clamp01((btVer - 5.0) / 0.4) * 0.45 + 0.30 : 0.5;
  const candCodecs = Array.isArray(specs.codecs) ? specs.codecs : [];
  if (candCodecs.some(c => /LDAC|aptX\s*Lossless|aptX\s*Adaptive|SSC-UHQ|SSC\s*Hi-Fi/i.test(c))) {
    connScore += 0.20;
  }
  if (specs.multipoint === true) {
    connScore += featureSignals?.wants_multipoint ? 0.20 : 0.05;
  } else if (featureSignals?.wants_multipoint) {
    connScore *= 0.40;
  }
  const reqCodecs = featureSignals?.requested_codecs || [];
  if (reqCodecs.length > 0) {
    const matchesRequestedCodec = reqCodecs.every(rc => candCodecs.some(cc => new RegExp(rc, 'i').test(cc)));
    connScore = matchesRequestedCodec ? Math.min(1.0, connScore + 0.25) : connScore * 0.25;
  }
  if (featureSignals?.wants_open_ear) {
    const isOpenModel = /Open|오픈|AirPods\s*4/i.test(cand.model_name);
    connScore = isOpenModel ? Math.min(1.0, connScore + 0.25) : connScore * 0.50;
  }
  const latencyMs = Number(specs.latency_ms);
  if (usages.includes('gaming') && Number.isFinite(latencyMs) && latencyMs > 0) {
    const lowLatencyScore = clamp01((220 - latencyMs) / 170);
    connScore = 0.6 * clamp01(connScore) + 0.4 * lowLatencyScore;
  }
  metricScores.connectivity_codecs = clamp01(connScore);

  let batScore = cand.battery_hours != null && stats.maxBatteryHours > 0
    ? clamp01(cand.battery_hours / stats.maxBatteryHours)
    : null;
  if (featureSignals?.min_battery_hours && cand.battery_hours != null && batScore !== null) {
    if (cand.battery_hours < featureSignals.min_battery_hours) batScore *= 0.45;
  }
  const caseBatBonus = cand.case_battery_hours != null && cand.case_battery_hours >= 24 ? 0.05 : 0;
  const budsWaterRank = parseWaterResistanceRank(specs.water_resistance);
  const budsWaterRaw = typeof specs.water_resistance === 'string' ? specs.water_resistance.trim() : '';
  const waterBonus = budsWaterRank !== null
    ? (0.05 + 0.10 * clamp01((budsWaterRank - 40) / 46))
    : (budsWaterRaw && !/^(?:미지원|없음|불가|none|no|n\/a|-)$/i.test(budsWaterRaw) ? 0.08 : 0);
  const wirelessBonus = specs.wireless_charging === true ? 0.08 : 0;
  metricScores.battery_durability = batScore !== null ? clamp01(batScore * 0.72 + caseBatBonus + waterBonus + wirelessBonus) : null;

  metricScores.portability = cand.weight_g != null
    ? clamp01((7.5 - cand.weight_g) / 3.5)
    : null;
  if (cand.weight_g == null) {
    missingMetrics.push('weight_g');
    notes.push('유닛 단일 무게가 정형 수치로 등록되지 않아 무게 평가에서 제외했습니다.');
  }
}

function evaluateSpeakerMetrics({ cand, specs, featureSignals, stats, metricScores }) {
  let powerScore = cand.power_w != null && stats.maxPowerW > 0
    ? normalizeOutlierScale(cand.power_w, stats.maxPowerW)
    : null;
  if (featureSignals?.min_power_w && cand.power_w != null && powerScore !== null) {
    if (cand.power_w < featureSignals.min_power_w) powerScore *= 0.35;
    else powerScore = clamp01(powerScore + 0.12);
  }
  metricScores.power_output = powerScore;
  const btVer = parseFloat(specs.bluetooth_version || '5.0');
  let conn = Number.isFinite(btVer) ? clamp01(0.5 + (btVer - 5.0) * 0.8) : 0.7;
  const hasMultipairing = specs.multipairing === true ||
    (typeof specs.multipairing === 'string' && specs.multipairing.trim() !== '' && !/^(?:미지원|없음|불가|none|false|no|n\/a|-)$/i.test(specs.multipairing.trim()));
  if (hasMultipairing) {
    conn = clamp01(conn + (featureSignals?.wants_multipairing ? 0.25 : 0.08));
  } else if (featureSignals?.wants_multipairing) {
    conn *= 0.45;
  }
  metricScores.connectivity = clamp01(conn);
  let batScore = cand.battery_hours != null && stats.maxBatteryHours > 0
    ? normalizeOutlierScale(cand.battery_hours, stats.maxBatteryHours)
    : null;
  if (featureSignals?.min_battery_hours && cand.battery_hours != null && batScore !== null) {
    if (cand.battery_hours < featureSignals.min_battery_hours) batScore *= 0.40;
    else batScore = clamp01(batScore + 0.12);
  }
  const spkWaterRank = parseWaterResistanceRank(specs.water_resistance);
  const waterBonus = spkWaterRank !== null
    ? (0.05 + 0.17 * clamp01((spkWaterRank - 40) / 46))
    : (typeof specs.water_resistance === 'string' && /IP6[78]/i.test(specs.water_resistance) ? 0.2 : 0);
  metricScores.battery_durability = batScore !== null ? clamp01(batScore * 0.78 + waterBonus) : null;
  metricScores.portability = cand.weight_g != null ? clamp01((1500 - cand.weight_g) / 1200) : null;
}

const CATEGORY_METRIC_EVALUATORS = Object.freeze({
  tablet: evaluateTabletMetrics,
  laptop: evaluateLaptopMetrics,
  smartwatch: evaluateSmartwatchMetrics,
  earbuds: evaluateEarbudsMetrics,
  speaker: evaluateSpeakerMetrics
});

function evaluateCategoryCandidate(cand, priceKrw, profile, hard, soft, stats, purchaseReason = null, precomputed = null) {
  const common = profile?.common || {};
  const giftRequest = precomputed ? precomputed.giftRequest : isGiftQuery(purchaseReason);
  const spendingStyle = soft?.spending_intent || common.spending_style || 'balanced';
  const usages = rankingUsages(Array.isArray(hard.usages) && hard.usages.length ? hard.usages : (common.usages || []));
  const priorities = Array.isArray(soft.priorities) ? soft.priorities : [];
  const specs = cand.specifications || {};
  const opts = cand.options || {};

  const metricScores = {};
  const missingMetrics = [];
  const notes = [];

  metricScores.budget_fit = computeBudgetFitScore(priceKrw, hard, spendingStyle, stats.maxPrice, soft?.value_focus || null);

  const prefSignals = [];
  const hasExplicitBrandOrOs =
    (Array.isArray(soft.preferred_brands) && soft.preferred_brands.length > 0) ||
    (Array.isArray(hard.allowed_brands) && hard.allowed_brands.length > 0) ||
    (Array.isArray(hard.excluded_brands) && hard.excluded_brands.length > 0) ||
    Boolean(hard.required_os || soft.preferred_os);
  if (Array.isArray(soft.preferred_brands) && soft.preferred_brands.length > 0) {
    prefSignals.push(soft.preferred_brands.includes(cand.brand_lower) ? 1.0 : 0.15);
  } else if (!giftRequest && !hasExplicitBrandOrOs && cand.category !== 'speaker' && common.ecosystem === 'apple') {
    prefSignals.push(cand.brand_lower === 'apple' ? 1.0 : 0.15);
  } else if (!giftRequest && !hasExplicitBrandOrOs && cand.category !== 'speaker' && common.ecosystem === 'android') {
    prefSignals.push(cand.brand_lower === 'samsung' ? 1.0 : 0.25);
  }
  if (soft.preferred_os && (cand.category === 'laptop' || cand.category === 'tablet')) {
    const osFamily = inferLaptopOrTabletOsFamily(cand.category, cand, specs);
    if (osFamily) prefSignals.push(osFamily === soft.preferred_os ? 1.0 : 0.10);
  }
  const prefScore = prefSignals.length > 0
    ? prefSignals.reduce((a, b) => a + b, 0) / prefSignals.length
    : null;
  metricScores.feature_preference = prefScore;

  if (cand.category !== 'speaker' && isModelOlderThanYears(cand.released_on_kr || cand.released_on, 3)) {
    notes.push('출시된 지 3년 이상 경과한 모델이므로 제조사 OS·보안 업데이트 잔여 지원 기간을 확인해 주세요.');
  }

  const evaluator = CATEGORY_METRIC_EVALUATORS[cand.category];
  if (evaluator) {
    const baseSignals = precomputed
      ? precomputed.baseSignals
      : (purchaseReason ? extractCanonicalConstraints(purchaseReason, cand.category, 'purchase').featureSignals : null);
    const featureSignals = (baseSignals || Array.isArray(soft?.conceded_axes))
      ? {
          ...(baseSignals || {}),
          conceded_axes: [...new Set([...(baseSignals?.conceded_axes || []), ...(soft?.conceded_axes || [])])]
        }
      : null;
    const priorityMode = soft?.priority_mode === 'ranked' || soft?.priority_mode === 'equal' ? soft.priority_mode : 'auto';
    evaluator({ cand, specs, opts, common, hard, usages, priorities, priorityMode, featureSignals, giftRequest, stats, metricScores, missingMetrics, notes });
  }

  return {
    metric_scores: metricScores,
    missing_metrics: missingMetrics,
    insufficient_info: missingMetrics.length > 0,
    insufficient_info_notes: [...new Set(notes)],
    price_caution: cand.price?.warning || null
  };
}

function computeCategoryWeights(category, profile = {}, hard = {}, soft = {}, purchaseReason = null) {
  soft = withDeviceDefaults(profile, category, { hard, soft, purchase_reason: purchaseReason }).soft;
  const common = profile?.common || {};
  const usages = rankingUsages(Array.isArray(hard.usages) && hard.usages.length ? hard.usages : (common.usages || []));
  const priorities = Array.isArray(soft.priorities) ? soft.priorities : [];
  const giftRequest = isGiftQuery(purchaseReason);

  let weights;
  if (category === 'tablet') {
    weights = {
      budget_fit: 0.24,
      pen_productivity: 0.16,
      memory_storage: 0.20,
      display: 0.16,
      battery_portability: 0.16,
      feature_preference: 0.08
    };
    if (hard.require_pen || usages.includes('work') || usages.includes('coding') || usages.includes('camera')) {
      weights.pen_productivity += 0.12;
    }
    if (usages.includes('video') || usages.includes('camera')) weights.display += 0.10;
    if (usages.includes('gaming') || usages.includes('camera')) weights.memory_storage += 0.12;
  } else if (category === 'laptop') {
    weights = {
      budget_fit: 0.22,
      cpu_gpu: 0.20,
      memory_storage: 0.22,
      display: 0.12,
      battery_portability: 0.16,
      feature_preference: 0.08
    };
    if (usages.includes('coding') || usages.includes('work')) {
      weights.memory_storage += 0.10;
      weights.battery_portability += 0.06;
    }
    if (usages.includes('gaming') || usages.includes('camera')) {
      weights.cpu_gpu += 0.16;
      weights.display += 0.08;
    }
    if (usages.includes('camera')) {
      weights.memory_storage += 0.06;
    }
  } else if (category === 'smartwatch') {
    weights = {
      budget_fit: 0.24,
      os_compatibility: 0.20,
      gps_sensors: 0.20,
      battery: 0.14,
      size_portability: 0.14,
      feature_preference: 0.08
    };
  } else if (category === 'earbuds') {
    weights = {
      budget_fit: 0.24,
      anc: 0.24,
      connectivity_codecs: 0.18,
      battery_durability: 0.18,
      portability: 0.08,
      feature_preference: 0.08
    };
    if (hard.require_anc) weights.anc += 0.10;
  } else {
    weights = {
      budget_fit: 0.25,
      power_output: 0.22,
      connectivity: 0.15,
      battery_durability: 0.20,
      portability: 0.10,
      feature_preference: 0.08
    };
  }

  const effectiveStyle = soft.spending_intent || common.spending_style || 'balanced';
  const wantsPortability = priorities.includes('portability') || common.mobility === 'high';

  // Value focus adjustments (가성비 성능·카메라 집중 요청 반영)
  if (soft.value_focus === 'performance' && effectiveStyle !== 'budget_saver' && effectiveStyle !== 'premium') {
    weights.budget_fit += 0.14;
    if (weights.cpu_gpu !== undefined) weights.cpu_gpu += 0.12;
    if (weights.memory_storage !== undefined) weights.memory_storage += 0.10;
    if (weights.power_output !== undefined) weights.power_output += 0.10;
    if (weights.connectivity_codecs !== undefined) weights.connectivity_codecs += 0.08;
  } else if (soft.value_focus === 'camera' && effectiveStyle !== 'budget_saver' && effectiveStyle !== 'premium') {
    weights.budget_fit += 0.14;
    if (weights.display !== undefined) weights.display += 0.08;
    if (weights.memory_storage !== undefined) weights.memory_storage += 0.08;
  }

  if (effectiveStyle === 'budget_saver' && !soft.value_focus) weights.budget_fit += 1.50;
  else if (effectiveStyle === 'value') weights.budget_fit += 0.14;
  else if (effectiveStyle === 'premium' && !soft.value_focus) {
    weights.budget_fit = 0.04;
    if (weights.memory_storage !== undefined) weights.memory_storage += 0.14;
    if (weights.cpu_gpu !== undefined) weights.cpu_gpu += 0.14;
    if (weights.display !== undefined) weights.display += 0.08;
    if (weights.anc !== undefined) weights.anc += 0.12;
    if (weights.connectivity_codecs !== undefined) weights.connectivity_codecs += 0.12;
    if (weights.power_output !== undefined) weights.power_output += 0.14;
    if (weights.gps_sensors !== undefined) weights.gps_sensors += 0.12;
    if (weights.battery !== undefined) weights.battery += 0.08;
    if (!wantsPortability && weights.battery_portability !== undefined) {
      weights.battery_portability = Math.max(0.06, weights.battery_portability - 0.08);
    }
  }

  // 우선순위 순서별 차등 가중치 (SSOT priority_mode policy)
  const prioPolicy = resolvePriorityPolicy(soft.priority_mode);
  priorities.forEach((prio, idx) => {
    const mult = prioPolicy.catalogScale[idx] ?? prioPolicy.catalogDefaultScale;
    if (prio === 'portability') {
      if (weights.battery_portability !== undefined) weights.battery_portability += 0.14 * mult;
      if (weights.size_portability !== undefined) weights.size_portability += 0.14 * mult;
      if (weights.portability !== undefined) weights.portability += 0.14 * mult;
    } else if (prio === 'battery') {
      if (weights.battery_portability !== undefined) weights.battery_portability += 0.12 * mult;
      if (weights.battery !== undefined) weights.battery += 0.14 * mult;
      if (weights.battery_durability !== undefined) weights.battery_durability += 0.14 * mult;
    } else if (prio === 'performance') {
      if (weights.memory_storage !== undefined) weights.memory_storage += 0.12 * mult;
      if (weights.cpu_gpu !== undefined) weights.cpu_gpu += 0.12 * mult;
      if (weights.connectivity_codecs !== undefined) weights.connectivity_codecs += 0.14 * mult;
      if (weights.power_output !== undefined) weights.power_output += 0.16 * mult;
    } else if (prio === 'display' && weights.display !== undefined) {
      weights.display += 0.12 * mult;
    } else if (prio === 'camera') {
      if (weights.display !== undefined) weights.display += 0.06 * mult;
      if (weights.memory_storage !== undefined) weights.memory_storage += 0.06 * mult;
    }
  });
  if (common.mobility === 'high' && !priorities.includes('portability')) {
    if (weights.battery_portability !== undefined) weights.battery_portability += 0.10;
    if (weights.size_portability !== undefined) weights.size_portability += 0.10;
    if (weights.portability !== undefined) weights.portability += 0.10;
  }

  // 선호 브랜드·OS·생태계가 없으면 feature_preference 가중치를 0으로 비워 스펙 변별력 희석 방지
  const hasBrandPref = Array.isArray(soft.preferred_brands) && soft.preferred_brands.length > 0;
  const hasOsPref = Boolean(soft.preferred_os && (category === 'laptop' || category === 'tablet'));
  const hasEcoPref = !giftRequest && category !== 'speaker' && (common.ecosystem === 'apple' || common.ecosystem === 'android');
  if (!hasBrandPref && !hasOsPref && !hasEcoPref) {
    weights.feature_preference = 0;
  } else {
    weights.feature_preference += 0.24;
  }

  // 양보절·무관심 축 억제 ("무거워도 상관없어", "배터리 안 중요", "비싸도 괜찮아")
  const conceded = purchaseReason ? detectConcededAxes(purchaseReason) : new Set();
  if (Array.isArray(soft.conceded_axes)) {
    for (const ax of soft.conceded_axes) conceded.add(ax);
  }
  if (conceded.has('portability') && !priorities.includes('portability')) {
    if (weights.portability !== undefined) weights.portability = Math.min(weights.portability, 0.02);
    if (weights.size_portability !== undefined) weights.size_portability = Math.min(weights.size_portability, 0.02);
    if (weights.battery_portability !== undefined && !priorities.includes('battery')) {
      weights.battery_portability = Math.min(weights.battery_portability, 0.06);
    }
  }
  if (conceded.has('battery') && !priorities.includes('battery')) {
    if (weights.battery !== undefined) weights.battery = Math.min(weights.battery, 0.02);
    if (weights.battery_durability !== undefined) weights.battery_durability = Math.min(weights.battery_durability, 0.03);
  }
  if (conceded.has('display') && !priorities.includes('display') && weights.display !== undefined) {
    weights.display = Math.min(weights.display, 0.02);
  }
  if (conceded.has('performance') && !priorities.includes('performance')) {
    if (weights.cpu_gpu !== undefined) weights.cpu_gpu *= 0.4;
    if (weights.power_output !== undefined) weights.power_output *= 0.4;
  }
  if (conceded.has('price') && effectiveStyle !== 'budget_saver') {
    weights.budget_fit = Math.min(weights.budget_fit, 0.03);
  }

  return normalizeWeights(applySavedPriorityWeights(weights, profile, category, { hard, soft, purchase_reason: purchaseReason }));
}

function resolveCatalogCriticalMetrics(category, priorities = []) {
  if (!Array.isArray(priorities) || priorities.length < 2) return [];
  const maps = {
    tablet: { battery: 'battery_portability', portability: 'battery_portability', display: 'display', performance: 'memory_storage' },
    laptop: { battery: 'battery_portability', portability: 'battery_portability', display: 'display', performance: 'cpu_gpu' },
    smartwatch: { battery: 'battery', portability: 'size_portability', display: 'size_portability', performance: 'gps_sensors' },
    earbuds: { battery: 'battery_durability', portability: 'portability', performance: 'connectivity_codecs' },
    speaker: { battery: 'battery_durability', portability: 'portability', performance: 'power_output' }
  };
  const m = maps[category] || {};
  return [...new Set(priorities.map(p => m[p]).filter(Boolean))];
}

function computeWeightedScore(metricScores, weights, criticalMetrics = [], priorityMode = 'auto') {
  const { weakestLinkThreshold, weakestLinkMaxPenalty } = resolvePriorityPolicy(priorityMode);
  return computeWeightedScoreBase(metricScores, weights, {
    coverageFloor: 0.78,
    criticalMetrics,
    weakestLinkThreshold,
    weakestLinkMaxPenalty
  });
}

function rankCatalogCandidates({
  category,
  candidates = [],
  profile = {},
  purchaseConditions = {},
  hard: directHard,
  soft: directSoft,
  performanceMeasurements = [],
  gameRequirements = []
}) {
  const hard = directHard || purchaseConditions?.hard || {};
  const preferenceConditions = withDeviceDefaults(profile, category, { ...purchaseConditions, hard, soft: directSoft || purchaseConditions?.soft || {} });
  const soft = preferenceConditions.soft;
  const activeGameReqs = Array.isArray(gameRequirements) ? gameRequirements : [];
  const desiredGameTier = soft.game_tier || 'recommended';
  const weights = computeCategoryWeights(category, profile, hard, soft, purchaseConditions?.purchase_reason || null);
  const eligibleEntries = [];
  const excludedCandidates = [];

  for (const cand of candidates) {
    const check = checkHardEligibility(cand, hard);
    if (!check.eligible) {
      excludedCandidates.push({
        sku_id: String(cand.sku_id),
        model_id: String(cand.model_id),
        model_name: cand.model_name,
        reason: check.reason
      });
      continue;
    }
    const gameEval = activeGameReqs.length
      ? gameReqService.evaluateDeviceForGames(cand, category, activeGameReqs, desiredGameTier)
      : null;
    if (gameEval?.has_unsupported_platform) {
      excludedCandidates.push({
        sku_id: String(cand.sku_id),
        model_id: String(cand.model_id),
        model_name: cand.model_name,
        reason: 'GAME_PLATFORM_UNSUPPORTED'
      });
      continue;
    }
    const eligibleReasons = buildEligibleReasonsForCatalog(cand, hard, soft);
    eligibleEntries.push({
      cand: {
        ...cand,
        eligible_reasons: eligibleReasons,
        ...(gameEval?.results?.length ? { game_compatibility: gameEval.results } : {})
      },
      priceKrw: check.priceKrw,
      gameEval
    });
  }

  const policyVersion = POLICY_VERSIONS[category] || 'catalog-ranker-v1';
  const filterDiagnostics = summarizeExclusionDiagnostics(excludedCandidates, candidates.length, eligibleEntries.length);

  if (eligibleEntries.length === 0) {
    return {
      policy_version: policyVersion,
      status: 'no_match',
      ranked_candidates: [],
      top_candidates: [],
      public_ranking: [],
      excluded_candidates: excludedCandidates,
      filter_diagnostics: filterDiagnostics,
      _internal_weights: weights
    };
  }

  const stats = {
    maxPrice: Math.max(...eligibleEntries.map(e => e.priceKrw)),
    maxBatteryMah: Math.max(0, ...eligibleEntries.map(e => e.cand.battery_mah || 0)),
    maxBatteryWh: Math.max(0, ...eligibleEntries.map(e => e.cand.battery_wh || 0)),
    maxBatteryHours: Math.max(0, ...eligibleEntries.map(e => e.cand.battery_hours || 0)),
    maxPowerW: Math.max(0, ...eligibleEntries.map(e => e.cand.power_w || 0))
  };

  const products = eligibleEntries.map(e => e.cand);
  const perfMetrics = (category === 'laptop' || category === 'tablet')
    ? ['cpu', 'cpu_single', 'cpu_multi', 'gpu', 'sustained']
    : [];
  const perfScores = catalogPerformance.comparableScores(performanceMeasurements, products, perfMetrics);
  const batteryRuntimeScores = catalogPerformance.comparableScores(performanceMeasurements, products, ['battery_runtime']);
  const ancMeasuredScores = category === 'earbuds'
    ? catalogPerformance.comparableScores(performanceMeasurements, products, ['anc_attenuation'])
    : new Map();
  const partialPerfAdj = perfScores.size
    ? new Map()
    : catalogPerformance.partialScoreAdjustments(performanceMeasurements, products, perfMetrics);
  const partialBatteryAdj = batteryRuntimeScores.size
    ? new Map()
    : catalogPerformance.partialScoreAdjustments(performanceMeasurements, products, ['battery_runtime']);

  const hasGameFit = eligibleEntries.some(e => e.gameEval && e.gameEval.game_fit_score !== null);
  if (hasGameFit) {
    for (const k of Object.keys(weights)) weights[k] *= 0.76;
    weights.game_fit = 0.24;
  }

  const criticalMetrics = resolveCatalogCriticalMetrics(category, soft.priorities);
  const purchaseReason = purchaseConditions?.purchase_reason || null;
  const precomputedReasonCtx = {
    giftRequest: isGiftQuery(purchaseReason),
    baseSignals: purchaseReason ? extractCanonicalConstraints(purchaseReason, category, 'purchase').featureSignals : null
  };
  const scored = eligibleEntries.map(({ cand, priceKrw, gameEval }) => {
    const ev = evaluateCategoryCandidate(cand, priceKrw, profile, hard, soft, stats, purchaseReason, precomputedReasonCtx);
    const skuKey = String(cand.sku_id);

    if (gameEval) {
      if (gameEval.game_fit_score !== null) {
        ev.metric_scores.game_fit = gameEval.game_fit_score;
      }
      for (const note of gameEval.cautions) {
        if (!ev.insufficient_info_notes.includes(note)) ev.insufficient_info_notes.push(note);
      }
    }

    if (perfScores.has(skuKey)) {
      const measuredPerf = perfScores.get(skuKey);
      if (category === 'laptop' && ev.metric_scores.cpu_gpu != null) {
        ev.metric_scores.cpu_gpu = clamp01(0.35 * ev.metric_scores.cpu_gpu + 0.65 * measuredPerf);
        ev.insufficient_info_notes = ev.insufficient_info_notes.filter(n => !n.startsWith('CPU·GPU 명칭으로'));
        ev.insufficient_info_notes.push('동일 기준의 검증된 CPU·GPU 실측 성능 지표를 반영했습니다.');
      } else if (category === 'tablet') {
        ev.metric_scores.memory_storage = ev.metric_scores.memory_storage != null
          ? clamp01(0.5 * ev.metric_scores.memory_storage + 0.5 * measuredPerf)
          : clamp01(measuredPerf);
        ev.insufficient_info_notes = ev.insufficient_info_notes.filter(n => !n.startsWith('칩셋 이름만으로'));
        ev.insufficient_info_notes.push('동일 기준의 검증된 칩셋·GPU 실측 성능 지표를 반영했습니다.');
      }
    } else if (partialPerfAdj.has(skuKey)) {
      ev.insufficient_info_notes.push('같은 시험으로 비교할 수 있는 일부 제품의 CPU·GPU 성능 자료를 제한적으로 반영했습니다.');
    }

    if (batteryRuntimeScores.has(skuKey)) {
      const measuredBat = clamp01(batteryRuntimeScores.get(skuKey));
      if (category === 'laptop' || category === 'tablet') {
        ev.metric_scores.battery_portability = ev.metric_scores.battery_portability != null
          ? clamp01(0.5 * ev.metric_scores.battery_portability + 0.5 * measuredBat)
          : measuredBat;
      } else if (category === 'smartwatch') {
        ev.metric_scores.battery = ev.metric_scores.battery != null
          ? clamp01(0.5 * ev.metric_scores.battery + 0.5 * measuredBat)
          : measuredBat;
        ev.insufficient_info_notes = ev.insufficient_info_notes.filter(n => !n.startsWith('제조사 공식 사양에 배터리 용량(mAh)이'));
        ev.insufficient_info_notes.push('동일 기준의 검증된 실측 배터리 사용 시간을 반영했습니다.');
      } else if (category === 'earbuds' || category === 'speaker') {
        ev.metric_scores.battery_durability = ev.metric_scores.battery_durability != null
          ? clamp01(0.5 * ev.metric_scores.battery_durability + 0.5 * measuredBat)
          : measuredBat;
      }
    }

    if (ancMeasuredScores.has(skuKey) && ev.metric_scores.anc != null) {
      ev.metric_scores.anc = clamp01(0.5 * ev.metric_scores.anc + 0.5 * ancMeasuredScores.get(skuKey));
    }

    const perfWeight = weights.cpu_gpu ?? weights.memory_storage ?? 0;
    const batWeight = weights.battery_portability ?? weights.battery ?? weights.battery_durability ?? 0;
    const rawDelta = (partialPerfAdj.get(skuKey) ?? 0) * perfWeight * 0.5 +
      (partialBatteryAdj.get(skuKey) ?? 0) * batWeight * 0.5;
    const correction = Math.max(-0.025, Math.min(0.025, rawDelta));
    const internalScore = clamp01(computeWeightedScore(ev.metric_scores, weights, criticalMetrics, soft.priority_mode || 'auto') + correction + preferenceMatchDelta(profile, category, cand, hard, soft, purchaseConditions.purchase_reason));
    return {
      candidate: cand,
      effective_price_krw: priceKrw,
      price_source: cand.price?.price_source || 'danawa_reference',
      released_on: cand.released_on,
      missing_metrics: ev.missing_metrics,
      insufficient_info: ev.insufficient_info,
      insufficient_info_notes: [...new Set(ev.insufficient_info_notes)],
      price_caution: ev.price_caution,
      _internal_metric_scores: ev.metric_scores,
      _internal_score: internalScore
    };
  });

  scored.sort((a, b) => {
    if (b._internal_score !== a._internal_score) return b._internal_score - a._internal_score;
    if (a.effective_price_krw !== b.effective_price_krw) return a.effective_price_krw - b.effective_price_krw;
    const relA = a.released_on || '';
    const relB = b.released_on || '';
    if (relA !== relB) return relB.localeCompare(relA);
    return Number(a.candidate.sku_id) - Number(b.candidate.sku_id);
  });

  const ranked = scored.map((entry, idx) => ({ ...entry, rank: idx + 1 }));

  // Deduplicate by model_id so at most 1 best SKU per model enters the Selector stage
  const seenModels = new Set();
  const dedupedModels = [];
  for (const entry of ranked) {
    const modelKey = `${entry.candidate.model_id}:${entry.candidate.model_number}`;
    if (seenModels.has(modelKey)) continue;
    seenModels.add(modelKey);
    dedupedModels.push(entry);
  }
  const preferredBrands = !preferenceConditions._devicePreferenceDefaults?.brands && Array.isArray(soft.preferred_brands) ? soft.preferred_brands.map(b => String(b).toLowerCase()) : [];
  const preferredPool = preferredBrands.length > 0
    ? dedupedModels.filter(entry => preferredBrands.includes(String(entry.candidate.brand_lower || entry.candidate.brand || '').toLowerCase()))
    : [];
  const selectionPool = preferredPool.length > 0 ? preferredPool : dedupedModels;
  const singleBrandLocked = (Array.isArray(hard.allowed_brands) && hard.allowed_brands.length === 1) ||
    (preferredBrands.length === 1 && preferredPool.length > 0);
  const top = selectDiverseTopCandidates(selectionPool, MAX_RECOMMENDED_ITEMS, { singleBrandLocked });
  top.forEach((entry, idx) => { entry.rank = idx + 1; });

  const publicRanking = top.map(entry => ({
    variant_id: String(entry.candidate.sku_id),
    sku_id: String(entry.candidate.sku_id),
    model_id: String(entry.candidate.model_id),
    rank: entry.rank,
    effective_price_krw: entry.effective_price_krw,
    price_source: entry.price_source,
    insufficient_info: entry.insufficient_info,
    insufficient_info_notes: entry.insufficient_info_notes,
    price_caution: entry.price_caution
  }));

  return {
    policy_version: policyVersion,
    status: 'recommend',
    ranked_candidates: ranked,
    top_candidates: top,
    public_ranking: publicRanking,
    excluded_candidates: excludedCandidates,
    filter_diagnostics: filterDiagnostics,
    _internal_weights: weights
  };
}

module.exports = {
  COMMON_CATEGORIES,
  ALL_CATEGORIES,
  COMMON_BRANDS,
  POLICY_VERSIONS,
  ALLOWED_CATALOG_REASON_CODES,
  ALLOWED_CATALOG_EVIDENCE_FIELDS,
  detectCategoryFromText,
  inferSmartwatchCompatibleOs,
  validateCatalogRecommendationInput,
  fetchPublicCatalogCandidates,
  computeCategoryWeights,
  checkHardEligibility,
  buildEligibleReasonsForCatalog,
  renderCatalogReasonDescription,
  rankCatalogCandidates,
  buildCatalogEvidenceForCandidate,
  buildCatalogFallbackRecommendationOutput,
  validateCatalogRecommendationOutput,
  buildCatalogRelaxationQuestions,
  attachColorOptionsToCatalogItems
};
