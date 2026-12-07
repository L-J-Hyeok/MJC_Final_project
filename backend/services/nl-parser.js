'use strict';
const { USAGES, ADDITIONAL_USAGE_PATTERNS } = require('./usage-options');

// 순수 자연어 파싱·부정어·논리 충돌·소비 성향·페르소나 및 공통 사양 정규화 유틸리티
// (ai-adapter.js ↔ recommendation-validator.js 간 순환 참조 제거 및 정규식 단일화 목적)

const { extractTargetGames } = require('./game-requirements');
const { normalizeNaturalLanguage } = require('./nl-normalizer');

const KOREAN_DIGIT_MAP = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };

const GIFT_RECIPIENT_REGEX = /부모님|효도|어르신|할머니|할아버지|어머니|아버지|엄마|아빠|남편|아내|와이프|친구|조카|아이\s*(?:선물|쓸)|입학\s*선물|선물용/i;

const EXPLICIT_UNLIMITED_BUDGET_REGEX = /(?:가격|예산|돈|금액|비용)(?:은|는|이|에|도)?\s*(?:전혀\s*|크게\s*|1도\s*|진짜\s*)?(?:상관\s*없|관계\s*없|제한(?:이|은)?\s*없|무제한|무관|안\s*따지)|비싸도\s*(?:상관\s*없|괜찮|ㄱㅊ|됨|돼)|돈(?:은|이|도)?\s*얼마든지/;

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
  // 과거 기기 구매 금액 및 수리비·교체비·위약금·중고 시세·월 할부 금액을 현재 목표 예산으로 오인하지 않도록 정규화/제거
  let t = raw
    // 음수 금액("-50만원", "-100000원")은 유효 예산으로 오인하지 않도록 제거 ("100-150만원" 범위 기호는 보존)
    .replace(/(?:^|[\s,(])-\s*\d{1,9}(?:\.\d+)?\s*(?:만\s*원?|원)/g, ' ')
    // 8자리 초과 비현실적 원화("999999999원")가 앞 8자리만 잘려 파싱되지 않도록 제거
    .replace(/(?<!\d)\d{9,}\s*원/g, ' ')
    // 구어체 오타('마넌', '만언') -> '만원' 선변환
    .replace(/(?:마넌|만언)/g, '만원')
    // "24개월 할부로 월 4만원" -> 총액 환산("96만원")
    .replace(/(\d{1,2})\s*개월\s*(?:할부|약정)?(?:로|으로)?[^,.!?\n]{0,12}?월\s*(\d+(?:\.\d+)?)\s*만\s*원?/gi, (_, months, monthly) => `${Math.round(Number(months) * Number(monthly))}만원`)
    // 개월 수 없이 단독 "월 4만원" 표현은 일시불 총 예산 오인 방지
    .replace(/월\s*\d+(?:\.\d+)?\s*만\s*원?(?:\s*(?:정도|선|안팎|내외|전후|이하|미만|짜리))?/gi, ' ')
    // "중고로 50만원에 팔고 80만원 보태서" / "중고가 40만원 나온다는데 60만원 더 보태서" (뒤에 별도 총예산이 없으면 합산 금액으로 환산)
    .replace(/(?:중고(?:로|가|시세)?|보상\s*판매(?:로|가)?)\s*(\d{1,4}(?:\.\d+)?)\s*만\s*원?(?:에|으로)?\s*(?:팔고|넘기고|받고|나온다는데|나오는데|받는데)\s*(\d{1,4}(?:\.\d+)?)\s*만\s*원?(?:을|를|정도|쯤)?\s*(?:더\s*)?(?:보태|더해|추가)(?:서|해)?(?!\s*\d{1,4}\s*만)/gi, (_, a, b) => `${Math.round(Number(a) + Number(b))}만원`)
    // "중고로 50만원에 팔고 80만원 보태서 130만원 이하"처럼 별도 총예산이 뒤따르는 경우 앞부분 제거
    .replace(/(?:중고(?:로)?|보상\s*판매(?:로)?)\s*\d{1,4}(?:\.\d+)?\s*만\s*원?(?:에|으로)?\s*(?:팔고|넘기고|받고)(?:\s*\d{1,4}(?:\.\d+)?\s*만\s*원?(?:을|를|정도|쯤)?\s*(?:보태|더해|추가)(?:서|해)?)?/gi, ' ')
    .replace(/(?:작년|재작년|예전|옛날|기존|원래|\d+\s*년\s*전)에?\s*(?:약\s*)?(?:\d{1,4}(?:\.\d+)?\s*만\s*원?|\d[\d,]*\s*원)(?:에|으로|쯤|정도)?\s*(?:주고\s*산|구매한|샀던|산|쓰던|쓰는)/gi, ' ')
    .replace(/(?:수리비|교체비|액정비|배터리\s*교체(?:비|비용)?|위약금|할부금|중고(?:가|시세|판매가)?|보상\s*판매(?:가)?)(?:가|이|은|는|만|도)?\s*(?:약\s*)?(?:\d{1,4}(?:\.\d+)?\s*만\s*원?|\d[\d,]*\s*원)(?:\s*(?:나온|나와|든|들어|받|정도|쯤|짜리))?/gi, ' ')
    .replace(/(?<!\d)(\d{2,3})\s*장(?=\s*(?:정도|선|안팎|내외|전후|이하|미만|안쪽|안짝|언더|까지|에|으로|이면|대|$))/g, '$1만원')
    .replace(/(?<!\d)(\d)\s*백\s*(\d)\s*십\s*만\s*원?/g, (_, h, d) => `${Number(h) * 100 + Number(d) * 10}만원`)
    .replace(/(?<!\d)(\d)\s*백\s*만\s*원?/g, (_, h) => `${Number(h) * 100}만원`)
    .replace(/(?<!\d)(\d)\s*십\s*(\d)\s*만\s*원?/g, (_, d, u) => `${Number(d) * 10 + Number(u)}만원`)
    .replace(/(?<!\d)(\d)\s*십\s*만\s*원?/g, (_, d) => `${Number(d) * 10}만원`)
    // 한글 수사 금액("이백만원대", "이백만원으로", "백오십만원 이하", "팔십만원")을 아라비아 숫자("200만원대", "150만원")로 정규화
    .replace(/(?<![\d가-힣])((?:(?:일|이|삼|사|오|육|칠|팔|구)?백(?:\s*(?:(?:일|이|삼|사|오|육|칠|팔|구)?십)?(?:\s*(?:일|이|삼|사|오|육|칠|팔|구))?)?|(?:일|이|삼|사|오|육|칠|팔|구)?십(?:\s*(?:일|이|삼|사|오|육|칠|팔|구))?)\s*만(?:\s*원)?|(?:일|이|삼|사|오|육|칠|팔|구)\s*만\s*원)(?=\s|$|[,.!?~-]|대|으로|로|에|짜리|이하|미만|이상|초과|초반|중반|후반|안팎|전후|내외|정도|까지|언더|선)/g, (full) => {
      const numPart = full.replace(/\s*만(?:\s*원)?\s*$/, '').replace(/\s+/g, '');
      const manCount = parseKoreanWordManCount(numPart);
      return manCount !== null ? `${manCount}만원` : full;
    });

  // 경량 절 전처리(Clause Pre-Filter): 뒤에 최종 결정 금액이 존재할 때만 앞쪽 가정절·철회절을 제거
  const condStripped = t.replace(/(?:만약\s*)?\d{1,4}(?:\.\d+)?\s*만\s*원?\s*(?:이|가)?\s*(?:넘으면|넘는다면|넘을\s*경우|초과하면|초과한다면|비싸면|이상이면)/gi, ' ');
  if (condStripped !== t && /\d{1,4}(?:\.\d+)?\s*만\s*원?|\d[\d,]{4,}\s*원/.test(condStripped)) {
    t = condStripped;
  }
  const retractedStripped = t.replace(/\d{1,4}(?:\.\d+)?\s*만\s*원?\s*(?:짜리\s*)?(?:사려다가|보려다가|생각하다가|고민하다가|하려다가)/gi, ' ');
  if (retractedStripped !== t && /\d{1,4}(?:\.\d+)?\s*만\s*원?|\d[\d,]{4,}\s*원/.test(retractedStripped)) {
    t = retractedStripped;
  }
  const finalDecisionMatch = t.match(/(?:결국|최종(?:적으로)?)\s*([^.!?\n]*\d{1,4}(?:\.\d+)?\s*만\s*원?[^.!?\n]*)/i);
  if (finalDecisionMatch && finalDecisionMatch[1]) {
    t = finalDecisionMatch[1];
  }

  // 1a. 명시적 최소~최대 문구 ("80만원 이상 130만원 이하", "100만원 넘고 150만원 이하", "최소 80만원 최대 130만원")
  const minMaxManMatch = t.match(/(?:최소\s*)?(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:(?:이상|초과|넘고|넘는|넘어|넘게|부터)[\s,]*(?:최대\s*)?|[\s,]*최대\s*)(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:이하|미만|까지|안쪽|안짝|내외|선|정도|맥스|최대)?/);
  if (minMaxManMatch) {
    const a = Math.round(Number(minMaxManMatch[1]) * 10000);
    const b = Math.round(Number(minMaxManMatch[2]) * 10000);
    return { minKrw: Math.min(a, b), maxKrw: Math.max(a, b) };
  }

  // 1b. 기호/조사 범위 표현 ("100~150만원", "120에서 150만 원", "100만~150만", "120에서150 사이로")
  const rangeManMatch = t.match(/(\d{1,4}(?:\.\d+)?)\s*(?:만\s*원?\s*)?(?:~|-|에서|부터)\s*(\d{1,4}(?:\.\d+)?)\s*(?:만\s*원?|(?:\s*사이)(?:로|에)?)/);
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
  if (!/(?:이하|미만|까지|언더|밑으로|안쪽|안짝|맥스|최대|이내|안으로)/.test(t)) {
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

  // 3b. 근사 예산 표현 ("100만원 안팎", "100만원 전후", "100만원 내외", "100만원 정도")
  // 엄격 상한 표현(이하/미만/언더/안짝/맥스/최대/까지/이내/안으로)이 없을 때만 ±8% 완충 구간 부여
  if (!/(?:이하|미만|까지|언더|밑으로|안쪽|안짝|맥스|최대|이내|안으로)/.test(t)) {
    const approxManMatch = t.match(/(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:안팎|전후|내외|정도)/);
    if (approxManMatch) {
      const baseKrw = Math.round(Number(approxManMatch[1]) * 10000);
      if (baseKrw >= 10000) {
        const cushion = Math.min(150000, Math.max(10000, Math.round((baseKrw * 0.08) / 10000) * 10000));
        return { minKrw: Math.max(10000, baseKrw - cushion), maxKrw: baseKrw + cushion, approximate: true };
      }
    }
  }

  // 4. 일반 만원 표현 ("150만원", "150만 원", "120.5만원", "150만 이하/언더/맥스/안쪽/선/정도")
  // "친구가 100만원짜리 쓰는데 저는 150만원 이하"처럼 타인 비교 금액을 배제하고 본인/상한 예산을 우선
  const selfBudgetText = t.replace(/(?:친구가|동생이|형이|누나가|언니가|오빠가|엄마가|아빠가|남이|지인이|다른\s*사람이)\s*[^,.!?\n]{0,20}?\d+(?:\.\d+)?\s*만\s*원?\s*(?:짜리|제품|폰|모델)?[^,.!?\n]{0,16}?(?:쓰는데|쓰고|샀는데|사용하는데|인데|이고)/g, ' ');
  const explicitCapManMatch = selfBudgetText.match(/(\d{1,4}(?:\.\d+)?)\s*만\s*원?\s*(?:이하|미만|까지|언더|밑으로|안쪽|안짝|이내|안으로|맥스|최대)/);
  if (explicitCapManMatch) return { minKrw: null, maxKrw: Math.round(Number(explicitCapManMatch[1]) * 10000) };
  const eokManMatch = selfBudgetText.match(/(\d{1,4}(?:\.\d+)?)\s*만\s*(?:원\s*(?:안팎|전후|내외|선|정도|까지|언더|밑으로|이하|미만|이내|안으로|맥스|최대)?|(?:안팎|전후|내외|선|정도|까지|언더|밑으로|이하|미만|이내|안으로|맥스|최대)|원)/);
  if (eokManMatch) return { minKrw: null, maxKrw: Math.round(Number(eokManMatch[1]) * 10000) };

  // 4b. "예산 150", "맥스 150만", "예산 120 정도", "최대 140으로"처럼 '만/원'이 생략된 예산 문맥 표현
  const contextManMatch = t.match(/(?:예산|최대|맥스|상한)(?:은|이|을)?\s*(\d{2,3})\s*(?:만|까지만|까지|언더|이하|정도|선|안팎|내외|전후|으로|로)(?!\s*(?:g|그램|GB|기가|Hz|헤르츠|인치|mm|W|시간))/i);
  if (contextManMatch) {
    const baseKrw = Number(contextManMatch[1]) * 10000;
    if (/(?:정도|안팎|내외|전후)/.test(contextManMatch[0]) && !/(?:이하|미만|까지|언더|최대|맥스|상한)/.test(t)) {
      const cushion = Math.min(150000, Math.max(10000, Math.round((baseKrw * 0.08) / 10000) * 10000));
      return { minKrw: Math.max(10000, baseKrw - cushion), maxKrw: baseKrw + cushion, approximate: true };
    }
    return { minKrw: null, maxKrw: baseKrw };
  }

  // 4c. 문맥상 '만/원'이 생략된 단독 근사/상한 예산 ("150 정도 롤 발로란트...", "120 선에서...", "150 안 넘게...")
  const bareApproxManMatch = t.match(/(?:^|[\s,])(\d{2,3})\s*(?:정도|선(?:에서)?|안팎|내외|전후|언더|안쪽|안짝|이하|미만|밑으로|아래로|안\s*넘(?:게|는|도록)?|넘지\s*않(?:게|는)?)(?!\s*(?:g|그램|GB|기가|Hz|헤르츠|인치|mm|W|시간|프레임|fps|%|퍼센트|명|개|년|개월|일|살|세))/i);
  if (bareApproxManMatch) {
    const num = Number(bareApproxManMatch[1]);
    if (num >= 20 && num <= 900) {
      return { minKrw: null, maxKrw: num * 10000 };
    }
  }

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

  // 7. 달러(USD) 금액 표현 ("under $1000", "$1,200", "1000달러", "1000불") -> 원화 근사 환산 (1 USD ≈ 1,400 KRW)
  const usdMatch = t.match(/\$\s*(\d{1,4}(?:,\d{3})*(?:\.\d+)?)|(\d{1,4}(?:,\d{3})*(?:\.\d+)?)\s*(?:usd|달러|불)/i);
  if (usdMatch) {
    const usd = Number(String(usdMatch[1] || usdMatch[2]).replace(/,/g, ''));
    if (Number.isFinite(usd) && usd >= 50 && usd <= 20000) {
      const approxKrw = Math.round((usd * 1400) / 10000) * 10000;
      return { minKrw: null, maxKrw: approxKrw };
    }
  }

  return { minKrw: null, maxKrw: null };
}

function parseKoreanBudgetKrw(text) {
  return parseBudgetRangeKrw(text).maxKrw;
}

function parseRamGb(text) {
  const t = String(text || '');
  const slashMatch = t.match(/\b(8|12|16|18|24|32|36|48|64)\s*\/\s*(?:128|256|512|1024)\s*(?:GB|기가|G)?|(?:128|256|512|1024)\s*\/\s*(8|12|16|18|24|32|36|48|64)\s*(?:GB|기가|G)?/i);
  if (slashMatch) return Number(slashMatch[1] || slashMatch[2]);
  const ramMatch = t.match(/(?:RAM|램|메모리)\s*(?:은|는|이|가|용량)?\s*(?:최소\s*)?(8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가|G)?|(8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가|G)\s*(?:RAM|램|메모리)/i);
  return ramMatch ? Number(ramMatch[1] || ramMatch[2]) : null;
}

function parseStorageGb(text) {
  const t = String(text || '')
    // 현재 보유 기기 용량 언급("지금 512기가 쓰는데...", "현재 용량도 128기가라 꽉 찼어요")을 희망 최소 용량으로 오인하지 않도록 제거
    .replace(/(?:지금|현재|기존|원래)(?:\s*(?:쓰는|사용\s*중인))?(?:\s*(?:폰|기기|노트북|태블릿|용량|저장\s*공간))?(?:은|는|이|가|도)?\s*(?:64|128|256|512|1024)\s*(?:GB|기가바이트|기가|G)?\s*(?:라|라서|인데|인데도|쓰는데|사용\s*중|밖에|뿐)/gi, ' ');
  const slashMatch = t.match(/\b(?:8|12|16|18|24|32|36|48|64)\s*\/\s*(128|256|512|1024)\s*(?:GB|기가|G)?|(128|256|512|1024)\s*\/\s*(?:8|12|16|18|24|32|36|48|64)\s*(?:GB|기가|G)?/i);
  if (slashMatch) return Number(slashMatch[1] || slashMatch[2]);
  const withoutRam = t.replace(/(?:RAM|램|메모리)\s*(?:은|는|이|가|용량)?\s*(?:최소\s*)?(?:8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가|G)?|(?:8|12|16|18|24|32|36|48|64)\s*(?:GB|기가바이트|기가|G)\s*(?:RAM|램|메모리)/gi, ' ');
  const tbMatches = [...withoutRam.matchAll(/(1|2|4)\s*(?:TB|테라바이트|테라)|(?:일|이|사)\s*테라/gi)].map(m => {
    if (m[1]) return Number(m[1]) * 1024;
    if (/이\s*테라/.test(m[0])) return 2048;
    if (/사\s*테라/.test(m[0])) return 4096;
    return 1024;
  });
  const gbMatches = [...withoutRam.matchAll(/(64|128|256|512|1024)\s*(?:GB|기가바이트|기가|G(?![a-zA-Z0-9]))|(?:용량|저장\s*공간|SSD|스토리지)\s*(?:은|는|이|가)?\s*(?:최소\s*)?(64|128|256|512|1024)(?!\s*(?:만|원|g|그램|Hz))/gi)]
    .map(m => Number(m[1] || m[2]));
  const all = [...tbMatches, ...gbMatches];
  return all.length ? Math.max(...all) : null;
}

function parseMaxWeightG(text) {
  const t = String(text || '');
  const weightGMatch = t.match(/([1-9][0-9]{1,3})\s*(?:g|그램)\s*(?:이하|미만|안쪽|안짝|내외|언더|밑으로|넘지\s*않|안\s*넘)/i);
  if (weightGMatch) return Number(weightGMatch[1]);
  const weightKgMatch = t.match(/(\d+(?:\.\d+)?)\s*(?:kg|킬로그램|킬로|키로)\s*(?:이하|미만|안쪽|안짝|내외|언더|밑으로|넘지\s*않|안\s*넘)/i);
  if (weightKgMatch) return Math.round(Number(weightKgMatch[1]) * 1000);
  if (/1\s*(?:kg|킬로|키로)\s*대\s*(?:초반|가벼운)/i.test(t)) return 1350;
  return null;
}

function parseMinRefreshHz(text) {
  const t = String(text || '')
    // 현재 기기 주사율 불만("주사율이 60Hz라 피곤해요")은 희망 주사율에서 제외
    .replace(/(?:지금|현재|기존|주사율이?)?\s*(?:60|90)\s*(?:Hz|헤르츠)\s*(?:라|라서|여서|인데|밖에|뿐)/gi, ' ');
  const matches = [...t.matchAll(/(60|90|120|144|165|240)\s*(?:Hz|헤르츠)|주사율\s*(?:은|는|이|가)?\s*(?:최소\s*)?(60|90|120|144|165|240)/gi)]
    .map(m => Number(m[1] || m[2]))
    .filter(Number.isFinite);
  if (matches.length) return Math.max(...matches);
  if (/고주사율|부드러운\s*주사율/i.test(t)) return 120;
  return null;
}

function detectConcededAxes(text) {
  const { normalizedText } = normalizeNaturalLanguage(text);
  const t = `${normalizedText} ${String(text || '')}`;
  const conceded = new Set();

  const concedeVerb = String.raw`(?:은|는|이|가|을|를|도)?\s*(?:좀\s*)?(?:크게\s*|별로\s*|전혀\s*|1도\s*|진짜\s*|절대\s*)?(?:상관\s*없|관계\s*없|신경\s*안\s*(?:쓰|써)|안\s*중요|중요하지\s*않|포기|무관|괜찮|안\s*따지|안\s*봄|안\s*봐|필요\s*없)`;

  // 1. Portability / weight conceded ("무거워도 상관없어", "무게는 포기", "휴대성 안 중요", "거치해두고 쓸 거라")
  if (
    new RegExp(String.raw`(?:무게|휴대성|크기|두께)` + concedeVerb, 'i').test(t) ||
    /(?:좀\s*|약간\s*|다소\s*|크고\s*)?무거워도\s*(?:돼|됨|괜찮|상관\s*없|관계\s*없|좋아|무관|신경\s*안)|집에서만\s*(?:쓸|사용|두고)|거치해\s*두고\s*(?:쓸|사용)/i.test(t)
  ) {
    conceded.add('portability');
  }

  // 2. Camera conceded ("카메라는 상관없어", "사진은 안 중요", "카메라 포기")
  if (
    new RegExp(String.raw`(?:카메라|사진|촬영|화소)` + concedeVerb, 'i').test(t) ||
    /(?:카메라|사진)(?:은|는|이|가|도)?\s*(?:거의\s*|전혀\s*|별로\s*)?(?:안\s*(?:찍|쓰|써)|찍지\s*않)/i.test(t)
  ) {
    conceded.add('camera');
  }

  // 3. Battery conceded ("배터리는 상관없어", "충전기 꽂고 쓸 거라", "상시 전원")
  if (
    new RegExp(String.raw`(?:배터리|사용\s*시간|충전)` + concedeVerb, 'i').test(t) ||
    /(?:충전기|어댑터|전원)\s*(?:항상\s*|계속\s*)?꽂고\s*(?:쓸|사용)|상시\s*전원/i.test(t)
  ) {
    conceded.add('battery');
  }

  // 4. Display conceded ("화면은 상관없어", "주사율 안 중요", "화질 포기")
  if (new RegExp(String.raw`(?:화면(?:\s*크기)?|디스플레이|주사율|화질)` + concedeVerb, 'i').test(t)) {
    conceded.add('display');
  }

  // 5. Performance conceded ("성능은 상관없어", "고사양 필요 없어")
  if (new RegExp(String.raw`(?:성능|고사양|칩셋|스펙|속도)` + concedeVerb, 'i').test(t)) {
    conceded.add('performance');
  }

  // 6. Price conceded ("비싸도 괜찮아", "비싸더라도", "가격은 상관없어", "돈 좀 나가더라도")
  if (
    new RegExp(String.raw`(?:가격|돈|비용|금액)` + concedeVerb, 'i').test(t) ||
    /(?:좀\s*|조금\s*|다소\s*)?비싸(?:더라도|도\s*(?:괜찮|돼|됨|상관\s*없|무관|좋))|(?:돈|가격)(?:이|은|는)?\s*(?:좀\s*)?(?:나가더라도|들더라도|높아도|비싸도)/i.test(t)
  ) {
    conceded.add('price');
  }

  return conceded;
}

function detectNegations(text) {
  const { normalizedText } = normalizeNaturalLanguage(text);
  const t = normalizedText;
  const negatedBrands = new Set();
  const negatedOs = new Set();
  const negatedUsages = new Set();

  // 절 경계(쓰는데/쓰고/사용/유저/인데/이고/호환/연동)를 넘어 다른 브랜드의 부정어('말고')를 가로채지 않도록 차단
  const negGap = String.raw`(?:(?!(?:쓰는데|쓰고|사용|유저|인데|이고|호환|연동))[^,.!?\n]){1,20}?\s+`;
  const negSuffix = String.raw`(?:\s*(?:꺼|거|것|쪽|브랜드|회사|워치|탭|북|버즈|폰|시리즈|프로|에어|울트라|맥스|플러스|모델|기기|제품))?(?:은|는|이|가|을|를|만)?\s*(?:` + negGap + String.raw`)?(?:빼\s*(?:줘|주|자|고)|말고|대신|제외|싫|비선호|별로|아니면\s*(?:됨|돼|괜찮|상관\s*없|좋)|아닌|아니고|안\s*(?:쓰|써|사|살|좋|선호|맞|됨|돼|되)|불가|피하|거르고|보다는?|보단)`;
  const brandNegPatterns = [
    ['samsung', new RegExp(String.raw`(?:삼성|갤럭시|갤탭|갤북|버즈|갤워치)` + negSuffix, 'i')],
    ['apple', new RegExp(String.raw`(?:애플|아이폰|아이패드|아패|맥북|맥프|애플\s*워치|에어팟|\bapple\b|\biphone\b|\bipad\b|\bmacbook\b|\bairpods\b)` + negSuffix, 'i')],
    ['lg', new RegExp(String.raw`(?:\bLG\b|엘지|그램|울트라기어)` + negSuffix, 'i')],
    ['lenovo', new RegExp(String.raw`(?:레노버|씽크패드|아이디어패드|요가\s*슬림|리전)` + negSuffix, 'i')],
    ['asus', new RegExp(String.raw`(?:아수스|에이수스|\bASUS\b|젠북|비보북|제피러스|\bTUF\b|터프)` + negSuffix, 'i')],
    ['hp', new RegExp(String.raw`(?:\bHP\b|에이치피|오멘|\bOMEN\b|빅터스|\bVictus\b|스펙터|파빌리온|엔비)` + negSuffix, 'i')],
    ['dell', new RegExp(String.raw`(?:\bDell\b|델|\bXPS\b|인스피론|래티튜드|에일리언웨어)` + negSuffix, 'i')],
    ['acer', new RegExp(String.raw`(?:\bAcer\b|에이서|스위프트|프레데터|니트로)` + negSuffix, 'i')],
    ['msi', new RegExp(String.raw`(?:\bMSI\b|엠에스아이|스텔스|프레스티지|카타나|사이보그)` + negSuffix, 'i')],
    ['sony', new RegExp(String.raw`(?:소니|\bSONY\b|링크버즈|wf-1000|xm5|xm6)` + negSuffix, 'i')],
    ['bose', new RegExp(String.raw`(?:보스|\bBOSE\b|qc\s*ultra|콰이어트\s*컴포트)` + negSuffix, 'i')],
    ['sennheiser', new RegExp(String.raw`(?:젠하이저|모멘텀)` + negSuffix, 'i')],
    ['jbl', new RegExp(String.raw`(?:\bJBL\b|플립\s*7|\bflip\s*7\b|붐박스)` + negSuffix, 'i')],
    ['harman kardon', new RegExp(String.raw`(?:하만\s*카돈|\bHarman\s*Kardon\b|오닉스\s*스튜디오|고\s*플레이|사운드스틱)` + negSuffix, 'i')],
    ['marshall', new RegExp(String.raw`(?:마샬|\bmarshall\b)` + negSuffix, 'i')],
    ['xiaomi', new RegExp(String.raw`(?:샤오미|홍미|레드미|포코|\bxiaomi\b|\bredmi\b|\bpoco\b)` + negSuffix, 'i')],
    ['motorola', new RegExp(String.raw`(?:모토로라|레이저|\bmotorola\b)` + negSuffix, 'i')],
    ['huawei', new RegExp(String.raw`(?:화웨이|\bhuawei\b)` + negSuffix, 'i')],
    ['nothing', new RegExp(String.raw`(?:낫싱|\bnothing\b)` + negSuffix, 'i')]
  ];
  // ① 동일 브랜드 내 등급(티어)만 제외하는 표현("갤럭시 울트라 말고 기본형", "아이폰 프로 말고 일반 모델") 및
  // ② 이중부정 필수 표현("애플 아니면 안 써요", "소니 아니면 안 써", "LG 아니면 안 살건데", "갤럭시 아니면 절대 안 됨")은 브랜드 제외 대상에서 제거
  const tForBrandNeg = t
    .replace(/(?:삼성|갤럭시|애플|아이폰|아이패드|맥북)\s*(?:울트라|프로\s*맥스|프로|맥스|플러스|미니|에어|FE)(?:은|는|이|가|을|를)?\s*(?:말고|빼고|제외|아닌)\s*(?:기본형?|일반\s*(?:모델)?|에어|미니|플러스|프로)/gi, ' ')
    .replace(/(?:삼성|갤럭시|애플|아이폰|아이패드|맥북|\bLG\b|엘지|소니|\bSONY\b|레노버|보스|젠하이저|\bJBL\b)(?:꺼|거)?(?:만)?\s*아니면\s*(?:절대\s*)?(?:안\s*(?:쓰|써|사|살|됨|돼)|못\s*(?:쓰|써))/gi, ' ');
  for (const [brand, rx] of brandNegPatterns) {
    if (rx.test(tForBrandNeg)) negatedBrands.add(brand);
  }
  if (/중국\s*(?:브랜드|폰|회사|기업|제품|모델|기기)?(?:은|는|이|가|을|를)?\s*(?:빼고|말고|제외|싫|비선호|별로|안\s*(?:쓰|써|사|살|좋)|피하|거르고)/i.test(t)) {
    negatedBrands.add('lenovo');
    negatedBrands.add('xiaomi');
    negatedBrands.add('huawei');
    negatedBrands.add('motorola');
  }
  // 브랜드 전환 구문 ("갤럭시 S22 쓰다가 아이폰으로 넘어가고 싶어요" / "아이폰 13 쓰는데 갤럭시로 바꿀까" / "맥북 쓰다가 윈도우로 넘어갈건데")
  if (/(?:삼성|갤럭시)(?:\s*[A-Za-z0-9+]+){0,2}\s*(?:쓰다가|사용하다가|쓰고\s*있는데|쓰는데)[^,.!?\n]{0,24}(?:애플|아이폰)(?:으로|로)?\s*(?:넘어가|넘어갈|갈아타|갈아탈|바꾸|바꿀|이동)/i.test(t)) {
    negatedBrands.add('samsung');
  }
  if (/(?:애플|아이폰|아이패드|맥북|에어팟)(?:\s*[A-Za-z0-9+]+){0,2}\s*(?:쓰다가|사용하다가|쓰고\s*있는데|쓰는데)[^,.!?\n]{0,24}(?:삼성|갤럭시|갤탭|윈도우|소니|보스|엘지|\bLG\b)(?:으로|로)?\s*(?:넘어가|넘어갈|갈아타|갈아탈|바꾸|바꿀|이동)/i.test(t)) {
    negatedBrands.add('apple');
  }

  const osNegPatterns = [
    ['android', /(?:안드로이드|\bandroid\b)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋)|보다는?|보단)/i],
    ['ios', /(?:iOS|아이오에스|iPadOS|아이패드OS)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋)|보다는?|보단)/i],
    ['windows', /(?:윈도우|\bwindows\b)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋)|보다는?|보단)/i],
    ['macos', /(?:맥OS|\bmacos\b)(?:은|는|이|가|만)?\s*(?:빼고|말고|제외|싫|별로|아닌|아니고|안\s*(?:쓰|써|좋)|보다는?|보단)/i]
  ];
  for (const [os, rx] of osNegPatterns) {
    if (rx.test(t)) negatedOs.add(os);
  }

  const usageNegPatterns = [
    ['gaming', /(?:게임|게이밍|고사양\s*게임)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*|절대\s*|아예\s*)?(?:안\s*(?:해|함|하|돌리|즐기|중요)|하지\s*않|말고|제외|필요\s*없|관심\s*없)/i],
    ['camera', /(?:카메라|사진|촬영)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*|절대\s*|아예\s*)?(?:안\s*(?:찍|쓰|써|중요|해|함|하)|찍지\s*않|하지\s*않|말고|제외|필요\s*없|관심\s*없)/i],
    ['coding', /(?:코딩|개발|프로그래밍)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*|절대\s*|아예\s*)?(?:안\s*(?:해|함|하|중요)|하지\s*않|말고|제외|필요\s*없)/i],
    ['video', /(?:유튜브|영상|동영상|넷플릭스|OTT)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*|절대\s*|아예\s*)?(?:안\s*(?:보|봐|봄|해|함|하)|보지\s*않|말고|제외|필요\s*없)/i],
    ['work', /(?:업무|문서\s*작업|회사\s*일)(?:은|는|이|가|을|를|도)?\s*(?:거의\s*|전혀\s*|별로\s*|절대\s*|아예\s*)?(?:안\s*(?:해|함|하)|하지\s*않|말고|제외|필요\s*없)/i]
  ];
  for (const [key, pattern] of Object.entries(ADDITIONAL_USAGE_PATTERNS)) {
    usageNegPatterns.push([key, new RegExp(`(?:${pattern})(?:은|는|이|가|을|를|도)?\\s*(?:거의\\s*|전혀\\s*|별로\\s*|절대\\s*|아예\\s*)?(?:안\\s*(?:해|함|하|듣|들어|중요)|하지\\s*않|듣지\\s*않|말고|제외|필요\\s*없|관심\\s*없)`, 'i')]);
  }
  for (const [u, rx] of usageNegPatterns) {
    if (rx.test(t)) negatedUsages.add(u);
  }

  const dislikesHeavy = /무거운\s*(?:건|거|폰|기기|노트북|태블릿)?\s*(?:(?:절대|진짜|정말|너무)\s+)?(?:싫|극혐|별로|말고|제외|안\s*좋|피하)|무겁지\s*않|벽돌폰\s*(?:싫|극혐|말고|제외)|손목\s*아픈\s*(?:건|거)?\s*싫/i.test(t);
  const excludesBudgetTier = /(?:보급형|보급기|엔트리급?|저가형|저가폰|A\s*시리즈|FE\s*(?:모델|시리즈)?)(?:은|는|이|가|을|를)?\s*(?:(?:절대|진짜|정말|너무)\s+)?(?:말고|제외|빼고|싫|극혐|거르고|아닌)/i.test(t);
  const excludesFoldable = /(?:폴더블|플립|폴드|접히는\s*(?:폰|스마트폰|모델))(?:은|는|이|가|을|를)?\s*(?:(?:절대|진짜|정말|너무)\s+)?(?:말고|제외|빼고|싫|극혐|거르고|아닌)/i.test(t);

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
  if (/(?:거치대|파우치|스트랩|시계줄|보호필름|강화유리|보조배터리|어댑터|이어팁|쿨링패드|노트북\s*쿨러|(?:스마트폰|휴대폰|핸드폰|아이폰|갤럭시|태블릿|아이패드|노트북|맥북|워치|이어폰|에어팟|버즈)\s*케이스)/i.test(t) && !/케이스\s*(?:크기|사이즈|mm)/i.test(t)) {
    out.push('액세서리/주변기기(거치대·케이스·파우치·스트랩 등) 단독 추천 미지원');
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

  if (category === 'laptop' && hard.require_discrete_gpu && (os === 'macos' || (brands.length === 1 && brands[0] === 'apple'))) {
    conflictUncertainties.push('macOS(MacBook) 라인업은 NVIDIA/AMD 외장 GPU(RTX/Radeon RX) 구성을 지원하지 않습니다.');
    conflictQuestions.push('외장 그래픽(RTX 등) 필수 조건과 MacBook/macOS 선호 중 어느 쪽을 우선할까요?');
  }

  if (Number.isInteger(hard.budget_min_krw) && Number.isInteger(hard.budget_max_krw) && hard.budget_min_krw > hard.budget_max_krw) {
    conflictUncertainties.push('최소 예산이 최대 예산보다 크게 설정되었습니다.');
    conflictQuestions.push('예산 범위(최소~최대 금액)를 다시 확인해 주세요.');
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
  const { normalizedText: t, signals } = normalizeNaturalLanguage(text);
  const premiumPattern = /(?:돈|가격|비용)(?:을|이|은)?\s*(?:좀\s*|조금\s*)?(?:더|많이)\s*(?:주더라도|쓰더라도|내더라도|들더라도|들이더라도)|가격(?:이|은)?\s*(?:좀\s*)?(?:비싸더라도|나가더라도|높더라도)|비싸도\s*(?:되니|좋으니|상관없|괜찮)|비싼\s*(?:거|걸로|폰|모델|노트북|태블릿|워치|이어폰|스피커|기기)|가성비\s*(?:말고|보단|보다는|아닌|필요\s*없)|예산\s*(?:안에서\s*)?(?:꽉\s*채워|최대한\s*써서)|최고급|최상급|하이엔드|끝판왕|타협\s*없|(?:더\s*(?:좋은|나은)|최신\s*(?:폰|모델|기종|제품|걸로)|상위\s*(?:모델|라인업|기종)|플래그십)|(?<!(?:배터리|카메라|사진|화질|화면|디스플레이|성능|음질|노캔|출력|휴대성|가성비)(?:가|이|은|는|도)?\s*)(?:제일|가장)\s*좋은\s*(?:거|걸로|폰|모델|기기)/i;
  const budgetSaverPattern = /무조건\s*(?:제일\s*|가장\s*)?(?:싼|저렴한)|(?:제일|가장)\s*(?:싼|저렴한)\s*(?:거|걸로|것|폰|모델|노트북|태블릿|워치|이어폰|스피커|기기)?|최저가\s*(?:위주|우선|로|만)|돈\s*(?:최대한\s*)?아끼|최대한\s*(?:싸게|저렴하게)|일단\s*싼\s*(?:거|걸로)/i;

  const range = parseBudgetRangeKrw(text);
  const isBandOnly = /\d{1,4}\s*만\s*원?\s*(?:초반|중반|후반|대)/.test(t) && !/(?:이상|부터|~|-|에서)\s*\d/.test(t);
  const budgetTierMinTriggered = Boolean(
    !isBandOnly &&
    !range.approximate &&
    range.minKrw !== null &&
    range.maxKrw !== null &&
    range.minKrw >= 500000 &&
    range.minKrw >= range.maxKrw * 0.55 &&
    !/가성비|저렴|최저가|싼|실속|아끼/i.test(t)
  );
  const excludesBudget = detectNegations(t).excludesBudgetTier;

  const hasPremium = premiumPattern.test(t) || signals.priceIntentHint === 'premium';
  const hasSaver = budgetSaverPattern.test(t) || signals.priceIntentHint === 'budget_saver';
  const hasValueWord = /가성비|저렴|최저가|싼|싸게|실속|아끼/i.test(t);
  const superlativeQuality = /(?:카메라|사진|화질|성능|게임)(?:가|이|은|는|도)?\s*(?:제일|가장)\s*좋은|콘서트\s*직캠|야간\s*(?:사진|촬영)\s*(?:좋은|잘)|최고\s*(?:성능|화질|카메라)/i.test(t);
  if (hasPremium && !hasSaver) return 'premium';
  if (hasSaver && !hasPremium) return 'budget_saver';
  if ((excludesBudget || budgetTierMinTriggered || superlativeQuality) && !hasValueWord) return 'premium';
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

  if (/프리미어|애프터이펙트|다빈치\s*리졸브|파이널컷|포토샵|라이트룸|프로크리에이트|클립스튜디오|블렌더|오토캐드|\bCAD\b|웹툰\s*작가|그림용|드로잉|일러스트|굿노트|삼성노트|노타빌리티|PDF\s*필기|강의\s*필기|수업\s*필기|필기용|필기하려/i.test(t)) {
    if (/프리미어|애프터이펙트|다빈치\s*리졸브|파이널컷|포토샵|라이트룸|프로크리에이트|클립스튜디오|블렌더|오토캐드|\bCAD\b|웹툰\s*작가|그림용|드로잉|일러스트/i.test(t)) {
      addUsage('camera');
      addPriority('performance');
      addPriority('display');
    }
    addUsage('work');
    if (/프로크리에이트|애플\s*펜슬/i.test(t) && category === 'tablet' && !n.negatedBrands.has('apple') && !n.negatedOs.has('ios')) {
      inferredFlags.prefer_apple = true;
    }
    if (/삼성노트|S펜/i.test(t) && category === 'tablet' && !n.negatedBrands.has('samsung') && !n.negatedOs.has('android')) {
      inferredFlags.prefer_samsung = true;
    }
    if (category === 'tablet' && /프로크리에이트|클립스튜디오|웹툰\s*작가|그림용|드로잉|일러스트|굿노트|삼성노트|노타빌리티|PDF\s*필기|강의\s*필기|수업\s*필기|필기용|필기하려/i.test(t)) {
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
    (category === 'smartwatch' && /(?:(?:여자|얇은|가는|가느다란)\s*손목|손목\s*(?:이\s*)?(?:얇|가늘|작)|작은\s*워치|40\s*mm|41\s*mm)/i.test(t)) ||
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
  const { normalizedText } = normalizeNaturalLanguage(text);
  const t = normalizedText;
  if (!t.trim()) return [];
  const n = neg || detectNegations(t);
  const conceded = detectConcededAxes(text);

  const isCommon = category !== 'smartphone';
  const patterns = [
    ['battery', !conceded.has('battery') ? (isCommon ? /배터리|오래\s*가는|장시간/i : /배터리|오래\s*가는/i) : null],
    ['camera', (!n.negatedUsages.has('camera') && !conceded.has('camera')) ? /카메라|사진/i : null],
    ['performance', !conceded.has('performance') ? (isCommon
      ? (!n.negatedUsages.has('gaming') ? /성능|속도|칩셋|고출력|음질|고사양|버벅|느려|느림|렉|끊겨|끊기|끊김|뜨거|발열|프레임|쾌적/i : /성능|속도|칩셋|고출력|음질|버벅|느려|느림|렉|끊겨|끊기|끊김|뜨거|발열|쾌적/i)
      : (!n.negatedUsages.has('gaming') ? /성능|속도|칩셋|고사양|버벅|느려|느림|렉|끊겨|끊기|끊김|뜨거|발열|프레임|쾌적/i : /성능|속도|칩셋|버벅|느려|느림|렉|끊겨|끊기|끊김|뜨거|발열|쾌적/i)) : null],
    ['portability', !conceded.has('portability') ? (isCommon
      ? /가벼운|가볍|무게|휴대성|초경량|슬림|무겁고|무거워서|무거운\s*(?:건|거|폰|기기|노트북|태블릿)?\s*(?:싫|별로|말고|제외|안\s*좋|피하)|무겁지\s*않|벽돌폰/i
      : /가벼운|가볍|무게|휴대성|무겁고|무거워서|무거운\s*(?:건|거|폰|기기)?\s*(?:싫|별로|말고|제외|안\s*좋|피하)|무겁지\s*않|벽돌폰/i) : null],
    ['display', !conceded.has('display') ? (isCommon ? /화면|디스플레이|주사율|화질|OLED/i : /화면|디스플레이|주사율/i) : null]
  ];

  const emphasisAfter = /^(?:이|가|은|는|을|를|도|로|으로)?\s*(?:정말|진짜|아주|매우|겁나|존나|졸라|대박|엄청|완전|무조건)?\s*(?:제일|가장|젤|최고로|최우선|무엇보다|1순위|일순위|핵심|중요|위주|중심|우선)/i;
  const emphasisBefore = /(?:(?:제일|가장|젤|최고로|대박|존나|졸라|엄청)\s*(?:중요한|좋은)?|최우선(?:은|으로)?|무엇보다|특히|무조건|1순위(?:는|로)?|일순위(?:는|로)?)\s*$/i;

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

  if (n.dislikesHeavy && !conceded.has('portability') && !hits.some(h => h.key === 'portability')) {
    hits.push({ key: 'portability', index: t.length, emphasized: false });
  }

  hits.sort((a, b) => {
    if (a.emphasized !== b.emphasized) return a.emphasized ? -1 : 1;
    return a.index - b.index;
  });

  return hits.map(h => h.key);
}

const BRAND_PATTERNS = Object.freeze([
  { brand: 'samsung', strict: /삼성만|갤럭시만|갤탭만|갤북만|버즈만|갤워치만|무조건\s*(?:삼성|갤럭시|갤탭|갤북|버즈|갤워치)|(?:삼성|갤럭시)(?:꺼|거)?(?:만)?\s*아니면\s*(?:절대\s*)?(?:안\s*(?:쓰|써|사|살|됨|돼)|못\s*(?:쓰|써))/i, soft: /삼성|갤럭시|갤탭|갤북|버즈|갤워치|삼성노트|S펜/i },
  { brand: 'apple', strict: /애플만|아이폰만|아이패드만|아패만|맥북만|맥프만|(?<![가-힣])맥에만|애플\s*워치만|에어팟만|무조건\s*(?:애플|아이폰|아이패드|아패|맥북|애플\s*워치|에어팟)|(?:애플|아이폰|아이패드|맥북)(?:꺼|거)?(?:만)?\s*아니면\s*(?:절대\s*)?(?:안\s*(?:쓰|써|사|살|됨|돼)|못\s*(?:쓰|써))/i, soft: /애플|아이폰|아이패드|아패|맥북|맥프|(?<![가-힣])맥에|애플\s*워치|에어팟|프로크리에이트|파이널컷|\bxcode\b|\biphone\b|\bipad\b|\bmacbook\b|\bairpods\b/i },
  { brand: 'lg', strict: /\bLG만|엘지만|그램만|무조건\s*(?:LG|엘지|그램)|(?:\bLG\b|엘지|그램)(?:꺼|거)?(?:만)?\s*아니면\s*(?:절대\s*)?(?:안\s*(?:쓰|써|사|살|됨|돼)|못\s*(?:쓰|써))/i, soft: /\bLG\b|엘지|그램|그렘|울트라기어/i },
  { brand: 'lenovo', strict: /레노버만|씽크패드만|무조건\s*(?:레노버|씽크패드)/i, soft: /레노버|씽크패드|아이디어패드|요가\s*슬림|리전/i },
  { brand: 'asus', strict: /아수스만|에이수스만|ASUS만|젠북만|무조건\s*(?:아수스|에이수스|ASUS)/i, soft: /아수스|에이수스|\bASUS\b|젠북|비보북|제피러스/i },
  { brand: 'hp', strict: /\bHP만|에이치피만|오멘만|\bOMEN만|빅터스만|무조건\s*(?:HP|에이치피|오멘|빅터스)/i, soft: /\bHP\b|에이치피|오멘|\bOMEN\b|빅터스|\bVictus\b|스펙터|파빌리온|엔비/i },
  { brand: 'dell', strict: /\bDell만|델만|\bXPS만|무조건\s*(?:Dell|델|XPS)/i, soft: /\bDell\b|(?<![가-힣])델(?![가-힣])|\bXPS\b|인스피론|래티튜드|에일리언웨어/i },
  { brand: 'acer', strict: /\bAcer만|에이서만|스위프트만|무조건\s*(?:Acer|에이서)/i, soft: /\bAcer\b|에이서|스위프트|프레데터|니트로/i },
  { brand: 'msi', strict: /\bMSI만|엠에스아이만|무조건\s*(?:MSI|엠에스아이)/i, soft: /\bMSI\b|엠에스아이|스텔스|프레스티지|카타나|사이보그/i },
  { brand: 'sony', strict: /소니만|SONY만|무조건\s*(?:소니|SONY)|(?:소니|\bSONY\b)(?:꺼|거)?(?:만)?\s*아니면\s*(?:절대\s*)?(?:안\s*(?:쓰|써|사|살|됨|돼)|못\s*(?:쓰|써))/i, soft: /소니|\bSONY\b|링크버즈|wf-1000/i },
  { brand: 'bose', strict: /보스만|BOSE만|무조건\s*(?:보스|BOSE)/i, soft: /보스|\bBOSE\b|qc\s*ultra/i },
  { brand: 'sennheiser', strict: /젠하이저만|무조건\s*젠하이저/i, soft: /젠하이저|모멘텀/i },
  { brand: 'jbl', strict: /\bJBL만|무조건\s*JBL/i, soft: /\bJBL\b|플립\s*7|\bflip\s*7\b/i },
  { brand: 'harman kardon', strict: /하만\s*카돈만|Harman\s*Kardon만|무조건\s*(?:하만\s*카돈|Harman\s*Kardon)/i, soft: /하만\s*카돈|\bHarman\s*Kardon\b|오닉스\s*스튜디오|고\s*플레이|사운드스틱/i },
  { brand: 'marshall', strict: /마샬만|\bmarshall만|무조건\s*(?:마샬|marshall)/i, soft: /마샬|\bmarshall\b/i }
]);

// 문장 단위 하드코딩이 아닌 [속성 축 × 제약 연산자 × 극성(긍정/부정)] 조합형 제약 추출기
function extractCanonicalConstraints(text, category = 'smartphone', purpose = 'purchase') {
  const { normalizedText: t } = normalizeNaturalLanguage(text);
  const neg = detectNegations(t);
  const persona = detectImplicitPersonaScenarios(t, category, neg);
  const budgetRange = parseBudgetRangeKrw(t);
  const budget_unlimited = EXPLICIT_UNLIMITED_BUDGET_REGEX.test(t) && !/\d[\d,.]*\s*(?:만\s*원|원)/.test(t);

  // 1. Usages (용도 축)
  const isCatalog = category !== 'smartphone';
  const usages = [];
  const casualGamingOnly = /(?:게임|게이밍).{0,16}(?:가끔|조금|살짝|가벼운\s*수준)|가벼운\s*게임.{0,12}(?:가끔|조금|정도)/.test(t) &&
    !/고사양|원신|배그|배틀그라운드|붕괴|사이버펑크|스팀\s*게임/i.test(t) &&
    /(?:주로|위주|메인|대부분)/.test(t);

  if (!neg.negatedUsages.has('video') && (isCatalog
    ? /유튜브|영상|넷플릭스|동영상|OTT|영화|음악|오디오|감상|청취/i.test(t)
    : /유튜브|영상|넷플릭스|동영상|OTT/i.test(t))) {
    usages.push('video');
  }
  if (!neg.negatedUsages.has('coding') && /코딩|개발|프로그래밍/i.test(t)) usages.push('coding');
  if (!neg.negatedUsages.has('gaming') && !casualGamingOnly && /게임|게이밍|고사양|겜(?:폰|용|트북|노트북|태블릿)/i.test(t)) usages.push('gaming');
  if (!neg.negatedUsages.has('camera') && (isCatalog
    ? /카메라|사진|촬영|드로잉|일러스트|디자인|영상\s*편집/i.test(t)
    : /카메라|사진|촬영/i.test(t))) {
    usages.push('camera');
  }
  if (!neg.negatedUsages.has('work') && (isCatalog
    ? /업무|회사|문서|직장|강의|공부|학습|과제|인강|사무|필기|노트/i.test(t)
    : /업무|회사|문서|직장/i.test(t))) {
    usages.push('work');
  }
  if (!neg.negatedUsages.has('communication') && (isCatalog
    ? /카톡|연락|통화|메신저|소통|운동|러닝|헬스|산책|캠핑|아웃도어|야외/i.test(t)
    : /카톡|연락|통화|메신저|소통/i.test(t))) {
    usages.push('communication');
  }
  for (const [key, pattern] of Object.entries(ADDITIONAL_USAGE_PATTERNS)) {
    if (!neg.negatedUsages.has(key) && new RegExp(pattern, 'i').test(t)) usages.push(key);
  }
  for (const u of persona.inferredUsages) {
    if (!usages.includes(u)) usages.push(u);
  }
  if (!usages.length) {
    for (const u of persona.fallbackUsages) {
      if (!usages.includes(u)) usages.push(u);
    }
  }

  // 2. Brands & OS Polarity (제조사·운영체제 극성 축)
  const allowed_brands = [];
  const preferred_brands = [];
  const candidateBrands = category === 'smartphone'
    ? BRAND_PATTERNS.filter(bp => ['samsung', 'apple'].includes(bp.brand))
    : BRAND_PATTERNS;

  for (const bp of candidateBrands) {
    if (neg.negatedBrands.has(bp.brand)) continue;
    if (bp.strict.test(t)) {
      allowed_brands.push(bp.brand);
    } else if (bp.soft.test(t)) {
      preferred_brands.push(bp.brand);
    }
  }
  if (category === 'smartphone' && purpose === 'purchase' && !allowed_brands.length) {
    if (neg.negatedBrands.has('apple') && !neg.negatedBrands.has('samsung')) allowed_brands.push('samsung');
    else if (neg.negatedBrands.has('samsung') && !neg.negatedBrands.has('apple')) allowed_brands.push('apple');
  }
  if (allowed_brands.length > 0) preferred_brands.length = 0;

  const excluded_brands = [...neg.negatedBrands].filter(b => !allowed_brands.includes(b));

  let required_os = null;
  let preferred_os = null;
  let compatible_os = null;
  if (category === 'smartphone') {
    if (!neg.negatedOs.has('android') && (/안드로이드만|무조건\s*안드로이드/i.test(t) || (neg.negatedOs.has('ios') && purpose === 'purchase'))) required_os = 'android';
    else if (!neg.negatedOs.has('ios') && (/iOS만|아이오에스만|무조건\s*iOS/i.test(t) || (neg.negatedOs.has('android') && purpose === 'purchase'))) required_os = 'ios';
    else if (!neg.negatedOs.has('android') && (/안드로이드/i.test(t) || neg.negatedOs.has('ios'))) preferred_os = 'android';
    else if (!neg.negatedOs.has('ios') && (/iOS|아이오에스/i.test(t) || neg.negatedOs.has('android'))) preferred_os = 'ios';
  } else if (category === 'smartwatch') {
    if (!neg.negatedOs.has('ios') && !neg.negatedBrands.has('apple') && /아이폰|iOS|아이오에스|애플\s*(?:폰|생태계)/i.test(t)) compatible_os = 'ios';
    else if (!neg.negatedOs.has('android') && !neg.negatedBrands.has('samsung') && /갤럭시\s*(?:[SZA]\d*|폰|스마트폰|쓰|사용|유저|연동|호환)|안드로이드|\bandroid\b/i.test(t)) compatible_os = 'android';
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

  // 3. Ordered Priorities (우선순위 축)
  const maxPrio = category === 'smartphone' ? 3 : 5;
  const priorities = extractOrderedPriorities(t, category, neg).slice(0, maxPrio);
  for (const p of persona.inferredPriorities) {
    if (!priorities.includes(p) && priorities.length < maxPrio) priorities.push(p);
  }
  const spending_intent = detectSpendingIntent(t);
  if (spending_intent === 'premium' && !priorities.length) {
    priorities.push('performance', 'display');
  }

  // 4. Value Focus (가성비 집중 축)
  let value_focus = null;
  const spending_style = !spending_intent && /가성비|저렴|실속|아끼/i.test(t) ? 'value' : null;
  const wantsCamera = !neg.negatedUsages.has('camera') && (usages.includes('camera') || /카메라|사진|촬영/i.test(t));
  const wantsPerformance = !neg.negatedUsages.has('gaming') && (usages.includes('gaming') || /성능|게임|게이밍|고사양/i.test(t));
  const cameraFocus = !neg.negatedUsages.has('camera') && /(?:카메라|사진|촬영)(?:.{0,15})(?:가성비|우선|좋[은고]|잘\s*(?:찍|나오))/i.test(t);
  const performanceFocus = !neg.negatedUsages.has('gaming') && /(?:성능|게임|게이밍)(?:.{0,15})(?:가성비|우선|좋[은고]|잘\s*(?:돌|되))/i.test(t);
  if (!spending_intent) {
    if (wantsCamera && !wantsPerformance && (cameraFocus || spending_style === 'value')) value_focus = 'camera';
    else if (wantsPerformance && !wantsCamera && (performanceFocus || spending_style === 'value')) value_focus = 'performance';
  }

  // 5. Boolean & Spec Gates (하드웨어·기능 게이트 축)
  const min_storage_gb = parseStorageGb(t);
  const min_ram_gb = parseRamGb(t);
  const max_weight_g = parseMaxWeightG(t);
  const min_refresh_hz = parseMinRefreshHz(t);

  const require_5g = category === 'smartphone' && /5G(?:\s*(?:및|랑|와|과|,)?\s*무선\s*충전)?\s*필수|무조건\s*5G|5G\s*지원\s*필수/i.test(t) ? true : null;
  const require_wireless_charging = /무선\s*충전\s*필수|무선충전\s*지원/i.test(t) ? true : null;
  const require_pen = category === 'tablet' && (persona.inferredFlags.require_pen || /펜\s*(?:지원|필수|되는|가능|포함|호환)|필기.*펜|S펜|애플\s*펜슬|스타일러스/i.test(t)) ? true : null;
  const require_keyboard = category === 'tablet' && /키보드\s*지원\s*필수|전용\s*키보드\s*필수/i.test(t) ? true : null;
  const negAdv = String.raw`(?:(?:절대|진짜|정말|완전|아예|전혀)\s+)?`;
  const negAnc = new RegExp(String.raw`(?:노이즈\s*캔슬링|노캔|\bANC\b)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:없어도|필요\s*없|안\s*(?:돼|되)|상관\s*없|말고|제외)`, 'i').test(t);
  const negWater = new RegExp(String.raw`(?:방수|방진)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:안\s*(?:돼|되)|없어도|필요\s*없|상관\s*없|말고|제외)`, 'i').test(t);
  const negCellular = new RegExp(String.raw`(?:셀룰러|\bLTE\b)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:없어도|필요\s*없|안\s*(?:돼|되|써|쓰)|상관\s*없|말고|제외)`, 'i').test(t);
  const negDgpu = new RegExp(String.raw`(?:외장\s*그래픽|외장\s*GPU|\bRTX\b)(?:은|는|이|가|도)?\s*` + negAdv + String.raw`(?:없어도|필요\s*없|안\s*(?:돼|되|써|쓰)|상관\s*없|말고|제외)`, 'i').test(t);
  const require_anc = !negAnc && category === 'earbuds' && (persona.inferredFlags.require_anc || /노이즈\s*캔슬링|노캔|\bANC\b/i.test(t)) ? true : null;
  const require_cellular = !negCellular && (category === 'tablet' || category === 'smartwatch') && /셀룰러|\bLTE\b|5G\s*개통|단독\s*개통/i.test(t) ? true : null;
  const require_water_resistance = !negWater && ['smartwatch', 'earbuds', 'speaker'].includes(category) && (persona.inferredFlags.require_water_resistance || /방수|방진|IP[0-9X]{2}|수영|우천/i.test(t)) ? true : null;
  const require_gps = category === 'smartwatch' && (persona.inferredFlags.require_gps || /GPS\s*필수|단독\s*GPS/i.test(t)) ? true : null;
  const require_discrete_gpu = !negDgpu && category === 'laptop' && /외장\s*그래픽|외장\s*GPU|\bRTX\b|지포스|Radeon\s*RX|라데온\s*RX/i.test(t) ? true : null;
  const exclude_foldable = neg.excludesFoldable ? true : null;

  // 6. Fine-Grained Feature Signals for Ranking (세부 스펙 매칭 신호: 코덱·멀티포인트·화면 크기·워치 케이스 크기·출력·배터리·GPU 등급)
  const requested_codecs = [];
  if (/\bLDAC\b/i.test(t)) requested_codecs.push('LDAC');
  if (/\baptX\b/i.test(t)) requested_codecs.push('aptX');
  if (/\bSSC\b/i.test(t)) requested_codecs.push('SSC');
  if (/\bLC3\b/i.test(t)) requested_codecs.push('LC3');
  const wants_multipoint = /멀티\s*포인트|동시\s*연결/i.test(t);
  const wants_multipairing = /멀티\s*페어링|스테레오\s*페어링|2대\s*연결/i.test(t);
  const wants_open_ear = /오픈형|커널형\s*(?:말고|제외|싫)|귀\s*(?:안\s*막히는|답답한\s*건?\s*싫)/i.test(t);

  const screenInchMatch = t.match(/([6-9](?:\.\d+)?|1[0-8](?:\.\d+)?)\s*(?:인치|형)/i);
  const target_screen_inches = screenInchMatch ? Number(screenInchMatch[1]) : null;
  const wants_compact_screen = /(?:한\s*손|한손|작은\s*폰|미니\s*폰|컴팩트|아담한|작고\s*가벼운|8\s*인치\s*대|미니\s*태블릿)/i.test(t);
  const wants_large_screen = /(?:대화면|큰\s*화면|화면\s*(?:큰|넓은)|광활한|울트라\s*화면)/i.test(t);

  const caseSizeMatch = t.match(/(38|40|41|42|44|45|46|47|49)\s*mm/i);
  const target_case_size_mm = caseSizeMatch ? Number(caseSizeMatch[1]) : null;

  const powerWMatch = t.match(/(\d{1,4})\s*(?:W|와트)\s*(?:이상|초과|급|출력|고출력)?/i);
  const explicit_min_power_w = category === 'speaker' && powerWMatch ? Number(powerWMatch[1]) : null;
  const min_power_w = explicit_min_power_w ?? (/출력\s*(?:쎈|센|큰|빵빵|강한)|고출력|파티용|야외\s*행사/i.test(t) ? 40 : null);

  const batHoursMatch = t.match(/(\d{1,3})\s*시간\s*(?:이상|넘게|버티는|가는|재생)/i);
  const min_battery_hours = batHoursMatch ? Number(batHoursMatch[1]) : null;

  const batMahMatch = t.match(/(\d{3,5})\s*mAh(?:\s*(?:이상|초과|필수))?/i);
  const min_battery_mah = batMahMatch && Number(batMahMatch[1]) >= 200 && Number(batMahMatch[1]) <= 30000
    ? Number(batMahMatch[1])
    : null;

  const batWhMatch = t.match(/(\d{2,3}(?:\.\d+)?)\s*(?:Wh|와트시)(?:\s*(?:이상|초과|필수))?/i);
  const min_battery_wh = (category === 'laptop' || category === 'tablet') && batWhMatch && Number(batWhMatch[1]) >= 10 && Number(batWhMatch[1]) <= 200
    ? Number(batWhMatch[1])
    : null;

  const wiredChargingMatch = category === 'smartphone'
    ? t.match(/(?:충전\s*)?(\d{2,3})\s*(?:W|와트)\s*(?:이상\s*)?(?:초고속\s*충전|고속\s*충전|유선\s*충전|충전)/i)
    : null;
  const min_wired_charging_w = wiredChargingMatch ? Number(wiredChargingMatch[1]) : null;

  // Screen size bounds (hard filters only when explicit bound/range is stated)
  let min_screen_inches = null;
  let max_screen_inches = null;
  if (['smartphone', 'tablet', 'laptop'].includes(category)) {
    const screenRangeMatch = t.match(/([5-9](?:\.\d+)?|1[0-8](?:\.\d+)?)\s*(?:인치|형)?\s*(?:~|-|에서|부터)\s*([5-9](?:\.\d+)?|1[0-8](?:\.\d+)?)\s*(?:인치|형)/i);
    const screenMinMatch = t.match(/([5-9](?:\.\d+)?|1[0-8](?:\.\d+)?)\s*(?:인치|형)\s*(?:이상|초과|넘는)/i);
    const screenMaxMatch = t.match(/([5-9](?:\.\d+)?|1[0-8](?:\.\d+)?)\s*(?:인치|형)\s*(?:이하|미만|언더|안쪽|안짝|이내|밑으로)/i);
    if (screenRangeMatch) {
      const a = Number(screenRangeMatch[1]);
      const b = Number(screenRangeMatch[2]);
      min_screen_inches = Math.min(a, b);
      max_screen_inches = Math.max(a, b);
    } else {
      if (screenMinMatch) min_screen_inches = Number(screenMinMatch[1]);
      if (screenMaxMatch) max_screen_inches = Number(screenMaxMatch[1]);
    }
  }

  // Smartwatch case size bounds (mm)
  let min_case_size_mm = null;
  let max_case_size_mm = null;
  if (category === 'smartwatch') {
    const caseRangeMatch = t.match(/(3[89]|4[0-9])\s*(?:mm|밀리)?\s*(?:~|-|에서|부터)\s*(3[89]|4[0-9])\s*(?:mm|밀리)/i);
    const caseMinMatch = t.match(/(3[89]|4[0-9])\s*(?:mm|밀리)\s*(?:이상|초과)/i);
    const caseMaxMatch = t.match(/(3[89]|4[0-9])\s*(?:mm|밀리)\s*(?:이하|미만|언더|안쪽|안짝|이내)/i);
    const caseExactMatch = t.match(/(?<!~|-)\b(3[89]|4[0-9])\s*mm\s*(?:필수|만|크기|모델)/i);
    if (caseRangeMatch) {
      const a = Number(caseRangeMatch[1]);
      const b = Number(caseRangeMatch[2]);
      min_case_size_mm = Math.min(a, b);
      max_case_size_mm = Math.max(a, b);
    } else if (caseExactMatch) {
      min_case_size_mm = Number(caseExactMatch[1]);
      max_case_size_mm = Number(caseExactMatch[1]);
    } else {
      if (caseMinMatch) min_case_size_mm = Number(caseMinMatch[1]);
      if (caseMaxMatch) max_case_size_mm = Number(caseMaxMatch[1]);
    }
  }

  // Water resistance explicit rank (IP67, IP68, 5ATM, 10ATM)
  let min_water_resistance_rank = null;
  if (['smartwatch', 'earbuds', 'speaker'].includes(category)) {
    const waterGradeMatch = t.match(/\b(IP[0-9X]{2}|(?:5|10)\s*ATM|WR\s*(?:50|100))\b/i);
    if (waterGradeMatch) {
      min_water_resistance_rank = parseWaterResistanceRank(waterGradeMatch[1]);
    }
  }

  const rtxMatch = t.match(/RTX\s*(3050|4050|4060|4070|4080|4090|5060|5070|5080|5090)/i);
  const target_gpu_tier = rtxMatch ? Number(rtxMatch[1]) : null;
  const min_gpu_tier = category === 'laptop' && target_gpu_tier ? target_gpu_tier : null;

  const required_codecs = category === 'earbuds' && requested_codecs.length > 0 ? [...requested_codecs] : [];
  const require_multipoint = category === 'earbuds' && wants_multipoint ? true : null;
  const require_transparency_mode = category === 'earbuds' && /주변\s*소리\s*듣기|외부\s*소리\s*허용|트랜스패런시|앰비언트\s*모드/i.test(t) ? true : null;
  const require_multipairing = category === 'speaker' && (wants_multipairing || /스테레오\s*연결|파티\s*부스트|PartyBoost/i.test(t)) ? true : null;

  const required_ports = [];
  if (category === 'laptop' || category === 'tablet') {
    if (/썬더볼트|thunderbolt|\bTB4\b|\bTB5\b/i.test(t)) required_ports.push('thunderbolt');
    if (/\bHDMI\b/i.test(t)) required_ports.push('hdmi');
    if (category === 'laptop' && /(?:SD\s*카드|microSD)\s*(?:슬롯|포트|리더)/i.test(t)) required_ports.push('sd');
    if (category === 'laptop' && /USB-?A|일반\s*USB\s*포트/i.test(t)) required_ports.push('usb-a');
  }

  const relYearMatch = t.match(/\b(202[4-7])\s*년\s*(?:이후|신형|최신|출시|모델)/i);
  const min_release_year = relYearMatch ? Number(relYearMatch[1]) : null;

  const games = !neg.negatedUsages.has('gaming') ? extractTargetGames(t, category) : { target_games: [], game_tier: null };
  const concededAxes = [...detectConcededAxes(text)];

  return {
    normalizedText: t,
    negations: neg,
    persona,
    hard: {
      ...(budgetRange.minKrw !== null ? { budget_min_krw: budgetRange.minKrw } : {}),
      ...(budgetRange.maxKrw !== null ? { budget_max_krw: budgetRange.maxKrw } : {}),
      ...(budget_unlimited ? { budget_unlimited: true } : {}),
      ...(usages.length ? { usages } : {}),
      ...(allowed_brands.length ? { allowed_brands } : {}),
      ...(excluded_brands.length ? { excluded_brands } : {}),
      ...(required_os ? { required_os } : {}),
      ...(compatible_os ? { compatible_os } : {}),
      ...(min_storage_gb !== null ? { min_storage_gb } : {}),
      ...(min_ram_gb !== null ? { min_ram_gb } : {}),
      ...(max_weight_g !== null ? { max_weight_g } : {}),
      ...(min_refresh_hz !== null ? { min_refresh_hz } : {}),
      ...(min_screen_inches !== null ? { min_screen_inches } : {}),
      ...(max_screen_inches !== null ? { max_screen_inches } : {}),
      ...(min_battery_mah !== null ? { min_battery_mah } : {}),
      ...(min_battery_wh !== null ? { min_battery_wh } : {}),
      ...(min_battery_hours !== null ? { min_battery_hours } : {}),
      ...(min_wired_charging_w !== null ? { min_wired_charging_w } : {}),
      ...(explicit_min_power_w !== null ? { min_power_w: explicit_min_power_w } : {}),
      ...(min_water_resistance_rank !== null ? { min_water_resistance_rank } : {}),
      ...(min_gpu_tier !== null ? { min_gpu_tier } : {}),
      ...(min_case_size_mm !== null ? { min_case_size_mm } : {}),
      ...(max_case_size_mm !== null ? { max_case_size_mm } : {}),
      ...(min_release_year !== null ? { min_release_year } : {}),
      ...(required_codecs.length ? { required_codecs } : {}),
      ...(required_ports.length ? { required_ports } : {}),
      ...(require_multipoint ? { require_multipoint: true } : {}),
      ...(require_transparency_mode ? { require_transparency_mode: true } : {}),
      ...(require_multipairing ? { require_multipairing: true } : {}),
      ...(require_5g ? { require_5g: true } : {}),
      ...(require_wireless_charging ? { require_wireless_charging: true } : {}),
      ...(require_pen ? { require_pen: true } : {}),
      ...(require_keyboard ? { require_keyboard: true } : {}),
      ...(require_anc ? { require_anc: true } : {}),
      ...(require_cellular ? { require_cellular: true } : {}),
      ...(require_water_resistance ? { require_water_resistance: true } : {}),
      ...(require_gps ? { require_gps: true } : {}),
      ...(require_discrete_gpu ? { require_discrete_gpu: true } : {}),
      ...(exclude_foldable ? { exclude_foldable: true } : {})
    },
    soft: {
      ...(preferred_brands.length ? { preferred_brands } : {}),
      ...(priorities.length ? { priorities } : {}),
      ...(preferred_os ? { preferred_os } : {}),
      ...(spending_intent ? { spending_intent } : {}),
      ...(value_focus ? { value_focus } : {}),
      ...(games.target_games.length ? { target_games: games.target_games } : {}),
      ...(games.game_tier ? { game_tier: games.game_tier } : {})
    },
    featureSignals: {
      requested_codecs,
      wants_multipoint,
      wants_multipairing,
      wants_open_ear,
      target_screen_inches,
      wants_compact_screen,
      wants_large_screen,
      target_case_size_mm,
      min_power_w,
      min_battery_hours,
      target_gpu_tier,
      conceded_axes: concededAxes
    }
  };
}

// --- Query Intent Classifier (purchase | upgrade | ambiguous_category | out_of_domain) ---
const CATEGORY_KO_LABELS = Object.freeze({
  smartphone: '스마트폰',
  tablet: '태블릿',
  laptop: '노트북',
  smartwatch: '스마트워치',
  earbuds: '무선이어폰',
  speaker: '스피커'
});

const SUPPORTED_CATEGORY_SIGNALS = Object.freeze([
  { category: 'laptop', rx: /노트북|맥북|macbook|랩탑|laptop|그램|갤럭시\s*북|씽크패드|thinkpad/i },
  { category: 'tablet', rx: /태블릿|타블렛|아이패드|ipad|갤럭시\s*탭|갤탭|tablet/i },
  { category: 'smartwatch', rx: /스마트\s*워치|애플\s*워치|갤럭시\s*워치|smartwatch|워치/i },
  { category: 'earbuds', rx: /무선\s*이어폰|이어폰|이어버드|에어팟|airpods|갤럭시\s*버즈|버즈|earbuds|헤드폰|헤드셋/i },
  { category: 'speaker', rx: /블루투스\s*스피커|스피커|사운드바|speaker|붐박스|boombox/i },
  { category: 'smartphone', rx: /스마트폰|휴대폰|핸드폰|아이폰|iphone|갤럭시\s*(?:S|Z|A|폴드|플립)|효도폰|공기계|(?<![가-힣a-z])폰(?![가-힣a-z])/i }
]);

const OUT_OF_DOMAIN_PRODUCT_REGEX = /냉장고|세탁기|건조기|청소기|로봇\s*청소기|공기\s*청정기|에어컨|텔레비전|\bTV\b|전자레인지|전기\s*밥솥|밥솥|커피\s*머신|안마\s*의자|자동차|전기차|자전거|전동\s*킥보드|프린터|복합기|공유기|게이밍\s*의자|컴퓨터\s*책상|매트리스|화장품|향수|신발|운동화/i;
const OUT_OF_DOMAIN_CHITCHAT_REGEX = /오늘\s*(?:점심|저녁|아침|메뉴|날씨)|내일\s*날씨|주식\s*(?:추천|전망|살까)|코인\s*(?:추천|전망)|로또\s*번호|번역해\s*줘|시\s*써\s*줘|소설\s*써\s*줘|농담\s*해\s*줘/i;
const MULTI_CATEGORY_DILEMMA_REGEX = /살까|고민|중에|중에서|\bvs\b|할까|어느\s*쪽|둘\s*중|뭐가\s*(?:나|좋|맞)/i;

function classifyQueryIntent(text, requestedCategory = null) {
  const raw = String(text || '').trim();
  if (!raw) {
    return { intent_type: 'purchase', detected_categories: [], question: null, uncertainty: null };
  }
  const { normalizedText } = normalizeNaturalLanguage(raw);
  const t = `${normalizedText} ${raw}`;

  const matchedCategories = [];
  for (const entry of SUPPORTED_CATEGORY_SIGNALS) {
    if (entry.rx.test(t) && !matchedCategories.includes(entry.category)) {
      matchedCategories.push(entry.category);
    }
  }
  const mentionsPc = /조립\s*PC|데스크톱|데스크탑|컴퓨터\s*견적|본체/i.test(t);

  // 1. Out-of-domain guard (unsupported appliances or non-IT chitchat with zero IT device signal — runs even if UI sent default tab category)
  if (matchedCategories.length === 0 && !mentionsPc) {
    if (OUT_OF_DOMAIN_PRODUCT_REGEX.test(t) || OUT_OF_DOMAIN_CHITCHAT_REGEX.test(t)) {
      return {
        intent_type: 'out_of_domain',
        detected_categories: [],
        uncertainty: '요청하신 내용은 현재 지원하는 6개 IT 기기군(스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커) 범위를 벗어납니다.',
        question: '기기로움은 스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커(및 조립 PC)만 추천합니다. 원하시는 IT 제품군과 예산·용도를 알려 주세요.'
      };
    }
  }

  // 2. Multi-category ambiguity (user explicitly deliberating between 2+ supported categories without choosing a tab)
  if (!requestedCategory && matchedCategories.length >= 2 && MULTI_CATEGORY_DILEMMA_REGEX.test(t)) {
    // Exclude ecosystem pairing context (e.g. "아이폰 쓰는 사람 워치 살까 고민" -> smartphone is just the paired phone)
    const isEcosystemContext = matchedCategories.includes('smartphone') &&
      (matchedCategories.includes('smartwatch') || matchedCategories.includes('earbuds')) &&
      /(?:아이폰|갤럭시)\s*(?:쓰는|사용|유저|연동|호환|이랑|하고\s*쓸)/.test(t);
    const effectiveCats = isEcosystemContext
      ? matchedCategories.filter(c => c !== 'smartphone')
      : matchedCategories;
    if (effectiveCats.length >= 2) {
      const labels = effectiveCats.slice(0, 3).map(c => CATEGORY_KO_LABELS[c] || c);
      return {
        intent_type: 'ambiguous_category',
        detected_categories: effectiveCats,
        uncertainty: `둘 이상의 제품군(${labels.join(', ')})이 함께 언급되어 우선 추천할 제품군 선택이 필요합니다.`,
        question: `${labels.join('과(와) ')} 중 어떤 제품군을 먼저 추천받으실지 선택해 주세요.`
      };
    }
  }

  // 3. Upgrade vs Purchase
  if (/(?:바꾸고\s*싶|교체|업그레이드|기변|갈아타|넘어가고\s*싶|바꿀까)/i.test(t)) {
    return {
      intent_type: 'upgrade',
      detected_categories: matchedCategories,
      question: null,
      uncertainty: null
    };
  }

  return {
    intent_type: 'purchase',
    detected_categories: matchedCategories,
    question: null,
    uncertainty: null
  };
}

// --- Natural-Language Incremental Refinement (Multi-turn Patch across all 6 categories) ---
function applyNaturalLanguageRefinement(previousDraft = {}, followUpText = '', category = null) {
  const prevHard = previousDraft?.hard && typeof previousDraft.hard === 'object' ? { ...previousDraft.hard } : {};
  const prevSoft = previousDraft?.soft && typeof previousDraft.soft === 'object' ? { ...previousDraft.soft } : {};
  const resolvedCategory = category || previousDraft?.category || 'smartphone';
  const raw = String(followUpText || '').trim();
  if (!raw) {
    return {
      draft: { ...(resolvedCategory ? { category: resolvedCategory } : {}), hard: prevHard, soft: prevSoft },
      changes: []
    };
  }

  const { normalizedText } = normalizeNaturalLanguage(raw);
  const t = `${normalizedText} ${raw}`;
  const changes = [];
  const nextHard = { ...prevHard };
  const nextSoft = { ...prevSoft };

  // 1. Relative budget delta ("예산 20만원 올려줘", "30만원만 더", "10만원 줄여줘/낮춰줘")
  const raiseMatch = t.match(/(\d+(?:\.\d+)?)\s*만\s*원?\s*(?:만\s*)?(?:더|올려|올릴|높여|추가|늘려)/i);
  const lowerMatch = t.match(/(\d+(?:\.\d+)?)\s*만\s*원?\s*(?:만\s*)?(?:줄여|낮춰|깎아|빼줘|덜)/i);
  if (EXPLICIT_UNLIMITED_BUDGET_REGEX.test(t) && !raiseMatch && !lowerMatch) {
    delete nextHard.budget_max_krw;
    delete nextHard.budget_min_krw;
    nextHard.budget_unlimited = true;
    changes.push('budget_unlimited');
  } else if (raiseMatch && Number.isFinite(Number(nextHard.budget_max_krw))) {
    const delta = Math.round(Number(raiseMatch[1]) * 10000);
    const cap = resolvedCategory === 'smartphone' ? 10000000 : 20000000;
    nextHard.budget_max_krw = Math.min(cap, Number(nextHard.budget_max_krw) + delta);
    delete nextHard.budget_unlimited;
    changes.push(`budget_max_krw:+${delta}`);
  } else if (lowerMatch && Number.isFinite(Number(nextHard.budget_max_krw))) {
    const delta = Math.round(Number(lowerMatch[1]) * 10000);
    nextHard.budget_max_krw = Math.max(50000, Number(nextHard.budget_max_krw) - delta);
    if (Number.isFinite(Number(nextHard.budget_min_krw)) && nextHard.budget_min_krw > nextHard.budget_max_krw) {
      delete nextHard.budget_min_krw;
    }
    delete nextHard.budget_unlimited;
    changes.push(`budget_max_krw:-${delta}`);
  } else {
    const absRange = parseBudgetRangeKrw(raw);
    if (absRange.maxKrw !== null) {
      nextHard.budget_max_krw = absRange.maxKrw;
      if (absRange.minKrw !== null) nextHard.budget_min_krw = absRange.minKrw;
      else delete nextHard.budget_min_krw;
      delete nextHard.budget_unlimited;
      changes.push(`budget_max_krw:${absRange.maxKrw}`);
    }
  }

  // 2. Explicit hard constraint removal ("무게 제한 빼줘", "펜 필수 빼", "노캔 빼고", "용량 조건 없애줘")
  const removalRules = [
    { key: 'max_weight_g', rx: /(?:무게|경량)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없|무시)/i },
    { key: 'min_storage_gb', rx: /(?:저장\s*용량|용량|SSD)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_ram_gb', rx: /(?:램|RAM|메모리)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_refresh_hz', rx: /(?:주사율|Hz)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_screen_inches', rx: /(?:화면\s*크기|인치)\s*(?:제한|조건|하한)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'max_screen_inches', rx: /(?:화면\s*크기|인치)\s*(?:제한|조건|상한)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_battery_mah', rx: /배터리\s*(?:용량|제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_battery_wh', rx: /배터리\s*(?:용량|제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_battery_hours', rx: /(?:배터리|재생\s*시간|사용\s*시간)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_wired_charging_w', rx: /(?:고속\s*충전|유선\s*충전|충전\s*출력)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_power_w', rx: /(?:출력|와트)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_water_resistance_rank', rx: /(?:방수|방진)\s*(?:등급|제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'min_gpu_tier', rx: /(?:RTX|외장\s*그래픽|외장\s*GPU|그래픽)\s*(?:등급|제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'min_case_size_mm', rx: /(?:케이스\s*크기|워치\s*크기|mm)\s*(?:제한|조건)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'max_case_size_mm', rx: /(?:케이스\s*크기|워치\s*크기|mm)\s*(?:제한|조건)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'min_release_year', rx: /(?:출시\s*연도|출시년|연식|신형)\s*(?:제한|조건)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i },
    { key: 'required_codecs', rx: /(?:코덱|LDAC|aptX|SSC|LC3)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'required_ports', rx: /(?:포트|단자|HDMI|썬더볼트|Thunderbolt|USB-?A|SD\s*카드)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'require_multipoint', rx: /(?:멀티\s*포인트|동시\s*연결)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'require_transparency_mode', rx: /(?:주변\s*소리|외부\s*소리|트랜스패런시)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'require_multipairing', rx: /(?:멀티\s*페어링|스테레오\s*연결)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없|상관없)/i },
    { key: 'exclude_foldable', rx: /(?:폴더블|플립|폴드)\s*(?:제외\s*)?(?:제한|조건)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|포함|상관없)/i },
    { key: 'require_pen', rx: /(?:펜|필기)\s*(?:지원|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|안\s*돼도|필요\s*없)/i },
    { key: 'require_keyboard', rx: /키보드\s*(?:지원|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없)/i },
    { key: 'require_anc', rx: /(?:노이즈\s*캔슬링|노캔|ANC)\s*(?:조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없)/i },
    { key: 'require_cellular', rx: /(?:셀룰러|LTE|5G)\s*(?:조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없)/i },
    { key: 'require_water_resistance', rx: /(?:방수|방진)\s*(?:조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없)/i },
    { key: 'require_gps', rx: /GPS\s*(?:조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없)/i },
    { key: 'require_discrete_gpu', rx: /(?:외장\s*그래픽|외장\s*GPU|RTX)\s*(?:조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|필요\s*없)/i },
    { key: 'allowed_brands', rx: /(?:제조사|브랜드)\s*(?:제한|조건|필수)?(?:도|는|은|를|을)?\s*(?:빼|없애|해제|상관없)/i }
  ];
  for (const rule of removalRules) {
    if (rule.rx.test(t) && Object.hasOwn(nextHard, rule.key)) {
      delete nextHard[rule.key];
      changes.push(`remove:${rule.key}`);
    }
  }

  // 3. Extract canonical delta constraints from follow-up sentence
  const delta = extractCanonicalConstraints(raw, resolvedCategory, 'purchase');
  const neg = delta.negations;

  // Brand exclusions & additions
  if (neg.negatedBrands.size > 0) {
    const excluded = new Set([...(nextHard.excluded_brands || []), ...neg.negatedBrands]);
    nextHard.excluded_brands = [...excluded];
    if (Array.isArray(nextHard.allowed_brands)) {
      nextHard.allowed_brands = nextHard.allowed_brands.filter(b => !excluded.has(b));
      if (!nextHard.allowed_brands.length) delete nextHard.allowed_brands;
    }
    if (Array.isArray(nextSoft.preferred_brands)) {
      nextSoft.preferred_brands = nextSoft.preferred_brands.filter(b => !excluded.has(b));
      if (!nextSoft.preferred_brands.length) delete nextSoft.preferred_brands;
    }
    changes.push(`exclude_brands:${[...neg.negatedBrands].join(',')}`);
  }
  // Brand re-inclusion ("아까 뺀 맥북 다시 넣어줘", "제외 취소", "빼지 말고")
  const hasReinclusionIntent = /다시\s*(?:넣|포함|보여|추가|살려)|제외\s*(?:취소|해제|빼)|빼지\s*말고|포함해\s*줘/i.test(t);
  if (Array.isArray(nextHard.excluded_brands) && nextHard.excluded_brands.length) {
    const mentionedToReinclude = (delta.soft.preferred_brands || []).filter(b => !neg.negatedBrands.has(b));
    if (mentionedToReinclude.length) {
      const beforeLen = nextHard.excluded_brands.length;
      nextHard.excluded_brands = nextHard.excluded_brands.filter(b => !mentionedToReinclude.includes(b));
      if (!nextHard.excluded_brands.length) delete nextHard.excluded_brands;
      if ((nextHard.excluded_brands?.length || 0) < beforeLen) {
        changes.push(`reinclude_brands:${mentionedToReinclude.join(',')}`);
      }
    } else if (hasReinclusionIntent && !neg.negatedBrands.size) {
      changes.push(`reinclude_brands:${nextHard.excluded_brands.join(',')}`);
      delete nextHard.excluded_brands;
    }
  }
  if (Array.isArray(delta.hard.allowed_brands) && delta.hard.allowed_brands.length) {
    nextHard.allowed_brands = [...delta.hard.allowed_brands];
    if (Array.isArray(nextHard.excluded_brands)) {
      nextHard.excluded_brands = nextHard.excluded_brands.filter(b => !nextHard.allowed_brands.includes(b));
      if (!nextHard.excluded_brands.length) delete nextHard.excluded_brands;
    }
    delete nextSoft.preferred_brands;
    changes.push(`allowed_brands:${nextHard.allowed_brands.join(',')}`);
  } else if (Array.isArray(delta.soft.preferred_brands) && delta.soft.preferred_brands.length) {
    nextSoft.preferred_brands = [...new Set([...delta.soft.preferred_brands, ...(nextSoft.preferred_brands || [])])];
    changes.push(`preferred_brands:${delta.soft.preferred_brands.join(',')}`);
  }

  // Numeric & boolean hard additions/overrides
  for (const key of [
    'min_storage_gb', 'min_ram_gb', 'max_weight_g', 'min_refresh_hz', 'required_os', 'compatible_os',
    'min_screen_inches', 'max_screen_inches', 'min_battery_mah', 'min_battery_wh', 'min_battery_hours',
    'min_wired_charging_w', 'min_power_w', 'min_water_resistance_rank', 'min_gpu_tier',
    'min_case_size_mm', 'max_case_size_mm', 'min_release_year'
  ]) {
    if (delta.hard[key] !== undefined && delta.hard[key] !== null && !changes.includes(`remove:${key}`)) {
      nextHard[key] = delta.hard[key];
      changes.push(`set:${key}=${delta.hard[key]}`);
    }
  }
  for (const arrKey of ['required_codecs', 'required_ports']) {
    if (Array.isArray(delta.hard[arrKey]) && delta.hard[arrKey].length > 0 && !changes.includes(`remove:${arrKey}`)) {
      nextHard[arrKey] = [...new Set([...(nextHard[arrKey] || []), ...delta.hard[arrKey]])];
      changes.push(`set:${arrKey}=${nextHard[arrKey].join(',')}`);
    }
  }
  for (const key of [
    'require_5g', 'require_wireless_charging', 'require_pen', 'require_keyboard', 'require_anc',
    'require_cellular', 'require_water_resistance', 'require_gps', 'require_discrete_gpu', 'exclude_foldable',
    'require_multipoint', 'require_transparency_mode', 'require_multipairing'
  ]) {
    if (delta.hard[key] === true && !changes.includes(`remove:${key}`)) {
      nextHard[key] = true;
      changes.push(`set:${key}=true`);
    }
  }
  if (Array.isArray(delta.hard.usages) && delta.hard.usages.length) {
    nextHard.usages = [...new Set([...(nextHard.usages || []), ...delta.hard.usages])].slice(0, USAGES.length);
    changes.push(`usages:${delta.hard.usages.join(',')}`);
  }

  // Priorities & conceded axes
  const conceded = new Set(delta.featureSignals?.conceded_axes || []);
  const maxPrio = resolvedCategory === 'smartphone' ? 3 : 5;
  let mergedPrio = Array.isArray(nextSoft.priorities) ? [...nextSoft.priorities] : [];
  if (conceded.size > 0) {
    mergedPrio = mergedPrio.filter(p => !conceded.has(p));
    changes.push(`concede:${[...conceded].join(',')}`);
  }
  if (Array.isArray(delta.soft.priorities) && delta.soft.priorities.length) {
    mergedPrio = [...new Set([...delta.soft.priorities, ...mergedPrio])].filter(p => !conceded.has(p)).slice(0, maxPrio);
    changes.push(`priorities:${delta.soft.priorities.join(',')}`);
  }
  if (mergedPrio.length) nextSoft.priorities = mergedPrio;
  else delete nextSoft.priorities;

  if (delta.soft.spending_intent) {
    nextSoft.spending_intent = delta.soft.spending_intent;
    changes.push(`spending_intent:${delta.soft.spending_intent}`);
  }
  if (delta.soft.preferred_os) {
    nextSoft.preferred_os = delta.soft.preferred_os;
    changes.push(`preferred_os:${delta.soft.preferred_os}`);
  }

  return {
    draft: {
      ...(previousDraft?.category || category ? { category: resolvedCategory } : {}),
      hard: nextHard,
      soft: nextSoft,
      ...(previousDraft?.upgrade ? { upgrade: previousDraft.upgrade } : {})
    },
    changes
  };
}

module.exports = {
  GIFT_RECIPIENT_REGEX,
  EXPLICIT_UNLIMITED_BUDGET_REGEX,
  FOLDABLE_MODEL_REGEX,
  BRAND_PATTERNS,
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
  detectConcededAxes,
  detectNegations,
  detectUnsupportedRequirements,
  detectLogicalConflicts,
  detectSpendingIntent,
  detectImplicitPersonaScenarios,
  extractOrderedPriorities,
  extractTargetGames,
  extractCanonicalConstraints,
  classifyQueryIntent,
  applyNaturalLanguageRefinement
};
