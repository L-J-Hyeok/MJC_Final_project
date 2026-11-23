'use strict';

const { QueryTypes } = require('sequelize');
const adapterModule = require('./danawa-price-adapter');
const catalogValidation = require('./catalog-validation');

const DANAWA_REFERENCE_SELLER_NAME = '다나와 기준 최저가';
const DANAWA_SHARED_COLOR_SELLER_NAME = '다나와 기준 최저가 (색상 공용 참고가)';
const DEFAULT_SLEEP_MS = 800;

// Official KR launch / baseline reference prices for detecting >150% discontinued/placeholder price distortion
const KNOWN_OFFICIAL_LAUNCH_PRICES_KRW = Object.freeze({
  'MW123KH/A': 1590000, // MacBook Air 13 (M4) 16GB/256GB
  'MW1G3KH/A': 1890000, // MacBook Air 15 (M4) 16GB/256GB
  'MW2U3KH/A': 2390000, // MacBook Pro 14 (M4) 16GB/512GB
  'MX2H3KH/A': 2990000, // MacBook Pro 14 (M4 Pro) 24GB/512GB
  'MX2K3KH/A': 4790000, // MacBook Pro 14 (M4 Max) 36GB/1TB
  'MX2T3KH/A': 3690000, // MacBook Pro 16 (M4 Pro) 24GB/512GB
  'MX303KH/A': 5190000, // MacBook Pro 16 (M4 Max) 36GB/1TB
  'SFG14-73-52V6': 1290000, // Acer Swift Go 14 Ultra 5 125H 16GB/512GB
  'DX9340-WP01KR': 2190000, // Dell XPS 13 9340 Ultra 5 125H 16GB/512GB
});
const MAX_LAUNCH_PRICE_RATIO = 1.5;

const MIN_PRICE_BY_CATEGORY = Object.freeze({
  laptop: 250000,
  tablet: 80000,
  smartwatch: 60000,
  earbuds: 25000,
  speaker: 25000,
});

const ALLOWED_DANAWA_CATEGORY_PREFIXES = Object.freeze({
  laptop: ['860|'],
  tablet: ['224|', '860|'],
  smartwatch: ['224|'],
  earbuds: ['224|', '149|', '860|'],
  speaker: ['224|', '149|', '860|', '102|', '112|'],
});

const BRAND_ALIASES = Object.freeze({
  apple: ['apple', '애플'],
  samsung: ['samsung', '삼성', '삼성전자', '갤럭시', 'galaxy'],
  lg: ['lg', '엘지', 'lg전자', '엘지전자'],
  asus: ['asus', '에이수스', '아수스'],
  lenovo: ['lenovo', '레노버'],
  hp: ['hp', '에이치피'],
  dell: ['dell', '델'],
  acer: ['acer', '에이서'],
  msi: ['msi', '엠에스아이'],
  sony: ['sony', '소니'],
  jbl: ['jbl'],
  bose: ['bose', '보스'],
  sennheiser: ['sennheiser', '젠하이저'],
  'harman kardon': ['harman kardon', 'harmankardon', '하만카돈', '하만 카돈'],
});

const USED_REFURB_KEYWORDS = [
  '중고', '중고품', '중고상품', '리퍼', '리퍼비시', '리뉴', '민트급', '특a급', 's급', 'a급', 'b급',
  '전시품', '매장전시', '반품', '박스훼손', '단순개봉', '개봉품', '미개봉아님',
  '가개통', '미사용개통', '개통철회', '렌탈', '대여', '월렌탈', '장기렌탈',
];

const OVERSEAS_KEYWORDS = [
  '해외직구', '해외판', '직구', '해외구매', '글로벌판', '글로벌버전', '병행수입',
  '홍콩판', '일본판', '북미판', '미국판', '중국판', '대만판', '유럽판',
  '내수용', '해외언락', '해외용', '영문판', '일본정품', '해외정품',
];

const CARRIER_CONTRACT_KEYWORDS = [
  '약정', '24개월', '36개월', '공시지원', '공시지원금', '선택약정', '선약',
  '번호이동', '번이', '기기변경', '기변', '신규가입', '요금제',
  '개통필수', '선개통', '당일개통', '할부원금', '통신사개통', '월납부',
  'skt전용', 'kt전용', 'lgu+전용', 'skt개통', 'kt개통', 'lgu+개통',
];

const CONDITIONAL_DISCOUNT_KEYWORDS = [
  '카드할인', '제휴카드', '청구할인', '카드결제시', '특정카드',
  '멤버십할인', '와우할인', '유니버스클럽', '임직원가', '복지몰',
  '보상판매', '중고보상', '반납조건', '최대혜택가', '체감가', '쿠폰적용가',
];

const OUT_OF_STOCK_KEYWORDS = ['품절', '일시품절', '재고없음', '예약판매', '사전예약'];

const COMMON_ACCESSORY_KEYWORDS = [
  '케이스', '파우치', '슬리브', '보호필름', '강화유리', '액정보호', '키스킨', '키보드스킨',
  '거치대', '스탠드', '충전기', '어댑터', '케이블', '박스만', '공박스', '빈박스',
  '모형', '목업', '더미', '부품', '교체용', '수리', '할인권', '교환권',
];

const CATEGORY_EXTRA_EXCLUSIONS = Object.freeze({
  laptop: ['배터리교체', '액정패널', '쿨링패드', '가방', '백팩'],
  tablet: ['+북커버', '+ 북커버', '+키보드', '+ 키보드', '+슬림', '+ 슬림', '+펜', '+ 펜', '키보드북커버', '북커버', '스마트폴리오', '매직키보드', '펜촉', '패키지', '세트'],
  smartwatch: ['스트랩', '줄질', '버클', '충전독', '충전크래들', '베젤링', '보호커버', '워치줄'],
  earbuds: ['한쪽', '단품', '왼쪽', '오른쪽', '좌측', '우측', '유닛', '충전케이스', '크래들', '이어팁', '이어캡', '철가루', '본체만'],
  speaker: ['duo', '듀오', '2개입', '2팩', '2개세트', '스트랩', '가방', '마이크세트'],
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function normalizeText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseJson(val) {
  if (!val) return {};
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return {};
  }
}

function canonicalizeCatalogText(text) {
  return normalizeText(text)
    .replace(/맥북\s*에어/gi, 'macbookair')
    .replace(/맥북\s*프로/gi, 'macbookpro')
    .replace(/아이패드\s*에어/gi, 'ipadair')
    .replace(/아이패드\s*프로/gi, 'ipadpro')
    .replace(/아이패드\s*미니/gi, 'ipadmini')
    .replace(/아이패드/gi, 'ipad')
    .replace(/에어팟\s*프로/gi, 'airpodspro')
    .replace(/에어팟/gi, 'airpods')
    .replace(/갤럭시\s*북/gi, 'galaxybook')
    .replace(/갤럭시\s*탭/gi, 'galaxytab')
    .replace(/갤럭시\s*워치/gi, 'galaxywatch')
    .replace(/갤럭시\s*버즈/gi, 'galaxybuds')
    .replace(/그램\s*프로/gi, 'grampro')
    .replace(/그램/gi, 'gram')
    .replace(/울트라\s*pc/gi, 'ultrapc')
    .replace(/엑스붐\s*버즈/gi, 'xboombuds')
    .replace(/엑스붐\s*바운스/gi, 'xboombounce')
    .replace(/엑스붐\s*그랩/gi, 'xboomgrab')
    .replace(/엑스붐\s*스테이지/gi, 'xboomstage')
    .replace(/엑스붐/gi, 'xboom')
    .replace(/젠북/gi, 'zenbook')
    .replace(/제피러스/gi, 'zephyrus')
    .replace(/터프\s*게이밍/gi, 'tufgaming')
    .replace(/스위프트\s*고/gi, 'swiftgo')
    .replace(/프레스티지/gi, 'prestige')
    .replace(/빅터스/gi, 'victus')
    .replace(/오멘/gi, 'omen')
    .replace(/리전/gi, 'legion')
    .replace(/아이디어\s*탭\s*탭/gi, 'ideatab')
    .replace(/아이디어\s*탭/gi, 'ideatab')
    .replace(/탭\s*플러스/gi, 'tabplus')
    .replace(/오닉스\s*스튜디오/gi, 'onyxstudio')
    .replace(/고\s*\+?\s*플레이/gi, 'goplay')
    .replace(/어센틱스/gi, 'authentics')
    .replace(/붐박스/gi, 'boombox')
    .replace(/익스트림/gi, 'xtreme')
    .replace(/차지/gi, 'charge')
    .replace(/펄스/gi, 'pulse')
    .replace(/클립/gi, 'clip')
    .replace(/투어\s*프로/gi, 'tourpro')
    .replace(/라이브\s*빔/gi, 'livebeam')
    .replace(/튠\s*버즈/gi, 'tunebuds')
    .replace(/튠\s*빔/gi, 'tunebeam')
    .replace(/[액엑]센텀/gi, 'accentum')
    .replace(/모멘텀/gi, 'momentum')
    .replace(/트루\s*와이어리스/gi, 'truewireless')
    .replace(/링크버즈/gi, 'linkbuds')
    .replace(/울트라\s*오픈/gi, 'ultraopen')
    .replace(/콰이어트\s*컴포트/gi, 'quietcomfort')
    .replace(/이어버드/gi, 'earbuds')
    .replace(/2세대/gi, '2ndgen')
    .replace(/클래식/gi, 'classic')
    .replace(/울트라/gi, 'ultra')
    .replace(/플러스/gi, 'plus')
    .replace(/프로/gi, 'pro')
    .replace(/맥스/gi, 'max')
    .replace(/에어/gi, 'air')
    .replace(/라이트/gi, 'lite')
    .replace(/스포츠/gi, 'sport')
    .replace(/오픈/gi, 'open')
    .replace(/핏/gi, 'fit')
    .replace(/바운스/gi, 'bounce')
    .replace(/그랩/gi, 'grab')
    .replace(/스테이지/gi, 'stage')
    .replace(/스튜디오/gi, 'studio')
    .replace(/(\w)\+/g, '$1plus')
    .toLowerCase()
    .replace(/[\s/_.()-]+/g, '');
}

function getKoreanQueryModelName(sku) {
  const brand = String(sku.brand || '').toLowerCase();
  const name = normalizeText(sku.model_name);
  if (brand === 'apple') {
    return name
      .replace(/^MacBook Air\s+/i, '맥북에어 ')
      .replace(/^MacBook Pro\s+/i, '맥북프로 ')
      .replace(/^iPad Air\s+/i, '아이패드 에어 ')
      .replace(/^iPad Pro\s+/i, '아이패드 프로 ')
      .replace(/^AirPods Pro\s+/i, '에어팟 프로 ')
      .replace(/\s*\((M\d[^)]*)\)/i, ' $1');
  }
  if (brand === 'samsung') {
    return name
      .replace(/^Galaxy Book/i, '갤럭시북')
      .replace(/^Galaxy Tab\s+/i, '갤럭시탭 ')
      .replace(/^Galaxy Watch/i, '갤럭시워치')
      .replace(/^Galaxy Buds/i, '갤럭시버즈');
  }
  if (brand === 'lg') {
    return name
      .replace(/^LG\s+gram\s+Pro\s+AI\s+/i, 'LG 그램 프로 ')
      .replace(/^LG\s+gram\s+Pro\s+/i, 'LG 그램 프로 ')
      .replace(/^LG\s+gram\s+/i, 'LG 그램 ')
      .replace(/^LG\s+xboom\s+/i, 'LG 엑스붐 ')
      .replace(/\s*\(20\d\d\)/g, '');
  }
  if (brand === 'sony') {
    return name.replace(/^Sony\s+/i, '소니 ');
  }
  if (brand === 'bose') {
    return name
      .replace(/^Bose\s+QuietComfort\s+Ultra\s+Earbuds\s*\(2nd Gen\)/i, '보스 QC 울트라 이어버드 2세대')
      .replace(/^Bose\s+Ultra\s+Open\s+Earbuds/i, '보스 울트라 오픈 이어버드');
  }
  if (brand === 'sennheiser') {
    return name
      .replace(/^Sennheiser\s+Accentum\s+True\s+Wireless/i, '젠하이저 액센텀 트루 와이어리스')
      .replace(/^Sennheiser\s+Momentum\s+Sport/i, '젠하이저 모멘텀 스포츠');
  }
  if (brand === 'harman kardon') {
    return name
      .replace(/^Harman Kardon\s+Onyx Studio\s+/i, '하만카돈 오닉스 스튜디오 ')
      .replace(/^Harman Kardon\s+Go \+ Play\s+/i, '하만카돈 고플레이 ');
  }
  return name;
}

function isStrongRetailCode(code) {
  if (!code) return false;
  const c = String(code).trim();
  if (/^\d{5,8}$/.test(c)) return false; // numeric-only Bose/Sennheiser part numbers rarely indexed on Danawa
  if (/^\d{6}-\d{4}$/.test(c)) return false; // Bose 881046-0010 rarely indexed
  if (/^[A-Z0-9]{5}KH\/A$/i.test(c)) return true; // Apple KR MPN
  if (/^(NT|1[4-7][ZU]|GA|UX|FA|SFG|DX|C3M|16-|83[A-Z]|ZA[DE])/i.test(c)) return true; // Laptop/Lenovo KR codes
  if (/^(WF-|SRS-)/i.test(c)) return true; // Sony audio codes
  return false;
}

function buildCatalogSkuQueries(sku) {
  const category = String(sku.category_code || '').toLowerCase();
  const brand = String(sku.brand || '').toLowerCase();
  const mpn = normalizeText(sku.manufacturer_part_number);
  const mn = normalizeText(sku.model_number);
  const koName = normalizeText(getKoreanQueryModelName(sku));
  const enName = normalizeText(sku.model_name).replace(/\s*\(20\d\d\)/g, '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const storageToken = adapterModule.formatStorageToken(sku.storage_gb);
  const ramToken = sku.ram_gb != null ? `${Number(sku.ram_gb)}GB` : '';
  const opts = parseJson(sku.options_json);

  const candidates = [];
  const push = q => {
    const clean = normalizeText(String(q || '').replace(/[;&|`$<>\\]/g, ' '));
    if (!clean || clean.length > 120) return;
    try {
      const safe = adapterModule.validateQueryInput(clean);
      if (!candidates.includes(safe)) candidates.push(safe);
    } catch {
      // ignore invalid query shape
    }
  };

  if (category === 'laptop') {
    if (isStrongRetailCode(mpn)) push(mpn);
    if (mn && mn !== mpn && !/^A\d{4}$/.test(mn)) push(mn);
    if (brand === 'apple') {
      push([koName, ramToken, storageToken].filter(Boolean).join(' '));
    } else {
      push([koName, mpn || mn].filter(Boolean).join(' '));
      push([enName, storageToken].filter(Boolean).join(' '));
    }
  } else if (category === 'tablet') {
    if (isStrongRetailCode(mpn)) push(mpn);
    if (brand === 'samsung' && mn) {
      push([mn, storageToken].filter(Boolean).join(' '));
      push([koName, storageToken].filter(Boolean).join(' '));
    } else if (brand === 'apple') {
      push([koName, storageToken, 'Wi-Fi'].filter(Boolean).join(' '));
    } else {
      if (mn) push([sku.brand, mn].filter(Boolean).join(' '));
      push([koName, storageToken].filter(Boolean).join(' '));
    }
  } else if (category === 'smartwatch') {
    const sizeToken = opts.case_size_mm ? `${opts.case_size_mm}mm` : '';
    const connToken = sku.connectivity === 'bluetooth' ? '블루투스' : '';
    if (mn) push([mn, sizeToken].filter(Boolean).join(' '));
    push([koName, connToken].filter(Boolean).join(' '));
  } else if (category === 'earbuds') {
    if (brand === 'apple' && isStrongRetailCode(mpn)) push(mpn);
    if (brand === 'samsung' && mn) push(mn);
    if (brand === 'sony' && mn) push(mn);
    push(koName);
    if (enName !== koName) push(enName);
  } else if (category === 'speaker') {
    if (brand === 'sony' && mn) push(mn);
    push(koName);
    if (enName !== koName) push(enName);
    if (mn && mn.length >= 5 && !/^[A-Z]+$/.test(mn)) push(mn);
  }

  return candidates.slice(0, 3);
}

function classifyCatalogDisqualifiedListing(item = {}, sku = {}) {
  const category = String(sku.category_code || '').toLowerCase();
  const title = normalizeText(item.productName);
  const catCode = normalizeText(item.category);
  const combinedLower = `${title} ${normalizeText(item.conditions_text)}`.toLowerCase();
  const reasons = [];
  let exclusionCategory = null;

  const addReason = (code, cat) => {
    if (!reasons.includes(code)) reasons.push(code);
    if (!exclusionCategory) exclusionCategory = cat;
  };

  // Danawa numeric category tree guard (blocks luggage, kitchen appliances, etc.)
  const allowedPrefixes = ALLOWED_DANAWA_CATEGORY_PREFIXES[category];
  if (catCode && /^\d+\|/.test(catCode) && Array.isArray(allowedPrefixes)) {
    if (!allowedPrefixes.some(prefix => catCode.startsWith(prefix))) {
      addReason(`DANAWA_CATEGORY_MISMATCH:${catCode}`, 'wrong_category');
    }
  }

  for (const kw of USED_REFURB_KEYWORDS) {
    if (kw === 'a급' || kw === 'b급' || kw === 's급') {
      const gradeRe = new RegExp(`(^|[\\s[/,(])${escapeRegExp(kw)}($|[\\s\\]/,)])`, 'i');
      if (gradeRe.test(combinedLower)) {
        addReason(`USED_OR_REFURB_KEYWORD:${kw}`, 'used_or_refurb');
        break;
      }
    } else if (combinedLower.includes(kw)) {
      addReason(`USED_OR_REFURB_KEYWORD:${kw}`, 'used_or_refurb');
      break;
    }
  }

  for (const kw of OVERSEAS_KEYWORDS) {
    if (combinedLower.includes(kw)) {
      addReason(`OVERSEAS_KEYWORD:${kw}`, 'overseas');
      break;
    }
  }

  for (const kw of CARRIER_CONTRACT_KEYWORDS) {
    if (combinedLower.includes(kw)) {
      addReason(`CARRIER_CONTRACT_SIGNAL:${kw}`, 'carrier_contract');
      break;
    }
  }

  for (const kw of CONDITIONAL_DISCOUNT_KEYWORDS) {
    if (combinedLower.includes(kw)) {
      addReason(`CONDITIONAL_DISCOUNT_KEYWORD:${kw}`, 'conditional_discount');
      break;
    }
  }

  for (const kw of OUT_OF_STOCK_KEYWORDS) {
    if (combinedLower.includes(kw)) {
      addReason(`OUT_OF_STOCK_KEYWORD:${kw}`, 'out_of_stock');
      break;
    }
  }

  for (const kw of COMMON_ACCESSORY_KEYWORDS) {
    if (combinedLower.includes(kw)) {
      addReason(`ACCESSORY_KEYWORD:${kw}`, 'accessory_or_bundle');
      break;
    }
  }

  const extraExclusions = CATEGORY_EXTRA_EXCLUSIONS[category] || [];
  for (const kw of extraExclusions) {
    if (kw === 'duo') {
      if (/\bduo\b/i.test(combinedLower)) {
        addReason(`BUNDLE_OR_PART_KEYWORD:${kw}`, 'accessory_or_bundle');
        break;
      }
    } else if (combinedLower.includes(kw)) {
      addReason(`BUNDLE_OR_PART_KEYWORD:${kw}`, 'accessory_or_bundle');
      break;
    }
  }

  // Price floor validation
  const minPrice = Number(item.minPrice);
  const floor = MIN_PRICE_BY_CATEGORY[category] || 20000;
  if (!Number.isSafeInteger(minPrice) || minPrice <= 0) {
    addReason('PRICE_MISSING_OR_INVALID', 'invalid_price');
  } else if (minPrice < floor) {
    addReason(`ABNORMAL_LOW_PRICE:<${floor}`, 'abnormal_price');
  }

  if (!item.danawaProductUrl || !/^https:\/\/prod\.danawa\.com\/info\/\?pcode=\d+$/.test(item.danawaProductUrl)) {
    addReason('INVALID_DANAWA_PRODUCT_URL', 'invalid_url');
  }

  return {
    disqualified: reasons.length > 0,
    exclusionCategory,
    reasons,
  };
}

function verifyBrand(title, sku) {
  const brandKey = String(sku.brand || '').toLowerCase();
  const aliases = BRAND_ALIASES[brandKey] || [brandKey];
  const lower = title.toLowerCase();
  const hasBrand = aliases.some(alias => lower.includes(alias));
  if (!hasBrand) {
    // Allow explicit exact MPN match even if Danawa omitted brand prefix
    const mpn = normalizeText(sku.manufacturer_part_number);
    if (mpn && isStrongRetailCode(mpn) && lower.includes(mpn.toLowerCase())) {
      return { ok: true };
    }
    return { ok: false, reason: 'BRAND_MISMATCH' };
  }
  return { ok: true };
}

function extractLaptopCapacities(title) {
  const text = String(title || '');
  const ramValues = new Set();
  const storageValues = new Set();

  // Explicit RAM patterns: "램16GB", "RAM 16GB", "16GB RAM", "메모리 16GB", "(16GB, SSD 512GB)"
  const ramRegex = /(?:램|ram|메모리)\s*(\d{1,3})\s*g(?:b)?(?![a-z0-9])|\b(8|12|16|18|24|32|36|48|64)\s*gb\s*(?:ram|램)/gi;
  let m;
  while ((m = ramRegex.exec(text)) !== null) {
    const val = Number(m[1] || m[2]);
    if (val >= 4 && val <= 128) ramValues.add(val);
  }

  // Explicit SSD/Storage patterns: "SSD 512GB", "NVMe 1TB", "SSD 256GB", "1TB SSD"
  const ssdRegex = /(?:ssd|nvme|저장장치|하드)\s*(\d+(?:\.\d+)?)\s*(tb|gb)(?![a-z0-9])|\b(128|256|512)\s*gb\s*(?:ssd|nvme)|\b([124])\s*tb\s*(?:ssd|nvme)?/gi;
  while ((m = ssdRegex.exec(text)) !== null) {
    if (m[1] && m[2]) {
      const gb = m[2].toLowerCase() === 'tb' ? Math.round(Number(m[1]) * 1024) : Math.round(Number(m[1]));
      if (gb >= 64) storageValues.add(gb);
    } else if (m[3]) {
      storageValues.add(Number(m[3]));
    } else if (m[4]) {
      storageValues.add(Number(m[4]) * 1024);
    }
  }

  // Pair patterns like "16GB/512GB" or "16G/1TB" or "(SSD 512GB)"
  const pairRegex = /\b(8|12|16|18|24|32|36|48|64)\s*g(?:b)?\s*[/+,]\s*(?:ssd\s*)?(\d+(?:\.\d+)?)\s*(tb|gb|t|g)\b/gi;
  while ((m = pairRegex.exec(text)) !== null) {
    ramValues.add(Number(m[1]));
    const unit = m[3].toLowerCase();
    const gb = (unit === 'tb' || unit === 't') ? Math.round(Number(m[2]) * 1024) : Math.round(Number(m[2]));
    if (gb >= 64) storageValues.add(gb);
  }

  // Standalone storage tokens 128/256/512GB (excluding VRAM like "RTX 5060 8GB" which is <= 24GB)
  const standaloneStorage = /(?<![a-z0-9])(128|256|512)\s*gb(?![a-z0-9])/gi;
  while ((m = standaloneStorage.exec(text)) !== null) {
    storageValues.add(Number(m[1]));
  }

  return {
    ramValues: [...ramValues],
    storageValues: [...storageValues],
  };
}

function extractTabletCapacities(title) {
  const text = String(title || '');
  const storageValues = new Set();
  const ramValues = new Set();

  const pairRegex = /\b(\d{1,2})\s*g(?:b)?\s*[/+]\s*(\d+(?:\.\d+)?)\s*(tb|gb)\b/gi;
  let m;
  while ((m = pairRegex.exec(text)) !== null) {
    const r = Number(m[1]);
    const gb = m[3].toLowerCase() === 'tb' ? Math.round(Number(m[2]) * 1024) : Math.round(Number(m[2]));
    if (r >= 2 && r <= 24) ramValues.add(r);
    if (gb >= 32) storageValues.add(gb);
  }

  const tokenRegex = /(?:(ram|램)\s*)?(\d+(?:\.\d+)?)\s*(tb|gb)(?![a-z0-9])/gi;
  while ((m = tokenRegex.exec(text)) !== null) {
    const ramPref = Boolean(m[1]);
    const gb = m[3].toLowerCase() === 'tb' ? Math.round(Number(m[2]) * 1024) : Math.round(Number(m[2]));
    if (ramPref || (gb >= 2 && gb <= 24)) ramValues.add(gb);
    else if (gb >= 32) storageValues.add(gb);
  }

  return {
    ramValues: [...ramValues],
    storageValues: [...storageValues],
  };
}

function extractConflictingIdentifiers(title, sku, allowedCodes = null) {
  const expectedSet = new Set(
    [sku.model_number, sku.manufacturer_part_number, sku.sku_code, ...(Array.isArray(allowedCodes) ? allowedCodes : [])]
      .filter(Boolean)
      .map(s => String(s).trim().toUpperCase())
  );
  const upper = String(title || '').toUpperCase();

  // Check Apple KH/A MPN conflicts
  const appleMpns = upper.match(/\b[A-Z0-9]{5}KH\/A\b/g) || [];
  for (const code of appleMpns) {
    if (!expectedSet.has(code)) return `CONFLICTING_APPLE_MPN:${code}`;
  }

  // Check Samsung SM- codes (strip KOO suffix for base comparison)
  const smCodes = upper.match(/\bSM-[A-Z]\d{3}[A-Z0-9]*\b/g) || [];
  for (const code of smCodes) {
    const base = code.slice(0, 7); // e.g. SM-X730
    if (!expectedSet.has(code) && !expectedSet.has(base)) {
      return `CONFLICTING_SAMSUNG_CODE:${code}`;
    }
  }

  // Check Samsung laptop NT codes (e.g. NT960XHA-KC71G vs NT960XHA-KC51G)
  const ntCodes = upper.match(/\bNT\d{3}[A-Z]{3}-[A-Z0-9]{4,6}\b/g) || [];
  for (const code of ntCodes) {
    if (!expectedSet.has(code)) return `CONFLICTING_NT_CODE:${code}`;
  }

  // Check LG gram / ultraPC codes (e.g. 16Z95U-GS5WK vs 16Z95U-GS7WK)
  const lgCodes = upper.match(/\b1[4-7][ZU]\d{2}[A-Z]{1,2}-[A-Z0-9]{5}\b/g) || [];
  for (const code of lgCodes) {
    if (!expectedSet.has(code)) return `CONFLICTING_LG_CODE:${code}`;
  }

  // Check ASUS / HP / Lenovo / MSI / Acer specific full SKU codes
  const specificCodes = upper.match(/\b(?:GA|UX|FA)\d{3}[A-Z]{2}-[A-Z0-9]{5,7}\b|\b16-[A-Z]\d{4}[A-Z]{2}\b|\b83[A-Z0-9]{8}\b|\bZA[A-Z0-9]{8}\b|\bSFG\d{2}-\d{2}-[A-Z0-9]{4}\b|\bC3MG-[A-Z0-9]{6}\b/g) || [];
  for (const code of specificCodes) {
    if (!expectedSet.has(code)) return `CONFLICTING_SKU_CODE:${code}`;
  }

  return null;
}

const QUALIFIER_CHECKS = [
  { key: 'ultra', re: /\bultra\b|울트라/i },
  { key: 'pro', re: /\bpro\b|프로/i },
  { key: 'max', re: /\bmax\b|맥스/i },
  { key: 'air', re: /\bair\b|에어/i },
  { key: 'fe', re: /\bfe\b/i },
  { key: 'classic', re: /\bclassic\b|클래식/i },
  { key: 'mini', re: /\bmini\b|미니/i },
  { key: 'lite', re: /\blite\b|라이트(?!\s*(?:골드|블루|그린|그레이))/i },
  { key: '360', re: /\b360\b/i },
  { key: 'open', re: /\bopen\b|오픈/i },
  { key: 'fit', re: /\bfit\b|핏/i },
  { key: 'sport', re: /\bsport\b|스포츠/i },
  { key: 'plus', re: /\bplus\b|플러스|\+(?=\s|$|[\])(/,가-힣])/i },
  { key: '2nd_gen', re: /2nd\s*gen|2세대/i },
  { key: 'idea', re: /\bidea\b|아이디어/i },
  { key: 'studio', re: /\bstudio\b|스튜디오/i },
];

const TITLE_COLOR_PATTERNS = [
  { group: 'midnight', label: '미드나이트', re: /미드나이트|\bmidnight\b/i },
  { group: 'black', label: '블랙', re: /스페이스\s*블랙|이클립스\s*블랙|쉐도우\s*블랙|제트\s*블랙|블랙|\bblack\b/i },
  { group: 'silver', label: '실버', re: /플래티넘\s*실버|미카\s*실버|실버|\bsilver\b/i },
  { group: 'gray', label: '그레이/그라파이트', re: /스페이스\s*그레이|이클립스\s*그레이|스텔스\s*그레이|루나\s*그레이|그라파이트|그레이|\b(?:gray|grey|graphite)\b/i },
  { group: 'white_gray', label: '화이트그레이', re: /화이트\s*그레이/i },
  { group: 'white', label: '화이트', re: /에센스\s*화이트|스칸디나비안\s*화이트|클라우드\s*화이트|스타\s*화이트|스타라이트|화이트|\b(?:white|starlight)\b/i },
  { group: 'blue', label: '블루', re: /스카이\s*블루|코스믹\s*블루|아이스\s*블루|블루(?!\s*투스|\s*라이트)|\bblue(?!tooth)\b/i },
  { group: 'cream', label: '크림', re: /크림|\bcream\b/i },
];

function detectColorGroup(text) {
  const s = normalizeText(text);
  if (!s) return null;
  for (const entry of TITLE_COLOR_PATTERNS) {
    if (entry.re.test(s)) return entry;
  }
  return null;
}

function buildHardwareConfigKey(sku) {
  const opts = parseJson(sku.options_json);
  const { weight_g, ...hardwareOpts } = opts;
  const sortedOpts = Object.entries(hardwareOpts)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([
    String(sku.category_code || '').toLowerCase(),
    String(sku.model_id),
    sku.storage_gb != null ? Number(sku.storage_gb) : null,
    sku.ram_gb != null ? Number(sku.ram_gb) : null,
    sku.connectivity || null,
    sortedOpts,
  ]);
}

function isExactConfigLaptopCode(code) {
  const c = normalizeText(code).toUpperCase();
  if (!c) return false;
  if (/^[A-Z0-9]{5}KH\/A$/.test(c)) return true; // Apple exact SKU
  if (/^NT\d{3}[A-Z]{3}-[A-Z0-9]{4,6}$/.test(c)) return true; // Samsung Galaxy Book exact SKU
  if (/^1[4-7][ZUG]\d{2}[A-Z]{1,2}-[A-Z0-9]{5}$/.test(c)) return true; // LG gram / ultraPC / UltraGear exact SKU
  if (/^(?:GA|GU|UX|FA)\d{3}[A-Z]{2}-[A-Z0-9]{5,7}$/.test(c)) return true; // ASUS exact SKU
  if (/^16-[A-Z]\d{4}[A-Z]{2}$/.test(c)) return true; // HP exact SKU
  if (/^(?:83|21)[A-Z0-9]{8}$/.test(c)) return true; // Lenovo exact KR SKU
  if (/^SFG\d{2}-\d{2}-[A-Z0-9]{4}$/.test(c)) return true; // Acer exact SKU
  if (/^DX\d{4}-[A-Z0-9]{6}$/.test(c)) return true; // Dell exact SKU
  if (/^C3M[A-Z]-[A-Z0-9]{6}$/.test(c)) return true; // MSI exact SKU
  return false;
}

const LUNAR_LAKE_ARC_130V_CPUS = new Set(['INTEL:226V', 'INTEL:228V', 'INTEL:236V', 'INTEL:238V']);
const LUNAR_LAKE_ARC_140V_CPUS = new Set(['INTEL:256V', 'INTEL:258V', 'INTEL:266V', 'INTEL:268V', 'INTEL:288V']);

function extractLaptopCpuTokens(text) {
  const s = normalizeText(text);
  const specificCodes = new Set();
  const families = new Set();
  if (!s) return { specificCodes: [], families: [] };

  // 1. Intel Core i3/i5/i7/i9 explicit models (e.g., i5-1334U, i5-13500HX, i7-1360P, i7-14650HX, i9-14900HX)
  const intelCoreIRe = /\b(i[3579])[-\s]?(\d{4,5}[A-Z]{1,2})\b/gi;
  let m;
  while ((m = intelCoreIRe.exec(s)) !== null) {
    const tier = m[1].toUpperCase();
    const model = m[2].toUpperCase();
    specificCodes.add(`INTEL:${tier}-${model}`);
    families.add(`INTEL_${tier}`);
  }

  // 2. Intel Core Ultra / Core Series 1/2/3 explicit codes (e.g., 125H, 155H, 185H, 150U, 225H, 226V, 228V, 256V, 258V, 268V, 356H, 388H)
  const intelUltraCodeRe = /(?:^|[\s(/,_+-]|울트라\s*[xX]?[579]\s*-?|ultra\s*[xX]?[579]\s*-?|코어\s*[579]\s*-?|core\s*[579]\s*-?)([123](?:20|25|26|28|35|36|38|50|51|55|56|58|65|66|68|85|86|88)(?:HX|H|U|V))(?=$|[\s)/,_+]|[^A-Z0-9])/gi;
  while ((m = intelUltraCodeRe.exec(s)) !== null) {
    const code = m[1].toUpperCase();
    specificCodes.add(`INTEL:${code}`);
    if (/^(?:125|135|225|226|228|235|236|238|325|335)/.test(code)) families.add('INTEL_ULTRA_5');
    else if (/^(?:155|165|255|256|258|265|266|268|355|356|358|365|368)/.test(code)) families.add('INTEL_ULTRA_7');
    else if (/^(?:185|285|286|288|385|386|388)/.test(code)) families.add('INTEL_ULTRA_9');
  }

  // 3. AMD Ryzen AI explicit models (e.g., Ryzen AI 5 435, Ryzen AI 9 HX 370, 라이젠 AI 9 365)
  const ryzenAiRe = /(?:ryzen|라이젠)\s*ai\s*(?:max\+?\s*)?([579])\s*(hx\s*)?(\d{3})\b/gi;
  while ((m = ryzenAiRe.exec(s)) !== null) {
    const tier = m[1];
    const hx = m[2] ? 'HX' : '';
    const num = m[3];
    specificCodes.add(`AMD:AI${tier}-${hx}${num}`);
    families.add(`AMD_RYZEN_AI_${tier}`);
  }

  // 4. AMD Ryzen 4-digit mobile CPUs (e.g., 7735HS, 8845HS, 8940HX)
  const ryzenNumRe = /(?:(?:ryzen|라이젠)\s*[3579]?\s*-?\s*|(?<![A-Z0-9]))([56789]\d{3}(?:HX|HS))(?![A-Z0-9])/gi;
  while ((m = ryzenNumRe.exec(s)) !== null) {
    specificCodes.add(`AMD:${m[1].toUpperCase()}`);
  }

  // 5. Family-level tokens (used when listing/SKU omits exact 3-digit code or conflicts at tier level)
  const ultraTierRe = /(?:core\s*ultra|코어\s*울트라|울트라)\s*(?:x)?([579])\b/gi;
  while ((m = ultraTierRe.exec(s)) !== null) {
    families.add(`INTEL_ULTRA_${m[1]}`);
  }
  const ryzenAiTierRe = /(?:ryzen|라이젠)\s*ai\s*([579])\b/gi;
  while ((m = ryzenAiTierRe.exec(s)) !== null) {
    families.add(`AMD_RYZEN_AI_${m[1]}`);
  }
  const ryzenTierRe = /(?:ryzen|라이젠)\s*([579])(?!\s*ai\b)/gi;
  while ((m = ryzenTierRe.exec(s)) !== null) {
    if (![...families].some(f => f.startsWith(`AMD_RYZEN_AI_${m[1]}`))) {
      families.add(`AMD_RYZEN_${m[1]}`);
    }
  }

  return {
    specificCodes: [...specificCodes],
    families: [...families],
  };
}

function extractLaptopGpuTokens(text, impliedCpuCodes = []) {
  const s = normalizeText(text);
  const discreteGpus = new Set();
  const arcModels = new Set();
  const radeonModels = new Set();
  let hasGenericRtx = false;
  let hasGenericIntegrated = false;

  if (s) {
    // 1. NVIDIA GeForce RTX discrete GPUs (e.g., RTX 3050, RTX 4060, RTX 4070, RTX 4080, RTX 5060, RTX 5070 Ti)
    const rtxRe = /(?:geforce\s*|지포스\s*)?rtx\s*(20[5678]0|30[56789]0|40[56789]0|50[56789]0)(?:\s*(ti|super))?\b/gi;
    let m;
    while ((m = rtxRe.exec(s)) !== null) {
      const suffix = m[2] ? m[2].toUpperCase() : '';
      discreteGpus.add(`NVIDIA:RTX${m[1]}${suffix}`);
    }
    if (discreteGpus.size === 0 && /(?:geforce|nvidia|지포스)\s*(?:geforce\s*)?rtx\b|\brtx\b/i.test(s)) {
      hasGenericRtx = true;
    }

    // 2. Intel Arc numbered iGPUs (Arc 130V vs Arc 140V, Arc 130T/140T, Arc B370/B390)
    const arcRe = /(?:(?:intel\s*|인텔\s*)?(?:arc|아크)\s*(?:graphics\s*|그래픽\s*)?|(?:^|[\s(/,_+-]))(130V|140V|130T|140T|B370|B390)(?=$|[\s)/,_+]|[^A-Z0-9])/gi;
    while ((m = arcRe.exec(s)) !== null) {
      arcModels.add(`INTEL_ARC:${m[1].toUpperCase()}`);
    }

    // 3. AMD Radeon numbered iGPUs / dGPUs (e.g., Radeon 840M, 880M, 890M, RX 7600S)
    const radeonRe = /(?:radeon|라데온)\s*(6[68]0M|7[468]0M|8[4689]0M|RX\s*\d{4}[A-Z]?)\b/gi;
    while ((m = radeonRe.exec(s)) !== null) {
      const code = m[1].replace(/\s+/g, '').toUpperCase();
      if (code.startsWith('RX')) {
        discreteGpus.add(`AMD:${code}`);
      } else {
        radeonModels.add(`AMD_RADEON:${code}`);
      }
    }

    if (/(?:intel\s*arc|인텔\s*아크|iris\s*xe|아이리스|uhd\s*graphics|intel\s*graphics|내장\s*그래픽)/i.test(s)) {
      hasGenericIntegrated = true;
    }
  }

  // Imply exact Lunar Lake Arc iGPU (130V vs 140V) from expected CPU when SKU specs omit the exact Arc number
  if (arcModels.size === 0 && Array.isArray(impliedCpuCodes)) {
    for (const cpuCode of impliedCpuCodes) {
      if (LUNAR_LAKE_ARC_130V_CPUS.has(cpuCode)) arcModels.add('INTEL_ARC:130V');
      else if (LUNAR_LAKE_ARC_140V_CPUS.has(cpuCode)) arcModels.add('INTEL_ARC:140V');
    }
  }

  const specificGpus = [...discreteGpus, ...arcModels, ...radeonModels];
  return {
    discreteGpus: [...discreteGpus],
    arcModels: [...arcModels],
    radeonModels: [...radeonModels],
    specificGpus,
    hasGenericRtx,
    hasGenericIntegrated,
  };
}

function verifyLaptopCpuAndGpu(title, sku, { mpnInTitle = false, queriedByStrongMpn = false, exactMnInTitle = false } = {}) {
  const opts = parseJson(sku.options_json);
  const specs = parseJson(sku.specs_json);
  const expectedCpuText = normalizeText(opts.cpu || specs.cpu);
  const expectedGpuText = normalizeText(opts.gpu || specs.gpu);
  const hasExactConfigCode = Boolean(mpnInTitle || queriedByStrongMpn || exactMnInTitle);

  const skuCpu = extractLaptopCpuTokens(expectedCpuText);
  const titleCpu = extractLaptopCpuTokens(title);

  // Ambiguous multi-CPU listing (e.g., "226V / 228V 선택") must never auto-save
  if (titleCpu.specificCodes.length > 1) {
    return {
      ok: false,
      exclusionCategory: 'cpu_ambiguous',
      reason: `LAPTOP_CPU_AMBIGUOUS:${titleCpu.specificCodes.join(',')}`,
    };
  }

  if (skuCpu.specificCodes.length === 1) {
    const expectedCode = skuCpu.specificCodes[0];
    if (titleCpu.specificCodes.length === 1) {
      if (titleCpu.specificCodes[0] !== expectedCode) {
        return {
          ok: false,
          exclusionCategory: 'cpu_mismatch',
          reason: `LAPTOP_CPU_MISMATCH:expected=${expectedCode},got=${titleCpu.specificCodes[0]}`,
        };
      }
    } else {
      // No specific CPU code in title: block if family conflicts, or if exact retail config code is also missing
      if (titleCpu.families.length > 1) {
        return {
          ok: false,
          exclusionCategory: 'cpu_ambiguous',
          reason: `LAPTOP_CPU_FAMILY_AMBIGUOUS:${titleCpu.families.join(',')}`,
        };
      }
      if (skuCpu.families.length > 0 && titleCpu.families.length === 1 && !skuCpu.families.includes(titleCpu.families[0])) {
        return {
          ok: false,
          exclusionCategory: 'cpu_mismatch',
          reason: `LAPTOP_CPU_FAMILY_MISMATCH:expected=${skuCpu.families.join('|')},got=${titleCpu.families[0]}`,
        };
      }
      if (!hasExactConfigCode) {
        return {
          ok: false,
          exclusionCategory: 'cpu_missing',
          reason: `LAPTOP_CPU_MISSING:expected=${expectedCode}`,
        };
      }
    }
  } else if (skuCpu.families.length > 0) {
    if (titleCpu.families.length > 1) {
      return {
        ok: false,
        exclusionCategory: 'cpu_ambiguous',
        reason: `LAPTOP_CPU_FAMILY_AMBIGUOUS:${titleCpu.families.join(',')}`,
      };
    }
    if (titleCpu.families.length === 1 && !skuCpu.families.includes(titleCpu.families[0])) {
      return {
        ok: false,
        exclusionCategory: 'cpu_mismatch',
        reason: `LAPTOP_CPU_FAMILY_MISMATCH:expected=${skuCpu.families.join('|')},got=${titleCpu.families[0]}`,
      };
    }
    if (titleCpu.specificCodes.length === 1) {
      const gotVendor = titleCpu.specificCodes[0].split(':')[0];
      const expectedVendor = skuCpu.families[0].startsWith('AMD_') ? 'AMD' : 'INTEL';
      if (gotVendor !== expectedVendor) {
        return {
          ok: false,
          exclusionCategory: 'cpu_mismatch',
          reason: `LAPTOP_CPU_VENDOR_MISMATCH:expected=${expectedVendor},got=${titleCpu.specificCodes[0]}`,
        };
      }
    }
    if (!hasExactConfigCode && titleCpu.families.length === 0 && titleCpu.specificCodes.length === 0) {
      return {
        ok: false,
        exclusionCategory: 'cpu_missing',
        reason: `LAPTOP_CPU_MISSING:expected=${skuCpu.families.join('|')}`,
      };
    }
  }

  // GPU verification
  const skuGpu = extractLaptopGpuTokens(expectedGpuText, skuCpu.specificCodes);
  const titleGpu = extractLaptopGpuTokens(title);

  // Ambiguous multi-GPU listing (e.g., "Arc 130V/140V", "RTX 4060/4070") must never auto-save
  if (titleGpu.specificGpus.length > 1) {
    return {
      ok: false,
      exclusionCategory: 'gpu_ambiguous',
      reason: `LAPTOP_GPU_AMBIGUOUS:${titleGpu.specificGpus.join(',')}`,
    };
  }

  const skuHasDiscrete = skuGpu.discreteGpus.length > 0 || skuGpu.hasGenericRtx;
  const titleHasDiscrete = titleGpu.discreteGpus.length > 0 || titleGpu.hasGenericRtx;

  if (skuHasDiscrete) {
    if (skuGpu.discreteGpus.length > 0 && titleGpu.discreteGpus.length > 0 && !skuGpu.discreteGpus.includes(titleGpu.discreteGpus[0])) {
      return {
        ok: false,
        exclusionCategory: 'gpu_mismatch',
        reason: `LAPTOP_GPU_MISMATCH:expected=${skuGpu.discreteGpus[0]},got=${titleGpu.discreteGpus[0]}`,
      };
    }
    if (!titleHasDiscrete && (titleGpu.arcModels.length > 0 || titleGpu.radeonModels.length > 0)) {
      return {
        ok: false,
        exclusionCategory: 'gpu_mismatch',
        reason: `LAPTOP_GPU_DISCRETE_VS_IGPU:expected=${skuGpu.discreteGpus[0] || 'NVIDIA:RTX'},got=${titleGpu.specificGpus[0]}`,
      };
    }
    if (!hasExactConfigCode && !titleHasDiscrete) {
      return {
        ok: false,
        exclusionCategory: 'gpu_missing',
        reason: `LAPTOP_GPU_MISSING:expected=${skuGpu.discreteGpus[0] || 'NVIDIA:RTX'}`,
      };
    }
  } else {
    // Integrated-GPU SKU must never match a discrete RTX/RX listing
    if (titleHasDiscrete) {
      return {
        ok: false,
        exclusionCategory: 'gpu_mismatch',
        reason: `LAPTOP_DISCRETE_GPU_FOR_IGPU_SKU:got=${titleGpu.discreteGpus[0] || 'NVIDIA:RTX'}`,
      };
    }
    if (skuGpu.arcModels.length > 0 && titleGpu.arcModels.length > 0 && !skuGpu.arcModels.includes(titleGpu.arcModels[0])) {
      return {
        ok: false,
        exclusionCategory: 'gpu_mismatch',
        reason: `LAPTOP_GPU_MISMATCH:expected=${skuGpu.arcModels[0]},got=${titleGpu.arcModels[0]}`,
      };
    }
    if (skuGpu.radeonModels.length > 0 && titleGpu.radeonModels.length > 0 && !skuGpu.radeonModels.includes(titleGpu.radeonModels[0])) {
      return {
        ok: false,
        exclusionCategory: 'gpu_mismatch',
        reason: `LAPTOP_GPU_MISMATCH:expected=${skuGpu.radeonModels[0]},got=${titleGpu.radeonModels[0]}`,
      };
    }
  }

  return {
    ok: true,
    exclusionCategory: null,
    reason: null,
    matchedCpu: titleCpu.specificCodes[0] || skuCpu.specificCodes[0] || null,
    matchedGpu: titleGpu.specificGpus[0] || skuGpu.specificGpus[0] || null,
  };
}

function verifyCatalogColorMatch(title, sku) {
  // Color-agnostic pricing policy: hardware configuration determines price; color differences do not block matching.
  const expectedColor = detectColorGroup(sku.color);
  const titleColor = detectColorGroup(title);
  const exactColorMatch = Boolean(expectedColor && titleColor && expectedColor.group === titleColor.group);
  return {
    ok: true,
    exactColorMatch,
    explicitTitleColor: titleColor ? titleColor.label : null,
  };
}

function checkQualifierParity(title, sku, keysToEnforce) {
  const modelName = String(sku.model_name || '');
  const opts = parseJson(sku.options_json);
  const modelContext = `${modelName} ${opts.cpu || ''}`;
  for (const q of QUALIFIER_CHECKS) {
    if (!keysToEnforce.includes(q.key)) continue;
    const expectedHas = q.re.test(modelContext);
    const titleHas = q.re.test(title);
    if (expectedHas !== titleHas) {
      return `QUALIFIER_CONFLICT:${q.key}`;
    }
  }
  return null;
}

function matchDanawaItemToCatalogSku(item = {}, sku = {}, options = {}) {
  const title = normalizeText(item.productName);
  const category = String(sku.category_code || '').toLowerCase();
  const brand = String(sku.brand || '').toLowerCase();
  const opts = parseJson(sku.options_json);

  const dq = classifyCatalogDisqualifiedListing(item, sku);
  if (dq.disqualified) {
    return {
      matched: false,
      disqualified: true,
      exclusionCategory: dq.exclusionCategory,
      reasons: dq.reasons,
      item,
    };
  }

  const brandCheck = verifyBrand(title, sku);
  if (!brandCheck.ok) {
    return {
      matched: false,
      disqualified: false,
      exclusionCategory: 'brand_mismatch',
      reasons: [brandCheck.reason],
      item,
    };
  }

  const conflict = extractConflictingIdentifiers(title, sku, options.allowedGroupCodes);
  if (conflict) {
    return {
      matched: false,
      disqualified: false,
      exclusionCategory: 'identifier_conflict',
      reasons: [conflict],
      item,
    };
  }

  const upperTitle = title.toUpperCase();
  const mpn = normalizeText(sku.manufacturer_part_number).toUpperCase();
  const mn = normalizeText(sku.model_number).toUpperCase();
  const mpnInTitle = Boolean(mpn && isStrongRetailCode(mpn) && upperTitle.includes(mpn));
  const mnInTitle = Boolean(mn && mn.length >= 4 && upperTitle.includes(mn));
  const queriedByStrongMpn = Boolean(
    options.matchedQuery && mpn && isStrongRetailCode(mpn)
    && normalizeText(options.matchedQuery).toUpperCase() === mpn
  );
  const queriedByStrongMn = Boolean(
    options.matchedQuery && mn && mn.length >= 5
    && normalizeText(options.matchedQuery).toUpperCase().startsWith(mn)
  );

  const canonTitle = canonicalizeCatalogText(title);
  const canonModel = canonicalizeCatalogText(
    String(sku.model_name || '')
      .replace(/^\b(?:LG|ASUS|Lenovo|HP|Dell|Acer|MSI|Sony|JBL|Bose|Sennheiser|Harman Kardon)\b\s+/i, '')
      .replace(/\s*\(20\d\d\)/g, '')
  );

  if (category === 'laptop') {
    const qErr = checkQualifierParity(title, sku, ['pro', 'max', 'air', '360']);
    if (qErr) {
      return { matched: false, disqualified: false, exclusionCategory: 'qualifier_mismatch', reasons: [qErr], item };
    }

    // Apple MacBook strict chip & screen size check
    if (brand === 'apple') {
      const chipMatch = /\b(M[345])(?:\s+(Pro|Max))?\b/i.exec(`${sku.model_name} ${opts.cpu || ''}`);
      if (chipMatch) {
        const expectedGen = chipMatch[1].toUpperCase();
        if (!new RegExp(`\\b${expectedGen}\\b`, 'i').test(title)) {
          return { matched: false, disqualified: false, exclusionCategory: 'chip_mismatch', reasons: [`APPLE_CHIP_MISMATCH:${expectedGen}`], item };
        }
      }
      // Verify CPU/GPU core counts if explicitly specified in both SKU options_json and Danawa title
      const skuCpuCores = /(\d+)\s*(?:코어|-core)\s*CPU/i.exec(`${opts.cpu || ''}`)
        || (/^Apple\s+M\d(?:\s+(?:Pro|Max))?\s+(\d+)\s*코어$/i.exec(normalizeText(opts.cpu)));
      const titleCpuCores = /(\d+)\s*(?:코어|-core)\s*CPU/i.exec(title);
      if (skuCpuCores && titleCpuCores && skuCpuCores[1] !== titleCpuCores[1]) {
        return { matched: false, disqualified: false, exclusionCategory: 'cpu_core_mismatch', reasons: [`CPU_CORE_MISMATCH:expected=${skuCpuCores[1]},got=${titleCpuCores[1]}`], item };
      }
      const skuGpuCores = /(\d+)\s*(?:코어|-core)\s*GPU/i.exec(`${opts.gpu || ''}`)
        || (/^Apple\s+M\d(?:\s+(?:Pro|Max))?\s+(\d+)\s*코어$/i.exec(normalizeText(opts.gpu)));
      const titleGpuCores = /(\d+)\s*(?:코어|-core)\s*GPU/i.exec(title);
      if (skuGpuCores && titleGpuCores && skuGpuCores[1] !== titleGpuCores[1]) {
        return { matched: false, disqualified: false, exclusionCategory: 'gpu_core_mismatch', reasons: [`GPU_CORE_MISMATCH:expected=${skuGpuCores[1]},got=${titleGpuCores[1]}`], item };
      }
      const inchMatch = /\b(13|14|15|16)\b/.exec(sku.model_name);
      if (inchMatch) {
        const expectedInch = inchMatch[1];
        const titleInchRe = /(?:맥북\s*(?:에어|프로)|macbook\s*(?:air|pro))\s*(1[3456])|(1[3456])(?:\.\d)?\s*(?:인치|형)/gi;
        const foundInches = [];
        let im;
        while ((im = titleInchRe.exec(title)) !== null) {
          foundInches.push(im[1] || im[2]);
        }
        if (foundInches.length > 0) {
          if (!foundInches.includes(expectedInch)) {
            return { matched: false, disqualified: false, exclusionCategory: 'screen_size_mismatch', reasons: [`INCH_MISMATCH:${expectedInch}:got=${foundInches.join(',')}`], item };
          }
        } else if (!new RegExp(`(?<!\\d)${expectedInch}(?!\\d|\\s*코어)`).test(title)) {
          return { matched: false, disqualified: false, exclusionCategory: 'screen_size_mismatch', reasons: [`INCH_MISMATCH:${expectedInch}`], item };
        }
      }
    } else {
      if (!mpnInTitle && !mnInTitle && !queriedByStrongMpn) {
        return { matched: false, disqualified: false, exclusionCategory: 'model_code_missing', reasons: ['LAPTOP_CODE_NOT_CONFIRMED'], item };
      }
      const exactMnInTitle = Boolean(mnInTitle && isExactConfigLaptopCode(mn));
      const cpuGpuCheck = verifyLaptopCpuAndGpu(title, sku, {
        mpnInTitle,
        queriedByStrongMpn,
        exactMnInTitle,
      });
      if (!cpuGpuCheck.ok) {
        return {
          matched: false,
          disqualified: false,
          exclusionCategory: cpuGpuCheck.exclusionCategory,
          reasons: [cpuGpuCheck.reason],
          item,
        };
      }
    }

    // Strictly verify RAM & Storage against reseller CTO/upgrade mismatches
    const caps = extractLaptopCapacities(title);
    if (sku.ram_gb != null) {
      if (caps.ramValues.length > 0 && !caps.ramValues.includes(Number(sku.ram_gb))) {
        return { matched: false, disqualified: false, exclusionCategory: 'ram_mismatch', reasons: [`RAM_MISMATCH:expected=${sku.ram_gb},got=${caps.ramValues.join(',')}`], item };
      }
      if (!mpnInTitle && !queriedByStrongMpn && caps.ramValues.length === 0) {
        return { matched: false, disqualified: false, exclusionCategory: 'ram_missing', reasons: ['LAPTOP_RAM_MISSING'], item };
      }
    }
    if (sku.storage_gb != null) {
      if (caps.storageValues.length > 0 && !caps.storageValues.includes(Number(sku.storage_gb))) {
        return { matched: false, disqualified: false, exclusionCategory: 'storage_mismatch', reasons: [`STORAGE_MISMATCH:expected=${sku.storage_gb},got=${caps.storageValues.join(',')}`], item };
      }
      if (!mpnInTitle && !queriedByStrongMpn && caps.storageValues.length === 0) {
        return { matched: false, disqualified: false, exclusionCategory: 'storage_missing', reasons: ['LAPTOP_STORAGE_MISSING'], item };
      }
    }
  } else if (category === 'tablet') {
    const qErr = checkQualifierParity(title, sku, ['ultra', 'pro', 'fe', 'air', 'mini', 'lite', 'plus', 'idea', 'studio']);
    if (qErr) {
      return { matched: false, disqualified: false, exclusionCategory: 'qualifier_mismatch', reasons: [qErr], item };
    }

    // Connectivity check (wifi SKU must reject LTE/5G/Cellular)
    if (sku.connectivity === 'wifi' && /\b(lte|5g|cellular)\b|셀룰러/i.test(title)) {
      return { matched: false, disqualified: false, exclusionCategory: 'connectivity_mismatch', reasons: ['CELLULAR_LISTING_FOR_WIFI_SKU'], item };
    }

    // Screen size check for decimal or explicit inch numbers in tablet titles (e.g. 11.5 vs 12.1)
    const specs = parseJson(sku.specs_json);
    const expectedScreenInches = specs.screen_inches != null ? Number(specs.screen_inches) : null;
    const decInchMatch = /\b(1\d\.\d)\b/.exec(title);
    if (expectedScreenInches && decInchMatch) {
      const titleInch = Number(decInchMatch[1]);
      if (Math.abs(titleInch - expectedScreenInches) >= 0.4) {
        return {
          matched: false,
          disqualified: false,
          exclusionCategory: 'screen_size_mismatch',
          reasons: [`TABLET_INCH_MISMATCH:expected=${expectedScreenInches},got=${titleInch}`],
          item,
        };
      }
    }

    // Apple iPad chip & screen size check
    if (brand === 'apple') {
      const chipMatch = /\b(M[2345])\b/i.exec(sku.model_name);
      if (chipMatch && !new RegExp(`\\b${chipMatch[1]}\\b`, 'i').test(title)) {
        return { matched: false, disqualified: false, exclusionCategory: 'chip_mismatch', reasons: [`IPAD_CHIP_MISMATCH:${chipMatch[1]}`], item };
      }
      const inchMatch = /\b(11|13)\b/.exec(sku.model_name);
      if (inchMatch && !new RegExp(`(?<!\\d)${inchMatch[1]}(?!\\d)`).test(title)) {
        return { matched: false, disqualified: false, exclusionCategory: 'screen_size_mismatch', reasons: [`IPAD_INCH_MISMATCH:${inchMatch[1]}`], item };
      }
    } else if (!mpnInTitle && !mnInTitle && !canonTitle.includes(canonModel)) {
      return { matched: false, disqualified: false, exclusionCategory: 'model_mismatch', reasons: ['TABLET_MODEL_MISMATCH'], item };
    }

    const caps = extractTabletCapacities(title);
    if (sku.storage_gb != null) {
      if (caps.storageValues.length > 0 && !caps.storageValues.includes(Number(sku.storage_gb))) {
        return { matched: false, disqualified: false, exclusionCategory: 'storage_mismatch', reasons: [`STORAGE_MISMATCH:expected=${sku.storage_gb},got=${caps.storageValues.join(',')}`], item };
      }
      if (!mpnInTitle && !queriedByStrongMpn && caps.storageValues.length === 0) {
        return { matched: false, disqualified: false, exclusionCategory: 'storage_missing', reasons: ['TABLET_STORAGE_MISSING'], item };
      }
    }
    if (sku.ram_gb != null && caps.ramValues.length > 0 && !caps.ramValues.includes(Number(sku.ram_gb))) {
      return { matched: false, disqualified: false, exclusionCategory: 'ram_mismatch', reasons: [`RAM_MISMATCH:expected=${sku.ram_gb},got=${caps.ramValues.join(',')}`], item };
    }
  } else if (category === 'smartwatch') {
    const qErr = checkQualifierParity(title, sku, ['classic', 'ultra', 'fe']);
    if (qErr) {
      return { matched: false, disqualified: false, exclusionCategory: 'qualifier_mismatch', reasons: [qErr], item };
    }
    if ((sku.connectivity === 'bluetooth' || sku.connectivity === 'gps') && /\b(lte|cellular)\b|셀룰러/i.test(title)) {
      return { matched: false, disqualified: false, exclusionCategory: 'connectivity_mismatch', reasons: ['CELLULAR_LISTING_FOR_BT_WATCH'], item };
    }
    if (opts.case_size_mm) {
      const expectedSize = `${opts.case_size_mm}mm`;
      if (!new RegExp(`(?<!\\d)${opts.case_size_mm}\\s*mm`, 'i').test(title)) {
        return { matched: false, disqualified: false, exclusionCategory: 'case_size_mismatch', reasons: [`CASE_SIZE_MISMATCH:${expectedSize}`], item };
      }
    }
    const watchGen = /watch\s*(\d+)/i.exec(sku.model_name);
    if (watchGen) {
      const genRe = new RegExp(`(?:watch|워치)\\s*${watchGen[1]}(?!\\d)`, 'i');
      if (!mnInTitle && !genRe.test(title)) {
        return { matched: false, disqualified: false, exclusionCategory: 'model_mismatch', reasons: [`WATCH_GEN_MISMATCH:${watchGen[1]}`], item };
      }
    }
  } else if (category === 'earbuds') {
    const qErr = checkQualifierParity(title, sku, ['pro', 'fe', 'open', 'fit', 'sport', 'ultra', '2nd_gen', 'lite']);
    if (qErr) {
      return { matched: false, disqualified: false, exclusionCategory: 'qualifier_mismatch', reasons: [qErr], item };
    }
    const modelMatched = mpnInTitle || mnInTitle || (canonModel.length >= 3 && canonTitle.includes(canonModel));
    if (!modelMatched) {
      // Special check for Bose QC Ultra Earbuds (2nd Gen) Korean title ("보스 QC 울트라 이어버드 2세대")
      const isBoseQcUltra2 = brand === 'bose' && /quietcomfort ultra earbuds/i.test(sku.model_name)
        && /(?:qc|quietcomfort)/i.test(title) && /(?:ultra|울트라)/i.test(title) && /(?:2nd|2세대)/i.test(title);
      if (!isBoseQcUltra2) {
        return { matched: false, disqualified: false, exclusionCategory: 'model_mismatch', reasons: ['EARBUDS_MODEL_MISMATCH'], item };
      }
    }
    // Generation number guard (e.g. Buds3 vs Buds4, AirPods Pro 2 vs 3, Tour Pro 2 vs 3, Tune Buds 2)
    const trailingNum = /(?:buds|pro|beam|xm|c|ls|l)\s*(\d{1,4}[a-z]?)\b/i.exec(sku.model_name);
    if (trailingNum && !mpnInTitle && !mnInTitle) {
      const expectedToken = trailingNum[1].toLowerCase();
      if (!canonTitle.includes(expectedToken)) {
        return { matched: false, disqualified: false, exclusionCategory: 'generation_mismatch', reasons: [`GEN_TOKEN_MISSING:${expectedToken}`], item };
      }
    }
  } else if (category === 'speaker') {
    const qErr = checkQualifierParity(title, sku, ['plus', 'pro', 'mini']);
    if (qErr) {
      return { matched: false, disqualified: false, exclusionCategory: 'qualifier_mismatch', reasons: [qErr], item };
    }
    // Reject JBL PartyBox when SKU is Go 4 / Charge 6 / etc.
    if (!/partybox/i.test(sku.model_name) && /partybox|파티박스/i.test(title)) {
      return { matched: false, disqualified: false, exclusionCategory: 'model_mismatch', reasons: ['PARTYBOX_MISMATCH'], item };
    }
    const modelMatched = mpnInTitle || mnInTitle || (canonModel.length >= 3 && canonTitle.includes(canonModel));
    if (!modelMatched) {
      const isSonyUlt7 = brand === 'sony' && mn === 'SRS-ULT70' && (/ult\s*field\s*7/i.test(title) || /srs-?ult70/i.test(title));
      const isHkGoPlay3 = brand === 'harman kardon' && /go\s*\+\s*play\s*3/i.test(sku.model_name) && /(?:go\s*\+?\s*play|고\s*플레이)\s*3/i.test(title);
      if (!isSonyUlt7 && !isHkGoPlay3) {
        return { matched: false, disqualified: false, exclusionCategory: 'model_mismatch', reasons: ['SPEAKER_MODEL_MISMATCH'], item };
      }
    }
  }

  const colorCheck = verifyCatalogColorMatch(title, sku, mpnInTitle);
  if (!colorCheck.ok) {
    return {
      matched: false,
      disqualified: false,
      exclusionCategory: 'color_mismatch',
      reasons: [colorCheck.reason],
      item,
    };
  }

  return {
    matched: true,
    disqualified: false,
    exclusionCategory: null,
    reasons: [],
    matchDetails: {
      mpnInTitle,
      mnInTitle,
      queriedByStrongMpn,
      queriedByStrongMn,
      explicitTitleColor: colorCheck.explicitTitleColor,
      matchedQuery: options.matchedQuery || null,
    },
    item,
  };
}

async function loadCatalogSkusForDanawaSync(db, options = {}) {
  const where = [
    "m.publication_status = 'public'",
    "m.verification_status = 'verified'",
    'm.is_test IS FALSE',
    "s.publication_status = 'public'",
    "s.verification_status = 'verified'",
  ];
  const replacements = {};

  if (options.newOnly === true) {
    where.push('s.id > 77');
  }
  if (options.missingPriceOnly === true) {
    where.push(`NOT EXISTS (
      SELECT 1 FROM catalog_price_observations p
      WHERE p.model_id = s.model_id AND p.sku_id = s.id AND p.status = 'normal' AND p.currency = 'KRW'
    )`);
  }
  if (options.category) {
    where.push('m.category_code = :category');
    replacements.category = String(options.category);
  }
  if (Array.isArray(options.skuIds) && options.skuIds.length > 0) {
    where.push('s.id IN (:skuIds)');
    replacements.skuIds = options.skuIds.map(Number);
  }

  const limitClause = Number.isInteger(options.limit) && options.limit > 0 ? `LIMIT ${options.limit}` : '';

  return db.query(
    `SELECT
       s.id AS sku_id,
       s.model_id,
       m.category_code,
       m.brand,
       m.model_name,
       m.model_number,
       s.sku_code,
       s.manufacturer_part_number,
       s.storage_gb,
       s.ram_gb,
       s.color,
       s.connectivity,
       s.options_json,
       m.specs_json
     FROM catalog_skus s
     JOIN catalog_models m ON m.id = s.model_id
     WHERE ${where.join(' AND ')}
     ORDER BY m.category_code ASC, s.id ASC
     ${limitClause}`,
    { replacements, type: QueryTypes.SELECT }
  );
}

async function runCatalogDanawaDryRun({
  db = null,
  skus = null,
  transport = null,
  now = new Date(),
  sleepMs = DEFAULT_SLEEP_MS,
  limit = 10,
  loadOptions = {},
  onProgress = null,
} = {}) {
  const targetSkus = Array.isArray(skus)
    ? skus
    : await loadCatalogSkusForDanawaSync(db, loadOptions);

  const liveTransport = transport || adapterModule.createDanawaCliTransport({
    timeoutMs: 15000,
    page: 1,
    limit,
  });

  const evaluatedAt = now instanceof Date ? now : new Date(now);
  const queryCache = new Map();
  const skuReports = [];
  const byCategory = {};
  const failureReasonCounts = {};

  // Group SKUs by color-excluding hardware configuration (model_id + storage + RAM + connectivity + CPU/GPU/case_size/etc.)
  const hardwareGroups = new Map();
  for (const s of targetSkus) {
    const hwKey = buildHardwareConfigKey(s);
    if (!hardwareGroups.has(hwKey)) {
      hardwareGroups.set(hwKey, []);
    }
    hardwareGroups.get(hwKey).push(s);
  }

  let processedIndex = 0;
  for (const [hwKey, groupSkus] of hardwareGroups.entries()) {
    const repSku = groupSkus[0];
    const cat = repSku.category_code;
    if (!byCategory[cat]) {
      byCategory[cat] = { total: 0, matched: 0, readyForStorage: 0, heldPriceVerification: 0, unmatched: 0 };
    }

    const allowedGroupCodes = groupSkus.flatMap(s => [s.model_number, s.manufacturer_part_number, s.sku_code]).filter(Boolean);
    const groupQueries = [];
    for (const s of groupSkus) {
      for (const q of buildCatalogSkuQueries(s)) {
        if (!groupQueries.includes(q)) groupQueries.push(q);
      }
    }

    const groupMatchedMap = new Map(); // productCode|minPrice -> evalRes
    let lastRejected = [];
    let queriedCount = 0;
    let queryError = null;

    for (const q of groupQueries) {
      let items;
      try {
        if (queryCache.has(q)) {
          items = queryCache.get(q);
        } else {
          if (sleepMs > 0) await sleep(sleepMs);
          queriedCount += 1;
          const req = adapterModule.buildSearchRequestPreview(q, { page: 1, limit });
          let raw;
          try {
            raw = await liveTransport(req, repSku);
          } catch (firstErr) {
            if (firstErr?.upstreamResult?.errorCode === 'empty-products') {
              raw = { items: [] };
            } else if (firstErr && firstErr.code === 'DANAWA_UPSTREAM_FAILED' && sleepMs > 0) {
              await sleep(Math.max(1800, sleepMs * 2));
              try {
                raw = await liveTransport(req, repSku);
              } catch (retryErr) {
                if (retryErr?.upstreamResult?.errorCode === 'empty-products') {
                  raw = { items: [] };
                } else {
                  throw retryErr;
                }
              }
            } else {
              throw firstErr;
            }
          }
          items = adapterModule.parseCliSearchPayload(raw);
          queryCache.set(q, items);
        }
      } catch (err) {
        queryError = err.code || err.message || 'SEARCH_FAILED';
        if (!lastRejected.length) {
          lastRejected = [{ reason: `ERROR:${queryError}`, query: q }];
        }
        continue;
      }

      if (!items.length) {
        if (!lastRejected.length) {
          lastRejected = [{ reason: 'NO_SEARCH_RESULTS', query: q }];
        }
        continue;
      }

      const rejected = [];
      for (const item of items) {
        const evalRes = matchDanawaItemToCatalogSku(item, repSku, {
          matchedQuery: q,
          allowedGroupCodes,
        });
        if (evalRes.matched) {
          const dedupKey = `${item.productCode || item.danawaProductUrl}|${item.minPrice}`;
          if (!groupMatchedMap.has(dedupKey)) {
            groupMatchedMap.set(dedupKey, evalRes);
          }
        } else {
          rejected.push(evalRes);
        }
      }

      if (groupMatchedMap.size > 0 && groupSkus.length === 1) {
        break;
      }

      if (rejected.length > 0) {
        lastRejected = rejected.slice(0, 5).map(r => ({
          query: q,
          productCode: r.item?.productCode || null,
          productName: r.item?.productName || null,
          minPrice: r.item?.minPrice ?? null,
          exclusionCategory: r.exclusionCategory,
          reasons: r.reasons,
        }));
      }
    }

    const allMatched = [...groupMatchedMap.values()].sort(
      (a, b) => Number(a.item.minPrice) - Number(b.item.minPrice)
    );
    const bestMatch = allMatched[0] || null;

    for (const sku of groupSkus) {
      processedIndex += 1;
      byCategory[cat].total += 1;

      if (bestMatch) {
        byCategory[cat].matched += 1;
        const observedAtIso = evaluatedAt.toISOString();
        const amountKrw = Number(bestMatch.item.minPrice);
        const mpnKey = normalizeText(sku.manufacturer_part_number).toUpperCase();
        const knownLaunchKrw = KNOWN_OFFICIAL_LAUNCH_PRICES_KRW[mpnKey] || null;
        const isAbnormalPremium = Boolean(knownLaunchKrw && amountKrw > knownLaunchKrw * MAX_LAUNCH_PRICE_RATIO);

        const isMultiColorGroup = groupSkus.length > 1;
        let priceVerificationStatus = 'verified_reference';
        const colorScope = isMultiColorGroup ? 'hardware_config_common' : 'exact_sku';
        let readyForStorage = true;
        let holdReason = null;
        let payload = null;

        if (isAbnormalPremium) {
          priceVerificationStatus = 'hold_abnormal_premium';
          readyForStorage = false;
          const ratioPct = Math.round((amountKrw / knownLaunchKrw) * 100);
          holdReason = `HOLD_ABNORMAL_MARKET_PREMIUM:launch=${knownLaunchKrw},observed=${amountKrw},ratio=${ratioPct}%`;
          byCategory[cat].heldPriceVerification += 1;
        } else {
          payload = {
            model_id: Number(sku.model_id),
            sku_id: Number(sku.sku_id),
            price_group_id: null,
            seller_name: DANAWA_REFERENCE_SELLER_NAME,
            amount_minor: amountKrw,
            currency: 'KRW',
            product_url: bestMatch.item.danawaProductUrl,
            observed_at: observedAtIso,
            checked_at: observedAtIso,
            status: 'normal',
          };
          catalogValidation.validatePrice(payload);
          byCategory[cat].readyForStorage += 1;
        }

        skuReports.push({
          sku_id: String(sku.sku_id),
          model_id: String(sku.model_id),
          category_code: cat,
          brand: sku.brand,
          model_name: sku.model_name,
          model_number: sku.model_number,
          sku_code: sku.sku_code,
          manufacturer_part_number: sku.manufacturer_part_number,
          storage_gb: sku.storage_gb,
          ram_gb: sku.ram_gb,
          color: sku.color,
          hardware_config_key: hwKey,
          hardware_group_size: groupSkus.length,
          matched: true,
          ready_for_storage: readyForStorage,
          price_verification_status: priceVerificationStatus,
          color_scope: colorScope,
          hold_reason: holdReason,
          official_launch_price_krw: knownLaunchKrw,
          queries: groupQueries,
          matched_query: bestMatch.matchDetails.matchedQuery,
          match_details: bestMatch.matchDetails,
          danawa_product_code: bestMatch.item.productCode,
          danawa_product_name: bestMatch.item.productName,
          danawa_product_url: bestMatch.item.danawaProductUrl,
          amount_krw: amountKrw,
          observed_at: observedAtIso,
          candidate_count: allMatched.length,
          observation_payload: payload,
        });
      } else {
        byCategory[cat].unmatched += 1;
        const primaryReason = (lastRejected[0]?.reasons?.[0] || lastRejected[0]?.reason || (queryError ? `ERROR:${queryError}` : 'NO_SEARCH_RESULTS'));
        const reasonBucket = primaryReason.split(':')[0];
        failureReasonCounts[reasonBucket] = (failureReasonCounts[reasonBucket] || 0) + 1;

        skuReports.push({
          sku_id: String(sku.sku_id),
          model_id: String(sku.model_id),
          category_code: cat,
          brand: sku.brand,
          model_name: sku.model_name,
          model_number: sku.model_number,
          sku_code: sku.sku_code,
          manufacturer_part_number: sku.manufacturer_part_number,
          storage_gb: sku.storage_gb,
          ram_gb: sku.ram_gb,
          color: sku.color,
          hardware_config_key: hwKey,
          hardware_group_size: groupSkus.length,
          matched: false,
          ready_for_storage: false,
          price_verification_status: 'unmatched_or_blocked',
          color_scope: null,
          hold_reason: null,
          queries: groupQueries,
          failure_reason: primaryReason,
          sample_rejections: lastRejected.slice(0, 3),
          observation_payload: null,
        });
      }

      if (typeof onProgress === 'function') {
        onProgress({
          index: processedIndex,
          total: targetSkus.length,
          sku,
          matched: Boolean(bestMatch),
          queriedCount,
        });
      }
    }
  }

  const matchedCount = skuReports.filter(r => r.matched).length;
  const readyCount = skuReports.filter(r => r.ready_for_storage).length;
  const exactReadyCount = skuReports.filter(r => r.ready_for_storage && r.color_scope === 'exact_sku').length;
  const sharedColorReadyCount = skuReports.filter(r => r.ready_for_storage && r.color_scope === 'hardware_config_common').length;
  const heldCount = skuReports.filter(r => r.price_verification_status === 'hold_abnormal_premium').length;
  return {
    dryRun: true,
    dbWritesAttempted: 0,
    evaluatedAt: evaluatedAt.toISOString(),
    summary: {
      totalSkusChecked: targetSkus.length,
      totalHardwareGroupsChecked: hardwareGroups.size,
      matchedSkus: matchedCount,
      readyForStorageSkus: readyCount,
      singleColorHardwareReadyCount: exactReadyCount,
      multiColorHardwareCommonReadyCount: sharedColorReadyCount,
      heldPriceVerificationSkus: heldCount,
      unmatchedSkus: targetSkus.length - matchedCount,
      uniqueQueriesExecuted: queryCache.size,
      byCategory,
      failureReasonCounts,
    },
    skuReports,
  };
}

async function persistCatalogDanawaObservations(db, skuReports = [], options = {}) {
  if (options.apply !== true || options.allowDbWrite !== true) {
    return {
      applied: false,
      reason: 'DRY_RUN_ONLY',
      insertedCount: 0,
      skippedDuplicatesCount: 0,
      totalConsidered: skuReports.filter(r => r && r.matched && r.observation_payload).length,
    };
  }

  if (typeof options.permissionRef !== 'string' || options.permissionRef.trim().length < 3) {
    const err = new Error('DB persistence requires a valid authorization permissionRef');
    err.code = 'WRITE_PERMISSION_REF_REQUIRED';
    throw err;
  }

  const ready = skuReports.filter(r => r && r.matched && r.observation_payload);
  if (!ready.length) {
    return {
      applied: true,
      insertedCount: 0,
      skippedDuplicatesCount: 0,
      totalConsidered: 0,
    };
  }

  const dedupeWindowMs = Number.isFinite(options.dedupeWindowMs) && options.dedupeWindowMs >= 0
    ? Number(options.dedupeWindowMs)
    : 24 * 60 * 60 * 1000;
  const perTargetTransaction = options.perTargetTransaction === true;
  const beforeEachWrite = typeof options.beforeEachWrite === 'function' ? options.beforeEachWrite : null;
  const beforeInsert = typeof options.beforeInsert === 'function' ? options.beforeInsert : null;
  const beforeCommit = typeof options.beforeCommit === 'function' ? options.beforeCommit : null;

  let insertedCount = 0;
  let skippedDuplicatesCount = 0;
  const failures = [];
  const seenRunKeys = new Set();

  const persistSingle = async (report, transaction) => {
    const p = report.observation_payload;
    catalogValidation.validatePrice(p);

    const runKey = `${p.model_id}\u0000${p.sku_id}\u0000${p.seller_name}\u0000${p.amount_minor}\u0000${p.currency}\u0000${p.product_url}`;
    if (seenRunKeys.has(runKey)) {
      return { outcome: 'skipped', runKey };
    }

    if (perTargetTransaction && db.getDialect?.() === 'postgres') {
      await db.query("SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '15s';", { transaction });
    }

    // Lock parent SKU to prevent concurrent duplicate writes
    const [skuRows] = await db.query(
      'SELECT id, model_id FROM catalog_skus WHERE id = :sku_id AND model_id = :model_id FOR UPDATE',
      { replacements: { sku_id: p.sku_id, model_id: p.model_id }, transaction }
    );
    if (!skuRows || skuRows.length !== 1) {
      throw Object.assign(new Error(`CATALOG_SKU_NOT_FOUND:${p.sku_id}`), { code: 'CATALOG_SKU_NOT_FOUND' });
    }

    // Skip if latest normal observation for this SKU already has identical seller, amount, and URL within dedupeWindowMs
    const [latestRows] = await db.query(
      `SELECT id, seller_name, amount_minor, product_url, observed_at
       FROM catalog_price_observations
       WHERE model_id = :model_id AND sku_id = :sku_id AND currency = :currency AND status = 'normal'
       ORDER BY observed_at DESC, id DESC
       LIMIT 1`,
      { replacements: { model_id: p.model_id, sku_id: p.sku_id, currency: p.currency }, transaction }
    );

    if (latestRows && latestRows.length > 0) {
      const latest = latestRows[0];
      const ageMs = Date.parse(p.observed_at) - Date.parse(latest.observed_at);
      if (
        latest.seller_name === p.seller_name &&
        Number(latest.amount_minor) === Number(p.amount_minor) &&
        latest.product_url === p.product_url &&
        ageMs >= 0 &&
        ageMs < dedupeWindowMs
      ) {
        return { outcome: 'skipped', runKey };
      }
    }

    if (beforeInsert) await beforeInsert();
    // Append-only INSERT (never specify generated target_key; never overwrite/delete historical rows)
    await db.query(
      `INSERT INTO catalog_price_observations
         (model_id, sku_id, price_group_id, seller_name, amount_minor, currency, product_url, observed_at, checked_at, status)
       VALUES
         (:model_id, :sku_id, NULL, :seller_name, :amount_minor, :currency, :product_url, :observed_at, :checked_at, 'normal')`,
      {
        replacements: {
          model_id: p.model_id,
          sku_id: p.sku_id,
          seller_name: p.seller_name,
          amount_minor: p.amount_minor,
          currency: p.currency,
          product_url: p.product_url,
          observed_at: p.observed_at,
          checked_at: p.checked_at,
        },
        transaction,
      }
    );
    if (beforeCommit) await beforeCommit();
    return { outcome: 'inserted', runKey };
  };

  const applyOutcome = (res) => {
    if (!res) return;
    if (res.runKey) seenRunKeys.add(res.runKey);
    if (res.outcome === 'skipped') skippedDuplicatesCount += 1;
    else if (res.outcome === 'inserted') insertedCount += 1;
  };

  if (perTargetTransaction) {
    for (const report of ready) {
      try {
        if (beforeEachWrite) await beforeEachWrite();
        const res = await db.transaction(async transaction => persistSingle(report, transaction));
        applyOutcome(res);
      } catch (err) {
        if (err && (err.code === 'ADVISORY_LOCK_LOST' || err.code === 'MAX_RUNTIME_REACHED')) {
          err.partialResult = {
            applied: true,
            stoppedEarly: true,
            stopReason: err.code,
            insertedCount,
            skippedDuplicatesCount,
            totalConsidered: ready.length,
            failures,
          };
          throw err;
        }
        failures.push({
          category_code: report.category_code || null,
          model_id: String(report.model_id || ''),
          sku_id: String(report.sku_id || ''),
          code: err?.original?.code || err?.code || 'PERSIST_ERROR',
        });
      }
    }
  } else {
    const batchOutcomes = [];
    await db.transaction(async transaction => {
      for (const report of ready) {
        if (beforeEachWrite) await beforeEachWrite();
        const res = await persistSingle(report, transaction);
        batchOutcomes.push(res);
      }
    });
    for (const res of batchOutcomes) applyOutcome(res);
  }

  return {
    applied: true,
    insertedCount,
    skippedDuplicatesCount,
    totalConsidered: ready.length,
    failures,
  };
}

module.exports = {
  DANAWA_REFERENCE_SELLER_NAME,
  DANAWA_SHARED_COLOR_SELLER_NAME,
  KNOWN_OFFICIAL_LAUNCH_PRICES_KRW,
  MAX_LAUNCH_PRICE_RATIO,
  MIN_PRICE_BY_CATEGORY,
  canonicalizeCatalogText,
  buildHardwareConfigKey,
  buildCatalogSkuQueries,
  classifyCatalogDisqualifiedListing,
  extractLaptopCpuTokens,
  extractLaptopGpuTokens,
  verifyLaptopCpuAndGpu,
  verifyCatalogColorMatch,
  matchDanawaItemToCatalogSku,
  loadCatalogSkusForDanawaSync,
  runCatalogDanawaDryRun,
  persistCatalogDanawaObservations,
};
