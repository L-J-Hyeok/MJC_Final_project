'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const CATALOG_PATH = path.resolve(__dirname, '../data/pc/pc-parts-catalog.json');
const DANAWA_BIN = path.resolve(__dirname, '../node_modules/danawa-cli/bin/danawa.mjs');

const DISQUALIFY_RX = /중고|리퍼|렌탈|대여|지지대|브라켓|스티커|데칼|커버|매트|장패드|멀티탭|케이블단품|박스만|공박스|수리|AS대행|노트북용|SODIMM|SO-DIMM|서버용|ECC|해외직구|직구|병행수입|멀티팩|벌크|\d+팩|\d+개입|\d+\s*EA\b/i;

const BRAND_KO_MAP = {
  amd: ['amd', '라이젠', '라데온'],
  intel: ['intel', '인텔'],
  samsung: ['samsung', '삼성'],
  'sk hynix': ['sk하이닉스', '하이닉스', 'hynix'],
  micron: ['마이크론', 'crucial', '크루셜'],
  crucial: ['마이크론', 'crucial', '크루셜'],
  asus: ['asus', '에이수스'],
  msi: ['msi'],
  gigabyte: ['gigabyte', '기가바이트'],
  asrock: ['asrock', '애즈락'],
  corsair: ['corsair', '커세어'],
  'g.skill': ['g.skill', '지스킬'],
  teamgroup: ['teamgroup', '팀그룹'],
  kingston: ['kingston', '킹스톤'],
  patriot: ['patriot', '패트리어트'],
  lexar: ['lexar', '렉사'],
  adata: ['adata', '에이데이타'],
  seasonic: ['seasonic', '시소닉'],
  superflower: ['superflower', '슈퍼플라워'],
  fsp: ['fsp'],
  antec: ['antec', '안텍'],
  enermax: ['enermax', '에너맥스'],
  cougar: ['cougar', '쿠거'],
  micronics: ['마이크로닉스', 'micronics'],
  deepcool: ['deepcool', '딥쿨'],
  thermalright: ['thermalright', '써멀라이트'],
  noctua: ['noctua', '녹투아'],
  nzxt: ['nzxt'],
  'lian li': ['리안리', 'lian li'],
  '리안리': ['리안리', 'lian li'],
  darkflash: ['darkflash', '다크플래쉬'],
  abko: ['앱코', 'abko'],
  '앱코': ['앱코', 'abko'],
  '아이구주': ['아이구주', 'iguju'],
  'fractal design': ['fractal', '프랙탈'],
  'be quiet!': ['be quiet', '비콰이어트'],
  sapphire: ['sapphire', '사파이어'],
  xfx: ['xfx'],
  zotac: ['zotac', '조텍'],
  pny: ['pny'],
  inno3d: ['inno3d', '이노3d'],
  palit: ['palit', '팰릿'],
  galax: ['galax', '갤럭시'],
  emtek: ['이엠텍', 'emtek'],
  wd: ['wd', 'western digital', '웨스턴디지털'],
  'western digital': ['wd', 'western digital', '웨스턴디지털'],
  seagate: ['seagate', '씨게이트'],
  solidigm: ['solidigm', '솔리다임'],
  kioxia: ['kioxia', '키오시아']
};

function buildSearchQuery(part) {
  let q = String(part.model_name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:GDDR\dX?|OC|White|Black|Silver|Gray|Red|Edition|Magnetic Air|Gaming|NVMe|M\.2-?2280|M\.2|80\s*PLUS|80\+|Bronze|Gold|Platinum|Titanium|ATX\s*\d\.\d|OEM\/Tray|OEM|Tray|Fully Modular|Semi-Modular|Certified|Mid Tower|Full Tower|Mini Tower|Tempered Glass|Clear|PCIe\s*\d\.\d(?:\s*[xX]\d)?|SSD|Water|Air|CFM|w\/Heatsink|with Heatsink|Micro-?ATX|Mini-?ITX)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (part.category === 'cpu') {
    q = q.replace(/^AMD\s+/i, '').replace(/^Intel\s+Core\s+/i, '인텔 코어 ');
  } else if (part.category === 'gpu') {
    q = q.replace(/\bGeForce\b/gi, '').replace(/\bRadeon\b/gi, '').replace(/\bAMD\b/gi, '').replace(/\s+/g, ' ').trim();
  }
  return q.split(' ').slice(0, 6).join(' ');
}

function buildFallbackQueries(part) {
  const queries = [];
  const specs = part.specs_json || {};
  const q1 = buildSearchQuery(part);
  if (q1) queries.push(q1);

  if (part.model_code && part.model_code.length >= 4 && !/^(IGPU|OEM)$/i.test(part.model_code)) {
    queries.push(part.model_code);
  }

  if (part.category === 'cpu') {
    const m = String(part.model_name).match(/\b(\d{4,5}(?:X3D|KF|KS|K|F|G|X)?|Ultra\s+\d\s+\d{3}[KF]?)\b/i);
    if (m) queries.push(`${part.brand === 'AMD' ? '라이젠' : '인텔'} ${m[1]}`);
  } else if (part.category === 'gpu' && specs.chipset) {
    queries.push(`${part.brand} ${specs.chipset}${specs.vram_gb ? ` ${specs.vram_gb}GB` : ''}`);
  } else if (part.category === 'ram' && specs.memory_type && specs.total_gb) {
    queries.push(`${part.brand} ${specs.memory_type} ${specs.total_gb}GB`);
  } else if (part.category === 'storage' && specs.capacity_gb) {
    const capLabel = specs.capacity_gb >= 1000 ? `${Math.round(specs.capacity_gb / 1000)}TB` : `${specs.capacity_gb}GB`;
    const shortWords = q1.split(' ').slice(0, 3).join(' ');
    queries.push(`${shortWords} ${capLabel}`);
  } else if (part.category === 'psu' && specs.wattage_w) {
    queries.push(`${part.brand} ${specs.wattage_w}W`);
  } else if (part.category === 'motherboard' && specs.chipset) {
    const tokens = q1.split(' ').slice(0, 3).join(' ');
    queries.push(tokens);
  } else if (part.category === 'case' || part.category === 'cooler') {
    const shortQ = String(part.model_name || '').replace(/\([^)]*\)/g, '').split(/\s+/).slice(0, 3).join(' ');
    if (shortQ && shortQ !== q1) queries.push(shortQ);
  }

  return [...new Set(queries.map(s => s.trim()).filter(Boolean))];
}

function extractKeyTokens(part) {
  const name = String(part.model_name || '').toLowerCase();
  const tokens = [];
  // Model numbers like 7500f, 9600x, 14400f, 5070, 4070, 9070, b650m, z790, 990, p41, g40, c60, o11
  const matches = name.match(/\b(?:rtx|rx|gtx)?\s*\d{3,5}(?:x3d|xt|xtx|ti|super|gre|kf|ks|k|f|g|x|w)?\b|\b[abzx]\d{3}[a-z]?\b|\b(?:p41|p31|990|980|850x|sn580|sn850x|ak620|ak400|ag400|pa120|dlx21|lancool|p20c|216|g40|g30|c60|o11|y60|m480|p310|t705|t700|cs2140|nv470|leadex|focus|hydro)\b/gi);
  if (matches) {
    for (const m of matches) {
      const clean = m.replace(/\s+/g, '').toLowerCase();
      if (clean.length >= 3 && !['12gb', '16gb', '32gb', '64gb', '1tb', '2tb', '4tb', '500w', '600w', '650w', '700w', '750w', '850w', '1000w', '1200w'].includes(clean)) {
        tokens.push(clean);
      }
    }
  }
  return [...new Set(tokens)];
}

function brandMatches(part, titleLower) {
  const b = String(part.brand || '').toLowerCase().trim();
  if (!b) return true;
  const aliases = BRAND_KO_MAP[b] || [b];
  return aliases.some(a => titleLower.includes(a));
}

function isPriceReasonable(part, price) {
  if (!Number.isFinite(price) || price < 10000) return false;
  const specs = part.specs_json || {};
  if (part.category === 'ram') {
    const gb = Number(specs.total_gb) || 16;
    const isDdr5 = String(specs.memory_type || '').toUpperCase() === 'DDR5';
    if (gb <= 16) return price <= (isDdr5 ? 400000 : 200000);
    if (gb <= 32) return price <= (isDdr5 ? 650000 : 460000);
    return price <= 1400000;
  }
  if (part.category === 'storage') {
    const cap = Number(specs.capacity_gb) || 1000;
    if (cap <= 512) return price <= 220000;
    if (cap <= 1024) return price <= 420000;
    if (cap <= 2048) return price <= 800000;
    return price <= 1500000;
  }
  return true;
}

function isGoodMatch(part, item) {
  if (!item || !item.productCode || !Number.isFinite(Number(item.minPrice)) || Number(item.minPrice) < 10000) {
    return false;
  }
  const price = Number(item.minPrice);
  if (!isPriceReasonable(part, price)) return false;
  const title = String(item.productName || '').replace(/<[^>]+>/g, '').toLowerCase();
  if (DISQUALIFY_RX.test(title)) return false;

  const specs = part.specs_json || {};

  // Category-specific price sanity & spec guards
  if (part.category === 'ram') {
    if (price > 900000) return false;
    if (specs.memory_type && !title.includes(specs.memory_type.toLowerCase())) return false;
    if (specs.total_gb) {
      const gbRx = new RegExp(`\\b${specs.total_gb}\\s*g(?:b)?\\b`, 'i');
      const kitRx = specs.module_count === 2
        ? new RegExp(`\\b${specs.total_gb / 2}\\s*g(?:b)?\\s*x\\s*2\\b`, 'i')
        : null;
      if (!gbRx.test(title) && !(kitRx && kitRx.test(title))) return false;
    }
  }

  if (part.category === 'storage') {
    if (price > 1500000) return false;
    if (specs.capacity_gb) {
      const capStr = specs.capacity_gb >= 1000 ? `${Math.round(specs.capacity_gb / 1000)}tb` : `${specs.capacity_gb}gb`;
      if (!title.includes(capStr)) return false;
    }
  }

  if (part.category === 'psu') {
    if (price > 700000) return false;
    if (!brandMatches(part, title)) return false;
    if (specs.wattage_w && !title.includes(`${specs.wattage_w}w`) && !title.includes(String(specs.wattage_w))) {
      return false;
    }
  }

  if (part.category === 'case') {
    if (price > 700000) return false;
    if (!brandMatches(part, title)) return false;
  }

  if (part.category === 'cooler') {
    if (price > 600000) return false;
  }

  // Reject wrong GPU tier (e.g., searching 5070 and matching 5070 Ti)
  if (part.category === 'gpu') {
    const wantTi = /\bti\b/i.test(part.model_name);
    const hasTi = /\bti\b/i.test(title);
    if (wantTi !== hasTi) return false;

    const wantSuper = /\bsuper\b/i.test(part.model_name);
    const hasSuper = /\bsuper\b/i.test(title);
    if (wantSuper !== hasSuper) return false;

    const wantXt = /\bxt\b/i.test(part.model_name);
    const hasXt = /\bxt\b/i.test(title);
    if (wantXt !== hasXt) return false;

    const wantXtx = /\bxtx\b/i.test(part.model_name);
    const hasXtx = /\bxtx\b/i.test(title);
    if (wantXtx !== hasXtx) return false;

    if (specs.vram_gb) {
      const vramMatch = title.match(/\b(\d{1,2})\s*gb\b/i);
      if (vramMatch && Number(vramMatch[1]) !== Number(specs.vram_gb)) return false;
    }
  }

  const compactTitle = title.replace(/[\s\-_]/g, '');
  const keyTokens = extractKeyTokens(part);
  if (keyTokens.length > 0 && !keyTokens.some(t => compactTitle.includes(t))) {
    return false;
  }
  return true;
}

async function searchDanawa(query) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [DANAWA_BIN, 'search', query, '--json', '--limit', '8'], {
      cwd: path.resolve(__dirname, '..'),
      timeout: 12000
    });
    const parsed = JSON.parse(stdout);
    return parsed?.ok && Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

async function syncOne(part, { onlyMissing = false, usedPcodes = new Set() } = {}) {
  const existingPrice = part.reference_price?.amount_krw;
  const hasValidExistingPrice = Number.isSafeInteger(existingPrice) && existingPrice > 0 && isPriceReasonable(part, existingPrice);
  if (onlyMissing && hasValidExistingPrice && part.image_url) {
    if (part.danawa_pcode) usedPcodes.add(String(part.danawa_pcode));
    return part;
  }

  const queries = buildFallbackQueries(part);
  let best = null;
  for (const q of queries) {
    const items = await searchDanawa(q);
    best = items.find(it => {
      const code = String(it?.productCode || '');
      if (code && usedPcodes.has(code) && code !== String(part.danawa_pcode || '')) return false;
      return isGoodMatch(part, it);
    });
    if (best) break;
  }

  if (!best) {
    // Preserve last valid observation per docs/PRICE_POLICY.md instead of wiping price/image
    if (hasValidExistingPrice) {
      if (part.danawa_pcode) usedPcodes.add(String(part.danawa_pcode));
      return {
        ...part,
        reference_price: {
          ...part.reference_price,
          retained_observation: true
        }
      };
    }
    return {
      ...part,
      danawa_matched: false,
      image_url: part.image_url || null,
      image_source: part.image_url ? (part.image_source || 'danawa_verified') : 'none',
      reference_price: null
    };
  }

  const nowIso = new Date().toISOString();
  const expIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const cleanName = String(best.productName || '').replace(/<[^>]+>/g, '').trim();
  const price = Math.round(Number(best.minPrice));
  const pcode = String(best.productCode);
  usedPcodes.add(pcode);
  const imgUrl = best.imageUrl ? String(best.imageUrl).replace('shrink=160:160', 'shrink=330:330') : (part.image_url || null);

  return {
    ...part,
    danawa_pcode: pcode,
    danawa_matched_name: cleanName,
    danawa_matched: true,
    image_url: imgUrl,
    image_source: imgUrl ? 'danawa_verified' : 'none',
    reference_price: {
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
    }
  };
}

async function main() {
  const onlyMissing = process.argv.includes('--only-missing');
  const dryRun = process.argv.includes('--dry-run');
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const parts = (raw.parts || []).map(p => {
    if (p.category === 'motherboard' && p.specs_json) {
      const s = { ...p.specs_json };
      if (s.ram_slots == null && s.memory_slots != null) {
        s.ram_slots = s.memory_slots;
        delete s.memory_slots;
      }
      if (s.max_ram_gb == null && s.max_memory_gb != null) {
        s.max_ram_gb = s.max_memory_gb;
        delete s.max_memory_gb;
      }
      return { ...p, specs_json: s };
    }
    return p;
  });

  const usedPcodes = new Set();
  if (onlyMissing) {
    for (const p of parts) {
      if (p.reference_price?.amount_krw > 0 && p.danawa_pcode) {
        usedPcodes.add(String(p.danawa_pcode));
      }
    }
  }

  const results = new Array(parts.length);
  let idx = 0;
  let matchedCount = 0;
  let pricedCount = 0;
  const CONCURRENCY = 6;

  async function worker() {
    while (idx < parts.length) {
      const i = idx++;
      const updated = await syncOne(parts[i], { onlyMissing, usedPcodes });
      results[i] = updated;
      if (updated.danawa_matched) matchedCount++;
      if (updated.reference_price?.amount_krw > 0) pricedCount++;
      if ((i + 1) % 30 === 0 || i + 1 === parts.length) {
        console.log(`Synced ${i + 1}/${parts.length} (matched: ${matchedCount}, priced: ${pricedCount})`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  // Final safety dedupe of danawa_pcode across matched items
  const finalPcodes = new Set();
  for (let i = 0; i < results.length; i++) {
    const p = results[i];
    if (p.danawa_pcode) {
      const code = String(p.danawa_pcode);
      if (finalPcodes.has(code)) {
        results[i] = { ...p, danawa_pcode: null, danawa_matched: false };
      } else {
        finalPcodes.add(code);
      }
    }
  }

  raw.synced_at = new Date().toISOString();
  raw.danawa_matched_count = results.filter(p => p.danawa_matched).length;
  raw.parts = results;
  if (dryRun) {
    console.log(`[DRY-RUN] Total: ${results.length}, Matched: ${raw.danawa_matched_count}, Priced: ${results.filter(p => p.reference_price?.amount_krw > 0).length} (file not modified)`);
    return;
  }
  fs.writeFileSync(CATALOG_PATH, JSON.stringify(raw, null, 2), 'utf8');
  console.log(`Done! Total: ${results.length}, Matched: ${raw.danawa_matched_count}, Priced: ${results.filter(p => p.reference_price?.amount_krw > 0).length}`);
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  buildFallbackQueries,
  isGoodMatch,
  isPriceReasonable,
  searchDanawa
};
