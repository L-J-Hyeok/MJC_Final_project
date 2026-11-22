'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const CATALOG_PATH = path.resolve(__dirname, '../data/pc/pc-parts-catalog.json');
const DANAWA_BIN = path.resolve(__dirname, '../node_modules/danawa-cli/bin/danawa.mjs');

const DISQUALIFY_RX = /중고|리퍼|렌탈|대여|지지대|브라켓|스티커|데칼|커버|매트|장패드|멀티탭|케이블단품|박스만|공박스/i;

function buildSearchQuery(part) {
  let q = String(part.model_name || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:GDDR\dX?|OC|White|Black|Silver|Edition|Magnetic Air|Gaming|DDR\d-\d+|CL\d+|NVMe|M\.2|80PLUS|Bronze|Gold|ATX\s*\d\.\d)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (part.category === 'cpu') {
    q = q.replace(/^AMD\s+/i, '').replace(/^Intel\s+Core\s+/i, '인텔 코어 ');
  } else if (part.category === 'gpu') {
    q = q.replace(/\bGeForce\b/gi, '').replace(/\bRadeon\b/gi, '').replace(/\bAMD\b/gi, '').replace(/\s+/g, ' ').trim();
  }
  return q.split(' ').slice(0, 6).join(' ');
}

function extractKeyTokens(part) {
  const name = String(part.model_name || '').toLowerCase();
  const tokens = [];
  // Model numbers like 7500f, 9600x, 14400f, 5070, 4070, 9070, b650m, z790, 990, p41, 700w, 850w
  const matches = name.match(/\b(?:rtx|rx|gtx)?\s*\d{3,5}(?:x3d|xt|xtx|ti|super|gre|kf|ks|k|f|g|x|w)?\b|\b[abzx]\d{3}[a-z]?\b|\b(?:p41|p31|990|980|850x|sn580|sn850x|ak620|ak400|ag400|pa120|dlx21|lancool|p20c|216)\b/gi);
  if (matches) {
    for (const m of matches) {
      const clean = m.replace(/\s+/g, '').toLowerCase();
      if (clean.length >= 3 && !['12gb', '16gb', '32gb', '64gb', '1tb', '2tb', '500w', '600w', '700w', '750w', '850w', '1000w'].includes(clean)) {
        tokens.push(clean);
      }
    }
  }
  return [...new Set(tokens)];
}

function isGoodMatch(part, item) {
  if (!item || !item.productCode || !Number.isFinite(Number(item.minPrice)) || Number(item.minPrice) < 10000) {
    return false;
  }
  const title = String(item.productName || '').replace(/<[^>]+>/g, '').toLowerCase();
  if (DISQUALIFY_RX.test(title)) return false;

  // Reject wrong GPU tier (e.g., searching 5070 and matching 5070 Ti)
  const wantTi = /\bti\b/i.test(part.model_name);
  const hasTi = /\bti\b/i.test(title);
  if (part.category === 'gpu' && wantTi !== hasTi) return false;

  const wantSuper = /\bsuper\b/i.test(part.model_name);
  const hasSuper = /\bsuper\b/i.test(title);
  if (part.category === 'gpu' && wantSuper !== hasSuper) return false;

  const wantXt = /\bxt\b/i.test(part.model_name);
  const hasXt = /\bxt\b/i.test(title);
  if (part.category === 'gpu' && wantXt !== hasXt) return false;

  const compactTitle = title.replace(/[\s\-_]/g, '');
  const keyTokens = extractKeyTokens(part);
  if (keyTokens.length > 0 && !keyTokens.some(t => compactTitle.includes(t))) {
    return false;
  }
  return true;
}

async function searchDanawa(query) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [DANAWA_BIN, 'search', query, '--json', '--limit', '5'], {
      cwd: path.resolve(__dirname, '..'),
      timeout: 12000
    });
    const parsed = JSON.parse(stdout);
    return parsed?.ok && Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

async function syncOne(part) {
  const q1 = buildSearchQuery(part);
  let items = await searchDanawa(q1);
  let best = items.find(it => isGoodMatch(part, it));

  if (!best && part.model_code) {
    items = await searchDanawa(part.model_code);
    best = items.find(it => isGoodMatch(part, it));
  }

  if (!best && part.category === 'gpu' && part.specs_json?.chipset) {
    const qChip = `${part.brand} ${part.specs_json.chipset}`;
    items = await searchDanawa(qChip);
    best = items.find(it => isGoodMatch(part, it));
  }

  if (!best) {
    return {
      ...part,
      danawa_matched: false,
      image_url: null,
      image_source: 'none',
      reference_price: null
    };
  }

  const nowIso = new Date().toISOString();
  const expIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const cleanName = String(best.productName || '').replace(/<[^>]+>/g, '').trim();
  const price = Math.round(Number(best.minPrice));
  const pcode = String(best.productCode);
  const imgUrl = best.imageUrl ? String(best.imageUrl).replace('shrink=160:160', 'shrink=330:330') : null;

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
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const parts = raw.parts || [];
  const results = new Array(parts.length);
  let idx = 0;
  let matchedCount = 0;
  const CONCURRENCY = 6;

  async function worker() {
    while (idx < parts.length) {
      const i = idx++;
      const updated = await syncOne(parts[i]);
      results[i] = updated;
      if (updated.danawa_matched) matchedCount++;
      if ((i + 1) % 30 === 0 || i + 1 === parts.length) {
        console.log(`Synced ${i + 1}/${parts.length} (matched: ${matchedCount})`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  raw.synced_at = new Date().toISOString();
  raw.danawa_matched_count = matchedCount;
  raw.parts = results;
  fs.writeFileSync(CATALOG_PATH, JSON.stringify(raw, null, 2), 'utf8');
  console.log(`Done! Total: ${results.length}, Matched real Danawa price & image: ${matchedCount}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
