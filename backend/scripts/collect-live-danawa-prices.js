'use strict';

const path = require('path');
const fs = require('fs');
const conn = require('../db/connection');
const publication = require('../services/product-publication');
const salesChannel = require('../services/smartphone-sales-channel');
const adapter = require('../services/danawa-price-adapter');
const matcher = require('../services/danawa-price-matcher');
const sync = require('../services/danawa-price-sync');

const SLEEP_MS = 600;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getKoreanModelName(modelName) {
  return String(modelName || '')
    .replace(/^Galaxy\s+/i, '갤럭시')
    .replace(/^iPhone\s+/i, '아이폰');
}

function parseArgs(argv = []) {
  const opts = {
    mode: 'plan',
    plan: false,
    live: false,
    dryRun: false,
    apply: false,
    permissionRef: null,
    colors: false,
    modelCodes: [],
    includeFresh: false,
    writeReport: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--plan') {
      opts.plan = true;
    } else if (arg === '--live') {
      opts.live = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--apply') {
      opts.apply = true;
    } else if (arg === '--include-fresh') {
      opts.includeFresh = true;
    } else if (arg === '--write-report') {
      opts.writeReport = true;
    } else if (arg.startsWith('--permission-ref=')) {
      opts.permissionRef = arg.slice('--permission-ref='.length).trim();
    } else if (arg === '--permission-ref') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        throw Object.assign(new Error('Missing value for --permission-ref'), { code: 'INVALID_CLI_OPTION' });
      }
      opts.permissionRef = argv[++i].trim();
    } else if (arg === '--colors') {
      opts.colors = true;
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        opts.modelCodes.push(argv[++i]);
      }
    } else {
      throw Object.assign(new Error(`Unknown CLI option: ${arg}`), { code: 'UNKNOWN_CLI_OPTION' });
    }
  }

  if (opts.plan && (opts.live || opts.apply)) {
    throw Object.assign(new Error('--plan cannot be combined with --live or --apply'), { code: 'CONFLICTING_CLI_OPTIONS' });
  }
  if (opts.dryRun && opts.apply) {
    throw Object.assign(new Error('--dry-run cannot be combined with --apply'), { code: 'CONFLICTING_CLI_OPTIONS' });
  }
  if (opts.apply && !opts.live) {
    throw Object.assign(new Error('--apply requires explicit --live'), { code: 'LIVE_REQUIRED_FOR_APPLY' });
  }
  if (opts.apply && (!opts.permissionRef || opts.permissionRef.length < 3)) {
    throw Object.assign(new Error('--apply requires --permission-ref=<ref>'), { code: 'WRITE_PERMISSION_REF_REQUIRED' });
  }

  if (opts.apply) opts.mode = 'apply';
  else if (opts.live) opts.mode = 'live-dry-run';
  else opts.mode = 'plan';

  return opts;
}

async function loadSmartphoneRefreshGroups(db) {
  const pubSql = await publication.sql(db);
  const chanSql = salesChannel.sql('s', true, db.getDialect?.() === 'postgres');

  const [variants] = await db.query(`
    SELECT
      s.id AS smartphone_id,
      s.brand,
      s.model_name,
      s.domestic_model_number,
      v.id AS variant_id,
      v.storage_gb,
      v.ram_gb,
      v.color,
      v.launch_price_krw
    FROM smartphones s
    JOIN smartphone_variants v ON v.smartphone_id = s.id
    WHERE ${pubSql} AND ${chanSql}
    ORDER BY s.id ASC, v.storage_gb ASC, v.ram_gb ASC, v.id ASC
  `);

  const ramsByPhoneAndStorage = new Map();
  for (const v of variants) {
    const key = `${v.smartphone_id}:${v.storage_gb}`;
    if (!ramsByPhoneAndStorage.has(key)) ramsByPhoneAndStorage.set(key, new Set());
    if (v.ram_gb != null) ramsByPhoneAndStorage.get(key).add(Number(v.ram_gb));
  }

  const resolveRam = (smartphoneId, storageGb, ramGb) => {
    if (ramGb != null) return Number(ramGb);
    const known = ramsByPhoneAndStorage.get(`${smartphoneId}:${storageGb}`);
    return known && known.size === 1 ? [...known][0] : null;
  };

  const groupMap = new Map();
  for (const v of variants) {
    const psKey = `${v.smartphone_id}:${v.storage_gb}`;
    const knownRams = ramsByPhoneAndStorage.get(psKey);
    const resolvedRam = resolveRam(v.smartphone_id, v.storage_gb, v.ram_gb);

    const groupKey = `${v.domestic_model_number}:${v.storage_gb}:${resolvedRam ?? 'null'}`;
    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        groupKey,
        smartphone_id: v.smartphone_id,
        brand: v.brand,
        model_name: v.model_name,
        domestic_model_number: v.domestic_model_number,
        storage_gb: Number(v.storage_gb),
        resolved_ram_gb: resolvedRam,
        rep_variant_id: v.variant_id,
        rep_color: v.color,
        launch_price_krw: v.launch_price_krw != null ? Number(v.launch_price_krw) : null,
        last_observed_at: null,
        variant_ids: [],
        colors: new Set(),
        require_explicit_ram: knownRams.size > 1,
      });
    }

    const g = groupMap.get(groupKey);
    g.variant_ids.push(v.variant_id);
    g.colors.add(v.color);
    if (g.launch_price_krw == null && v.launch_price_krw != null) {
      g.launch_price_krw = Number(v.launch_price_krw);
    }
  }

  const [existingObs] = await db.query(`
    SELECT p.id, p.variant_id, p.amount_krw, p.source_url, p.observed_at, p.expires_at, p.conditions_text,
           v.smartphone_id, v.storage_gb, v.ram_gb, s.domestic_model_number
    FROM price_observations p
    JOIN smartphone_variants v ON v.id = p.variant_id
    JOIN smartphones s ON s.id = v.smartphone_id
    WHERE p.observed_at <= NOW()
    ORDER BY p.observed_at DESC, p.id DESC
  `);

  const nowMs = Date.now();
  const existingFreshGroupKeys = new Set();
  for (const o of existingObs) {
    const cond = String(o.conditions_text || '');
    const isCapacityCommon = cond.includes('[scope:capacity_common]') && !cond.includes('[scope:exact_color]');
    if (!isCapacityCommon) continue; // P2-3: Only capacity_common observations count toward common-price freshness/staleness

    const resolvedRam = resolveRam(o.smartphone_id, o.storage_gb, o.ram_gb);
    const gKey = `${o.domestic_model_number}:${o.storage_gb}:${resolvedRam ?? 'null'}`;
    const g = groupMap.get(gKey);
    if (g && o.observed_at) {
      const obsMs = Date.parse(o.observed_at);
      if (Number.isFinite(obsMs) && (g.last_observed_at == null || obsMs > g.last_observed_at)) {
        g.last_observed_at = obsMs;
      }
    }
    if (o.expires_at && Date.parse(o.expires_at) > nowMs) {
      existingFreshGroupKeys.add(gKey);
    }
  }

  return {
    allGroups: [...groupMap.values()],
    existingFreshGroupKeys,
  };
}

async function buildSmartphonePlan(db, { includeFresh = false } = {}) {
  const { allGroups, existingFreshGroupKeys } = await loadSmartphoneRefreshGroups(db);
  const targetGroups = includeFresh
    ? allGroups
    : allGroups.filter(g => !existingFreshGroupKeys.has(g.groupKey));

  return {
    mode: 'plan',
    executedLiveRequest: false,
    dbWritesAttempted: 0,
    totalGroups: allGroups.length,
    existingFreshGroups: existingFreshGroupKeys.size,
    targetGroupsCount: targetGroups.length,
    estimatedMaxQueries: targetGroups.length * 2,
    sampleTargets: targetGroups.slice(0, 10).map(g => ({
      smartphone_id: String(g.smartphone_id),
      model_name: g.model_name,
      domestic_model_number: g.domestic_model_number,
      storage_gb: g.storage_gb,
      resolved_ram_gb: g.resolved_ram_gb,
      rep_variant_id: String(g.rep_variant_id),
    })),
  };
}

async function collectAllLivePrices(opts = {}) {
  if (!opts.live) {
    const db = opts.db || conn.getDatabase();
    const plan = await buildSmartphonePlan(db, { includeFresh: opts.includeFresh });
    console.log(JSON.stringify(plan, null, 2));
    return plan;
  }

  const { searchDanawa } = await import('danawa-cli');
  const db = opts.db || conn.getDatabase();
  const { allGroups, existingFreshGroupKeys: existingGroupKeys } = await loadSmartphoneRefreshGroups(db);

  console.log(`Found ${allGroups.length} public unlocked groups in total.`);

  const results = {
    totalGroups: allGroups.length,
    existingFreshGroups: existingGroupKeys.size,
    targetGroups: 0,
    queried: 0,
    successfulMatches: 0,
    failedGroups: 0,
    failures: [],
    successfulList: [],
    offersToPersist: [],
  };

  for (let i = 0; i < allGroups.length; i++) {
    const g = allGroups[i];
    const groupKey = g.groupKey || `${g.domestic_model_number}:${g.storage_gb}:${g.resolved_ram_gb ?? 'null'}`;

    if (!opts.includeFresh && existingGroupKeys.has(groupKey)) {
      console.log(`[SKIP - EXISTING FRESH] ${g.model_name} ${g.domestic_model_number} ${g.storage_gb}GB`);
      continue;
    }

    results.targetGroups += 1;
    results.queried += 1;

    const storageToken = adapter.formatStorageToken(g.storage_gb);
    const koreanModel = getKoreanModelName(g.model_name);

    // Queries: domestic code first, then Korean model name
    const queries = [];
    if (g.domestic_model_number) {
      queries.push(`${g.domestic_model_number} ${storageToken} 자급제`);
    }
    queries.push(`${koreanModel} ${storageToken} 자급제`);
    if (g.brand === 'apple') {
      queries.push(`${g.model_name} ${storageToken} 자급제`);
    }

    const targetVariant = {
      variant_id: String(g.rep_variant_id),
      smartphone_id: String(g.smartphone_id),
      brand: g.brand,
      model_name: g.model_name,
      domestic_model_number: g.domestic_model_number,
      storage_gb: Number(g.storage_gb),
      ram_gb: g.resolved_ram_gb != null ? Number(g.resolved_ram_gb) : null,
      color: g.rep_color || '블랙',
      require_explicit_ram: Boolean(g.require_explicit_ram),
    };

    console.log(`[${i + 1}/${allGroups.length}] Searching: ${g.model_name} ${storageToken} (${g.domestic_model_number})`);

    let matchedOffer = null;
    let lastRejections = [];

    for (const q of queries) {
      try {
        await sleep(SLEEP_MS);
        const searchRes = await searchDanawa({ query: q, limit: 10 });
        const items = (searchRes.items || []).map(adapter.normalizeDanawaItem);
        if (!items.length) {
          lastRejections = [{ reason: 'NO_SEARCH_RESULTS', query: q }];
          continue;
        }

        const matchEval = matcher.evaluateVariantCandidates(items, targetVariant, {
          requireDomesticModelNumber: false,
        });

        if (matchEval.bestMatch) {
          matchedOffer = matchEval.bestMatch;
          break;
        } else {
          lastRejections = matchEval.rejected.map(r => ({
            reasons: r.reasons,
            productName: r.item?.productName,
            category: r.exclusionCategory,
          }));
        }
      } catch (err) {
        lastRejections = [{ reason: `ERROR:${err.message}`, query: q }];
      }
    }

    if (matchedOffer) {
      const refPrice = sync.buildDanawaReferencePrice(
        matchedOffer,
        targetVariant,
        { isMock: false, ttlHours: 24 }
      );

      if (refPrice && Number(refPrice.amount_krw) > 0) {
        results.successfulMatches += 1;
        results.successfulList.push({
          model_name: g.model_name,
          domestic_model_number: g.domestic_model_number,
          storage_gb: g.storage_gb,
          ram_gb: g.resolved_ram_gb,
          amount_krw: refPrice.amount_krw,
          pcode: matchedOffer.item?.productCode,
          productName: matchedOffer.item?.productName,
          rep_variant_id: g.rep_variant_id,
        });

        results.offersToPersist.push({
          refPrice,
          variant: targetVariant,
        });

        console.log(`   --> [MATCH] ${refPrice.amount_krw.toLocaleString('ko-KR')}원 (pcode: ${matchedOffer.item?.productCode}) - ${matchedOffer.item?.productName}`);
      } else {
        results.failedGroups += 1;
        results.failures.push({
          group: `${g.model_name} ${g.domestic_model_number} ${g.storage_gb}GB`,
          reason: 'REF_PRICE_BUILD_FAILED',
        });
      }
    } else {
      results.failedGroups += 1;
      const primaryReason = lastRejections.length
        ? (lastRejections[0].reason || lastRejections[0].reasons?.join(',') || 'NO_MATCH')
        : 'NO_RESULTS';
      results.failures.push({
        group: `${g.model_name} ${g.domestic_model_number} ${g.storage_gb}GB`,
        reason: primaryReason,
        sampleTitle: lastRejections[0]?.productName || null,
      });
      console.log(`   --> [NO MATCH] ${primaryReason}`);
    }
  }

  console.log('\n=========================================');
  console.log('COLLECTION FINISHED. PERSISTING TO MYSQL...');
  console.log(`Matches to persist: ${results.offersToPersist.length}`);

  let persistResult = { applied: false, reason: 'DRY_RUN_ONLY', insertedCount: 0, updatedPriceCount: 0, skippedDuplicatesCount: 0 };
  if (opts.apply && results.offersToPersist.length > 0) {
    persistResult = await sync.persistDanawaReferenceObservations(db, results.offersToPersist, {
      apply: true,
      allowDbWrite: true,
      permissionRef: opts.permissionRef,
      ttlHours: 24,
    });
  }

  console.log('PERSIST RESULT:', persistResult);
  console.log('=========================================\n');

  // Summary analysis
  const failureCategoryCounts = {};
  for (const f of results.failures) {
    const cat = f.reason.startsWith('NO_SEARCH_RESULTS') ? 'UNRELEASED_OR_NO_RESULTS'
      : f.reason.includes('CARRIER') ? 'CARRIER_CONTRACT_ONLY'
      : f.reason.includes('USED') ? 'USED_OR_REFURB_ONLY'
      : f.reason.includes('MODEL') ? 'MODEL_MISMATCH'
      : f.reason.includes('STORAGE') ? 'STORAGE_MISMATCH'
      : f.reason;
    failureCategoryCounts[cat] = (failureCategoryCounts[cat] || 0) + 1;
  }

  const finalSummary = {
    mode: opts.mode || (opts.apply ? 'apply' : 'live-dry-run'),
    totalGroups: results.totalGroups,
    existingFreshGroups: results.existingFreshGroups,
    targetGroupsQueried: results.targetGroups,
    successfulQueries: results.successfulMatches,
    verifiedMatchesSaved: persistResult.insertedCount + persistResult.updatedPriceCount,
    persistence: persistResult,
    failedGroupsCount: results.failedGroups,
    failureCategoryBreakdown: failureCategoryCounts,
    sampleSuccesses: results.successfulList.slice(0, 10),
    allSuccesses: results.successfulList,
    failures: results.failures,
  };

  if (opts.writeReport) {
    fs.writeFileSync(
      path.resolve(__dirname, '../data/live-danawa-collection-report.json'),
      JSON.stringify(finalSummary, null, 2),
      'utf8'
    );
  }

  console.log(JSON.stringify(finalSummary, null, 2));
  return finalSummary;
}

async function collectSelectedColors(modelCodes, { live = false, apply = false, permissionRef = null, db: injectedDb = null } = {}) {
  if (!modelCodes.length || modelCodes.some(code => !/^(?:SM-[A-Z0-9]+|A[0-9]{4})$/.test(code))) {
    throw new Error('Pass one or more domestic model numbers after --colors');
  }
  const db = injectedDb || conn.getDatabase();
  const variants = await sync.loadExistingSmartphoneVariants(db, {
    domesticModelNumbers: modelCodes,
    limit: 1000,
  });
  if (!live) {
    const plan = {
      mode: 'plan',
      colors: true,
      executedLiveRequest: false,
      dbWritesAttempted: 0,
      modelCodes,
      targetVariantsCount: variants.length,
    };
    console.log(JSON.stringify(plan, null, 2));
    return plan;
  }
  const search = adapter.createDanawaSearchAdapter({ mode: 'live' });
  const colorSearch = {
    ...search,
    async searchVariant(...args) {
      await sleep(SLEEP_MS);
      return search.searchVariant(...args);
    },
  };
  const result = await sync.syncVariantPrices(db, {
    variants,
    adapter: colorSearch,
    options: {
      apply,
      allowDbWrite: apply,
      permissionRef: permissionRef || 'targeted-danawa-color-collection',
      persistReferencePrices: true,
      ttlHours: 24,
      searchOptions: { colorSpecific: true, exactOnly: true },
    },
  });
  const output = {
    mode: apply ? 'apply' : 'live-dry-run',
    persistence: result.persistence,
    exactMatches: result.variantReports.flatMap(({ variant, bestReferencePrice }) =>
      bestReferencePrice?.color_scope === 'exact_color'
        ? [{ variant, price: bestReferencePrice }]
        : []),
  };
  console.log(JSON.stringify(output, null, 2));
  return output;
}

async function runCli(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  try {
    if (opts.colors) {
      return await collectSelectedColors(opts.modelCodes, {
        live: opts.live,
        apply: opts.apply,
        permissionRef: opts.permissionRef,
      });
    }
    return await collectAllLivePrices(opts);
  } finally {
    await conn.close();
  }
}

if (require.main === module) {
  runCli().catch(err => {
    console.error('Fatal collection error:', err.code || err.message);
    process.exitCode = 1;
  });
}

module.exports = {
  parseArgs,
  loadSmartphoneRefreshGroups,
  buildSmartphonePlan,
  collectAllLivePrices,
  collectSelectedColors,
  runCli,
};
