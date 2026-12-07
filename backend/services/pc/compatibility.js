'use strict';

const { clamp01 } = require('../scoring-utils');

// PC-FIT 12대 물리·전력 호환성 검증 및 CPU-GPU 병목 계산 엔진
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
      const supRad = Array.isArray(xs.supported_radiators)
        ? xs.supported_radiators
        : (Number(xs.max_radiator_mm) > 0 ? [120, 240, 280, 360].filter(r => r <= Number(xs.max_radiator_mm)) : [240]);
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
  if (ssd && mb && (ms.m2_slots ?? 1) < 1) {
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
module.exports = {
  calculateBottleneck,
  checkBuildCompatibility
};
