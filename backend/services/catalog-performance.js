'use strict';
const { createHash } = require('node:crypto');
const { Op } = require('sequelize');

// 공통 카탈로그(태블릿·노트북·스마트워치·무선이어폰·스피커) 검증 실측 성능 정규화·조회·비교 서비스
const TABLE = 'catalog_performance_measurements';
const CATEGORIES = ['tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'];
const EVIDENCE_KINDS = ['device_measured', 'chipset_reference'];
const CHIPSET_REFERENCE_METRICS = new Set(['cpu', 'cpu_single', 'cpu_multi', 'gpu']);
const GRAPHICS_APIS = new Set(['metal', 'vulkan', 'opencl', 'dx12', 'cuda']);

const METRICS = {
  cpu: { score: 1e9 },
  cpu_single: { score: 1e9 },
  cpu_multi: { score: 1e9 },
  gpu: { score: 1e9, fps: 10000 },
  sustained: { score: 1e9, fps: 10000 },
  camera_photo: { score: 1e9 },
  camera_video: { score: 1e9 },
  battery_runtime: { minutes: 43200 },
  anc_attenuation: { db: 100 }
};

const TEXT_FIELDS = {
  method_name: 120,
  method_version: 80,
  test_conditions: 500,
  device_settings: 500,
  source_name: 120,
  source_url: 2048
};

const fail = code => { throw Object.assign(new Error(code), { code }); };
const digest = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// protocol_key에는 evidence_kind와 graphics_api를 포함해 서로 다른 기준(칩셋 참고 vs 기기 실측, Metal vs Vulkan 등)의 혼합 비교를 원천 차단
const protocolKey = row => digest([
  row.category_code,
  row.metric,
  row.unit,
  row.evidence_kind || 'device_measured',
  row.graphics_api || null,
  row.method_name,
  row.method_version,
  row.test_conditions,
  row.device_settings,
  row.source_name
]);

const observationKey = row => digest([
  row.category_code,
  String(row.model_id),
  row.sku_id == null ? null : String(row.sku_id),
  protocolKey(row),
  row.source_url,
  row.measured_on
]);

function id(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) ||
      BigInt(value) > 18446744073709551615n) fail('INVALID_PERFORMANCE_ID');
  return value;
}

function dateOnly(value, today) {
  const d = new Date(value);
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(+d) || d.toISOString().slice(0, 10) !== value || value > today || value < '1000-01-01') {
    fail('INVALID_PERFORMANCE_DATE');
  }
  return value;
}

function normalizeMeasurement(input, now = new Date(), { allowUnknownMeasuredOn = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_PERFORMANCE_FIELD');
  const category_code = typeof input.category_code === 'string' ? input.category_code.trim().toLowerCase() : '';
  if (!CATEGORIES.includes(category_code)) fail('INVALID_PERFORMANCE_CATEGORY');

  const row = { category_code };
  for (const [field, max] of Object.entries(TEXT_FIELDS)) {
    const value = typeof input[field] === 'string' ? input[field].trim().normalize('NFC') : '';
    if (!value || [...value].length > max || /[\x00-\x1f\x7f]/.test(value)) fail('INVALID_PERFORMANCE_FIELD');
    row[field] = value;
  }

  const url = URL.canParse(row.source_url) ? new URL(row.source_url) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password) fail('INVALID_PERFORMANCE_SOURCE');
  url.hash = '';
  row.source_url = url.href;
  if (row.source_url.length > TEXT_FIELDS.source_url) fail('INVALID_PERFORMANCE_SOURCE');

  const { metric, unit, measured_value: value } = input;
  const limits = typeof metric === 'string' && Object.hasOwn(METRICS, metric) ? METRICS[metric] : {};
  const limit = typeof unit === 'string' && Object.hasOwn(limits, unit) ? limits[unit] : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || !limit || value < 0.000001 ||
      value > limit || Number(value.toFixed(6)) !== value) fail('INVALID_PERFORMANCE_VALUE');

  const evidence_kind = input.evidence_kind == null ? 'device_measured' : String(input.evidence_kind).trim().toLowerCase();
  if (!EVIDENCE_KINDS.includes(evidence_kind)) fail('INVALID_PERFORMANCE_KIND');
  if (evidence_kind === 'chipset_reference' && !CHIPSET_REFERENCE_METRICS.has(metric)) {
    fail('INVALID_PERFORMANCE_KIND');
  }

  let graphics_api = null;
  if (input.graphics_api !== undefined && input.graphics_api !== null && input.graphics_api !== '') {
    const api = String(input.graphics_api).trim().toLowerCase();
    if (!GRAPHICS_APIS.has(api)) fail('INVALID_PERFORMANCE_GRAPHICS_API');
    graphics_api = api;
  }

  Object.assign(row, {
    metric,
    unit,
    measured_value: value,
    evidence_kind,
    graphics_api,
    model_id: id(String(input.model_id)),
    sku_id: input.sku_id == null ? null : id(String(input.sku_id)),
    verification_status: input.verification_status ?? 'pending'
  });

  if (!['pending', 'verified', 'rejected'].includes(row.verification_status)) fail('INVALID_PERFORMANCE_STATUS');
  const today = now.toISOString().slice(0, 10);
  row.measured_on = allowUnknownMeasuredOn && input.measured_on == null ? null : dateOnly(input.measured_on, today);
  row.checked_on = dateOnly(input.checked_on, today);
  if (row.measured_on && row.checked_on < row.measured_on) fail('INVALID_PERFORMANCE_DATE');

  row.protocol_key = protocolKey(row);
  row.observation_key = observationKey(row);
  return row;
}

// 내부 검증 입력 진입점: 검토자 승인(reviewed: true)과 모델번호·SKU 일치 검증 필수
async function storeMeasurement(db, input, { reviewed = false, now } = {}) {
  const row = normalizeMeasurement(input, now);
  if (row.verification_status === 'verified' && reviewed !== true) fail('PERFORMANCE_REVIEW_REQUIRED');
  if (typeof input.model_number !== 'string' || !input.model_number.trim()) fail('PERFORMANCE_MODEL_MISMATCH');

  return db.transaction(async transaction => {
    const model = await db.models.catalog_models.findByPk(row.model_id, { transaction, lock: transaction.LOCK.UPDATE });
    if (
      !model ||
      model.category_code !== row.category_code ||
      (model.verification_status !== 'verified' && row.verification_status === 'verified') ||
      model.model_number?.toUpperCase() !== input.model_number.trim().toUpperCase()
    ) {
      fail('PERFORMANCE_MODEL_MISMATCH');
    }
    if (row.sku_id) {
      const sku = await db.models.catalog_skus.findByPk(row.sku_id, { transaction, lock: transaction.LOCK.UPDATE });
      if (
        !sku ||
        String(sku.model_id) !== row.model_id ||
        sku.category_code !== row.category_code ||
        (sku.verification_status !== 'verified' && row.verification_status === 'verified')
      ) {
        fail('PERFORMANCE_SKU_MISMATCH');
      }
    }
    return db.models[TABLE].create(row, { transaction });
  });
}

function productModelId(product) {
  return product?.model_id != null ? String(product.model_id) : (product?.smartphone_id != null ? String(product.smartphone_id) : null);
}

function productSkuId(product) {
  return product?.sku_id != null ? String(product.sku_id) : (product?.variant_id != null ? String(product.variant_id) : null);
}

function measurementsFor(rows, product) {
  const mId = productModelId(product);
  const sId = productSkuId(product);
  if (!mId) return [];
  const byProtocol = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row.verification_status !== 'verified' || String(row.model_id) !== mId) continue;
    if (row.sku_id != null && sId != null && String(row.sku_id) !== sId) continue;
    if (row.sku_id != null && sId == null) continue;
    // 동일 프로토콜에서 SKU 정밀 실측이 모델 공통 실측보다 우선
    const previous = byProtocol.get(row.protocol_key);
    if (!previous || (previous.sku_id == null && row.sku_id != null)) {
      byProtocol.set(row.protocol_key, row);
    }
  }
  return [...byProtocol.values()];
}

async function loadVerified(db, category, products) {
  const model = db?.models?.[TABLE];
  if (!model || !CATEGORIES.includes(category)) return [];
  const ids = [...new Set((Array.isArray(products) ? products : []).map(productModelId).filter(Boolean))];
  if (!ids.length) return [];
  try {
    const rows = await model.findAll({
      where: {
        category_code: category,
        model_id: { [Op.in]: ids },
        verification_status: 'verified'
      },
      raw: true,
      order: [['measured_on', 'DESC'], ['id', 'DESC']]
    });
    return rows.filter(row => {
      try {
        const canonical = normalizeMeasurement({
          ...row,
          model_id: String(row.model_id),
          sku_id: row.sku_id == null ? null : String(row.sku_id),
          measured_value: Number(row.measured_value)
        });
        return canonical.protocol_key === row.protocol_key && canonical.observation_key === row.observation_key;
      } catch (error) {
        if (!error.code?.startsWith('INVALID_PERFORMANCE_')) throw error;
        return false;
      }
    });
  } catch (error) {
    // 003 마이그레이션 적용 전에도 기존 추천·비교 기능이 정상 동작하도록 빈 배열 반환
    if (['ER_NO_SUCH_TABLE', '42P01'].includes(error.original?.code || error.code)) return [];
    throw error;
  }
}

function compareMeasurements(rows, owned, candidate) {
  const left = measurementsFor(rows, owned);
  const right = measurementsFor(rows, candidate);
  const comparisons = right.flatMap(measurement => {
    const baseline = left.find(item => item.protocol_key === measurement.protocol_key);
    if (!baseline) return [];
    const current = Number(baseline.measured_value);
    const next = Number(measurement.measured_value);
    if (!Number.isFinite(current) || current <= 0 || !Number.isFinite(next) || next <= 0) return [];
    const delta = Number((next - current).toFixed(6));
    const change_percent = Number((((next - current) / current) * 100).toFixed(2));
    return [{
      metric: measurement.metric,
      evidence_kind: measurement.evidence_kind || 'device_measured',
      graphics_api: measurement.graphics_api || null,
      method_name: measurement.method_name,
      method_version: measurement.method_version,
      unit: measurement.unit,
      owned: baseline,
      candidate: measurement,
      delta,
      change_percent,
      winner: delta > 0 ? 'candidate' : delta < 0 ? 'owned' : 'tie'
    }];
  });
  const leftKeys = new Set(left.map(row => row.protocol_key));
  const rightKeys = new Set(right.map(row => row.protocol_key));
  return {
    status: comparisons.length ? 'comparable' : (left.length && right.length ? 'different_protocol' : 'insufficient_data'),
    comparisons,
    unmatched_owned: left.filter(row => !rightKeys.has(row.protocol_key)),
    unmatched_candidate: right.filter(row => !leftKeys.has(row.protocol_key))
  };
}

// 기기 비교 페이지(2~3대)용 동일 프로토콜 성능 우세 판정 (개인화 없음)
function compareMultipleMeasurements(rows, items, { isSmartphone = false } = {}) {
  if (!Array.isArray(items) || items.length < 2 || !Array.isArray(rows) || !rows.length) {
    return [];
  }
  const perItem = items.map(item => {
    const product = isSmartphone
      ? { smartphone_id: String(item.model.model_id), variant_id: String(item.sku.sku_id) }
      : { model_id: String(item.model.model_id), sku_id: String(item.sku.sku_id) };
    if (isSmartphone) {
      const byProtocol = new Map();
      for (const row of rows) {
        if (row.verification_status !== 'verified' || String(row.smartphone_id) !== product.smartphone_id) continue;
        if (row.variant_id != null && String(row.variant_id) !== product.variant_id) continue;
        const prev = byProtocol.get(row.protocol_key);
        if (!prev || (prev.variant_id == null && row.variant_id != null)) byProtocol.set(row.protocol_key, row);
      }
      return [...byProtocol.values()];
    }
    return measurementsFor(rows, product);
  });

  const allProtocolMap = new Map();
  for (const list of perItem) {
    for (const row of list) {
      if (!allProtocolMap.has(row.protocol_key)) {
        allProtocolMap.set(row.protocol_key, row);
      }
    }
  }

  const results = [];
  for (const [pKey, meta] of allProtocolMap.entries()) {
    const matched = perItem.map(list => list.find(r => r.protocol_key === pKey) || null);
    const values = matched.map(r => (r ? Number(r.measured_value) : null));
    const skuIds = items.map(item => String(item.sku.sku_id));
    const allPresent = values.every(v => Number.isFinite(v) && v > 0);

    let verdict;
    if (!allPresent) {
      verdict = {
        status: 'not_comparable',
        leader_indices: [],
        leader_sku_ids: [],
        basis: '모든 비교 대상에 동일 측정 기준(프로토콜) 실측값이 존재하지 않아 우열을 판정할 수 없습니다.'
      };
    } else {
      const maxVal = Math.max(...values);
      const minVal = Math.min(...values);
      if (maxVal === minVal) {
        verdict = {
          status: 'tie',
          leader_indices: [],
          leader_sku_ids: [],
          basis: '동일 측정 기준에서 점수가 동등합니다.'
        };
      } else {
        const leaderIndices = values.reduce((acc, v, idx) => (v === maxVal ? [...acc, idx] : acc), []);
        const leaderSkuIds = leaderIndices.map(idx => skuIds[idx]);
        const status = items.length === 2 && leaderIndices.length === 1
          ? (leaderIndices[0] === 0 ? 'a_leads' : 'b_leads')
          : 'leader';
        verdict = {
          status,
          leader_indices: leaderIndices,
          leader_sku_ids: leaderSkuIds,
          basis: (meta.evidence_kind || 'device_measured') === 'chipset_reference'
            ? '동일 측정 기준의 칩셋 참고 성능 비교 결과입니다(실기기 발열·전력 설계에 따라 차이 가능).'
            : '동일 측정 기준(프로토콜)의 검증된 실측 성능 비교 결과입니다.'
        };
      }
    }

    results.push({
      metric: meta.metric,
      unit: meta.unit,
      evidence_kind: meta.evidence_kind || 'device_measured',
      graphics_api: meta.graphics_api || null,
      method_name: meta.method_name,
      method_version: meta.method_version,
      test_conditions: meta.test_conditions,
      device_settings: meta.device_settings,
      protocol_key: pKey,
      values,
      sources: matched.map(r => r ? {
        source_name: r.source_name,
        source_url: r.source_url,
        measured_on: r.measured_on,
        checked_on: r.checked_on
      } : null),
      verdict
    });
  }

  return results.sort((a, b) => a.metric.localeCompare(b.metric) || a.protocol_key.localeCompare(b.protocol_key));
}

function summarizeMeasurements(rows, product) {
  const measurements = measurementsFor(rows, product);
  const available = accepted => measurements.some(row => accepted.includes(row.metric));
  return {
    cpu: available(['cpu', 'cpu_single', 'cpu_multi']),
    gpu: available(['gpu', 'sustained']),
    battery: available(['battery_runtime']),
    anc: available(['anc_attenuation']),
    camera: available(['camera_photo', 'camera_video']),
    measurements
  };
}

// 모든 적격 후보가 동일 프로토콜 측정값을 보유할 때만 0~1 정규화 점수 산출
function comparableScores(rows, products, targetMetrics) {
  if (!Array.isArray(products) || !Array.isArray(targetMetrics) || !targetMetrics.length || !Array.isArray(rows) || !rows.length) {
    return new Map();
  }
  if (new Set(products.map(productModelId).filter(Boolean)).size < 2) return new Map();

  const bySku = products.map(product => measurementsFor(rows, product));
  const shared = bySku[0].filter(row =>
    targetMetrics.includes(row.metric) &&
    bySku.every(measurements => measurements.some(item => item.protocol_key === row.protocol_key))
  );
  const scores = new Map(products.map(product => [productSkuId(product), []]));

  for (const metric of new Set(shared.map(row => row.metric))) {
    const protocol = shared
      .filter(row => row.metric === metric)
      .sort((a, b) =>
        Number((a.evidence_kind || 'device_measured') === 'chipset_reference') -
        Number((b.evidence_kind || 'device_measured') === 'chipset_reference') ||
        a.protocol_key.localeCompare(b.protocol_key)
      )[0];
    if (!protocol) continue;
    const values = bySku.map(measurements => Number(measurements.find(row => row.protocol_key === protocol.protocol_key).measured_value));
    if (values.some(value => !Number.isFinite(value) || value <= 0)) continue;
    const best = Math.max(...values);
    products.forEach((product, index) => {
      scores.get(productSkuId(product)).push(values[index] / best);
    });
  }

  return new Map(
    [...scores]
      .filter(([, values]) => values.length > 0)
      .map(([key, values]) => [key, values.reduce((sum, value) => sum + value, 0) / values.length])
  );
}

// 일부 후보만 동일 프로토콜 자료가 있을 때 모델 단위 평균 편차로 제한 보정(미측정 기기 점수 임의 생성 금지)
function partialScoreAdjustments(rows, products, targetMetrics) {
  if (!Array.isArray(products) || !Array.isArray(targetMetrics) || !targetMetrics.length || !Array.isArray(rows) || !rows.length) {
    return new Map();
  }
  const modelCount = new Set(products.map(productModelId).filter(Boolean)).size;
  if (modelCount < 3) return new Map();

  const protocols = new Map();
  for (const product of products) {
    const mId = productModelId(product);
    const sId = productSkuId(product);
    if (!mId || !sId) continue;
    for (const row of measurementsFor(rows, product)) {
      const value = Number(row.measured_value);
      if (!targetMetrics.includes(row.metric) || !Number.isFinite(value) || value <= 0) continue;
      const protocol = protocols.get(row.protocol_key) || { models: new Map(), kind: row.evidence_kind || 'device_measured' };
      const entries = protocol.models.get(mId) || [];
      entries.push({ id: sId, value });
      protocol.models.set(mId, entries);
      protocols.set(row.protocol_key, protocol);
    }
  }

  const selected = [...protocols.entries()]
    .filter(([, protocol]) => protocol.models.size >= 2)
    .sort(([aKey, a], [bKey, b]) =>
      Number(a.kind === 'chipset_reference') - Number(b.kind === 'chipset_reference') ||
      b.models.size - a.models.size ||
      aKey.localeCompare(bKey)
    )[0]?.[1];
  if (!selected) return new Map();

  const cohorts = [...selected.models.values()];
  const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const best = Math.max(...cohorts.flatMap(entries => entries.map(entry => entry.value)));
  const modelAverage = average(cohorts.map(entries => average([...new Set(entries.map(entry => entry.value / best))])));
  const coverage = selected.models.size / modelCount;
  return new Map(
    cohorts
      .flatMap(entries => entries.map(({ id: skuId, value }) => [skuId, coverage * (value / best - modelAverage)]))
      .filter(([, delta]) => delta !== 0)
  );
}

module.exports = {
  TABLE,
  CATEGORIES,
  EVIDENCE_KINDS,
  GRAPHICS_APIS,
  METRICS,
  protocolKey,
  observationKey,
  normalizeMeasurement,
  storeMeasurement,
  loadVerified,
  measurementsFor,
  compareMeasurements,
  compareMultipleMeasurements,
  summarizeMeasurements,
  comparableScores,
  partialScoreAdjustments
};
