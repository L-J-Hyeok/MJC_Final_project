'use strict';

const { QueryTypes } = require('sequelize');
const { categories } = require('./catalog-validation');
const publication = require('./product-publication');
const spCatalog = require('./smartphone-catalog');
const spRanker = require('./recommendation-ranker');
const catEngine = require('./catalog-recommendation-engine');

const ALL_CATEGORIES = ['smartphone', ...Object.keys(categories)];

const SPENDING_STYLE_LABELS = Object.freeze({
  budget_saver: '최저가 중심',
  value: '가성비 중심',
  balanced: '균형형',
  premium: '프리미엄 중심'
});

const USAGE_LABELS = Object.freeze({
  ...require('./usage-options').USAGE_LABELS,
  communication: '통화·메신저',
  video: '영상·콘텐츠',
  gaming: '게임',
  camera: '사진·카메라',
  coding: '개발·코딩',
  work: '업무·학습'
});

function fail(code, status = 422, message) {
  return Object.assign(new Error(message || code), { code, status });
}

function parseJsonObject(val) {
  if (!val) return {};
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof val === 'object' ? val : {};
}

function validateCompareInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw fail('INVALID_INPUT', 422, '유효한 요청 본문이 필요합니다.');
  }
  const category = typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';
  if (!ALL_CATEGORIES.includes(category)) {
    throw fail('INVALID_INPUT', 422, '지원하지 않는 제품군입니다.');
  }
  if (!Array.isArray(body.items) || body.items.length < 2 || body.items.length > 3) {
    throw fail('INVALID_INPUT', 422, '비교할 기기는 2~3개여야 합니다.');
  }
  const normalizedItems = body.items.map((item) => {
    if (typeof item === 'string' || typeof item === 'number') {
      const id = String(item).trim();
      if (!/^[1-9][0-9]{0,18}$/.test(id)) throw fail('INVALID_INPUT', 422, '유효하지 않은 기기 ID입니다.');
      return category === 'smartphone' ? { variant_id: id } : { sku_id: id };
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw fail('INVALID_INPUT', 422, '비교 기기 항목 형식이 올바르지 않습니다.');
    }
    const vid = item.variant_id != null ? String(item.variant_id).trim() : null;
    const sid = item.sku_id != null ? String(item.sku_id).trim() : null;
    const mid = item.model_id != null ? String(item.model_id).trim() : null;
    if (category === 'smartphone') {
      if (!vid || !/^[1-9][0-9]{0,18}$/.test(vid)) throw fail('INVALID_INPUT', 422, 'variant_id가 필요합니다.');
      return { variant_id: vid };
    }
    const targetSku = sid && /^[1-9][0-9]{0,18}$/.test(sid) ? sid : null;
    const targetModel = mid && /^[1-9][0-9]{0,18}$/.test(mid) ? mid : null;
    if (!targetSku && !targetModel) throw fail('INVALID_INPUT', 422, 'sku_id 또는 model_id가 필요합니다.');
    return { ...(targetSku ? { sku_id: targetSku } : {}), ...(targetModel ? { model_id: targetModel } : {}) };
  });
  return { category, items: normalizedItems };
}

async function loadUserProfileAndOwned(db, userId, category) {
  let profileRow = null;
  if (typeof db?.models?.profiles?.findByPk === 'function') {
    profileRow = await db.models.profiles.findByPk(userId);
  } else if (typeof db?.query === 'function') {
    const [rows] = await db.query(
      'SELECT common_json, smartphone_json FROM profiles WHERE user_id = :uid LIMIT 1',
      { replacements: { uid: userId } }
    );
    profileRow = rows?.[0] || null;
  }

  const common = parseJsonObject(profileRow?.common_json);
  const smartphone = parseJsonObject(profileRow?.smartphone_json);
  const hasProfile = Boolean(
    common.spending_style ||
    common.mobility ||
    common.ecosystem ||
    (Array.isArray(common.usages) && common.usages.length > 0) ||
    Number.isFinite(common.budget_max_krw)
  );

  let ownedRows = [];
  if (typeof db?.models?.owned_devices?.findAll === 'function') {
    ownedRows = await db.models.owned_devices.findAll({
      where: { user_id: userId },
      order: [['updated_at', 'DESC'], ['id', 'DESC']],
      limit: 10
    });
    ownedRows = ownedRows.map(r => (typeof r.get === 'function' ? r.get({ plain: true }) : r));
  } else if (typeof db?.query === 'function') {
    const [rows] = await db.query(
      'SELECT id, category, variant_id, manual_brand, manual_model_name, manual_model_number, manual_storage_gb, manual_specs_json FROM owned_devices WHERE user_id = :uid ORDER BY id DESC LIMIT 10',
      { replacements: { uid: userId } }
    );
    ownedRows = Array.isArray(rows) ? rows : [];
  }

  const catMatches = (c) => {
    const norm = c === 'watch' ? 'smartwatch' : c;
    return norm === category;
  };
  let owned = ownedRows.find(r => catMatches(r.category)) || null;
  let ownedName = null;
  if (owned) {
    let brandLabel = owned.manual_brand || '';
    let modelLabel = owned.manual_model_name || '';
    const extraSpecs = (owned.manual_specs_json && typeof owned.manual_specs_json === 'object' && !Array.isArray(owned.manual_specs_json))
      ? { ...owned.manual_specs_json }
      : {};

    if ((!modelLabel || !brandLabel) && owned.variant_id && typeof db?.query === 'function') {
      try {
        const [vRows] = await db.query(
          `SELECT s.brand, s.model_name, s.battery_mah, s.weight_g, s.screen_inches, v.storage_gb, v.ram_gb
           FROM smartphone_variants v
           JOIN smartphones s ON s.id = v.smartphone_id
           WHERE v.id = :vid
           LIMIT 1`,
          { replacements: { vid: owned.variant_id } }
        );
        const vr = Array.isArray(vRows) ? vRows[0] : null;
        if (vr) {
          brandLabel = brandLabel || vr.brand || '';
          modelLabel = modelLabel || vr.model_name || '';
          owned = {
            ...owned,
            manual_storage_gb: owned.manual_storage_gb ?? vr.storage_gb ?? null,
            manual_specs_json: {
              ...extraSpecs,
              ram_gb: extraSpecs.ram_gb ?? vr.ram_gb ?? null,
              battery_mah: extraSpecs.battery_mah ?? vr.battery_mah ?? null,
              weight_g: extraSpecs.weight_g ?? vr.weight_g ?? null,
              screen_inches: extraSpecs.screen_inches ?? vr.screen_inches ?? null
            }
          };
        }
      } catch (_) {}
    } else if ((!modelLabel || !brandLabel) && extraSpecs.catalog_model_id && typeof db?.query === 'function') {
      try {
        const [mRows] = await db.query(
          'SELECT brand, model_name FROM catalog_models WHERE id = :mid LIMIT 1',
          { replacements: { mid: extraSpecs.catalog_model_id } }
        );
        const mr = Array.isArray(mRows) ? mRows[0] : null;
        if (mr) {
          brandLabel = brandLabel || mr.brand || '';
          modelLabel = modelLabel || mr.model_name || '';
        }
      } catch (_) {}
    }

    ownedName = modelLabel
      ? (brandLabel && !modelLabel.toLowerCase().includes(brandLabel.toLowerCase()) ? `${brandLabel} ${modelLabel}` : modelLabel).trim()
      : ([brandLabel, modelLabel].filter(Boolean).join(' ').trim() || '보유 기기');
  }

  return {
    profile: { common, smartphone },
    hasProfile,
    ownedDevice: owned,
    ownedDeviceName: ownedName
  };
}

async function loadSmartphoneCompareTargets(db, items) {
  const variantIds = items.map(i => i.variant_id);
  const pubSql = await publication.sql(db);
  const rows = await db.query(
    `SELECT v.id AS variant_id, v.smartphone_id, v.storage_gb, v.ram_gb, v.color, v.verified AS variant_verified,
            s.brand, s.model_name, s.domestic_model_number, s.released_on_kr, s.os, s.chipset,
            s.screen_inches, s.refresh_hz, s.battery_mah, s.weight_g, s.supports_5g, s.wireless_charging,
            s.verified AS phone_verified, s.details_json
     FROM smartphone_variants v
     JOIN smartphones s ON s.id = v.smartphone_id
     WHERE v.id IN (:variantIds) AND s.brand IN ('apple', 'samsung') AND ${pubSql}`,
    { replacements: { variantIds }, type: QueryTypes.SELECT }
  );
  if (!rows.length) return [];

  const priceRows = await db.query(
    `SELECT DISTINCT ON (variant_id) variant_id, id, seller_name, amount_krw, shipping_krw, observed_at, expires_at,
            conditions_text, unconditional, in_stock, is_new, is_unlocked
     FROM price_observations
     WHERE variant_id IN (:variantIds)
     ORDER BY variant_id, observed_at DESC, id DESC`,
    { replacements: { variantIds }, type: QueryTypes.SELECT }
  );
  const priceByVar = new Map(priceRows.map(p => [String(p.variant_id), spCatalog.evaluateObservation(p)]));

  // 색상 변경 시 대표 색상에만 가격이 저장된 스마트폰 모델도 동일 (smartphone_id, storage_gb) 기준 가격 폴백 적용
  const missingRows = rows.filter(r => !priceByVar.has(String(r.variant_id)));
  const siblingPriceByModelStorage = new Map();
  if (missingRows.length) {
    const missingPhoneIds = [...new Set(missingRows.map(r => r.smartphone_id))];
    const siblingPriceRows = await db.query(
      `SELECT DISTINCT ON (v.smartphone_id, v.storage_gb)
              v.smartphone_id, v.storage_gb, p.id, p.seller_name, p.amount_krw, p.shipping_krw,
              p.observed_at, p.expires_at, p.conditions_text, p.unconditional, p.in_stock, p.is_new, p.is_unlocked
       FROM smartphone_variants v
       JOIN price_observations p ON p.variant_id = v.id
       WHERE v.smartphone_id IN (:missingPhoneIds) AND p.amount_krw > 0
       ORDER BY v.smartphone_id, v.storage_gb, p.observed_at DESC, p.id DESC`,
      { replacements: { missingPhoneIds }, type: QueryTypes.SELECT }
    );
    for (const sp of siblingPriceRows) {
      siblingPriceByModelStorage.set(`${sp.smartphone_id}:${sp.storage_gb}`, spCatalog.evaluateObservation(sp));
    }
  }

  const byId = new Map(rows.map(r => {
    const resolvedPrice = priceByVar.get(String(r.variant_id))
      || siblingPriceByModelStorage.get(`${r.smartphone_id}:${r.storage_gb}`)
      || null;
    return [String(r.variant_id), {
      ...r,
      price: resolvedPrice
        ? { ...resolvedPrice, price_source: 'danawa_reference', eligible: true, retained_observation: true }
        : null
    }];
  }));
  return variantIds.map(id => byId.get(id)).filter(Boolean);
}

async function loadCatalogCompareTargets(db, category, items) {
  const explicitSkuIds = items.map(i => i.sku_id).filter(Boolean);
  const explicitModelIds = items.map(i => i.model_id).filter(Boolean);
  let skuPool = [];

  if (explicitSkuIds.length) {
    const res = await catEngine.fetchPublicCatalogCandidates(db, category, 'KRW', { skuIds: explicitSkuIds });
    skuPool = res.allCandidates;
  }
  if (explicitModelIds.length && skuPool.length < items.length) {
    const res = await catEngine.fetchPublicCatalogCandidates(db, category, 'KRW');
    const seen = new Set(skuPool.map(c => String(c.sku_id)));
    for (const c of res.allCandidates) {
      if (!seen.has(String(c.sku_id)) && explicitModelIds.includes(String(c.model_id))) {
        skuPool.push(c);
        seen.add(String(c.sku_id));
      }
    }
  }

  const resolved = [];
  const used = new Set();
  for (const item of items) {
    const match = item.sku_id
      ? skuPool.find(c => String(c.sku_id) === item.sku_id)
      : skuPool.find(c => String(c.model_id) === item.model_id && !used.has(String(c.sku_id)));
    if (match && !used.has(String(match.sku_id))) {
      used.add(String(match.sku_id));
      resolved.push(match);
    }
  }
  return resolved;
}

const PRIORITY_LABELS = Object.freeze({
  battery: '배터리 우선',
  camera: '카메라 우선',
  performance: '성능 우선',
  portability: '휴대성 우선',
  display: '화면 우선'
});

const BRAND_LABELS_KR = Object.freeze({
  samsung: '삼성 선호',
  apple: 'Apple 선호'
});

function summarizeProfileLabels(profile, category) {
  const common = profile?.common || {};
  const smartphone = profile?.smartphone || {};
  const labels = [];
  if (SPENDING_STYLE_LABELS[common.spending_style]) {
    labels.push(SPENDING_STYLE_LABELS[common.spending_style]);
  }
  if (Array.isArray(common.usages)) {
    for (const u of common.usages.slice(0, 3)) {
      if (USAGE_LABELS[u]) labels.push(USAGE_LABELS[u]);
    }
  }
  if (Array.isArray(smartphone.priorities)) {
    for (const p of smartphone.priorities.slice(0, 3)) {
      if (PRIORITY_LABELS[p]) labels.push(PRIORITY_LABELS[p]);
    }
  }
  if (common.mobility === 'high') labels.push('휴대성 중시');
  if (category === 'smartphone' && Array.isArray(smartphone.preferred_brands)) {
    for (const b of smartphone.preferred_brands) {
      if (BRAND_LABELS_KR[b]) labels.push(BRAND_LABELS_KR[b]);
    }
  }
  if (common.ecosystem === 'apple' && category !== 'speaker') labels.push('Apple 생태계');
  if (common.ecosystem === 'android' && category !== 'speaker') labels.push('Android 생태계');
  return labels.length ? labels : ['기본 균형 기준'];
}

const FIELD_LABEL_KR = {
  price_krw: '예산 적합도',
  reference_price: '참고 가격',
  price_amount: '판매 가격',
  weight_g: '휴대성(무게)',
  battery_mah: '배터리 용량',
  battery_wh: '배터리 에너지',
  battery_hours: '배터리 사용 시간',
  case_battery_hours: '케이스 포함 재생 시간',
  refresh_hz: '화면 주사율',
  screen_inches: '화면 크기',
  storage_gb: '저장 용량',
  ram_gb: '메모리(RAM)',
  power_w: '출력(W)',
  pen_supported: '스타일러스 펜 지원',
  anc: '액티브 노이즈 캔슬링(ANC)',
  multipoint: '멀티포인트 연결',
  gps: '단독 GPS',
  discrete_gpu: '외장 GPU 탑재'
};

function buildFieldRecommendations(category, targets, weights, profile = {}) {
  const idOf = (c) => String(category === 'smartphone' ? c.variant_id : c.sku_id);
  const toNumOrBool = (v) => {
    if (v === true) return 1;
    if (v === false) return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const specsOf = (c) => ({
    ...c,
    ...(c.specs_json && typeof c.specs_json === 'object' ? c.specs_json : {}),
    price_krw: c.price?.total_krw ?? c.price?.amount_krw ?? null
  });

  const priorities = Array.isArray(profile?.smartphone?.priorities) ? profile.smartphone.priorities : [];
  const prefersCompact = profile?.common?.mobility === 'high' || priorities.includes('portability');
  const isPremiumStyle = profile?.common?.spending_style === 'premium';

  const fieldDefs = [
    ...(isPremiumStyle ? [] : [{ key: 'price_krw', metric: 'budget_fit', better: 'low', label: '예산 적합도' }]),
    { key: 'weight_g', metric: category === 'smartphone' ? 'portability' : 'battery_portability', better: 'low', label: '휴대성(무게)' },
    { key: 'battery_mah', metric: 'battery', better: 'high', label: '배터리 용량' },
    { key: 'battery_wh', metric: 'battery_portability', better: 'high', label: '배터리 에너지' },
    { key: 'battery_hours', metric: 'battery', better: 'high', label: '배터리 사용 시간' },
    { key: 'case_battery_hours', metric: 'battery_durability', better: 'high', label: '케이스 포함 재생 시간' },
    { key: 'refresh_hz', metric: 'display', better: 'high', label: '화면 주사율' },
    { key: 'screen_inches', metric: 'display', better: prefersCompact ? 'low' : 'high', label: '화면 크기' },
    { key: 'storage_gb', metric: category === 'smartphone' ? 'storage' : 'memory_storage', better: 'high', label: '저장 용량' },
    { key: 'ram_gb', metric: category === 'smartphone' ? 'memory_spec' : 'memory_storage', better: 'high', label: '메모리(RAM)' },
    { key: 'power_w', metric: 'power_output', better: 'high', label: '출력(W)' },
    ...(category === 'tablet' ? [{ key: 'pen_supported', metric: 'pen_productivity', better: 'high', label: '스타일러스 펜 지원', allowZero: true }] : []),
    ...(category === 'earbuds' ? [
      { key: 'anc', metric: 'anc', better: 'high', label: '액티브 노이즈 캔슬링(ANC)', allowZero: true },
      { key: 'multipoint', metric: 'connectivity_codecs', better: 'high', label: '멀티포인트 연결', allowZero: true }
    ] : []),
    ...(category === 'smartwatch' ? [{ key: 'gps', metric: 'gps_sensors', better: 'high', label: '단독 GPS', allowZero: true }] : []),
    ...(category === 'laptop' ? [{ key: 'discrete_gpu', metric: 'cpu_gpu', better: 'high', label: '외장 GPU 탑재', allowZero: true }] : [])
  ];

  const rankedDefs = fieldDefs
    .map(d => ({ ...d, weight: weights[d.metric] ?? weights.size_portability ?? weights.portability ?? 0 }))
    .sort((a, b) => b.weight - a.weight);

  const importantFields = [];
  const fieldRecommendations = {};
  const enriched = targets.map(t => ({ id: idOf(t), specs: specsOf(t) }));

  for (const def of rankedDefs) {
    const vals = enriched
      .map(e => ({ id: e.id, val: toNumOrBool(e.specs[def.key]) }))
      .filter(x => x.val !== null && (def.allowZero ? x.val >= 0 : x.val > 0));
    if (vals.length < 2) continue;

    const bestVal = def.better === 'low'
      ? Math.min(...vals.map(v => v.val))
      : Math.max(...vals.map(v => v.val));
    const winners = vals.filter(v => v.val === bestVal).map(v => v.id);
    if (winners.length === vals.length) continue;

    if (importantFields.length < 4) importantFields.push(def.key);
    fieldRecommendations[def.key] = {
      winner_ids: winners,
      reason_label: `성향 기준 ${def.label} 우세`
    };
  }

  return { importantFields, fieldRecommendations };
}

async function computeComparePersonalization({ db, userId, body }) {
  const { category, items } = validateCompareInput(body);
  const { profile, hasProfile, ownedDevice, ownedDeviceName } = await loadUserProfileAndOwned(db, userId, category);

  const targets = category === 'smartphone'
    ? await loadSmartphoneCompareTargets(db, items)
    : await loadCatalogCompareTargets(db, category, items);

  if (targets.length < 2) {
    throw fail('NOT_FOUND', 404, '비교 가능한 공개 검증 기기를 2개 이상 찾을 수 없습니다.');
  }

  const priorities = Array.isArray(profile.smartphone?.priorities) ? profile.smartphone.priorities : [];
  const preferredBrands = Array.isArray(profile.smartphone?.preferred_brands) ? profile.smartphone.preferred_brands : [];
  const preferredOs = profile.smartphone?.preferred_os || null;

  const hard = {
    budget_unlimited: true,
    ...(Array.isArray(profile.common?.usages) && profile.common.usages.length ? { usages: profile.common.usages } : {})
  };
  const soft = {
    ...(profile.common?.spending_style ? { spending_intent: profile.common.spending_style } : {}),
    ...(priorities.length ? { priorities, priority_mode: 'ranked' } : {}),
    ...(category === 'smartphone' && preferredBrands.length ? { preferred_brands: preferredBrands } : {}),
    ...(category === 'smartphone' && preferredOs ? { preferred_os: preferredOs } : {})
  };

  let preferredItemId;
  let recommendedCandidate;
  let weights;

  if (category === 'smartphone') {
    weights = spRanker.computeUserMetricWeights(profile, { hard, soft });
    const ranked = spRanker.rankSmartphoneCandidates({
      candidates: targets,
      profile,
      purchaseConditions: { hard, soft },
      skipPriceExpiryCheck: true,
      trustPreFilteredCandidates: true
    });
    recommendedCandidate = ranked.top_candidates[0]?.candidate || targets[0];
    preferredItemId = String(recommendedCandidate.variant_id);
  } else {
    weights = catEngine.computeCategoryWeights(category, profile, hard, soft);
    const ranked = catEngine.rankCatalogCandidates({
      category,
      candidates: targets,
      profile,
      hard,
      soft
    });
    recommendedCandidate = ranked.top_candidates[0]?.candidate || targets[0];
    preferredItemId = String(recommendedCandidate.sku_id);
  }

  const { importantFields, fieldRecommendations } = buildFieldRecommendations(category, targets, weights, profile);
  const summaryLabels = summarizeProfileLabels(profile, category);

  return {
    category,
    targets,
    recommendedCandidate,
    profile,
    insights: {
      profile_summary: {
        has_profile: hasProfile,
        has_owned_device: Boolean(ownedDevice),
        summary_labels: summaryLabels,
        owned_device_name: ownedDeviceName
      },
      preferred_item_id: preferredItemId,
      important_fields: importantFields,
      field_recommendations: fieldRecommendations
    },
    ownedDevice,
    ownedDeviceName
  };
}

async function buildPersonalizedInsights(params) {
  const { insights } = await computeComparePersonalization(params);
  return insights;
}

function buildOwnedDeviceComparisonText(category, ownedDevice, ownedDeviceName, recommendedCandidate, summaryLabels) {
  if (!ownedDevice) {
    return '등록된 보유 기기가 없어 설정된 성향·비교 대상 사양 기준으로만 판단했습니다.';
  }

  const ownedSpecs = parseJsonObject(ownedDevice.manual_specs_json);
  const candSpecs = {
    ...(recommendedCandidate?.specs_json && typeof recommendedCandidate.specs_json === 'object' ? recommendedCandidate.specs_json : {}),
    ...(recommendedCandidate?.specifications && typeof recommendedCandidate.specifications === 'object' ? recommendedCandidate.specifications : {})
  };
  const recName = recommendedCandidate?.model_name || '추천 기기';
  const storageBearing = ['smartphone', 'tablet', 'laptop'].includes(category);

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const ownedStorage = storageBearing ? num(ownedDevice.manual_storage_gb ?? ownedSpecs.storage_gb) : null;
  const candStorage = storageBearing ? num(recommendedCandidate?.storage_gb ?? candSpecs.storage_gb) : null;
  const ownedRam = storageBearing ? num(ownedSpecs.ram_gb) : null;
  const candRam = storageBearing ? num(recommendedCandidate?.ram_gb ?? candSpecs.ram_gb) : null;
  const ownedWeight = num(ownedSpecs.weight_g);
  const candWeight = num(recommendedCandidate?.weight_g ?? candSpecs.weight_g);
  const ownedPower = category === 'speaker' ? num(ownedSpecs.power_w) : null;
  const candPower = category === 'speaker' ? num(recommendedCandidate?.power_w ?? candSpecs.power_w) : null;

  const deltas = [];
  if (ownedStorage && candStorage && ownedStorage !== candStorage) {
    deltas.push(`저장 용량 ${ownedStorage}GB → ${candStorage}GB`);
  }
  if (ownedRam && candRam && ownedRam !== candRam) {
    deltas.push(`RAM ${ownedRam}GB → ${candRam}GB`);
  }
  if (ownedWeight && candWeight && Math.abs(candWeight - ownedWeight) >= 5) {
    const diff = Math.round(candWeight - ownedWeight);
    deltas.push(diff < 0 ? `무게 ${ownedWeight}g → ${candWeight}g (${Math.abs(diff)}g 경량화)` : `무게 ${ownedWeight}g → ${candWeight}g (+${diff}g)`);
  }
  if (category === 'tablet' && ownedSpecs.pen_supported === false && candSpecs.pen_supported === true) {
    deltas.push('스타일러스 펜 지원 추가');
  }
  if (category === 'smartwatch' && ownedSpecs.gps === false && candSpecs.gps === true) {
    deltas.push('단독 GPS 지원 추가');
  }
  if (category === 'earbuds' && ownedSpecs.anc === false && candSpecs.anc === true) {
    deltas.push('액티브 노이즈 캔슬링(ANC) 지원 추가');
  }
  if (ownedPower && candPower && ownedPower !== candPower) {
    deltas.push(`정격 출력 ${ownedPower}W → ${candPower}W`);
  }

  const ownedLabel = ownedStorage ? `${ownedDeviceName}(${ownedStorage}GB)` : ownedDeviceName;
  const baseSentence = `보유 중인 ${ownedLabel} 대비 선택하신 성향(${summaryLabels.join(' · ')})에 맞춰 ${recName}이(가) 가장 적합한 대안으로 산출되었습니다.`;
  if (!deltas.length) return baseSentence;
  return `${baseSentence} 확인된 주요 사양 변화: ${deltas.slice(0, 3).join(', ')}.`;
}

async function buildPersonalizedReport(params) {
  const computed = await computeComparePersonalization(params);
  const { category, targets, recommendedCandidate, profile, insights, ownedDevice, ownedDeviceName } = computed;
  const recId = insights.preferred_item_id;
  const recName = recommendedCandidate.model_name;

  const profileReasons = [];
  const recBrand = String(recommendedCandidate.brand || '').toLowerCase();
  const eco = profile?.common?.ecosystem || null;
  const prefBrands = Array.isArray(profile?.smartphone?.preferred_brands)
    ? profile.smartphone.preferred_brands.map(b => String(b || '').toLowerCase())
    : [];

  // 생태계/선호 브랜드 일치 또는 불일치 사유를 최우선으로 설명해 사용자가 납득할 수 있게 안내
  if (category !== 'speaker') {
    const ecoExpectedBrand = eco === 'apple' ? 'apple' : (eco === 'android' ? 'samsung' : null);
    const hasBrandPref = category === 'smartphone' && prefBrands.length > 0;
    const brandMatches = hasBrandPref ? prefBrands.includes(recBrand) : (!ecoExpectedBrand || recBrand === ecoExpectedBrand);
    const hasOppositeInTargets = targets.some(t => {
      const tb = String(t.brand || '').toLowerCase();
      return hasBrandPref ? prefBrands.includes(tb) : (ecoExpectedBrand && tb === ecoExpectedBrand);
    });

    if (brandMatches && (hasBrandPref || ecoExpectedBrand)) {
      const matchLabel = hasBrandPref
        ? `선호 브랜드(${prefBrands.map(b => b === 'samsung' ? '삼성' : 'Apple').join('·')})`
        : `선호 생태계(${eco === 'apple' ? 'Apple' : 'Android'})`;
      profileReasons.push(`${matchLabel} 조건과 일치합니다.`);
    } else if (!brandMatches && hasOppositeInTargets) {
      const prefDesc = hasBrandPref
        ? `선호 브랜드(${prefBrands.map(b => b === 'samsung' ? '삼성' : 'Apple').join('·')})`
        : `선호 생태계(${eco === 'apple' ? 'Apple' : 'Android'})`;
      profileReasons.push(`${prefDesc}와 다르지만, 설정하신 핵심 스펙·성향 가중치 총점에서 우세해 1순위로 선정되었습니다.`);
    }
  }

  for (const field of insights.important_fields) {
    const rec = insights.field_recommendations[field];
    if (rec?.winner_ids?.includes(recId)) {
      profileReasons.push(`${rec.reason_label}`);
    }
  }
  if (!profileReasons.length) {
    profileReasons.push(`${insights.profile_summary.summary_labels.join(' · ')} 기준으로 비교 대상 중 종합 균형이 가장 우수합니다.`);
  }

  const tradeoffs = [];
  for (const [field, rec] of Object.entries(insights.field_recommendations)) {
    if (!rec.winner_ids.includes(recId) && rec.winner_ids.length > 0) {
      const other = targets.find(t => String(category === 'smartphone' ? t.variant_id : t.sku_id) === rec.winner_ids[0]);
      if (other) {
        const fieldKr = FIELD_LABEL_KR[field] || field;
        tradeoffs.push(`${other.model_name} 대비 ${fieldKr} 항목은 비교 우위가 낮습니다.`);
      }
    }
  }

  const ownedComparison = buildOwnedDeviceComparisonText(
    category,
    ownedDevice,
    ownedDeviceName,
    recommendedCandidate,
    insights.profile_summary.summary_labels
  );

  return {
    recommended_item_id: recId,
    recommended_model_name: recName,
    headline: `${insights.profile_summary.summary_labels.join(' · ')} 성향 기준 '${recName}' 추천`,
    profile_reasons: profileReasons,
    owned_device_comparison: ownedComparison,
    tradeoffs,
    source: 'fallback'
  };
}

module.exports = {
  validateCompareInput,
  buildOwnedDeviceComparisonText,
  buildPersonalizedInsights,
  buildPersonalizedReport
};
