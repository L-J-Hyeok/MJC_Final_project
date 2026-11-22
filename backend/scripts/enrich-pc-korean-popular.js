'use strict';

/**
 * Curated Korean mainstream/mid-high PC parts enricher.
 * Fetches real Danawa reference prices, pcodes, and product images via danawa-cli
 * and appends only verified Danawa-matched items (never fabricates prices).
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const CATALOG_PATH = path.resolve(__dirname, '../data/pc/pc-parts-catalog.json');
const DANAWA_BIN = path.resolve(__dirname, '../node_modules/danawa-cli/bin/danawa.mjs');

const DISQUALIFY_RX = /중고|리퍼|렌탈|대여|지지대|브라켓|스티커|데칼|커버|매트|장패드|멀티탭|케이블단품|박스만|공박스|수리|노트북용|SODIMM|SO-DIMM|서버용|ECC|외장하드|외장SSD/i;

const CANDIDATES = [
  // === GPUs (Korean best-selling mid/high range) ===
  {
    category: 'gpu', brand: 'MSI', model_name: 'MSI 지포스 RTX 4060 벤투스 2X 블랙 OC D6 8GB',
    search: 'MSI RTX 4060 벤투스 2X 8GB', mustInclude: ['4060'], rejectRx: /\bti\b/i, minPrice: 350000, maxPrice: 700000,
    specs_json: { chipset: 'RTX 4060', vram_gb: 8, tdp_w: 115, recommended_psu_w: 550, length_mm: 199, slot_width: 2.0, power_connector: '8pin', supports_cuda: true, relative_perf_index: 72 }
  },
  {
    category: 'gpu', brand: '이엠텍', model_name: '이엠텍 지포스 RTX 4060 STORM X Dual OC D6 8GB',
    search: '이엠텍 RTX 4060 STORM 8GB', mustInclude: ['4060'], rejectRx: /\bti\b/i, minPrice: 350000, maxPrice: 700000,
    specs_json: { chipset: 'RTX 4060', vram_gb: 8, tdp_w: 115, recommended_psu_w: 550, length_mm: 250, slot_width: 2.0, power_connector: '8pin', supports_cuda: true, relative_perf_index: 72 }
  },
  {
    category: 'gpu', brand: 'GIGABYTE', model_name: 'GIGABYTE 지포스 RTX 4060 Ti EAGLE OC D6 8GB',
    search: 'GIGABYTE RTX 4060 Ti EAGLE 8GB', mustInclude: ['4060', 'ti'], rejectRx: /16gb/i, minPrice: 480000, maxPrice: 900000,
    specs_json: { chipset: 'RTX 4060 Ti', vram_gb: 8, tdp_w: 160, recommended_psu_w: 600, length_mm: 272, slot_width: 2.1, power_connector: '8pin', supports_cuda: true, relative_perf_index: 88 }
  },
  {
    category: 'gpu', brand: 'MSI', model_name: 'MSI 지포스 RTX 4070 SUPER 벤투스 2X OC D6X 12GB',
    search: 'MSI RTX 4070 SUPER 벤투스 12GB', mustInclude: ['4070', 'super'], rejectRx: /\bti\b/i, minPrice: 750000, maxPrice: 1350000,
    specs_json: { chipset: 'RTX 4070 SUPER', vram_gb: 12, tdp_w: 220, recommended_psu_w: 650, length_mm: 242, slot_width: 2.2, power_connector: '12vhpwr', supports_cuda: true, relative_perf_index: 122 }
  },
  {
    category: 'gpu', brand: 'ZOTAC', model_name: 'ZOTAC GAMING 지포스 RTX 4070 SUPER TWIN Edge OC D6X 12GB',
    search: 'ZOTAC RTX 4070 SUPER TWIN Edge 12GB', mustInclude: ['4070', 'super'], rejectRx: /\bti\b/i, minPrice: 750000, maxPrice: 1350000,
    specs_json: { chipset: 'RTX 4070 SUPER', vram_gb: 12, tdp_w: 220, recommended_psu_w: 650, length_mm: 234, slot_width: 2.0, power_connector: '12vhpwr', supports_cuda: true, relative_perf_index: 122 }
  },
  {
    category: 'gpu', brand: 'MSI', model_name: 'MSI 지포스 RTX 5060 Ti 벤투스 2X OC 플러스 D7 16GB',
    search: 'MSI RTX 5060 Ti 벤투스 16GB', mustInclude: ['5060', 'ti', '16gb'], rejectRx: null, minPrice: 600000, maxPrice: 1200000,
    specs_json: { chipset: 'RTX 5060 Ti', vram_gb: 16, tdp_w: 180, recommended_psu_w: 600, length_mm: 227, slot_width: 2.0, power_connector: '8pin', supports_cuda: true, relative_perf_index: 106 }
  },
  {
    category: 'gpu', brand: 'GIGABYTE', model_name: 'GIGABYTE 지포스 RTX 5060 Ti EAGLE OC D7 16GB',
    search: 'GIGABYTE RTX 5060 Ti EAGLE 16GB', mustInclude: ['5060', 'ti', '16gb'], rejectRx: null, minPrice: 600000, maxPrice: 1200000,
    specs_json: { chipset: 'RTX 5060 Ti', vram_gb: 16, tdp_w: 180, recommended_psu_w: 600, length_mm: 215, slot_width: 2.0, power_connector: '8pin', supports_cuda: true, relative_perf_index: 106 }
  },
  {
    category: 'gpu', brand: 'MSI', model_name: 'MSI 지포스 RTX 5060 벤투스 2X OC D7 8GB',
    search: 'MSI RTX 5060 벤투스 2X 8GB', mustInclude: ['5060'], rejectRx: /\bti\b/i, minPrice: 400000, maxPrice: 800000,
    specs_json: { chipset: 'RTX 5060', vram_gb: 8, tdp_w: 145, recommended_psu_w: 550, length_mm: 197, slot_width: 2.0, power_connector: '8pin', supports_cuda: true, relative_perf_index: 88 }
  },
  {
    category: 'gpu', brand: 'SAPPHIRE', model_name: 'SAPPHIRE 라데온 RX 7800 XT PULSE D6 16GB',
    search: 'SAPPHIRE RX 7800 XT PULSE 16GB', mustInclude: ['7800', 'xt'], rejectRx: null, minPrice: 600000, maxPrice: 1150000,
    specs_json: { chipset: 'RX 7800 XT', vram_gb: 16, tdp_w: 263, recommended_psu_w: 700, length_mm: 280, slot_width: 2.5, power_connector: '8pin', supports_cuda: false, relative_perf_index: 112 }
  },
  {
    category: 'gpu', brand: 'SAPPHIRE', model_name: 'SAPPHIRE 라데온 RX 9070 PULSE D6 16GB',
    search: 'SAPPHIRE RX 9070 PULSE 16GB', mustInclude: ['9070'], rejectRx: /\bxt\b/i, minPrice: 800000, maxPrice: 1500000,
    specs_json: { chipset: 'RX 9070', vram_gb: 16, tdp_w: 220, recommended_psu_w: 650, length_mm: 280, slot_width: 2.5, power_connector: '8pin', supports_cuda: false, relative_perf_index: 132 }
  },
  {
    category: 'gpu', brand: '이엠텍', model_name: '이엠텍 지포스 RTX 5070 MIRACLE WHITE D7 12GB',
    search: '이엠텍 RTX 5070 MIRACLE 12GB', mustInclude: ['5070'], rejectRx: /\bti\b/i, minPrice: 800000, maxPrice: 1500000,
    specs_json: { chipset: 'RTX 5070', vram_gb: 12, tdp_w: 250, recommended_psu_w: 650, length_mm: 292, slot_width: 2.5, power_connector: '12vhpwr', supports_cuda: true, relative_perf_index: 130 }
  },

  // === SSDs (Korean best-selling 1TB / 2TB NVMe) ===
  {
    category: 'storage', brand: 'Western Digital', model_name: 'Western Digital WD BLACK SN850X M.2 NVMe (1TB)',
    search: 'WD BLACK SN850X 1TB', mustInclude: ['sn850x', '1tb'], rejectRx: /히트싱크|heatsink/i, minPrice: 100000, maxPrice: 350000,
    specs_json: { capacity_gb: 1000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: true, seq_read_mb_s: 7300 }
  },
  {
    category: 'storage', brand: 'Western Digital', model_name: 'Western Digital WD BLACK SN850X M.2 NVMe (2TB)',
    search: 'WD BLACK SN850X 2TB', mustInclude: ['sn850x', '2tb'], rejectRx: /히트싱크|heatsink/i, minPrice: 180000, maxPrice: 600000,
    specs_json: { capacity_gb: 2000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: true, seq_read_mb_s: 7300 }
  },
  {
    category: 'storage', brand: 'Western Digital', model_name: 'Western Digital WD BLUE SN580 M.2 NVMe (1TB)',
    search: 'WD BLUE SN580 1TB', mustInclude: ['sn580', '1tb'], rejectRx: null, minPrice: 70000, maxPrice: 250000,
    specs_json: { capacity_gb: 1000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: false, seq_read_mb_s: 4150 }
  },
  {
    category: 'storage', brand: 'SK하이닉스', model_name: 'SK하이닉스 Platinum P41 M.2 NVMe (1TB)',
    search: 'SK하이닉스 Platinum P41 1TB', mustInclude: ['p41', '1tb'], rejectRx: null, minPrice: 100000, maxPrice: 350000,
    specs_json: { capacity_gb: 1000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: true, seq_read_mb_s: 7000 }
  },
  {
    category: 'storage', brand: 'SK하이닉스', model_name: 'SK하이닉스 Platinum P41 M.2 NVMe (2TB)',
    search: 'SK하이닉스 Platinum P41 2TB', mustInclude: ['p41', '2tb'], rejectRx: null, minPrice: 180000, maxPrice: 600000,
    specs_json: { capacity_gb: 2000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: true, seq_read_mb_s: 7000 }
  },
  {
    category: 'storage', brand: '삼성전자', model_name: '삼성전자 990 PRO M.2 NVMe (1TB)',
    search: '삼성전자 990 PRO 1TB', mustInclude: ['990', 'pro', '1tb'], rejectRx: /히트싱크|heatsink/i, minPrice: 110000, maxPrice: 360000,
    specs_json: { capacity_gb: 1000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: true, seq_read_mb_s: 7450 }
  },
  {
    category: 'storage', brand: '마이크론', model_name: '마이크론 Crucial P3 Plus M.2 NVMe (1TB)',
    search: '마이크론 Crucial P3 Plus 1TB', mustInclude: ['p3', '1tb'], rejectRx: null, minPrice: 70000, maxPrice: 250000,
    specs_json: { capacity_gb: 1000, interface: 'PCIe 4.0 x4', form_factor: 'M.2-2280', has_dram: false, seq_read_mb_s: 5000 }
  },

  // === RAM (Korean best-selling Dual-Channel 2x16GB & 2x8GB) ===
  {
    category: 'ram', brand: 'ESSENCORE', model_name: 'ESSENCORE KLEVV DDR5-5600 CL46 패키지 (32GB(16Gx2))',
    search: 'ESSENCORE KLEVV DDR5-5600 32GB 16Gx2', mustInclude: ['ddr5', '32gb'], rejectRx: null, minPrice: 100000, maxPrice: 550000,
    specs_json: { memory_type: 'DDR5', speed_mt: 5600, total_gb: 32, module_count: 2, height_mm: 32 }
  },
  {
    category: 'ram', brand: 'TeamGroup', model_name: 'TeamGroup DDR5-5600 CL46 Elite 패키지 (32GB(16Gx2))',
    search: 'TeamGroup DDR5-5600 Elite 32GB', mustInclude: ['ddr5', '32gb'], rejectRx: null, minPrice: 100000, maxPrice: 550000,
    specs_json: { memory_type: 'DDR5', speed_mt: 5600, total_gb: 32, module_count: 2, height_mm: 32 }
  },
  {
    category: 'ram', brand: 'G.SKILL', model_name: 'G.SKILL DDR5-6000 CL30 RIPJAWS S5 J 블랙 패키지 (32GB(16Gx2))',
    search: 'G.SKILL DDR5-6000 RIPJAWS 32GB', mustInclude: ['ddr5', '32gb'], rejectRx: null, minPrice: 120000, maxPrice: 600000,
    specs_json: { memory_type: 'DDR5', speed_mt: 6000, total_gb: 32, module_count: 2, height_mm: 33 }
  },
  {
    category: 'ram', brand: 'CORSAIR', model_name: 'CORSAIR DDR5-6000 CL30 VENGEANCE 패키지 (32GB(16Gx2))',
    search: 'CORSAIR DDR5-6000 VENGEANCE 32GB', mustInclude: ['ddr5', '32gb'], rejectRx: null, minPrice: 120000, maxPrice: 650000,
    specs_json: { memory_type: 'DDR5', speed_mt: 6000, total_gb: 32, module_count: 2, height_mm: 35 }
  },
  {
    category: 'ram', brand: 'ESSENCORE', model_name: 'ESSENCORE KLEVV DDR4-3200 CL22 패키지 (16GB(8Gx2))',
    search: 'ESSENCORE KLEVV DDR4-3200 16GB', mustInclude: ['ddr4', '16gb'], rejectRx: null, minPrice: 40000, maxPrice: 220000,
    specs_json: { memory_type: 'DDR4', speed_mt: 3200, total_gb: 16, module_count: 2, height_mm: 31 }
  },
  {
    category: 'ram', brand: 'TeamGroup', model_name: 'TeamGroup T-Force DDR4-3200 CL16 Vulcan Z 패키지 (32GB(16Gx2))',
    search: 'TeamGroup DDR4-3200 32GB 16Gx2', mustInclude: ['ddr4', '32gb'], rejectRx: null, minPrice: 80000, maxPrice: 400000,
    specs_json: { memory_type: 'DDR4', speed_mt: 3200, total_gb: 32, module_count: 2, height_mm: 32 }
  },

  // === PSUs (Korean best-selling 600W~850W ATX 3.1) ===
  {
    category: 'psu', brand: '마이크로닉스', model_name: '마이크로닉스 Classic II 750W 80PLUS골드 풀모듈러 ATX3.1',
    search: '마이크로닉스 Classic II 750W 골드 ATX3.1', mustInclude: ['750w'], rejectRx: null, minPrice: 95000, maxPrice: 220000,
    specs_json: { wattage_w: 750, efficiency: '80+ Gold', form_factor: 'ATX', length_mm: 140, has_12vhpwr: true, psu_tier: 'A' }
  },
  {
    category: 'psu', brand: '마이크로닉스', model_name: '마이크로닉스 Classic II 850W 80PLUS골드 풀모듈러 ATX3.1',
    search: '마이크로닉스 Classic II 850W 골드 ATX3.1', mustInclude: ['850w'], rejectRx: null, minPrice: 110000, maxPrice: 260000,
    specs_json: { wattage_w: 850, efficiency: '80+ Gold', form_factor: 'ATX', length_mm: 140, has_12vhpwr: true, psu_tier: 'A' }
  },
  {
    category: 'psu', brand: 'FSP', model_name: 'FSP VITA GM 850W 80PLUS골드 풀모듈러 ATX3.1',
    search: 'FSP VITA GM 850W', mustInclude: ['850w'], rejectRx: null, minPrice: 110000, maxPrice: 260000,
    specs_json: { wattage_w: 850, efficiency: '80+ Gold', form_factor: 'ATX', length_mm: 140, has_12vhpwr: true, psu_tier: 'A' }
  },
  {
    category: 'psu', brand: '시소닉', model_name: '시소닉 NEW FOCUS V4 GX-750 GOLD 풀모듈러 ATX3.1',
    search: '시소닉 FOCUS GX-750 ATX3.1', mustInclude: ['750'], rejectRx: null, minPrice: 130000, maxPrice: 280000,
    specs_json: { wattage_w: 750, efficiency: '80+ Gold', form_factor: 'ATX', length_mm: 140, has_12vhpwr: true, psu_tier: 'A' }
  },
  {
    category: 'psu', brand: '잘만', model_name: '잘만 MegaMax 600W 80PLUS스탠다드',
    search: '잘만 MegaMax 600W', mustInclude: ['600w'], rejectRx: null, minPrice: 40000, maxPrice: 95000,
    specs_json: { wattage_w: 600, efficiency: '80+ Standard', form_factor: 'ATX', length_mm: 140, has_12vhpwr: false, psu_tier: 'B' }
  },

  // === Coolers (Korean best-selling Air Dual-Tower & AIO) ===
  {
    category: 'cooler', brand: 'Thermalright', model_name: 'Thermalright Peerless Assassin 120 SE',
    search: 'Thermalright Peerless Assassin 120 SE', mustInclude: ['120', 'se'], rejectRx: null, minPrice: 35000, maxPrice: 90000,
    specs_json: { water_cooled: false, height_mm: 155, ram_clearance_mm: 42, tdp_rating_w: 245, noise_dba: 25.6, supported_sockets: ['AM4', 'AM5', 'LGA1700', 'LGA1851'] }
  },
  {
    category: 'cooler', brand: 'Thermalright', model_name: 'Thermalright Phantom Spirit 120 SE',
    search: 'Thermalright Phantom Spirit 120 SE', mustInclude: ['120', 'se'], rejectRx: null, minPrice: 40000, maxPrice: 100000,
    specs_json: { water_cooled: false, height_mm: 154, ram_clearance_mm: 42, tdp_rating_w: 260, noise_dba: 25.6, supported_sockets: ['AM4', 'AM5', 'LGA1700', 'LGA1851'] }
  },
  {
    category: 'cooler', brand: 'DeepCool', model_name: 'DEEPCOOL AG400',
    search: 'DEEPCOOL AG400', mustInclude: ['ag400'], rejectRx: null, minPrice: 18000, maxPrice: 55000,
    specs_json: { water_cooled: false, height_mm: 150, ram_clearance_mm: 45, tdp_rating_w: 220, noise_dba: 29.0, supported_sockets: ['AM4', 'AM5', 'LGA1700', 'LGA1851'] }
  },
  {
    category: 'cooler', brand: 'DeepCool', model_name: 'DEEPCOOL AK620',
    search: 'DEEPCOOL AK620', mustInclude: ['ak620'], rejectRx: null, minPrice: 55000, maxPrice: 140000,
    specs_json: { water_cooled: false, height_mm: 160, ram_clearance_mm: 43, tdp_rating_w: 260, noise_dba: 28.0, supported_sockets: ['AM4', 'AM5', 'LGA1700', 'LGA1851'] }
  },
  {
    category: 'cooler', brand: 'NZXT', model_name: 'NZXT KRAKEN 360',
    search: 'NZXT KRAKEN 360', mustInclude: ['kraken', '360'], rejectRx: null, minPrice: 160000, maxPrice: 420000,
    specs_json: { water_cooled: true, radiator_mm: 360, height_mm: 56, ram_clearance_mm: 55, tdp_rating_w: 320, noise_dba: 27.5, supported_sockets: ['AM4', 'AM5', 'LGA1700', 'LGA1851'] }
  },

  // === Cases (Korean best-selling Mid-Tower / Panoramic / Quiet) ===
  {
    category: 'case', brand: 'darkFlash', model_name: 'darkFlash DS900 ARGB 강화유리 (블랙)',
    search: 'darkFlash DS900 ARGB', mustInclude: ['ds900'], rejectRx: null, minPrice: 40000, maxPrice: 110000,
    specs_json: { color: 'BLACK', supported_form_factors: ['ATX', 'mATX', 'ITX'], supported_psu_form_factors: ['ATX'], supported_radiators: [240, 280, 360], max_gpu_length_mm: 425, max_gpu_slots: 4, max_cooler_height_mm: 170, max_psu_length_mm: 200 }
  },
  {
    category: 'case', brand: '3RSYS', model_name: '3RSYS L600 Quiet (블랙)',
    search: '3RSYS L600 Quiet', mustInclude: ['l600'], rejectRx: null, minPrice: 55000, maxPrice: 130000,
    specs_json: { color: 'BLACK', supported_form_factors: ['ATX', 'mATX', 'ITX'], supported_psu_form_factors: ['ATX'], supported_radiators: [240, 280, 360], max_gpu_length_mm: 380, max_gpu_slots: 4, max_cooler_height_mm: 165, max_psu_length_mm: 200 }
  },
  {
    category: 'case', brand: '잘만', model_name: '잘만 P30 (블랙)',
    search: '잘만 P30 케이스', mustInclude: ['p30'], rejectRx: null, minPrice: 60000, maxPrice: 140000,
    specs_json: { color: 'BLACK', supported_form_factors: ['mATX', 'ITX'], supported_psu_form_factors: ['ATX'], supported_radiators: [240, 280, 360], max_gpu_length_mm: 420, max_gpu_slots: 4, max_cooler_height_mm: 173, max_psu_length_mm: 200 }
  },
  {
    category: 'case', brand: 'NZXT', model_name: 'NZXT H6 Flow (화이트)',
    search: 'NZXT H6 Flow 화이트', mustInclude: ['h6'], rejectRx: null, minPrice: 110000, maxPrice: 240000,
    specs_json: { color: 'WHITE', supported_form_factors: ['ATX', 'mATX', 'ITX'], supported_psu_form_factors: ['ATX'], supported_radiators: [240, 280, 360], max_gpu_length_mm: 365, max_gpu_slots: 4, max_cooler_height_mm: 163, max_psu_length_mm: 200 }
  }
];

function makeCanonicalKey(category, brand, modelName) {
  return `${category}:${brand}:${modelName}`
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 150);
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

async function main() {
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const parts = raw.parts || [];
  let maxId = Math.max(0, ...parts.map(p => Number(p.id) || 0));
  const existingKeys = new Set(parts.map(p => p.canonical_key));
  const existingPcodes = new Set(parts.filter(p => p.danawa_pcode).map(p => String(p.danawa_pcode)));

  let added = 0;
  for (const cand of CANDIDATES) {
    const canonicalKey = makeCanonicalKey(cand.category, cand.brand, cand.model_name);
    if (existingKeys.has(canonicalKey)) continue;

    const items = await searchDanawa(cand.search);
    const best = items.find(it => {
      if (!it || !it.productCode) return false;
      const pcode = String(it.productCode);
      if (existingPcodes.has(pcode)) return false;
      const price = Number(it.minPrice);
      if (!Number.isFinite(price) || price < cand.minPrice || price > cand.maxPrice) return false;
      const title = String(it.productName || '').replace(/<[^>]+>/g, '').toLowerCase();
      if (DISQUALIFY_RX.test(title)) return false;
      if (cand.rejectRx && cand.rejectRx.test(title)) return false;
      const compact = title.replace(/[\s\-_]/g, '');
      return cand.mustInclude.every(tok => compact.includes(tok.toLowerCase().replace(/[\s\-_]/g, '')));
    });

    if (!best) {
      console.log(`[SKIP] No Danawa match: ${cand.model_name}`);
      continue;
    }

    const pcode = String(best.productCode);
    const price = Math.round(Number(best.minPrice));
    const cleanName = String(best.productName || '').replace(/<[^>]+>/g, '').trim();
    const imgUrl = best.imageUrl ? String(best.imageUrl).replace('shrink=160:160', 'shrink=330:330') : null;
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    maxId++;
    existingKeys.add(canonicalKey);
    existingPcodes.add(pcode);

    parts.push({
      id: maxId,
      canonical_key: canonicalKey,
      opendb_id: null,
      category: cand.category,
      brand: cand.brand,
      model_name: cand.model_name,
      model_code: null,
      series: null,
      danawa_pcode: pcode,
      danawa_matched_name: cleanName,
      danawa_matched: true,
      image_url: imgUrl,
      image_source: imgUrl ? 'danawa_verified' : 'none',
      released_year: 2025,
      publication_status: 'public',
      verification_status: 'verified',
      is_test: false,
      specs_json: cand.specs_json,
      sources_json: [{ source_name: '다나와', url: `https://prod.danawa.com/info/?pcode=${pcode}` }],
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
    });
    added++;
    console.log(`[ADDED] [${cand.category}] ${cand.model_name} => ${price.toLocaleString()}원 (pcode:${pcode})`);
  }

  const countsByCategory = {};
  for (const p of parts) {
    countsByCategory[p.category] = (countsByCategory[p.category] || 0) + 1;
  }
  raw.total_parts = parts.length;
  raw.counts_by_category = countsByCategory;
  raw.danawa_matched_count = parts.filter(p => p.danawa_matched).length;
  raw.synced_at = new Date().toISOString();
  raw.parts = parts;

  fs.writeFileSync(CATALOG_PATH, JSON.stringify(raw, null, 2), 'utf8');
  console.log(`\nDONE! Added ${added} Korean popular parts. Total: ${raw.total_parts}, Priced: ${parts.filter(p => p.reference_price?.amount_krw > 0).length}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
