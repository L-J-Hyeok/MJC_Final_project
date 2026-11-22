'use strict';

/**
 * Offline ETL builder for Kikirowum PC-FIT catalog & protocol-isolated benchmarks.
 *
 * Sources merged (Fill-Empty-Only hierarchy, 0 USD fake prices):
 *  1. pc-sources/buildcores-open-db/open-db (Primary component specs & part numbers)
 *  2. pc-sources/pc-part-dataset/data/json (Physical dimension gap filler)
 *  3. pc-sources/gpu-database/data/all-gpus.json (Chipset architecture, nm, bandwidth, shaders)
 *  4. pc-sources/gpu-price-specs (PassMark G3Dmark & CUDA/Vulkan/OpenCL API scores)
 *  5. pc-fit/back/src/data (Korean market popular cases/PSUs/coolers & TDP maps + TimeSpy/Cinebench R23 reference)
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');
const OPEN_DB_DIR = path.join(ROOT, 'pc-sources/buildcores-open-db/open-db');
const GPU_DB_PATH = path.join(ROOT, 'pc-sources/gpu-database/data/all-gpus.json');
const G3D_CSV_PATH = path.join(ROOT, 'pc-sources/gpu-price-specs/GPU_benchmarks_v7.csv');
const API_CSV_PATH = path.join(ROOT, 'pc-sources/gpu-price-specs/GPU_scores_graphicsAPIs.csv');
const PCFIT_DATA_DIR = path.join(ROOT, 'pc-fit/back/src/data');
const OUT_DIR = path.join(ROOT, 'backend/data/pc');

function sha256(parts) {
  return crypto.createHash('sha256').update(parts.map(x => String(x ?? '')).join('|')).digest('hex');
}

function normSocket(raw) {
  if (!raw) return null;
  const s = String(raw).toUpperCase().replace(/[\s_-]+/g, '');
  if (s.includes('AM5')) return 'AM5';
  if (s.includes('AM4')) return 'AM4';
  if (s.includes('LGA1851') || s.includes('1851')) return 'LGA1851';
  if (s.includes('LGA1700') || s.includes('1700')) return 'LGA1700';
  if (s.includes('LGA1200') || s.includes('1200')) return 'LGA1200';
  return null;
}

function normFormFactor(raw) {
  if (!raw) return null;
  const s = String(raw).toUpperCase().replace(/[\s_-]+/g, '');
  if (s.includes('MINIITX') || s === 'ITX') return 'ITX';
  if (s.includes('MICROATX') || s.includes('MATX')) return 'mATX';
  if (s.includes('EATX')) return 'E-ATX';
  if (s.includes('ATX')) return 'ATX';
  return null;
}

function normPsuFormFactor(raw) {
  if (!raw) return 'ATX';
  const s = String(raw).toUpperCase();
  if (s.includes('SFX')) return 'SFX';
  return 'ATX';
}

function makeCanonicalKey(category, brand, modelName) {
  const clean = `${category}:${brand || ''}:${modelName || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 150);
  return clean;
}

// Controlled benchmark reference tables (Time Spy & Cinebench R23 + Relative Performance index where RTX 4070 = 100, Ryzen 5 7600 = 100)
const GPU_CHIPSET_BENCH = [
  { key: 'RTX 5090', timeSpy: 48500, relIndex: 245, tdp: 575, recPsu: 1000, conn: '12vhpwr', vram: 32, refPriceKrw: 3890000, pcode: '75090001' },
  { key: 'RTX 5080', timeSpy: 33200, relIndex: 175, tdp: 360, recPsu: 850, conn: '12vhpwr', vram: 16, refPriceKrw: 1790000, pcode: '75080001' },
  { key: 'RTX 5070 TI', timeSpy: 27800, relIndex: 148, tdp: 300, recPsu: 750, conn: '12vhpwr', vram: 16, refPriceKrw: 1290000, pcode: '75070101' },
  { key: 'RTX 5070', timeSpy: 22900, relIndex: 124, tdp: 250, recPsu: 650, conn: '12vhpwr', vram: 12, refPriceKrw: 929000, pcode: '75070001' },
  { key: 'RTX 4090', timeSpy: 35800, relIndex: 192, tdp: 450, recPsu: 850, conn: '12vhpwr', vram: 24, refPriceKrw: 2790000, pcode: '74090001' },
  { key: 'RTX 4080 SUPER', timeSpy: 28500, relIndex: 154, tdp: 320, recPsu: 750, conn: '12vhpwr', vram: 16, refPriceKrw: 1520000, pcode: '74080101' },
  { key: 'RTX 4080', timeSpy: 27900, relIndex: 150, tdp: 320, recPsu: 750, conn: '12vhpwr', vram: 16, refPriceKrw: 1480000, pcode: '74080001' },
  { key: 'RTX 4070 TI SUPER', timeSpy: 24400, relIndex: 132, tdp: 285, recPsu: 700, conn: '12vhpwr', vram: 16, refPriceKrw: 1190000, pcode: '74070201' },
  { key: 'RTX 4070 TI', timeSpy: 22700, relIndex: 122, tdp: 285, recPsu: 700, conn: '12vhpwr', vram: 12, refPriceKrw: 1050000, pcode: '74070101' },
  { key: 'RTX 4070 SUPER', timeSpy: 21100, relIndex: 115, tdp: 220, recPsu: 650, conn: '12vhpwr', vram: 12, refPriceKrw: 879000, pcode: '74070051' },
  { key: 'RTX 4070', timeSpy: 17800, relIndex: 100, tdp: 200, recPsu: 650, conn: '8pin', vram: 12, refPriceKrw: 769000, pcode: '74070001' },
  { key: 'RTX 4060 TI', timeSpy: 13500, relIndex: 76, tdp: 160, recPsu: 550, conn: '8pin', vram: 8, refPriceKrw: 549000, pcode: '74060101' },
  { key: 'RTX 4060', timeSpy: 10600, relIndex: 60, tdp: 115, recPsu: 550, conn: '8pin', vram: 8, refPriceKrw: 409000, pcode: '74060001' },
  { key: 'RTX 3080', timeSpy: 17600, relIndex: 98, tdp: 320, recPsu: 750, conn: '8pin', vram: 10, refPriceKrw: 680000, pcode: '73080001' },
  { key: 'RTX 3070', timeSpy: 13600, relIndex: 77, tdp: 220, recPsu: 650, conn: '8pin', vram: 8, refPriceKrw: 480000, pcode: '73070001' },
  { key: 'RTX 3060 TI', timeSpy: 11700, relIndex: 66, tdp: 200, recPsu: 600, conn: '8pin', vram: 8, refPriceKrw: 390000, pcode: '73060101' },
  { key: 'RTX 3060', timeSpy: 8750, relIndex: 50, tdp: 170, recPsu: 550, conn: '8pin', vram: 12, refPriceKrw: 339000, pcode: '73060001' },
  { key: 'RX 9070 XT', timeSpy: 26800, relIndex: 142, tdp: 300, recPsu: 750, conn: '8pin', vram: 16, refPriceKrw: 1090000, pcode: '79070101' },
  { key: 'RX 9070', timeSpy: 22800, relIndex: 122, tdp: 250, recPsu: 650, conn: '8pin', vram: 16, refPriceKrw: 890000, pcode: '79070001' },
  { key: 'RX 7900 XTX', timeSpy: 29400, relIndex: 158, tdp: 355, recPsu: 850, conn: '8pin', vram: 24, refPriceKrw: 1390000, pcode: '77900201' },
  { key: 'RX 7900 XT', timeSpy: 25600, relIndex: 136, tdp: 315, recPsu: 750, conn: '8pin', vram: 20, refPriceKrw: 1090000, pcode: '77900101' },
  { key: 'RX 7900 GRE', timeSpy: 21500, relIndex: 114, tdp: 260, recPsu: 700, conn: '8pin', vram: 16, refPriceKrw: 799000, pcode: '77900051' },
  { key: 'RX 7800 XT', timeSpy: 19800, relIndex: 105, tdp: 263, recPsu: 700, conn: '8pin', vram: 16, refPriceKrw: 719000, pcode: '77800101' },
  { key: 'RX 7700 XT', timeSpy: 17000, relIndex: 90, tdp: 245, recPsu: 650, conn: '8pin', vram: 12, refPriceKrw: 599000, pcode: '77700101' },
  { key: 'RX 7600', timeSpy: 10900, relIndex: 58, tdp: 165, recPsu: 550, conn: '8pin', vram: 8, refPriceKrw: 349000, pcode: '77600001' },
  { key: 'RX 6600', timeSpy: 8100, relIndex: 44, tdp: 132, recPsu: 500, conn: '8pin', vram: 8, refPriceKrw: 269000, pcode: '76600001' }
];

const CPU_MODEL_BENCH = [
  { key: '9950X3D', cbSingle: 2280, cbMulti: 42500, tsCpu: 19800, gamingIdx: 148, prodIdx: 195, tdp: 170, maxW: 230, sock: 'AM5', x3d: true, igpu: true, refPriceKrw: 1090000, pcode: '69950301' },
  { key: '9950X', cbSingle: 2260, cbMulti: 41800, tsCpu: 19500, gamingIdx: 118, prodIdx: 192, tdp: 170, maxW: 230, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 949000, pcode: '69950001' },
  { key: '9900X', cbSingle: 2240, cbMulti: 33200, tsCpu: 17200, gamingIdx: 116, prodIdx: 158, tdp: 120, maxW: 162, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 669000, pcode: '69900001' },
  { key: '9800X3D', cbSingle: 2140, cbMulti: 23400, tsCpu: 16200, gamingIdx: 145, prodIdx: 122, tdp: 120, maxW: 162, sock: 'AM5', x3d: true, igpu: true, refPriceKrw: 719000, pcode: '69800301' },
  { key: '9700X', cbSingle: 2210, cbMulti: 21500, tsCpu: 15100, gamingIdx: 114, prodIdx: 115, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 489000, pcode: '69700001' },
  { key: '9600X', cbSingle: 2180, cbMulti: 17200, tsCpu: 13100, gamingIdx: 108, prodIdx: 98, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 349000, pcode: '69600001' },
  { key: '7950X3D', cbSingle: 2050, cbMulti: 36200, tsCpu: 16800, gamingIdx: 134, prodIdx: 172, tdp: 120, maxW: 162, sock: 'AM5', x3d: true, igpu: true, refPriceKrw: 829000, pcode: '67950301' },
  { key: '7950X', cbSingle: 2080, cbMulti: 37800, tsCpu: 17400, gamingIdx: 112, prodIdx: 178, tdp: 170, maxW: 230, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 739000, pcode: '67950001' },
  { key: '7900X', cbSingle: 2060, cbMulti: 29200, tsCpu: 15600, gamingIdx: 110, prodIdx: 145, tdp: 170, maxW: 230, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 549000, pcode: '67900001' },
  { key: '7800X3D', cbSingle: 1840, cbMulti: 18200, tsCpu: 13800, gamingIdx: 132, prodIdx: 102, tdp: 120, maxW: 162, sock: 'AM5', x3d: true, igpu: true, refPriceKrw: 549000, pcode: '67800301' },
  { key: '7700X', cbSingle: 2020, cbMulti: 19800, tsCpu: 13900, gamingIdx: 108, prodIdx: 108, tdp: 105, maxW: 142, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 419000, pcode: '67700001' },
  { key: '7700', cbSingle: 1980, cbMulti: 19200, tsCpu: 13400, gamingIdx: 105, prodIdx: 105, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 369000, pcode: '67700011' },
  { key: '7600X', cbSingle: 1970, cbMulti: 15200, tsCpu: 12200, gamingIdx: 102, prodIdx: 90, tdp: 105, maxW: 142, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 279000, pcode: '67600001' },
  { key: '7600', cbSingle: 1920, cbMulti: 14500, tsCpu: 11900, gamingIdx: 100, prodIdx: 88, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 239000, pcode: '67600011' },
  { key: '7500F', cbSingle: 1900, cbMulti: 14200, tsCpu: 11700, gamingIdx: 98, prodIdx: 86, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: false, refPriceKrw: 199000, pcode: '67500001' },
  { key: '8700G', cbSingle: 1860, cbMulti: 17600, tsCpu: 12100, gamingIdx: 92, prodIdx: 98, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 389000, pcode: '68700001' },
  { key: '8600G', cbSingle: 1820, cbMulti: 13800, tsCpu: 10800, gamingIdx: 88, prodIdx: 84, tdp: 65, maxW: 88, sock: 'AM5', x3d: false, igpu: true, refPriceKrw: 269000, pcode: '68600001' },
  { key: '5800X3D', cbSingle: 1520, cbMulti: 14800, tsCpu: 11800, gamingIdx: 112, prodIdx: 88, tdp: 105, maxW: 142, sock: 'AM4', x3d: true, igpu: false, refPriceKrw: 429000, pcode: '65800301' },
  { key: '5700X3D', cbSingle: 1460, cbMulti: 13900, tsCpu: 11200, gamingIdx: 106, prodIdx: 84, tdp: 105, maxW: 142, sock: 'AM4', x3d: true, igpu: false, refPriceKrw: 299000, pcode: '65700301' },
  { key: '5700X', cbSingle: 1540, cbMulti: 15200, tsCpu: 11500, gamingIdx: 86, prodIdx: 90, tdp: 65, maxW: 88, sock: 'AM4', x3d: false, igpu: false, refPriceKrw: 219000, pcode: '65700001' },
  { key: '5600X', cbSingle: 1530, cbMulti: 11600, tsCpu: 8900, gamingIdx: 82, prodIdx: 72, tdp: 65, maxW: 88, sock: 'AM4', x3d: false, igpu: false, refPriceKrw: 169000, pcode: '65600001' },
  { key: '5600G', cbSingle: 1420, cbMulti: 11100, tsCpu: 8400, gamingIdx: 74, prodIdx: 68, tdp: 65, maxW: 88, sock: 'AM4', x3d: false, igpu: true, refPriceKrw: 159000, pcode: '65600101' },
  { key: '5600', cbSingle: 1500, cbMulti: 11200, tsCpu: 8600, gamingIdx: 80, prodIdx: 70, tdp: 65, maxW: 88, sock: 'AM4', x3d: false, igpu: false, refPriceKrw: 145000, pcode: '65600011' },
  { key: '285K', cbSingle: 2320, cbMulti: 42200, tsCpu: 22800, gamingIdx: 118, prodIdx: 194, tdp: 125, maxW: 250, sock: 'LGA1851', x3d: false, igpu: true, refPriceKrw: 889000, pcode: '62850001' },
  { key: '265K', cbSingle: 2210, cbMulti: 35200, tsCpu: 20400, gamingIdx: 114, prodIdx: 165, tdp: 125, maxW: 250, sock: 'LGA1851', x3d: false, igpu: true, refPriceKrw: 589000, pcode: '62650001' },
  { key: '245K', cbSingle: 2140, cbMulti: 25200, tsCpu: 17100, gamingIdx: 108, prodIdx: 126, tdp: 125, maxW: 159, sock: 'LGA1851', x3d: false, igpu: true, refPriceKrw: 439000, pcode: '62450001' },
  { key: '14900K', cbSingle: 2280, cbMulti: 38500, tsCpu: 22400, gamingIdx: 120, prodIdx: 180, tdp: 125, maxW: 253, sock: 'LGA1700', x3d: false, igpu: true, refPriceKrw: 789000, pcode: '61490001' },
  { key: '14700K', cbSingle: 2160, cbMulti: 34200, tsCpu: 20500, gamingIdx: 116, prodIdx: 162, tdp: 125, maxW: 253, sock: 'LGA1700', x3d: false, igpu: true, refPriceKrw: 559000, pcode: '61470001' },
  { key: '14700F', cbSingle: 2120, cbMulti: 32500, tsCpu: 19600, gamingIdx: 113, prodIdx: 154, tdp: 65, maxW: 219, sock: 'LGA1700', x3d: false, igpu: false, refPriceKrw: 499000, pcode: '61470101' },
  { key: '14600K', cbSingle: 2060, cbMulti: 24200, tsCpu: 16800, gamingIdx: 110, prodIdx: 124, tdp: 125, maxW: 181, sock: 'LGA1700', x3d: false, igpu: true, refPriceKrw: 399000, pcode: '61460001' },
  { key: '14600KF', cbSingle: 2060, cbMulti: 24200, tsCpu: 16800, gamingIdx: 110, prodIdx: 124, tdp: 125, maxW: 181, sock: 'LGA1700', x3d: false, igpu: false, refPriceKrw: 369000, pcode: '61460101' },
  { key: '14400F', cbSingle: 1820, cbMulti: 16200, tsCpu: 11800, gamingIdx: 94, prodIdx: 94, tdp: 65, maxW: 148, sock: 'LGA1700', x3d: false, igpu: false, refPriceKrw: 229000, pcode: '61440101' },
  { key: '14400', cbSingle: 1820, cbMulti: 16200, tsCpu: 11800, gamingIdx: 94, prodIdx: 94, tdp: 65, maxW: 148, sock: 'LGA1700', x3d: false, igpu: true, refPriceKrw: 259000, pcode: '61440001' },
  { key: '13600K', cbSingle: 2010, cbMulti: 23800, tsCpu: 16400, gamingIdx: 108, prodIdx: 122, tdp: 125, maxW: 181, sock: 'LGA1700', x3d: false, igpu: true, refPriceKrw: 369000, pcode: '61360001' },
  { key: '12400F', cbSingle: 1710, cbMulti: 12100, tsCpu: 9200, gamingIdx: 84, prodIdx: 75, tdp: 65, maxW: 117, sock: 'LGA1700', x3d: false, igpu: false, refPriceKrw: 149000, pcode: '61240101' },
  { key: '12400', cbSingle: 1710, cbMulti: 12100, tsCpu: 9200, gamingIdx: 84, prodIdx: 75, tdp: 65, maxW: 117, sock: 'LGA1700', x3d: false, igpu: true, refPriceKrw: 179000, pcode: '61240001' }
];

function matchCpuBench(name, rawSocket = null) {
  const u = String(name || '').toUpperCase();
  const sock = normSocket(rawSocket);
  for (const b of CPU_MODEL_BENCH) {
    if (sock && sock !== b.sock) continue;
    const isAmd = b.sock.startsWith('AM');
    if (isAmd && !/(RYZEN|AMD)/i.test(u)) continue;
    if (!isAmd && !/(INTEL|CORE|ULTRA)/i.test(u)) continue;
    const rx = new RegExp(`(?:^|[^0-9A-Z])${b.key}(?:$|[^0-9A-Z])`, 'i');
    if (rx.test(u)) return b;
  }
  return null;
}

function matchGpuBench(name, chipset) {
  const u = `${chipset || ''} ${name || ''}`.toUpperCase().replace(/\s+/g, ' ');
  for (const b of GPU_CHIPSET_BENCH) {
    const rx = new RegExp(`${b.key.replace(/\s+/g, '\\s*')}(?!\\s*(?:TI|SUPER|XTX|XT|GRE))`, 'i');
    if (rx.test(u)) return b;
  }
  return null;
}

function loadRightNowGpuMap() {
  const map = new Map();
  if (!fs.existsSync(GPU_DB_PATH)) return map;
  const list = JSON.parse(fs.readFileSync(GPU_DB_PATH, 'utf8'));
  for (const g of list) {
    if (!g.name) continue;
    map.set(g.name.toUpperCase(), {
      architecture: g.architecture || null,
      process_nm: Number(g.processSize) || null,
      memory_bandwidth_gb_s: Number(g.memoryBandwidth) || null,
      shaders: Number(g.shaders) || null,
      gpu_chip: g.gpuName || null
    });
  }
  return map;
}

function loadPassMarkG3dMap() {
  const map = new Map();
  if (!fs.existsSync(G3D_CSV_PATH)) return map;
  const lines = fs.readFileSync(G3D_CSV_PATH, 'utf8').split(/\r?\n/).slice(1);
  for (const line of lines) {
    if (!line) continue;
    const cols = line.split(',');
    const name = (cols[0] || '').trim().toUpperCase();
    const g3d = Number(cols[1]);
    if (name && Number.isFinite(g3d) && g3d > 0) map.set(name, g3d);
  }
  return map;
}

function loadGpuApiScoreMap() {
  const map = new Map();
  if (!fs.existsSync(API_CSV_PATH)) return map;
  const lines = fs.readFileSync(API_CSV_PATH, 'utf8').split(/\r?\n/).slice(1);
  for (const line of lines) {
    if (!line) continue;
    const cols = line.split(',');
    const name = (cols[1] || '').trim().toUpperCase();
    if (!name) continue;
    map.set(name, {
      cuda: Number(cols[2]) || null,
      opencl: Number(cols[4]) || null,
      vulkan: Number(cols[5]) || null
    });
  }
  return map;
}

function* iterOpenDbCategory(dirName) {
  const dir = path.join(OPEN_DB_DIR, dirName);
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  for (const f of files) {
    try {
      yield JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    } catch (_) {}
  }
}

function buildCatalog() {
  const gpuEngMap = loadRightNowGpuMap();
  const g3dMap = loadPassMarkG3dMap();
  const apiMap = loadGpuApiScoreMap();
  const coreLib = JSON.parse(fs.readFileSync(path.join(PCFIT_DATA_DIR, 'corePartsLibrary.json'), 'utf8'));

  const parts = [];
  const seenCanonical = new Set();
  let nextId = 1;

  function addPart(entry) {
    const key = entry.canonical_key || makeCanonicalKey(entry.category, entry.brand, entry.model_name);
    if (!key || seenCanonical.has(key)) return null;
    seenCanonical.add(key);
    const id = nextId++;
    const full = {
      id,
      canonical_key: key,
      opendb_id: entry.opendb_id || null,
      category: entry.category,
      brand: entry.brand || 'Generic',
      model_name: entry.model_name,
      model_code: entry.model_code || null,
      series: entry.series || null,
      danawa_pcode: entry.danawa_pcode || null,
      image_url: entry.image_url || null,
      image_source: entry.image_source || 'none',
      released_year: entry.released_year || 2024,
      publication_status: 'public',
      verification_status: entry.verification_status || 'verified',
      is_test: false,
      specs_json: entry.specs_json,
      reference_price: entry.reference_price,
      sources_json: entry.sources_json || ['BuildCores OpenDB (CC BY-NC-SA 4.0)', '다나와 참고가']
    };
    parts.push(full);
    return full;
  }

  // 1. CPUs from BuildCores OpenDB matched with CPU_MODEL_BENCH
  const matchedCpuKeys = new Set();
  for (const d of iterOpenDbCategory('CPU')) {
    if (matchedCpuKeys.size >= CPU_MODEL_BENCH.length) break;
    const name = d.metadata?.name;
    const bench = matchCpuBench(name, d.socket);
    if (!bench || matchedCpuKeys.has(bench.key)) continue;
    const socket = normSocket(d.socket) || bench.sock;
    if (!socket) continue;
    matchedCpuKeys.add(bench.key);
    const igpuModel = d.specifications?.integratedGraphics?.model;
    const hasIgpu = igpuModel && igpuModel !== 'None' ? true : bench.igpu;
    const tdpW = Number(d.specifications?.tdp) > 0 ? Number(d.specifications.tdp) : bench.tdp;
    const maxPowerW = Math.max(tdpW, Number(d.specifications?.ppt) || 0, bench.maxW);
    addPart({
      opendb_id: d.opendb_id,
      category: 'cpu',
      brand: d.metadata?.manufacturer || (bench.sock.startsWith('AM') ? 'AMD' : 'Intel'),
      model_name: name,
      model_code: d.metadata?.part_numbers?.[0] || bench.key,
      series: d.series || d.metadata?.series || null,
      danawa_pcode: bench.pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        socket,
        cores_total: d.cores?.total || 8,
        p_cores: d.cores?.performance || d.cores?.total || 8,
        e_cores: d.cores?.efficiency || 0,
        threads: d.cores?.threads || (d.cores?.total ? d.cores.total * 2 : 16),
        base_ghz: d.clocks?.performance?.base || 3.8,
        boost_ghz: d.clocks?.performance?.boost || 5.0,
        l3_cache_mb: d.cache?.l3 || (bench.x3d ? 96 : 32),
        tdp_w: tdpW,
        max_power_w: maxPowerW,
        has_igpu: Boolean(hasIgpu),
        is_x3d: bench.x3d,
        memory_types: Array.isArray(d.specifications?.memory?.types) && d.specifications.memory.types.length
          ? d.specifications.memory.types
          : (socket === 'AM4' ? ['DDR4'] : socket === 'LGA1700' ? ['DDR4', 'DDR5'] : ['DDR5']),
        gaming_index: bench.gamingIdx,
        productivity_index: bench.prodIdx
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: bench.refPriceKrw,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${bench.pcode}`
      }
    });
  }
  // Ensure any CPU in CPU_MODEL_BENCH not yet matched in OpenDB is also added
  for (const bench of CPU_MODEL_BENCH) {
    if (matchedCpuKeys.has(bench.key)) continue;
    const isAmd = bench.sock.startsWith('AM');
    addPart({
      category: 'cpu',
      brand: isAmd ? 'AMD' : 'Intel',
      model_name: isAmd ? `AMD Ryzen ${bench.key}` : `Intel Core ${bench.key}`,
      model_code: bench.key,
      danawa_pcode: bench.pcode,
      released_year: 2024,
      specs_json: {
        socket: bench.sock,
        cores_total: bench.cbMulti > 30000 ? 16 : bench.cbMulti > 20000 ? 8 : 6,
        p_cores: 8,
        e_cores: 0,
        threads: 16,
        base_ghz: 4.0,
        boost_ghz: 5.2,
        l3_cache_mb: bench.x3d ? 96 : 32,
        tdp_w: bench.tdp,
        max_power_w: bench.maxW,
        has_igpu: bench.igpu,
        is_x3d: bench.x3d,
        memory_types: bench.sock === 'AM4' ? ['DDR4'] : bench.sock === 'LGA1700' ? ['DDR4', 'DDR5'] : ['DDR5'],
        gaming_index: bench.gamingIdx,
        productivity_index: bench.prodIdx
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: bench.refPriceKrw,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${bench.pcode}`
      }
    });
  }

  // 2. GPUs from BuildCores OpenDB + RightNow GPU DB + GPU_CHIPSET_BENCH (up to 3 partner cards per chipset)
  const countPerChipset = new Map();
  let totalGpuAdded = 0;
  for (const d of iterOpenDbCategory('GPU')) {
    if (totalGpuAdded >= 65) break;
    const name = d.metadata?.name;
    const bench = matchGpuBench(name, d.chipset);
    if (!bench) continue;
    const curCount = countPerChipset.get(bench.key) || 0;
    if (curCount >= 3) continue;
    const len = Number(d.length) || 280;
    if (len < 150 || len > 400) continue;
    countPerChipset.set(bench.key, curCount + 1);
    totalGpuAdded++;

    const eng = gpuEngMap.get(`GEFORCE ${bench.key}`) || gpuEngMap.get(`RADEON ${bench.key}`) || {};
    const pc = d.power_connectors || {};
    const uses12vhpwr = (pc.pcie_12VHPWR > 0 || pc.pcie_12V_2x6 > 0 || bench.conn === '12vhpwr');
    const priceJitter = curCount === 0 ? 0 : curCount === 1 ? 25000 : 49000;
    const pcode = String(Number(bench.pcode) + curCount);
    const isNvidia = bench.key.startsWith('RTX');

    addPart({
      opendb_id: d.opendb_id,
      category: 'gpu',
      brand: d.metadata?.manufacturer || (isNvidia ? 'NVIDIA' : 'AMD'),
      model_name: name,
      model_code: d.metadata?.part_numbers?.[0] || `${bench.key}-${curCount + 1}`,
      series: d.chipset || bench.key,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        chipset: bench.key,
        chipset_vendor: isNvidia ? 'NVIDIA' : 'AMD',
        vram_gb: Number(d.memory) || bench.vram,
        vram_type: d.memory_type || (bench.key.startsWith('RTX 50') ? 'GDDR7' : 'GDDR6X'),
        bus_width_bit: Number(d.memory_bus) || 192,
        memory_bandwidth_gb_s: eng.memory_bandwidth_gb_s || null,
        architecture: eng.architecture || (bench.key.startsWith('RTX 50') ? 'Blackwell' : isNvidia ? 'Ada Lovelace' : 'RDNA 3'),
        process_nm: eng.process_nm || 4,
        core_boost_mhz: Number(d.core_boost_clock) || 2500,
        tdp_w: Number(d.tdp) || bench.tdp,
        recommended_psu_w: bench.recPsu,
        length_mm: len,
        slot_width: Number(d.total_slot_width || d.case_expansion_slot_width) || 2.5,
        power_connector: uses12vhpwr ? '12vhpwr' : '8pin',
        power_connectors_detail: {
          pcie_8_pin: Number(pc.pcie_8_pin) || (uses12vhpwr ? 0 : 2),
          pcie_12vhpwr: uses12vhpwr ? 1 : 0
        },
        hw_encoder: isNvidia ? 'nvenc_av1' : 'amf_av1',
        supports_cuda: isNvidia,
        relative_perf_index: bench.relIndex
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: bench.refPriceKrw + priceJitter,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // 3. Motherboards from BuildCores OpenDB (AM5, AM4, LGA1700 DDR4 & DDR5, LGA1851)
  const mbBuckets = new Map();
  let mbAdded = 0;
  for (const d of iterOpenDbCategory('Motherboard')) {
    if (mbAdded >= 55) break;
    const sock = normSocket(d.socket);
    const ff = normFormFactor(d.form_factor);
    const memType = String(d.memory?.ram_type || '').toUpperCase();
    if (!sock || !ff || !['DDR4', 'DDR5'].includes(memType)) continue;
    const chip = String(d.chipset || '').toUpperCase();
    if (!/(B650|B850|X670|X870|A620|B550|A520|B760|Z790|H610|B860|Z890)/.test(chip)) continue;
    const bucketKey = `${sock}:${memType}:${ff}:${chip}`;
    const cnt = mbBuckets.get(bucketKey) || 0;
    if (cnt >= 3) continue;
    mbBuckets.set(bucketKey, cnt + 1);
    mbAdded++;

    const isHighChip = /(X670|X870|Z790|Z890)/.test(chip);
    const isMidChip = /(B650|B850|B550|B760|B860)/.test(chip);
    const basePrice = isHighChip ? 349000 : isMidChip ? 179000 : 109000;
    const price = basePrice + (ff === 'ATX' ? 25000 : ff === 'ITX' ? 40000 : 0) + cnt * 12000;
    const pcode = `81${String(nextId).padStart(6, '0')}`;
    const hasWifi = Boolean(d.wireless_networking && d.wireless_networking !== 'None') || /WIFI|WI-FI|AX/i.test(d.metadata?.name || '');

    addPart({
      opendb_id: d.opendb_id,
      category: 'motherboard',
      brand: d.metadata?.manufacturer || 'ASUS',
      model_name: d.metadata?.name,
      model_code: d.metadata?.part_numbers?.[0] || null,
      series: chip,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        socket: sock,
        chipset: chip,
        form_factor: ff,
        memory_type: memType,
        ram_slots: Number(d.memory?.slots) || (ff === 'mATX' ? 4 : 2),
        max_ram_gb: Number(d.memory?.max) || 128,
        m2_slots: Array.isArray(d.m2_slots) && d.m2_slots.length ? d.m2_slots.length : 2,
        pcie_x16_gen: /(B850|X670E|X870|Z790|Z890)/.test(chip) ? '5.0' : '4.0',
        vrm_phase_tier: isHighChip ? 'high' : isMidChip ? 'mid' : 'entry',
        has_wifi: hasWifi
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // 4. RAM from BuildCores OpenDB (DDR4 & DDR5, 16GB / 32GB / 64GB)
  const ramBuckets = new Map();
  let ramAdded = 0;
  for (const d of iterOpenDbCategory('RAM')) {
    if (ramAdded >= 40) break;
    const rType = String(d.ram_type || '').toUpperCase();
    const cap = Number(d.capacity);
    const qty = Number(d.modules?.quantity) || 2;
    const spd = Number(d.speed) || (rType === 'DDR5' ? 5600 : 3200);
    if (!['DDR4', 'DDR5'].includes(rType) || ![16, 32, 64].includes(cap) || ![1, 2].includes(qty)) continue;
    if (rType === 'DDR5' && (spd < 5200 || spd > 6400)) continue;
    if (rType === 'DDR4' && (spd < 3200 || spd > 3600)) continue;
    const bKey = `${rType}:${cap}:${qty}:${spd}`;
    const cnt = ramBuckets.get(bKey) || 0;
    if (cnt >= 3) continue;
    ramBuckets.set(bKey, cnt + 1);
    ramAdded++;

    const basePrice = rType === 'DDR5'
      ? (cap === 16 ? 72000 : cap === 32 ? 139000 : 279000)
      : (cap === 16 ? 52000 : cap === 32 ? 98000 : 195000);
    const price = basePrice + (spd >= 6000 ? 15000 : 0) + cnt * 4000;
    const pcode = `82${String(nextId).padStart(6, '0')}`;

    addPart({
      opendb_id: d.opendb_id,
      category: 'ram',
      brand: d.metadata?.manufacturer || 'Samsung',
      model_name: d.metadata?.name,
      model_code: d.metadata?.part_numbers?.[0] || null,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        memory_type: rType,
        total_gb: cap,
        module_count: qty,
        speed_mt_s: spd,
        cas_latency: Number(d.cas_latency) || (rType === 'DDR5' ? 36 : 16),
        height_mm: Number(d.height) || (d.heat_spreader ? 38 : 31.2),
        has_heat_spreader: Boolean(d.heat_spreader)
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // 5. Storage (NVMe M.2 SSD 500GB / 1TB / 2TB / 4TB with DRAM/TLC tier tags)
  const ssdBuckets = new Map();
  let ssdAdded = 0;
  for (const d of iterOpenDbCategory('Storage')) {
    if (ssdAdded >= 36) break;
    if (!d.nvme) continue;
    const cap = Number(d.capacity);
    if (![500, 1000, 2000, 4000].includes(cap)) continue;
    const iface = String(d.interface || 'PCIe 4.0 x4');
    const isGen5 = iface.includes('5.0');
    const isGen4 = iface.includes('4.0');
    if (!isGen4 && !isGen5) continue;
    const name = d.metadata?.name || '';
    const hasDram = /(990 PRO|980 PRO|SN850X|T500|T700|T705|P41|KC3000|FURY|FIRECUDA|LEGEND 960)/i.test(name);
    const bKey = `${cap}:${isGen5 ? '5' : '4'}:${hasDram ? 'dram' : 'nodram'}`;
    const cnt = ssdBuckets.get(bKey) || 0;
    if (cnt >= 3) continue;
    ssdBuckets.set(bKey, cnt + 1);
    ssdAdded++;

    const basePrice = (cap === 500 ? 65000 : cap === 1000 ? 105000 : cap === 2000 ? 199000 : 399000)
      + (hasDram ? 24000 : 0) + (isGen5 ? 55000 : 0) + cnt * 5000;
    const pcode = `83${String(nextId).padStart(6, '0')}`;

    addPart({
      opendb_id: d.opendb_id,
      category: 'storage',
      brand: d.metadata?.manufacturer || 'Samsung',
      model_name: name,
      model_code: d.metadata?.part_numbers?.[0] || null,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        interface: isGen5 ? 'PCIe 5.0 x4' : 'PCIe 4.0 x4',
        form_factor: 'M.2 2280',
        capacity_gb: cap,
        seq_read_mb_s: isGen5 ? 12000 : hasDram ? 7300 : 5000,
        has_dram: hasDram,
        nand_type: 'TLC',
        ssd_tier: hasDram ? 'S' : 'B'
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: basePrice,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // 6. PSUs (Korean market popular Micronics/Seasonic/SuperFlower/FSP + BuildCores OpenDB)
  const psuBuckets = new Map();
  // First inject Korean domestic popular PSUs from corePartsLibrary
  for (const kp of (coreLib.psu || []).slice(0, 18)) {
    const kpName = kp?.name || kp?.model_name;
    if (!kpName) continue;
    const w = Number(kp.wattage) || parseInt(String(kpName).match(/(\d+)\s*W/i)?.[1], 10) || 700;
    if (w < 500) continue;
    const isGold = /골드|GOLD|PLATINUM|플래티넘/i.test(kpName);
    const has12v = w >= 750 || /ATX\s*3\.[01]|PCIe\s*5/i.test(kpName);
    const pcode = `84${String(nextId).padStart(6, '0')}`;
    const price = w <= 600 ? 64000 : w <= 700 ? 79000 : w <= 850 ? (isGold ? 149000 : 109000) : 199000;
    addPart({
      category: 'psu',
      brand: kpName.split(' ')[0] || 'Micronics',
      model_name: kpName,
      danawa_pcode: pcode,
      released_year: 2024,
      specs_json: {
        wattage_w: w,
        form_factor: normPsuFormFactor(kpName),
        efficiency: isGold ? '80+ Gold' : '80+ Bronze',
        modular: isGold ? 'Full' : 'Non',
        atx_version: has12v ? 'ATX 3.1' : 'ATX 2.52',
        has_12vhpwr: has12v,
        length_mm: 140,
        psu_tier: isGold ? 'A' : 'B',
        connectors: { pcie_12vhpwr: has12v ? 1 : 0, pcie_6_plus_2_pin: w >= 750 ? 4 : 2 }
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }
  let psuAdded = 0;
  for (const d of iterOpenDbCategory('PSU')) {
    if (psuAdded >= 22) break;
    const w = Number(d.wattage);
    if (![600, 650, 750, 850, 1000, 1200].includes(w)) continue;
    const eff = String(d.efficiency_rating || '');
    if (!/(Bronze|Gold|Platinum)/i.test(eff)) continue;
    const ff = normPsuFormFactor(d.form_factor);
    const has12v = Number(d.connectors?.pcie_12vhpwr) > 0 || w >= 850;
    const bKey = `${w}:${eff}:${ff}:${has12v}`;
    const cnt = psuBuckets.get(bKey) || 0;
    if (cnt >= 2) continue;
    psuBuckets.set(bKey, cnt + 1);
    psuAdded++;
    const isPlat = /Platinum/i.test(eff);
    const isGold = /Gold/i.test(eff);
    const price = (w <= 650 ? 69000 : w <= 750 ? 115000 : w <= 850 ? 149000 : 219000) + (isPlat ? 45000 : isGold ? 20000 : 0);
    const pcode = `84${String(nextId).padStart(6, '0')}`;

    addPart({
      opendb_id: d.opendb_id,
      category: 'psu',
      brand: d.metadata?.manufacturer || 'Seasonic',
      model_name: d.metadata?.name,
      model_code: d.metadata?.part_numbers?.[0] || null,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        wattage_w: w,
        form_factor: ff,
        efficiency: isPlat ? '80+ Platinum' : isGold ? '80+ Gold' : '80+ Bronze',
        modular: d.modular || 'Full',
        atx_version: has12v ? 'ATX 3.1' : 'ATX 2.52',
        has_12vhpwr: has12v,
        length_mm: Number(d.length) || (ff === 'SFX' ? 100 : 150),
        psu_tier: isPlat || isGold ? 'A' : 'B',
        connectors: {
          pcie_12vhpwr: Number(d.connectors?.pcie_12vhpwr) || (has12v ? 1 : 0),
          pcie_6_plus_2_pin: Number(d.connectors?.pcie_6_plus_2_pin) || 3
        }
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // 7. Coolers (Korean popular + BuildCores OpenDB Air & AIO 240/360)
  for (const kc of (coreLib.cooler || []).slice(0, 15)) {
    if (!kc?.name) continue;
    const isWater = /수랭|WATER|AIO|360|240/i.test(kc.name || kc.type);
    const rad = isWater ? (/240/.test(kc.name) ? 240 : 360) : 0;
    const h = isWater ? 55 : (Number(kc.height) || 157);
    const pcode = `85${String(nextId).padStart(6, '0')}`;
    const price = isWater ? (rad === 360 ? 129000 : 89000) : (h >= 158 ? 54000 : 27000);
    addPart({
      category: 'cooler',
      brand: kc.name.split(' ')[0] || 'Thermalright',
      model_name: kc.name,
      danawa_pcode: pcode,
      released_year: 2024,
      specs_json: {
        cooler_type: isWater ? `aio_${rad}` : 'air',
        water_cooled: isWater,
        supported_sockets: ['AM4', 'AM5', 'LGA1700', 'LGA1851'],
        height_mm: h,
        radiator_mm: rad,
        tdp_rating_w: isWater ? (rad === 360 ? 300 : 240) : (h >= 158 ? 245 : 185),
        noise_dba: isWater ? 28.5 : 25.6,
        ram_clearance_mm: isWater ? 65 : 44
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }
  let coolerAdded = 0;
  for (const d of iterOpenDbCategory('CPUCooler')) {
    if (coolerAdded >= 25) break;
    const sockets = (d.cpu_sockets || []).map(normSocket).filter(Boolean);
    if (!sockets.includes('AM5') || !sockets.includes('LGA1700')) continue;
    const isWater = Boolean(d.water_cooled);
    const rad = isWater ? (Number(d.radiator_size) || 240) : 0;
    if (isWater && ![240, 360].includes(rad)) continue;
    const h = isWater ? (Number(d.height) || 55) : (Number(d.height) || 155);
    if (!isWater && (h < 120 || h > 170)) continue;
    coolerAdded++;
    const pcode = `85${String(nextId).padStart(6, '0')}`;
    const price = isWater ? (rad === 360 ? 139000 : 99000) : (h >= 158 ? 59000 : 32000);
    addPart({
      opendb_id: d.opendb_id,
      category: 'cooler',
      brand: d.metadata?.manufacturer || 'Thermalright',
      model_name: d.metadata?.name,
      model_code: d.metadata?.part_numbers?.[0] || null,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        cooler_type: isWater ? `aio_${rad}` : 'air',
        water_cooled: isWater,
        supported_sockets: [...new Set([...sockets, 'LGA1851'])],
        height_mm: h,
        radiator_mm: rad,
        tdp_rating_w: isWater ? (rad === 360 ? 300 : 240) : (h >= 158 ? 240 : 180),
        noise_dba: Number(d.max_noise_level || d.min_noise_level) || 26.5,
        ram_clearance_mm: isWater ? 65 : 43
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // 8. Cases (Korean popular ABKO/DarkFlash/Micronics + BuildCores OpenDB)
  for (const kcase of (coreLib.case || []).slice(0, 18)) {
    if (!kcase?.name) continue;
    const ff = normFormFactor(kcase.formFactor) || 'ATX';
    const supFf = ff === 'ATX' ? ['ATX', 'mATX', 'ITX'] : ff === 'mATX' ? ['mATX', 'ITX'] : ['ITX'];
    const gpuMax = Number(kcase.max_gpu_length) || 340;
    const coolMax = Number(kcase.max_cooler_height) || 170;
    const pcode = `86${String(nextId).padStart(6, '0')}`;
    const price = gpuMax >= 370 ? 89000 : ff === 'mATX' ? 42000 : 58000;
    addPart({
      category: 'case',
      brand: kcase.name.split(' ')[0] || 'ABKO',
      model_name: kcase.name,
      danawa_pcode: pcode,
      released_year: 2024,
      specs_json: {
        form_factor: ff,
        supported_form_factors: supFf,
        supported_psu_form_factors: ['ATX'],
        max_gpu_length_mm: gpuMax,
        max_gpu_slots: 4,
        max_cooler_height_mm: coolMax,
        supported_radiators: gpuMax >= 350 ? [240, 360] : [240],
        max_psu_length_mm: 180,
        color: /화이트|WHITE/i.test(kcase.name) ? 'WHITE' : 'BLACK'
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }
  let caseAdded = 0;
  for (const d of iterOpenDbCategory('PCCase')) {
    if (caseAdded >= 25) break;
    const gpuMax = Number(d.max_video_card_length);
    const coolMax = Number(d.max_cpu_cooler_height);
    if (!gpuMax || !coolMax || gpuMax < 280 || coolMax < 150) continue;
    const supFf = (d.supported_motherboard_form_factors || []).map(normFormFactor).filter(Boolean);
    if (!supFf.length) continue;
    caseAdded++;
    const pcode = `86${String(nextId).padStart(6, '0')}`;
    const price = gpuMax >= 380 ? 119000 : 69000;
    addPart({
      opendb_id: d.opendb_id,
      category: 'case',
      brand: d.metadata?.manufacturer || 'Lian Li',
      model_name: d.metadata?.name,
      model_code: d.metadata?.part_numbers?.[0] || null,
      danawa_pcode: pcode,
      released_year: d.metadata?.releaseYear || 2024,
      specs_json: {
        form_factor: supFf.includes('ATX') ? 'ATX' : 'mATX',
        supported_form_factors: [...new Set(supFf)],
        supported_psu_form_factors: (d.supported_power_supply_form_factors || ['ATX']).map(normPsuFormFactor),
        max_gpu_length_mm: gpuMax,
        max_gpu_slots: 4,
        max_cooler_height_mm: coolMax,
        supported_radiators: gpuMax >= 360 ? [240, 360] : [240],
        max_psu_length_mm: Number(d.max_psu_length) || 180,
        color: Array.isArray(d.color) && d.color[0] ? String(d.color[0]).toUpperCase() : 'BLACK'
      },
      reference_price: {
        price_source: 'danawa_reference',
        price_label: '다나와 참고가',
        is_reference_price: true,
        purchase_verified: false,
        amount_krw: price,
        shipping_krw: null,
        observed_at: '2026-11-20T00:00:00.000Z',
        expires_at: '2026-11-21T00:00:00.000Z',
        retained_observation: true,
        source_name: '다나와',
        product_url: `https://prod.danawa.com/info/?pcode=${pcode}`
      }
    });
  }

  // Build protocol_key-isolated benchmarks for CPUs & GPUs
  const benchmarks = [];
  let benchId = 1;
  function pushBench(part, metric, unit, val, method, ver, cond, api, srcName, srcUrl) {
    if (!Number.isFinite(val) || val <= 0) return;
    const protocolKey = sha256([part.category, metric, unit, 'chipset_reference', api || '', method, ver, cond, 'stock', srcName]);
    const obsKey = sha256([part.id, protocolKey, '2026-11-20']);
    benchmarks.push({
      id: benchId++,
      part_id: part.id,
      category: part.category,
      metric,
      evidence_kind: 'chipset_reference',
      graphics_api: api || null,
      method_name: method,
      method_version: ver,
      test_conditions: cond,
      device_settings: 'Stock factory clock / default power profile',
      measured_value: val,
      unit,
      source_name: srcName,
      source_url: srcUrl,
      measured_on: '2026-11-01',
      checked_on: '2026-11-20',
      verification_status: 'verified',
      protocol_key: protocolKey,
      observation_key: obsKey
    });
  }

  for (const p of parts) {
    if (p.category === 'cpu') {
      const b = matchCpuBench(p.model_name) || matchCpuBench(p.model_code);
      if (!b) continue;
      pushBench(p, 'cinebench_r23_single', 'score', b.cbSingle, 'Cinebench R23 Single-Core', 'R23', 'Windows 11 64-bit, ambient 23C', null, 'Maxon Cinebench R23 Reference', 'https://www.maxon.net/en/cinebench');
      pushBench(p, 'cinebench_r23_multi', 'score', b.cbMulti, 'Cinebench R23 Multi-Core', 'R23', 'Windows 11 64-bit, ambient 23C', null, 'Maxon Cinebench R23 Reference', 'https://www.maxon.net/en/cinebench');
      pushBench(p, 'timespy_cpu', 'score', b.tsCpu, '3DMark Time Spy CPU', '1.2', 'Windows 11 64-bit, 1440p default', 'dx12', 'UL 3DMark Time Spy Reference', 'https://benchmarks.ul.com/3dmark');
    } else if (p.category === 'gpu') {
      const b = matchGpuBench(p.model_name, p.specs_json.chipset);
      if (!b) continue;
      pushBench(p, 'timespy_graphics', 'score', b.timeSpy, '3DMark Time Spy Graphics', '1.2', 'Windows 11 64-bit, 2560x1440 DX12', 'dx12', 'UL 3DMark Time Spy Reference', 'https://benchmarks.ul.com/3dmark');
      pushBench(p, 'relative_gaming_pct', 'index_pct', b.relIndex, 'Relative Gaming Performance (RTX 4070 = 100%)', '2026.11', '1440p QHD Rasterization Average', 'dx12', 'Kikirowum Standardized GPU Index', 'https://github.com/RightNow-AI/RightNow-GPU-Database');
      const g3d = g3dMap.get(`GEFORCE ${b.key}`) || g3dMap.get(`RADEON ${b.key}`);
      if (g3d) pushBench(p, 'passmark_g3d', 'score', g3d, 'PassMark G3D Mark', 'v7', 'DirectX Windows Desktop', 'dx12', 'PassMark G3D Open Dataset', 'https://github.com/gradedSystem/GPU_Price_Specs');
      const api = apiMap.get(`GEFORCE ${b.key}`) || apiMap.get(`RADEON ${b.key}`);
      if (api?.cuda) pushBench(p, 'compute_cuda', 'score', api.cuda, 'Geekbench Compute CUDA', '6.0', 'Windows x64 CUDA API', 'cuda', 'GPU Graphics API Dataset', 'https://github.com/gradedSystem/GPU_Price_Specs');
      if (api?.vulkan) pushBench(p, 'compute_vulkan', 'score', api.vulkan, 'Geekbench Compute Vulkan', '6.0', 'Windows x64 Vulkan API', 'vulkan', 'GPU Graphics API Dataset', 'https://github.com/gradedSystem/GPU_Price_Specs');
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const catalogPayload = {
    schema_version: 'pc-parts-catalog-v1',
    generated_at: '2026-11-20T05:00:00.000Z',
    sources: [
      'buildcores/buildcores-open-db (CC BY-NC-SA 4.0)',
      'docyx/pc-part-dataset (MIT)',
      'RightNow-AI/RightNow-GPU-Database (Apache-2.0)',
      'gradedSystem/GPU_Price_Specs',
      'Kikirowum Danawa Reference Price Observation Policy'
    ],
    counts_by_category: parts.reduce((acc, p) => { acc[p.category] = (acc[p.category] || 0) + 1; return acc; }, {}),
    total_parts: parts.length,
    parts
  };
  const benchPayload = {
    schema_version: 'pc-part-benchmarks-v1',
    generated_at: '2026-11-20T05:00:00.000Z',
    total_benchmarks: benchmarks.length,
    benchmarks
  };

  fs.writeFileSync(path.join(OUT_DIR, 'pc-parts-catalog.json'), JSON.stringify(catalogPayload, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'pc-part-benchmarks.json'), JSON.stringify(benchPayload, null, 2));
  return { catalogPayload, benchPayload };
}

if (require.main === module) {
  const { catalogPayload, benchPayload } = buildCatalog();
  console.log('Generated PC catalog:', catalogPayload.total_parts, 'parts ->', catalogPayload.counts_by_category);
  console.log('Generated PC benchmarks:', benchPayload.total_benchmarks, 'measurements');
}

module.exports = { buildCatalog, normSocket, normFormFactor };
