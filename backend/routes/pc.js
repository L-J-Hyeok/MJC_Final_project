'use strict';

const express = require('express');
const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const wrap = require('../http/async-handler');
const createRequestAbortSignal = require('../http/request-abort');
const limiterFactory = require('../auth/limiter');
const connection = require('../db/connection');
const pcCatalog = require('../services/pc/catalog');
const pcEngine = require('../services/pc/engine');
const { createAiAdapter, detectPromptInjection } = require('../services/ai-adapter');
const { createAiResponseCache } = require('../services/ai-response-cache');
const opsMetrics = require('../services/ops-metrics');

const pcLimiter = limiterFactory();
const defaultAiAdapter = createAiAdapter();
const MAX_SAVED_PC_BUILDS = 20;

const ALLOWED_GAME_SLUGS = new Set(pcCatalog.PC_GAME_SLUGS);

const FALLBACK_REASON_LABELS = Object.freeze({
  budget_limit_met: '목표 예산 상한 내에서 호환 가능한 최적 부품으로 구성했습니다.',
  budget_headroom: '목표 예산 대비 여유 금액을 확보한 구성입니다.',
  game_requirement_met: '선택한 게임의 공식 요구 사양을 충족합니다.',
  no_cpu_gpu_bottleneck: 'CPU와 그래픽카드 간 성능 균형이 우수합니다.',
  work_cpu_multicore_fit: '멀티코어 CPU와 대용량 메모리로 작업 효율을 확보했습니다.',
  cooler_tdp_headroom: 'CPU 최대 전력 대비 쿨러 냉각 여유가 충분합니다.',
  psu_efficiency_headroom: '시스템 피크 전력 대비 정격 파워 출력 여유가 충분합니다.',
  platform_upgrade_path: '추후 CPU·GPU 업그레이드에 유리한 플랫폼입니다.',
  dram_ssd_selected: '안정적인 속도 유지를 위해 DRAM 탑재 NVMe SSD를 선택했습니다.',
  owned_part_reused: '보유 중인 부품을 유지하고 나머지 부품만 호환성에 맞춰 구성했습니다.'
});

function fail(code, status, message) {
  return Object.assign(new Error(message || code), { code, status });
}

function buildInterpretedSummary(hard = {}, soft = {}) {
  const parts = [];
  if (hard.budget_max_krw) parts.push(`${Math.round(hard.budget_max_krw / 10000)}만 원 예산`);
  const uLabel = { gaming: '게이밍', work: '영상·그래픽 작업', coding_ai: '코딩·AI 개발', stream: '원컴 방송', office: '사무·가정용' }[hard.usage];
  if (uLabel) parts.push(uLabel);
  if (hard.display_target?.resolution) {
    const rLabel = hard.display_target.resolution === '2160p' ? '4K' : (hard.display_target.resolution === '1080p' ? 'FHD' : 'QHD');
    parts.push(`${rLabel}${hard.display_target.refresh_hz ? ` ${hard.display_target.refresh_hz}Hz` : ''}`);
  }
  if (hard.target_games?.length) parts.push(`게임 ${hard.target_games.length}종(${hard.game_tier || 'recommended'})`);
  if (hard.cpu_brand) parts.push(hard.cpu_brand.toUpperCase());
  if (soft.color_theme) parts.push(soft.color_theme === 'WHITE' ? '화이트' : '블랙');
  if (hard.require_wifi) parts.push('Wi-Fi 필수');
  return parts.length ? `${parts.join(' · ')} 조건으로 맞춤 8부품 견적을 산출했습니다.` : '요청하신 자연어 조건으로 맞춤 8부품 견적을 산출했습니다.';
}

function sanitizeAiParsedPcInput(aiOut) {
  if (!aiOut || typeof aiOut !== 'object') return null;
  const hard = {};
  const soft = {};
  if (['gaming', 'work', 'coding_ai', 'stream', 'office'].includes(aiOut.usage)) hard.usage = aiOut.usage;
  if (['video_edit', '3d_ai', 'dev'].includes(aiOut.work_subtype)) hard.work_subtype = aiOut.work_subtype;
  const budget = Number(aiOut.budget_max_krw);
  if (Number.isSafeInteger(budget) && budget >= 300000 && budget <= 25000000) hard.budget_max_krw = budget;
  if (Array.isArray(aiOut.target_games)) {
    const games = pcEngine.normalizeGameSlugs(aiOut.target_games).filter(s => ALLOWED_GAME_SLUGS.has(s));
    if (games.length) hard.target_games = games;
  }
  if (['minimum', 'recommended', 'high', 'ultra'].includes(aiOut.game_tier)) hard.game_tier = aiOut.game_tier;
  if (['1080p', '1440p', '2160p'].includes(aiOut.display_resolution) || [60, 144].includes(Number(aiOut.display_refresh_hz))) {
    hard.display_target = {
      ...(aiOut.display_resolution && ['1080p', '1440p', '2160p'].includes(aiOut.display_resolution) ? { resolution: aiOut.display_resolution } : {}),
      ...([60, 144].includes(Number(aiOut.display_refresh_hz)) ? { refresh_hz: Number(aiOut.display_refresh_hz) } : {})
    };
  }
  if (['amd', 'intel', 'any'].includes(aiOut.cpu_brand)) hard.cpu_brand = aiOut.cpu_brand;
  if (aiOut.require_x3d === true) hard.require_x3d = true;
  if (['nvidia', 'amd', 'any'].includes(aiOut.gpu_brand)) hard.gpu_brand = aiOut.gpu_brand;
  if (Number.isInteger(aiOut.min_vram_gb) && aiOut.min_vram_gb >= 4 && aiOut.min_vram_gb <= 48) hard.min_vram_gb = aiOut.min_vram_gb;
  if (Number.isInteger(aiOut.min_ram_gb) && aiOut.min_ram_gb >= 8 && aiOut.min_ram_gb <= 256) hard.min_ram_gb = aiOut.min_ram_gb;
  if (['DDR4', 'DDR5'].includes(String(aiOut.memory_type || '').toUpperCase())) hard.memory_type = String(aiOut.memory_type).toUpperCase();
  if (Number.isInteger(aiOut.min_storage_gb) && aiOut.min_storage_gb >= 250 && aiOut.min_storage_gb <= 16384) hard.min_storage_gb = aiOut.min_storage_gb;
  if (['AIR', 'AIO'].includes(String(aiOut.cooler_type || '').toUpperCase())) hard.cooler_type = String(aiOut.cooler_type).toUpperCase();
  if (Number.isInteger(aiOut.min_psu_wattage_w) && aiOut.min_psu_wattage_w >= 400 && aiOut.min_psu_wattage_w <= 2000) hard.min_psu_wattage_w = aiOut.min_psu_wattage_w;
  if (aiOut.require_wifi === true) hard.require_wifi = true;
  if (['ATX', 'mATX', 'ITX'].includes(aiOut.form_factor_limit)) hard.form_factor_limit = aiOut.form_factor_limit;

  if (['budget_saver', 'value', 'balanced', 'premium'].includes(aiOut.spending_intent)) soft.spending_intent = aiOut.spending_intent;
  if (Array.isArray(aiOut.priorities)) {
    const allowedP = ['performance', 'quiet', 'upgradeability', 'budget_efficiency', 'compact_size'];
    const prios = [...new Set(aiOut.priorities.filter(p => allowedP.includes(p)))].slice(0, 5);
    if (prios.length) soft.priorities = prios;
  }
  if (['auto', 'ranked', 'equal'].includes(aiOut.priority_mode)) {
    soft.priority_mode = aiOut.priority_mode;
  }
  if (['BLACK', 'WHITE'].includes(String(aiOut.color_theme || '').toUpperCase())) {
    soft.color_theme = String(aiOut.color_theme).toUpperCase();
  }
  const summary = typeof aiOut.interpreted_summary === 'string' && aiOut.interpreted_summary.trim()
    ? aiOut.interpreted_summary.trim().slice(0, 220)
    : null;
  const assumptions = Array.isArray(aiOut.assumptions)
    ? aiOut.assumptions.map(s => String(s).trim().slice(0, 160)).filter(Boolean).slice(0, 4)
    : [];
  return { hard, soft, summary, assumptions };
}

function buildShareSignature(secret, buildId, userId) {
  return createHmac('sha256', secret).update(`pc-share-v1:${buildId}:${userId}`).digest('hex');
}

function parsePositiveBuildId(raw) {
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,15}$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseShareToken(rawToken) {
  if (typeof rawToken !== 'string') return null;
  const m = /^([1-9][0-9]{0,15})\.([a-f0-9]{64})$/i.exec(rawToken.trim());
  if (!m) return null;
  const id = Number(m[1]);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return { id, sig: m[2].toLowerCase() };
}

function formatSavedBuildRow(r) {
  const ps = r.parts_snapshot || {};
  const enrichedParts = {};
  const partIds = {};
  let currentTotalKrw = 0;
  for (const [k, p] of Object.entries(ps)) {
    if (!p) continue;
    partIds[k] = p.id;
    const livePart = Number(p.id) > 0 ? pcCatalog.getPartById(p.id) : null;
    const livePrice = Number(livePart?.reference_price?.amount_krw);
    const storedPrice = Number(p.amount_krw);
    const liveAmt = (p.is_owned || Number(p.id) === 0)
      ? 0
      : (livePrice > 0 ? livePrice : (storedPrice > 0 ? storedPrice : null));
    if (liveAmt !== null) currentTotalKrw += liveAmt;
    enrichedParts[k] = {
      ...p,
      amount_krw: liveAmt,
      image_url: livePart?.image_url || p.image_url || null,
      specs_json: livePart?.specs_json || p.specs_json || {}
    };
  }
  const savedTotalKrw = Number(r.total_reference_krw) || 0;
  return {
    id: Number(r.id),
    title: r.result_json?.title || `${ps.cpu?.model_name || 'CPU'} + ${ps.gpu?.model_name || 'GPU'}`,
    grade: r.result_json?.grade || 'A',
    saved_total_krw: savedTotalKrw,
    current_total_krw: currentTotalKrw,
    price_diff_krw: currentTotalKrw - savedTotalKrw,
    cpu_name: ps.cpu?.model_name || null,
    gpu_name: ps.gpu?.model_name || null,
    part_ids: partIds,
    parts_snapshot: enrichedParts,
    input_snapshot: r.input_snapshot || {},
    compatibility_report: r.compatibility_report || {},
    result_json: r.result_json || {},
    model_name: r.model_name || null,
    created_at: r.created_at
  };
}

function buildExplainCacheKey(constraints, builds) {
  const digestInput = {
    policy: pcEngine.POLICY_VERSION,
    constraints,
    builds: (builds || []).map(b => ({
      rank: b.rank,
      total: b.total_reference_krw,
      parts: Object.fromEntries(Object.entries(b.parts || {}).map(([k, p]) => [k, p?.id ?? null])),
      reasons: (b.reasons || []).map(r => r.code)
    }))
  };
  return createHash('sha256').update(JSON.stringify(digestInput)).digest('hex');
}

function createPcRouter(deps = {}) {
  const router = express.Router();
  const explainCache = createAiResponseCache({ ttlMs: 10 * 60 * 1000, maxEntries: 200 });
  const pcAnalyzeCache = createAiResponseCache({ ttlMs: 5 * 60 * 1000, maxEntries: 200 });

  async function explainWithCacheAndSingleflight(adapter, { constraints, builds, signal }) {
    const key = buildExplainCacheKey(constraints, builds);
    const { value, cache_hit } = await explainCache.run({
      keyInput: key,
      signal,
      compute: async (sharedSignal) => {
        const aiRes = await adapter.explainPcBuilds({ constraints, builds, signal: sharedSignal });
        const validatedList = pcEngine.validatePcAiExplanation(aiRes.output, builds);
        return {
          validatedList,
          provider: aiRes.provider || 'gemini',
          model: aiRes.model || null
        };
      },
      shouldCache: (value) => value.provider === 'gemini' || value.provider === 'mock'
    });
    return { ...value, cache_hit };
  }

  router.use(wrap(async (req, res, next) => {
    req.pcCatalog = await pcCatalog.ensureDbSynced(connection.getDatabase());
    next();
  }));

  // 1. GET /api/pc/parts — search/list curated PC components
  router.get('/parts', wrap(async (req, res) => {
    const cat = req.pcCatalog || pcCatalog.loadCatalogSync();
    const category = req.query.category !== undefined ? String(req.query.category).trim().toLowerCase() : null;
    if (category && !pcCatalog.CATEGORIES.includes(category)) {
      throw fail('INVALID_INPUT', 422, '유효하지 않은 PC 부품 카테고리입니다.');
    }
    const q = req.query.q !== undefined ? String(req.query.q).trim() : null;
    if (q && q.length > 100) {
      throw fail('INVALID_INPUT', 422, '검색어는 100자 이하여야 합니다.');
    }
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 30;
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
      throw fail('INVALID_INPUT', 422, 'limit은 1~100 사이 정수여야 합니다.');
    }
    const items = pcCatalog.listParts({ category, q, limit: rawLimit });
    res.json({
      data: {
        categories: pcCatalog.CATEGORIES,
        data_source: cat.dataSource,
        total: items.length,
        items
      }
    });
  }));

  // 2. POST /api/pc/builds/recommend — deterministic weighted Top-3 PC build recommendation
  router.post('/builds/recommend', wrap(async (req, res) => {
    const cat = req.pcCatalog || pcCatalog.loadCatalogSync();
    const rateKey = 'pc-recommend:' + (req.session?.user_id || req.ip || 'anon');
    if (!pcLimiter.take(rateKey, 15, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw fail('INVALID_INPUT', 422);
    }
    if (req.body.text !== undefined && (typeof req.body.text !== 'string' || req.body.text.length > 2000)) {
      throw fail('INVALID_INPUT', 422);
    }

    const adapter = deps.aiAdapter || defaultAiAdapter;
    const reqAbort = createRequestAbortSignal(req, res);
    try {
    const rawText = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    let effectiveBody = req.body;
    let interpretedInput = null;

    if (rawText) {
      if (detectPromptInjection(rawText).detected) {
        opsMetrics.recordSecurityEvent({ kind: 'prompt_injection' });
      }
      let parserProvider = 'fallback';
      let parserModel = null;
      let parsedSummary = null;
      let parsedAssumptions = [];
      const stripUndef = o => (o && typeof o === 'object')
        ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
        : {};
      const explicitHard = stripUndef(req.body.hard);
      const explicitSoft = stripUndef(req.body.soft);
      const ruleParsed = pcEngine.parsePcNaturalLanguage(rawText);
      const mergeParsed = (aiPart = {}) => {
        const aiHard = aiPart.hard || {};
        const aiSoft = { ...(aiPart.soft || {}) };
        // 사용자가 소비 성향을 명시하지 않았는데 AI가 기본값 'balanced'를 내려준 경우 마이페이지 프로필 성향이 덮어쓰이지 않도록 제거
        if (aiSoft.spending_intent === 'balanced' && !ruleParsed.soft?.spending_intent && !/균형|밸런스|적당|무난/i.test(rawText)) {
          delete aiSoft.spending_intent;
        }
        const hard = { ...aiHard, ...ruleParsed.hard, ...explicitHard };
        if (hard.budget_unlimited) {
          delete hard.budget_max_krw;
        }
        if (aiHard.display_target || ruleParsed.hard.display_target || explicitHard.display_target) {
          hard.display_target = {
            ...(aiHard.display_target || {}),
            ...(ruleParsed.hard.display_target || {}),
            ...(explicitHard.display_target || {})
          };
        }
        return { hard, soft: { ...aiSoft, ...ruleParsed.soft, ...explicitSoft } };
      };
      let mergedHard = { ...explicitHard };
      let mergedSoft = { ...explicitSoft };
      try {
        const { value: aiParsedRes } = await pcAnalyzeCache.run({
          keyInput: { kind: 'pc_analyze', provider: process.env.AI_PROVIDER || 'gemini', text: rawText },
          signal: reqAbort.signal,
          shouldCache: res => Boolean(res && (res.provider === 'gemini' || res.provider === 'mock')),
          compute: sharedSig => adapter.analyzePcRequest({ text: rawText, signal: sharedSig })
        });
        const cleanAi = sanitizeAiParsedPcInput(aiParsedRes?.output);
        if (cleanAi) {
          parserProvider = aiParsedRes.provider || 'gemini';
          parserModel = aiParsedRes.model || null;
          ({ hard: mergedHard, soft: mergedSoft } = mergeParsed(cleanAi));
          parsedSummary = cleanAi.summary;
          parsedAssumptions = cleanAi.assumptions;
        } else {
          parserProvider = aiParsedRes?.provider || 'mock';
          parserModel = aiParsedRes?.model || null;
          ({ hard: mergedHard, soft: mergedSoft } = mergeParsed());
        }
      } catch {
        parserProvider = 'fallback';
        ({ hard: mergedHard, soft: mergedSoft } = mergeParsed());
      }

      if (!mergedHard.budget_max_krw && !mergedHard.budget_unlimited) {
        mergedHard.budget_max_krw = 1800000;
        if (!parsedAssumptions.some(a => a.includes('예산'))) {
          parsedAssumptions.push('예산이 명시되지 않아 기본 180만 원 기준으로 산출했습니다. 3단계에서 자유롭게 조정해 보세요.');
        }
      }

      effectiveBody = { ...req.body, text: undefined, hard: mergedHard, soft: mergedSoft };
      interpretedInput = {
        raw_text: rawText,
        parser_provider: parserProvider,
        model: parserModel,
        summary: parsedSummary || buildInterpretedSummary(mergedHard, mergedSoft),
        assumptions: parsedAssumptions
      };
    }

    // 로그인 유저의 마이페이지 성향 프로필 자동 연동 (req.body.profile 미전달 시 DB 조회)
    let resolvedProfile = (req.body.profile && typeof req.body.profile === 'object') ? req.body.profile : {};
    const sessionUid = req.session?.user_id ?? req.session?.userId ?? null;
    if (!resolvedProfile.common && sessionUid) {
      try {
        const db = await connection.connect();
        let profRow = null;
        if (typeof db?.models?.profiles?.findByPk === 'function') {
          profRow = await db.models.profiles.findByPk(sessionUid);
        } else if (typeof db?.query === 'function') {
          const [rows] = await db.query('SELECT common_json FROM profiles WHERE user_id = :uid LIMIT 1', { replacements: { uid: sessionUid } });
          profRow = rows?.[0] || null;
        }
        if (profRow) {
          const common = typeof profRow.common_json === 'string'
            ? JSON.parse(profRow.common_json)
            : (profRow.common_json || {});
          resolvedProfile = { common };
        }
      } catch {
        // 프로필 조회 실패 시 기본 프로필로 안전 폴백
      }
    }

    const result = pcEngine.recommendPcBuilds(effectiveBody, resolvedProfile);
    const deferAiReport = req.body.defer_ai_report === true;
    let aiReportMeta = {
      provider: deferAiReport ? 'pending' : 'deterministic',
      status: deferAiReport ? 'pending' : 'ready',
      model: null,
      validated: true
    };

    if (!deferAiReport && result.status === 'recommend' && Array.isArray(result.builds) && result.builds.length > 0) {
      try {
        const exp = await explainWithCacheAndSingleflight(adapter, {
          constraints: result.applied_constraints,
          builds: result.builds,
          signal: reqAbort.signal
        });
        result.builds = result.builds.map((b, idx) => ({
          ...b,
          headline: exp.validatedList[idx].headline,
          explanation: exp.validatedList[idx].explanation,
          pros: exp.validatedList[idx].pros,
          cons: exp.validatedList[idx].cons,
          upgrade_tip: exp.validatedList[idx].upgrade_tip
        }));
        aiReportMeta = {
          provider: exp.provider,
          status: 'ready',
          model: exp.model,
          validated: true,
          cache_hit: exp.cache_hit
        };
      } catch {
        opsMetrics.recordAiCall({ fallback: true });
        aiReportMeta = { provider: 'fallback', status: 'ready', model: null, validated: true };
      }
    }

    if (interpretedInput) {
      interpretedInput.applied_constraints = result.applied_constraints;
    }

    res.json({
      data: {
        ...result,
        ...(interpretedInput ? { interpreted_input: interpretedInput } : {}),
        ai_report_meta: aiReportMeta,
        data_source: cat.dataSource
      }
    });
    } finally {
      reqAbort.dispose();
    }
  }));

  // 2-b. POST /api/pc/builds/explain — async stage-2 AI feedback report with server-side part/price re-verification
  router.post('/builds/explain', wrap(async (req, res) => {
    const rateKey = 'pc-explain:' + (req.session?.user_id || req.ip || 'anon');
    if (!pcLimiter.take(rateKey, 20, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }
    if (!req.body || typeof req.body !== 'object' || !Array.isArray(req.body.builds) || req.body.builds.length === 0 || req.body.builds.length > 3) {
      throw fail('INVALID_INPUT', 422, '설명할 견적 배열(1~3개)이 필요합니다.');
    }

    const constraints = req.body.constraints && typeof req.body.constraints === 'object' ? req.body.constraints : { hard: {}, soft: {} };
    const targetGames = pcEngine.normalizeGameSlugs(constraints.hard?.target_games);
    const gameTier = typeof constraints.hard?.game_tier === 'string' ? constraints.hard.game_tier : 'recommended';

    // Re-verify each build strictly from server catalog (blocks client price/spec tampering)
    const verifiedBuilds = req.body.builds.map((item, idx) => {
      if (!item || typeof item !== 'object' || !item.part_ids || typeof item.part_ids !== 'object') {
        throw fail('INVALID_INPUT', 422, '각 견적에 part_ids가 필요합니다.');
      }
      const parts = pcEngine.resolveBuildFromPartIds(item.part_ids);
      const keepOwned = item.keep_owned_part_ids && typeof item.keep_owned_part_ids === 'object' ? item.keep_owned_part_ids : {};
      for (const [k, pid] of Object.entries(keepOwned)) {
        if (parts[k] && String(parts[k].id) === String(pid)) {
          parts[k] = { ...parts[k], is_owned: true };
        }
      }
      const compatibility = pcEngine.checkBuildCompatibility(parts);
      const bottleneck = pcEngine.calculateBottleneck(parts.cpu, parts.gpu, constraints.hard?.usage, constraints.hard?.display_target);
      const gameCompatibility = targetGames.length ? pcCatalog.evaluateBuildGames(parts, targetGames, gameTier) : [];
      const totalReferenceKrw = pcEngine.computePartsTotalKrw(parts);
      const rank = Number.isInteger(Number(item.rank)) && Number(item.rank) >= 1 ? Number(item.rank) : (idx + 1);
      const computedReasons = pcEngine.buildReasonsAndEvidence(
        parts, totalReferenceKrw, constraints.hard || {}, constraints.soft || {},
        compatibility, bottleneck, gameCompatibility
      ).reasons;
      const computedByCode = new Map(computedReasons.map(r => [r.code, r.description]));
      const allowedReasons = Array.isArray(item.reason_codes)
        ? item.reason_codes
            .filter(c => pcEngine.ALLOWED_REASON_CODES.includes(c))
            .map(c => ({ code: c, description: computedByCode.get(c) || FALLBACK_REASON_LABELS[c] || c }))
        : computedReasons;
      const baseBuild = {
        rank,
        grade: ['S', 'A', 'B'].includes(item.grade) ? item.grade : 'A',
        total_reference_krw: totalReferenceKrw,
        parts,
        compatibility,
        bottleneck,
        game_compatibility: gameCompatibility,
        reasons: allowedReasons
      };
      const fb = pcEngine.buildFallbackPcExplanation(baseBuild, rank, constraints);
      return { ...baseBuild, ...fb };
    });

    const adapter = deps.aiAdapter || defaultAiAdapter;
    const reqAbort = createRequestAbortSignal(req, res);
    let aiReportMeta = { provider: 'fallback', status: 'ready', model: null, validated: true };
    let reports = verifiedBuilds.map(b => ({
      rank: b.rank,
      headline: b.headline,
      explanation: b.explanation,
      pros: b.pros,
      cons: b.cons,
      upgrade_tip: b.upgrade_tip
    }));

    try {
      const exp = await explainWithCacheAndSingleflight(adapter, {
        constraints,
        builds: verifiedBuilds,
        signal: reqAbort.signal
      });
      reports = exp.validatedList.map((v, idx) => ({ rank: verifiedBuilds[idx].rank, ...v }));
      aiReportMeta = {
        provider: exp.provider,
        status: 'ready',
        model: exp.model,
        validated: true,
        cache_hit: exp.cache_hit
      };
    } catch {
      opsMetrics.recordAiCall({ fallback: true });
      aiReportMeta = { provider: 'fallback', status: 'ready', model: null, validated: true };
    } finally {
      reqAbort.dispose();
    }

    res.json({ data: { reports, ai_report_meta: aiReportMeta } });
  }));

  // 3. POST /api/pc/compatibility — 12-rule physical & electrical compatibility check by part_ids
  router.post('/compatibility', wrap(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || !req.body.part_ids || typeof req.body.part_ids !== 'object') {
      throw fail('INVALID_INPUT', 422, 'part_ids 객체가 필요합니다.');
    }
    const parts = pcEngine.resolveBuildFromPartIds(req.body.part_ids);
    if (Object.keys(parts).length === 0) {
      throw fail('INVALID_INPUT', 422, '최소 1개 이상의 부품 ID가 필요합니다.');
    }
    const compatibility = pcEngine.checkBuildCompatibility(parts);
    const bottleneck = pcEngine.calculateBottleneck(parts.cpu, parts.gpu);
    res.json({
      data: {
        compatibility,
        bottleneck
      }
    });
  }));

  // 4. POST /api/pc/builds/swap — swap single part + auto-fix suggestions / cascade auto-fix
  router.post('/builds/swap', wrap(async (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      throw fail('INVALID_INPUT', 422);
    }
    const swapped = pcEngine.swapBuildPart(req.body);
    res.json({ data: swapped });
  }));

  // 5. POST /api/pc/compare — protocol_key isolated 2-part benchmark & reference price comparison
  router.post('/compare', wrap(async (req, res) => {
    const ids = req.body?.part_ids;
    if (!Array.isArray(ids) || ids.length !== 2) {
      throw fail('INVALID_INPUT', 422, '비교할 2개의 부품 ID 배열(part_ids: [idA, idB])이 필요합니다.');
    }
    const cmp = pcCatalog.compareParts(ids[0], ids[1]);
    res.json({ data: cmp });
  }));

  async function requireActivePcUser(req, message = '로그인이 필요합니다.') {
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401, message);
    const db = deps.db || connection.getDatabase();
    if (typeof db?.models?.users?.findByPk === 'function') {
      const found = await db.models.users.findByPk(uid, { attributes: ['id'] });
      if (!found) {
        if (typeof req.session?.destroy === 'function') req.session.destroy(() => {});
        throw fail('AUTH_REQUIRED', 401, message);
      }
    }
    return uid;
  }

  // 6. GET /api/pc/owned/diagnosis — diagnose logged-in user's owned PC parts from owned_devices
  router.get('/owned/diagnosis', wrap(async (req, res) => {
    const uid = await requireActivePcUser(req);

    let ownedRows = [];
    if (typeof deps.loadOwnedDevices === 'function') {
      ownedRows = await deps.loadOwnedDevices(uid);
    } else {
      const db = connection.getDatabase();
      if (typeof db?.models?.owned_devices?.findAll === 'function') {
        const rows = await db.models.owned_devices.findAll({
          where: { user_id: uid },
          order: [['id', 'ASC']]
        });
        ownedRows = rows.map(r => (typeof r.get === 'function' ? r.get({ plain: true }) : r));
      } else if (typeof db?.query === 'function') {
        const rows = await db.query('SELECT * FROM owned_devices od WHERE od.user_id = :uid ORDER BY od.id ASC', {
          replacements: { uid }
        });
        ownedRows = Array.isArray(rows?.[0]) ? rows[0] : (Array.isArray(rows) ? rows : []);
      }
    }

    const rawGames = pcEngine.normalizeGameSlugs(
      req.query.games ? String(req.query.games).split(',') : []
    );
    const tier = req.query.tier ? String(req.query.tier).trim().toLowerCase() : 'recommended';
    const diagnosis = pcEngine.diagnoseOwnedPc(ownedRows, { target_games: rawGames, game_tier: tier });
    res.json({ data: diagnosis });
  }));

  // 7. POST /api/pc/owned/diagnosis — diagnose provided owned_devices array (supports guest or custom draft diagnosis)
  router.post('/owned/diagnosis', wrap(async (req, res) => {
    const list = req.body?.owned_devices;
    if (!Array.isArray(list) || list.length > 20) {
      throw fail('INVALID_INPUT', 422, 'owned_devices 배열(최대 20개)이 필요합니다.');
    }
    const targetGames = pcEngine.normalizeGameSlugs(req.body.target_games);
    const gameTier = typeof req.body.game_tier === 'string' ? req.body.game_tier : 'recommended';
    const diagnosis = pcEngine.diagnoseOwnedPc(list, { target_games: targetGames, game_tier: gameTier });
    res.json({ data: diagnosis });
  }));

  // 8. POST /api/pc/builds/save — save server-reverified 8-part PC build to public.pc_builds
  router.post('/builds/save', wrap(async (req, res) => {
    const uid = await requireActivePcUser(req, '견적을 저장하려면 로그인이 필요합니다.');

    const rateKey = 'pc-save:' + uid;
    if (!pcLimiter.take(rateKey, 10, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }

    if (!req.body || typeof req.body !== 'object' || !req.body.part_ids || typeof req.body.part_ids !== 'object') {
      throw fail('INVALID_INPUT', 422, '저장할 8부품 part_ids 객체가 필요합니다.');
    }

    // Server-side integrity recomputation (never trust client total price or compatibility claim)
    const parts = pcEngine.resolveBuildFromPartIds(req.body.part_ids);
    const missingCategories = pcCatalog.CATEGORIES.filter(c => !parts[c]);
    if (missingCategories.length > 0) {
      throw fail('INVALID_INPUT', 422, '저장하려면 8개 필수 카테고리 부품이 모두 필요합니다.');
    }
    const keepOwned = req.body.keep_owned_part_ids && typeof req.body.keep_owned_part_ids === 'object' ? req.body.keep_owned_part_ids : {};
    for (const [k, pid] of Object.entries(keepOwned)) {
      if (parts[k] && String(parts[k].id) === String(pid)) {
        parts[k] = { ...parts[k], is_owned: true };
      }
    }
    const compatibility = pcEngine.checkBuildCompatibility(parts);
    if (!compatibility.is_compatible) {
      throw fail('INCOMPATIBLE_BUILD', 422, '12대 호환성 검사를 통과하지 못한 견적은 저장할 수 없습니다.');
    }
    const bottleneck = pcEngine.calculateBottleneck(parts.cpu, parts.gpu);
    const targetGames = pcEngine.normalizeGameSlugs(req.body.input_snapshot?.target_games);
    const gameTier = typeof req.body.input_snapshot?.game_tier === 'string' ? req.body.input_snapshot.game_tier : 'recommended';
    const gameCompatibility = targetGames.length ? pcCatalog.evaluateBuildGames(parts, targetGames, gameTier) : [];

    const totalReferenceKrw = pcEngine.computePartsTotalKrw(parts);

    const rawTitle = typeof req.body.title === 'string' ? req.body.title.trim().slice(0, 80) : '';
    const autoTitle = `${parts.cpu?.model_name || 'CPU'} + ${parts.gpu?.specs_json?.is_igpu ? '내장그래픽' : (parts.gpu?.specs_json?.chipset || parts.gpu?.model_name || 'GPU')}`.slice(0, 80);
    const title = rawTitle || autoTitle;

    const partsSnapshot = Object.fromEntries(
      Object.entries(parts).map(([k, p]) => [
        k,
        {
          id: p.id,
          category: p.category,
          brand: p.brand,
          model_name: p.model_name,
          danawa_pcode: p.danawa_pcode || null,
          image_url: p.image_url || null,
          amount_krw: (p.is_owned || p.specs_json?.is_igpu) ? 0 : (Number(p.reference_price?.amount_krw) > 0 ? Number(p.reference_price.amount_krw) : null),
          product_url: p.reference_price?.product_url || null,
          is_owned: Boolean(p.is_owned)
        }
      ])
    );

    const aiRep = req.body.ai_report && typeof req.body.ai_report === 'object' ? req.body.ai_report : {};
    const resultJson = {
      title,
      grade: ['S', 'A', 'B'].includes(aiRep.grade) ? aiRep.grade : 'A',
      headline: typeof aiRep.headline === 'string' ? aiRep.headline.slice(0, 180) : null,
      explanation: typeof aiRep.explanation === 'string' ? aiRep.explanation.slice(0, 600) : null,
      pros: Array.isArray(aiRep.pros) ? aiRep.pros.map(s => String(s).slice(0, 200)).slice(0, 5) : [],
      cons: Array.isArray(aiRep.cons) ? aiRep.cons.map(s => String(s).slice(0, 200)).slice(0, 5) : [],
      upgrade_tip: typeof aiRep.upgrade_tip === 'string' ? aiRep.upgrade_tip.slice(0, 260) : null
    };
    const inputSnapshot = req.body.input_snapshot && typeof req.body.input_snapshot === 'object' ? req.body.input_snapshot : {};
    const compatReport = { compatibility, bottleneck, game_compatibility: gameCompatibility };
    const modelName = typeof req.body.model_name === 'string' ? req.body.model_name.slice(0, 120) : null;
    const nowIso = new Date().toISOString();

    if (deps.savedBuildStore) {
      const existing = await deps.savedBuildStore.list(uid);
      if (existing.length >= MAX_SAVED_PC_BUILDS) {
        throw fail('SAVED_LIMIT_REACHED', 409, `견적은 최대 ${MAX_SAVED_PC_BUILDS}개까지 저장할 수 있습니다. 기존 견적을 정리한 뒤 다시 저장해 주세요.`);
      }
      const saved = await deps.savedBuildStore.create({
        user_id: uid,
        status: 'recommend',
        input_snapshot: inputSnapshot,
        parts_snapshot: partsSnapshot,
        compatibility_report: compatReport,
        total_reference_krw: totalReferenceKrw,
        result_json: resultJson,
        model_name: modelName,
        prompt_version: 'pc-fit-v2',
        as_of: nowIso
      });
      return res.status(201).json({
        data: {
          id: saved.id,
          title,
          grade: resultJson.grade,
          total_reference_krw: totalReferenceKrw,
          created_at: saved.created_at || nowIso
        }
      });
    }

    const db = deps.db || connection.getDatabase();
    // Serialize per-user saved build limit check with INSERT to prevent concurrent >20 bypass.
    const runSave = async (t) => {
      await db.query(
        'SELECT pg_advisory_xact_lock(hashtext(:lock))',
        { replacements: { lock: `pc-builds:${uid}` }, transaction: t }
      );
      const [cntRows] = await db.query(
        'SELECT COUNT(*)::int AS c FROM public.pc_builds WHERE user_id = :uid',
        { replacements: { uid }, transaction: t }
      );
      if ((cntRows?.[0]?.c || 0) >= MAX_SAVED_PC_BUILDS) {
        throw fail('SAVED_LIMIT_REACHED', 409, `견적은 최대 ${MAX_SAVED_PC_BUILDS}개까지 저장할 수 있습니다. 기존 견적을 정리한 뒤 다시 저장해 주세요.`);
      }

      const [rows] = await db.query(
        `INSERT INTO public.pc_builds (
          user_id, status, input_snapshot, parts_snapshot, compatibility_report,
          total_reference_krw, result_json, model_name, prompt_version, as_of
        ) VALUES (
          :uid, 'recommend', CAST(:input_snapshot AS jsonb), CAST(:parts_snapshot AS jsonb),
          CAST(:compatibility_report AS jsonb), :total_reference_krw, CAST(:result_json AS jsonb),
          :model_name, 'pc-fit-v2', :as_of
        ) RETURNING id, created_at`,
        {
          replacements: {
            uid,
            input_snapshot: JSON.stringify(inputSnapshot),
            parts_snapshot: JSON.stringify(partsSnapshot),
            compatibility_report: JSON.stringify(compatReport),
            total_reference_krw: totalReferenceKrw,
            result_json: JSON.stringify(resultJson),
            model_name: modelName,
            as_of: nowIso
          },
          transaction: t
        }
      );
      return rows;
    };
    const inserted = db.transaction ? await db.transaction(runSave) : await runSave(undefined);

    res.status(201).json({
      data: {
        id: Number(inserted?.[0]?.id),
        title,
        grade: resultJson.grade,
        total_reference_krw: totalReferenceKrw,
        created_at: inserted?.[0]?.created_at || nowIso
      }
    });
  }));

  // 9. GET /api/pc/builds/saved — list logged-in user's saved PC builds with live price comparison
  router.get('/builds/saved', wrap(async (req, res) => {
    const uid = await requireActivePcUser(req, '저장한 견적을 보려면 로그인이 필요합니다.');

    let rows = [];
    if (deps.savedBuildStore) {
      rows = await deps.savedBuildStore.list(uid);
    } else {
      const db = deps.db || connection.getDatabase();
      const [dbRows] = await db.query(
        `SELECT id, status, input_snapshot, parts_snapshot, compatibility_report,
                total_reference_krw, result_json, model_name, as_of, created_at
         FROM public.pc_builds
         WHERE user_id = :uid
         ORDER BY created_at DESC, id DESC
         LIMIT :lim`,
        { replacements: { uid, lim: MAX_SAVED_PC_BUILDS } }
      );
      rows = Array.isArray(dbRows) ? dbRows : [];
    }

    const items = rows.map(formatSavedBuildRow);

    res.json({
      data: {
        total: items.length,
        max_limit: MAX_SAVED_PC_BUILDS,
        items
      }
    });
  }));

  // 9-b. POST /api/pc/builds/saved/:id/share — issue stateless HMAC read-only share token for owner's build
  router.post('/builds/saved/:id/share', wrap(async (req, res) => {
    const uid = await requireActivePcUser(req);
    const id = parsePositiveBuildId(req.params.id);
    if (!id) {
      throw fail('INVALID_INPUT', 422, '유효한 견적 ID가 아닙니다.');
    }
    const secret = deps.shareSecret || process.env.SESSION_SECRET;
    if (!secret) throw fail('AUTH_CONFIG_INVALID', 503);

    let ownerRow = null;
    if (deps.savedBuildStore) {
      const list = await deps.savedBuildStore.list(uid);
      ownerRow = list.find(x => Number(x.id) === id) || null;
    } else {
      const db = deps.db || connection.getDatabase();
      const [rows] = await db.query(
        'SELECT id, user_id FROM public.pc_builds WHERE id = :id AND user_id = :uid LIMIT 1',
        { replacements: { id, uid } }
      );
      ownerRow = rows?.[0] || null;
    }
    if (!ownerRow) throw fail('NOT_FOUND', 404, '공유할 저장 견적을 찾을 수 없습니다.');

    const sig = buildShareSignature(secret, ownerRow.id, ownerRow.user_id ?? uid);
    const shareToken = `${ownerRow.id}.${sig}`;
    res.json({ data: { id: Number(ownerRow.id), share_token: shareToken } });
  }));

  // 9-c. GET /api/pc/builds/shared/:token — public read-only PC build snapshot with live price diff (no PII)
  router.get('/builds/shared/:token', wrap(async (req, res) => {
    const rateKey = 'pc-share-read:' + (req.ip || 'anon');
    if (!pcLimiter.take(rateKey, 60, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }
    const parsed = parseShareToken(req.params.token);
    if (!parsed) throw fail('NOT_FOUND', 404, '유효하지 않은 공유 링크입니다.');
    const secret = deps.shareSecret || process.env.SESSION_SECRET;
    if (!secret) throw fail('AUTH_CONFIG_INVALID', 503);

    const db = deps.db || connection.getDatabase();
    const [rows] = await db.query(
      `SELECT id, user_id, status, input_snapshot, parts_snapshot, compatibility_report,
              total_reference_krw, result_json, model_name, as_of, created_at
       FROM public.pc_builds
       WHERE id = :id
       LIMIT 1`,
      { replacements: { id: parsed.id } }
    );
    const row = rows?.[0];
    if (!row || row.user_id == null) throw fail('NOT_FOUND', 404, '공유된 견적을 찾을 수 없습니다.');

    const expectedSig = buildShareSignature(secret, row.id, row.user_id);
    if (!timingSafeEqual(Buffer.from(parsed.sig, 'utf8'), Buffer.from(expectedSig, 'utf8'))) {
      throw fail('NOT_FOUND', 404, '유효하지 않은 공유 링크입니다.');
    }

    res.set('Cache-Control', 'no-store').json({ data: formatSavedBuildRow(row) });
  }));

  // 10. DELETE /api/pc/builds/saved/:id — delete owner's saved PC build
  router.delete('/builds/saved/:id', wrap(async (req, res) => {
    const uid = await requireActivePcUser(req);

    const id = parsePositiveBuildId(req.params.id);
    if (!id) {
      throw fail('INVALID_INPUT', 422, '유효한 견적 ID가 아닙니다.');
    }

    if (deps.savedBuildStore) {
      const deleted = await deps.savedBuildStore.remove(uid, id);
      if (!deleted) throw fail('NOT_FOUND', 404, '삭제할 저장 견적을 찾을 수 없습니다.');
      return res.json({ data: { deleted_id: id } });
    }

    const db = deps.db || connection.getDatabase();
    const [deleted] = await db.query(
      'DELETE FROM public.pc_builds WHERE id = :id AND user_id = :uid RETURNING id',
      { replacements: { id, uid } }
    );
    if (!deleted || deleted.length === 0) {
      throw fail('NOT_FOUND', 404, '삭제할 저장 견적을 찾을 수 없습니다.');
    }
    res.json({ data: { deleted_id: id } });
  }));

  return router;
}

const defaultRouter = createPcRouter();
defaultRouter.createPcRouter = createPcRouter;
module.exports = defaultRouter;
