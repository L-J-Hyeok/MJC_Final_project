'use strict';

const ranker = require('./recommendation-ranker');
const catalogEngine = require('./catalog-recommendation-engine');
const { normalizeNaturalLanguage } = require('./nl-normalizer');
const {
  EXPLICIT_UNLIMITED_BUDGET_REGEX,
  BRAND_PATTERNS,
  parseBudgetRangeKrw,
  parseKoreanBudgetKrw,
  parseRamGb,
  parseStorageGb,
  parseMaxWeightG,
  parseMinRefreshHz,
  detectNegations,
  detectUnsupportedRequirements,
  detectLogicalConflicts,
  detectSpendingIntent,
  detectImplicitPersonaScenarios,
  extractOrderedPriorities,
  extractTargetGames,
  extractCanonicalConstraints
} = require('./nl-parser');
function mockAnalyzeCatalogPurchase({ category, text }) {
  const t = normalizeNaturalLanguage(text).normalizedText;
  const questions = [];
  const uncertainties = [];
  const neg = detectNegations(t);

  const usages = [];
  const casualGamingOnly = /(?:게임|게이밍).{0,16}(?:가끔|조금|살짝|가벼운\s*수준)|가벼운\s*게임.{0,12}(?:가끔|조금|정도)/.test(t) &&
    !/고사양|원신|배그|배틀그라운드|붕괴|사이버펑크|스팀\s*게임/i.test(t) &&
    /(?:주로|위주|메인|대부분)/.test(t);
  if (!neg.negatedUsages.has('video') && /유튜브|영상|넷플릭스|동영상|OTT|영화|음악|오디오|감상|청취/i.test(t)) usages.push('video');
  if (!neg.negatedUsages.has('coding') && /코딩|개발|프로그래밍/i.test(t)) usages.push('coding');
  if (!neg.negatedUsages.has('gaming') && !casualGamingOnly && /게임|게이밍|고사양|겜(?:폰|용|트북|노트북|태블릿)/i.test(t)) usages.push('gaming');
  if (!neg.negatedUsages.has('camera') && /카메라|사진|촬영|드로잉|일러스트|디자인|영상\s*편집/i.test(t)) usages.push('camera');
  if (!neg.negatedUsages.has('work') && /업무|회사|문서|직장|강의|공부|학습|과제|인강|사무|필기|노트/i.test(t)) usages.push('work');
  if (!neg.negatedUsages.has('communication') && /카톡|연락|통화|메신저|소통|운동|러닝|헬스|산책|캠핑|아웃도어|야외/i.test(t)) usages.push('communication');

  const allowed_brands = [];
  const preferred_brands = [];
  for (const bp of BRAND_PATTERNS) {
    if (neg.negatedBrands.has(bp.brand)) continue;
    if (bp.strict.test(t)) {
      allowed_brands.push(bp.brand);
    } else if (bp.soft.test(t)) {
      preferred_brands.push(bp.brand);
    }
  }
  if (allowed_brands.length > 0) {
    preferred_brands.length = 0;
  }

  let required_os = null;
  let preferred_os = null;
  let compatible_os = null;
  if (category === 'smartwatch') {
    if (!neg.negatedOs.has('ios') && !neg.negatedBrands.has('apple') && /아이폰|iOS|아이오에스|애플\s*(?:폰|생태계)/i.test(t)) compatible_os = 'ios';
    else if (!neg.negatedOs.has('android') && !neg.negatedBrands.has('samsung') && /갤럭시\s*(?:[SZA]\d*|폰|스마트폰|쓰|사용|유저)|안드로이드|\bandroid\b/i.test(t)) compatible_os = 'android';
  } else if (category === 'laptop') {
    if (neg.negatedOs.has('windows') && !neg.negatedOs.has('macos')) required_os = 'macos';
    else if (neg.negatedOs.has('macos') && !neg.negatedOs.has('windows')) required_os = 'windows';
    else if (!neg.negatedOs.has('macos') && /macOS만|맥OS만|무조건\s*맥OS/i.test(t)) required_os = 'macos';
    else if (!neg.negatedOs.has('windows') && /윈도우만|Windows만|무조건\s*윈도우/i.test(t)) required_os = 'windows';
    else if (!neg.negatedOs.has('macos') && /macOS|맥OS/i.test(t)) preferred_os = 'macos';
    else if (!neg.negatedOs.has('windows') && /윈도우|Windows|한컴|한글\s*파일|\.hwp|관공서|정부\s*사이트|공인인증|엑셀\s*매크로|매크로\s*작업|솔리드웍스/i.test(t)) preferred_os = 'windows';
  } else if (category === 'tablet') {
    if (neg.negatedOs.has('android') && !neg.negatedOs.has('ios')) required_os = 'ios';
    else if (neg.negatedOs.has('ios') && !neg.negatedOs.has('android')) required_os = 'android';
    else if (!neg.negatedOs.has('ios') && /iPadOS만|iOS만|무조건\s*아이패드OS|프로크리에이트|애플\s*펜슬/i.test(t)) required_os = 'ios';
    else if (!neg.negatedOs.has('android') && /안드로이드만|무조건\s*안드로이드|삼성노트|S펜/i.test(t)) required_os = 'android';
  }

  const priorities = extractOrderedPriorities(t, category, neg).slice(0, 5);

  for (const u of (extractCanonicalConstraints(t, category, 'purchase').hard.usages || [])) {
    if (!usages.includes(u) && ['music', 'study', 'fitness', 'creative'].includes(u)) usages.push(u);
  }
  const implicit = detectImplicitPersonaScenarios(t, category, neg);
  for (const u of implicit.inferredUsages) {
    if (!usages.includes(u)) usages.push(u);
  }
  if (!usages.length) {
    for (const u of implicit.fallbackUsages) {
      if (!usages.includes(u)) usages.push(u);
    }
  }
  for (const p of implicit.inferredPriorities) {
    if (!priorities.includes(p) && priorities.length < 3) priorities.push(p);
  }

  const min_ram_gb = parseRamGb(t);
  const min_storage_gb = parseStorageGb(t);
  const max_weight_g = parseMaxWeightG(t);
  const min_refresh_hz = parseMinRefreshHz(t);

  const require_pen = category === 'tablet' && (implicit.inferredFlags.require_pen || /펜\s*지원|펜\s*필수|필기.*펜|S펜|애플\s*펜슬|스타일러스/i.test(t)) ? true : null;
  const require_keyboard = category === 'tablet' && /키보드\s*지원\s*필수|전용\s*키보드\s*필수/i.test(t) ? true : null;
  const negAdv = String.raw`(?:(?:절대|진짜|정말|완전|아예|전혀)\s+)?`;
  const negAnc = new RegExp(String.raw`(?:노이즈\s*캔슬링|노캔|\bANC\b)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:없어도|필요\s*없|안\s*(?:돼|되)|상관\s*없|말고|제외)`, 'i').test(t);
  const negWater = new RegExp(String.raw`(?:방수|방진)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:안\s*(?:돼|되)|없어도|필요\s*없|상관\s*없|말고|제외)`, 'i').test(t);
  const negCellular = new RegExp(String.raw`(?:셀룰러|\bLTE\b)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:없어도|필요\s*없|안\s*(?:돼|되|써|쓰)|상관\s*없|말고|제외)`, 'i').test(t);
  const negDgpu = new RegExp(String.raw`(?:외장\s*그래픽|외장\s*GPU|\bRTX\b)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:없어도|필요\s*없|안\s*(?:돼|되|써|쓰)|상관\s*없|말고|제외)`, 'i').test(t);
  const require_anc = !negAnc && category === 'earbuds' && (implicit.inferredFlags.require_anc || /노이즈\s*캔슬링|노캔|ANC/i.test(t)) ? true : null;
  const require_cellular = !negCellular && (category === 'tablet' || category === 'smartwatch') && /셀룰러|LTE|5G\s*개통|단독\s*개통/i.test(t) ? true : null;
  const require_water_resistance = !negWater && ['smartwatch', 'earbuds', 'speaker'].includes(category) && (implicit.inferredFlags.require_water_resistance || /방수|방진|IP[0-9X]{2}|수영|우천/i.test(t)) ? true : null;
  const require_gps = category === 'smartwatch' && (implicit.inferredFlags.require_gps || /GPS\s*필수|단독\s*GPS/i.test(t)) ? true : null;
  const require_discrete_gpu = !negDgpu && category === 'laptop' && /외장\s*그래픽|외장\s*GPU|RTX|지포스|Radeon\s*RX|라데온\s*RX/i.test(t) ? true : null;
  if (category === 'earbuds' && /오픈형|커널형|인이어|귀\s*(?:안\s*아픈|아픈|답답)/i.test(t)) {
    uncertainties.push('착용 형태(오픈형 vs 커널형 인이어)는 정형 사양 필터에 포함되지 않으므로 추천 결과에서 상세 구성을 확인해 주세요.');
  }
  if (category === 'laptop' && required_os === 'macos' && /한컴|한글\s*파일|\.hwp|관공서|정부\s*사이트|엑셀\s*매크로|솔리드웍스/i.test(t)) {
    questions.push('한컴오피스(한글)·관공서·전용 Windows 프로그램 호환이 필요하다면 macOS 대신 Windows 노트북으로 변경할까요?');
  }
  const budgetRange = parseBudgetRangeKrw(t);
  const budget_max_krw = budgetRange.maxKrw;
  const budget_min_krw = budgetRange.minKrw;

  const hard = {};
  if (budget_min_krw !== null) hard.budget_min_krw = budget_min_krw;
  if (budget_max_krw !== null) hard.budget_max_krw = budget_max_krw;
  if (usages.length) hard.usages = usages;
  if (allowed_brands.length) hard.allowed_brands = allowed_brands;
  const excluded_brands = [...neg.negatedBrands].filter(b => catalogEngine.COMMON_BRANDS.includes(b) && !allowed_brands.includes(b));
  if (excluded_brands.length) hard.excluded_brands = excluded_brands;
  if (required_os) hard.required_os = required_os;
  if (compatible_os) hard.compatible_os = compatible_os;
  if (min_storage_gb !== null) hard.min_storage_gb = min_storage_gb;
  if (min_ram_gb !== null) hard.min_ram_gb = min_ram_gb;
  if (max_weight_g !== null) hard.max_weight_g = max_weight_g;
  if (min_refresh_hz !== null) hard.min_refresh_hz = min_refresh_hz;
  if (require_pen !== null) hard.require_pen = require_pen;
  if (require_keyboard !== null) hard.require_keyboard = require_keyboard;
  if (require_anc !== null) hard.require_anc = require_anc;
  if (require_cellular !== null) hard.require_cellular = require_cellular;
  if (require_water_resistance !== null) hard.require_water_resistance = require_water_resistance;
  if (require_gps !== null) hard.require_gps = require_gps;
  if (require_discrete_gpu !== null) hard.require_discrete_gpu = require_discrete_gpu;

  const unsupported_reqs = detectUnsupportedRequirements(t, category);
  if (unsupported_reqs.length) hard.unsupported_requirements = unsupported_reqs;

  const soft = {};
  if (preferred_brands.length) soft.preferred_brands = preferred_brands;
  if (priorities.length) soft.priorities = priorities;
  if (preferred_os) soft.preferred_os = preferred_os;
  if (!neg.negatedUsages.has('gaming')) {
    const gameIntent = extractTargetGames(t, category);
    if (gameIntent.target_games.length) {
      soft.target_games = gameIntent.target_games;
      if (gameIntent.game_tier) soft.game_tier = gameIntent.game_tier;
    }
  }

  const { conflictUncertainties, conflictQuestions } = detectLogicalConflicts({ category, hard, soft });
  uncertainties.push(...conflictUncertainties);
  questions.push(...conflictQuestions);

  const spendingIntent = detectSpendingIntent(t);
  if (spendingIntent) {
    soft.spending_intent = spendingIntent;
    if (spendingIntent === 'premium' && !priorities.length) {
      soft.priorities = ['performance', 'display'];
    }
  }

  const spending_style = !spendingIntent && /가성비|저렴|실속|아끼/i.test(t) ? 'value' : null;
  const wantsCamera = !neg.negatedUsages.has('camera') && (usages.includes('camera') || /카메라|사진|촬영/i.test(t));
  const wantsPerformance = !neg.negatedUsages.has('gaming') && (usages.includes('gaming') || /성능|게임|게이밍|고사양/i.test(t));
  const cameraFocus = !neg.negatedUsages.has('camera') && /(?:카메라|사진|촬영)(?:.{0,15})(?:가성비|우선|좋[은고]|잘\s*(?:찍|나오))/i.test(t);
  const performanceFocus = !neg.negatedUsages.has('gaming') && /(?:성능|게임|게이밍)(?:.{0,15})(?:가성비|우선|좋[은고]|잘\s*(?:돌|되))/i.test(t);
  if (!spendingIntent) {
    if (wantsCamera && !wantsPerformance && (cameraFocus || spending_style === 'value')) soft.value_focus = 'camera';
    if (wantsPerformance && !wantsCamera && (performanceFocus || spending_style === 'value')) soft.value_focus = 'performance';
    if (wantsCamera && wantsPerformance && (cameraFocus || performanceFocus || spending_style === 'value') && !soft.value_focus) {
      questions.push('이번에는 성능과 카메라 중 어느 쪽의 가성비를 우선할까요?');
    }
  }

  if (budget_max_krw === null && !/(?:가격|예산)(?:은|이|에)?\s*(?:상관\s*없|관계\s*없|제한(?:이|은)?\s*없|무제한)/.test(t)) {
    questions.push('이번 구매의 최대 예산(원)을 확인해 주세요.');
  }
  if (!usages.length) questions.push('주요 사용 목적을 확인해 주세요.');

  return {
    output: {
      draft: { category, hard, soft },
      questions,
      uncertainties
    },
    model_name: 'mock-ai-v1',
    usage: { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 }
  };
}

function mockAnalyze({ purpose, text, category = null, existingProfile, upgrade = false }) {
  const t = normalizeNaturalLanguage(text).normalizedText;
  if (purpose === 'purchase') {
    const detectedCategory = (category && ['smartphone', ...catalogEngine.COMMON_CATEGORIES].includes(category))
      ? category
      : catalogEngine.detectCategoryFromText(t);
    if (catalogEngine.COMMON_CATEGORIES.includes(detectedCategory)) {
      return mockAnalyzeCatalogPurchase({ category: detectedCategory, text: t });
    }
  }
  const questions = [];
  const uncertainties = [];
  const neg = detectNegations(t);

  const usages = [];
  const casualGamingOnly = /(?:게임|게이밍).{0,16}(?:가끔|조금|살짝|가벼운\s*수준)|가벼운\s*게임.{0,12}(?:가끔|조금|정도)/.test(t) &&
    !/고사양|원신|배그|배틀그라운드|붕괴|사이버펑크|스팀\s*게임/i.test(t) &&
    /(?:주로|위주|메인|대부분)/.test(t);
  if (!neg.negatedUsages.has('video') && /유튜브|영상|넷플릭스|동영상|OTT/i.test(t)) usages.push('video');
  if (!neg.negatedUsages.has('coding') && /코딩|개발|프로그래밍/i.test(t)) usages.push('coding');
  if (!neg.negatedUsages.has('gaming') && !casualGamingOnly && /게임|게이밍|고사양|겜(?:폰|용|트북|노트북|태블릿)/i.test(t)) usages.push('gaming');
  if (!neg.negatedUsages.has('camera') && /카메라|사진|촬영/i.test(t)) usages.push('camera');
  if (!neg.negatedUsages.has('work') && /업무|회사|문서|직장/i.test(t)) usages.push('work');
  if (!neg.negatedUsages.has('communication') && /카톡|연락|통화|메신저|소통/i.test(t)) usages.push('communication');

  let spending_style = null;
  if (/가성비|저렴|실속|아끼/i.test(t)) spending_style = 'value';
  else if (/프리미엄|최고급|플래그십|성능 위주/i.test(t)) spending_style = 'premium';
  else if (/균형|적당|무난|밸런스/i.test(t)) spending_style = 'balanced';

  let mobility = null;
  if (neg.dislikesHeavy || /이동이 많|야외|밖에서|가벼운|휴대/i.test(t)) mobility = 'high';
  else if (/집에서|실내/i.test(t)) mobility = 'low';

  let ecosystem = null;
  if (!neg.negatedOs.has('android') && !neg.negatedBrands.has('samsung') && /갤럭시 워치|안드로이드 생태계/i.test(t)) ecosystem = 'android';
  else if (!neg.negatedOs.has('ios') && !neg.negatedBrands.has('apple') && /애플워치|맥북|아이패드|애플 생태계/i.test(t)) ecosystem = 'apple';

  const preferred_brands = [];
  const allowed_brands = [];
  if (!neg.negatedBrands.has('samsung') && (/삼성만|갤럭시만|무조건\s*(?:삼성|갤럭시)/i.test(t) || (neg.negatedBrands.has('apple') && purpose === 'purchase'))) {
    allowed_brands.push('samsung');
  } else if (!neg.negatedBrands.has('apple') && (/애플만|아이폰만|무조건\s*(?:애플|아이폰)/i.test(t) || (neg.negatedBrands.has('samsung') && purpose === 'purchase'))) {
    allowed_brands.push('apple');
  } else {
    if (!neg.negatedBrands.has('samsung') && (/삼성|갤럭시/i.test(t) || neg.negatedBrands.has('apple'))) preferred_brands.push('samsung');
    if (!neg.negatedBrands.has('apple') && (/애플|아이폰/i.test(t) || neg.negatedBrands.has('samsung'))) preferred_brands.push('apple');
  }

  let preferred_os = null;
  let required_os = null;
  if (!neg.negatedOs.has('android') && (/안드로이드만|무조건\s*안드로이드/i.test(t) || (neg.negatedOs.has('ios') && purpose === 'purchase'))) required_os = 'android';
  else if (!neg.negatedOs.has('ios') && (/iOS만|아이오에스만|무조건\s*iOS/i.test(t) || (neg.negatedOs.has('android') && purpose === 'purchase'))) required_os = 'ios';
  else if (!neg.negatedOs.has('android') && (/안드로이드/i.test(t) || neg.negatedOs.has('ios'))) preferred_os = 'android';
  else if (!neg.negatedOs.has('ios') && (/iOS|아이오에스/i.test(t) || neg.negatedOs.has('android'))) preferred_os = 'ios';

  const priorities = extractOrderedPriorities(t, 'smartphone', neg).slice(0, 3);

  for (const u of (extractCanonicalConstraints(t, 'smartphone', purpose).hard.usages || [])) {
    if (!usages.includes(u) && ['music', 'study', 'fitness', 'creative'].includes(u)) usages.push(u);
  }
  const implicit = detectImplicitPersonaScenarios(t, 'smartphone', neg);
  for (const u of implicit.inferredUsages) {
    if (!usages.includes(u)) usages.push(u);
  }
  if (!usages.length) {
    for (const u of implicit.fallbackUsages) {
      if (!usages.includes(u)) usages.push(u);
    }
  }
  for (const p of implicit.inferredPriorities) {
    if (!priorities.includes(p) && priorities.length < 3) priorities.push(p);
  }

  const min_storage_gb = parseStorageGb(t);
  const max_weight_g = parseMaxWeightG(t);
  const min_refresh_hz = parseMinRefreshHz(t);

  const require_5g = /5G\s*필수|무조건\s*5G/i.test(t) ? true : null;
  const require_wireless_charging = /무선\s*충전\s*필수|무선충전\s*지원/i.test(t) ? true : null;
  const budgetRange = parseBudgetRangeKrw(t);
  const budget_max_krw = budgetRange.maxKrw;
  const budget_min_krw = budgetRange.minKrw;

  // 지원하지 않는 조건(워치 정밀 호환, 방수 등급, 특정 색상 강제 등) 감지 시 추정하지 않고 질문 반환
  if (/워치.*호환|액세서리.*호환|정확한 호환/i.test(t)) {
    uncertainties.push('특정 스마트워치·액세서리의 세부 모델별 호환성 데이터는 카탈로그에서 검증되지 않았습니다.');
    questions.push('스마트워치·주변기기 연동이 필수 조건인지, 단순 OS 생태계 선호인지 확인해 주세요.');
  }
  if (/방수|IP68|S펜|통화\s*녹음|삼성페이|애플페이/i.test(t)) {
    uncertainties.push('방수 등급·S펜·페이·통화녹음 여부는 정형 사양 필터 대상이 아니므로 필수 조건으로 자동 변환하지 않았습니다.');
    questions.push('언급하신 부가 기능 때문에 특정 제조사(삼성 또는 애플)로 제한할까요?');
  }
  if (neg.excludesFoldable) {
    uncertainties.push('폴더블(플립/폴드) 제외 조건은 폼팩터 정형 필터 대신 일반 바형 선호로 안내됩니다.');
  }

  // 기존 확정 프로필과 상충되는 조건 감지 시 확인 질문 추가
  if (existingProfile && existingProfile.confirmed_at) {
    const prevBrands = existingProfile.smartphone?.preferred_brands || [];
    if (prevBrands.length === 1 && allowed_brands.length === 1 && prevBrands[0] !== allowed_brands[0]) {
      questions.push(`기존 프로필의 선호 제조사(${prevBrands[0]})와 이번 필수 제조사(${allowed_brands[0]})가 다릅니다. 이번 구매에만 적용할까요?`);
    }
    const prevOs = existingProfile.smartphone?.preferred_os;
    if (prevOs && required_os && prevOs !== required_os) {
      questions.push(`기존 프로필의 선호 OS(${prevOs})와 이번 필수 OS(${required_os})가 상충합니다. 이번 요청 조건을 우선할까요?`);
    }
  }

  if (purpose === 'profile') {
    const common = {};
    if (usages.length) common.usages = usages;
    if (spending_style) common.spending_style = spending_style;
    if (mobility) common.mobility = mobility;
    if (ecosystem) common.ecosystem = ecosystem;

    const smartphone = {};
    if (preferred_brands.length) smartphone.preferred_brands = preferred_brands;
    if (priorities.length) smartphone.priorities = priorities;
    if (preferred_os) smartphone.preferred_os = preferred_os;

    if (!usages.length) questions.push('평소 주로 사용하는 용도(영상, 코딩, 게임, 카메라, 업무, 연락 등)를 알려주세요.');
    if (!spending_style) questions.push('선호하는 소비 성향(가성비, 균형, 프리미엄)을 확인해 주세요.');
    if (budget_max_krw !== null) {
      uncertainties.push('예산 금액은 영구 프로필이 아닌 구매 상담 조건에서 입력받습니다.');
    }

    return {
      output: {
        draft: { common, smartphone },
        questions,
        uncertainties
      },
      model_name: 'mock-ai-v1',
      usage: { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 }
    };
  }

  // purpose === 'purchase'
  const hard = {};
  if (budget_min_krw !== null) hard.budget_min_krw = budget_min_krw;
  if (budget_max_krw !== null) hard.budget_max_krw = budget_max_krw;
  if (usages.length) hard.usages = usages;
  if (allowed_brands.length) hard.allowed_brands = allowed_brands;
  if (required_os) hard.required_os = required_os;
  if (min_storage_gb !== null) hard.min_storage_gb = min_storage_gb;
  if (max_weight_g !== null) hard.max_weight_g = max_weight_g;
  if (min_refresh_hz !== null) hard.min_refresh_hz = min_refresh_hz;
  if (require_5g !== null) hard.require_5g = require_5g;
  if (require_wireless_charging !== null) hard.require_wireless_charging = require_wireless_charging;
  if (neg.excludesFoldable) hard.exclude_foldable = true;

  const unsupported_reqs = detectUnsupportedRequirements(t, 'smartphone');
  if (unsupported_reqs.length) hard.unsupported_requirements = unsupported_reqs;

  const soft = {};
  if (preferred_brands.length) soft.preferred_brands = preferred_brands;
  if (priorities.length) soft.priorities = priorities;
  if (preferred_os) soft.preferred_os = preferred_os;
  if (!neg.negatedUsages.has('gaming')) {
    const gameIntent = extractTargetGames(t, 'smartphone');
    if (gameIntent.target_games.length) {
      soft.target_games = gameIntent.target_games;
      if (gameIntent.game_tier) soft.game_tier = gameIntent.game_tier;
    }
  }

  const { conflictUncertainties, conflictQuestions } = detectLogicalConflicts({ category: 'smartphone', hard, soft });
  uncertainties.push(...conflictUncertainties);
  questions.push(...conflictQuestions);

  const spendingIntent = detectSpendingIntent(t);
  if (spendingIntent) {
    soft.spending_intent = spendingIntent;
    if (spendingIntent === 'premium' && !priorities.length) {
      soft.priorities = ['performance', 'display'];
    }
  }

  const wantsCamera = !neg.negatedUsages.has('camera') && (usages.includes('camera') || /카메라|사진|촬영/i.test(t));
  const wantsPerformance = !neg.negatedUsages.has('gaming') && (usages.includes('gaming') || /성능|게임|게이밍|고사양/i.test(t));
  const cameraFocus = !neg.negatedUsages.has('camera') && /(?:카메라|사진|촬영)(?:.{0,15})(?:가성비|우선|좋[은고]|잘\s*(?:찍|나오))/i.test(t);
  const performanceFocus = !neg.negatedUsages.has('gaming') && /(?:성능|게임|게이밍)(?:.{0,15})(?:가성비|우선|좋[은고]|잘\s*(?:돌|되))/i.test(t);
  if (!spendingIntent) {
    if (wantsCamera && !wantsPerformance && (cameraFocus || spending_style === 'value')) soft.value_focus = 'camera';
    if (wantsPerformance && !wantsCamera && (performanceFocus || spending_style === 'value')) soft.value_focus = 'performance';
    if (wantsCamera && wantsPerformance && (cameraFocus || performanceFocus || spending_style === 'value') && !soft.value_focus) {
      questions.push('이번에는 성능과 카메라 중 어느 쪽의 가성비를 우선할까요?');
    }
  }

  if (budget_max_krw === null && !EXPLICIT_UNLIMITED_BUDGET_REGEX.test(t)) {
    questions.push('이번 구매의 최대 예산(원)을 확인해 주세요.');
  }
  if (!usages.length) questions.push('주요 사용 목적을 확인해 주세요.');

  return {
    output: {
      draft: { hard, soft, ...(upgrade && /불편.{0,8}없|불만.{0,8}없|문제.{0,8}없|고장.{0,6}없|만족.{0,8}유지|만족하(?:면서|며|고)|아직\s*쓸만|바꿀\s*필요\s*있을까|그냥\s*혹해서/.test(t) ? { upgrade: { replacement_intent: 'low_or_keep_if_okay', pain_points: [], reason: null } } : {}) },
      questions,
      uncertainties
    },
    model_name: 'mock-ai-v1',
    usage: { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 }
  };
}

function candidateEffectivePriceKrw(cand) {
  const p = cand?.price || {};
  if (Number.isSafeInteger(p.total_krw) && p.total_krw > 0) return p.total_krw;
  if (Number.isSafeInteger(p.budget_basis_krw) && p.budget_basis_krw > 0) return p.budget_basis_krw;
  if (Number.isSafeInteger(p.amount_krw) && p.amount_krw > 0) return p.amount_krw;
  return 0;
}

function mockRecommend({ aiContext }) {
  if (aiContext?.category && catalogEngine.COMMON_CATEGORIES.includes(aiContext.category)) {
    return {
      output: catalogEngine.buildCatalogFallbackRecommendationOutput(aiContext),
      model_name: 'mock-ai-v1',
      usage: { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 }
    };
  }
  const candidates = aiContext.candidates_snapshot || [];
  const soft = aiContext.purchase_conditions?.soft || {};
  const common = aiContext.profile_snapshot?.common || {};
  const keepEval = aiContext.keep_current_evaluation;

  if (keepEval && keepEval.recommend_keep) {
    return {
      output: {
        status: 'keep',
        items: [],
        questions: []
      },
      model_name: 'mock-ai-v1',
      usage: { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 }
    };
  }

  const serverRanking = Array.isArray(aiContext.server_ranking?.items) && aiContext.server_ranking.items.length
    ? aiContext.server_ranking
    : null;

  let ranked;
  if (Array.isArray(aiContext.server_ranked_variant_ids) && aiContext.server_ranked_variant_ids.length) {
    const byId = new Map(candidates.map(c => [String(c.variant_id), c]));
    ranked = aiContext.server_ranked_variant_ids
      .map((id, index) => ({ cand: byId.get(String(id)), sr: { rank: index + 1 } }))
      .filter(x => Boolean(x.cand));
  } else if (serverRanking) {
    const byId = new Map(candidates.map(c => [String(c.variant_id), c]));
    ranked = serverRanking.items
      .map(sr => ({ cand: byId.get(String(sr.variant_id)), sr }))
      .filter(x => Boolean(x.cand));
  } else {
    const localResult = ranker.rankSmartphoneCandidates({
      candidates,
      profile: aiContext.profile_snapshot || {},
      purchaseConditions: aiContext.purchase_conditions || {},
      upgradeDecision: aiContext.upgrade_decision || null,
      skipPriceExpiryCheck: true,
      trustPreFilteredCandidates: true
    });
    ranked = localResult.top_candidates.map(entry => ({
      cand: entry.candidate,
      sr: ranker.stripInternalRankingFields(entry)
    }));
  }

  const profileRefs = [];
  if (common.spending_style) profileRefs.push('common.spending_style');
  if (Array.isArray(common.usages) && common.usages.length) profileRefs.push('common.usages');
  if (Array.isArray(soft.preferred_brands) && soft.preferred_brands.length) profileRefs.push('soft.preferred_brands');
  if (soft.preferred_os) profileRefs.push('soft.preferred_os');
  if (Array.isArray(soft.priorities) && soft.priorities.length) profileRefs.push('soft.priorities');
  if (soft.value_focus) profileRefs.push('soft.value_focus');
  if (soft.spending_intent) profileRefs.push('soft.spending_intent');
  if (!profileRefs.length) profileRefs.push('common.usages');

  const items = ranked.map(({ cand, sr }, i) => {
    const rankNum = sr?.rank || (i + 1);
    const eligibleCodes = (cand.eligible_reasons || []).map(r => r.code);
    const selectedCodes = eligibleCodes.slice(0, 3);
    const effPrice = candidateEffectivePriceKrw(cand);
    const evidence = [
      {
        variant_id: cand.variant_id,
        field: 'price',
        price_observation_id: cand.price.observation_id ?? null,
        total_krw: effPrice
      },
      {
        variant_id: cand.variant_id,
        field: 'storage_gb',
        value: cand.storage_gb
      }
    ];
    if (cand.weight_g !== null && cand.weight_g !== undefined) {
      evidence.push({ variant_id: cand.variant_id, field: 'weight_g', value: cand.weight_g });
    }
    const uncertainties = [];
    for (const note of (sr?.insufficient_info_notes || [])) {
      if (typeof note === 'string' && note.trim() && !uncertainties.includes(note.trim())) {
        uncertainties.push(note.trim().slice(0, 300));
      }
    }
    if (sr?.price_caution && !uncertainties.includes(sr.price_caution)) {
      uncertainties.push(sr.price_caution.slice(0, 300));
    }
    for (const caution of (aiContext.upgrade_decision?.unverified_cautions || [])) {
      if (typeof caution === 'string' && caution.trim() && !uncertainties.includes(caution.trim())) {
        uncertainties.push(caution.trim().slice(0, 300));
      }
    }
    if (
      !uncertainties.some(u => u.includes('카메라')) &&
      ((soft.priorities || []).includes('camera') || (common.usages || []).includes('camera'))
    ) {
      uncertainties.push('카메라 실사용 화질의 정량 비교 자료는 포함되어 있지 않습니다.');
    }

    const pros = [];
    if (cand.storage_gb) pros.push(`저장 용량 ${cand.storage_gb}GB`);
    if (cand.weight_g) pros.push(`무게 ${cand.weight_g}g`);
    if (cand.refresh_hz) pros.push(`화면 주사율 ${cand.refresh_hz}Hz`);
    const cons = uncertainties.slice(0, 2);
    const explanation = `${rankNum}순위 추천: ${cand.model_name} (${cand.storage_gb}GB, ${effPrice.toLocaleString('ko-KR')}원) — 확인된 사양과 가격 기준에 부합합니다.`;

    return {
      variant_id: cand.variant_id,
      rank: rankNum,
      profile_refs: profileRefs,
      reason_codes: selectedCodes,
      evidence,
      uncertainties,
      explanation,
      pros,
      cons
    };
  });

  return {
    output: {
      status: 'recommend',
      items,
      questions: []
    },
    model_name: 'mock-ai-v1',
    usage: { prompt_tokens: 0, output_tokens: 0, total_tokens: 0, estimated_cost_usd: 0 }
  };
}
module.exports = {
  mockAnalyzeCatalogPurchase,
  mockAnalyze,
  candidateEffectivePriceKrw,
  mockRecommend
};