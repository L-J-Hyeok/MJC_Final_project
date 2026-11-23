'use strict';

const fs = require('node:fs');
const path = require('node:path');
const connection = require('../db/connection');
const catalogSync = require('../services/catalog-danawa-price-sync');
const phoneAdapter = require('../services/danawa-price-adapter');
const phoneMatcher = require('../services/danawa-price-matcher');
const phoneSync = require('../services/danawa-price-sync');

const SLEEP_MS = 800;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function parseArgs(argv = []) {
  const opts = {
    mode: 'plan',
    plan: false,
    live: false,
    dryRun: false,
    newOnly: false,
    missingOnly: false,
    includeNewSmartphones: false,
    category: null,
    limit: null,
    sleepMs: SLEEP_MS,
    apply: false,
    targetDb: null,
    permissionRef: null,
    outPath: null,
    quiet: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--plan') opts.plan = true;
    else if (arg === '--live') opts.live = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--new-only') opts.newOnly = true;
    else if (arg === '--missing-only') opts.missingOnly = true;
    else if (arg === '--include-new-smartphones') opts.includeNewSmartphones = true;
    else if (arg === '--category' && argv[i + 1]) opts.category = argv[++i];
    else if (arg === '--limit' && argv[i + 1]) opts.limit = Number(argv[++i]);
    else if (arg === '--sleep-ms' && argv[i + 1]) opts.sleepMs = Number(argv[++i]);
    else if (arg === '--apply' && argv[i + 1]) {
      opts.apply = true;
      opts.targetDb = argv[++i];
    } else if (arg.startsWith('--permission-ref=')) {
      opts.permissionRef = arg.slice('--permission-ref='.length).trim();
    } else if (arg === '--permission-ref' && argv[i + 1]) {
      opts.permissionRef = argv[++i].trim();
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outPath = path.resolve(argv[++i]);
    } else if (arg === '--quiet') {
      opts.quiet = true;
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
    throw Object.assign(new Error('--apply requires --permission-ref'), { code: 'WRITE_PERMISSION_REF_REQUIRED' });
  }

  if (opts.apply) opts.mode = 'apply';
  else if (opts.live) opts.mode = 'live-dry-run';
  else opts.mode = 'plan';

  return opts;
}

async function buildCatalogPlan(db, opts = {}) {
  const skus = await catalogSync.loadCatalogSkusForDanawaSync(db, {
    newOnly: opts.newOnly,
    missingPriceOnly: opts.missingOnly,
    category: opts.category,
    limit: opts.limit,
  });
  const hardwareGroups = new Set(skus.map(s => catalogSync.buildHardwareConfigKey(s)));
  const byCategory = {};
  for (const s of skus) {
    byCategory[s.category_code] = (byCategory[s.category_code] || 0) + 1;
  }
  return {
    mode: 'plan',
    executedLiveRequest: false,
    dbWritesAttempted: 0,
    totalSkus: skus.length,
    totalHardwareGroups: hardwareGroups.size,
    estimatedMaxQueries: hardwareGroups.size * 2,
    byCategory,
  };
}

async function dryRunNewPendingSmartphones(db, now, sleepMs) {
  const variants = await phoneSync.loadExistingSmartphoneVariants(db, {
    includeUnapproved: true,
    domesticModelNumbers: ['SM-F958N', 'SM-F968N'],
    limit: 20,
  });

  const transport = phoneAdapter.createDanawaCliTransport({ timeoutMs: 15000, page: 1, limit: 8 });
  const reports = [];

  for (const v of variants) {
    const storageToken = phoneAdapter.formatStorageToken(v.storage_gb);
    const queries = [
      `${v.domestic_model_number} ${storageToken} 자급제`,
      v.domestic_model_number,
    ];

    let bestMatch = null;
    let lastRejected = [];

    for (const q of queries) {
      if (sleepMs > 0) await sleep(sleepMs);
      const req = phoneAdapter.buildSearchRequestPreview(q, { page: 1, limit: 8 });
      try {
        const raw = await transport(req, v);
        const items = phoneAdapter.parseCliSearchPayload(raw);
        if (!items.length) {
          lastRejected = [{ reason: 'NO_SEARCH_RESULTS', query: q }];
          continue;
        }
        const evalRes = phoneMatcher.evaluateVariantCandidates(items, v, {
          requireDomesticModelNumber: false,
        });
        if (evalRes.bestMatch) {
          bestMatch = { ...evalRes.bestMatch, matchedQuery: q };
          break;
        }
        lastRejected = evalRes.rejected.slice(0, 5).map(r => ({
          query: q,
          productCode: r.item?.productCode || null,
          productName: r.item?.productName || null,
          minPrice: r.item?.minPrice ?? null,
          exclusionCategory: r.exclusionCategory,
          reasons: r.reasons,
        }));
      } catch (err) {
        lastRejected = [{ reason: `ERROR:${err.code || err.message}`, query: q }];
      }
    }

    if (bestMatch) {
      const refPrice = phoneSync.buildDanawaReferencePrice(bestMatch, v, {
        now,
        ttlHours: 24,
        isMock: false,
      });
      const isPending = v.smartphone_review_status === 'pending' || v.variant_review_status === 'pending';
      const launchKrw = v.launch_price_krw != null ? Number(v.launch_price_krw) : null;
      const obsKrw = refPrice?.amount_krw || null;
      const ratioPct = launchKrw && obsKrw ? Math.round((obsKrw / launchKrw) * 100) : null;
      const holdForPendingOrPremium = isPending || (ratioPct != null && ratioPct >= 130);
      reports.push({
        variant_id: String(v.variant_id),
        smartphone_id: String(v.smartphone_id),
        brand: v.brand,
        model_name: v.model_name,
        domestic_model_number: v.domestic_model_number,
        storage_gb: Number(v.storage_gb),
        ram_gb: v.ram_gb != null ? Number(v.ram_gb) : null,
        color: v.color,
        launch_price_krw: launchKrw,
        review_status: v.smartphone_review_status,
        matched: Boolean(refPrice),
        ready_for_storage: Boolean(refPrice) && !holdForPendingOrPremium,
        price_verification_status: holdForPendingOrPremium
          ? 'hold_pending_and_scarcity_premium'
          : 'verified_reference',
        hold_reason: holdForPendingOrPremium
          ? `HOLD_PENDING_MODEL_AND_SCARCITY_PREMIUM:status=${v.smartphone_review_status},launch=${launchKrw},observed=${obsKrw},ratio=${ratioPct}%`
          : null,
        matched_query: bestMatch.matchedQuery,
        danawa_product_code: bestMatch.item?.productCode || null,
        danawa_product_name: bestMatch.item?.productName || null,
        danawa_product_url: refPrice?.danawa_product_url || null,
        amount_krw: obsKrw,
        observed_at: refPrice?.observed_at || now.toISOString(),
        expires_at: refPrice?.expires_at || null,
        color_scope: refPrice?.color_scope || null,
      });
    } else {
      reports.push({
        variant_id: String(v.variant_id),
        smartphone_id: String(v.smartphone_id),
        brand: v.brand,
        model_name: v.model_name,
        domestic_model_number: v.domestic_model_number,
        storage_gb: Number(v.storage_gb),
        ram_gb: v.ram_gb != null ? Number(v.ram_gb) : null,
        color: v.color,
        launch_price_krw: v.launch_price_krw != null ? Number(v.launch_price_krw) : null,
        review_status: v.smartphone_review_status,
        matched: false,
        failure_reason: lastRejected[0]?.reasons?.[0] || lastRejected[0]?.reason || 'NO_MATCH',
        sample_rejections: lastRejected,
      });
    }
  }

  return {
    totalChecked: reports.length,
    matchedCount: reports.filter(r => r.matched).length,
    unmatchedCount: reports.filter(r => !r.matched).length,
    reports,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const db = await connection.connect();
  const now = new Date();

  if (opts.mode === 'plan') {
    const plan = await buildCatalogPlan(db, opts);
    console.log(JSON.stringify({
      ...plan,
      evaluatedAt: now.toISOString(),
    }, null, 2));
    return;
  }

  const commonReport = await catalogSync.runCatalogDanawaDryRun({
    db,
    now,
    sleepMs: opts.sleepMs,
    loadOptions: {
      newOnly: opts.newOnly,
      missingPriceOnly: opts.missingOnly,
      category: opts.category,
      limit: opts.limit,
    },
    onProgress: opts.quiet
      ? null
      : ({ index, total, sku, matched }) => {
          console.error(`[${index}/${total}] ${sku.category_code} | ${sku.brand} ${sku.model_name} (${sku.manufacturer_part_number || sku.model_number}) -> ${matched ? 'MATCH' : 'MISS'}`);
        },
  });

  let smartphonesReport = null;
  if (opts.includeNewSmartphones) {
    smartphonesReport = await dryRunNewPendingSmartphones(db, now, opts.sleepMs);
  }

  let persistence = { applied: false, reason: 'DRY_RUN_ONLY', insertedCount: 0, skippedDuplicatesCount: 0 };
  if (opts.apply) {
    const currentDatabase = db.getDialect() === 'postgres' ? 'current_database()' : 'DATABASE()';
    const [[actual]] = await db.query(`SELECT ${currentDatabase} AS name`);
    if (opts.targetDb !== actual.name) {
      throw Object.assign(new Error('CATALOG_TARGET_MISMATCH'), { code: 'CATALOG_TARGET_MISMATCH' });
    }
    persistence = await catalogSync.persistCatalogDanawaObservations(db, commonReport.skuReports, {
      apply: true,
      allowDbWrite: true,
      permissionRef: opts.permissionRef,
      now,
    });
  }

  const output = {
    mode: opts.apply ? 'applied' : 'dry-run',
    evaluatedAt: now.toISOString(),
    commonCatalog: commonReport,
    newPendingSmartphones: smartphonesReport,
    persistence,
  };

  if (opts.outPath) {
    fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
    fs.writeFileSync(opts.outPath, JSON.stringify(output, null, 2), 'utf8');
  }

  console.log(JSON.stringify({
    mode: output.mode,
    evaluatedAt: output.evaluatedAt,
    commonCatalogSummary: commonReport.summary,
    newPendingSmartphonesSummary: smartphonesReport
      ? {
          totalChecked: smartphonesReport.totalChecked,
          matchedCount: smartphonesReport.matchedCount,
          unmatchedCount: smartphonesReport.unmatchedCount,
          reports: smartphonesReport.reports,
        }
      : null,
    persistence,
    outPath: opts.outPath,
  }, null, 2));
}

if (require.main === module) {
  main()
    .catch(err => {
      console.error('COLLECT_CATALOG_DANAWA_ERROR:', err.code || err.message, err.detail || '');
      process.exitCode = 1;
    })
    .finally(() => connection.close());
}

module.exports = { parseArgs, buildCatalogPlan, dryRunNewPendingSmartphones };
