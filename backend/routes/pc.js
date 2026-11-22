'use strict';

const express = require('express');
const wrap = require('../http/async-handler');
const limiterFactory = require('../auth/limiter');
const connection = require('../db/connection');
const pcCatalog = require('../services/pc/catalog');
const pcEngine = require('../services/pc/engine');
const { createAiAdapter } = require('../services/ai-adapter');

const pcLimiter = limiterFactory();
const defaultAiAdapter = createAiAdapter();
const MAX_SAVED_PC_BUILDS = 20;

const ALLOWED_GAME_SLUGS = new Set([
  'league-of-legends', 'valorant', 'fc-online', 'pubg-battlegrounds', 'overwatch',
  'overwatch-2', 'sudden-attack', 'roblox', 'maplestory', 'cyberpunk-2077',
  'monster-hunter-wilds', 'call-of-duty-modern-warfare-4', 'crimson-desert', 'dokkaebi-world'
]);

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
    const games = [...new Set(aiOut.target_games.map(s => String(s).trim().toLowerCase()).map(s => (s === 'overwatch-2' ? 'overwatch' : s)).filter(s => ALLOWED_GAME_SLUGS.has(s)))].slice(0, 5);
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
  if (aiOut.require_wifi === true) hard.require_wifi = true;
  if (['ATX', 'mATX', 'ITX'].includes(aiOut.form_factor_limit)) hard.form_factor_limit = aiOut.form_factor_limit;

  if (['budget_saver', 'value', 'balanced', 'premium'].includes(aiOut.spending_intent)) soft.spending_intent = aiOut.spending_intent;
  if (Array.isArray(aiOut.priorities)) {
    const allowedP = ['performance', 'quiet', 'upgradeability', 'budget_efficiency', 'compact_size'];
    const prios = [...new Set(aiOut.priorities.filter(p => allowedP.includes(p)))].slice(0, 5);
    if (prios.length) soft.priorities = prios;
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

function createPcRouter(deps = {}) {
  const router = express.Router();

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
    const rawText = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    let effectiveBody = req.body;
    let interpretedInput = null;

    if (rawText) {
      let parserProvider = 'fallback';
      let parserModel = null;
      let parsedSummary = null;
      let parsedAssumptions = [];
      let mergedHard = { ...(req.body.hard || {}) };
      let mergedSoft = { ...(req.body.soft || {}) };

      const ruleParsed = pcEngine.parsePcNaturalLanguage(rawText);
      try {
        const aiParsedRes = await adapter.analyzePcRequest({ text: rawText });
        const cleanAi = sanitizeAiParsedPcInput(aiParsedRes?.output);
        if (cleanAi) {
          parserProvider = aiParsedRes.provider || 'gemini';
          parserModel = aiParsedRes.model || null;
          mergedHard = { ...mergedHard, ...ruleParsed.hard, ...cleanAi.hard };
          mergedSoft = { ...mergedSoft, ...ruleParsed.soft, ...cleanAi.soft };
          if (cleanAi.hard.display_target || ruleParsed.hard.display_target) {
            mergedHard.display_target = { ...(mergedHard.display_target || {}), ...(ruleParsed.hard.display_target || {}), ...(cleanAi.hard.display_target || {}) };
          }
          parsedSummary = cleanAi.summary;
          parsedAssumptions = cleanAi.assumptions;
        } else {
          parserProvider = aiParsedRes?.provider || 'mock';
          parserModel = aiParsedRes?.model || null;
          mergedHard = { ...mergedHard, ...ruleParsed.hard };
          mergedSoft = { ...mergedSoft, ...ruleParsed.soft };
        }
      } catch {
        parserProvider = 'fallback';
        mergedHard = { ...mergedHard, ...ruleParsed.hard };
        mergedSoft = { ...mergedSoft, ...ruleParsed.soft };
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

    const result = pcEngine.recommendPcBuilds(effectiveBody, req.body.profile || {});
    const deferAiReport = req.body.defer_ai_report === true;
    let aiReportMeta = {
      provider: deferAiReport ? 'pending' : 'deterministic',
      status: deferAiReport ? 'pending' : 'ready',
      model: null,
      validated: true
    };

    if (!deferAiReport && result.status === 'recommend' && Array.isArray(result.builds) && result.builds.length > 0) {
      try {
        const aiRes = await adapter.explainPcBuilds({
          constraints: result.applied_constraints,
          builds: result.builds
        });
        const validatedList = pcEngine.validatePcAiExplanation(aiRes.output, result.builds);
        result.builds = result.builds.map((b, idx) => ({
          ...b,
          headline: validatedList[idx].headline,
          explanation: validatedList[idx].explanation,
          pros: validatedList[idx].pros,
          cons: validatedList[idx].cons,
          upgrade_tip: validatedList[idx].upgrade_tip
        }));
        aiReportMeta = {
          provider: aiRes.provider || 'gemini',
          status: 'ready',
          model: aiRes.model || null,
          validated: true
        };
      } catch {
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
    const targetGames = Array.isArray(constraints.hard?.target_games) ? constraints.hard.target_games.slice(0, 5).map(String) : [];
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
      const totalReferenceKrw = Object.values(parts).reduce((s, p) => {
        if (!p || p.is_owned || p.specs_json?.is_igpu) return s;
        return s + (Number(p.reference_price?.amount_krw) || 0);
      }, 0);
      const rank = Number.isInteger(Number(item.rank)) && Number(item.rank) >= 1 ? Number(item.rank) : (idx + 1);
      const allowedReasons = Array.isArray(item.reason_codes)
        ? item.reason_codes.filter(c => pcEngine.ALLOWED_REASON_CODES.includes(c)).map(c => ({ code: c, description: c }))
        : [];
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
      const aiRes = await adapter.explainPcBuilds({ constraints, builds: verifiedBuilds });
      const validated = pcEngine.validatePcAiExplanation(aiRes.output, verifiedBuilds);
      reports = validated.map((v, idx) => ({ rank: verifiedBuilds[idx].rank, ...v }));
      aiReportMeta = {
        provider: aiRes.provider || 'gemini',
        status: 'ready',
        model: aiRes.model || null,
        validated: true
      };
    } catch {
      aiReportMeta = { provider: 'fallback', status: 'ready', model: null, validated: true };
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

  // 6. GET /api/pc/owned/diagnosis — diagnose logged-in user's owned PC parts from owned_devices
  router.get('/owned/diagnosis', wrap(async (req, res) => {
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401);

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

    const rawGames = req.query.games ? String(req.query.games).split(',').map(s => s.trim()).filter(Boolean).slice(0, 5) : [];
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
    const targetGames = Array.isArray(req.body.target_games) ? req.body.target_games.slice(0, 5).map(String) : [];
    const gameTier = typeof req.body.game_tier === 'string' ? req.body.game_tier : 'recommended';
    const diagnosis = pcEngine.diagnoseOwnedPc(list, { target_games: targetGames, game_tier: gameTier });
    res.json({ data: diagnosis });
  }));

  // 8. POST /api/pc/builds/save — save server-reverified 8-part PC build to public.pc_builds
  router.post('/builds/save', wrap(async (req, res) => {
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401, '견적을 저장하려면 로그인이 필요합니다.');

    const rateKey = 'pc-save:' + uid;
    if (!pcLimiter.take(rateKey, 10, 60000)) {
      throw fail('RATE_LIMITED', 429);
    }

    if (!req.body || typeof req.body !== 'object' || !req.body.part_ids || typeof req.body.part_ids !== 'object') {
      throw fail('INVALID_INPUT', 422, '저장할 8부품 part_ids 객체가 필요합니다.');
    }

    // Server-side integrity recomputation (never trust client total price or compatibility claim)
    const parts = pcEngine.resolveBuildFromPartIds(req.body.part_ids);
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
    const targetGames = Array.isArray(req.body.input_snapshot?.target_games) ? req.body.input_snapshot.target_games.slice(0, 5).map(String) : [];
    const gameTier = typeof req.body.input_snapshot?.game_tier === 'string' ? req.body.input_snapshot.game_tier : 'recommended';
    const gameCompatibility = targetGames.length ? pcCatalog.evaluateBuildGames(parts, targetGames, gameTier) : [];

    const totalReferenceKrw = Object.values(parts).reduce((sum, p) => {
      if (!p || p.is_owned || p.specs_json?.is_igpu) return sum;
      return sum + (Number(p.reference_price?.amount_krw) || 0);
    }, 0);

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
          amount_krw: p.is_owned || p.specs_json?.is_igpu ? 0 : (Number(p.reference_price?.amount_krw) || 0),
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
    const [cntRows] = await db.query(
      'SELECT COUNT(*)::int AS c FROM public.pc_builds WHERE user_id = :uid',
      { replacements: { uid } }
    );
    if ((cntRows?.[0]?.c || 0) >= MAX_SAVED_PC_BUILDS) {
      throw fail('SAVED_LIMIT_REACHED', 409, `견적은 최대 ${MAX_SAVED_PC_BUILDS}개까지 저장할 수 있습니다. 기존 견적을 정리한 뒤 다시 저장해 주세요.`);
    }

    const [inserted] = await db.query(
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
        }
      }
    );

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
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401, '저장한 견적을 보려면 로그인이 필요합니다.');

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

    const items = rows.map(r => {
      const ps = r.parts_snapshot || {};
      const enrichedParts = {};
      const partIds = {};
      let currentTotalKrw = 0;
      for (const [k, p] of Object.entries(ps)) {
        if (!p) continue;
        partIds[k] = p.id;
        const livePart = Number(p.id) > 0 ? pcCatalog.getPartById(p.id) : null;
        const liveAmt = p.is_owned || Number(p.id) === 0
          ? 0
          : (Number(livePart?.reference_price?.amount_krw) || Number(p.amount_krw) || 0);
        currentTotalKrw += liveAmt;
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
    });

    res.json({
      data: {
        total: items.length,
        max_limit: MAX_SAVED_PC_BUILDS,
        items
      }
    });
  }));

  // 10. DELETE /api/pc/builds/saved/:id — delete owner's saved PC build
  router.delete('/builds/saved/:id', wrap(async (req, res) => {
    const uid = req.session?.user_id;
    if (!uid) throw fail('AUTH_REQUIRED', 401, '로그인이 필요합니다.');

    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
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
