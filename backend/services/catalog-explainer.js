'use strict';

const { categories } = require('./catalog-validation');
const { resolveProductImages } = require('./product-image-resolver');
const { isPlainObject } = require('./scoring-utils');

const BRAND_DISPLAY_NAMES = Object.freeze({
  apple: 'Apple',
  samsung: '삼성전자',
  lg: 'LG전자',
  lenovo: 'Lenovo',
  asus: 'ASUS',
  hp: 'HP',
  dell: 'Dell',
  acer: 'Acer',
  msi: 'MSI',
  sony: 'Sony',
  bose: 'Bose',
  sennheiser: 'Sennheiser',
  jbl: 'JBL',
  'harman kardon': 'Harman Kardon'
});

function inferSmartwatchCompatibleOs(model, specs) {
  const compatList = Array.isArray(specs?.compatible_os) ? specs.compatible_os.join(' ') : '';
  const brandLower = String(model.brand || '').toLowerCase();
  const supported = new Set();
  if (/watchos|\bios\b|iphone|아이폰/i.test(compatList) || (brandLower === 'apple' && /watchos/i.test(compatList))) {
    supported.add('ios');
  }
  if (/android|wear\s*os/i.test(compatList)) {
    supported.add('android');
  }
  return supported;
}

// 공통 카탈로그(태블릿·노트북·스마트워치·무선이어폰·스피커) 추천 근거·폴백 설명·출력 검증·완화 질문·색상 옵션 모듈
const ALLOWED_CATALOG_REASON_CODES = Object.freeze([
  'eligible_price',
  'budget_headroom',
  'budget_limit_met',
  'storage_meets_requirement',
  'ram_meets_requirement',
  'preferred_brand_match',
  'pen_support_verified',
  'anc_support_verified',
  'cellular_support_verified',
  'water_resistance_verified',
  'os_compatibility_verified',
  'discrete_gpu_equipped',
  'high_refresh_display',
  'high_res_audio_codec',
  'gps_health_sensor_equipped',
  'high_power_speaker_output'
]);

const ALLOWED_CATALOG_EVIDENCE_FIELDS = Object.freeze([
  'price',
  'storage_gb',
  'ram_gb',
  'screen_inches',
  'refresh_hz',
  'battery_mah',
  'battery_wh',
  'battery_hours',
  'weight_g',
  'case_size_mm',
  'power_w'
]);

function buildEligibleReasonsForCatalog(cand, hard = {}, soft = {}) {
  const reasons = [];
  const specs = cand.specifications || {};
  const opts = cand.options || {};
  const priceKrw = cand.price?.amount_krw;

  if (hard.budget_max_krw != null && priceKrw < hard.budget_max_krw) {
    reasons.push({
      code: 'budget_headroom',
      field: 'price',
      value: hard.budget_max_krw - priceKrw
    });
  } else if (hard.budget_max_krw != null && priceKrw === hard.budget_max_krw) {
    reasons.push({
      code: 'budget_limit_met',
      field: 'price',
      value: priceKrw
    });
  } else if (priceKrw != null) {
    reasons.push({
      code: 'eligible_price',
      field: 'price',
      value: priceKrw
    });
  }

  if (hard.min_storage_gb != null && cand.storage_gb != null && cand.storage_gb >= hard.min_storage_gb) {
    reasons.push({ code: 'storage_meets_requirement', field: 'storage_gb', value: cand.storage_gb });
  }
  if (hard.min_ram_gb != null && cand.ram_gb != null && cand.ram_gb >= hard.min_ram_gb) {
    reasons.push({ code: 'ram_meets_requirement', field: 'ram_gb', value: cand.ram_gb });
  }
  if (Array.isArray(soft.preferred_brands) && soft.preferred_brands.includes(cand.brand_lower)) {
    reasons.push({ code: 'preferred_brand_match', field: 'brand', value: cand.brand });
  }
  if (specs.pen_supported === true) {
    reasons.push({ code: 'pen_support_verified', field: 'pen_supported', value: true });
  }
  if (specs.anc === true) {
    reasons.push({ code: 'anc_support_verified', field: 'anc', value: true });
  }
  if (cand.connectivity === 'cellular') {
    reasons.push({ code: 'cellular_support_verified', field: 'connectivity', value: 'cellular' });
  }
  if (typeof specs.water_resistance === 'string' && specs.water_resistance.trim()) {
    reasons.push({ code: 'water_resistance_verified', field: 'water_resistance', value: specs.water_resistance.trim() });
  }
  if (cand.category === 'smartwatch') {
    const supportedOs = inferSmartwatchCompatibleOs(cand, specs);
    if (hard.compatible_os && supportedOs.has(hard.compatible_os)) {
      reasons.push({ code: 'os_compatibility_verified', field: 'compatible_os', value: hard.compatible_os });
    } else if (supportedOs.size > 0) {
      reasons.push({ code: 'os_compatibility_verified', field: 'compatible_os', value: [...supportedOs][0] });
    }
    if (specs.gps === true) {
      reasons.push({ code: 'gps_health_sensor_equipped', field: 'gps', value: true });
    }
  }
  if (cand.category === 'laptop') {
    const gpuStr = String(opts.gpu || specs.gpu || '');
    if (/NVIDIA|RTX|GeForce|Radeon\s+RX/i.test(gpuStr)) {
      reasons.push({ code: 'discrete_gpu_equipped', field: 'gpu', value: gpuStr });
    }
    if (cand.refresh_hz != null && cand.refresh_hz >= 120) {
      reasons.push({ code: 'high_refresh_display', field: 'refresh_hz', value: cand.refresh_hz });
    }
  }
  if (cand.category === 'earbuds' && Array.isArray(specs.codecs)) {
    const hiRes = specs.codecs.find(c => /LDAC|aptX\s*Lossless|aptX\s*Adaptive|SSC-UHQ|SSC\s*Hi-Fi/i.test(c));
    if (hiRes) {
      reasons.push({ code: 'high_res_audio_codec', field: 'codecs', value: hiRes });
    }
  }
  if (cand.category === 'speaker' && cand.power_w != null && cand.power_w >= 20) {
    reasons.push({ code: 'high_power_speaker_output', field: 'power_w', value: cand.power_w });
  }

  return reasons;
}

function renderCatalogReasonDescription(reason, cand, hard) {
  const brandLabel = BRAND_DISPLAY_NAMES[cand.brand_lower] || cand.brand;
  switch (reason.code) {
    case 'budget_headroom':
      return `다나와 수집 당시 참고 가격(${Number(cand.price.amount_krw).toLocaleString('ko-KR')}원)이 예산 상한 대비 ${Number(reason.value).toLocaleString('ko-KR')}원 여유가 있습니다.`;
    case 'budget_limit_met':
      return `다나와 수집 당시 참고 가격(${Number(cand.price.amount_krw).toLocaleString('ko-KR')}원)이 설정하신 예산 상한과 정확히 일치합니다.`;
    case 'eligible_price':
      return `다나와 수집 당시 참고 가격(${Number(cand.price.amount_krw).toLocaleString('ko-KR')}원)이 확인된 구매 가능 구성입니다.`;
    case 'storage_meets_requirement':
      return `저장 용량이 ${cand.storage_gb}GB로 필수 기준(${hard.min_storage_gb}GB 이상)을 충족합니다.`;
    case 'ram_meets_requirement':
      return `메모리가 ${cand.ram_gb}GB로 필수 기준(${hard.min_ram_gb}GB 이상)을 충족합니다.`;
    case 'preferred_brand_match':
      return `선호하시는 제조사(${brandLabel}) 제품입니다.`;
    case 'pen_support_verified':
      return '공식 사양에서 펜 입력 지원이 확인된 모델입니다.';
    case 'anc_support_verified':
      return '액티브 노이즈 캔슬링(ANC) 지원이 공식 사양에서 확인되었습니다.';
    case 'cellular_support_verified':
      return '단독 셀룰러(LTE) 연결을 지원하는 구성입니다.';
    case 'water_resistance_verified':
      return `공식 방수·방진 등급(${reason.value})이 확인된 제품입니다.`;
    case 'os_compatibility_verified':
      return `${reason.value === 'ios' ? 'iPhone(iOS/watchOS)' : 'Android(Wear OS)'} 생태계 호환성이 확인된 스마트워치입니다.`;
    case 'discrete_gpu_equipped':
      return `외장 그래픽(${reason.value})을 탑재해 그래픽·고부하 작업에 유리합니다.`;
    case 'high_refresh_display':
      return `${reason.value}Hz 고주사율 디스플레이를 탑재했습니다.`;
    case 'high_res_audio_codec':
      return `고음질 블루투스 코덱(${reason.value})을 지원합니다.`;
    case 'gps_health_sensor_equipped':
      return '내장 GPS 및 건강·운동 측정 센서를 지원합니다.';
    case 'high_power_speaker_output':
      return `정격 ${reason.value}W 출력을 지원하는 블루투스 스피커입니다.`;
    default:
      return '확인된 공식 사양과 가격 기준을 충족합니다.';
  }
}

function buildCatalogObjectiveSummary(cand) {
  const specs = cand.specifications || {};
  const opts = cand.options || {};
  const parts = [`${cand.model_name} (${cand.model_number})`];
  if (cand.storage_gb != null) parts.push(`${cand.storage_gb}GB`);
  if (cand.ram_gb != null) parts.push(`RAM ${cand.ram_gb}GB`);
  if (opts.cpu || specs.cpu) parts.push(opts.cpu || specs.cpu);
  else if (specs.chipset) parts.push(specs.chipset);
  if (opts.gpu || specs.gpu) parts.push(opts.gpu || specs.gpu);
  if (cand.screen_inches != null) parts.push(`${cand.screen_inches}인치`);
  if (cand.case_size_mm != null) parts.push(`${cand.case_size_mm}mm`);
  if (cand.connectivity) parts.push(cand.connectivity.toUpperCase());
  if (cand.weight_g != null) parts.push(`${cand.weight_g}g`);
  return parts.join(' · ');
}

function buildCatalogEvidenceForCandidate(cand) {
  const evidence = [
    {
      variant_id: String(cand.sku_id),
      field: 'price',
      price_observation_id: cand.price?.observation_id ?? null,
      total_krw: cand.price?.amount_krw ?? null
    }
  ];
  for (const field of ['storage_gb', 'ram_gb', 'screen_inches', 'refresh_hz', 'battery_mah', 'battery_wh', 'battery_hours', 'weight_g', 'case_size_mm', 'power_w']) {
    if (typeof cand[field] === 'number' && Number.isFinite(cand[field])) {
      evidence.push({
        variant_id: String(cand.sku_id),
        field,
        value: cand[field]
      });
      if (evidence.length >= 4) break;
    }
  }
  return evidence;
}

function buildCatalogProsAndCons(entry, hard) {
  const cand = entry.candidate;
  const specs = cand.specifications || {};
  const opts = cand.options || {};
  const pros = [];
  if (Array.isArray(cand.game_compatibility)) {
    for (const g of cand.game_compatibility) {
      if (['meets_target_tier', 'meets_recommended', 'meets_minimum'].includes(g.status) && g.summary_note && !pros.includes(g.summary_note)) {
        pros.push(g.summary_note);
      }
    }
  }

  for (const r of (cand.eligible_reasons || []).slice(0, 4)) {
    const desc = renderCatalogReasonDescription(r, cand, hard);
    if (desc && !pros.includes(desc)) pros.push(desc);
  }
  if (cand.storage_gb != null && pros.length < 4) pros.push(`저장 용량 ${cand.storage_gb}GB 구성`);
  if (cand.ram_gb != null && pros.length < 4) pros.push(`메모리 RAM ${cand.ram_gb}GB 탑재`);
  if ((opts.cpu || specs.cpu || specs.chipset) && pros.length < 4) {
    pros.push(`프로세서: ${opts.cpu || specs.cpu || specs.chipset}`);
  }
  if (cand.weight_g != null && pros.length < 4) pros.push(`무게 ${cand.weight_g}g`);

  const cons = [...(entry.insufficient_info_notes || [])];
  if (Array.isArray(cand.game_compatibility)) {
    for (const g of cand.game_compatibility) {
      if (g.status === 'below_minimum' && g.summary_note && !cons.includes(g.summary_note)) {
        cons.push(g.summary_note);
      }
    }
  }
  if (entry.price_caution && !cons.includes(entry.price_caution)) {
    cons.push(entry.price_caution);
  }
  if (!cons.length) {
    cons.push('실제 판매처별 재고 및 배송비 조건은 구매 링크에서 최종 확인이 필요합니다.');
  }
  return { pros: pros.slice(0, 4), cons: cons.slice(0, 3) };
}

function resolveTopEntriesAndRanking(rankingResult, aiContext) {
  if (rankingResult && Array.isArray(rankingResult.top_candidates)) {
    return {
      topEntries: rankingResult.top_candidates,
      serverRankingItems: rankingResult.public_ranking || []
    };
  }
  const serverRankingItems = Array.isArray(aiContext?.server_ranking?.items)
    ? aiContext.server_ranking.items
    : [];
  const candById = new Map((aiContext?.candidates_snapshot || []).map(c => [String(c.sku_id || c.variant_id), c]));
  const topEntries = serverRankingItems
    .map(sr => {
      const candidate = candById.get(String(sr.sku_id || sr.variant_id));
      if (!candidate) return null;
      return {
        candidate,
        rank: sr.rank,
        effective_price_krw: sr.effective_price_krw ?? candidate.price?.amount_krw ?? 0,
        price_source: sr.price_source ?? candidate.price?.price_source ?? 'danawa_reference',
        insufficient_info: Boolean(sr.insufficient_info),
        insufficient_info_notes: sr.insufficient_info_notes || [],
        price_caution: sr.price_caution || null
      };
    })
    .filter(Boolean);
  return { topEntries, serverRankingItems };
}

function buildCatalogFallbackRecommendationOutput(arg1, arg2 = null) {
  const aiContext = arg2 || arg1;
  const rankingResult = arg2 ? arg1 : null;
  const { topEntries } = resolveTopEntriesAndRanking(rankingResult, aiContext);
  const common = aiContext?.profile_snapshot?.common || {};
  const soft = aiContext?.purchase_conditions?.soft || {};
  const hard = aiContext?.purchase_conditions?.hard || {};

  const profileRefs = [];
  if (common.spending_style) profileRefs.push('common.spending_style');
  if (Array.isArray(common.usages) && common.usages.length) profileRefs.push('common.usages');
  if (Array.isArray(soft.preferred_brands) && soft.preferred_brands.length) profileRefs.push('soft.preferred_brands');
  if (soft.preferred_os) profileRefs.push('soft.preferred_os');
  if (Array.isArray(soft.priorities) && soft.priorities.length) profileRefs.push('soft.priorities');
  if (soft.value_focus) profileRefs.push('soft.value_focus');
  if (soft.spending_intent) profileRefs.push('soft.spending_intent');
  if (!profileRefs.length) profileRefs.push('common.usages');

  const items = topEntries.map(entry => {
    const cand = entry.candidate;
    const reasonCodes = (cand.eligible_reasons || []).map(r => r.code).slice(0, 3);
    const evidence = buildCatalogEvidenceForCandidate(cand);
    const { pros, cons } = buildCatalogProsAndCons(entry, hard);
    const uncertainties = [...(entry.insufficient_info_notes || [])];
    if (entry.price_caution && !uncertainties.includes(entry.price_caution)) {
      uncertainties.push(entry.price_caution);
    }
    const priceText = `${Number(entry.effective_price_krw).toLocaleString('ko-KR')}원`;
    const explanation = `${entry.rank}순위 추천: ${cand.brand} ${cand.model_name} (${buildCatalogObjectiveSummary(cand)}) — 참고 최저가 ${priceText} 기준으로 필수 조건과 사용 목적 가중치에 가장 잘 부합합니다.`;

    return {
      variant_id: String(cand.sku_id),
      rank: entry.rank,
      profile_refs: profileRefs,
      reason_codes: reasonCodes,
      evidence,
      uncertainties,
      explanation,
      pros,
      cons
    };
  });

  return {
    status: 'recommend',
    items,
    questions: []
  };
}

function validateCatalogRecommendationOutput(aiOutput, aiContext, rankingResult = null) {
  if (!isPlainObject(aiOutput)) {
    return { valid: false, errors: ['OUTPUT_NOT_OBJECT'] };
  }
  const status = aiOutput.status === 'success' ? 'recommend' : aiOutput.status;
  if (status !== 'recommend') {
    return { valid: false, errors: ['INVALID_STATUS'] };
  }
  const { topEntries, serverRankingItems } = resolveTopEntriesAndRanking(rankingResult, aiContext);
  if (!Array.isArray(aiOutput.items) || aiOutput.items.length !== serverRankingItems.length) {
    return { valid: false, errors: ['SERVER_RANKING_COUNT_MISMATCH'] };
  }

  const topBySkuId = new Map(topEntries.map(e => [String(e.candidate.sku_id), e]));
  const hard = aiContext?.purchase_conditions?.hard || {};
  const errors = [];
  const validatedItems = [];

  for (let i = 0; i < serverRankingItems.length; i++) {
    const expected = serverRankingItems[i];
    const actual = aiOutput.items[i];
    if (!isPlainObject(actual) || String(actual.variant_id || '') !== String(expected.variant_id) || actual.rank !== expected.rank) {
      return { valid: false, errors: [`SERVER_RANKING_MISMATCH:${i + 1}`] };
    }
    const entry = topBySkuId.get(String(expected.variant_id));
    if (!entry) {
      return { valid: false, errors: [`SKU_NOT_FOUND:${expected.variant_id}`] };
    }
    const cand = entry.candidate;

    if (!Array.isArray(actual.profile_refs) || actual.profile_refs.length === 0) {
      errors.push(`EMPTY_PROFILE_REFS:${cand.sku_id}`);
      continue;
    }

    const eligibleMap = new Map((cand.eligible_reasons || []).map(r => [r.code, r]));
    const rawCodes = Array.isArray(actual.reason_codes) ? actual.reason_codes : [];
    const verifiedReasons = [];
    const seenCodes = new Set();
    for (const code of rawCodes) {
      if (!ALLOWED_CATALOG_REASON_CODES.includes(code) || !eligibleMap.has(code)) {
        errors.push(`UNVERIFIED_REASON_FOR_CANDIDATE:${cand.sku_id}:${code}`);
        continue;
      }
      if (!seenCodes.has(code)) {
        seenCodes.add(code);
        const r = eligibleMap.get(code);
        verifiedReasons.push({
          code: r.code,
          field: r.field,
          value: r.value,
          description: renderCatalogReasonDescription(r, cand, hard)
        });
      }
    }
    if (verifiedReasons.length === 0) {
      errors.push(`NO_VALID_REASONS:${cand.sku_id}`);
      continue;
    }

    // 요청 우선순위·용도·조건에 맞는 확인된 DB 사양 근거를 최상단에 보강 (5대 공통 카테고리 전체)
    const soft = aiContext?.purchase_conditions?.soft || {};
    const reqPriorities = Array.isArray(soft.priorities) ? soft.priorities : [];
    const reqUsages = Array.isArray(hard.usages) ? hard.usages : [];
    const specs = cand.specifications || {};
    const opts = cand.options || {};
    const existingText = verifiedReasons.map(r => r.description).join(' ');
    const focusReasons = [];
    const pushFocus = (code, field, value, description, dedupeRx) => {
      if (dedupeRx && dedupeRx.test(existingText)) return;
      if (focusReasons.some(r => r.code === code)) return;
      focusReasons.push({ code, field, value, description });
    };

    const wantsBattery = reqPriorities.includes('battery') || hard.min_battery_mah != null || hard.min_battery_wh != null || hard.min_battery_hours != null;
    const wantsDisplay = reqPriorities.includes('display') || hard.min_refresh_hz != null || hard.min_screen_inches != null || hard.max_screen_inches != null;
    const wantsPortability = reqPriorities.includes('portability') || hard.max_weight_g != null;
    const wantsPerf = reqPriorities.includes('performance') || reqUsages.includes('gaming') || reqUsages.includes('coding') || hard.require_discrete_gpu === true;

    if (cand.category === 'smartwatch' && (hard.min_case_size_mm != null || hard.max_case_size_mm != null || cand.case_size_mm != null)) {
      if (cand.case_size_mm != null && (hard.min_case_size_mm != null || hard.max_case_size_mm != null)) {
        pushFocus('priority_case_size_spec', 'case_size_mm', cand.case_size_mm, `케이스 크기 ${cand.case_size_mm}mm 사양이 요청 조건과 일치합니다.`, /mm/);
      }
    }
    if (wantsBattery) {
      if (specs.battery_hours != null) {
        const caseTxt = specs.case_battery_hours ? ` (케이스 포함 최대 ${specs.case_battery_hours}시간)` : '';
        pushFocus('priority_battery_spec', 'battery_hours', specs.battery_hours, `배터리 재생·사용 시간 최대 ${specs.battery_hours}시간${caseTxt} 사양이 확인되었습니다.`, /배터리|시간/);
      } else if (specs.battery_wh != null) {
        pushFocus('priority_battery_spec', 'battery_wh', specs.battery_wh, `배터리 용량 ${specs.battery_wh}Wh 사양이 확인되었습니다.`, /Wh/);
      } else if (cand.battery_mah != null || specs.battery_mah != null) {
        const mah = Number(cand.battery_mah ?? specs.battery_mah);
        pushFocus('priority_battery_spec', 'battery_mah', mah, `배터리 용량 ${mah.toLocaleString('ko-KR')}mAh 사양이 확인되었습니다.`, /mAh/);
      }
    }
    if (wantsDisplay && (cand.screen_inches != null || specs.screen_inches != null || cand.refresh_hz != null || specs.refresh_hz != null)) {
      const inch = cand.screen_inches ?? specs.screen_inches;
      const hz = cand.refresh_hz ?? specs.refresh_hz;
      const parts = [];
      if (inch != null) parts.push(`${inch}인치`);
      if (hz != null) parts.push(`최대 ${hz}Hz 주사율`);
      if (parts.length) {
        pushFocus('priority_display_spec', 'display', parts.join(' · '), `디스플레이 사양(${parts.join(' · ')})이 확인되었습니다.`, /디스플레이|인치/);
      }
    }
    if (wantsPerf) {
      const cpu = opts.cpu || specs.cpu || specs.chipset || null;
      const gpu = opts.gpu || specs.gpu || null;
      const perfParts = [];
      if (cpu) perfParts.push(cpu);
      if (gpu && !/내장|통합|integrated/i.test(String(gpu))) perfParts.push(gpu);
      if (cand.ram_gb != null) perfParts.push(`RAM ${cand.ram_gb}GB`);
      if (perfParts.length) {
        pushFocus('priority_performance_spec', 'cpu', perfParts.join(' · '), `성능 사양(${perfParts.join(' · ')})이 확인되었습니다.`, /외장 그래픽|프로세서/);
      }
    }
    if (wantsPortability && (cand.weight_g != null || specs.weight_g != null)) {
      const w = Number(cand.weight_g ?? specs.weight_g);
      const wLabel = w >= 1000 ? `${(w / 1000).toFixed(2)}kg` : `${w}g`;
      pushFocus('priority_portability_spec', 'weight_g', w, `무게 ${wLabel}으로 휴대성을 고려한 사양입니다.`, /무게/);
    }
    if (cand.category === 'earbuds') {
      if (hard.require_multipoint && specs.multipoint === true) {
        pushFocus('priority_multipoint_spec', 'multipoint', true, '멀티포인트 동시 연결을 지원하는 모델입니다.', /멀티포인트/);
      }
      if (hard.require_transparency_mode && specs.transparency_mode === true) {
        pushFocus('priority_transparency_spec', 'transparency_mode', true, '주변 소리 듣기(외부 소리 허용) 모드를 지원합니다.', /주변 소리/);
      }
    }
    if (cand.category === 'speaker' && hard.require_multipairing && specs.multipairing === true) {
      pushFocus('priority_multipairing_spec', 'multipairing', true, '멀티페어링(2대 동시 연결)을 지원합니다.', /멀티페어링/);
    }
    if (cand.category === 'tablet' && hard.require_keyboard && specs.keyboard_supported === true) {
      pushFocus('priority_keyboard_spec', 'keyboard_supported', true, '전용 키보드 액세서리 연결을 지원합니다.', /키보드/);
    }
    if (focusReasons.length) {
      verifiedReasons.unshift(...focusReasons);
    }

    if (!Array.isArray(actual.evidence) || actual.evidence.length === 0) {
      errors.push(`EMPTY_EVIDENCE:${cand.sku_id}`);
      continue;
    }

    const verifiedEvidence = [];
    for (const ev of actual.evidence) {
      if (!isPlainObject(ev) || String(ev.variant_id) !== String(cand.sku_id) || !ALLOWED_CATALOG_EVIDENCE_FIELDS.includes(ev.field)) {
        const badField = isPlainObject(ev) && typeof ev.field === 'string' && ev.field ? `:${ev.field}` : '';
        errors.push(`INVALID_EVIDENCE_ENTRY:${cand.sku_id}${badField}`);
        continue;
      }
      if (ev.field === 'price') {
        const expectedObsId = String(cand.price.observation_id);
        const evObsId = ev.price_observation_id == null ? null : String(ev.price_observation_id);
        const expectedKrw = Number(cand.price.amount_krw);
        const evKrw = Number(ev.total_krw ?? ev.value);
        if (evObsId !== expectedObsId || evKrw !== expectedKrw) {
          errors.push(`PRICE_EVIDENCE_MISMATCH:${cand.sku_id}`);
          continue;
        }
        verifiedEvidence.push({
          variant_id: String(cand.sku_id),
          field: 'price',
          price_observation_id: expectedObsId,
          total_krw: null,
          budget_basis_krw: expectedKrw,
          price_source: cand.price.price_source
        });
      } else {
        const actualVal = cand[ev.field];
        if (actualVal === null || actualVal === undefined || Number(ev.value) !== Number(actualVal)) {
          errors.push(`SPEC_EVIDENCE_MISMATCH:${cand.sku_id}:${ev.field}`);
          continue;
        }
        verifiedEvidence.push({
          variant_id: String(cand.sku_id),
          field: ev.field,
          value: Number(actualVal)
        });
      }
    }
    if (errors.length > 0) continue;

    const { pros, cons } = buildCatalogProsAndCons(entry, hard);
    const uncertainties = [...(entry.insufficient_info_notes || [])];
    if (entry.price_caution && !uncertainties.includes(entry.price_caution)) {
      uncertainties.push(entry.price_caution);
    }
    const explanation = verifiedReasons.map(r => r.description).join(' ');

    const referencePrice = {
      observation_id: cand.price.observation_id,
      amount_minor: cand.price.amount_minor,
      amount_krw: cand.price.amount_krw,
      currency: cand.price.currency,
      seller_name: cand.price.seller_name,
      product_url: cand.price.product_url,
      observed_at: cand.price.observed_at,
      checked_at: cand.price.checked_at,
      scope: cand.price.scope,
      price_source: cand.price.price_source,
      label: cand.price.price_label
    };

    validatedItems.push({
      rank: expected.rank,
      category: cand.category,
      brand: cand.brand,
      model_id: String(cand.model_id),
      model_name: cand.model_name,
      model_number: cand.model_number,
      sku_id: String(cand.sku_id),
      sku_code: cand.sku_code,
      variant_id: String(cand.sku_id),
      smartphone_id: String(cand.model_id),
      storage_gb: cand.storage_gb,
      ram_gb: cand.ram_gb,
      color: cand.color,
      connectivity: cand.connectivity,
      options: cand.options,
      specifications: cand.specifications,
      reference_price: referencePrice,
      product: {
        category: cand.category,
        model_id: String(cand.model_id),
        sku_id: String(cand.sku_id),
        sku_code: cand.sku_code,
        brand: cand.brand,
        model_name: cand.model_name,
        model_number: cand.model_number,
        domestic_model_number: cand.model_number,
        released_on: cand.released_on,
        released_on_kr: cand.released_on_kr,
        storage_gb: cand.storage_gb,
        ram_gb: cand.ram_gb,
        color: cand.color,
        connectivity: cand.connectivity,
        screen_inches: cand.screen_inches,
        refresh_hz: cand.refresh_hz,
        battery_mah: cand.battery_mah,
        battery_wh: cand.battery_wh,
        battery_hours: cand.battery_hours,
        case_battery_hours: cand.case_battery_hours ?? null,
        weight_g: cand.weight_g,
        specifications: cand.specifications,
        options: cand.options,
        objective_summary: buildCatalogObjectiveSummary(cand),
        ...resolveProductImages(cand),
        sources: cand.sources
      },
      price: { ...cand.price },
      profile_refs: [...new Set(actual.profile_refs)],
      reasons: verifiedReasons,
      evidence: verifiedEvidence,
      ...(cand.comparison_with_owned ? {
        comparison_with_owned: cand.comparison_with_owned,
        verified_improvements: cand.comparison_with_owned.improvements || [],
        limitations: cand.comparison_with_owned.tradeoffs || [],
        cost_analysis: cand.comparison_with_owned.cost_analysis || null
      } : {}),
      ...(Array.isArray(cand.game_compatibility) && cand.game_compatibility.length ? {
        game_compatibility: cand.game_compatibility
      } : {}),
      cautions: uncertainties,
      uncertainties,
      explanation,
      pros,
      cons
    });
  }

  if (errors.length > 0 || validatedItems.length === 0) {
    return { valid: false, errors: errors.length ? errors : ['NO_VALIDATED_ITEMS'] };
  }
  return {
    valid: true,
    result: {
      status: 'recommend',
      items: validatedItems,
      questions: []
    }
  };
}

function buildCatalogRelaxationQuestions(category, hard, excludedCandidates = []) {
  const catLabel = categories[category] || category;
  const counts = new Map();
  for (const ex of Array.isArray(excludedCandidates) ? excludedCandidates : []) {
    const rawReason = String(ex?.reason || '');
    const key = rawReason.startsWith('OS_') ? rawReason.split(':')[0] : rawReason;
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }

  const reasonSummaryMap = [
    ['OVER_BUDGET', '예산 초과'],
    ['UNDER_BUDGET', '최소 예산 미만'],
    ['RAM_BELOW_MIN', '최소 RAM 미달'],
    ['STORAGE_BELOW_MIN', '저장 용량 미달'],
    ['WEIGHT_ABOVE_MAX', '무게 제한 초과'],
    ['REFRESH_BELOW_MIN', '주사율 미달'],
    ['SCREEN_SIZE_BELOW_MIN', '화면 크기 하한 미달'],
    ['SCREEN_SIZE_ABOVE_MAX', '화면 크기 상한 초과'],
    ['BATTERY_MAH_BELOW_MIN', '배터리 용량(mAh) 미달'],
    ['BATTERY_WH_BELOW_MIN', '배터리 용량(Wh) 미달'],
    ['BATTERY_HOURS_BELOW_MIN', '배터리 사용 시간 미달'],
    ['POWER_W_BELOW_MIN', '스피커 출력(W) 미달'],
    ['WATER_RESISTANCE_BELOW_RANK', '방수 등급 기준 미달'],
    ['GPU_TIER_BELOW_MIN', '외장 GPU(RTX) 등급 미달'],
    ['CASE_SIZE_OUT_OF_RANGE', '워치 케이스 크기(mm) 불일치'],
    ['RELEASE_YEAR_BELOW_MIN', '출시 연도 기준 미달'],
    ['CODEC_NOT_SUPPORTED', '요구 오디오 코덱 미지원'],
    ['PORT_NOT_SUPPORTED', '요구 확장 포트 미지원'],
    ['MULTIPOINT_REQUIRED', '멀티포인트 미지원'],
    ['TRANSPARENCY_MODE_REQUIRED', '주변소리 듣기 미지원'],
    ['MULTIPAIRING_REQUIRED', '멀티페어링 미지원'],
    ['DISCRETE_GPU_REQUIRED', '외장 GPU 미탑재'],
    ['PEN_SUPPORT_UNVERIFIED_OR_FALSE', '펜 미지원'],
    ['KEYBOARD_SUPPORT_UNVERIFIED_OR_FALSE', '키보드 미지원'],
    ['ANC_UNVERIFIED_OR_FALSE', '노이즈캔슬링(ANC) 미지원'],
    ['CELLULAR_NOT_SUPPORTED', '셀룰러(LTE/5G) 미지원'],
    ['WATER_RESISTANCE_UNVERIFIED', '방수 미지원'],
    ['GPS_UNVERIFIED', '단독 GPS 미지원'],
    ['BRAND_MISMATCH', '제조사 제한'],
    ['BRAND_EXCLUDED', '제외 제조사 조건'],
    ['GAME_PLATFORM_UNSUPPORTED', '요청 게임 OS 미지원'],
    ['OS_INCOMPATIBLE', '호환 OS 불일치'],
    ['OS_MISMATCH', '운영체제 불일치'],
    ['MISSING_PRICE', '가격 정보 없음']
  ];
  const bottleneckSummary = reasonSummaryMap
    .filter(([code]) => counts.get(code) > 0)
    .sort((a, b) => (counts.get(b[0]) || 0) - (counts.get(a[0]) || 0))
    .slice(0, 3)
    .map(([code, label]) => `${label} ${counts.get(code)}건 제외`);

  const summarySuffix = bottleneckSummary.length ? ` (${bottleneckSummary.join(', ')})` : '';
  const questions = [`조건을 모두 만족하는 ${catLabel} 후보가 없습니다.${summarySuffix} 완화가 가능한 조건을 선택해 주세요.`];

  const candidatePrompts = [];
  if (hard.budget_min_krw !== null && hard.budget_min_krw !== undefined) {
    candidatePrompts.push({
      count: counts.get('UNDER_BUDGET') || 0,
      text: `최소 예산(${hard.budget_min_krw.toLocaleString('ko-KR')}원) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.budget_max_krw !== null && hard.budget_max_krw !== undefined) {
    candidatePrompts.push({
      count: counts.get('OVER_BUDGET') || 0,
      text: `예산 상한(${hard.budget_max_krw.toLocaleString('ko-KR')}원)을 조정할 수 있나요?`
    });
  }
  if (hard.min_storage_gb != null) {
    candidatePrompts.push({
      count: counts.get('STORAGE_BELOW_MIN') || 0,
      text: `최소 저장 용량(${hard.min_storage_gb}GB) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_ram_gb != null) {
    candidatePrompts.push({
      count: counts.get('RAM_BELOW_MIN') || 0,
      text: `최소 RAM(${hard.min_ram_gb}GB) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.max_weight_g != null) {
    candidatePrompts.push({
      count: counts.get('WEIGHT_ABOVE_MAX') || 0,
      text: `최대 무게(${hard.max_weight_g}g 이하) 조건을 완화할 수 있나요?`
    });
  }
  if (hard.min_refresh_hz != null) {
    candidatePrompts.push({
      count: counts.get('REFRESH_BELOW_MIN') || 0,
      text: `최소 화면 주사율(${hard.min_refresh_hz}Hz) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_screen_inches != null) {
    candidatePrompts.push({
      count: counts.get('SCREEN_SIZE_BELOW_MIN') || 0,
      text: `최소 화면 크기(${hard.min_screen_inches}인치 이상) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.max_screen_inches != null) {
    candidatePrompts.push({
      count: counts.get('SCREEN_SIZE_ABOVE_MAX') || 0,
      text: `최대 화면 크기(${hard.max_screen_inches}인치 이하) 제한을 완화할 수 있나요?`
    });
  }
  if (hard.min_battery_mah != null) {
    candidatePrompts.push({
      count: counts.get('BATTERY_MAH_BELOW_MIN') || 0,
      text: `최소 배터리 용량(${hard.min_battery_mah}mAh) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_battery_wh != null) {
    candidatePrompts.push({
      count: counts.get('BATTERY_WH_BELOW_MIN') || 0,
      text: `최소 배터리 용량(${hard.min_battery_wh}Wh) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_battery_hours != null) {
    candidatePrompts.push({
      count: counts.get('BATTERY_HOURS_BELOW_MIN') || 0,
      text: `최소 배터리 사용 시간(${hard.min_battery_hours}시간) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_power_w != null) {
    candidatePrompts.push({
      count: counts.get('POWER_W_BELOW_MIN') || 0,
      text: `최소 스피커 출력(${hard.min_power_w}W) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_water_resistance_rank != null) {
    candidatePrompts.push({
      count: counts.get('WATER_RESISTANCE_BELOW_RANK') || 0,
      text: '방수·방진 세부 등급(IP68/IP67/5ATM 등) 기준을 낮출 수 있나요?'
    });
  }
  if (hard.min_gpu_tier != null) {
    candidatePrompts.push({
      count: counts.get('GPU_TIER_BELOW_MIN') || 0,
      text: `최소 외장 GPU 등급(RTX ${hard.min_gpu_tier} 이상) 조건을 낮출 수 있나요?`
    });
  }
  if (hard.min_case_size_mm != null || hard.max_case_size_mm != null) {
    const rangeLabel = hard.min_case_size_mm != null && hard.max_case_size_mm != null
      ? `${hard.min_case_size_mm}~${hard.max_case_size_mm}mm`
      : hard.min_case_size_mm != null ? `${hard.min_case_size_mm}mm 이상` : `${hard.max_case_size_mm}mm 이하`;
    candidatePrompts.push({
      count: counts.get('CASE_SIZE_OUT_OF_RANGE') || 0,
      text: `워치 케이스 크기(${rangeLabel}) 조건을 완화할 수 있나요?`
    });
  }
  if (hard.min_release_year != null) {
    candidatePrompts.push({
      count: counts.get('RELEASE_YEAR_BELOW_MIN') || 0,
      text: `출시 연도(${hard.min_release_year}년 이후) 조건을 이전 연도 모델까지 넓힐 수 있나요?`
    });
  }
  if (Array.isArray(hard.required_codecs) && hard.required_codecs.length > 0) {
    candidatePrompts.push({
      count: counts.get('CODEC_NOT_SUPPORTED') || 0,
      text: `필수 오디오 코덱(${hard.required_codecs.join(', ')}) 조건을 완화할 수 있나요?`
    });
  }
  if (Array.isArray(hard.required_ports) && hard.required_ports.length > 0) {
    candidatePrompts.push({
      count: counts.get('PORT_NOT_SUPPORTED') || 0,
      text: `필수 확장 포트(${hard.required_ports.join(', ').toUpperCase()}) 조건을 완화할 수 있나요?`
    });
  }
  if (hard.require_multipoint) {
    candidatePrompts.push({
      count: counts.get('MULTIPOINT_REQUIRED') || 0,
      text: '멀티포인트(2대 동시 연결) 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.require_transparency_mode) {
    candidatePrompts.push({
      count: counts.get('TRANSPARENCY_MODE_REQUIRED') || 0,
      text: '주변소리 듣기(외부소음 허용) 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.require_multipairing) {
    candidatePrompts.push({
      count: counts.get('MULTIPAIRING_REQUIRED') || 0,
      text: '멀티페어링(스테레오 연결) 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.require_discrete_gpu) {
    candidatePrompts.push({
      count: counts.get('DISCRETE_GPU_REQUIRED') || 0,
      text: '외장 그래픽(GPU) 필수 조건을 내장 그래픽 포함으로 완화할 수 있나요?'
    });
  }
  if (hard.require_pen) {
    candidatePrompts.push({
      count: counts.get('PEN_SUPPORT_UNVERIFIED_OR_FALSE') || 0,
      text: '펜 입력 필수 조건을 선호 조건으로 완화할 수 있나요?'
    });
  }
  if (hard.require_keyboard) {
    candidatePrompts.push({
      count: counts.get('KEYBOARD_SUPPORT_UNVERIFIED_OR_FALSE') || 0,
      text: '전용 키보드 지원 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.require_anc) {
    candidatePrompts.push({
      count: counts.get('ANC_UNVERIFIED_OR_FALSE') || 0,
      text: '액티브 노이즈 캔슬링(ANC) 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.require_cellular) {
    candidatePrompts.push({
      count: counts.get('CELLULAR_NOT_SUPPORTED') || 0,
      text: '셀룰러(LTE) 필수 조건을 Wi-Fi/블루투스 모델까지 넓힐 수 있나요?'
    });
  }
  if (hard.require_water_resistance) {
    candidatePrompts.push({
      count: counts.get('WATER_RESISTANCE_UNVERIFIED') || 0,
      text: '방수 등급 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.require_gps) {
    candidatePrompts.push({
      count: counts.get('GPS_UNVERIFIED') || 0,
      text: '단독 GPS 필수 조건을 완화할 수 있나요?'
    });
  }
  if (hard.required_os || hard.compatible_os) {
    candidatePrompts.push({
      count: (counts.get('OS_MISMATCH') || 0) + (counts.get('OS_INCOMPATIBLE') || 0),
      text: `운영체제(${hard.required_os || hard.compatible_os}) 제한을 다른 OS까지 넓혀서 볼까요?`
    });
  }
  if (Array.isArray(hard.allowed_brands) && hard.allowed_brands.length > 0) {
    candidatePrompts.push({
      count: counts.get('BRAND_MISMATCH') || 0,
      text: '제조사 제한 범위를 넓힐 수 있나요?'
    });
  }
  if (Array.isArray(hard.excluded_brands) && hard.excluded_brands.length > 0) {
    candidatePrompts.push({
      count: counts.get('BRAND_EXCLUDED') || 0,
      text: `제외한 제조사(${hard.excluded_brands.join(', ')}) 조건을 완화할 수 있나요?`
    });
  }

  candidatePrompts.sort((a, b) => b.count - a.count);
  for (const item of candidatePrompts) {
    questions.push(item.text);
  }
  return questions;
}

function attachColorOptionsToCatalogItems(items, allCandidates) {
  return items.map(item => {
    const siblings = allCandidates.filter(c =>
      String(c.model_id) === String(item.model_id) &&
      c.storage_gb === item.product.storage_gb &&
      c.ram_gb === item.product.ram_gb &&
      c.connectivity === item.product.connectivity &&
      JSON.stringify(c.options) === JSON.stringify(item.product.options)
    );
    const colors = new Map();
    for (const s of siblings) {
      const colorKey = s.color || s.sku_code || s.sku_id;
      if (!colors.has(colorKey)) {
        colors.set(colorKey, {
          color: s.color,
          sku_id: String(s.sku_id),
          sku_code: s.sku_code,
          variant_id: String(s.sku_id)
        });
      }
    }
    return {
      ...item,
      representative_variant_id: String(item.sku_id),
      color_options: [...colors.values()]
    };
  });
}

module.exports = {
  ALLOWED_CATALOG_REASON_CODES,
  ALLOWED_CATALOG_EVIDENCE_FIELDS,
  inferSmartwatchCompatibleOs,
  buildEligibleReasonsForCatalog,
  renderCatalogReasonDescription,
  buildCatalogObjectiveSummary,
  buildCatalogEvidenceForCandidate,
  buildCatalogProsAndCons,
  buildCatalogFallbackRecommendationOutput,
  validateCatalogRecommendationOutput,
  buildCatalogRelaxationQuestions,
  attachColorOptionsToCatalogItems
};
