'use strict';

/**
 * Targeted Danawa filler for missing PC-FIT prices & images across all 8 categories,
 * plus correction of confirmed mis-matched outlier items.
 *
 * - Writes ONLY to local backend/data/pc/pc-parts-catalog.json (never writes to Supabase).
 * - Never fabricates prices or images: every value comes from a verified danawa-cli search hit.
 * - If a verified Danawa product is discontinued/out-of-stock (minPrice == 0) but has an image,
 *   fills image_url + danawa_pcode while keeping reference_price strictly null.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const CATALOG_PATH = path.resolve(__dirname, '../data/pc/pc-parts-catalog.json');
const REPORT_PATH = path.resolve(__dirname, '../data/pc/pc-fill-report.json');
const DANAWA_BIN = path.resolve(__dirname, '../node_modules/danawa-cli/bin/danawa.mjs');

const DISQUALIFY_COMMON_RX = /중고|리퍼|리뉴|전시|렌탈|대여|해외구매|해외직구|직구|지지대|브라켓|스티커|데칼|커버|매트|장패드|멀티탭|케이블단품|박스만|공박스|수리|AS대행|노트북용|SODIMM|SO-DIMM|서버용|ECC|워터블럭|워터블록|라이저|외장하드|외장SSD|외장케이스|인클로저|방열판단품|히트싱크단품/i;
const PREBUILT_PC_RX = /완본체|조립PC|조립\s*컴퓨터|게이밍\s*PC|게이밍PC|게이밍울트라|데스크탑|데스크톱|컴퓨터\s*본체|영웅컴퓨터|한성컴퓨터|프리플로우|포유컴퓨터|몬스타PC|컴퓨존\s*추천|미니PC|베어본|노트북/i;

const CONFIRMED_MISMATCH_IDS = new Set([12, 173, 179, 219]);

const BRAND_ALIASES = {
  amd: ['amd', '라이젠', '라데온'],
  intel: ['intel', '인텔'],
  samsung: ['samsung', '삼성'],
  'sk hynix': ['sk하이닉스', '하이닉스', 'hynix'],
  micron: ['마이크론', 'crucial', '크루셜'],
  crucial: ['마이크론', 'crucial', '크루셜'],
  asus: ['asus', '에이수스', '아수스'],
  msi: ['msi'],
  gigabyte: ['gigabyte', '기가바이트'],
  asrock: ['asrock', '애즈락'],
  biostar: ['biostar', '바이오스타'],
  maxsun: ['maxsun', '맥선'],
  evga: ['evga'],
  corsair: ['corsair', '커세어'],
  'g.skill': ['g.skill', 'gskill', '지스킬'],
  teamgroup: ['teamgroup', '팀그룹'],
  kingston: ['kingston', '킹스톤'],
  patriot: ['patriot', '패트리어트'],
  lexar: ['lexar', '렉사'],
  adata: ['adata', '에이데이타', '에이데이터'],
  klevv: ['klevv', '클레브', 'essencore', '에센코어'],
  essencore: ['essencore', '에센코어', 'klevv', '클레브'],
  geil: ['geil', '게일'],
  'silicon power': ['silicon power', '실리콘파워'],
  mushkin: ['mushkin', '머쉬킨'],
  timetec: ['timetec'],
  goodram: ['goodram', '굿램'],
  addlink: ['addlink', '애드링크'],
  inland: ['inland'],
  'fff smart life connected': ['fff', 'g-storategy'],
  seasonic: ['seasonic', '시소닉'],
  'super flower': ['superflower', 'super flower', '슈퍼플라워'],
  superflower: ['superflower', 'super flower', '슈퍼플라워'],
  fsp: ['fsp'],
  'fsp group': ['fsp'],
  antec: ['antec', '안텍'],
  enermax: ['enermax', '에너맥스'],
  cougar: ['cougar', '쿠거'],
  micronics: ['마이크로닉스', 'micronics'],
  zalman: ['잘만', 'zalman'],
  '잘만': ['잘만', 'zalman'],
  thermaltake: ['thermaltake', '써멀테이크'],
  'cooler master': ['cooler master', 'coolermaster', '쿨러마스터'],
  'fractal design': ['fractal', '프랙탈'],
  'be quiet!': ['be quiet', '비콰이어트'],
  powerspec: ['powerspec'],
  ocz: ['ocz'],
  deepcool: ['deepcool', '딥쿨'],
  thermalright: ['thermalright', '써멀라이트'],
  noctua: ['noctua', '녹투아'],
  nzxt: ['nzxt'],
  'lian li': ['리안리', 'lian li', 'lianli'],
  '리안리': ['리안리', 'lian li', 'lianli'],
  darkflash: ['darkflash', '다크플래쉬'],
  abko: ['앱코', 'abko'],
  '앱코': ['앱코', 'abko'],
  '아이구주': ['아이구주', 'iguju'],
  montech: ['montech', '몬텍'],
  jonsbo: ['jonsbo', '존스보'],
  'id-cooling': ['id-cooling', 'idcooling'],
  silverstone: ['silverstone', '실버스톤'],
  alphacool: ['alphacool', '알파쿨'],
  'gelid solutions': ['gelid', '겔리드'],
  gamemax: ['gamemax', '게임맥스'],
  azza: ['azza'],
  itek: ['itek'],
  sapphire: ['sapphire', '사파이어'],
  xfx: ['xfx'],
  zotac: ['zotac', '조텍'],
  pny: ['pny'],
  inno3d: ['inno3d', '이노3d'],
  palit: ['palit', '팰릿'],
  galax: ['galax', '갤럭시'],
  gainward: ['gainward', '게인워드'],
  powercolor: ['powercolor', '파워컬러'],
  acer: ['acer', '에이서'],
  emtek: ['이엠텍', 'emtek'],
  wd: ['wd', 'western digital', '웨스턴디지털'],
  'western digital': ['wd', 'western digital', '웨스턴디지털'],
  seagate: ['seagate', '씨게이트'],
  solidigm: ['solidigm', '솔리다임'],
  kioxia: ['kioxia', '키오시아']
};

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function brandMatches(part, titleLower) {
  const b = String(part.brand || '').toLowerCase().trim();
  if (!b) return true;
  const aliases = BRAND_ALIASES[b] || [b];
  return aliases.some(a => titleLower.includes(a));
}

function extractTotalRamGb(title) {
  // Prefer explicit total before parenthetical kit like "32GB(16Gx2)" or "64GB (32GBx2)"
  const pkgMatch = title.match(/\b(\d{1,3})\s*gb?\s*\(\s*\d{1,2}\s*gb?\s*[x×*]\s*\d\s*\)/i);
  if (pkgMatch) return Number(pkgMatch[1]);
  // Check kit notation "16GB x 2" / "16Gx2"
  const kitMatch = title.match(/\b(\d{1,2})\s*gb?\s*[x×*]\s*(\d)\b/i);
  if (kitMatch) return Number(kitMatch[1]) * Number(kitMatch[2]);
  // Check standalone GB
  const allGb = [...title.matchAll(/\b(\d{1,3})\s*gb\b/gi)].map(m => Number(m[1])).filter(n => [8, 16, 24, 32, 48, 64, 96, 128].includes(n));
  if (allGb.length) return Math.max(...allGb);
  return null;
}

function buildSmartQueries(part) {
  const queries = [];
  const s = part.specs_json || {};
  const name = String(part.model_name || '');
  const brand = String(part.brand || '');

  if (part.category === 'cpu') {
    if (/Ultra\s+5\s+245K/i.test(name)) {
      queries.push('인텔 코어 울트라5 245K', '코어 울트라5 245K', 'Ultra 5 245K');
    } else if (/7700X/i.test(name)) {
      queries.push('AMD 라이젠7-5세대 7700X', '라이젠7 7700X 정품', 'Ryzen 7 7700X');
    } else {
      queries.push(name);
    }
  } else if (part.category === 'gpu') {
    const chipset = String(s.chipset || '').replace(/GeForce\s+|Radeon\s+/gi, '').trim();
    const vram = s.vram_gb ? `${s.vram_gb}GB` : '';
    // Extract series keyword (VENTUS, SUPRIM, TUF, DUAL, ROG STRIX, NITRO, PULSE, MERC, GAMING X, Red Devil, JetStream, GamingPro, ProArt, Vision, Panther, Eagle, XLR8, iChill, EX Gamer, BiFrost, XC3, AIRO, SOLID, VERTO)
    const seriesRx = /(VENTUS\s*\d?X?|SUPRIM\s*X?|GAMING\s*X\s*SLIM|GAMING\s*SLIM|GAMING\s*X\s*TRIO|GAMING\s*TRIO|TUF\s*GAMING|ROG\s*STRIX|DUAL\s*MINI|DUAL|PROART|KO|NITRO|PULSE|MERC\s*310|RED\s*DEVIL|JETSTREAM|GAMINGPRO|PANTHER|VISION|XLR8|ICHILL|EX\s*GAMER|BIFROST|XC3|AMP\s*EXTREME|SOLID|VERTO|AI\s*TOP|X3)/i;
    const sm = name.match(seriesRx);
    const series = sm ? sm[1].replace(/\s+/g, ' ').trim() : '';
    const bKo = (BRAND_ALIASES[brand.toLowerCase()] || [brand])[0];
    if (series && chipset) queries.push(`${brand} ${chipset} ${series} ${vram}`.trim());
    if (chipset) queries.push(`${brand} ${chipset} ${vram}`.trim());
    if (bKo !== brand.toLowerCase() && chipset) queries.push(`${bKo} ${chipset} ${vram}`.trim());
  } else if (part.category === 'motherboard') {
    let cleaned = name
      .replace(/\b(LGA\d+|AM[45]|DDR[45]|Micro-?ATX|Mini-?ITX|E-?ATX|ATX|\(Rev\.\s*[\d.]+\))\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    queries.push(cleaned);
    // Shortened version
    const words = cleaned.split(' ');
    if (words.length > 4) queries.push(words.slice(0, 4).join(' '));
    if (words.length > 3) queries.push(words.slice(0, 3).join(' '));
    // Special case: ASUS Z790-I ROG STRIX -> ASUS ROG STRIX Z790-I
    if (/Z790-I/i.test(name)) queries.push('ASUS ROG STRIX Z790-I GAMING WIFI');
    if (/B550\s+MEG\s+UNIFY/i.test(name)) queries.push('MSI MEG B550 UNIFY');
    if (/Z790\s+MPG\s+EDGE/i.test(name)) queries.push('MSI MPG Z790 EDGE');
    if (/X870E\s+EAGLE/i.test(name)) queries.push('GIGABYTE X870E EAGLE WIFI7', 'GIGABYTE X870E EAGLE');
    if (/B850M-E\s+AYW/i.test(name)) queries.push('ASUS B850M-E AYW', 'ASUS B850M AYW');
    if (/B760M-AYW/i.test(name)) queries.push('ASUS B760M-AYW WIFI D4', 'ASUS B760M-AYW WIFI');
    if (/PRIME\s+B760M-R/i.test(name)) queries.push('ASUS PRIME B760M-R D4');
  } else if (part.category === 'ram') {
    const ddr = s.memory_type || 'DDR5';
    const spd = s.speed_mt || '';
    const gb = s.total_gb ? `${s.total_gb}GB` : '';
    const subMatch = name.match(/(LANCER\s*BLADE|LANCER|TRIDENT\s*Z5|TRIDENT\s*Z|VENGEANCE|DOMINATOR\s*PLATINUM|FURY\s*RENEGADE|FURY\s*BEAST|XPOWER\s*ZENITH|ORION\s*V|BALLISTIX|REDLINE|PINNACLE|IRDM|DELTA\s*RGB|CT2K16G52C42U5)/i);
    const sub = subMatch ? subMatch[1] : '';
    const bLabel = brand === 'Crucial' ? '마이크론 Crucial' : brand;
    if (sub && spd) queries.push(`${bLabel} ${ddr}-${spd} ${sub} ${gb}`.trim());
    if (sub) queries.push(`${bLabel} ${ddr} ${sub} ${gb}`.trim());
    if (spd) queries.push(`${bLabel} ${ddr}-${spd} ${gb}`.trim());
    if (part.model_code) queries.push(part.model_code);
  } else if (part.category === 'storage') {
    const cap = s.capacity_gb >= 1000 ? `${Math.round(s.capacity_gb / 1000)}TB` : `${s.capacity_gb}GB`;
    const bLabel = brand === 'Crucial' ? '마이크론 Crucial' : (brand === 'Western Digital' ? 'WD' : (brand === 'Klevv' ? 'ESSENCORE KLEVV' : brand));
    const subMatch = name.match(/(T500|T700|SN8100|CRAS\s*C910|FireCuda\s*530R|FireCuda\s*540|FireCuda|LEGEND\s*970|Legend\s*800|GAMMIX\s*S70|FURY\s*Renegade\s*G5|Fury\s*Renegade|MP700\s*PRO|Cardea\s*A440|GE\s*PRO|CS2140|G55H|S95|IRDM\s*PRO|NV470|MKNSSDED500GB)/i);
    const sub = subMatch ? subMatch[1] : '';
    if (sub) queries.push(`${bLabel} ${sub} ${cap}`.trim());
    if (sub && brand !== bLabel) queries.push(`${brand} ${sub} ${cap}`.trim());
    if (/FireCuda/i.test(name)) {
      const num = name.match(/530R|540|530/i)?.[0] || '';
      queries.push(`Seagate 파이어쿠다 ${num} ${cap}`.trim());
    }
    if (/SN8100/i.test(name)) queries.push(`WD BLACK SN8100 ${cap}`, `Western Digital SN8100 ${cap}`);
    if (/T700/i.test(name)) queries.push(`마이크론 Crucial T700 ${cap}`, `Crucial T700 ${cap}`);
  } else if (part.category === 'psu') {
    const w = s.wattage_w ? `${s.wattage_w}W` : '';
    const subMatch = name.match(/(TeraMax\s*II|Leadex\s*Platinum|Leadex|REVOLUTION|Toughpower\s*GX2|Toughpower|SuperNOVA|Pure\s*Power\s*11|Dagger|XG650|Anode|AG-650|Fatal1ty|V\s*White\s*SFX|V\s*SFX)/i);
    const sub = subMatch ? subMatch[1].replace(/\s+/g, ' ') : '';
    const bMap = { 'Zalman': '잘만', 'Super Flower': '슈퍼플라워', 'FSP Group': 'FSP', 'Cooler Master': '쿨러마스터', 'Thermaltake': '써멀테이크', 'Enermax': '에너맥스', 'be quiet!': 'be quiet', 'Thermalright': 'Thermalright', 'Fractal Design': 'Fractal Design' };
    const bLabel = bMap[brand] || brand;
    if (sub) queries.push(`${bLabel} ${sub} ${w}`.trim());
    if (sub && bLabel !== brand) queries.push(`${brand} ${sub} ${w}`.trim());
    if (/SFX/i.test(name) && /Cooler Master/i.test(brand)) queries.push(`쿨러마스터 V850 SFX`, `Cooler Master V850 SFX`);
    if (/Dagger/i.test(name)) queries.push(`FSP DAGGER PRO 600W`, `FSP DAGGER 600W`);
  } else if (part.category === 'cooler') {
    const subMatch = name.match(/(CR-3000|LQ240|TH240\s*V2|TH240|Kraken\s*X73|Burst\s*Assassin|FROSTFLOW\s*X|UX\s*210|UX210|NovaPeak\s*360|Eisbaer\s*Aurora|Liquid\s*240|Twin\s*600|Hydro\s*Cube)/i);
    const sub = subMatch ? subMatch[1] : '';
    const bMap = { 'Jonsbo': '존스보', 'Thermaltake': '써멀테이크', 'DeepCool': 'DEEPCOOL', 'Thermalright': 'Thermalright', 'Silverstone': '실버스톤', 'ID-COOLING': 'ID-COOLING', 'NZXT': 'NZXT' };
    const bLabel = bMap[brand] || brand;
    if (sub) queries.push(`${bLabel} ${sub}`.trim());
    if (sub && bLabel !== brand) queries.push(`${brand} ${sub}`.trim());
    if (/Burst Assassin/i.test(name)) queries.push('Thermalright Burst Assassin 120');
    if (/CR-3000/i.test(name)) queries.push('JONSBO CR-3000', '존스보 CR-3000');
  } else if (part.category === 'case') {
    if (part.id === 287) queries.push('앱코 G40 시그니처', 'ABKO G40 시그니처');
    else if (part.id === 289) queries.push('아이구주 VENTI C60', '아이구주 C60');
    else if (part.id === 291) queries.push('리안리 PC-O11D EVO', '리안리 PC-O11 Dynamic EVO', '리안리 O11D EVO');
    else if (/AIR\s*903\s*MAX/i.test(name)) queries.push('MONTECH AIR 903 MAX', '몬텍 AIR 903 MAX');
    else if (/H7\s*Flow\s*RGB/i.test(name)) {
      const col = /White/i.test(name) ? '화이트' : '블랙';
      queries.push(`NZXT H7 Flow RGB ${col}`, 'NZXT H7 Flow RGB 2024', 'NZXT H7 Flow RGB');
    } else if (/H7\s*Flow/i.test(name)) {
      queries.push('NZXT H7 Flow 2024 블랙', 'NZXT H7 Flow 블랙', 'NZXT H7 Flow');
    } else if (/Focus\s*2/i.test(name)) queries.push('Fractal Design Focus 2', '프랙탈 디자인 Focus 2');
    else if (/View\s*380/i.test(name)) queries.push('써멀테이크 View 380', 'Thermaltake View 380');
    else if (/View\s*390/i.test(name)) queries.push('써멀테이크 View 390', 'Thermaltake View 390');
    else if (/Ceres\s*300/i.test(name)) queries.push('써멀테이크 Ceres 300', 'Thermaltake Ceres 300');
    else if (/Versa\s*H17/i.test(name)) queries.push('써멀테이크 Versa H17', 'Thermaltake Versa H17');
    else if (/Spectra/i.test(name)) queries.push('AZZA Spectra');
    else queries.push(name.split(' ').slice(0, 4).join(' '));
  }

  return [...new Set(queries.map(q => q.trim()).filter(Boolean))];
}

function getDistinctiveTokens(part) {
  const name = String(part.model_name || '').toLowerCase();
  const cat = part.category;
  if (cat === 'cpu') {
    const m = name.match(/\b(\d{4,5}(?:x3d|kf|ks|k|f|g|x)?|245k)\b/i);
    return m ? [m[1].toLowerCase()] : [];
  }
  if (cat === 'motherboard') {
    const chip = (part.specs_json?.chipset || '').toLowerCase();
    const toks = [];
    if (chip) toks.push(chip);
    const sub = name.match(/\b(ayw|challenger|lightning|max\s*gaming|eagle|icraft|cross|ai\s*top|edge|dash|mxc|riptide|prime|nova|classified|strix|unify)\b/gi);
    if (sub) toks.push(sub[0].replace(/\s+/g, ''));
    return toks;
  }
  if (cat === 'storage') {
    const sub = name.match(/(t500|t700|sn8100|c910|530r|540|legend\s*970|legend\s*800|s70|renegade|mp700|a440|ge\s*pro|cs2140|g55h|s95|irdm|nv470|firecuda)/i);
    return sub ? [sub[1].replace(/\s+/g, '').toLowerCase()] : [];
  }
  if (cat === 'psu') {
    const sub = name.match(/(teramax|leadex|revolution|toughpower|supernova|pure\s*power|dagger|xg650|anode|ag-?650|fatal1ty|sfx)/i);
    return sub ? [sub[1].replace(/[\s-]+/g, '').toLowerCase()] : [];
  }
  if (cat === 'cooler') {
    const sub = name.match(/(cr-?3000|lq240|th240|x73|burst\s*assassin|frostflow|ux\s*210|novapeak|eisbaer|liquid\s*240|twin\s*600|hydro\s*cube)/i);
    return sub ? [sub[1].replace(/[\s-]+/g, '').toLowerCase()] : [];
  }
  if (cat === 'case') {
    const sub = name.match(/(g40|c60|o11|view\s*380|view\s*390|h7\s*flow|focus\s*2|spectra|air\s*903|versa\s*h17|ceres\s*300)/i);
    return sub ? [sub[1].replace(/[\s-]+/g, '').toLowerCase()] : [];
  }
  return [];
}

function validateMatch(part, item, { allowUnpricedImage = false } = {}) {
  if (!item || !item.productCode) return { ok: false, reason: 'no_pcode' };
  const rawPrice = Number(item.minPrice);
  const hasPrice = Number.isFinite(rawPrice) && rawPrice >= 10000;
  if (!hasPrice && !allowUnpricedImage) return { ok: false, reason: 'no_price' };
  if (!hasPrice && !item.imageUrl) return { ok: false, reason: 'no_price_or_img' };

  const title = String(item.productName || '').replace(/<[^>]+>/g, '').trim();
  const titleLower = title.toLowerCase();
  const compact = titleLower.replace(/[\s\-_\/()]/g, '');

  if (DISQUALIFY_COMMON_RX.test(titleLower)) return { ok: false, reason: 'disqualified_keyword' };
  if (PREBUILT_PC_RX.test(titleLower)) return { ok: false, reason: 'prebuilt_pc' };
  if (!brandMatches(part, titleLower)) return { ok: false, reason: 'brand_mismatch' };

  const s = part.specs_json || {};
  const cat = part.category;

  if (cat === 'cpu') {
    if (/(rtx\s*\d|rx\s*\d{4}|gtx\s*\d|메인보드|그래픽카드|ssd|케이스|파워)/i.test(titleLower)) {
      return { ok: false, reason: 'cpu_bundle_or_pc' };
    }
    if (hasPrice && (rawPrice < 80000 || rawPrice > 1400000)) return { ok: false, reason: 'cpu_price_range' };
    const wantModel = String(part.model_name).match(/\b(\d{4,5}(?:X3D|KF|KS|K|F|G|X)?|245K)\b/i)?.[1]?.toLowerCase();
    if (wantModel) {
      const exactRx = new RegExp(`(?:^|[^0-9a-z])${wantModel}(?:$|[^0-9a-z])`, 'i');
      if (!exactRx.test(titleLower)) return { ok: false, reason: 'cpu_model_mismatch' };
      if (!wantModel.includes('x3d') && /x3d/i.test(titleLower)) return { ok: false, reason: 'cpu_x3d_mismatch' };
    }
  } else if (cat === 'gpu') {
    if (hasPrice && (rawPrice < 180000 || rawPrice > 4800000)) return { ok: false, reason: 'gpu_price_range' };
    const chipNum = String(s.chipset || part.model_name).match(/\b(\d{4})\b/)?.[1];
    if (chipNum && !titleLower.includes(chipNum)) return { ok: false, reason: 'gpu_num_mismatch' };
    const checks = [
      ['ti', /\bti\b/i],
      ['super', /\bsuper\b/i],
      ['xt', /\bxt\b/i],
      ['xtx', /\bxtx\b/i],
      ['gre', /\bgre\b/i]
    ];
    const refText = `${s.chipset || ''} ${part.model_name}`;
    for (const [label, rx] of checks) {
      if (rx.test(refText) !== rx.test(titleLower)) return { ok: false, reason: `gpu_${label}_mismatch` };
    }
    if (s.vram_gb) {
      const vm = titleLower.match(/\b(\d{1,2})\s*g(?:b)?\b/i);
      if (vm && Number(vm[1]) !== Number(s.vram_gb)) return { ok: false, reason: 'gpu_vram_mismatch' };
    }
  } else if (cat === 'motherboard') {
    if (hasPrice && (rawPrice < 40000 || rawPrice > 1400000)) return { ok: false, reason: 'mb_price_range' };
    const chip = String(s.chipset || '').toLowerCase();
    if (chip && !compact.includes(chip)) return { ok: false, reason: 'mb_chipset_mismatch' };
    if (s.memory_type === 'DDR4' && /ddr5|d5\b/i.test(titleLower)) return { ok: false, reason: 'mb_ddr_mismatch' };
    if (s.memory_type === 'DDR5' && /\bd4\b|ddr4/i.test(titleLower)) return { ok: false, reason: 'mb_ddr_mismatch' };
    const toks = getDistinctiveTokens(part);
    if (toks.length >= 2 && !compact.includes(toks[1])) return { ok: false, reason: `mb_sub_mismatch(${toks[1]})` };
  } else if (cat === 'ram') {
    if (s.memory_type && !titleLower.includes(s.memory_type.toLowerCase())) return { ok: false, reason: 'ram_ddr_mismatch' };
    const totalGb = extractTotalRamGb(titleLower);
    if (s.total_gb && totalGb !== Number(s.total_gb)) return { ok: false, reason: `ram_gb_mismatch(${totalGb}!=${s.total_gb})` };
    if (hasPrice) {
      const maxCap = s.total_gb <= 16 ? 350000 : (s.total_gb <= 32 ? 650000 : 1100000);
      if (rawPrice > maxCap) return { ok: false, reason: 'ram_price_range' };
    }
  } else if (cat === 'storage') {
    if (s.capacity_gb) {
      const wantCap = s.capacity_gb >= 1000 ? `${Math.round(s.capacity_gb / 1000)}tb` : `${s.capacity_gb}gb`;
      const capRx = new RegExp(`(?:^|[^0-9])${wantCap}(?:$|[^0-9a-z])`, 'i');
      if (!capRx.test(titleLower)) return { ok: false, reason: 'ssd_cap_mismatch' };
    }
    const toks = getDistinctiveTokens(part);
    const hasFirecudaKo = toks.some(t => t.includes('firecuda') || t === '530r' || t === '540') && titleLower.includes('파이어쿠다');
    if (toks.length > 0 && !toks.some(t => compact.includes(t)) && !hasFirecudaKo) {
      return { ok: false, reason: `ssd_series_mismatch(${toks.join(',')})` };
    }
    if (hasPrice) {
      const maxCap = s.capacity_gb <= 500 ? 220000 : (s.capacity_gb <= 1000 ? 450000 : (s.capacity_gb <= 2000 ? 850000 : 1600000));
      if (rawPrice > maxCap) return { ok: false, reason: 'ssd_price_range' };
    }
  } else if (cat === 'psu') {
    if (hasPrice && (rawPrice < 30000 || rawPrice > 700000)) return { ok: false, reason: 'psu_price_range' };
    if (s.wattage_w && !titleLower.includes(`${s.wattage_w}w`) && !new RegExp(`\\b${s.wattage_w}\\b`).test(titleLower)) {
      return { ok: false, reason: 'psu_watt_mismatch' };
    }
    if (s.form_factor === 'SFX' && !/sfx/i.test(titleLower)) return { ok: false, reason: 'psu_sfx_mismatch' };
    const toks = getDistinctiveTokens(part);
    if (toks.length > 0 && !toks.some(t => compact.includes(t))) return { ok: false, reason: `psu_series_mismatch(${toks.join(',')})` };
  } else if (cat === 'cooler') {
    if (hasPrice && (rawPrice < 15000 || rawPrice > 550000)) return { ok: false, reason: 'cooler_price_range' };
    if (s.water_cooled && s.radiator_mm && !titleLower.includes(String(s.radiator_mm))) {
      // Allow Kraken X73 (which is 360mm even if title omits 360)
      if (!/x73/i.test(titleLower)) return { ok: false, reason: 'cooler_rad_mismatch' };
    }
    const toks = getDistinctiveTokens(part);
    if (toks.length > 0 && !toks.some(t => compact.includes(t))) return { ok: false, reason: `cooler_model_mismatch(${toks.join(',')})` };
  } else if (cat === 'case') {
    if (/쿨링팬|시스템팬|케이블|브라켓|패널\s*단품|라이저|먼지필터/i.test(titleLower)) {
      return { ok: false, reason: 'case_accessory' };
    }
    if (hasPrice && (rawPrice < 25000 || rawPrice > 600000)) return { ok: false, reason: 'case_price_range' };
    const toks = getDistinctiveTokens(part);
    if (toks.length > 0 && !toks.some(t => compact.includes(t))) return { ok: false, reason: `case_model_mismatch(${toks.join(',')})` };
    if (/o11/i.test(part.model_name) && !/evo/i.test(titleLower)) return { ok: false, reason: 'case_o11_evo_mismatch' };
    if (/h7\s*flow\s*rgb/i.test(part.model_name) && !/rgb/i.test(titleLower)) return { ok: false, reason: 'case_rgb_mismatch' };
  }

  return { ok: true, priced: hasPrice };
}

async function searchDanawa(query, rateLimitState) {
  if (rateLimitState.blocked) return [];
  try {
    const { stdout } = await execFileAsync(process.execPath, [DANAWA_BIN, 'search', query, '--json', '--limit', '10'], {
      cwd: path.resolve(__dirname, '..'),
      timeout: 15000
    });
    const parsed = JSON.parse(stdout);
    if (parsed?.httpStatus === 403 || parsed?.httpStatus === 429) {
      rateLimitState.blocked = true;
      rateLimitState.status = parsed.httpStatus;
      return [];
    }
    return parsed?.ok && Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

async function main() {
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const parts = raw.parts || [];

  // Track pcodes already used by valid kept items
  const usedPcodes = new Set();
  for (const p of parts) {
    if (CONFIRMED_MISMATCH_IDS.has(p.id)) continue;
    if (p.danawa_matched && p.danawa_pcode && (p.reference_price?.amount_krw > 0 || p.image_url)) {
      usedPcodes.add(String(p.danawa_pcode));
    }
  }

  const targets = parts.filter(p =>
    CONFIRMED_MISMATCH_IDS.has(p.id) ||
    !(Number(p.reference_price?.amount_krw) > 0) ||
    !p.image_url
  );

  console.log(`Total parts: ${parts.length} | Targets (missing + 4 mismatch fixes): ${targets.length}`);

  const rateLimitState = { blocked: false, status: null };
  const queryCache = new Map();
  const report = {
    executed_at: new Date().toISOString(),
    rate_limited: false,
    filled_priced: [],
    filled_image_only_discontinued: [],
    fixed_mismatches: [],
    still_unmatched: []
  };

  let processed = 0;
  for (const part of targets) {
    if (rateLimitState.blocked) break;
    const isFix = CONFIRMED_MISMATCH_IDS.has(part.id);
    const oldMatchedName = part.danawa_matched_name;
    const oldPrice = part.reference_price?.amount_krw || null;
    const queries = buildSmartQueries(part);

    let pricedHit = null;
    let imageOnlyHit = null;

    for (const q of queries) {
      if (rateLimitState.blocked) break;
      let items;
      if (queryCache.has(q)) {
        items = queryCache.get(q);
      } else {
        items = await searchDanawa(q, rateLimitState);
        queryCache.set(q, items);
        await sleep(350);
      }

      for (const it of items) {
        const code = String(it?.productCode || '');
        if (!code) continue;
        if (usedPcodes.has(code) && code !== String(part.danawa_pcode || '')) continue;

        const vPriced = validateMatch(part, it, { allowUnpricedImage: false });
        if (vPriced.ok) {
          pricedHit = { item: it, query: q };
          break;
        }
        if (!imageOnlyHit) {
          const vImg = validateMatch(part, it, { allowUnpricedImage: true });
          if (vImg.ok && !vImg.priced && it.imageUrl) {
            imageOnlyHit = { item: it, query: q };
          }
        }
      }
      if (pricedHit) break;
    }

    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    if (pricedHit) {
      const best = pricedHit.item;
      const pcode = String(best.productCode);
      const price = Math.round(Number(best.minPrice));
      const cleanName = String(best.productName || '').replace(/<[^>]+>/g, '').trim();
      const imgUrl = best.imageUrl ? String(best.imageUrl).replace('shrink=160:160', 'shrink=330:330') : (part.image_url || null);
      usedPcodes.add(pcode);

      part.danawa_pcode = pcode;
      part.danawa_matched_name = cleanName;
      part.danawa_matched = true;
      part.image_url = imgUrl;
      part.image_source = imgUrl ? 'danawa_verified' : 'none';
      part.reference_price = {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: nowIso,
        expires_at: expIso,
        retained_observation: false,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      };

      const entry = { id: part.id, category: part.category, model_name: part.model_name, matched: cleanName, pcode, amount_krw: price, has_image: Boolean(imgUrl), query: pricedHit.query };
      if (isFix) {
        report.fixed_mismatches.push({ ...entry, old_price: oldPrice, old_matched: oldMatchedName });
      } else {
        report.filled_priced.push(entry);
      }
    } else if (imageOnlyHit) {
      const best = imageOnlyHit.item;
      const pcode = String(best.productCode);
      const cleanName = String(best.productName || '').replace(/<[^>]+>/g, '').trim();
      const imgUrl = String(best.imageUrl).replace('shrink=160:160', 'shrink=330:330');
      usedPcodes.add(pcode);

      part.danawa_pcode = pcode;
      part.danawa_matched_name = cleanName;
      part.danawa_matched = true;
      part.image_url = imgUrl;
      part.image_source = 'danawa_verified';
      part.reference_price = null;

      const entry = { id: part.id, category: part.category, model_name: part.model_name, matched: cleanName, pcode, amount_krw: null, has_image: true, query: imageOnlyHit.query };
      if (isFix) {
        report.fixed_mismatches.push({ ...entry, old_price: oldPrice, old_matched: oldMatchedName, note: 'cleared_bad_price_kept_verified_image' });
      } else {
        report.filled_image_only_discontinued.push(entry);
      }
    } else {
      if (isFix) {
        // Clear the confirmed bad mismatch so bad data doesn't remain
        part.danawa_matched = false;
        part.danawa_matched_name = null;
        part.reference_price = null;
        part.image_url = null;
        part.image_source = 'none';
        report.fixed_mismatches.push({ id: part.id, category: part.category, model_name: part.model_name, old_price: oldPrice, old_matched: oldMatchedName, note: 'cleared_bad_mismatch_no_replacement_found' });
      } else {
        report.still_unmatched.push({ id: part.id, category: part.category, brand: part.brand, model_name: part.model_name, queries });
      }
    }

    processed++;
    if (processed % 20 === 0 || processed === targets.length) {
      console.log(`Progress ${processed}/${targets.length} | priced:+${report.filled_priced.length} | imgOnly:+${report.filled_image_only_discontinued.length} | fixed:${report.fixed_mismatches.length} | unmatched:${report.still_unmatched.length}`);
    }
  }

  report.rate_limited = rateLimitState.blocked;
  report.rate_limit_status = rateLimitState.status;

  raw.synced_at = new Date().toISOString();
  raw.danawa_matched_count = parts.filter(p => p.danawa_matched).length;
  raw.parts = parts;

  fs.writeFileSync(CATALOG_PATH, JSON.stringify(raw, null, 2), 'utf8');
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log('\n=== FILL SUMMARY ===');
  console.log({
    rate_limited: report.rate_limited,
    filled_priced: report.filled_priced.length,
    filled_image_only_discontinued: report.filled_image_only_discontinued.length,
    fixed_mismatches: report.fixed_mismatches.length,
    still_unmatched: report.still_unmatched.length,
    total_priced_now: parts.filter(p => p.reference_price?.amount_krw > 0).length,
    total_imaged_now: parts.filter(p => Boolean(p.image_url)).length
  });
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
