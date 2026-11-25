'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PARTS_FILE = path.resolve(__dirname, '../../data/pc/pc-parts-catalog.json');
const BENCH_FILE = path.resolve(__dirname, '../../data/pc/pc-part-benchmarks.json');
const BASE_GAMES_FILE = path.resolve(__dirname, '../../data/game-requirements-2026-11-19.json');
const SUPP_GAMES_FILE = path.resolve(__dirname, '../../data/pc/pc-game-requirements-supplement.json');

const CATEGORIES = Object.freeze(['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'cooler', 'case']);
const PC_GAME_SLUGS = Object.freeze([
  'league-of-legends',
  'valorant',
  'fc-online',
  'pubg-battlegrounds',
  'overwatch',
  'sudden-attack',
  'roblox',
  'maplestory',
  'cyberpunk-2077',
  'monster-hunter-wilds',
  'call-of-duty-modern-warfare-4',
  'crimson-desert',
  'dokkaebi-world'
]);
const TIER_ORDER = Object.freeze({ minimum: 1, recommended: 2, high: 3, ultra: 4 });
const DB_SYNC_TTL_MS = 5 * 60 * 1000;

let cachedCatalog = null;
let cachedSuppGames = null;
let lastDbSyncAt = 0;
let inflightDbSync = null;

function buildGamesMap(baseGames, suppGames) {
  const gamesBySlug = new Map();
  for (const g of baseGames) {
    const winReqs = (g.requirements || []).filter(r => r.platform === 'windows' || r.os_family === 'windows');
    const supp = suppGames[g.slug] || {};
    if (!winReqs.length && !Object.keys(supp).length) continue;

    const mergedTiers = {};
    for (const r of winReqs) {
      const t = supp[r.tier] || {};
      mergedTiers[r.tier] = {
        ...r,
        min_cpu_index: t.min_cpu_index ?? null,
        min_gpu_index: t.min_gpu_index ?? null,
        vram_mb: r.vram_mb ?? t.vram_mb ?? null,
        ram_mb: r.ram_mb ?? t.ram_mb ?? null,
        storage_mb: r.storage_mb ?? t.storage_mb ?? null,
        requires_discrete_gpu: t.requires_discrete_gpu ?? Boolean(r.vram_mb >= 3072)
      };
    }
    for (const [tierName, t] of Object.entries(supp)) {
      if (!mergedTiers[tierName] && t.verification_status === 'verified') {
        mergedTiers[tierName] = { ...t, tier: tierName };
      }
    }
    const gameEntry = {
      slug: g.slug,
      title_ko: g.title_ko || g.official_title,
      official_title: g.official_title,
      tiers: mergedTiers
    };
    gamesBySlug.set(g.slug, gameEntry);
    if (g.slug === 'overwatch') {
      gamesBySlug.set('overwatch-2', gameEntry);
    }
  }
  return gamesBySlug;
}

function loadCatalogSync() {
  if (cachedCatalog) return cachedCatalog;
  const partsRaw = JSON.parse(fs.readFileSync(PARTS_FILE, 'utf8'));
  const benchRaw = JSON.parse(fs.readFileSync(BENCH_FILE, 'utf8'));
  const baseGames = JSON.parse(fs.readFileSync(BASE_GAMES_FILE, 'utf8')).games || [];
  cachedSuppGames = JSON.parse(fs.readFileSync(SUPP_GAMES_FILE, 'utf8')).tier_hardware_Thresholds || {};
  const suppGames = cachedSuppGames;

  const partsById = new Map();
  const partsByCategory = new Map(CATEGORIES.map(c => [c, []]));
  for (const p of partsRaw.parts) {
    if (p.publication_status !== 'public' || p.is_test) continue;
    partsById.set(Number(p.id), p);
    partsById.set(String(p.id), p);
    if (partsByCategory.has(p.category)) partsByCategory.get(p.category).push(p);
  }

  const benchByPartId = new Map();
  for (const b of benchRaw.benchmarks) {
    if (b.verification_status !== 'verified') continue;
    const list = benchByPartId.get(b.part_id) || [];
    list.push(b);
    benchByPartId.set(b.part_id, list);
  }

  const gamesBySlug = buildGamesMap(baseGames, suppGames);
  cachedCatalog = {
    parts: partsRaw.parts,
    partsById,
    partsByCategory,
    benchByPartId,
    gamesBySlug,
    dataSource: { parts: 'curated_local_catalog', games: 'local_json' }
  };
  return cachedCatalog;
}

function isMissingTableError(err) {
  const code = err?.original?.code || err?.parent?.code || err?.code;
  return code === '42P01' || code === 'ER_NO_SUCH_TABLE';
}

async function syncCatalogFromDb(db) {
  const base = loadCatalogSync();
  if (!db || typeof db.query !== 'function') return { catalog: base, hadTransientError: false };

  let hadTransientError = false;
  const suppGames = cachedSuppGames || {};
  const next = { ...base, dataSource: { ...base.dataSource } };

  // 1. Read real game_requirements from Supabase PostgreSQL if available
  try {
    const [rows] = await db.query(`
      SELECT g.slug, g.title_ko, g.official_title, gr.tier, gr.ram_mb, gr.vram_mb, gr.storage_mb, gr.source_name, gr.source_url
      FROM games g
      JOIN game_platforms gp ON gp.game_id = g.id
      JOIN game_requirements gr ON gr.platform_id = gp.id
      WHERE gp.os_family = 'windows'
        AND gr.is_current = true
        AND gr.verification_status = 'verified'
    `);
    if (Array.isArray(rows) && rows.length > 0) {
      const grouped = new Map();
      for (const r of rows) {
        if (!grouped.has(r.slug)) {
          grouped.set(r.slug, { slug: r.slug, title_ko: r.title_ko, official_title: r.official_title, requirements: [] });
        }
        grouped.get(r.slug).requirements.push({ ...r, platform: 'windows' });
      }
      next.gamesBySlug = buildGamesMap([...grouped.values()], suppGames);
      next.dataSource.games = 'supabase_db';
    }
  } catch (err) {
    if (!isMissingTableError(err)) {
      hadTransientError = true;
    }
  }

  // 2. Read real pc_parts / benchmarks / reference prices if 006-pc-catalog has been applied by team
  try {
    const [partRows] = await db.query(`
      SELECT p.*, po.amount_krw, po.price_source, po.source_name, po.observed_at, po.expires_at, po.product_url
      FROM pc_parts p
      LEFT JOIN LATERAL (
        SELECT amount_krw, price_source, source_name, observed_at, expires_at, product_url
        FROM pc_part_price_observations
        WHERE part_id = p.id AND status = 'normal'
        ORDER BY observed_at DESC
        LIMIT 1
      ) po ON true
      WHERE p.publication_status = 'public' AND p.is_test = false
      ORDER BY p.id ASC
    `);
    if (Array.isArray(partRows) && partRows.length > 0) {
      const partsById = new Map();
      const partsByCategory = new Map(CATEGORIES.map(c => [c, []]));
      const normalizedParts = partRows.map(r => {
        const pSource = r.price_source || 'danawa_reference';
        const isVerifiedSale = pSource === 'verified_sale';
        const part = {
          ...r,
          reference_price: r.amount_krw != null ? {
            price_source: pSource,
            price_label: isVerifiedSale ? '검증 판매가' : '다나와 참고가',
            is_reference_price: !isVerifiedSale,
            purchase_verified: isVerifiedSale,
            amount_krw: Number(r.amount_krw),
            observed_at: r.observed_at,
            expires_at: r.expires_at,
            retained_observation: true,
            source_name: r.source_name || '다나와',
            product_url: r.product_url || (r.danawa_pcode ? `https://prod.danawa.com/info/?pcode=${r.danawa_pcode}` : null)
          } : null
        };
        partsById.set(Number(part.id), part);
        partsById.set(String(part.id), part);
        if (partsByCategory.has(part.category)) partsByCategory.get(part.category).push(part);
        return part;
      });
      next.parts = normalizedParts;
      next.partsById = partsById;
      next.partsByCategory = partsByCategory;
      next.dataSource.parts = 'supabase_db';

      const [benchRows] = await db.query(`SELECT * FROM pc_part_benchmarks WHERE verification_status = 'verified'`);
      if (Array.isArray(benchRows) && benchRows.length > 0) {
        const benchByPartId = new Map();
        for (const b of benchRows) {
          const list = benchByPartId.get(b.part_id) || [];
          list.push(b);
          benchByPartId.set(b.part_id, list);
        }
        next.benchByPartId = benchByPartId;
      }
    }
  } catch (err) {
    if (!isMissingTableError(err)) {
      hadTransientError = true;
    }
  }

  // Commit new snapshot atomically so concurrent readers never observe partial state or failed syncs.
  if (!hadTransientError) cachedCatalog = next;
  return { catalog: hadTransientError ? base : next, hadTransientError };
}

async function ensureDbSynced(db) {
  if (!db || typeof db.query !== 'function') return loadCatalogSync();
  if (Date.now() - lastDbSyncAt < DB_SYNC_TTL_MS && cachedCatalog) return cachedCatalog;
  if (!inflightDbSync) {
    inflightDbSync = syncCatalogFromDb(db)
      .then(({ catalog, hadTransientError }) => {
        if (!hadTransientError) lastDbSyncAt = Date.now();
        return catalog;
      })
      .finally(() => {
        inflightDbSync = null;
      });
  }
  return inflightDbSync;
}

function getPartById(id) {
  if (id === null || id === undefined) return null;
  return loadCatalogSync().partsById.get(id) || loadCatalogSync().partsById.get(Number(id)) || null;
}

function listParts({ category = null, q = null, limit = 30 } = {}) {
  const cat = loadCatalogSync();
  let pool = category ? (cat.partsByCategory.get(String(category).toLowerCase()) || []) : cat.parts;
  if (q && String(q).trim()) {
    const tokens = String(q).trim().toLowerCase().split(/\s+/);
    pool = pool.filter(p => {
      const hay = `${p.brand} ${p.model_name} ${p.model_code || ''} ${p.series || ''}`.toLowerCase();
      return tokens.every(t => hay.includes(t));
    });
  }
  const lim = Math.min(Math.max(1, Number(limit) || 30), 100);
  return pool.slice(0, lim);
}

function findPartByNameOrCode(category, text) {
  if (!text) return null;
  const list = listParts({ category, q: text, limit: 5 });
  if (list.length) return list[0];
  const tokens = String(text).toUpperCase().match(/(RTX\s*\d{4}(?:\s*TI)?(?:\s*SUPER)?|RX\s*\d{4}(?:\s*XTX|\s*XT|\s*GRE)?|\d{4,5}X3D|\d{4,5}KF?|\d{4}G)/i);
  if (tokens) {
    const byToken = listParts({ category, q: tokens[0], limit: 1 });
    if (byToken.length) return byToken[0];
  }
  return null;
}

// Protocol-key isolated 2-part comparison (never mixes different protocol_keys)
function compareParts(idA, idB) {
  const partA = getPartById(idA);
  const partB = getPartById(idB);
  if (!partA || !partB) {
    const err = new Error('비교할 부품을 찾을 수 없습니다.');
    err.code = 'NOT_FOUND';
    err.status = 404;
    throw err;
  }
  if (partA.category !== partB.category) {
    const err = new Error('동일 카테고리의 부품끼리만 비교할 수 있습니다.');
    err.code = 'INVALID_INPUT';
    err.status = 422;
    throw err;
  }

  const cat = loadCatalogSync();
  const benchA = cat.benchByPartId.get(partA.id) || [];
  const benchB = cat.benchByPartId.get(partB.id) || [];
  const bMap = new Map(benchB.map(b => [b.protocol_key, b]));

  const benchmarkComparisons = [];
  for (const a of benchA) {
    const b = bMap.get(a.protocol_key);
    if (!b) continue;
    const valA = Number(a.measured_value);
    const valB = Number(b.measured_value);
    const diffPct = valA > 0 ? Number((((valB - valA) / valA) * 100).toFixed(1)) : 0;
    const leader = Math.abs(diffPct) < 1.0 ? 'tie' : (valB > valA ? 'b_leads' : 'a_leads');
    benchmarkComparisons.push({
      metric: a.metric,
      method_name: a.method_name,
      method_version: a.method_version,
      unit: a.unit,
      protocol_key: a.protocol_key,
      a_value: valA,
      b_value: valB,
      b_vs_a_pct: diffPct,
      leader,
      source_name: a.source_name,
      source_url: a.source_url
    });
  }

  const priceA = partA.reference_price?.amount_krw ?? null;
  const priceB = partB.reference_price?.amount_krw ?? null;
  const priceDiffKrw = (priceA != null && priceB != null) ? (priceB - priceA) : null;
  const priceDiffPct = (priceA > 0 && priceB != null) ? Number((((priceB - priceA) / priceA) * 100).toFixed(1)) : null;

  const avgPerfDiffPct = benchmarkComparisons.length
    ? Number((benchmarkComparisons.reduce((s, c) => s + c.b_vs_a_pct, 0) / benchmarkComparisons.length).toFixed(1))
    : null;

  return {
    category: partA.category,
    part_a: partA,
    part_b: partB,
    price_comparison: {
      a_reference_krw: priceA,
      b_reference_krw: priceB,
      diff_krw: priceDiffKrw,
      diff_pct: priceDiffPct,
      price_label: '다나와 참고가'
    },
    benchmark_comparisons: benchmarkComparisons,
    summary: {
      comparable_benchmark_count: benchmarkComparisons.length,
      avg_performance_diff_pct: avgPerfDiffPct
    }
  };
}

function evaluateBuildGames(parts, targetGames = [], desiredTier = 'recommended') {
  const cat = loadCatalogSync();
  const slugs = Array.isArray(targetGames) && targetGames.length ? targetGames : [];
  if (!slugs.length) return [];

  const cpuIdx = parts.cpu?.specs_json?.gaming_index || 0;
  const hasDiscreteGpu = Boolean(parts.gpu && !parts.gpu.specs_json?.is_igpu);
  const gpuIdx = hasDiscreteGpu ? (parts.gpu.specs_json?.relative_perf_index || 0) : (parts.cpu?.specs_json?.has_igpu ? 16 : 0);
  const vramMb = hasDiscreteGpu ? ((parts.gpu.specs_json?.vram_gb || 0) * 1024) : (parts.cpu?.specs_json?.has_igpu ? 2048 : 0);
  const ramMb = (parts.ram?.specs_json?.total_gb || 0) * 1024;
  const storageMb = (parts.storage?.specs_json?.capacity_gb || 0) * 1024;

  const results = [];
  for (const slug of slugs) {
    const g = cat.gamesBySlug.get(slug);
    if (!g) continue;
    const reqTier = TIER_ORDER[desiredTier] ? desiredTier : 'recommended';
    // If requested tier doesn't exist in official data, fall back to highest available tier <= requested (or recommended/minimum)
    const availableTiers = Object.keys(g.tiers).sort((a, b) => (TIER_ORDER[a] || 0) - (TIER_ORDER[b] || 0));
    const checkTierName = g.tiers[reqTier]
      ? reqTier
      : ([...availableTiers].reverse().find(t => (TIER_ORDER[t] || 0) <= (TIER_ORDER[reqTier] || 2)) || availableTiers[0]);
    const t = g.tiers[checkTierName];
    if (!t) continue;

    const checks = {
      cpu: { passed: !t.min_cpu_index || cpuIdx >= t.min_cpu_index, required_index: t.min_cpu_index, actual_index: cpuIdx },
      gpu: { passed: (!t.requires_discrete_gpu || hasDiscreteGpu) && (!t.min_gpu_index || gpuIdx >= t.min_gpu_index), required_index: t.min_gpu_index, actual_index: gpuIdx },
      vram: { passed: !t.vram_mb || vramMb >= t.vram_mb, required_mb: t.vram_mb, actual_mb: vramMb },
      ram: { passed: !t.ram_mb || ramMb >= t.ram_mb, required_mb: t.ram_mb, actual_mb: ramMb },
      storage: { passed: !t.storage_mb || storageMb >= t.storage_mb, required_mb: t.storage_mb, actual_mb: storageMb }
    };

    const highestMet = [...availableTiers].reverse().find(tn => {
      const tr = g.tiers[tn];
      return (!tr.min_cpu_index || cpuIdx >= tr.min_cpu_index) &&
        (!tr.requires_discrete_gpu || hasDiscreteGpu) &&
        (!tr.min_gpu_index || gpuIdx >= tr.min_gpu_index) &&
        (!tr.vram_mb || vramMb >= tr.vram_mb) &&
        (!tr.ram_mb || ramMb >= tr.ram_mb) &&
        (!tr.storage_mb || storageMb >= tr.storage_mb);
    }) || null;

    const passedTarget = Object.values(checks).every(c => c.passed);
    results.push({
      game_slug: g.slug,
      title_ko: g.title_ko,
      desired_tier: reqTier,
      evaluated_tier: checkTierName,
      tier_exact_in_db: checkTierName === reqTier,
      passed: passedTarget,
      highest_met_tier: highestMet,
      status: passedTarget ? `meets_${checkTierName}` : (highestMet ? `meets_${highestMet}` : 'below_minimum'),
      checks,
      source_name: t.source_name || null,
      source_url: t.source_url || null
    });
  }
  return results;
}

module.exports = {
  CATEGORIES,
  PC_GAME_SLUGS,
  loadCatalogSync,
  syncCatalogFromDb,
  ensureDbSynced,
  getPartById,
  listParts,
  findPartByNameOrCode,
  compareParts,
  evaluateBuildGames
};
