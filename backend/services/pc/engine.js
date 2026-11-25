'use strict';

const pcCatalog = require('./catalog');
const nlParser = require('../nl-parser');

const POLICY_VERSION = 'pc-ranker-v1';
const ALLOWED_USAGES = Object.freeze(['gaming', 'work', 'coding_ai', 'stream', 'office']);
const ALLOWED_INTENTS = Object.freeze(['budget_saver', 'value', 'balanced', 'premium']);
const ALLOWED_PRIORITIES = Object.freeze(['performance', 'quiet', 'upgradeability', 'budget_efficiency', 'compact_size']);
const ALLOWED_REASON_CODES = Object.freeze([
  'budget_limit_met',
  'budget_headroom',
  'game_requirement_met',
  'no_cpu_gpu_bottleneck',
  'work_cpu_multicore_fit',
  'cooler_tdp_headroom',
  'psu_efficiency_headroom',
  'platform_upgrade_path',
  'dram_ssd_selected',
  'owned_part_reused'
]);

const IGPU_PLACEHOLDER = Object.freeze({
  id: 0,
  canonical_key: 'gpu:integrated:cpu-igpu',
  category: 'gpu',
  brand: 'Integrated',
  model_name: 'CPU 내장 그래픽 사용 (외장 GPU 제외)',
  model_code: 'IGPU',
  danawa_pcode: null,
  image_url: null,
  image_source: 'none',
  specs_json: {
    is_igpu: true,
    chipset: 'Integrated',
    vram_gb: 0,
    tdp_w: 0,
    recommended_psu_w: 300,
    length_mm: 0,
    slot_width: 0,
    power_connector: 'none',
    relative_perf_index: 16
  },
  reference_price: {
    price_source: 'danawa_reference',
    price_label: '추가 비용 없음',
    is_reference_price: true,
    purchase_verified: false,
    amount_krw: 0
  }
});

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function fail(code, status, message) {
  return Object.assign(new Error(message || code), { code, status });
}

function normalizeGameSlugs(list = []) {
  if (!Array.isArray(list)) return [];
  return [...new Set(
    list
      .map(s => String(s || '').trim().toLowerCase())
      .filter(Boolean)
      .map(s => (s === 'overwatch-2' ? 'overwatch' : s))
  )].slice(0, 5);
}

function omitUndefined(obj) {
  if (!obj || typeof obj !== 'object') return {};
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

function getPartPriceKrw(part) {
  if (!part) return 0;
  if (part.is_owned) return 0;
  if (part.specs_json?.is_igpu) return 0;
  const amt = part.reference_price?.amount_krw;
  return Number.isSafeInteger(amt) && amt > 0 ? amt : null;
}

function computePartsTotalKrw(parts = {}) {
  return Object.values(parts).reduce((sum, p) => {
    const price = getPartPriceKrw(p);
    return sum + (price && price > 0 ? price : 0);
  }, 0);
}

function caseCompactRank(c) {
  const ff = c?.specs_json?.form_factor;
  const sup = Array.isArray(c?.specs_json?.supported_form_factors) ? c.specs_json.supported_form_factors : [];
  if (ff === 'ITX' || (sup.length === 1 && sup[0] === 'ITX')) return 1;
  if (ff === 'mATX' || (sup.length > 0 && !sup.includes('ATX') && !sup.includes('E-ATX'))) return 2;
  return 3;
}

function calculateBottleneck(cpu, gpu, usage = 'gaming', displayTarget = {}) {
  if (!cpu || !gpu || gpu.specs_json?.is_igpu) {
    return { status: 'balanced', percentage: 0, balance_score: 1.0, message: '내장그래픽 구성으로 외장 GPU 병목 계산 대상이 아닙니다.' };
  }
  const cpuIdx = Number(cpu.specs_json?.gaming_index) || 85;
  const gpuIdx = Number(gpu.specs_json?.relative_perf_index) || 85;
  const res = String(displayTarget?.resolution || '1440p');
  const hz = Number(displayTarget?.refresh_hz) || 144;

  // Higher resolution shifts load to GPU; 1080p 144Hz+ shifts load to CPU
  const cpuTargetRatio = (res === '1080p' && hz >= 144) ? 0.92 : (res === '2160p' ? 0.68 : 0.80);
  const expectedCpu = gpuIdx * cpuTargetRatio;
  const diff = cpuIdx - expectedCpu;

  if (diff < -16) {
    const pct = Math.min(25, Math.round(Math.abs(diff) * 0.45));
    return {
      status: 'cpu_bottleneck',
      percentage: pct,
      balance_score: clamp01(1 - pct / 32),
      message: `CPU가 그래픽카드 최대 성능을 약 ${pct}% 제한할 수 있습니다.`
    };
  }
  if (diff > 42 && usage === 'gaming') {
    const pct = Math.min(20, Math.round((diff - 20) * 0.30));
    return {
      status: 'gpu_bottleneck',
      percentage: pct,
      balance_score: clamp01(1 - pct / 40),
      message: 'CPU 등급 대비 그래픽카드가 낮아 게이밍에서는 GPU 상향이 더 효율적입니다.'
    };
  }
  return {
    status: 'balanced',
    percentage: 0,
    balance_score: 1.0,
    message: 'CPU와 그래픽카드 성능 균형이 우수합니다.'
  };
}

// 12-Rule Physical & Electrical Compatibility Engine
function checkBuildCompatibility(parts) {
  const issues = [];
  const rulesPassed = [];

  const cpu = parts.cpu;
  const gpu = parts.gpu;
  const mb = parts.motherboard;
  const ram = parts.ram;
  const ssd = parts.storage;
  const psu = parts.psu;
  const cooler = parts.cooler;
  const pcCase = parts.case;

  const cs = cpu?.specs_json || {};
  const gs = gpu?.specs_json || {};
  const ms = mb?.specs_json || {};
  const rs = ram?.specs_json || {};
  const ps = psu?.specs_json || {};
  const ks = cooler?.specs_json || {};
  const xs = pcCase?.specs_json || {};

  // Rule 1: CPU <-> Motherboard socket
  if (cpu && mb) {
    if (cs.socket !== ms.socket) {
      issues.push({ rule: 1, code: 'SOCKET_MISMATCH', severity: 'error', affected: ['cpu', 'motherboard'], message: `CPU 소켓(${cs.socket})과 메인보드 소켓(${ms.socket})이 일치하지 않습니다.` });
    } else {
      rulesPassed.push({ rule: 1, code: 'SOCKET_OK', message: `CPU·메인보드 ${cs.socket} 소켓 일치` });
    }
  }

  // Rule 2: RAM <-> Motherboard memory_type (no socket guessing)
  if (ram && mb) {
    if (rs.memory_type !== ms.memory_type) {
      issues.push({ rule: 2, code: 'RAM_TYPE_MISMATCH', severity: 'error', affected: ['ram', 'motherboard'], message: `메모리 규격(${rs.memory_type})과 메인보드 지원 규격(${ms.memory_type})이 다릅니다.` });
    } else {
      rulesPassed.push({ rule: 2, code: 'RAM_TYPE_OK', message: `메모리·메인보드 ${rs.memory_type} 규격 일치` });
    }
  }

  // Rule 3: RAM slots & max capacity
  if (ram && mb) {
    const modCount = rs.module_count || 1;
    const mbRamSlots = ms.ram_slots || ms.memory_slots || 2;
    const mbMaxRamGb = ms.max_ram_gb || ms.max_memory_gb || 128;
    if (modCount > mbRamSlots || (rs.total_gb || 16) > mbMaxRamGb) {
      issues.push({ rule: 3, code: 'RAM_SLOT_EXCEEDED', severity: 'error', affected: ['ram', 'motherboard'], message: `메모리 모듈 수(${modCount}개) 또는 용량이 메인보드 한도(${mbRamSlots}슬롯/${mbMaxRamGb}GB)를 초과합니다.` });
    } else {
      rulesPassed.push({ rule: 3, code: 'RAM_SLOTS_OK', message: `메모리 슬롯(${modCount}/${mbRamSlots}) 및 최대 용량 충족` });
    }
  }

  // Rule 4: Cooler socket support
  if (cpu && cooler) {
    const sup = ks.supported_sockets || [];
    if (!sup.includes(cs.socket)) {
      issues.push({ rule: 4, code: 'COOLER_SOCKET_UNSUPPORTED', severity: 'error', affected: ['cooler', 'cpu'], message: `쿨러가 CPU 소켓(${cs.socket})을 지원하지 않습니다.` });
    } else {
      rulesPassed.push({ rule: 4, code: 'COOLER_SOCKET_OK', message: `쿨러 ${cs.socket} 소켓 브래킷 지원` });
    }
  }

  // Rule 5: Cooler TDP vs CPU max_power_w (PPT/MTP)
  const cpuMaxW = Number(cs.max_power_w || cs.tdp_w || 65);
  const cpuBaseW = Number(cs.tdp_w || 65);
  if (cpu && cooler) {
    const coolerW = Number(ks.tdp_rating_w || 180);
    if (coolerW < cpuBaseW) {
      issues.push({ rule: 5, code: 'COOLER_TDP_INSUFFICIENT', severity: 'error', affected: ['cooler', 'cpu'], message: `쿨러 냉각 성능(${coolerW}W)이 CPU 기본 발열(${cpuBaseW}W)보다 낮습니다.` });
    } else if (coolerW < cpuMaxW) {
      issues.push({ rule: 5, code: 'COOLER_TDP_TIGHT', severity: 'warning', affected: ['cooler', 'cpu'], message: `CPU 최대 부스트 전력(${cpuMaxW}W) 대비 쿨러 여유(${coolerW}W)가 다소 빡빡합니다.` });
    } else {
      rulesPassed.push({ rule: 5, code: 'COOLER_TDP_OK', message: `쿨러 냉각 용량(${coolerW}W) ≥ CPU 최대 전력(${cpuMaxW}W)` });
    }
  }

  // Rule 6: PSU Wattage vs System Peak Load
  const gpuW = gs.is_igpu ? 0 : Number(gs.tdp_w || 0);
  const sysOverheadW = 75;
  const estimatedPeakW = cpuMaxW + gpuW + sysOverheadW;
  const minSafePsuW = Math.ceil(estimatedPeakW * 1.2);
  const recommendedPsuW = Math.max(
    Number(gs.recommended_psu_w || 0),
    Math.ceil((estimatedPeakW * 1.45) / 50) * 50
  );
  if (psu) {
    const psuW = Number(ps.wattage_w || 0);
    if (psuW < minSafePsuW) {
      issues.push({ rule: 6, code: 'PSU_INSUFFICIENT', severity: 'error', affected: ['psu'], message: `파워 용량(${psuW}W)이 최소 안전 기준(${minSafePsuW}W)보다 부족합니다.` });
    } else if (psuW < recommendedPsuW) {
      issues.push({ rule: 6, code: 'PSU_TIGHT', severity: 'warning', affected: ['psu'], message: `파워(${psuW}W) 동작은 가능하나 피크 부하 고려 시 ${recommendedPsuW}W 이상을 권장합니다.` });
    } else {
      rulesPassed.push({ rule: 6, code: 'PSU_WATTAGE_OK', message: `파워 정격 ${psuW}W (권장 ${recommendedPsuW}W 이상 충족)` });
    }
  }

  // Rule 7: GPU 12VHPWR connector vs PSU native support
  if (gpu && psu && !gs.is_igpu && gs.power_connector === '12vhpwr') {
    if (!ps.has_12vhpwr) {
      issues.push({ rule: 7, code: 'PSU_12VHPWR_ADAPTER_NEEDED', severity: 'warning', affected: ['psu', 'gpu'], message: '그래픽카드가 12VHPWR(12V-2x6) 포트를 사용하므로 ATX 3.0/3.1 직결 파워 또는 변환 케이블이 필요합니다.' });
    } else {
      rulesPassed.push({ rule: 7, code: 'PSU_12VHPWR_OK', message: 'ATX 3.x 12VHPWR 직결 케이블 지원' });
    }
  }

  // Rule 8: Case <-> Motherboard form_factor
  if (pcCase && mb) {
    const supFf = xs.supported_form_factors || [];
    if (!supFf.includes(ms.form_factor)) {
      issues.push({ rule: 8, code: 'CASE_MB_FORM_FACTOR_MISMATCH', severity: 'error', affected: ['case', 'motherboard'], message: `케이스가 ${ms.form_factor} 메인보드를 지원하지 않습니다.` });
    } else {
      rulesPassed.push({ rule: 8, code: 'CASE_MB_FF_OK', message: `케이스 ${ms.form_factor} 메인보드 장착 지원` });
    }
  }

  // Rule 9: GPU length & slot width <-> Case
  if (pcCase && gpu && !gs.is_igpu) {
    if ((gs.length_mm || 0) > (xs.max_gpu_length_mm || 330)) {
      issues.push({ rule: 9, code: 'GPU_TOO_LONG_FOR_CASE', severity: 'error', affected: ['gpu', 'case'], message: `그래픽카드 길이(${gs.length_mm}mm)가 케이스 허용치(${xs.max_gpu_length_mm}mm)를 초과합니다.` });
    } else if ((gs.slot_width || 2) > (xs.max_gpu_slots || 4)) {
      issues.push({ rule: 9, code: 'GPU_SLOT_TOO_WIDE', severity: 'error', affected: ['gpu', 'case'], message: `그래픽카드 두께(${gs.slot_width}슬롯)가 케이스 한도를 초과합니다.` });
    } else {
      rulesPassed.push({ rule: 9, code: 'GPU_CLEARANCE_OK', message: `그래픽카드 길이 ${gs.length_mm}mm ≤ 케이스 ${xs.max_gpu_length_mm}mm` });
    }
  }

  // Rule 10: Cooler height & RAM clearance / AIO radiator <-> Case
  if (pcCase && cooler) {
    if (ks.water_cooled) {
      const supRad = xs.supported_radiators || [240];
      if (!supRad.includes(ks.radiator_mm)) {
        issues.push({ rule: 10, code: 'RADIATOR_NOT_SUPPORTED_BY_CASE', severity: 'error', affected: ['cooler', 'case'], message: `케이스가 ${ks.radiator_mm}mm 수랭 라디에이터를 지원하지 않습니다.` });
      } else {
        rulesPassed.push({ rule: 10, code: 'RADIATOR_OK', message: `케이스 ${ks.radiator_mm}mm 수랭 라디에이터 지원` });
      }
    } else {
      if ((ks.height_mm || 155) > (xs.max_cooler_height_mm || 165)) {
        issues.push({ rule: 10, code: 'COOLER_TOO_TALL_FOR_CASE', severity: 'error', affected: ['cooler', 'case'], message: `공랭 쿨러 높이(${ks.height_mm}mm)가 케이스 허용 높이(${xs.max_cooler_height_mm}mm)를 초과합니다.` });
      } else if (ram && (rs.height_mm || 32) > (ks.ram_clearance_mm || 44)) {
        issues.push({ rule: 10, code: 'RAM_COOLER_INTERFERENCE', severity: 'warning', affected: ['ram', 'cooler'], message: `방열판 튜닝 RAM 높이(${rs.height_mm}mm)로 인해 공랭 쿨러 전면 팬 위치 조정이 필요할 수 있습니다.` });
      } else {
        rulesPassed.push({ rule: 10, code: 'COOLER_CLEARANCE_OK', message: `쿨러 높이 ${ks.height_mm}mm ≤ 케이스 ${xs.max_cooler_height_mm}mm` });
      }
    }
  }

  // Rule 11: PSU length & form_factor <-> Case
  if (pcCase && psu) {
    const supPsuFf = xs.supported_psu_form_factors || ['ATX'];
    if (!supPsuFf.includes(ps.form_factor || 'ATX')) {
      issues.push({ rule: 11, code: 'PSU_FORM_FACTOR_MISMATCH', severity: 'error', affected: ['psu', 'case'], message: `파워 규격(${ps.form_factor})과 케이스 지원 파워 규격(${supPsuFf.join('/')})이 다릅니다.` });
    } else if ((ps.length_mm || 140) > (xs.max_psu_length_mm || 180)) {
      issues.push({ rule: 11, code: 'PSU_TOO_LONG_FOR_CASE', severity: 'error', affected: ['psu', 'case'], message: `파워 길이(${ps.length_mm}mm)가 케이스 파워 챔버(${xs.max_psu_length_mm}mm)를 초과합니다.` });
    } else {
      rulesPassed.push({ rule: 11, code: 'PSU_FIT_OK', message: `파워 규격(${ps.form_factor}) 및 길이(${ps.length_mm}mm) 호환` });
    }
  }

  // Rule 12: Display output check (No discrete GPU + CPU without iGPU)
  if (cpu && (!gpu || gs.is_igpu) && !cs.has_igpu) {
    issues.push({ rule: 12, code: 'NO_DISPLAY_OUTPUT', severity: 'error', affected: ['cpu', 'gpu'], message: '내장그래픽이 없는 CPU(F 시리즈 등)에는 반드시 외장 그래픽카드가 필요합니다.' });
  } else if (cpu) {
    rulesPassed.push({ rule: 12, code: 'DISPLAY_OUTPUT_OK', message: '화면 출력 경로 정상' });
  }

  // Also check M.2 slot count if SSD present
  if (ssd && mb && (ms.m2_slots || 1) < 1) {
    issues.push({ rule: 12, code: 'NO_M2_SLOT', severity: 'error', affected: ['storage', 'motherboard'], message: '메인보드에 M.2 NVMe 슬롯이 없습니다.' });
  }

  const errorCount = issues.filter(i => i.severity === 'error').length;
  const warningCount = issues.filter(i => i.severity === 'warning').length;

  return {
    is_compatible: errorCount === 0,
    error_count: errorCount,
    warning_count: warningCount,
    estimated_peak_w: estimatedPeakW,
    recommended_psu_w: recommendedPsuW,
    psu_load_pct: psu?.specs_json?.wattage_w ? Math.round((estimatedPeakW / psu.specs_json.wattage_w) * 100) : null,
    issues,
    rules_passed: rulesPassed
  };
}

// 7-Dimension Dynamic Metric Weights (mirrors catalog-recommendation-engine.js)
function computePcWeights(hard = {}, soft = {}, profile = {}) {
  const usage = hard.usage || 'gaming';
  const baseByUsage = {
    gaming:    { budget_fit: 0.20, gaming_perf: 0.42, productivity_perf: 0.05, balance_bottleneck: 0.13, thermals_noise: 0.08, upgradeability: 0.07, storage_memory: 0.05 },
    work:      { budget_fit: 0.18, gaming_perf: 0.06, productivity_perf: 0.42, balance_bottleneck: 0.10, thermals_noise: 0.10, upgradeability: 0.08, storage_memory: 0.06 },
    coding_ai: { budget_fit: 0.18, gaming_perf: 0.05, productivity_perf: 0.40, balance_bottleneck: 0.08, thermals_noise: 0.11, upgradeability: 0.10, storage_memory: 0.08 },
    stream:    { budget_fit: 0.18, gaming_perf: 0.25, productivity_perf: 0.28, balance_bottleneck: 0.11, thermals_noise: 0.08, upgradeability: 0.06, storage_memory: 0.04 },
    office:    { budget_fit: 0.32, gaming_perf: 0.00, productivity_perf: 0.22, balance_bottleneck: 0.00, thermals_noise: 0.24, upgradeability: 0.10, storage_memory: 0.12 }
  };

  const weights = { ...(baseByUsage[usage] || baseByUsage.gaming) };
  const intent = soft.spending_intent || profile?.common?.spending_style || 'balanced';

  if (intent === 'budget_saver') {
    weights.budget_fit += 1.10;
  } else if (intent === 'value') {
    weights.budget_fit += 0.15;
  } else if (intent === 'premium') {
    weights.budget_fit = 0.04;
    if (usage === 'gaming') weights.gaming_perf += 0.16;
    else weights.productivity_perf += 0.16;
    weights.thermals_noise += 0.08;
    weights.upgradeability += 0.06;
  }

  const prioScale = [1.0, 0.72, 0.48, 0.35, 0.25];
  const priorities = Array.isArray(soft.priorities) ? soft.priorities : [];
  priorities.forEach((prio, idx) => {
    const m = prioScale[idx] ?? 0.25;
    if (prio === 'performance') {
      if (usage === 'gaming') weights.gaming_perf += 0.14 * m;
      else weights.productivity_perf += 0.14 * m;
    } else if (prio === 'quiet') {
      weights.thermals_noise += 0.16 * m;
    } else if (prio === 'upgradeability') {
      weights.upgradeability += 0.16 * m;
    } else if (prio === 'budget_efficiency') {
      weights.budget_fit += 0.16 * m;
    }
  });

  if (soft.upgrade_friendly) {
    weights.upgradeability += 0.18;
  }

  let sum = 0;
  for (const k of Object.keys(weights)) {
    weights[k] = Math.max(0, weights[k]);
    sum += weights[k];
  }
  if (sum > 0) {
    for (const k of Object.keys(weights)) {
      weights[k] = Number((weights[k] / sum).toFixed(6));
    }
  }
  return weights;
}

function computeBudgetFitScore(totalKrw, budgetMaxKrw, intent = 'balanced') {
  if (!Number.isSafeInteger(budgetMaxKrw) || budgetMaxKrw <= 0) return 0.85;
  if (totalKrw > budgetMaxKrw) return 0;
  const ratio = totalKrw / budgetMaxKrw;
  if (intent === 'budget_saver') {
    return clamp01(1.0 - ratio * 0.65);
  }
  if (intent === 'value') {
    const target = 0.82;
    return clamp01(1.0 - Math.abs(ratio - target) * 1.4);
  }
  // balanced / premium prefers utilizing 88%~99% of budget effectively
  const target = 0.94;
  return clamp01(1.0 - Math.abs(ratio - target) * 1.5);
}

function scoreFullBuild(parts, totalKrw, hard, soft, weights, stats, compat = null) {
  const cs = parts.cpu.specs_json;
  const gs = parts.gpu.specs_json;
  const ms = parts.motherboard.specs_json;
  const rs = parts.ram.specs_json;
  const ss = parts.storage.specs_json;
  const ps = parts.psu.specs_json;
  const ks = parts.cooler.specs_json;
  const xs = parts.case?.specs_json || {};

  const res = hard.display_target?.resolution || '1440p';
  const hz = Number(hard.display_target?.refresh_hz) || 144;
  const cpuGameWeight = (res === '1080p' && hz >= 144) ? 0.42 : (res === '2160p' ? 0.20 : 0.30);
  const gpuGameWeight = 1 - cpuGameWeight;

  const cpuGameNorm = clamp01((cs.gaming_index || 80) / (stats.maxCpuGaming || 148));
  const gpuGameNorm = gs.is_igpu ? 0.12 : clamp01((gs.relative_perf_index || 60) / (stats.maxGpuPerf || 245));
  const gpuPriceShare = (!gs.is_igpu && totalKrw > 0) ? ((getPartPriceKrw(parts.gpu) || 0) / totalKrw) : 0;
  const gpuAllocBonus = (hard.usage === 'gaming' && !gs.is_igpu && totalKrw >= 1200000)
    ? (gpuPriceShare >= 0.36 && gpuPriceShare <= 0.56 ? 0.04 : (gpuPriceShare < 0.28 ? -0.05 : 0))
    : 0;
  const gamingPerf = clamp01(cpuGameNorm * cpuGameWeight + gpuGameNorm * gpuGameWeight + (cs.is_x3d ? 0.05 : 0) + gpuAllocBonus);

  const cpuProdNorm = clamp01((cs.productivity_index || 80) / (stats.maxCpuProd || 195));
  const ramCapNorm = clamp01((rs.total_gb || 16) / 64);
  const vramNorm = gs.is_igpu ? 0.1 : clamp01((gs.vram_gb || 8) / 24);
  const isAiOr3d = hard.usage === 'coding_ai' || hard.work_subtype === '3d_ai';
  const cudaBonus = isAiOr3d && gs.supports_cuda ? 0.16 : (isAiOr3d && !gs.is_igpu && !gs.supports_cuda ? -0.10 : 0);
  const aiMinPerf = (!hard.budget_max_krw || hard.budget_max_krw >= 2800000) ? 100 : 85;
  const modernAiGpu = !gs.is_igpu && (gs.vram_gb || 0) >= 12 && (gs.relative_perf_index || 0) >= aiMinPerf;
  const aiVramBonus = isAiOr3d && modernAiGpu ? 0.12 : (isAiOr3d && !gs.is_igpu && !modernAiGpu && (!hard.budget_max_krw || hard.budget_max_krw >= 2500000) ? -0.10 : 0);
  const productivityPerf = isAiOr3d
    ? clamp01(cpuProdNorm * 0.28 + gpuGameNorm * 0.26 + vramNorm * 0.26 + ramCapNorm * 0.20 + cudaBonus + aiVramBonus)
    : clamp01(cpuProdNorm * 0.48 + vramNorm * 0.28 + ramCapNorm * 0.24);

  const bn = calculateBottleneck(parts.cpu, parts.gpu, hard.usage, hard.display_target);
  const coolerMargin = clamp01(((ks.tdp_rating_w || 180) - (cs.max_power_w || 88)) / 160);
  const noiseScore = ks.noise_dba != null ? clamp01((34 - ks.noise_dba) / 12) : null;
  const isQuietCase = /quiet|silent|저소음|방음/i.test(`${parts.case?.model_name || ''} ${parts.case?.danawa_matched_name || ''}`);
  const quietCaseBonus = (Array.isArray(soft.priorities) && soft.priorities.includes('quiet') && isQuietCase) ? 0.12 : 0;
  const psuTierScore = ps.psu_tier === 'A' ? 1.0 : 0.76;
  const thermalsNoise = noiseScore != null
    ? clamp01(coolerMargin * 0.40 + noiseScore * 0.38 + psuTierScore * 0.22 + quietCaseBonus)
    : clamp01(coolerMargin * 0.60 + psuTierScore * 0.40 + quietCaseBonus);

  const sockLongevity = cs.socket === 'AM5' ? 1.0 : cs.socket === 'LGA1851' ? 0.92 : cs.socket === 'LGA1700' ? 0.72 : 0.50;
  const vrmScore = ms.vrm_phase_tier === 'high' ? 1.0 : ms.vrm_phase_tier === 'mid' ? 0.82 : 0.58;
  const psuHeadroom = clamp01((ps.wattage_w - (cs.max_power_w + (gs.tdp_w || 0) + 75)) / 400);
  const upgradeability = clamp01(sockLongevity * 0.45 + vrmScore * 0.30 + psuHeadroom * 0.25);

  const dramScore = ss.has_dram ? 1.0 : 0.62;
  const ssdCapNorm = clamp01(Math.log2((ss.capacity_gb || 500) / 250) / 4);
  const ramTypeScore = rs.memory_type === 'DDR5' ? 1.0 : 0.72;
  const dualChannelScore = (rs.module_count || 1) >= 2 ? 1.0 : 0.52;
  const highBudgetRamCapBonus = ((!hard.budget_max_krw || hard.budget_max_krw >= 2400000) && (rs.total_gb || 16) >= 32) ? 0.10 : 0;
  const storageMemory = clamp01(dramScore * 0.28 + ssdCapNorm * 0.26 + ramTypeScore * 0.20 + dualChannelScore * 0.26 + highBudgetRamCapBonus);

  const metricScores = {
    budget_fit: computeBudgetFitScore(totalKrw, hard.budget_max_krw, soft.spending_intent),
    gaming_perf: hard.usage === 'office' ? null : gamingPerf,
    productivity_perf: productivityPerf,
    balance_bottleneck: hard.usage === 'office' ? null : bn.balance_score,
    thermals_noise: thermalsNoise,
    upgradeability,
    storage_memory: storageMemory
  };

  const missingMetrics = [];
  if (ks.noise_dba == null) missingMetrics.push('cooler.noise_dba');
  let weightSum = 0;
  let weightedTotal = 0;
  for (const [k, w] of Object.entries(weights)) {
    if (w <= 0) continue;
    const val = metricScores[k];
    if (val === null || val === undefined) {
      missingMetrics.push(k);
      continue;
    }
    weightSum += w;
    weightedTotal += val * w;
  }
  let rawScore = weightSum > 0 ? (weightedTotal / weightSum) : 0;

  // Compact-size preference adjustment (honors hard.form_factor_limit ITX/mATX and soft.priorities 'compact_size')
  const wantsCompact = hard.form_factor_limit === 'ITX' || hard.form_factor_limit === 'mATX' || (Array.isArray(soft.priorities) && soft.priorities.includes('compact_size'));
  if (wantsCompact) {
    const ff = ms.form_factor;
    const supFf = xs.supported_form_factors || [];
    const isEatxCase = /eatx|e-atx|full\s*tower/i.test(`${parts.case?.model_name || ''}`) || supFf.includes('E-ATX');
    const isCompactCase = caseCompactRank(parts.case) <= 2;
    if (ff === 'ITX') rawScore += 0.04;
    else if (ff === 'mATX') rawScore += 0.025;
    else rawScore -= 0.03;
    if (isCompactCase) rawScore += 0.035;
    else if (isEatxCase) rawScore -= 0.035;
  }

  // Color theme consistency bonus across visible parts (GPU / RAM / Cooler)
  if (soft.color_theme === 'WHITE') {
    const whiteRx = /white|화이트|스노우|ice|snow/i;
    if (!gs.is_igpu && whiteRx.test(`${parts.gpu.model_name} ${parts.gpu.danawa_matched_name || ''}`)) rawScore += 0.015;
    if (whiteRx.test(`${parts.ram.model_name} ${parts.ram.danawa_matched_name || ''}`)) rawScore += 0.01;
    if (whiteRx.test(`${parts.cooler.model_name} ${parts.cooler.danawa_matched_name || ''}`)) rawScore += 0.01;
  }

  // Dual-channel RAM preference on mid/high budgets (avoid 1x16GB single-channel on >=2.4M builds)
  if ((rs.module_count || 1) === 1 && (!hard.budget_max_krw || hard.budget_max_krw >= 2400000)) {
    rawScore -= 0.035;
  } else if ((rs.module_count || 1) >= 2 && totalKrw >= 1400000) {
    rawScore += 0.012;
  }

  // Compatibility warning penalty so zero-warning builds always win ties
  if (compat && compat.warning_count > 0) {
    rawScore -= Math.min(0.12, compat.warning_count * 0.04);
  }

  const totalScore = Number(clamp01(rawScore).toFixed(6));

  return { totalScore, metricScores, missingMetrics, bottleneck: bn };
}

function buildReasonsAndEvidence(parts, totalKrw, hard, soft, compat, bn, gameEvals) {
  const reasons = [];
  const evidence = [];

  if (Number.isSafeInteger(hard.budget_max_krw) && hard.budget_max_krw > 0) {
    const headroom = hard.budget_max_krw - totalKrw;
    if (headroom >= 80000) {
      reasons.push({ code: 'budget_headroom', value: headroom, description: `목표 예산 대비 ${headroom.toLocaleString('ko-KR')}원 여유를 확보했습니다.` });
    } else if (headroom >= 0) {
      reasons.push({ code: 'budget_limit_met', value: totalKrw, description: `목표 예산 상한(${hard.budget_max_krw.toLocaleString('ko-KR')}원) 안에서 최적 부품으로 구성했습니다.` });
    }
    evidence.push({ category: 'build', field: 'total_reference_krw', value: totalKrw });
  }

  for (const g of gameEvals) {
    if (g.passed) {
      reasons.push({
        code: 'game_requirement_met',
        value: `${g.slug || g.game_slug}:${g.evaluated_tier}`,
        description: `${g.title_ko} 공식 ${g.evaluated_tier.toUpperCase()} 사양(RAM·VRAM·CPU·GPU)을 충족합니다.`
      });
    }
  }

  if (bn.status === 'balanced' && !parts.gpu.specs_json?.is_igpu) {
    reasons.push({ code: 'no_cpu_gpu_bottleneck', value: 0, description: `${parts.cpu.model_name}와 ${parts.gpu.specs_json.chipset} 간 성능 병목이 없습니다.` });
    evidence.push({ category: 'gpu', field: 'relative_perf_index', value: parts.gpu.specs_json.relative_perf_index });
  }

  if (['work', 'coding_ai', 'stream'].includes(hard.usage)) {
    reasons.push({
      code: 'work_cpu_multicore_fit',
      value: parts.cpu.specs_json.cores_total,
      description: `작업 효율을 위해 ${parts.cpu.specs_json.cores_total}코어 ${parts.cpu.specs_json.threads}스레드 CPU와 RAM ${parts.ram.specs_json.total_gb}GB를 배치했습니다.`
    });
    evidence.push({ category: 'cpu', field: 'cores_total', value: parts.cpu.specs_json.cores_total });
  }

  if (parts.storage.specs_json.has_dram) {
    reasons.push({ code: 'dram_ssd_selected', value: parts.storage.specs_json.capacity_gb, description: `장시간 읽기·쓰기 속도 유지에 유리한 DRAM 탑재 NVMe SSD(${parts.storage.specs_json.capacity_gb}GB)를 선택했습니다.` });
  }

  if (compat.recommended_psu_w <= parts.psu.specs_json.wattage_w) {
    reasons.push({ code: 'psu_efficiency_headroom', value: parts.psu.specs_json.wattage_w, description: `예상 피크 전력(${compat.estimated_peak_w}W) 대비 여유 있는 정격 ${parts.psu.specs_json.wattage_w}W 파워를 매칭했습니다.` });
    evidence.push({ category: 'psu', field: 'wattage_w', value: parts.psu.specs_json.wattage_w });
  }

  if (parts.cpu.specs_json.socket === 'AM5' || soft.upgrade_friendly) {
    reasons.push({ code: 'platform_upgrade_path', value: parts.cpu.specs_json.socket, description: `${parts.cpu.specs_json.socket} 최신 DDR5 플랫폼으로 추후 CPU·GPU 업그레이드가 용이합니다.` });
  }

  const ownedCats = Object.entries(parts).filter(([, p]) => p?.is_owned).map(([k]) => k.toUpperCase());
  if (ownedCats.length > 0) {
    reasons.push({ code: 'owned_part_reused', value: ownedCats.join(','), description: `보유 중인 부품(${ownedCats.join(', ')})을 그대로 유지하고 나머지 부품만 호환성에 맞춰 구성했습니다.` });
  }

  return { reasons: reasons.slice(0, 6), evidence };
}

function attachCompatibleAlternatives(parts, cat) {
  const result = {};
  for (const [k, part] of Object.entries(parts)) {
    if (!part || part.is_owned || part.specs_json?.is_igpu) {
      result[k] = { ...part, alternatives: { cheaper: null, better: null } };
      continue;
    }
    const pool = (cat.partsByCategory.get(k) || []).filter(cand => getPartPriceKrw(cand) > 0);
    const curPrice = getPartPriceKrw(part) || 0;
    const candidates = pool.filter(cand => {
      if (cand.id === part.id) return false;
      const testBuild = { ...parts, [k]: cand };
      return checkBuildCompatibility(testBuild).is_compatible;
    });

    const cheaper = candidates
      .filter(c => getPartPriceKrw(c) < curPrice)
      .sort((a, b) => getPartPriceKrw(b) - getPartPriceKrw(a))[0] || null;
    const better = candidates
      .filter(c => getPartPriceKrw(c) > curPrice)
      .sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b))[0] || null;

    result[k] = {
      ...part,
      alternatives: {
        cheaper: cheaper ? { id: cheaper.id, model_name: cheaper.model_name, amount_krw: getPartPriceKrw(cheaper), diff_krw: getPartPriceKrw(cheaper) - curPrice } : null,
        better: better ? { id: better.id, model_name: better.model_name, amount_krw: getPartPriceKrw(better), diff_krw: getPartPriceKrw(better) - curPrice } : null
      }
    };
  }
  return result;
}

function computeWhatIfSuggestions(parts, totalKrw, hard = {}, cat) {
  const suggestions = [];
  const games = Array.isArray(hard.target_games) ? hard.target_games : [];

  // 1. Single-part performance step-up (GPU first for gaming/coding_ai, CPU fallback)
  const tryStepUp = (catKey, metricKey, maxDeltaKrw, label) => {
    const cur = parts[catKey];
    if (!cur || cur.is_owned || cur.specs_json?.is_igpu) return null;
    const curPrice = getPartPriceKrw(cur);
    const curMetric = Number(cur.specs_json?.[metricKey] || 0);
    if (!(curPrice > 0) || !(curMetric > 0)) return null;
    const best = (cat.partsByCategory.get(catKey) || [])
      .filter(cand => {
        if (cand.id === cur.id) return false;
        const p = getPartPriceKrw(cand);
        const m = Number(cand.specs_json?.[metricKey] || 0);
        if (!(p > curPrice) || (p - curPrice) > maxDeltaKrw || m <= curMetric) return false;
        return checkBuildCompatibility({ ...parts, [catKey]: cand }).is_compatible;
      })
      .map(cand => {
        const deltaKrw = getPartPriceKrw(cand) - curPrice;
        const gainPct = Number((((Number(cand.specs_json[metricKey]) - curMetric) / curMetric) * 100).toFixed(1));
        return { cand, deltaKrw, gainPct, efficiency: gainPct / Math.max(1, deltaKrw / 10000) };
      })
      .filter(x => x.gainPct >= 5)
      .sort((a, b) => b.efficiency - a.efficiency || a.deltaKrw - b.deltaKrw)[0];
    if (!best) return null;
    return {
      kind: 'step_up',
      category: catKey,
      current_part_name: cur.model_name,
      suggested_part_id: best.cand.id,
      suggested_part_name: best.cand.model_name,
      delta_krw: best.deltaKrw,
      expected_total_krw: totalKrw + best.deltaKrw,
      perf_gain_pct: best.gainPct,
      summary: `약 ${Math.round(best.deltaKrw / 10000).toLocaleString('ko-KR')}만 원 추가 시 ${best.cand.model_name}로 교체해 ${label} 성능을 약 ${best.gainPct}% 끌어올릴 수 있습니다.`
    };
  };

  const stepUp = (hard.usage !== 'office' && tryStepUp('gpu', 'relative_perf_index', 250000, '그래픽'))
    || tryStepUp('cpu', 'gaming_index', 150000, 'CPU');
  if (stepUp) suggestions.push(stepUp);

  // 2. Budget saver maintaining compatibility & target game requirements
  const gpuCur = parts.gpu;
  if (gpuCur && !gpuCur.is_owned && !gpuCur.specs_json?.is_igpu) {
    const curPrice = getPartPriceKrw(gpuCur);
    const curPerf = Number(gpuCur.specs_json?.relative_perf_index || 0);
    if (curPrice > 0 && curPerf > 0) {
      const saver = (cat.partsByCategory.get('gpu') || [])
        .filter(cand => {
          if (cand.id === gpuCur.id) return false;
          const p = getPartPriceKrw(cand);
          const m = Number(cand.specs_json?.relative_perf_index || 0);
          if (!(p > 0) || (curPrice - p) < 30000 || m < curPerf * 0.85) return false;
          const nextParts = { ...parts, gpu: cand };
          if (!checkBuildCompatibility(nextParts).is_compatible) return false;
          if (games.length && pcCatalog.evaluateBuildGames(nextParts, games, hard.game_tier).some(g => !g.passed)) return false;
          return true;
        })
        .sort((a, b) => (Number(b.specs_json?.relative_perf_index || 0) - Number(a.specs_json?.relative_perf_index || 0)) || (getPartPriceKrw(a) - getPartPriceKrw(b)))[0];
      if (saver) {
        const deltaKrw = getPartPriceKrw(saver) - curPrice;
        suggestions.push({
          kind: 'budget_saver',
          category: 'gpu',
          current_part_name: gpuCur.model_name,
          suggested_part_id: saver.id,
          suggested_part_name: saver.model_name,
          delta_krw: deltaKrw,
          expected_total_krw: totalKrw + deltaKrw,
          summary: `${saver.model_name}로 조정하면 호환성과 목표 사양을 유지하면서 약 ${Math.round(Math.abs(deltaKrw) / 10000).toLocaleString('ko-KR')}만 원을 절약할 수 있습니다.`
        });
      }
    }
  }

  return suggestions;
}

function buildFallbackPcExplanation(rankedBuild, rank, constraints = null) {
  const p = rankedBuild.parts;
  const hard = constraints?.hard || {};
  const totalText = `${rankedBuild.total_reference_krw.toLocaleString('ko-KR')}원 (다나와 참고가 합계)`;
  const gpuText = p.gpu.specs_json?.is_igpu ? 'CPU 내장그래픽' : p.gpu.model_name;
  const usageLabel = {
    gaming: '게이밍',
    work: '영상·그래픽 작업',
    coding_ai: '코딩·AI 개발',
    stream: '원컴 방송·멀티태스킹',
    office: '사무·가정용'
  }[hard.usage] || '맞춤형';
  const resLabel = hard.display_target?.resolution === '2160p' ? '4K UHD' : (hard.display_target?.resolution === '1080p' ? 'FHD' : 'QHD');
  const hzLabel = hard.display_target?.refresh_hz ? ` ${hard.display_target.refresh_hz}Hz` : '';
  const memType = p.ram.specs_json?.memory_type || 'DDR5';
  const headline = `${resLabel}${hzLabel} ${usageLabel}에 맞춘 ${p.cpu.model_name} + ${p.gpu.specs_json?.is_igpu ? '내장그래픽' : p.gpu.specs_json.chipset} ${memType} 조합`;
  const explanation = `${rank}순위 추천 견적(${totalText}): ${p.cpu.model_name}, ${gpuText}, ${p.motherboard.model_name}, ${memType} ${p.ram.specs_json.total_gb}GB, ${p.storage.specs_json.capacity_gb >= 1000 ? `${Math.round(p.storage.specs_json.capacity_gb / 1000)}TB` : `${p.storage.specs_json.capacity_gb}GB`} NVMe SSD 구성입니다. 12대 물리·전력 호환성 검사를 통과했으며 선택하신 용도·예산·우선순위 가중치에 가장 균형 있게 부합합니다.`;
  const pros = rankedBuild.reasons.map(r => r.description).slice(0, 4);
  const cons = ['표시된 가격은 다나와 수집 당시 참고가이며 실제 판매처·배송비에 따라 달라질 수 있습니다.'];
  for (const w of rankedBuild.compatibility.issues.filter(i => i.severity === 'warning')) {
    cons.push(w.message);
  }
  const upgrade_tip = p.cpu.specs_json?.socket === 'AM5'
    ? 'AM5 DDR5 플랫폼과 여유 파워 구성이므로 추후 그래픽카드나 CPU만 단독 교체해 수명을 연장하기 좋습니다.'
    : (p.ram.specs_json?.total_gb <= 16
      ? '추후 멀티태스킹이나 고사양 게임 비중이 늘어나면 메모리를 32GB로 증설하는 것을 권장합니다.'
      : '여유 있는 전원부·파워 구성을 바탕으로 추후 차세대 그래픽카드 업그레이드에 유연하게 대응할 수 있습니다.');
  return { headline, explanation, pros, cons, upgrade_tip };
}

// Validator blocking any hallucinated part IDs, prices, or reason codes
function validatePcAiExplanation(aiOutput, topBuilds) {
  if (!aiOutput || typeof aiOutput !== 'object' || !Array.isArray(aiOutput.builds)) {
    throw fail('AI_INVALID_RESULT', 502, 'AI 설명 응답 형식이 올바르지 않습니다.');
  }
  if (aiOutput.builds.length !== topBuilds.length) {
    throw fail('AI_INVALID_RESULT', 502, 'AI 추천 견적 개수가 서버 확정 결과와 다릅니다.');
  }
  const validated = [];
  for (let i = 0; i < topBuilds.length; i++) {
    const serverBuild = topBuilds[i];
    const aiItem = aiOutput.builds[i];
    if (!aiItem || Number(aiItem.rank) !== serverBuild.rank) {
      throw fail('AI_INVALID_RESULT', 502, 'AI가 서버가 확정한 순위(rank)를 변경했습니다.');
    }
    if (aiItem.total_reference_krw !== undefined && Number(aiItem.total_reference_krw) !== serverBuild.total_reference_krw) {
      throw fail('AI_INVALID_RESULT', 502, 'AI가 서버가 확정한 참고가 합계를 변조했습니다.');
    }
    if (aiItem.part_ids && typeof aiItem.part_ids === 'object') {
      for (const [catKey, pid] of Object.entries(aiItem.part_ids)) {
        if (Number(pid) !== Number(serverBuild.parts[catKey]?.id)) {
          throw fail('AI_INVALID_RESULT', 502, `AI가 서버가 확정한 부품 ID(${catKey})를 변경했습니다.`);
        }
      }
    }
    if (Array.isArray(aiItem.reason_codes)) {
      const serverCodes = new Set(serverBuild.reasons.map(r => r.code));
      for (const c of aiItem.reason_codes) {
        if (!ALLOWED_REASON_CODES.includes(c) || !serverCodes.has(c)) {
          throw fail('AI_INVALID_RESULT', 502, `허용되지 않거나 서버 근거와 불일치하는 reason_code(${c})입니다.`);
        }
      }
    }
    const fallback = buildFallbackPcExplanation(serverBuild, serverBuild.rank);
    validated.push({
      headline: typeof aiItem.headline === 'string' && aiItem.headline.trim() ? aiItem.headline.trim().slice(0, 160) : fallback.headline,
      explanation: typeof aiItem.explanation === 'string' && aiItem.explanation.trim() ? aiItem.explanation.trim().slice(0, 600) : fallback.explanation,
      pros: Array.isArray(aiItem.pros) && aiItem.pros.length ? aiItem.pros.map(s => String(s).trim().slice(0, 200)).slice(0, 5) : fallback.pros,
      cons: Array.isArray(aiItem.cons) && aiItem.cons.length ? aiItem.cons.map(s => String(s).trim().slice(0, 200)).slice(0, 5) : fallback.cons,
      upgrade_tip: typeof aiItem.upgrade_tip === 'string' && aiItem.upgrade_tip.trim() ? aiItem.upgrade_tip.trim().slice(0, 260) : fallback.upgrade_tip
    });
  }
  return validated;
}

function parsePcNaturalLanguage(text) {
  const t = String(text || '').trim();
  if (!t) return { hard: {}, soft: {} };

  const { maxKrw } = nlParser.parseBudgetRangeKrw(t);
  const budget_max_krw = maxKrw ?? undefined;
  const gameInfo = nlParser.extractTargetGames(t, 'pc');
  const targetGames = normalizeGameSlugs(gameInfo.target_games || []);
  const extraGameRules = [
    { slug: 'league-of-legends', rx: /(?<![가-힣])롤(?=[이랑\s,·]|$)|리그\s*오브\s*레전드/i },
    { slug: 'crimson-desert', rx: /붉은\s*사막|crimson\s*desert/i },
    { slug: 'sudden-attack', rx: /서든\s*어택|(?<![가-힣])서든(?![가-힣])/i },
    { slug: 'starcraft-remastered', rx: /스타\s*크래프트|스타\s*리마스터/i },
    { slug: 'call-of-duty-modern-warfare-4', rx: /콜\s*오브\s*듀티|콜옵|모던\s*워페어/i }
  ];
  for (const r of extraGameRules) {
    if (r.rx.test(t) && !targetGames.includes(r.slug)) targetGames.push(r.slug);
  }
  const gameTier = gameInfo.game_tier || (targetGames.length > 0
    ? (/울트라|4K\s*RT|풀옵|최고\s*옵션/i.test(t) ? 'ultra' : /144\s*(?:fps|Hz|헤르츠)|상옵|높음\s*옵션/i.test(t) ? 'high' : /최소\s*사양/i.test(t) ? 'minimum' : 'recommended')
    : null);
  const spending_intent = nlParser.detectSpendingIntent(t) || undefined;

  let usage;
  let work_subtype;
  if (/로컬\s*AI|LLM|딥러닝|머신러닝|CUDA|코딩|개발|도커|프로그래밍/i.test(t)) {
    usage = 'coding_ai';
    work_subtype = /AI|LLM|딥러닝|CUDA/i.test(t) ? '3d_ai' : 'dev';
  } else if (/원컴\s*방송|스트리밍|유튜브\s*방송|트위치|치지직|\bOBS\b/i.test(t)) {
    usage = 'stream';
  } else if (/영상\s*편집|프리미어|다빈치|애프터\s*이펙트|블렌더|3D\s*렌더링|포토샵|캐드|\bCAD\b/i.test(t)) {
    usage = 'work';
    work_subtype = /블렌더|3D|렌더링/i.test(t) ? '3d_ai' : 'video_edit';
  } else if (/사무|문서|엑셀|인강|웹서핑|부모님|가정용/i.test(t) && !/게임|배그|사펑|몬헌|롤|발로/i.test(t)) {
    usage = 'office';
  } else if (/게임|게이밍|배그|발로란트|롤|사이버펑크|몬헌|오버워치|로아/i.test(t)) {
    usage = 'gaming';
  }

  let cpu_brand;
  if (/라이젠|암드|\bAMD\b|X3D/i.test(t) && !/인텔\s*또는\s*AMD/i.test(t)) cpu_brand = 'amd';
  else if (/인텔|\bIntel\b|코어\s*울트라/i.test(t)) cpu_brand = 'intel';

  const resolution = /4K|UHD|2160p/i.test(t) ? '2160p' : (/FHD|1080p/i.test(t) ? '1080p' : (/QHD|1440p/i.test(t) ? '1440p' : undefined));
  const refresh_hz = /240\s*(?:Hz|헤르츠|프레임)|165\s*(?:Hz|헤르츠)|144\s*(?:Hz|헤르츠|프레임)/i.test(t) ? 144 : (/60\s*(?:Hz|헤르츠|프레임)/i.test(t) ? 60 : undefined);

  const priorities = [];
  if (/조용|저소음|정숙|소음/i.test(t)) priorities.push('quiet');
  if (/업그레이드|오래|확장|미래/i.test(t)) priorities.push('upgradeability');
  if (/가성비|저렴|아껴/i.test(t)) priorities.push('budget_efficiency');
  if (/성능|프레임|고사양|풀옵/i.test(t)) priorities.push('performance');
  if (/작은|미니|컴팩트|\bITX\b/i.test(t)) priorities.push('compact_size');

  const color_theme = /화이트|흰색|스노우|\bwhite\b/i.test(t) ? 'WHITE' : (/블랙|검정|\bblack\b/i.test(t) ? 'BLACK' : undefined);
  const require_wifi = /와이파이|무선|\bWi-?Fi\b|블루투스/i.test(t) ? true : undefined;
  const upgrade_friendly = /나중에\s*업그레이드|업그레이드\s*고려|여유\s*있게/i.test(t) ? true : undefined;
  const form_factor_limit = /\bITX\b|\bSFF\b|초소형/i.test(t)
    ? 'ITX'
    : (/\bmATX\b|미니타워|미니\s*PC|미니\s*케이스/i.test(t) ? 'mATX' : undefined);

  return {
    hard: {
      ...(usage ? { usage } : {}),
      ...(work_subtype ? { work_subtype } : {}),
      ...(budget_max_krw ? { budget_max_krw } : {}),
      ...(cpu_brand ? { cpu_brand } : {}),
      ...(targetGames.length ? { target_games: targetGames.slice(0, 5) } : {}),
      ...(gameTier ? { game_tier: gameTier } : {}),
      ...(require_wifi ? { require_wifi } : {}),
      ...(form_factor_limit ? { form_factor_limit } : {}),
      ...(resolution || refresh_hz ? { display_target: { ...(resolution ? { resolution } : {}), ...(refresh_hz ? { refresh_hz } : {}) } } : {})
    },
    soft: {
      ...(spending_intent ? { spending_intent } : {}),
      ...(priorities.length ? { priorities } : {}),
      ...(color_theme ? { color_theme } : {}),
      ...(upgrade_friendly ? { upgrade_friendly } : {})
    }
  };
}

function normalizeRecommendInput(body = {}) {
  const nl = typeof body.text === 'string' && body.text.trim() ? parsePcNaturalLanguage(body.text) : { hard: {}, soft: {} };
  const baseHard = omitUndefined(body.hard || body);
  const baseSoft = omitUndefined(body.soft || body);
  const rawHard = { ...nl.hard, ...baseHard };
  const rawSoft = { ...nl.soft, ...baseSoft };
  if (nl.hard.display_target || baseHard?.display_target) {
    rawHard.display_target = { ...(nl.hard.display_target || {}), ...(baseHard?.display_target || {}) };
  }
  if (Array.isArray(baseSoft?.priorities) && nl.soft.priorities?.length) {
    rawSoft.priorities = [...new Set([...baseSoft.priorities, ...nl.soft.priorities])];
  }
  const usage = ALLOWED_USAGES.includes(rawHard.usage) ? rawHard.usage : 'gaming';
  const budgetMax = rawHard.budget_max_krw != null ? Number(rawHard.budget_max_krw) : (rawHard.budget_krw != null ? Number(rawHard.budget_krw) : 1500000);
  if (!rawHard.budget_unlimited && (!Number.isSafeInteger(budgetMax) || budgetMax < 300000 || budgetMax > 25000000)) {
    throw fail('INVALID_INPUT', 422, '예산(budget_max_krw)은 30만 원 이상 2,500만 원 이하 정수여야 합니다.');
  }
  const cpuBrand = rawHard.cpu_brand ? String(rawHard.cpu_brand).toLowerCase() : null;
  if (cpuBrand && !['amd', 'intel', 'any'].includes(cpuBrand)) {
    throw fail('INVALID_INPUT', 422, '허용되지 않는 cpu_brand입니다.');
  }
  const targetGames = normalizeGameSlugs(rawHard.target_games);
  const gameTier = ['minimum', 'recommended', 'high', 'ultra'].includes(rawHard.game_tier) ? rawHard.game_tier : 'recommended';

  const intent = ALLOWED_INTENTS.includes(rawSoft.spending_intent) ? rawSoft.spending_intent : 'balanced';
  const priorities = Array.isArray(rawSoft.priorities)
    ? rawSoft.priorities.filter(p => ALLOWED_PRIORITIES.includes(p)).slice(0, 5)
    : [];

  return {
    hard: {
      usage,
      work_subtype: rawHard.work_subtype || null,
      budget_max_krw: rawHard.budget_unlimited ? null : budgetMax,
      budget_unlimited: Boolean(rawHard.budget_unlimited),
      cpu_brand: cpuBrand === 'any' ? null : cpuBrand,
      target_games: targetGames,
      game_tier: gameTier,
      require_wifi: Boolean(rawHard.require_wifi),
      form_factor_limit: ['ATX', 'mATX', 'ITX'].includes(rawHard.form_factor_limit) ? rawHard.form_factor_limit : null,
      display_target: {
        resolution: ['1080p', '1440p', '2160p'].includes(rawHard.display_target?.resolution) ? rawHard.display_target.resolution : '1440p',
        refresh_hz: Number(rawHard.display_target?.refresh_hz) || 144
      },
      keep_owned_part_ids: (rawHard.keep_owned_part_ids && typeof rawHard.keep_owned_part_ids === 'object') ? rawHard.keep_owned_part_ids : {}
    },
    soft: {
      spending_intent: intent,
      priorities,
      upgrade_friendly: Boolean(rawSoft.upgrade_friendly),
      color_theme: ['BLACK', 'WHITE'].includes(String(rawSoft.color_theme || '').toUpperCase()) ? String(rawSoft.color_theme).toUpperCase() : null
    }
  };
}

function runBeamSearch(cat, hard, soft, weights, { minimizeCost = false } = {}) {
  const ownedMap = {};
  for (const [k, pid] of Object.entries(hard.keep_owned_part_ids || {})) {
    const found = pcCatalog.getPartById(pid);
    if (found && found.category === k) {
      ownedMap[k] = { ...found, is_owned: true };
    }
  }

  const priced = list => (list || []).filter(p => getPartPriceKrw(p) > 0);
  const wantsCompact = Array.isArray(soft.priorities) && soft.priorities.includes('compact_size');
  const wantsQuiet = Array.isArray(soft.priorities) && soft.priorities.includes('quiet');
  const isAiOr3d = hard.usage === 'coding_ai' || hard.work_subtype === '3d_ai';

  let cpus = ownedMap.cpu ? [ownedMap.cpu] : priced(cat.partsByCategory.get('cpu'));
  if (!ownedMap.cpu && hard.cpu_brand) {
    cpus = cpus.filter(c => c.brand.toLowerCase() === hard.cpu_brand);
  }

  // Allow iGPU fallback on low-budget light-gaming builds ONLY when all selected target games explicitly allow iGPU
  const allTargetGamesAllowIgpu = Array.isArray(hard.target_games) && hard.target_games.length > 0 &&
    hard.target_games.every(slug => {
      const g = cat.gamesBySlug.get(slug);
      if (!g) return false;
      const t = g.tiers[hard.game_tier] || g.tiers.recommended || g.tiers.minimum;
      return t && t.requires_discrete_gpu === false;
    });
  const lowBudgetIgpuAllowed = !ownedMap.gpu && hard.usage === 'gaming' && allTargetGamesAllowIgpu &&
    ((hard.budget_max_krw && hard.budget_max_krw <= 1100000) || minimizeCost);

  let gpus = ownedMap.gpu
    ? [ownedMap.gpu]
    : (hard.usage === 'office'
      ? [IGPU_PLACEHOLDER]
      : (lowBudgetIgpuAllowed ? [IGPU_PLACEHOLDER, ...priced(cat.partsByCategory.get('gpu'))] : priced(cat.partsByCategory.get('gpu'))));
  if (gpus.length === 1 && gpus[0].specs_json?.is_igpu) {
    cpus = cpus.filter(c => c.specs_json?.has_igpu === true);
  }

  const minRamGb = ['work', 'coding_ai', 'stream'].includes(hard.usage) ? 32 : 16;
  const rams = ownedMap.ram
    ? [ownedMap.ram]
    : priced(cat.partsByCategory.get('ram')).filter(r => r.specs_json.total_gb >= minRamGb);
  const ssds = ownedMap.storage
    ? [ownedMap.storage]
    : priced(cat.partsByCategory.get('storage'));

  // Prefer >= 1TB NVMe SSD for >= 1.5M KRW builds or non-low-budget game builds when available
  const prefer1TbSsd = !ownedMap.storage && !minimizeCost &&
    ((hard.budget_max_krw == null || hard.budget_max_krw >= 1500000) ||
      (hard.target_games?.length > 0 && (!hard.budget_max_krw || hard.budget_max_krw >= 1200000)));
  const ssds1Tb = prefer1TbSsd ? ssds.filter(s => (s.specs_json?.capacity_gb || 0) >= 1000) : [];
  const activeSsds = ssds1Tb.length > 0 ? ssds1Tb : ssds;

  // Representative best-value RAM per (memory_type, total_gb, channel) and SSD per (capacity_gb, has_dram)
  const repRamsByType = new Map();
  for (const r of rams) {
    const ch = (r.specs_json.module_count || 1) >= 2 ? 'dual' : 'single';
    const key = `${r.specs_json.memory_type}:${r.specs_json.total_gb}:${ch}`;
    if (!repRamsByType.has(key) || getPartPriceKrw(r) < getPartPriceKrw(repRamsByType.get(key))) {
      repRamsByType.set(key, r);
    }
  }
  const repSsds = [];
  const seenSsdKey = new Set();
  for (const s of [...activeSsds].sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b))) {
    const key = `${s.specs_json.capacity_gb}:${s.specs_json.has_dram}`;
    if (!seenSsdKey.has(key)) {
      seenSsdKey.add(key);
      repSsds.push(s);
    }
  }

  const stats = {
    maxCpuGaming: Math.max(100, ...cpus.map(c => c.specs_json?.gaming_index || 80)),
    maxCpuProd: Math.max(100, ...cpus.map(c => c.specs_json?.productivity_index || 80)),
    maxGpuPerf: Math.max(100, ...gpus.map(g => g.specs_json?.relative_perf_index || 60))
  };

  const res = hard.display_target?.resolution || '1440p';
  const hz = Number(hard.display_target?.refresh_hz) || 144;
  const stage1CpuGameW = hard.usage === 'gaming'
    ? ((res === '1080p' && hz >= 144) ? 0.42 : (res === '2160p' ? 0.22 : 0.32))
    : 0.22;
  const stage1GpuGameW = hard.usage === 'gaming'
    ? ((res === '1080p' && hz >= 144) ? 0.62 : (res === '2160p' ? 0.82 : 0.72))
    : (hard.usage === 'coding_ai' ? 0.38 : 0.30);

  // Stage 1: Core Combos (CPU x GPU x RAM x SSD)
  const coreCombos = [];
  for (const cpu of cpus) {
    const memTypes = cpu.specs_json.memory_types || ['DDR5'];
    const validRams = ownedMap.ram ? [ownedMap.ram] : [...repRamsByType.values()].filter(r => memTypes.includes(r.specs_json.memory_type));
    for (const gpu of gpus) {
      if (gpu.specs_json?.is_igpu && !cpu.specs_json?.has_igpu) continue;
      for (const ram of validRams) {
        for (const ssd of repSsds) {
          const corePrice = getPartPriceKrw(cpu) + getPartPriceKrw(gpu) + getPartPriceKrw(ram) + getPartPriceKrw(ssd);
          // Realistic minimum support cost (MB + PSU + Cooler + Case) matching Stage 2 tier rules
          const highBudget = !minimizeCost && (!hard.budget_max_krw || hard.budget_max_krw >= 1800000);
          const minSupportCost = (ownedMap.motherboard ? 0 : (highBudget ? 95000 : 50000)) +
            (ownedMap.psu ? 0 : (highBudget ? 102000 : 49800)) +
            (ownedMap.cooler ? 0 : 21600) +
            (ownedMap.case ? 0 : (soft.color_theme === 'WHITE' ? 110000 : 49000));
          if (hard.budget_max_krw && (corePrice + minSupportCost) > hard.budget_max_krw) continue;

          // Hard game requirements check
          if (hard.target_games?.length) {
            const gameEvals = pcCatalog.evaluateBuildGames({ cpu, gpu, ram, storage: ssd }, hard.target_games, hard.game_tier);
            if (gameEvals.some(g => !g.passed)) continue;
          }

          if (minimizeCost) {
            coreCombos.push({ cpu, gpu, ram, storage: ssd, corePrice, coreScore: -corePrice });
            continue;
          }

          const bn = calculateBottleneck(cpu, gpu, hard.usage, hard.display_target);
          const ssdOverpayPenalty = (!ownedMap.storage && (getPartPriceKrw(ssd) || 0) >= 380000 && soft.spending_intent !== 'premium' && (!hard.budget_max_krw || hard.budget_max_krw < 3000000)) ? 10 : 0;
          const ddr5Bonus = (!hard.budget_max_krw || hard.budget_max_krw >= 2000000) && ram.specs_json.memory_type === 'DDR5' ? 6 : 0;
          const dualChannelBonus = (ram.specs_json.module_count || 1) >= 2 ? 7 : 0;
          const ram32Bonus = (!hard.budget_max_krw || hard.budget_max_krw >= 2500000) && (ram.specs_json.total_gb || 16) >= 32 ? 12 : 0;
          const aiMinPerfCore = (!hard.budget_max_krw || hard.budget_max_krw >= 2800000) ? 100 : 85;
          const aiCudaCoreBonus = isAiOr3d && !gpu.specs_json.is_igpu
            ? ((gpu.specs_json.supports_cuda ? 24 : -14) + ((gpu.specs_json.vram_gb || 0) >= 12 && (gpu.specs_json.relative_perf_index || 0) >= aiMinPerfCore ? 16 : 0))
            : 0;
          const budgetSaverPenalty = soft.spending_intent === 'budget_saver' ? (corePrice / 55000) : 0;
          const coreScore = (cpu.specs_json.gaming_index || 80) * stage1CpuGameW +
            (cpu.specs_json.productivity_index || 80) * (hard.usage === 'work' ? 0.45 : (hard.usage === 'coding_ai' ? 0.36 : (hard.usage === 'gaming' ? 0.04 : 0.15))) +
            (gpu.specs_json.relative_perf_index || 16) * stage1GpuGameW +
            bn.balance_score * 25 +
            ddr5Bonus +
            dualChannelBonus +
            ram32Bonus +
            aiCudaCoreBonus +
            (ssd.specs_json.has_dram ? 3 : 0) - ssdOverpayPenalty - budgetSaverPenalty;

          coreCombos.push({ cpu, gpu, ram, storage: ssd, corePrice, coreScore });
        }
      }
    }
  }

  // Sort Stage 1 and keep top 40 diverse core combos
  coreCombos.sort((a, b) => b.coreScore - a.coreScore || a.corePrice - b.corePrice);
  const topCores = [];
  const seenCorePair = new Map();
  for (const c of coreCombos) {
    const pairKey = `${c.cpu.id}:${c.gpu.specs_json.chipset}`;
    const cnt = seenCorePair.get(pairKey) || 0;
    if (cnt >= 2) continue;
    seenCorePair.set(pairKey, cnt + 1);
    topCores.push(c);
    if (topCores.length >= 40) break;
  }

  // Stage 2: Match 12-rule compatible Motherboard, Cooler, PSU, Case
  const mbs = ownedMap.motherboard ? [ownedMap.motherboard] : priced(cat.partsByCategory.get('motherboard'));
  const coolers = ownedMap.cooler ? [ownedMap.cooler] : priced(cat.partsByCategory.get('cooler'));
  const psus = ownedMap.psu ? [ownedMap.psu] : priced(cat.partsByCategory.get('psu'));
  const cases = ownedMap.case ? [ownedMap.case] : priced(cat.partsByCategory.get('case'));

  const fullCandidates = [];
  for (const core of topCores) {
    const { cpu, gpu, ram, storage } = core;
    const allCompatMbs = mbs.filter(m =>
      m.specs_json.socket === cpu.specs_json.socket &&
      m.specs_json.memory_type === ram.specs_json.memory_type &&
      (!hard.require_wifi || m.specs_json.has_wifi) &&
      (!hard.form_factor_limit || m.specs_json.form_factor === hard.form_factor_limit || (hard.form_factor_limit === 'ATX' && m.specs_json.form_factor === 'mATX'))
    ).sort((a, b) => {
      if (wantsCompact) {
        const rankFf = ff => (ff === 'ITX' ? 0 : ff === 'mATX' ? 1 : ff === 'ATX' ? 2 : 3);
        const diff = rankFf(a.specs_json.form_factor) - rankFf(b.specs_json.form_factor);
        if (diff !== 0) return diff;
      } else if (!hard.form_factor_limit) {
        // Avoid accidental ITX board unless compact/ITX was requested
        const aItx = a.specs_json.form_factor === 'ITX' ? 1 : 0;
        const bItx = b.specs_json.form_factor === 'ITX' ? 1 : 0;
        if (aItx !== bItx) return aItx - bItx;
      }
      return getPartPriceKrw(a) - getPartPriceKrw(b);
    });
    if (!allCompatMbs.length) continue;

    // Tier-aware motherboard matching: mid/high-power CPUs or >= 1.8M builds prefer mid/high VRM boards over entry H610/A520/A620
    const needsMidVrm = !ownedMap.motherboard && !minimizeCost && (
      (cpu.specs_json.max_power_w || 65) >= 125 ||
      (cpu.specs_json.gaming_index || 80) >= 105 ||
      (!hard.budget_max_krw || hard.budget_max_krw >= 1800000)
    );
    const midHighMbs = needsMidVrm
      ? allCompatMbs.filter(m => ['mid', 'high'].includes(m.specs_json.vrm_phase_tier))
      : [];
    const compatMbs = midHighMbs.length > 0 ? midHighMbs : allCompatMbs;

    const allCompatCoolers = coolers.filter(k =>
      (k.specs_json.supported_sockets || []).includes(cpu.specs_json.socket) &&
      k.specs_json.tdp_rating_w >= cpu.specs_json.max_power_w
    ).sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b));
    if (!allCompatCoolers.length) continue;

    // Tier-aware cooler matching: >= 2.2M builds or high-TDP CPUs (>= 140W) prefer dual-tower/AIO (>= 220W TDP rating)
    const needsStrongCooler = !ownedMap.cooler && !minimizeCost && (
      (cpu.specs_json.max_power_w || 65) >= 140 ||
      (!hard.budget_max_krw || hard.budget_max_krw >= 2200000)
    );
    const strongCoolers = needsStrongCooler
      ? allCompatCoolers.filter(k => (k.specs_json.tdp_rating_w || 0) >= 220)
      : [];
    const compatCoolers = strongCoolers.length > 0 ? strongCoolers : allCompatCoolers;

    // Pick diverse cooler candidates: best-value + quietest (lowest noise_dba) + mid-tier
    const pickedCoolers = [compatCoolers[0]];
    const seenCoolerIds = new Set([compatCoolers[0].id]);
    if (wantsQuiet || soft.spending_intent === 'premium') {
      const quietest = [...compatCoolers]
        .filter(k => k.specs_json?.noise_dba != null)
        .sort((a, b) => (a.specs_json.noise_dba - b.specs_json.noise_dba) || (getPartPriceKrw(a) - getPartPriceKrw(b)))[0];
      if (quietest && !seenCoolerIds.has(quietest.id)) {
        pickedCoolers.push(quietest);
        seenCoolerIds.add(quietest.id);
      }
    }
    const midCooler = compatCoolers.length > 2 ? compatCoolers[Math.floor(compatCoolers.length / 2)] : compatCoolers[1];
    if (midCooler && !seenCoolerIds.has(midCooler.id)) {
      pickedCoolers.push(midCooler);
      seenCoolerIds.add(midCooler.id);
    }

    const peakW = cpu.specs_json.max_power_w + (gpu.specs_json.tdp_w || 0) + 75;
    const recPsuW = Math.max(gpu.specs_json.recommended_psu_w || 0, Math.ceil((peakW * 1.45) / 50) * 50, soft.upgrade_friendly ? 750 : 0);
    const compatPsus = psus.filter(p =>
      p.specs_json.wattage_w >= recPsuW &&
      (gpu.specs_json.power_connector !== '12vhpwr' || p.specs_json.has_12vhpwr)
    ).sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b));
    const fallbackPsus = compatPsus.length ? compatPsus : psus.filter(p => p.specs_json.wattage_w >= Math.ceil(peakW * 1.2)).sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b));
    if (!fallbackPsus.length) continue;

    // Prefer Tier-A Gold PSU on >= 2.0M KRW builds when available
    const tierAPsu = (!minimizeCost && (!hard.budget_max_krw || hard.budget_max_krw >= 2000000))
      ? fallbackPsus.find(p => p.specs_json.psu_tier === 'A')
      : null;
    const preferredPsu = tierAPsu || fallbackPsus[0];

    const preferCompactCase = hard.form_factor_limit === 'ITX' || hard.form_factor_limit === 'mATX' || soft.priorities.includes('compact_size');

    // Pick balanced or entry support parts within budget
    for (const mb of compatMbs.slice(0, 3)) {
      for (const cooler of pickedCoolers) {
        const psu = preferredPsu;
        const compatCases = cases.filter(x => {
          if (soft.color_theme && x.specs_json.color !== soft.color_theme) return false;
          const testParts = { cpu, gpu, motherboard: mb, ram, storage, psu, cooler, case: x };
          return checkBuildCompatibility(testParts).is_compatible;
        }).sort((a, b) => {
          if (preferCompactCase) {
            const rankCase = c => {
              const cr = caseCompactRank(c);
              if (cr <= 2) return cr; // 1: ITX-only, 2: mATX/non-ATX compact case first
              const sup = c.specs_json?.supported_form_factors || [];
              if (/eatx|e-atx/i.test(c.model_name || '') || sup.includes('E-ATX')) return 4;
              return 3;
            };
            const d = rankCase(a) - rankCase(b);
            if (d !== 0) return d;
          }
          if (wantsQuiet) {
            const aQ = /quiet|silent|저소음|방음/i.test(`${a.model_name} ${a.danawa_matched_name || ''}`) ? 0 : 1;
            const bQ = /quiet|silent|저소음|방음/i.test(`${b.model_name} ${b.danawa_matched_name || ''}`) ? 0 : 1;
            if (aQ !== bQ) return aQ - bQ;
          }
          return getPartPriceKrw(a) - getPartPriceKrw(b);
        });
        const baseFixedCost = core.corePrice + getPartPriceKrw(mb) + getPartPriceKrw(cooler) + getPartPriceKrw(psu);
        const budgetFitCase = hard.budget_max_krw
          ? compatCases.find(x => (baseFixedCost + getPartPriceKrw(x)) <= hard.budget_max_krw)
          : null;
        const pickedCase = budgetFitCase || compatCases[0] || cases.find(x => checkBuildCompatibility({ cpu, gpu, motherboard: mb, ram, storage, psu, cooler, case: x }).is_compatible);
        if (!pickedCase) continue;

        const parts = { cpu, gpu, motherboard: mb, ram, storage, psu, cooler, case: pickedCase };
        const totalKrw = computePartsTotalKrw(parts);
        if (hard.budget_max_krw && totalKrw > hard.budget_max_krw) continue;

        const compat = checkBuildCompatibility(parts);
        if (!compat.is_compatible) continue;

        const scored = scoreFullBuild(parts, totalKrw, hard, soft, weights, stats, compat);
        const gameEvals = pcCatalog.evaluateBuildGames(parts, hard.target_games, hard.game_tier);
        const { reasons, evidence } = buildReasonsAndEvidence(parts, totalKrw, hard, soft, compat, scored.bottleneck, gameEvals);

        fullCandidates.push({
          parts,
          total_reference_krw: totalKrw,
          compatibility: compat,
          bottleneck: scored.bottleneck,
          game_compatibility: gameEvals,
          reasons,
          evidence,
          missing_metrics: scored.missingMetrics,
          _total_score: minimizeCost ? (1 / Math.max(1, totalKrw)) : scored.totalScore,
          _metric_scores: scored.metricScores
        });
      }
    }
  }

  fullCandidates.sort((a, b) => minimizeCost
    ? (a.total_reference_krw - b.total_reference_krw)
    : (b._total_score - a._total_score || a.total_reference_krw - b.total_reference_krw));

  // Select Top 3 with distinct (cpu_id, gpu_chipset)
  const top = [];
  const seenCombo = new Set();
  for (const cand of fullCandidates) {
    const comboKey = `${cand.parts.cpu.id}:${cand.parts.gpu.specs_json.chipset}`;
    if (seenCombo.has(comboKey)) continue;
    seenCombo.add(comboKey);
    const rank = top.length + 1;
    const grade = cand._total_score >= 0.80 ? 'S' : cand._total_score >= 0.68 ? 'A' : 'B';
    const partsWithAlts = attachCompatibleAlternatives(cand.parts, cat);
    const whatIfSuggestions = computeWhatIfSuggestions(cand.parts, cand.total_reference_krw, hard, cat);
    const publicBuild = {
      rank,
      grade,
      total_reference_krw: cand.total_reference_krw,
      price_label: '다나와 참고가 합계 · 배송비 별도',
      parts: partsWithAlts,
      compatibility: cand.compatibility,
      bottleneck: cand.bottleneck,
      game_compatibility: cand.game_compatibility,
      reasons: cand.reasons,
      evidence: cand.evidence,
      what_if_suggestions: whatIfSuggestions,
      missing_metrics: cand.missing_metrics
    };
    const fb = buildFallbackPcExplanation(publicBuild, rank, { hard, soft });
    top.push({ ...publicBuild, ...fb });
    if (top.length === 3) break;
  }

  return top;
}

function recommendPcBuilds(rawInput = {}, profile = {}, env = process.env) {
  const cat = pcCatalog.loadCatalogSync();
  const { hard, soft } = normalizeRecommendInput(rawInput);
  const weights = computePcWeights(hard, soft, profile);

  const topBuilds = runBeamSearch(cat, hard, soft, weights);

  // Budget overrun alternatives (respects RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW)
  let budgetAlternatives = [];
  const overrunEnv = env.RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW;
  const overrunKrw = (typeof overrunEnv === 'string' && /^[1-9][0-9]*$/.test(overrunEnv)) ? Number(overrunEnv) : 200000;
  if (hard.budget_max_krw && overrunKrw > 0) {
    const baseCpuId = topBuilds[0]?.parts?.cpu?.id;
    const baseCpuScore = (topBuilds[0]?.parts?.cpu?.specs_json?.gaming_index || 0) + (topBuilds[0]?.parts?.cpu?.specs_json?.productivity_index || 0);
    const baseGpuIdx = topBuilds[0]?.parts?.gpu?.specs_json?.relative_perf_index || 0;
    const baseGpuVram = topBuilds[0]?.parts?.gpu?.specs_json?.vram_gb || 0;
    const baseGpuId = topBuilds[0]?.parts?.gpu?.id;
    const altHard = { ...hard, budget_max_krw: hard.budget_max_krw + overrunKrw };
    const altBuilds = runBeamSearch(cat, altHard, { ...soft, spending_intent: 'premium' }, weights)
      .filter(b => b.total_reference_krw > hard.budget_max_krw && b.total_reference_krw <= altHard.budget_max_krw)
      .filter(b => !(b.parts?.cpu?.id === baseCpuId && b.parts?.gpu?.id === baseGpuId))
      .filter(b => {
        const gIdx = b.parts?.gpu?.specs_json?.relative_perf_index || 0;
        const gVram = b.parts?.gpu?.specs_json?.vram_gb || 0;
        const cScore = (b.parts?.cpu?.specs_json?.gaming_index || 0) + (b.parts?.cpu?.specs_json?.productivity_index || 0);
        return gIdx >= baseGpuIdx && gVram >= baseGpuVram && (gIdx > baseGpuIdx || cScore > baseCpuScore);
      });
    if (altBuilds.length) {
      const bestAlt = altBuilds[0];
      const overKrw = bestAlt.total_reference_krw - hard.budget_max_krw;
      budgetAlternatives = [{
        over_budget_krw: overKrw,
        total_reference_krw: bestAlt.total_reference_krw,
        grade: bestAlt.grade,
        cpu_model_name: bestAlt.parts.cpu.model_name,
        gpu_model_name: bestAlt.parts.gpu.model_name,
        part_ids: Object.fromEntries(Object.entries(bestAlt.parts).map(([k, p]) => [k, p.id])),
        summary: `예산을 ${overKrw.toLocaleString('ko-KR')}원 추가하면 ${bestAlt.parts.cpu.model_name} + ${bestAlt.parts.gpu.model_name} 구성으로 업그레이드할 수 있습니다.`
      }];
    }
  }

  if (!topBuilds.length) {
    const questions = [];
    if (hard.budget_max_krw && hard.target_games?.length) {
      const unlimitedBuilds = runBeamSearch(cat, { ...hard, budget_max_krw: null, budget_unlimited: true }, { ...soft, spending_intent: 'budget_saver' }, weights, { minimizeCost: true });
      const minNeeded = unlimitedBuilds.length
        ? Math.min(...unlimitedBuilds.map(b => b.total_reference_krw))
        : null;
      const tierLabel = { minimum: '최소 사양', recommended: '권장 사양', high: '고사양(High)', ultra: '울트라(Ultra)' }[hard.game_tier] || hard.game_tier;
      if (minNeeded && minNeeded > hard.budget_max_krw) {
        questions.push(
          `선택하신 게임의 ${tierLabel} 공식 요구 사양(CPU·GPU·VRAM·RAM)을 모두 충족하는 호환 8부품 조합은 현재 다나와 참고가 기준 최소 약 ${minNeeded.toLocaleString('ko-KR')}원 이상 필요합니다.`
        );
      }
      if (hard.game_tier === 'ultra' || hard.game_tier === 'high') {
        const lowerTier = hard.game_tier === 'ultra' ? 'high' : 'recommended';
        const lowerLabel = lowerTier === 'high' ? '고사양(High 144Hz/QHD)' : '권장 사양(표준)';
        const lowerBuilds = runBeamSearch(cat, { ...hard, game_tier: lowerTier }, soft, weights);
        if (lowerBuilds.length) {
          questions.push(
            `목표 사양 티어를 '${lowerLabel}'로 한 단계 조정하시면 현재 예산(${hard.budget_max_krw.toLocaleString('ko-KR')}원) 안에서 ${lowerBuilds[0].parts.cpu.model_name} + ${lowerBuilds[0].parts.gpu.model_name} (${lowerBuilds[0].total_reference_krw.toLocaleString('ko-KR')}원) 조합을 바로 추천받을 수 있습니다.`
          );
        }
      }
    }
    if (!questions.length) {
      questions.push(
        '설정한 예산 상한에서 선택한 게임/작업의 필수 사양(RAM·VRAM·전력·소켓)을 동시에 만족하는 조합이 없습니다. 예산을 조정하거나 목표 게임 옵션 티어를 한 단계 낮춰볼까요?'
      );
    }
    return {
      policy_version: POLICY_VERSION,
      status: 'no_match',
      applied_constraints: { hard, soft },
      builds: [],
      budget_alternatives: budgetAlternatives,
      questions
    };
  }

  return {
    policy_version: POLICY_VERSION,
    status: 'recommend',
    applied_constraints: { hard, soft },
    builds: topBuilds,
    budget_alternatives: budgetAlternatives
  };
}

function resolveBuildFromPartIds(partIds = {}) {
  if (!partIds || typeof partIds !== 'object') {
    throw fail('INVALID_INPUT', 422, 'part_ids 객체가 필요합니다.');
  }
  const parts = {};
  for (const catKey of pcCatalog.CATEGORIES) {
    const rawId = partIds[catKey];
    if (rawId === 0 && catKey === 'gpu') {
      parts.gpu = IGPU_PLACEHOLDER;
      continue;
    }
    if (rawId === null || rawId === undefined) continue;
    const p = pcCatalog.getPartById(rawId);
    if (!p || p.category !== catKey) {
      throw fail('NOT_FOUND', 404, `유효하지 않은 ${catKey} 부품 ID(${rawId})입니다.`);
    }
    parts[catKey] = p;
  }
  return parts;
}

function computeSuggestedFixes(parts, cat) {
  const compat = checkBuildCompatibility(parts);
  if (compat.is_compatible) return [];
  const order = ['motherboard', 'ram', 'cooler', 'psu', 'case', 'cpu'];
  const working = { ...parts };
  const fixes = [];

  for (const catKey of order) {
    const curIssues = checkBuildCompatibility(working).issues.filter(i => i.severity === 'error');
    if (!curIssues.length) break;
    if (!curIssues.some(i => i.affected.includes(catKey))) continue;
    if (working[catKey]?.is_owned) continue;

    const pool = cat.partsByCategory.get(catKey) || [];
    const candidate = pool
      .filter(cand => {
        if (!(getPartPriceKrw(cand) > 0)) return false;
        const testParts = { ...working, [catKey]: cand };
        const afterErrors = checkBuildCompatibility(testParts).issues.filter(i => i.severity === 'error' && i.affected.includes(catKey));
        return afterErrors.length === 0;
      })
      .sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b))[0];

    if (candidate && candidate.id !== working[catKey]?.id) {
      working[catKey] = candidate;
      fixes.push({
        category: catKey,
        recommended_part_id: candidate.id,
        model_name: candidate.model_name,
        amount_krw: getPartPriceKrw(candidate),
        reason: `${catKey.toUpperCase()} 호환성 자동 해결`
      });
    }
  }
  return fixes;
}

function swapBuildPart({ part_ids, swap_category, target_part_id = null, direction = null, auto_fix = false, auto_fix_all = false, keep_owned_part_ids = {}, target_games = [], game_tier = 'recommended' } = {}) {
  const cat = pcCatalog.loadCatalogSync();
  const category = String(swap_category || '').toLowerCase();
  if (!pcCatalog.CATEGORIES.includes(category)) {
    throw fail('INVALID_INPUT', 422, '유효하지 않은 swap_category입니다.');
  }
  const parts = resolveBuildFromPartIds(part_ids);
  const ownedIds = keep_owned_part_ids && typeof keep_owned_part_ids === 'object' ? keep_owned_part_ids : {};
  for (const [k, pid] of Object.entries(ownedIds)) {
    if (k !== category && parts[k] && String(parts[k].id) === String(pid)) {
      parts[k] = { ...parts[k], is_owned: true };
    }
  }
  const currentPart = parts[category];
  const pool = cat.partsByCategory.get(category) || [];

  let nextPart = null;
  if (target_part_id !== null && target_part_id !== undefined) {
    nextPart = target_part_id === 0 && category === 'gpu' ? IGPU_PLACEHOLDER : pcCatalog.getPartById(target_part_id);
    if (!nextPart || nextPart.category !== category) {
      throw fail('NOT_FOUND', 404, '교체 대상 부품을 찾을 수 없습니다.');
    }
  } else if (auto_fix) {
    const compatList = pool
      .filter(cand => checkBuildCompatibility({ ...parts, [category]: cand }).is_compatible)
      .sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b));
    nextPart = compatList[0] || null;
  } else if (direction === 'cheaper' || direction === 'better') {
    const curPrice = getPartPriceKrw(currentPart) || 0;
    const compatList = pool.filter(cand => cand.id !== currentPart?.id && getPartPriceKrw(cand) > 0 && checkBuildCompatibility({ ...parts, [category]: cand }).is_compatible);
    if (direction === 'cheaper') {
      nextPart = compatList.filter(c => getPartPriceKrw(c) < curPrice).sort((a, b) => getPartPriceKrw(b) - getPartPriceKrw(a))[0] || null;
    } else {
      nextPart = compatList.filter(c => getPartPriceKrw(c) > curPrice).sort((a, b) => getPartPriceKrw(a) - getPartPriceKrw(b))[0] || null;
    }
  } else {
    throw fail('INVALID_INPUT', 422, 'target_part_id, direction(cheaper|better), 또는 auto_fix가 필요합니다.');
  }

  if (!nextPart) {
    throw fail('NOT_FOUND', 404, '호환 조건을 만족하는 교체 대안 부품이 없습니다.');
  }

  const updatedParts = { ...parts, [category]: nextPart };
  let appliedFixes = [];
  const suggestedFixes = computeSuggestedFixes(updatedParts, cat);
  if (auto_fix_all && suggestedFixes.length > 0) {
    for (const f of suggestedFixes) {
      const p = pcCatalog.getPartById(f.recommended_part_id);
      if (p) {
        updatedParts[f.category] = p;
        appliedFixes.push(f);
      }
    }
  }

  const compat = checkBuildCompatibility(updatedParts);
  const bn = calculateBottleneck(updatedParts.cpu, updatedParts.gpu);
  const totalKrw = computePartsTotalKrw(updatedParts);
  const normalizedTargetGames = normalizeGameSlugs(target_games);
  const gameCompatibility = normalizedTargetGames.length
    ? pcCatalog.evaluateBuildGames(updatedParts, normalizedTargetGames, game_tier)
    : [];

  return {
    swapped_category: category,
    previous_part_id: currentPart?.id ?? null,
    new_part: nextPart,
    applied_fixes: appliedFixes,
    suggested_fixes: compat.is_compatible ? [] : computeSuggestedFixes(updatedParts, cat),
    total_reference_krw: totalKrw,
    parts: attachCompatibleAlternatives(updatedParts, cat),
    compatibility: compat,
    bottleneck: bn,
    game_compatibility: gameCompatibility
  };
}

// Owned PC parts diagnosis (KEEP / REPLACE / CLARIFY contract)
function diagnoseOwnedPc(ownedDevices = [], { target_games = [], game_tier = 'recommended' } = {}) {
  const pcCats = new Set(['cpu', 'gpu', 'ram', 'ssd', 'storage', 'motherboard', 'psu', 'case', 'cooler']);
  const relevant = (ownedDevices || []).filter(d => pcCats.has(String(d.category || '').toLowerCase()));

  const matchedEntries = [];
  const matchedByCat = {};
  const partVerdicts = [];
  const keepPartIds = {};

  for (const d of relevant) {
    const rawCat = String(d.category).toLowerCase();
    const catKey = rawCat === 'ssd' ? 'storage' : rawCat;
    const refId = d.manual_specs_json?._pc_part_ref?.part_id;
    const matched = (refId ? pcCatalog.getPartById(refId) : null) ||
      pcCatalog.findPartByNameOrCode(catKey, `${d.manual_brand || ''} ${d.manual_model_name || ''} ${d.manual_model_number || ''}`);

    if (!matched) {
      const bStr = String(d.manual_brand || '').trim();
      const mStr = String(d.manual_model_name || '').trim();
      const displayModel = bStr && !mStr.toLowerCase().startsWith(bStr.toLowerCase())
        ? `${bStr} ${mStr}`.trim()
        : (mStr || bStr || '미확인 부품');
      partVerdicts.push({
        owned_device_id: d.id || null,
        category: catKey,
        model_name: displayModel,
        decision: 'CLARIFY',
        matched_part_id: null,
        reason: '정확한 세부 모델명(소켓·전력·크기)을 카탈로그에서 특정할 수 없어 추가 확인이 필요합니다.'
      });
      continue;
    }
    const ownedPart = { ...matched, is_owned: true, owned_device_id: d.id || null };
    matchedEntries.push({ catKey, part: ownedPart });
    (matchedByCat[catKey] = matchedByCat[catKey] || []).push(ownedPart);
  }

  const partRank = (catKey, p) => {
    const s = p.specs_json || {};
    if (catKey === 'cpu') return s.gaming_index || 0;
    if (catKey === 'gpu') return s.relative_perf_index || 0;
    if (catKey === 'ram') return s.total_gb || 0;
    if (catKey === 'storage') return s.capacity_gb || 0;
    return p.id || 0;
  };
  const resolvedParts = {};
  for (const [catKey, list] of Object.entries(matchedByCat)) {
    const primary = [...list].sort((a, b) => partRank(catKey, b) - partRank(catKey, a))[0];
    if (catKey === 'ram' && list.length > 1) {
      const totalGb = list.reduce((sum, item) => sum + (Number(item.specs_json?.total_gb) || 0), 0);
      resolvedParts.ram = { ...primary, specs_json: { ...primary.specs_json, total_gb: totalGb } };
    } else {
      resolvedParts[catKey] = primary;
    }
  }
  const totalOwnedRamGb = resolvedParts.ram?.specs_json?.total_gb || 0;

  const bn = calculateBottleneck(resolvedParts.cpu, resolvedParts.gpu);
  const gameEvals = pcCatalog.evaluateBuildGames(resolvedParts, normalizeGameSlugs(target_games), game_tier);
  const failedCpuGame = gameEvals.find(g => !g.checks.cpu.passed);
  const failedGpuGame = gameEvals.find(g => !g.checks.gpu.passed || !g.checks.vram.passed);

  for (const { catKey, part } of matchedEntries) {
    let decision = 'KEEP';
    let reason = '현재 스펙과 호환성이 충분하여 그대로 유지(재사용) 가능합니다.';

    if (catKey === 'cpu') {
      if (failedCpuGame) {
        decision = 'REPLACE';
        reason = `${failedCpuGame.title_ko} ${failedCpuGame.evaluated_tier.toUpperCase()} 요구 사양에 CPU 성능이 미달합니다.`;
      } else if (bn.status === 'cpu_bottleneck' && bn.percentage >= 12) {
        decision = 'REPLACE';
        reason = bn.message;
      } else if (part.specs_json.socket === 'AM4') {
        decision = 'KEEP';
        reason = '현역 사용 가능하나, 추후 메인보드·DDR5 전환 시 함께 교체 대상입니다.';
      }
    } else if (catKey === 'gpu') {
      if (failedGpuGame) {
        decision = 'REPLACE';
        reason = `${failedGpuGame.title_ko} ${failedGpuGame.evaluated_tier.toUpperCase()} 요구 사양(GPU 성능 또는 VRAM)에 미달합니다.`;
      }
    } else if (catKey === 'ram') {
      if (totalOwnedRamGb < 16) {
        decision = 'REPLACE';
        reason = '최신 게임·작업 권장 메모리(16GB 이상)에 미달합니다.';
      }
    }

    if (decision === 'KEEP' && keepPartIds[catKey] === undefined) {
      keepPartIds[catKey] = part.id;
    }

    partVerdicts.push({
      owned_device_id: part.owned_device_id,
      category: catKey,
      model_name: part.model_name,
      matched_part_id: part.id,
      decision,
      reason
    });
  }

  const overall = partVerdicts.some(v => v.decision === 'REPLACE')
    ? 'REPLACE'
    : (partVerdicts.some(v => v.decision === 'CLARIFY') ? 'CLARIFY' : (partVerdicts.length ? 'KEEP' : 'CLARIFY'));
  const replaceItems = partVerdicts.filter(v => v.decision === 'REPLACE').map(v => v.category.toUpperCase());
  const summaryMessage = overall === 'REPLACE'
    ? `목표 게임/작업 기준 ${replaceItems.join(', ')} 부품 성능이 부족해 업그레이드를 권장합니다. 나머지 KEEP 부품은 그대로 유지할 수 있습니다.`
    : (overall === 'CLARIFY'
      ? '일부 부품의 정확한 모델명을 확인하면 더 정확한 호환성·업그레이드 판정을 받을 수 있습니다.'
      : (bn?.message || '보유 중인 부품 모두 목표 환경에서 충분한 성능을 냅니다.'));

  return {
    overall_decision: overall,
    summary_message: summaryMessage,
    part_verdicts: partVerdicts,
    keep_owned_part_ids: keepPartIds,
    bottleneck: bn,
    game_compatibility: gameEvals
  };
}

module.exports = {
  POLICY_VERSION,
  ALLOWED_REASON_CODES,
  IGPU_PLACEHOLDER,
  computePartsTotalKrw,
  normalizeGameSlugs,
  parsePcNaturalLanguage,
  calculateBottleneck,
  checkBuildCompatibility,
  computePcWeights,
  recommendPcBuilds,
  resolveBuildFromPartIds,
  swapBuildPart,
  diagnoseOwnedPc,
  buildReasonsAndEvidence,
  validatePcAiExplanation,
  buildFallbackPcExplanation
};
