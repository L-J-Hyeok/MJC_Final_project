'use strict';
const { fail, id } = require('./smartphone-catalog');
const catalogPerformance = require('./catalog-performance');
const { parseWaterResistanceRank } = require('./nl-parser');

const common = ['weight_g', 'reference_price'];
const fieldsByCategory = {
  smartphone: [
    'chipset', 'os', 'screen_inches', 'refresh_hz', 'storage_gb', 'ram_gb', 'battery_mah',
    'supports_5g', 'wireless_charging',
    'main_camera_mp', 'ultrawide_camera_mp', 'telephoto_cameras', 'optical_zoom_x', 'front_camera_mp', 'ois'
  ],
  tablet: ['chipset', 'screen_inches', 'display', 'storage_gb', 'ram_gb', 'connectivity', 'pen_supported',
    'keyboard_supported', 'battery_wh', 'battery_mah'],
  laptop: ['cpu', 'gpu', 'ram_gb', 'storage_gb', 'storage_type', 'display', 'screen_inches', 'refresh_hz',
    'battery_wh', 'os', 'ports'],
  smartwatch: ['compatible_os', 'sensors', 'gps', 'case_size_mm', 'screen_inches', 'display', 'battery_mah',
    'water_resistance', 'connectivity'],
  earbuds: ['anc', 'driver', 'codecs', 'latency_ms', 'battery_hours', 'battery_condition', 'wireless_charging',
    'water_resistance', 'connectivity', 'bluetooth_version'],
  speaker: ['power_w', 'connectivity', 'audio_configuration', 'audio_formats', 'power_supply', 'battery_hours',
    'battery_condition', 'water_resistance', 'bluetooth_version', 'dimensions_mm']
};

function parseSelections(value) {
  if (typeof value !== 'string' || value.length > 128) throw fail();
  const pairs = value.split(',');
  if (pairs.length < 2 || pairs.length > 3 || new Set(pairs).size !== pairs.length) throw fail();
  return pairs.map(pair => {
    const parts = pair.split(':');
    if (parts.length !== 2) throw fail();
    return { modelId: id(parts[0]), skuId: id(parts[1]) };
  });
}

// 망원 카메라 데이터(배열 또는 문자열 혼재)를 일관된 요약 문자열과 최대 광학 줌 배율로 정규화
function normalizeTelephotoSpec(details) {
  if (!details || typeof details !== 'object') {
    return { summary: null, maxOpticalZoomX: null };
  }
  const raw = details.telephoto_cameras;
  let summary = null;
  let maxOpticalZoomX = null;

  if (Array.isArray(raw) && raw.length > 0) {
    const parts = [];
    for (const cam of raw) {
      if (typeof cam === 'string' && cam.trim()) {
        parts.push(cam.trim());
        const zoomMatch = cam.match(/(\d+(?:\.\d+)?)\s*(?:x|배)/i);
        if (zoomMatch) {
          const z = Number(zoomMatch[1]);
          if (Number.isFinite(z) && z > 1) maxOpticalZoomX = Math.max(maxOpticalZoomX || 0, z);
        }
      } else if (cam && typeof cam === 'object') {
        const seg = [];
        if (Number.isFinite(Number(cam.mp)) && Number(cam.mp) > 0) seg.push(`${Number(cam.mp)}MP`);
        if (Number.isFinite(Number(cam.optical_zoom_x)) && Number(cam.optical_zoom_x) > 0) {
          const z = Number(cam.optical_zoom_x);
          seg.push(`광학 ${z}배`);
          maxOpticalZoomX = Math.max(maxOpticalZoomX || 0, z);
        }
        if (seg.length) parts.push(seg.join(' '));
      }
    }
    if (parts.length) summary = parts.join(', ');
  } else if (typeof raw === 'string' && raw.trim()) {
    summary = raw.trim();
    const zoomMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:x|배)/i);
    if (zoomMatch) {
      const z = Number(zoomMatch[1]);
      if (Number.isFinite(z) && z > 1) maxOpticalZoomX = z;
    }
  }

  if (maxOpticalZoomX === null && Number.isFinite(Number(details.optical_zoom)) && Number(details.optical_zoom) > 0) {
    maxOpticalZoomX = Number(details.optical_zoom);
    if (!summary) summary = `광학 ${maxOpticalZoomX}배`;
  }

  return { summary, maxOpticalZoomX };
}

function parseBluetoothVersion(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const match = val.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

function extractFieldValue(category, { model, sku }, key) {
  const specs = model?.specifications || {};
  const details = specs.details && typeof specs.details === 'object' ? specs.details : {};
  const options = sku?.options || {};

  if (key === 'weight_g') return options.weight_g ?? model.weight_g ?? details.weight_g ?? null;
  if (key === 'reference_price') return sku?.reference_price ?? null;

  if (category === 'smartphone') {
    if (key === 'main_camera_mp') return details.main_camera_mp ?? null;
    if (key === 'ultrawide_camera_mp') return details.ultrawide_camera_mp ?? null;
    if (key === 'front_camera_mp') return details.front_camera_mp ?? null;
    if (key === 'telephoto_cameras') return normalizeTelephotoSpec(details).summary;
    if (key === 'optical_zoom_x') return normalizeTelephotoSpec(details).maxOpticalZoomX;
    if (key === 'ois') return typeof details.ois === 'boolean' ? details.ois : null;
  }

  return sku?.[key] ?? options[key] ?? specs[key] ?? details[key] ?? null;
}

function buildNumericVerdict(values, skuIds, { higherIsBetter, basis }) {
  const nums = values.map(v => (v === null || v === undefined || v === '' ? null : Number(v)));
  if (nums.some(n => n === null || !Number.isFinite(n))) {
    return {
      status: 'not_comparable',
      leader_indices: [],
      leader_sku_ids: [],
      basis: '일부 비교 대상의 사양 정보가 없어 우열을 판정할 수 없습니다.'
    };
  }
  const maxVal = Math.max(...nums);
  const minVal = Math.min(...nums);
  if (maxVal === minVal) {
    return {
      status: 'tie',
      leader_indices: [],
      leader_sku_ids: [],
      basis: '비교 대상의 수치가 동등합니다.'
    };
  }
  const target = higherIsBetter ? maxVal : minVal;
  const leaderIndices = nums.reduce((acc, n, idx) => (n === target ? [...acc, idx] : acc), []);
  const leaderSkuIds = leaderIndices.map(idx => skuIds[idx]);
  const status = skuIds.length === 2 && leaderIndices.length === 1
    ? (leaderIndices[0] === 0 ? 'a_leads' : 'b_leads')
    : 'leader';
  return {
    status,
    leader_indices: leaderIndices,
    leader_sku_ids: leaderSkuIds,
    basis
  };
}

function buildBooleanVerdict(values, skuIds, basis) {
  if (values.some(v => typeof v !== 'boolean')) {
    return {
      status: 'not_comparable',
      leader_indices: [],
      leader_sku_ids: [],
      basis: '지원 여부가 확인되지 않은 기기가 있어 우열을 판정할 수 없습니다.'
    };
  }
  const hasTrue = values.includes(true);
  const hasFalse = values.includes(false);
  if (!hasTrue || !hasFalse) {
    return {
      status: 'tie',
      leader_indices: [],
      leader_sku_ids: [],
      basis: hasTrue ? '비교 대상 모두 해당 기능을 지원합니다.' : '비교 대상 모두 해당 기능을 미지원합니다.'
    };
  }
  const leaderIndices = values.reduce((acc, v, idx) => (v === true ? [...acc, idx] : acc), []);
  const leaderSkuIds = leaderIndices.map(idx => skuIds[idx]);
  const status = skuIds.length === 2 && leaderIndices.length === 1
    ? (leaderIndices[0] === 0 ? 'a_leads' : 'b_leads')
    : 'leader';
  return {
    status,
    leader_indices: leaderIndices,
    leader_sku_ids: leaderSkuIds,
    basis
  };
}

function evaluateFieldVerdict(key, values, items) {
  const skuIds = items.map(item => String(item.sku.sku_id));

  // 1. 정형 수치: 높을수록 유리
  const higherBetterMap = {
    storage_gb: '정형 저장 용량(GB) 수치 기준',
    ram_gb: '정형 메모리(RAM, GB) 수치 기준',
    refresh_hz: '최대 화면 주사율(Hz) 수치 기준',
    power_w: '정격 출력(W) 수치 기준',
    optical_zoom_x: '광학 줌 배율 기준 (전체 카메라 화질 종합 우열 아님)',
    battery_mah: '배터리 정격 용량(mAh) 기준 (실사용 시간과 다를 수 있음)',
    battery_wh: '배터리 정격 에너지(Wh) 기준 (실사용 시간과 다를 수 있음)'
  };
  if (Object.hasOwn(higherBetterMap, key)) {
    return buildNumericVerdict(values, skuIds, { higherIsBetter: true, basis: higherBetterMap[key] });
  }

  // 2. 정형 수치: 낮을수록 유리
  if (key === 'weight_g') {
    return buildNumericVerdict(values, skuIds, { higherIsBetter: false, basis: '가벼운 무게(g) 기준' });
  }
  if (key === 'latency_ms') {
    return buildNumericVerdict(values, skuIds, { higherIsBetter: false, basis: '낮은 오디오 지연 시간(ms) 기준' });
  }

  // 3. 기능 지원 여부 (지원 > 미지원)
  const booleanFeatureMap = {
    pen_supported: '스타일러스 펜 공식 지원 여부 기준',
    keyboard_supported: '전용 키보드 공식 지원 여부 기준',
    anc: '액티브 노이즈 캔슬링(ANC) 지원 여부 기준',
    gps: '단독 GPS 내장 여부 기준',
    wireless_charging: '무선 충전 지원 여부 기준',
    supports_5g: '5G 네트워크 지원 여부 기준',
    ois: '광학 손떨림 보정(OIS) 지원 여부 기준'
  };
  if (Object.hasOwn(booleanFeatureMap, key)) {
    return buildBooleanVerdict(values, skuIds, booleanFeatureMap[key]);
  }

  // 4. 버전 / 등급 정형 비교
  if (key === 'bluetooth_version') {
    return buildNumericVerdict(values.map(parseBluetoothVersion), skuIds, {
      higherIsBetter: true,
      basis: 'Bluetooth 규격 버전 기준'
    });
  }
  if (key === 'water_resistance') {
    return buildNumericVerdict(values.map(parseWaterResistanceRank), skuIds, {
      higherIsBetter: true,
      basis: '공식 방수·방진(IP/ATM) 등급 기준'
    });
  }

  // 5. 동일 시험 조건이 확인된 배터리 사용 시간만 비교 허용
  if (key === 'battery_hours') {
    const conditions = items.map(({ model, sku }) => {
      const c = sku?.options?.battery_condition ?? model?.specifications?.battery_condition ?? null;
      return typeof c === 'string' && c.trim() ? c.trim() : null;
    });
    const sameCondition = conditions.every(Boolean) && new Set(conditions).size === 1;
    if (!sameCondition) {
      return {
        status: 'not_comparable',
        leader_indices: [],
        leader_sku_ids: [],
        basis: '배터리 사용 시간 측정 조건이 다르거나 확인되지 않아 직접 우열을 판정할 수 없습니다.'
      };
    }
    return buildNumericVerdict(values, skuIds, {
      higherIsBetter: true,
      basis: `동일 측정 조건(${conditions[0]}) 기준 최대 사용 시간`
    });
  }

  // 6. 프로세서/GPU: 명칭만으로 우열을 단정하지 않고 동일 프로토콜 실측(performance_comparisons)으로만 판정
  if (['chipset', 'cpu', 'gpu'].includes(key)) {
    return {
      status: 'not_comparable',
      leader_indices: [],
      leader_sku_ids: [],
      basis: '프로세서·GPU 명칭만으로 우열을 단정하지 않으며, 동일 기준 실측 성능 항목에서 비교합니다.'
    };
  }

  // 7. 카메라 화소·구성: 화소 수만으로 종합 화질 우열 판정 금지
  if (['main_camera_mp', 'ultrawide_camera_mp', 'telephoto_cameras', 'front_camera_mp'].includes(key)) {
    return {
      status: 'not_comparable',
      leader_indices: [],
      leader_sku_ids: [],
      basis: '카메라 화소·렌즈 사양 차이만 표시하며, 근거 없이 종합 화질 우열을 판정하지 않습니다.'
    };
  }

  // 8. 사용 목적에 따라 장단점이 달라지는 항목 (화면 크기, OS, 가격, 형태 등)
  return {
    status: 'not_comparable',
    leader_indices: [],
    leader_sku_ids: [],
    basis: '사용 목적이나 환경에 따라 선호가 달라 객관적 우열을 단정하지 않습니다.'
  };
}

function compare(category, items, options = {}) {
  const performanceMeasurements = Array.isArray(options.performanceMeasurements)
    ? options.performanceMeasurements
    : [];

  const fields = [...(fieldsByCategory[category] || []), ...common].map(key => {
    const values = items.map(item => extractFieldValue(category, item, key));
    const verdict = evaluateFieldVerdict(key, values, items);
    return {
      key,
      values,
      has_unknown: values.includes(null),
      higher_sku_ids: verdict.leader_sku_ids,
      verdict
    };
  });

  const performance_comparisons = catalogPerformance.compareMultipleMeasurements(
    performanceMeasurements,
    items,
    { isSmartphone: category === 'smartphone' }
  );

  const comparableFieldCount = fields.filter(f => f.verdict.status !== 'not_comparable').length;
  const comparablePerfCount = performance_comparisons.filter(p => p.verdict.status !== 'not_comparable').length;

  return {
    category,
    items,
    fields,
    performance_comparisons,
    summary: {
      personalization_applied: false,
      comparable_field_count: comparableFieldCount,
      performance_protocol_count: comparablePerfCount
    }
  };
}

module.exports = {
  fieldsByCategory,
  parseSelections,
  normalizeTelephotoSpec,
  evaluateFieldVerdict,
  compare
};
