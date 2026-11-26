'use strict';

// 순수 자연어 파싱·부정어·논리 충돌·소비 성향·페르소나 및 공통 사양 정규화 유틸리티
// (ai-adapter.js ↔ recommendation-validator.js 간 순환 참조 제거 및 정규식 단일화 목적)

const { extractTargetGames } = require('./game-requirements');

const KOREAN_DIGIT_MAP = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };

const GIFT_RECIPIENT_REGEX = /부모님|효도|어르신|할머니|할아버지|어머니|아버지|엄마|아빠|남편|아내|와이프|친구|조카|아이\s*(?:선물|쓸)|입학\s*선물|선물용/i;

const EXPLICIT_UNLIMITED_BUDGET_REGEX = /(?:가격|예산)(?:은|이|에)?\s*(?:상관\s*없|관계\s*없|제한(?:이|은)?\s*없|무제한)/;

const FOLDABLE_MODEL_REGEX = /\bZ\s*(?:Flip|Fold|TriFold)|플립|폴드|폴더블/i;

function isGiftQuery(text) {
  return typeof text === 'string' && GIFT_RECIPIENT_REGEX.test(text);
}

function isFoldableModel(modelName) {
  return typeof modelName === 'string' && FOLDABLE_MODEL_REGEX.test(modelName);
}

function parseWaterResistanceRank(ratingStr) {
  if (typeof ratingStr !== 'string' || !ratingStr.trim()) return null;
  const s = ratingStr.trim().toUpperCase();

  let ipDust = 0;
  let ipWater = 0;
  let matched = false;

  for (const m of s.matchAll(/IP([0-6X])([0-9X])/g)) {
    matched = true;
    if (m[1] !== 'X') ipDust = Math.max(ipDust, Number(m[1]));
    if (m[2] !== 'X') ipWater = Math.max(ipWater, Number(m[2]));
  }

  let atmWater = 0;
  const atmMatch = s.match(/(\d+(?:\.\d+)?)\s*ATM/);
  if (atmMatch) {
    matched = true;
    const atm = Number(atmMatch[1]);
    if (atm >= 10) atmWater = 10;
    else if (atm >= 5) atmWater = 9;
    else if (atm >= 3) atmWater = 6;
    else if (atm > 0) atmWater = 4;
  }

  let meterWater = 0;
  const meterMatch = s.match(/(?:^|\b)(\d{2,3})\s*M(?![A-Z0-9])/);
  if (meterMatch) {
    const meters = Number(meterMatch[1]);
    if (meters >= 100) {
      matched = true;
      meterWater = 10;
    } else if (meters >= 50) {
      matched = true;
      meterWater = 9;
    } else if (meters >= 30) {
      matched = true;
      meterWater = 6;
    }
  }

  if (/EN13319/.test(s)) {
    matched = true;
    atmWater = Math.max(atmWater, 10);
  }

  if (!matched) return null;
  const waterLevel = Math.max(ipWater, atmWater, meterWater);
  if (waterLevel === 0 && ipDust === 0) return null;
  // Compare primary water resistance first while preserving verified dust level differences (e.g. IP57 > IP55 > IP54 > IPX4).
  return waterLevel * 10 + ipDust;
}

function parseKoreanWordManCount(word) {
  let total = 0;
  const baekMatch = word.match(/(일|이|삼|사|오|육|칠|팔|구)?백/);
  if (baekMatch) {
    total += (baekMatch[1] ? KOREAN_DIGIT_MAP[baekMatch[1]] : 1) * 100;
  }
  const sipMatch = word.match(/(일|이|삼|사|오|육|칠|팔|구)?십/);
  if (sipMatch) {
    total += (sipMatch[1] ? KOREAN_DIGIT_MAP[sipMatch[1]] : 1) * 10;
  }
  const rem = word.replace(/(?:일|이|삼|사|오|육|칠|팔|구)?백/g, '').replace(/(?:일|이|삼|사|오|육|칠|팔|구)?십/g, '').trim();
  if (rem && KOREAN_DIGIT_MAP[rem]) {
    total += KOREAN_DIGIT_MAP[rem];
  }
  return total > 0 ? total : null;
}

function parseBudgetRangeKrw(text) {
  const raw = String(text || '');
  // 과거 기기 구매 금액("2년 전에 80만원 주고 산 폰인데...")을 현재 목표 예산으로 오인하지 않도록 과거 구매 문구 제거
  const t = raw.replace(/(?:작년|재작년|예전|옛날|기존|원래|\d+\s*년\s*전)에?\s*(?:약\s*)?(?:\d{1,4}(?:\.\d+)?\s*만\s*원?|\d[\d,]*\s*원)(?:에|으로|쯤|정도)?\s*(?:주고\s*산|구매한|샀던|산|쓰던|쓰는)/gi, ' ');

  // 1a. 명시적 최소~최대 문구 ("80만원 이상 130만원 이하", "100만원 넘고 150만원 이하", "최소 80만원 최대 130만원")
  const minMaxManMatch = t.match(/(?:최소\s*)?(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:(?:이상|초과|넘고|넘는|넘어|넘게|부터)[\s,]*(?:최대\s*)?|[\s,]*최대\s*)(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:이하|미만|까지|안쪽|내외|선|정도)?/);
  if (minMaxManMatch) {
    const a = Math.round(Number(minMaxManMatch[1]) * 10000);
    const b = Math.round(Number(minMaxManMatch[2]) * 10000);
    return { minKrw: Math.min(a, b), maxKrw: Math.max(a, b) };
  }

  // 1b. 기호/조사 범위 표현 ("100~150만원", "120에서 150만 원", "100만~150만")
  const rangeManMatch = t.match(/(\d{1,4}(?:\.\d+)?)\s*(?:만\s*원?\s*)?(?:~|-|에서|부터)\s*(\d{1,4}(?:\.\d+)?)\s*만\s*원?/);
  if (rangeManMatch) {
    const a = Math.round(Number(rangeManMatch[1]) * 10000);
    const b = Math.round(Number(rangeManMatch[2]) * 10000);
    return { minKrw: Math.min(a, b), maxKrw: Math.max(a, b) };
  }

  // 1c. 원화 범위 표현 ("1,000,000~1,500,000원")
  const rangeWonMatch = t.match(/(\d{1,3}(?:,\d{3})+|\d{5,8})\s*(?:원\s*)?(?:~|-|에서|부터)\s*(\d{1,3}(?:,\d{3})+|\d{5,8})\s*원/);
  if (rangeWonMatch) {
    const a = Number(rangeWonMatch[1].replace(/,/g, ''));
    const b = Number(rangeWonMatch[2].replace(/,/g, ''));
    return { minKrw: Math.min(a, b), maxKrw: Math.max(a, b) };
  }

  // 1d. 하한선만 명시된 표현 ("100만원 이상", "100만원 넘는", "최소 100만원")
  if (!/(?:이하|미만|까지|언더|밑으로)/.test(t)) {
    const minOnlyManMatch = t.match(/(?:최소\s*(\d{1,4}(?:\.\d+)?)\s*만\s*원?|(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:이상|초과|넘고|넘는|넘어|넘게))/);
    if (minOnlyManMatch) {
      const val = Number(minOnlyManMatch[1] || minOnlyManMatch[2]);
      return { minKrw: Math.round(val * 10000), maxKrw: null };
    }
  }

  // 2. 만원 + 천원 복합 표현 ("120만 5천원", "85만 5천 원")
  const manCheonMatch = t.match(/(\d{1,4})\s*만\s*(\d)\s*천\s*원?/);
  if (manCheonMatch) {
    return { minKrw: null, maxKrw: Number(manCheonMatch[1]) * 10000 + Number(manCheonMatch[2]) * 1000 };
  }

  // 3. 만원대 / 초반 / 중반 / 후반 표현 ("80만원대", "150만원대", "100만원 초반", "100만원 중반", "100만원 후반")
  const bandManMatch = t.match(/(\d{1,4})\s*만\s*원?\s*(초반|중반|후반|대)/);
  if (bandManMatch) {
    const base = Number(bandManMatch[1]);
    const mod = bandManMatch[2];
    const unit = (base >= 100 && base % 100 === 0) ? 10 : 1;
    if (mod === '대') {
      if (base >= 100 && base % 100 === 0) {
        return { minKrw: Math.max(10000, (base - 10) * 10000), maxKrw: (base + 90) * 10000 };
      }
      const cushion = base >= 20 ? 10 : Math.max(1, Math.floor(base / 2));
      return { minKrw: Math.max(10000, (base - cushion) * 10000), maxKrw: (base + cushion) * 10000 };
    }
    let minKrw = base * 10000;
    let maxKrw = base * 10000;
    if (mod === '초반') {
      minKrw = base * 10000;
      maxKrw = (base + unit * 3) * 10000;
    } else if (mod === '중반') {
      minKrw = (base + unit * 3) * 10000;
      maxKrw = (base + unit * 6) * 10000;
    } else if (mod === '후반') {
      minKrw = (base + unit * 6) * 10000;
      maxKrw = (base + unit * 9) * 10000;
    }
    return { minKrw, maxKrw };
  }

  // 4. 일반 만원 표현 ("150만원", "150만 원", "120.5만원", "150만원 안팎/전후/선/정도/까지/언더")
  const eokManMatch = t.match(/(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:안팎|전후|내외|선|정도|까지|언더|밑으로)?/);
  if (eokManMatch) return { minKrw: null, maxKrw: Math.round(Number(eokManMatch[1]) * 10000) };

  // 5. 쉼표 포함 또는 5~8자리 원화 표현 ("1,500,000원", "850,000원", "1500000원")
  const wonMatch = t.match(/(\d{1,2}(?:,\d{3}){2}|\d{3},\d{3}|\d{5,8})\s*원/);
  if (wonMatch) return { minKrw: null, maxKrw: Number(wonMatch[1].replace(/,/g, '')) };

  // 6. 한글 수사 금액 표현 ("백오십만원", "백만원", "팔십만원", "이백만원")
  const korManMatch = t.match(/(?<![가-힣])((?:(?:일|이|삼|사|오|육|칠|팔|구)?백(?:\s*(?:(?:일|이|삼|사|오|육|칠|팔|구)?십)?(?:\s*(?:일|이|삼|사|오|육|칠|팔|구))?)?|(?:일|이|삼|사|오|육|칠|팔|구)?십(?:\s*(?:일|이|삼|사|오|육|칠|팔|구))?)\s*만(?:\s*원)?|(?:일|이|삼|사|오|육|칠|팔|구)\s*만\s*원)(?![가-힣])/);
  if (korManMatch && korManMatch[1]) {
    const numPart = korManMatch[1].replace(/\s*만(?:\s*원)?\s*$/, '').replace(/\s+/g, '');
    const manCount = parseKoreanWordManCount(numPart);
    if (manCount !== null) return { minKrw: null, maxKrw: manCount * 10000 };
  }

  return { minKrw: null, maxKrw: null };
}

function parseKoreanBudgetKrw(text) {
  return parseBudgetRangeKrw(text).maxKrw;
}

function parseRamGb(text) {
  const t = String(text || '');
  const ramMatch = t.match(/(?:RAM|램|메모리)\s*(?:은|는|이|가)?\s*(?:최소\s*)?(8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가|G)?|(8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가)\s*(?:RAM|램|메모리)/i);
  return ramMatch ? Number(ramMatch[1] || ramMatch[2]) : null;
}

function parseStorageGb(text) {
  const t = String(text || '');
  const withoutRam = t.replace(/(?:RAM|램|메모리)\s*(?:은|는|이|가)?\s*(?:최소\s*)?(?:8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가|G)?|(?:8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가)\s*(?:RAM|램|메모리)/gi, ' ');
  const tbMatches = [...withoutRam.matchAll(/(1|2|4)\s*(?:TB|테라바이트|테라)/gi)].map(m => Number(m[1]) * 1024);
  const gbMatches = [...withoutRam.matchAll(/(64|128|256|512|1024)\s*(?:GB|기가바이트|기가)/gi)].map(m => Number(m[1]));
  const all = [...tbMatches, ...gbMatches];
  return all.length ? Math.max(...all) : null;
}

function parseMaxWeightG(text) {
  const t = String(text || '');
  const weightGMatch = t.match(/([1-9][0-9]{1,3})\s*(?:g|그램)\s*(?:이하|미만|안쪽|내외|넘지\s*않)/i);
  if (weightGMatch) return Number(weightGMatch[1]);
  const weightKgMatch = t.match(/(\d+(?:\.\d+)?)\s*(?:kg|킬로그램|킬로|키로)\s*(?:이하|미만|안쪽|내외|넘지\s*않)/i);
  if (weightKgMatch) return Math.round(Number(weightKgMatch[1]) * 1000);
  return null;
}

function parseMinRefreshHz(text) {
  const t = String(text || '');
  const hzMatch = t.match(/(60|90|120|144|165|240)\s*(?:Hz|헤르츠)|주사율\s*(?:은|는|이|가)?\s*(60|90|120|144|165|240)/i);
  return hzMatch ? Number(hzMatch[1] || hzMatch[2]) : null;
}

function detectNegations(text) {
  const t = String(text || '');
  const negatedBrands = new Set();
  const negatedOs = new Set();
  const negatedUsages = new Set();

  const negSuffix = String.raw`(?:\s*(?:워치|탭|북|버즈|폰|시리즈|프로|에어|울트라|맥스|플러스|모델|기기|제품))?(?:은|는|이|가|을|를|만)?\s*(?:빼고|말고|제외|싫|비선호|별로|아닌|아니고|안\s*(?:쓰|써|사|살|좋|선호)|피하|거르고)`;
  const brandNegPatterns = [
    ['samsung', new RegExp(String.raw`(?:삼성|갤럭시|갤탭|갤북|버즈)` + negSuffix, 'i')],
    ['apple', new RegExp(String.raw`(?:애플|아이폰|아이패드|맥북|애플\s*워치|에어팟|\bapple\b|\biphone\b|\bipad\b|\bmacbook\b|\bairpods\b)` + negSuffix, 'i')],
    ['lg', new RegExp(String.raw`(?:\bLG\b|엘지|그램|울트라기어)` + negSuffix, 'i')],
    ['lenovo', new RegExp(String.raw`(?:레노버|씽크패드|아이디어패드|요가\s*슬림|리전)` + negSuffix, 'i')],
    ['asus', new RegExp(String.raw`(?:아수스|에이수스|\bASUS\b|젠북|비보북|제피러스)` + negSuffix, 'i')],
    ['hp', new RegExp(String.raw`(?:\bHP\b|에이치피|오멘|\bOMEN\b|빅터스|\bVictus\b|스펙터|파빌리온|엔비)` + negSuffix, 'i')],
    ['dell', new RegExp(String.raw`(?:\bDell\b|델|\bXPS\b|인스피론|래티튜드|에일리언웨어)` + negSuffix, 'i')],
    ['acer', new RegExp(String.raw`(?:\bAcer\b|에이서|스위프트|프레데터|니트로)` + negSuffix, 'i')],
    ['msi', new RegExp(String.raw`(?:\bMSI\b|엠에스아이|스텔스|프레스티지|카타나|사이보그)` + negSuffix, 'i')],
    ['sony', new RegExp(String.raw`(?:소니|\bSONY\b|링크버즈|wf-1000)` + negSuffix, 'i')],
    ['bose', new RegExp(String.raw`(?:보스|\bBOSE\b|qc\s*ultra)` + negSuffix, 'i')],
    ['sennheiser', new RegExp(String.raw`(?:젠하이저|모멘텀)` + negSuffix, 'i')],
    ['jbl', new RegExp(String.raw`(?:\bJBL\b|플립\s*7|\bflip\s*7\b)` + negSuffix, 'i')],
    ['harman kardon', new RegExp(String.raw`(?:하만\s*카돈|\bHarman\s*Kardon\b|오닉스\s*스튜디오|고\s*플레이|사운드스틱)` + negSuffix, 'i')]
  ];
  for (const [brand, rx] of brandNegPatterns) {
    if (rx.test(t)) negatedBrands.add(brand);
  }
  if (/중국\s*(?:브랜드|폰|회사|기업|제품|모델|기기)?(?:은|는|이|가|을|를)?\s*(?:빼고|말고|제외|싫|비선호|별로|안\s*(?:쓰|써|사|살|좋)|피하|거르고)/i.test(t)) {
    negatedBrands.add('lenovo');
  }

  const osNegPatterns = [
    ['android', /(?:안드로이드|\bandroid\b)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋))/i],
    ['ios', /(?:iOS|아이오에스|iPadOS|아이패드OS)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋))/i],
    ['windows', /(?:윈도우|\bwindows\b)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋))/i],
    ['macos', /(?:맥OS|\bmacos\b)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋))/i]
  ];
  for (const [os, rx] of osNegPatterns) {
    if (rx.test(t)) negatedOs.add(os);
  }

  const usageNegPatterns = [
    ['gaming', /(?:게임|게이밍|고사양\s*게임)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*)?(?:안\s*(?:해|함|하|돌리|즐기|중요)|하지\s*않|말고|제외|필요\s*없|관심\s*없)/i],
    ['camera', /(?:카메라|사진|촬영)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*)?(?:안\s*(?:찍|쓰|써|중요|해|함|하)|찍지\s*않|하지\s*않|말고|제외|필요\s*없|관심\s*없)/i],
    ['coding', /(?:코딩|개발|프로그래밍)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*)?(?:안\s*(?:해|함|하|중요)|하지\s*않|말고|제외|필요\s*없)/i],
    ['video', /(?:유튜브|영상|동영상|넷플릭스|OTT)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*)?(?:안\s*(?:보|봐|봄|해|함|하)|보지\s*않|말고|제외|필요\s*없)/i],
    ['work', /(?:업무|문서\s*작업|회사\s*일)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*)?(?:안\s*(?:해|함|하)|하지\s*않|말고|제외|필요\s*없)/i]
  ];
  for (const [u, rx] of usageNegPatterns) {
    if (rx.test(t)) negatedUsages.add(u);
  }

  const dislikesHeavy = /무거운\s*(?:건|거|폰|기기|노트북|태블릿)?\s*(?:싫|별로|말고|제외|안\s*좋|피하)|무겁지\s*않|벽돌폰\s*(?:싫|말고|제외)|손목\s*아픈\s*(?:건|거)?\s*싫/i.test(t);
  const excludesBudgetTier = /(?:보급형|보급기|엔트리급?|저가형|저가폰|A\s*시리즈|FE\s*(?:모델|시리즈)?)(?:은|는|이|가|을|를)?\s*(?:말고|제외|빼고|싫|거르고|아닌)/i.test(t);
  const excludesFoldable = /(?:폴더블|플립|폴드|접히는\s*(?:폰|스마트폰|모델))(?:은|는|이|가|을|를)?\s*(?:말고|제외|빼고|싫|거르고|아닌)/i.test(t);

  return { negatedBrands, negatedOs, negatedUsages, dislikesHeavy, excludesBudgetTier, excludesFoldable };
}

function detectUnsupportedRequirements(text, category = 'smartphone') {
  const t = String(text || '');
  const out = [];
  if (/(?:SD\s*카드|외장\s*메모리|마이크로\s*SD)(?:.{0,12})(?:필수|반드시|무조건|있어야|지원)|(?:필수|반드시|무조건)(?:.{0,12})(?:SD\s*카드|외장\s*메모리|마이크로\s*SD)/i.test(t)) {
    out.push('외장 메모리(SD카드) 슬롯 필수');
  }
  if (/(?:3\.5\s*mm|유선\s*이어폰\s*단자|이어폰\s*잭)(?:.{0,12})(?:필수|반드시|무조건|있어야|지원)|(?:필수|반드시|무조건)(?:.{0,12})(?:3\.5\s*mm|유선\s*이어폰\s*단자|이어폰\s*잭)/i.test(t)) {
    out.push('3.5mm 이어폰 단자 필수');
  }
  if (/(?:착탈식\s*배터리|배터리\s*교체형|탈착식\s*배터리)/i.test(t)) {
    out.push('착탈식 배터리 필수');
  }
  if (/(?:적외선\s*리모컨|IR\s*블래스터)(?:.{0,12})(?:필수|반드시|무조건|있어야|지원)|(?:필수|반드시|무조건)(?:.{0,12})(?:적외선\s*리모컨|IR\s*블래스터)/i.test(t)) {
    out.push('적외선(IR) 리모컨 기능 필수');
  }
  if (/(?:물리\s*듀얼\s*(?:심|유심|SIM)|듀얼\s*물리\s*(?:심|유심|SIM))(?:.{0,12})(?:필수|반드시|무조건|있어야|지원)/i.test(t)) {
    out.push('물리 듀얼 SIM 필수');
  }
  return out;
}

function detectLogicalConflicts({ category = 'smartphone', hard = {}, soft = {} }) {
  const conflictUncertainties = [];
  const conflictQuestions = [];

  const brands = Array.isArray(hard.allowed_brands) && hard.allowed_brands.length
    ? hard.allowed_brands
    : (Array.isArray(soft.preferred_brands) ? soft.preferred_brands : []);
  const os = hard.required_os || soft.preferred_os || null;

  let brandOsConflict = false;
  if (category === 'smartphone' || category === 'tablet') {
    if (brands.length > 0 && brands.every(b => ['samsung', 'lenovo'].includes(b)) && os === 'ios') brandOsConflict = true;
    if (brands.length === 1 && brands[0] === 'apple' && os === 'android') brandOsConflict = true;
  } else if (category === 'laptop') {
    if (brands.length === 1 && brands[0] === 'apple' && os === 'windows') brandOsConflict = true;
    if (brands.length > 0 && brands.every(b => ['samsung', 'lg', 'lenovo', 'asus', 'hp', 'dell', 'acer', 'msi'].includes(b)) && os === 'macos') brandOsConflict = true;
  } else if (category === 'smartwatch') {
    if (brands.length === 1 && brands[0] === 'apple' && hard.compatible_os === 'android') brandOsConflict = true;
    if (brands.length === 1 && brands[0] === 'samsung' && hard.compatible_os === 'ios') brandOsConflict = true;
  }

  if (brandOsConflict) {
    conflictUncertainties.push('선택하신 제조사와 운영체제(OS) 조건이 서로 호환되지 않습니다.');
    conflictQuestions.push('제조사 조건과 운영체제(OS) 조건이 서로 충돌합니다. 제조사와 운영체제 중 어느 조건을 우선할까요?');
  }

  const minFloor = { smartphone: 150000, tablet: 150000, laptop: 300000, smartwatch: 50000, earbuds: 20000, speaker: 20000 }[category] || 100000;
  const budget = hard.budget_max_krw;
  if (Number.isInteger(budget) && (
    budget < minFloor ||
    (category === 'laptop' && hard.require_discrete_gpu && budget < 800000) ||
    (Number.isInteger(hard.min_storage_gb) && hard.min_storage_gb >= 1024 && budget < 600000)
  )) {
    conflictUncertainties.push('입력하신 예산 상한이 요청하신 기기 또는 필수 사양의 일반적인 가격대보다 매우 낮습니다.');
    conflictQuestions.push('입력하신 예산으로는 조건을 만족하는 기기를 찾기 어려울 수 있습니다. 최대 예산을 조정하시겠어요?');
  }

  return { conflictUncertainties, conflictQuestions };
}

function detectSpendingIntent(text) {
  const t = String(text || '');
  const premiumPattern = /(?:돈|가격|비용)(?:을|이|은)?\s*(?:좀\s*|조금\s*)?(?:더|많이)\s*(?:주더라도|쓰더라도|내더라도|들더라도|들이더라도)|가격(?:이|은)?\s*(?:좀\s*)?(?:비싸더라도|나가더라도|높더라도)|비싸도\s*(?:되니|좋으니|상관없|괜찮)|비싼\s*(?:거|걸로|폰|모델|노트북|태블릿|워치|이어폰|스피커|기기)|가성비\s*(?:말고|보단|보다는|아닌|필요\s*없)|예산\s*(?:안에서\s*)?(?:꽉\s*채워|최대한\s*써서)|최고급|최상급|하이엔드|끝판왕|타협\s*없|제일\s*좋은\s*(?:거|걸로|폰|모델|기기)|가장\s*좋은\s*(?:거|걸로|폰|모델|기기)/i;
  const budgetSaverPattern = /무조건\s*(?:제일\s*|가장\s*)?(?:싼|저렴한)|(?:제일|가장)\s*(?:싼|저렴한)\s*(?:거|걸로|폰|모델|노트북|태블릿|기기)|최저가\s*(?:위주|우선|로|만)|돈\s*(?:최대한\s*)?아끼|최대한\s*(?:싸게|저렴하게)|일단\s*싼\s*(?:거|걸로)/i;

  const range = parseBudgetRangeKrw(text);
  const isBandOnly = /\d{1,4}\s*만\s*원?\s*(?:초반|중반|후반|대)/.test(t) && !/(?:이상|부터|~|-|에서)\s*\d/.test(t);
  const budgetTierMinTriggered = Boolean(
    !isBandOnly &&
    range.minKrw !== null &&
    range.maxKrw !== null &&
    range.minKrw >= 500000 &&
    range.minKrw >= range.maxKrw * 0.55 &&
    !/가성비|저렴|최저가|싼|실속|아끼/i.test(t)
  );
  const excludesBudget = detectNegations(t).excludesBudgetTier;

  if (premiumPattern.test(t) && !budgetSaverPattern.test(t)) return 'premium';
  if (budgetSaverPattern.test(t) && !premiumPattern.test(t)) return 'budget_saver';
  if ((excludesBudget || budgetTierMinTriggered) && !/가성비|저렴|실속|아끼/i.test(t)) return 'premium';
  return null;
}

function detectImplicitPersonaScenarios(text, category = 'smartphone', neg = null) {
  const t = String(text || '');
  const n = neg || detectNegations(t);
  const inferredUsages = [];
  const fallbackUsages = [];
  const inferredPriorities = [];
  const inferredFlags = {};

  const addUsage = u => {
    if (!n.negatedUsages.has(u) && !inferredUsages.includes(u)) inferredUsages.push(u);
  };
  const addFallbackUsage = u => {
    if (!n.negatedUsages.has(u) && !fallbackUsages.includes(u)) fallbackUsages.push(u);
  };
  const addPriority = p => {
    if (p === 'camera' && n.negatedUsages.has('camera')) return;
    if (!inferredPriorities.includes(p)) inferredPriorities.push(p);
  };

  if (/효도폰|부모님\s*(?:드릴|선물|폰|거|쓸|쓰실)|어르신|할머니|할아버지|글씨\s*큰|큰\s*글씨/i.test(t)) {
    addUsage('communication');
    addUsage('video');
    addPriority('display');
    addPriority('battery');
  }

  if (/콘서트|직캠|아이\s*사진|아기\s*사진|강아지\s*사진|고양이\s*사진|반려동물|여행\s*(?:가서|용|사진|영상)|브이로그|인스타\s*감성|셀카|야간\s*촬영|줌\s*잘/i.test(t)) {
    addUsage('camera');
    addPriority('camera');
    addPriority('battery');
  }

  if (/겜(?:폰|용|트북|노트북|태블릿)|원신|배그|배틀그라운드|붕괴|스타레일|명조|젠레스|로블록스|롤체|와일드\s*리프트|리그\s*오브\s*레전드|오버워치|발로란트|스팀\s*게임|디아블로|사이버펑크|사펑|몬헌|몬스터\s*헌터|로스트\s*아크|메이플|엘든\s*링|발더스\s*게이트|GTA\s*5|마인크래프트|브롤\s*스타즈|쿠키런|포켓몬\s*고/i.test(t) || extractTargetGames(t, category).target_games.length > 0) {
    addUsage('gaming');
    addPriority('performance');
    addPriority('display');
  }

  if (/배달|라이더|내비게이션|네비게이션|티맵|카카오내비|운전\s*할\s*때|택시|외근|현장\s*업무/i.test(t)) {
    addUsage('work');
    addUsage('communication');
    addPriority('battery');
    addPriority('display');
  }

  if (/출퇴근|지하철|대중교통|통학|독서실|도서관|스터디카페|비행기|기내|출장/i.test(t)) {
    if (/독서실|도서관|스터디카페|출장/i.test(t)) addFallbackUsage('work');
    else addFallbackUsage('video');
    addPriority('portability');
    addPriority('battery');
    if (category === 'earbuds' && /지하철|대중교통|독서실|도서관|스터디카페|비행기|기내/i.test(t)) {
      inferredFlags.require_anc = true;
    }
  }

  if (/대학생|새내기|입학\s*선물|학업|레포트|리포트|논문|조별\s*과제|공시생|수험생|자격증\s*공부/i.test(t)) {
    if (/대학생|새내기|입학\s*선물/i.test(t)) {
      addUsage('work');
      addUsage('video');
    } else {
      addFallbackUsage('work');
      addFallbackUsage('video');
    }
    addPriority('portability');
    addPriority('battery');
  }

  if (/프리미어|애프터이펙트|다빈치\s*리졸브|파이널컷|포토샵|라이트룸|프로크리에이트|클립스튜디오|블렌더|오토캐드|\bCAD\b|웹툰\s*작가|굿노트|삼성노트|노타빌리티|PDF\s*필기|강의\s*필기|수업\s*필기|필기용|필기하려/i.test(t)) {
    if (/프리미어|애프터이펙트|다빈치\s*리졸브|파이널컷|포토샵|라이트룸|프로크리에이트|클립스튜디오|블렌더|오토캐드|\bCAD\b|웹툰\s*작가/i.test(t)) {
      addUsage('camera');
      addPriority('performance');
      addPriority('display');
    }
    addUsage('work');
    if (category === 'tablet' && /프로크리에이트|클립스튜디오|웹툰\s*작가|굿노트|삼성노트|노타빌리티|PDF\s*필기|강의\s*필기|수업\s*필기|필기용|필기하려/i.test(t)) {
      inferredFlags.require_pen = true;
    }
  }

  if (category === 'smartwatch') {
    if (/마라톤|러닝|조깅|트레일\s*런|등산|하이킹|야외\s*운동|단독\s*측정/i.test(t)) {
      addUsage('communication');
      addPriority('battery');
      inferredFlags.require_gps = true;
    }
    if (/수영|수영장|워터파크|물놀이/i.test(t)) {
      addUsage('communication');
      inferredFlags.require_water_resistance = true;
    }
  } else if (category === 'earbuds') {
    if (/헬스장?|러닝|조깅|운동\s*(?:할|용|시)|땀|비\s*(?:오는|맞)/i.test(t)) {
      addUsage('communication');
      inferredFlags.require_water_resistance = true;
    }
    if (/\bLDAC\b|\baptX\b|\bSSC\b|\bLC3\b|고음질|음질|무손실|음악|노래/i.test(t)) {
      addFallbackUsage('video');
      addPriority('performance');
    }
  } else if (category === 'speaker') {
    if (/캠핑|바닷가|해변|물놀이|계곡|샤워|욕실|욕조|우천|비\s*맞/i.test(t)) {
      addUsage('communication');
      addPriority('battery');
      addPriority('portability');
      inferredFlags.require_water_resistance = true;
    } else if (/거실|인테리어|매장|카페|파티|홈\s*스피커/i.test(t)) {
      addUsage('video');
      addPriority('performance');
    }
  }

  if (/도커|\bdocker\b|쿠버네티스|안드로이드\s*스튜디오|\bxcode\b|인텔리제이|\bvscode\b|가상머신|백엔드|프론트엔드|AI\s*학습|딥러닝/i.test(t)) {
    addUsage('coding');
    addUsage('work');
    addPriority('performance');
  }

  if (
    (category === 'smartwatch' && /(?:여자\s*손목|얇은\s*손목|가는\s*손목|작은\s*워치|40\s*mm|41\s*mm)/i.test(t)) ||
    ((category === 'laptop' || category === 'tablet') && /(?:13\s*인치|14\s*인치\s*(?:이하|대|노트북|가벼운)|휴대용\s*(?:13|14)\s*인치)/i.test(t)) ||
    (category === 'smartphone' && /(?:한\s*손|한손|작은\s*폰|미니\s*폰|컴팩트\s*(?:폰|스마트폰)?)/i.test(t))
  ) {
    addPriority('portability');
  } else if (
    (category === 'smartwatch' && /(?:남자\s*손목|큰\s*워치|넓은\s*화면\s*워치|44\s*mm|45\s*mm|46\s*mm|47\s*mm)/i.test(t)) ||
    /(?:16\s*인치|17\s*인치|대화면|큰\s*화면|화면\s*큰|화면\s*넓은)/i.test(t)
  ) {
    addPriority('display');
  }

  return { inferredUsages, fallbackUsages, inferredPriorities, inferredFlags };
}

function extractOrderedPriorities(text, category = 'smartphone', neg = null) {
  const t = String(text || '');
  if (!t.trim()) return [];
  const n = neg || detectNegations(t);

  const isCommon = category !== 'smartphone';
  const patterns = [
    ['battery', isCommon ? /배터리|오래\s*가는|장시간/i : /배터리|오래\s*가는/i],
    ['camera', !n.negatedUsages.has('camera') ? /카메라|사진/i : null],
    ['performance', isCommon
      ? (!n.negatedUsages.has('gaming') ? /성능|속도|칩셋|고출력|음질|고사양/i : /성능|속도|칩셋|고출력|음질/i)
      : (!n.negatedUsages.has('gaming') ? /성능|속도|칩셋|고사양/i : /성능|속도|칩셋/i)],
    ['portability', isCommon
      ? /가벼운|가볍|무게|휴대성|초경량|슬림|무거운\s*(?:건|거|폰|기기|노트북|태블릿)?\s*(?:싫|별로|말고|제외|안\s*좋|피하)|무겁지\s*않|벽돌폰/i
      : /가벼운|가볍|무게|휴대성|무거운\s*(?:건|거|폰|기기)?\s*(?:싫|별로|말고|제외|안\s*좋|피하)|무겁지\s*않|벽돌폰/i],
    ['display', isCommon ? /화면|디스플레이|주사율|화질|OLED/i : /화면|디스플레이|주사율/i]
  ];

  const emphasisAfter = /^(?:이|가|은|는|을|를|도|로|으로)?\s*(?:정말|진짜|아주|매우|겁나|존나|엄청|완전|무조건)?\s*(?:제일|가장|젤|최우선|무엇보다|1순위|일순위|핵심|중요|위주|중심|우선)/i;
  const emphasisBefore = /(?:(?:제일|가장|젤)\s*(?:중요한|좋은)?|최우선(?:은|으로)?|무엇보다|특히|무조건|1순위(?:는|로)?|일순위(?:는|로)?)\s*$/i;

  const hits = [];
  for (const [key, rx] of patterns) {
    if (!rx) continue;
    const m = rx.exec(t);
    if (!m) continue;
    const start = m.index;
    const end = start + m[0].length;
    const beforeSlice = t.slice(Math.max(0, start - 20), start);
    const afterSlice = t.slice(end, Math.min(t.length, end + 24));
    const emphasized = emphasisBefore.test(beforeSlice) || emphasisAfter.test(afterSlice);
    hits.push({ key, index: start, emphasized });
  }

  if (n.dislikesHeavy && !hits.some(h => h.key === 'portability')) {
    hits.push({ key: 'portability', index: t.length, emphasized: false });
  }

  hits.sort((a, b) => {
    if (a.emphasized !== b.emphasized) return a.emphasized ? -1 : 1;
    return a.index - b.index;
  });

  return hits.map(h => h.key);
}

module.exports = {
  GIFT_RECIPIENT_REGEX,
  EXPLICIT_UNLIMITED_BUDGET_REGEX,
  FOLDABLE_MODEL_REGEX,
  isGiftQuery,
  isFoldableModel,
  parseWaterResistanceRank,
  parseKoreanWordManCount,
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
  extractTargetGames
};
