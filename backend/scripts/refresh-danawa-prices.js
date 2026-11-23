'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const dbConfig = require('../config/database');
const connection = require('../db/connection');
const phoneAdapter = require('../services/danawa-price-adapter');
const phoneMatcher = require('../services/danawa-price-matcher');
const phoneSync = require('../services/danawa-price-sync');
const catalogSync = require('../services/catalog-danawa-price-sync');
const { loadSmartphoneRefreshGroups } = require('./collect-live-danawa-prices');

const ALL_CATEGORIES = ['smartphone', 'tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'];
const CATALOG_CATEGORIES = ['tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'];
const PRICE_AUTO_REFRESH_ENV_VAR = 'PRICE_AUTO_REFRESH_ENABLED';
const DEFAULT_MAX_QUERIES_PER_GROUP = 2;
const DEFAULT_MAX_REQUESTS = 250;
const DEFAULT_MAX_RUNTIME_SEC = 900;
const DEFAULT_SLEEP_MS = 15000;
const DEFAULT_DEDUPE_WINDOW_MINUTES = 120;

// Fixed 2-int PostgreSQL advisory lock key pair for danawa price refresh
const ADVISORY_LOCK_KEY_1 = 20261123;
const ADVISORY_LOCK_KEY_2 = 10917;

const PLACEHOLDER_REFS = new Set([
  'test', 'testing', 'dummy', 'placeholder', 'todo', 'tbd', 'none', 'null',
  'yes', 'true', 'ok', 'okay', 'auto', 'default', 'approved', 'confirm',
  'confirmed', 'temp', 'temporary', 'sample', 'example', '12345678',
]);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function evaluateAutoRefreshGate({ eventName = null, enabledValue = undefined, scheduled = false } = {}) {
  const isScheduled = scheduled === true || String(eventName || '').trim().toLowerCase() === 'schedule';
  const raw = enabledValue == null ? '' : String(enabledValue).trim();
  if (!isScheduled) {
    return {
      isScheduled: false,
      enabled: raw.toLowerCase() === 'true',
      shouldExecute: true,
      reason: 'MANUAL_EXECUTION',
      envVar: PRICE_AUTO_REFRESH_ENV_VAR,
      rawValue: raw || null,
    };
  }
  const enabled = raw.toLowerCase() === 'true';
  return {
    isScheduled: true,
    enabled,
    shouldExecute: enabled,
    reason: enabled ? 'AUTO_REFRESH_ENABLED' : (raw === '' ? 'AUTO_REFRESH_VAR_UNSET' : 'AUTO_REFRESH_DISABLED'),
    envVar: PRICE_AUTO_REFRESH_ENV_VAR,
    rawValue: raw || null,
  };
}

function applySafeDanawaEnv(env = process.env) {
  env.DANAWA_RETRY_ENABLED = 'false';
  env.DANAWA_DEBUG = 'false';
  env.DANAWA_ROTATE_UA = 'false';
}

function validateApprovalRef(value, label, errorCode) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length < 8 || trimmed.length > 120) {
    throw Object.assign(
      new Error(`${label} must be a verified non-placeholder reference (8~120 chars)`),
      { code: errorCode }
    );
  }
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_REFS.has(lower) || /^(test|dummy|todo|tbd|temp|sample|example|placeholder)[-_:]?/i.test(trimmed)) {
    throw Object.assign(
      new Error(`${label} cannot be a placeholder value`),
      { code: errorCode }
    );
  }
  if (!/^[A-Z0-9][A-Z0-9._:/-]{7,119}$/i.test(trimmed) || !/[-_:]/.test(trimmed)) {
    throw Object.assign(
      new Error(`${label} must use a structured reference format (e.g. DANAWA-TERMS-2026-11-23)`),
      { code: errorCode }
    );
  }
  return trimmed;
}

function parsePositiveInt(raw, flagName, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!/^\d+$/.test(String(raw))) {
    throw Object.assign(new Error(`Invalid integer for ${flagName}: ${raw}`), { code: 'INVALID_CLI_OPTION' });
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw Object.assign(new Error(`Out-of-range value for ${flagName}: ${raw} (${min}..${max})`), { code: 'INVALID_CLI_OPTION' });
  }
  return n;
}

function parseCategories(raw) {
  const text = String(raw || 'all').trim().toLowerCase();
  if (!text || text === 'all') return [...ALL_CATEGORIES];
  const parts = [...new Set(text.split(',').map(s => s.trim()).filter(Boolean))];
  if (!parts.length) {
    throw Object.assign(new Error('Empty --categories value'), { code: 'INVALID_CLI_OPTION' });
  }
  for (const cat of parts) {
    if (!ALL_CATEGORIES.includes(cat)) {
      throw Object.assign(new Error(`Unsupported category: ${cat}`), { code: 'INVALID_CLI_OPTION' });
    }
  }
  return parts;
}

function parseRefreshArgs(argv = []) {
  const opts = {
    mode: 'plan',
    plan: false,
    live: false,
    dryRun: false,
    apply: false,
    scheduled: false,
    categories: [...ALL_CATEGORIES],
    maxQueriesPerGroup: DEFAULT_MAX_QUERIES_PER_GROUP,
    maxRequests: DEFAULT_MAX_REQUESTS,
    maxRuntimeSec: DEFAULT_MAX_RUNTIME_SEC,
    persistReserveSec: null,
    rotationSeed: null,
    stateFile: null,
    sleepMs: DEFAULT_SLEEP_MS,
    dedupeWindowMinutes: DEFAULT_DEDUPE_WINDOW_MINUTES,
    includeFresh: false,
    targetDb: null,
    permissionRef: null,
    termsConfirmedRef: null,
    outPath: null,
    quiet: false,
  };

  const readValue = (flag, arg, idx) => {
    const eqPrefix = `${flag}=`;
    if (arg.startsWith(eqPrefix)) {
      return { value: arg.slice(eqPrefix.length), nextIdx: idx };
    }
    if (argv[idx + 1] === undefined || argv[idx + 1].startsWith('--')) {
      throw Object.assign(new Error(`Missing value for ${flag}`), { code: 'INVALID_CLI_OPTION' });
    }
    return { value: argv[idx + 1], nextIdx: idx + 1 };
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
    } else if (arg === '--scheduled') {
      opts.scheduled = true;
    } else if (arg === '--include-fresh') {
      opts.includeFresh = true;
    } else if (arg === '--quiet') {
      opts.quiet = true;
    } else if (arg === '--categories' || arg.startsWith('--categories=')) {
      const r = readValue('--categories', arg, i);
      opts.categories = parseCategories(r.value);
      i = r.nextIdx;
    } else if (arg === '--max-queries-per-group' || arg.startsWith('--max-queries-per-group=')) {
      const r = readValue('--max-queries-per-group', arg, i);
      opts.maxQueriesPerGroup = parsePositiveInt(r.value, '--max-queries-per-group', { min: 1, max: 5 });
      i = r.nextIdx;
    } else if (arg === '--max-requests' || arg.startsWith('--max-requests=')) {
      const r = readValue('--max-requests', arg, i);
      opts.maxRequests = parsePositiveInt(r.value, '--max-requests', { min: 1, max: 1000 });
      i = r.nextIdx;
    } else if (arg === '--max-runtime-sec' || arg.startsWith('--max-runtime-sec=')) {
      const r = readValue('--max-runtime-sec', arg, i);
      opts.maxRuntimeSec = parsePositiveInt(r.value, '--max-runtime-sec', { min: 10, max: 3600 });
      i = r.nextIdx;
    } else if (arg === '--persist-reserve-sec' || arg.startsWith('--persist-reserve-sec=')) {
      const r = readValue('--persist-reserve-sec', arg, i);
      opts.persistReserveSec = parsePositiveInt(r.value, '--persist-reserve-sec', { min: 1, max: 600 });
      i = r.nextIdx;
    } else if (arg === '--rotation-seed' || arg.startsWith('--rotation-seed=')) {
      const r = readValue('--rotation-seed', arg, i);
      opts.rotationSeed = parsePositiveInt(r.value, '--rotation-seed', { min: 0, max: 1000000000 });
      i = r.nextIdx;
    } else if (arg === '--state-file' || arg.startsWith('--state-file=')) {
      const r = readValue('--state-file', arg, i);
      opts.stateFile = path.resolve(r.value);
      i = r.nextIdx;
    } else if (arg === '--sleep-ms' || arg.startsWith('--sleep-ms=')) {
      const r = readValue('--sleep-ms', arg, i);
      opts.sleepMs = parsePositiveInt(r.value, '--sleep-ms', { min: 0, max: 120000 });
      i = r.nextIdx;
    } else if (arg === '--dedupe-window-minutes' || arg.startsWith('--dedupe-window-minutes=')) {
      const r = readValue('--dedupe-window-minutes', arg, i);
      opts.dedupeWindowMinutes = parsePositiveInt(r.value, '--dedupe-window-minutes', { min: 0, max: 1440 });
      i = r.nextIdx;
    } else if (arg === '--target-db' || arg.startsWith('--target-db=')) {
      const r = readValue('--target-db', arg, i);
      opts.targetDb = r.value.trim();
      i = r.nextIdx;
    } else if (arg === '--permission-ref' || arg.startsWith('--permission-ref=')) {
      const r = readValue('--permission-ref', arg, i);
      opts.permissionRef = r.value.trim();
      i = r.nextIdx;
    } else if (arg === '--terms-confirmed-ref' || arg.startsWith('--terms-confirmed-ref=')) {
      const r = readValue('--terms-confirmed-ref', arg, i);
      opts.termsConfirmedRef = r.value.trim();
      i = r.nextIdx;
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      const r = readValue('--out', arg, i);
      opts.outPath = path.resolve(r.value);
      i = r.nextIdx;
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

  if (opts.apply) {
    opts.mode = 'apply';
    if (!opts.targetDb) {
      throw Object.assign(new Error('--apply requires --target-db=<dbname>'), { code: 'TARGET_DB_REQUIRED' });
    }
    opts.permissionRef = validateApprovalRef(opts.permissionRef, '--permission-ref', 'WRITE_PERMISSION_REF_REQUIRED');
    opts.termsConfirmedRef = validateApprovalRef(opts.termsConfirmedRef, '--terms-confirmed-ref', 'TERMS_CONFIRMATION_REQUIRED');
  } else if (opts.live) {
    opts.mode = 'live-dry-run';
    opts.termsConfirmedRef = validateApprovalRef(opts.termsConfirmedRef, '--terms-confirmed-ref', 'TERMS_CONFIRMATION_REQUIRED');
  } else {
    opts.mode = 'plan';
  }

  return opts;
}

function extractUpstreamHttpStatus(err) {
  if (!err || typeof err !== 'object') return 0;
  const candidates = [
    err.upstreamResult?.httpStatus,
    err.upstreamResult?.status,
    err.upstreamResult?.statusCode,
    err.status,
    err.statusCode,
    err.response?.status,
  ];
  for (const val of candidates) {
    const n = Number(val);
    if (Number.isInteger(n) && n >= 100 && n <= 599) return n;
  }
  return 0;
}

function isExternalBlockError(err) {
  if (!err) return false;
  const httpStatus = extractUpstreamHttpStatus(err);
  if (httpStatus === 403 || httpStatus === 429) return true;

  const codes = [
    err.code,
    err.upstreamResult?.errorCode,
    err.upstreamResult?.code,
  ]
    .filter(Boolean)
    .map(c => String(c).toUpperCase());

  if (codes.some(c => ['TIMEOUT', 'ETIMEDOUT', 'ABORT_ERR', 'PARSE_ERROR', 'INVALID_JSON'].includes(c))) {
    return false;
  }
  if (codes.some(c => ['HTTP_403', 'HTTP_429', 'RATE_LIMITED', 'FORBIDDEN', 'BLOCKED', 'CAPTCHA', 'ACCESS_DENIED', 'ECONNREFUSED'].includes(c))) {
    return true;
  }

  const msg = String(err.message || '');
  if (/timeout|timed\s*out|abort|parse\s*error|unexpected\s*token/i.test(msg)) return false;
  return /\b(403|429)\b|forbidden|too\s+many\s+requests|rate\s*limit|captcha|access\s*denied|blocked/i.test(msg);
}

function buildPgLockClientConfig(configOverrides = null) {
  const cfg = configOverrides || dbConfig.readConfig();
  if (!cfg || !cfg.options || cfg.options.dialect !== 'postgres') {
    throw Object.assign(new Error('PostgreSQL dialect is required for advisory lock'), { code: 'DB_CONFIG_INVALID' });
  }
  return {
    host: cfg.options.host,
    port: cfg.options.port,
    database: cfg.database,
    user: cfg.username,
    password: cfg.password,
    ssl: cfg.options.dialectOptions?.ssl ?? false,
    connectionTimeoutMillis: 10000,
    lock_timeout: 5000,
    statement_timeout: 15000,
    keepAlive: true,
  };
}

function buildSmartphoneSearchQueries(group, maxQueriesPerGroup = DEFAULT_MAX_QUERIES_PER_GROUP) {
  const storageToken = phoneAdapter.formatStorageToken(group.storage_gb);
  const koreanModel = String(group.model_name || '')
    .replace(/^Galaxy\s+/i, '갤럭시')
    .replace(/^iPhone\s+/i, '아이폰');
  const raw = [];
  if (group.domestic_model_number) {
    raw.push(`${group.domestic_model_number} ${storageToken} 자급제`);
  }
  raw.push(`${koreanModel} ${storageToken} 자급제`);
  if (String(group.brand || '').toLowerCase() === 'apple') {
    raw.push(`${group.model_name} ${storageToken} 자급제`);
  }
  const unique = [];
  for (const q of raw) {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (clean && !unique.includes(clean)) unique.push(clean);
  }
  return unique.slice(0, maxQueriesPerGroup);
}

function detectCrossModelPcodeCollisions(smartphoneOffers = [], catalogReports = []) {
  const pcodeModels = new Map();
  const register = (pcode, modelKey) => {
    if (!pcode || !modelKey) return;
    const code = String(pcode).trim();
    if (!code) return;
    if (!pcodeModels.has(code)) pcodeModels.set(code, new Set());
    pcodeModels.get(code).add(modelKey);
  };

  for (const entry of smartphoneOffers) {
    const pcode = entry.pcode || entry.refPrice?.danawa_product_code;
    const sid = entry.variant?.smartphone_id;
    if (pcode && sid != null) register(pcode, `smartphone:${sid}`);
  }
  for (const report of catalogReports) {
    if (!report || !report.matched || !report.observation_payload) continue;
    const pcode = report.danawa_product_code;
    if (pcode && report.category_code && report.model_id != null) {
      register(pcode, `${report.category_code}:${report.model_id}`);
    }
  }

  const collidingPcodes = new Map();
  for (const [pcode, models] of pcodeModels.entries()) {
    if (models.size > 1) {
      collidingPcodes.set(pcode, [...models].sort());
    }
  }

  const cleanSmartphoneOffers = [];
  const rejectedCollisions = [];
  for (const entry of smartphoneOffers) {
    const pcode = String(entry.pcode || entry.refPrice?.danawa_product_code || '').trim();
    if (pcode && collidingPcodes.has(pcode)) {
      rejectedCollisions.push({
        scope: 'smartphone',
        model_key: `smartphone:${entry.variant?.smartphone_id}`,
        variant_id: String(entry.variant?.variant_id || ''),
        pcode,
        colliding_models: collidingPcodes.get(pcode),
        reason: 'CROSS_MODEL_PCODE_COLLISION',
      });
      continue;
    }
    cleanSmartphoneOffers.push(entry);
  }

  const cleanCatalogReports = [];
  for (const report of catalogReports) {
    if (report && report.matched && report.observation_payload) {
      const pcode = String(report.danawa_product_code || '').trim();
      if (pcode && collidingPcodes.has(pcode)) {
        rejectedCollisions.push({
          scope: report.category_code,
          model_key: `${report.category_code}:${report.model_id}`,
          sku_id: String(report.sku_id || ''),
          pcode,
          colliding_models: collidingPcodes.get(pcode),
          reason: 'CROSS_MODEL_PCODE_COLLISION',
        });
        cleanCatalogReports.push({
          ...report,
          matched: false,
          ready_for_storage: false,
          price_verification_status: 'blocked_cross_model_pcode',
          failure_reason: 'CROSS_MODEL_PCODE_COLLISION',
          observation_payload: null,
        });
        continue;
      }
    }
    cleanCatalogReports.push(report);
  }

  return {
    cleanSmartphoneOffers,
    cleanCatalogReports,
    collidingPcodes: Object.fromEntries(collidingPcodes.entries()),
    rejectedCollisions,
  };
}

async function checkExistingDbPcodeCollisions(db, smartphoneOffers = [], catalogReports = []) {
  const candidatePcodes = new Set();
  for (const entry of smartphoneOffers) {
    const pcode = String(entry.pcode || entry.refPrice?.danawa_product_code || '').trim();
    if (pcode) candidatePcodes.add(pcode);
  }
  for (const report of catalogReports) {
    if (report && report.matched && report.observation_payload && report.danawa_product_code) {
      candidatePcodes.add(String(report.danawa_product_code).trim());
    }
  }
  if (!candidatePcodes.size) {
    return { cleanSmartphoneOffers: smartphoneOffers, cleanCatalogReports: catalogReports, rejectedDbCollisions: [] };
  }

  const candidateUrls = [...candidatePcodes].map(code => `https://prod.danawa.com/info/?pcode=${code}`);
  const extractPcodeFromUrl = url => String(url || '').match(/[?&]pcode=(\d+)/i)?.[1] || null;

  const dbPhoneModelsByPcode = new Map();
  const [phoneRows] = await db.query(
    `SELECT DISTINCT po.source_url, v.smartphone_id
     FROM price_observations po
     JOIN smartphone_variants v ON v.id = po.variant_id
     WHERE po.source_url IN (:urls)`,
    { replacements: { urls: candidateUrls } }
  );
  for (const row of phoneRows || []) {
    const code = extractPcodeFromUrl(row.source_url);
    if (!code) continue;
    if (!dbPhoneModelsByPcode.has(code)) dbPhoneModelsByPcode.set(code, new Set());
    dbPhoneModelsByPcode.get(code).add(String(row.smartphone_id));
  }

  const dbCatalogModelsByPcode = new Map();
  const [catRows] = await db.query(
    `SELECT DISTINCT cpo.product_url, cpo.model_id, cm.category_code
     FROM catalog_price_observations cpo
     JOIN catalog_models cm ON cm.id = cpo.model_id
     WHERE cpo.status = 'normal' AND cpo.product_url IN (:urls)`,
    { replacements: { urls: candidateUrls } }
  );
  for (const row of catRows || []) {
    const code = extractPcodeFromUrl(row.product_url);
    if (!code) continue;
    if (!dbCatalogModelsByPcode.has(code)) dbCatalogModelsByPcode.set(code, new Set());
    dbCatalogModelsByPcode.get(code).add(`${row.category_code}:${row.model_id}`);
  }

  const cleanSmartphoneOffers = [];
  const rejectedDbCollisions = [];
  for (const entry of smartphoneOffers) {
    const pcode = String(entry.pcode || entry.refPrice?.danawa_product_code || '').trim();
    const mySid = String(entry.variant?.smartphone_id || '');
    const existingPhoneSids = dbPhoneModelsByPcode.get(pcode);
    const existingCatModels = dbCatalogModelsByPcode.get(pcode);
    const hasDifferentPhone = existingPhoneSids && [...existingPhoneSids].some(sid => sid !== mySid);
    const hasCatalogConflict = existingCatModels && existingCatModels.size > 0;
    if (pcode && (hasDifferentPhone || hasCatalogConflict)) {
      rejectedDbCollisions.push({
        scope: 'smartphone',
        model_key: `smartphone:${mySid}`,
        variant_id: String(entry.variant?.variant_id || ''),
        pcode,
        existing_models: [
          ...(existingPhoneSids ? [...existingPhoneSids].map(s => `smartphone:${s}`) : []),
          ...(existingCatModels ? [...existingCatModels] : []),
        ],
        reason: 'DB_CROSS_MODEL_PCODE_COLLISION',
      });
      continue;
    }
    cleanSmartphoneOffers.push(entry);
  }

  const cleanCatalogReports = [];
  for (const report of catalogReports) {
    if (report && report.matched && report.observation_payload) {
      const pcode = String(report.danawa_product_code || '').trim();
      const myKey = `${report.category_code}:${report.model_id}`;
      const existingCatModels = dbCatalogModelsByPcode.get(pcode);
      const existingPhoneSids = dbPhoneModelsByPcode.get(pcode);
      const hasDifferentCat = existingCatModels && [...existingCatModels].some(k => k !== myKey);
      const hasPhoneConflict = existingPhoneSids && existingPhoneSids.size > 0;
      if (pcode && (hasDifferentCat || hasPhoneConflict)) {
        rejectedDbCollisions.push({
          scope: report.category_code,
          model_key: myKey,
          sku_id: String(report.sku_id || ''),
          pcode,
          existing_models: [
            ...(existingPhoneSids ? [...existingPhoneSids].map(s => `smartphone:${s}`) : []),
            ...(existingCatModels ? [...existingCatModels] : []),
          ],
          reason: 'DB_CROSS_MODEL_PCODE_COLLISION',
        });
        cleanCatalogReports.push({
          ...report,
          matched: false,
          ready_for_storage: false,
          price_verification_status: 'blocked_db_cross_model_pcode',
          failure_reason: 'DB_CROSS_MODEL_PCODE_COLLISION',
          observation_payload: null,
        });
        continue;
      }
    }
    cleanCatalogReports.push(report);
  }

  return { cleanSmartphoneOffers, cleanCatalogReports, rejectedDbCollisions };
}

async function acquirePostgresAdvisoryLock(configOverrides = null, clientFactory = null) {
  const clientConfig = buildPgLockClientConfig(configOverrides);
  const client = typeof clientFactory === 'function'
    ? clientFactory(clientConfig)
    : new Client(clientConfig);

  let lockLost = false;
  let lockLostCode = null;
  let released = false;

  client.on('error', err => {
    lockLost = true;
    lockLostCode = err?.code || 'PG_LOCK_CLIENT_ERROR';
  });
  client.on('end', () => {
    if (!released) {
      lockLost = true;
      lockLostCode = 'PG_LOCK_CLIENT_ENDED';
    }
  });

  await client.connect();
  const lockRes = await client.query('SELECT pg_try_advisory_lock($1, $2) AS acquired', [
    ADVISORY_LOCK_KEY_1,
    ADVISORY_LOCK_KEY_2,
  ]);
  const acquired = Boolean(lockRes.rows?.[0]?.acquired);
  if (!acquired) {
    released = true;
    await client.end().catch(() => {});
    throw Object.assign(
      new Error('Another Danawa price refresh run currently holds the PostgreSQL advisory lock'),
      { code: 'ADVISORY_LOCK_BUSY' }
    );
  }

  return {
    acquired: true,
    async assertAlive() {
      if (lockLost) {
        throw Object.assign(
          new Error(`PostgreSQL advisory lock lost (${lockLostCode || 'DISCONNECTED'})`),
          { code: 'ADVISORY_LOCK_LOST' }
        );
      }
      try {
        const check = await client.query(
          `SELECT EXISTS (
             SELECT 1 FROM pg_locks
             WHERE locktype = 'advisory'
               AND pid = pg_backend_pid()
               AND classid = $1
               AND objid = $2
               AND granted = TRUE
           ) AS held`,
          [ADVISORY_LOCK_KEY_1, ADVISORY_LOCK_KEY_2]
        );
        if (!check?.rows?.[0]?.held) {
          lockLost = true;
          lockLostCode = 'LOCK_NOT_HELD';
          throw Object.assign(
            new Error('PostgreSQL advisory lock is no longer held by lock session'),
            { code: 'ADVISORY_LOCK_LOST' }
          );
        }
      } catch (err) {
        if (err && err.code === 'ADVISORY_LOCK_LOST') throw err;
        lockLost = true;
        lockLostCode = err?.code || 'LOCK_CHECK_FAILED';
        throw Object.assign(
          new Error(`PostgreSQL advisory lock verification failed (${lockLostCode})`),
          { code: 'ADVISORY_LOCK_LOST' }
        );
      }
    },
    async release() {
      if (released) return;
      released = true;
      try {
        if (!lockLost) {
          await client.query('SELECT pg_advisory_unlock($1, $2)', [
            ADVISORY_LOCK_KEY_1,
            ADVISORY_LOCK_KEY_2,
          ]);
        }
      } catch {
        // Connection already closed; PostgreSQL releases session lock automatically
      } finally {
        await client.end().catch(() => {});
      }
    },
  };
}

function rotateArray(items = [], seed = 0) {
  if (!Array.isArray(items) || items.length <= 1) return [...(items || [])];
  const offset = ((Number(seed) || 0) % items.length + items.length) % items.length;
  if (offset === 0) return [...items];
  return [...items.slice(offset), ...items.slice(0, offset)];
}

function resolvePersistReserveSec(maxRuntimeSec, overrideSec = null) {
  const computed = overrideSec != null
    ? Number(overrideSec)
    : Math.min(120, Math.max(2, Math.floor(maxRuntimeSec * 0.2)));
  return Math.min(Math.max(1, computed), Math.max(1, maxRuntimeSec - 1));
}

function interleaveCategoryQueues(queuesByCategory = {}) {
  const orderedCategories = Object.keys(queuesByCategory).filter(c => Array.isArray(queuesByCategory[c]) && queuesByCategory[c].length > 0);
  const interleaved = [];
  let idx = 0;
  while (true) {
    let pushed = false;
    for (const cat of orderedCategories) {
      if (idx < queuesByCategory[cat].length) {
        interleaved.push(queuesByCategory[cat][idx]);
        pushed = true;
      }
    }
    if (!pushed) break;
    idx += 1;
  }
  return interleaved;
}

function createEmptyRotationState() {
  return {
    version: 1,
    cycleNumber: 1,
    updatedAt: null,
    groups: {},
  };
}

function loadRotationState(stateFilePath) {
  if (!stateFilePath) return createEmptyRotationState();
  try {
    if (!fs.existsSync(stateFilePath)) return createEmptyRotationState();
    const raw = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
    if (!raw || typeof raw !== 'object') return createEmptyRotationState();
    const cycleNumber = Number.isInteger(raw.cycleNumber) && raw.cycleNumber >= 1 ? raw.cycleNumber : 1;
    const groups = raw.groups && typeof raw.groups === 'object' && !Array.isArray(raw.groups) ? { ...raw.groups } : {};
    return {
      version: 1,
      cycleNumber,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
      groups,
    };
  } catch {
    return createEmptyRotationState();
  }
}

function saveRotationState(stateFilePath, stateData) {
  if (!stateFilePath || !stateData) return false;
  fs.mkdirSync(path.dirname(stateFilePath), { recursive: true });
  const payload = {
    version: 1,
    cycleNumber: Number.isInteger(stateData.cycleNumber) && stateData.cycleNumber >= 1 ? stateData.cycleNumber : 1,
    updatedAt: new Date().toISOString(),
    groups: stateData.groups || {},
  };
  const tmpPath = `${stateFilePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, stateFilePath);
  return true;
}

function buildTargetStateKey(target) {
  if (!target) return '';
  if (target.type === 'smartphone') {
    return `smartphone:${target.group?.groupKey || ''}`;
  }
  return `catalog:${target.category || 'unknown'}:${target.hwKey || ''}`;
}

function prioritizeTargetsWithState(queuesByCategory = {}, rotationState = null, rotationSeed = 0) {
  const categories = Object.keys(queuesByCategory).filter(c => Array.isArray(queuesByCategory[c]) && queuesByCategory[c].length > 0);
  if (!rotationState || typeof rotationState !== 'object' || !rotationState.groups) {
    const rotated = {};
    for (const cat of categories) {
      rotated[cat] = rotateArray(queuesByCategory[cat], rotationSeed);
    }
    return {
      scheduledTargets: interleaveCategoryQueues(rotated),
      cycleNumber: 1,
      cycleAdvanced: false,
      unprocessedInCycleBeforeRun: categories.reduce((sum, c) => sum + queuesByCategory[c].length, 0),
    };
  }

  const groupsMap = rotationState.groups;
  let activeCycle = Number.isInteger(rotationState.cycleNumber) && rotationState.cycleNumber >= 1
    ? rotationState.cycleNumber
    : 1;

  const allKeys = [];
  for (const cat of categories) {
    for (const target of queuesByCategory[cat]) {
      allKeys.push(buildTargetStateKey(target));
    }
  }

  let cycleAdvanced = false;
  if (allKeys.length > 0) {
    const hasUnprocessed = allKeys.some(key => {
      const entry = groupsMap[key];
      return !entry || Number(entry.cycleNumber || 0) < activeCycle;
    });
    const hasRetryable = allKeys.some(key => {
      const entry = groupsMap[key];
      return entry && Number(entry.cycleNumber || 0) === activeCycle && entry.status !== 'completed';
    });
    if (!hasUnprocessed && !hasRetryable) {
      activeCycle += 1;
      cycleAdvanced = true;
    }
  }

  const byAttemptTimeAsc = (a, b) => {
    const ta = Date.parse(groupsMap[buildTargetStateKey(a)]?.lastAttemptedAt || '') || 0;
    const tb = Date.parse(groupsMap[buildTargetStateKey(b)]?.lastAttemptedAt || '') || 0;
    if (ta !== tb) return ta - tb;
    return buildTargetStateKey(a).localeCompare(buildTargetStateKey(b));
  };

  let unprocessedInCycleBeforeRun = 0;
  const orderedByCategory = {};
  for (const cat of categories) {
    const unprocessed = [];
    const interrupted = [];
    const retryable = [];
    const completed = [];

    for (const target of queuesByCategory[cat]) {
      const entry = groupsMap[buildTargetStateKey(target)];
      if (!entry || Number(entry.cycleNumber || 0) < activeCycle) {
        unprocessed.push(target);
      } else if (entry.status === 'interrupted') {
        interrupted.push(target);
      } else if (entry.status === 'completed') {
        completed.push(target);
      } else {
        retryable.push(target);
      }
    }

    unprocessedInCycleBeforeRun += unprocessed.length;
    interrupted.sort(byAttemptTimeAsc);
    retryable.sort(byAttemptTimeAsc);
    completed.sort(byAttemptTimeAsc);

    // Priority: 1) unprocessed in current cycle (DB stale-first) -> 2) interrupted -> 3) failed/held/unmatched -> 4) already completed
    orderedByCategory[cat] = [...unprocessed, ...interrupted, ...retryable, ...completed];
  }

  return {
    scheduledTargets: interleaveCategoryQueues(orderedByCategory),
    cycleNumber: activeCycle,
    cycleAdvanced,
    unprocessedInCycleBeforeRun,
  };
}

async function loadCatalogHardwareGroupsOrdered(db, selectedCatalogCats) {
  const queuesByCategory = {};
  const byCategorySummary = {};
  if (!selectedCatalogCats.length) return { queuesByCategory, byCategorySummary };

  const latestObsBySku = new Map();
  const [obsRows] = await db.query(
    `SELECT sku_id, MAX(observed_at) AS last_observed_at
     FROM catalog_price_observations
     WHERE status = 'normal' AND sku_id IS NOT NULL
     GROUP BY sku_id`
  );
  for (const r of obsRows || []) {
    const ms = r.last_observed_at ? Date.parse(r.last_observed_at) : null;
    if (Number.isFinite(ms)) latestObsBySku.set(String(r.sku_id), ms);
  }

  for (const cat of selectedCatalogCats) {
    const skus = await catalogSync.loadCatalogSkusForDanawaSync(db, { category: cat });
    const hwGroups = new Map();
    for (const sku of skus) {
      const key = catalogSync.buildHardwareConfigKey(sku);
      if (!hwGroups.has(key)) hwGroups.set(key, []);
      hwGroups.get(key).push(sku);
    }

    const groupList = [...hwGroups.entries()].map(([hwKey, groupSkus]) => {
      let oldestMs = null;
      for (const s of groupSkus) {
        const ms = latestObsBySku.get(String(s.sku_id)) ?? null;
        if (ms == null) {
          oldestMs = null;
          break;
        }
        if (oldestMs == null || ms < oldestMs) oldestMs = ms;
      }
      return {
        type: 'catalog',
        category: cat,
        hwKey,
        groupSkus,
        last_observed_at: oldestMs,
      };
    });

    // Stale-first (NULLS FIRST -> oldest observed_at first -> deterministic hwKey)
    groupList.sort((a, b) => {
      if (a.last_observed_at == null && b.last_observed_at != null) return -1;
      if (a.last_observed_at != null && b.last_observed_at == null) return 1;
      if (a.last_observed_at != null && b.last_observed_at != null && a.last_observed_at !== b.last_observed_at) {
        return a.last_observed_at - b.last_observed_at;
      }
      return a.hwKey.localeCompare(b.hwKey);
    });

    queuesByCategory[cat] = groupList;
    byCategorySummary[cat] = {
      totalSkus: skus.length,
      totalHardwareGroups: groupList.length,
      processedGroups: 0,
      interruptedGroups: 0,
      unprocessedGroups: groupList.length,
      matchedSkus: 0,
      heldPremiumSkus: 0,
      unverifiedLaunchCeilingSkus: 0,
      unmatchedSkus: 0,
    };
  }

  return { queuesByCategory, byCategorySummary };
}

function resolveCatalogKnownLaunchKrw(sku) {
  const mpnKey = String(sku?.manufacturer_part_number || '').trim().toUpperCase();
  if (mpnKey && catalogSync.KNOWN_OFFICIAL_LAUNCH_PRICES_KRW[mpnKey]) {
    return catalogSync.KNOWN_OFFICIAL_LAUNCH_PRICES_KRW[mpnKey];
  }
  const mnKey = String(sku?.model_number || '').trim().toUpperCase();
  if (mnKey && catalogSync.KNOWN_OFFICIAL_LAUNCH_PRICES_KRW[mnKey]) {
    return catalogSync.KNOWN_OFFICIAL_LAUNCH_PRICES_KRW[mnKey];
  }
  return null;
}

async function buildUnifiedPlan(db, opts) {
  const includeSmartphone = opts.categories.includes('smartphone');
  const selectedCatalogCats = opts.categories.filter(c => CATALOG_CATEGORIES.includes(c));

  const smartphonePlan = includeSmartphone
    ? loadSmartphoneRefreshGroups(db).then(({ allGroups, existingFreshGroupKeys }) => {
        const targetGroups = opts.includeFresh
          ? allGroups
          : allGroups.filter(g => !existingFreshGroupKeys.has(g.groupKey));
        return {
          totalGroups: allGroups.length,
          existingFreshGroups: existingFreshGroupKeys.size,
          targetGroupsCount: targetGroups.length,
          estimatedMaxQueries: targetGroups.length * opts.maxQueriesPerGroup,
        };
      })
    : Promise.resolve(null);

  const catalogPlan = selectedCatalogCats.length
    ? (async () => {
        const byCategory = {};
        let totalSkus = 0;
        let totalHardwareGroups = 0;
        for (const cat of selectedCatalogCats) {
          const skus = await catalogSync.loadCatalogSkusForDanawaSync(db, { category: cat });
          const hwGroups = new Set(skus.map(s => catalogSync.buildHardwareConfigKey(s)));
          byCategory[cat] = { skus: skus.length, hardwareGroups: hwGroups.size };
          totalSkus += skus.length;
          totalHardwareGroups += hwGroups.size;
        }
        return {
          totalSkus,
          totalHardwareGroups,
          estimatedMaxQueries: totalHardwareGroups * opts.maxQueriesPerGroup,
          byCategory,
        };
      })()
    : Promise.resolve(null);

  const [sp, cat] = await Promise.all([smartphonePlan, catalogPlan]);
  const estimatedRawQueries = (sp?.estimatedMaxQueries || 0) + (cat?.estimatedMaxQueries || 0);

  return {
    mode: 'plan',
    status: 'success',
    executedLiveRequest: false,
    dbWritesAttempted: 0,
    categories: opts.categories,
    scheduling: 'round_robin_stale_first',
    limits: {
      maxQueriesPerGroup: opts.maxQueriesPerGroup,
      maxRequests: opts.maxRequests,
      maxRuntimeSec: opts.maxRuntimeSec,
      sleepMs: opts.sleepMs,
      dedupeWindowMinutes: opts.dedupeWindowMinutes,
    },
    smartphone: sp,
    catalog: cat,
    estimatedRawQueries,
    cappedMaxRequests: Math.min(estimatedRawQueries, opts.maxRequests),
  };
}

function createBoundedSearchRunner({ searchFn, maxRequests, maxRuntimeMs, sleepMs, startedAtMs, sleepFn = sleep }) {
  const queryCache = new Map();
  let httpAttempts = 0;
  let cacheHits = 0;
  let sleepIntervalsApplied = 0;
  let activeRequests = 0;
  let maxConcurrentObserved = 0;
  let externalBlocked = false;
  let blockReason = null;
  let stopReason = null;
  let inFlightChain = Promise.resolve();

  const canContinue = () => {
    if (externalBlocked) return false;
    if (httpAttempts >= maxRequests) {
      stopReason = 'MAX_REQUESTS_REACHED';
      return false;
    }
    if (Date.now() - startedAtMs >= maxRuntimeMs) {
      stopReason = 'MAX_RUNTIME_REACHED';
      return false;
    }
    return true;
  };

  const executeSingleFlight = async (normalized, limit, cacheKey) => {
    if (queryCache.has(cacheKey)) {
      cacheHits += 1;
      return queryCache.get(cacheKey);
    }
    if (!canContinue()) {
      return { skipped: true, reason: externalBlocked ? blockReason : stopReason, items: [], observedAt: new Date() };
    }

    if (httpAttempts > 0 && sleepMs > 0) {
      sleepIntervalsApplied += 1;
      await sleepFn(sleepMs);
      if (!canContinue()) {
        return { skipped: true, reason: externalBlocked ? blockReason : stopReason, items: [], observedAt: new Date() };
      }
    }

    httpAttempts += 1;
    activeRequests += 1;
    if (activeRequests > maxConcurrentObserved) {
      maxConcurrentObserved = activeRequests;
    }
    try {
      const raw = await searchFn({ query: normalized, page: 1, limit });
      const observedAt = new Date();
      const items = phoneAdapter.parseCliSearchPayload(raw);
      const result = { skipped: false, items, observedAt };
      queryCache.set(cacheKey, result);
      return result;
    } catch (err) {
      if (isExternalBlockError(err)) {
        externalBlocked = true;
        const httpStatus = extractUpstreamHttpStatus(err);
        blockReason = `EXTERNAL_BLOCKED:${httpStatus || err.upstreamResult?.errorCode || err.code || 'BLOCKED'}`;
        stopReason = blockReason;
      }
      throw err;
    } finally {
      activeRequests -= 1;
    }
  };

  return {
    getStats() {
      return {
        requestsUsed: httpAttempts,
        httpAttempts,
        cacheHits,
        uniqueQueriesCached: queryCache.size,
        maxConcurrentObserved,
        sleepMs,
        sleepIntervalsApplied,
        externalBlocked,
        blockReason,
        stopReason,
      };
    },
    canContinue,
    search(query, limit = 10) {
      const normalized = String(query || '').replace(/\s+/g, ' ').trim();
      const cacheKey = `${normalized}\u0000${limit}`;
      // Fast-path cache hit does not wait or consume HTTP request budget
      if (queryCache.has(cacheKey)) {
        cacheHits += 1;
        return Promise.resolve(queryCache.get(cacheKey));
      }
      // Enforce strict single-flight serialization (max 1 concurrent HTTP request)
      const task = inFlightChain.then(() => executeSingleFlight(normalized, limit, cacheKey));
      inFlightChain = task.catch(() => {});
      return task;
    },
  };
}

async function processSmartphoneTarget(g, opts, runner, state) {
  const queries = buildSmartphoneSearchQueries(g, opts.maxQueriesPerGroup);
  const targetVariant = {
    variant_id: String(g.rep_variant_id),
    smartphone_id: String(g.smartphone_id),
    brand: g.brand,
    model_name: g.model_name,
    domestic_model_number: g.domestic_model_number,
    storage_gb: Number(g.storage_gb),
    ram_gb: g.resolved_ram_gb != null ? Number(g.resolved_ram_gb) : null,
    color: g.rep_color || '블랙',
    launch_price_krw: g.launch_price_krw != null ? Number(g.launch_price_krw) : null,
    require_explicit_ram: Boolean(g.require_explicit_ram),
  };

  let matchedCommonOffer = null;
  let matchedObservedAt = null;
  let interruptedMidQuery = false;
  let sawSearchError = false;
  let lastReason = 'NO_SEARCH_RESULTS';

  for (let qi = 0; qi < queries.length; qi += 1) {
    const q = queries[qi];
    if (!runner.canContinue()) {
      interruptedMidQuery = true;
      lastReason = runner.getStats().stopReason || 'BUDGET_STOPPED';
      break;
    }
    try {
      const res = await runner.search(q, 10);
      if (res.skipped) {
        interruptedMidQuery = true;
        lastReason = res.reason || 'BUDGET_STOPPED';
        break;
      }
      if (!res.items.length) {
        lastReason = 'NO_SEARCH_RESULTS';
        continue;
      }
      // Color-agnostic smartphone policy: exclude color from matching, accept specific-color domestic
      // unlocked same-config listings as capacity_common reference prices, and record originalListingColor + link.
      const evalRes = phoneMatcher.evaluateVariantCandidates(res.items, targetVariant, {
        requireDomesticModelNumber: false,
        allowSpecificColorAsCommon: true,
        forceCapacityCommon: true,
      });
      if (evalRes.matched.length > 0) {
        const commonMatches = evalRes.matched.filter(m => m.matchDetails?.colorScope === 'capacity_common');
        if (commonMatches.length > 0) {
          commonMatches.sort((a, b) => Number(a.item.minPrice) - Number(b.item.minPrice));
          matchedCommonOffer = commonMatches[0];
          matchedObservedAt = res.observedAt;
          break;
        }
      }
      lastReason = evalRes.rejected[0]?.reasons?.[0] || 'NO_MATCH';
    } catch (err) {
      sawSearchError = true;
      lastReason = isExternalBlockError(err) ? 'EXTERNAL_BLOCKED' : `ERROR:${err.code || 'SEARCH_FAILED'}`;
      if (isExternalBlockError(err)) {
        interruptedMidQuery = true;
        break;
      }
    }
  }

  if (matchedCommonOffer) {
    const refPrice = phoneSync.buildDanawaReferencePrice(matchedCommonOffer, targetVariant, {
      now: matchedObservedAt,
      ttlHours: 24,
      isMock: false,
    });
    if (refPrice && Number(refPrice.amount_krw) > 0 && refPrice.color_scope === 'capacity_common') {
      state.smartphoneOffers.push({
        refPrice,
        variant: targetVariant,
        pcode: matchedCommonOffer.item?.productCode || refPrice.danawa_product_code,
        productName: matchedCommonOffer.item?.productName || null,
        danawaProductUrl: refPrice.danawa_product_url || matchedCommonOffer.item?.danawaProductUrl || null,
        originalListingColor: matchedCommonOffer.matchDetails?.originalListingColor || refPrice.original_listing_color || null,
        launch_price_checked: targetVariant.launch_price_krw != null,
      });
      return { status: 'completed', reason: 'OK' };
    }
    state.smartphoneUnmatched.push({ group: g.groupKey, reason: 'REF_PRICE_BUILD_FAILED' });
    return { status: 'unmatched', reason: 'REF_PRICE_BUILD_FAILED' };
  }

  if (interruptedMidQuery) {
    state.smartphoneUnmatched.push({ group: g.groupKey, reason: lastReason });
    return { status: 'interrupted', reason: lastReason };
  }
  state.smartphoneUnmatched.push({ group: g.groupKey, reason: lastReason });
  return { status: sawSearchError ? 'failed' : 'unmatched', reason: lastReason };
}

async function processCatalogTarget(target, opts, runner, state) {
  const { category: cat, groupSkus } = target;
  const repSku = groupSkus[0];
  const queries = catalogSync.buildCatalogSkuQueries(repSku).slice(0, opts.maxQueriesPerGroup);
  const allowedGroupCodes = [...new Set(
    groupSkus.flatMap(s => [s.model_number, s.manufacturer_part_number, s.sku_code]).filter(Boolean)
  )];
  const groupItems = [];
  let latestObservedAt = new Date();
  let lastErrorCode = null;
  let interruptedMidQuery = false;

  for (let qi = 0; qi < queries.length; qi += 1) {
    const q = queries[qi];
    if (!runner.canContinue()) {
      interruptedMidQuery = true;
      break;
    }
    try {
      const res = await runner.search(q, 10);
      if (res.skipped) {
        interruptedMidQuery = true;
        break;
      }
      latestObservedAt = res.observedAt;
      for (const item of res.items) {
        groupItems.push({ item, query: q, observedAt: res.observedAt });
      }
      if (groupItems.length >= 10) break;
    } catch (err) {
      lastErrorCode = err?.code || 'SEARCH_FAILED';
      if (isExternalBlockError(err)) {
        interruptedMidQuery = true;
        break;
      }
    }
  }

  let anyMatched = false;
  let anyHeld = false;
  let lastRejectReason = null;

  for (const sku of groupSkus) {
    const knownLaunchKrw = resolveCatalogKnownLaunchKrw(sku);
    const matched = [];
    for (const entry of groupItems) {
      const m = catalogSync.matchDanawaItemToCatalogSku(entry.item, sku, {
        requireExplicitColor: false,
        knownLaunchKrw,
        allowedGroupCodes,
        matchedQuery: entry.query,
      });
      if (m.matched) {
        matched.push({ ...m, matchedQuery: entry.query, observedAt: entry.observedAt });
      } else if (!lastRejectReason && m.reasons?.[0]) {
        lastRejectReason = m.reasons[0];
      }
    }
    matched.sort((a, b) => Number(a.item.minPrice) - Number(b.item.minPrice));
    const best = matched[0] || null;
    if (best) {
      const amountKrw = Number(best.item.minPrice);
      const isAbnormalPremium = Boolean(knownLaunchKrw && amountKrw > knownLaunchKrw * catalogSync.MAX_LAUNCH_PRICE_RATIO);
      const observedIso = (best.observedAt || latestObservedAt).toISOString();

      if (isAbnormalPremium) {
        anyHeld = true;
        state.catalogByCategory[cat].heldPremiumSkus += 1;
        state.catalogReports.push({
          sku_id: String(sku.sku_id),
          model_id: String(sku.model_id),
          category_code: cat,
          brand: sku.brand,
          model_name: sku.model_name,
          model_number: sku.model_number,
          matched: true,
          ready_for_storage: false,
          price_verification_status: 'hold_abnormal_premium',
          hold_reason: `ABNORMAL_PREMIUM:launch=${knownLaunchKrw},observed=${amountKrw}`,
          danawa_product_code: best.item.productCode,
          amount_krw: amountKrw,
          observed_at: observedIso,
          observation_payload: null,
        });
        continue;
      }

      anyMatched = true;
      const isSharedColor = groupSkus.length > 1;
      const sellerName = isSharedColor
        ? catalogSync.DANAWA_SHARED_COLOR_SELLER_NAME
        : catalogSync.DANAWA_REFERENCE_SELLER_NAME;
      const verificationStatus = knownLaunchKrw
        ? 'verified_reference'
        : 'reference_unverified_launch_ceiling';
      if (!knownLaunchKrw) state.catalogByCategory[cat].unverifiedLaunchCeilingSkus += 1;
      state.catalogByCategory[cat].matchedSkus += 1;
      state.catalogReports.push({
        sku_id: String(sku.sku_id),
        model_id: String(sku.model_id),
        category_code: cat,
        brand: sku.brand,
        model_name: sku.model_name,
        model_number: sku.model_number,
        matched: true,
        ready_for_storage: true,
        price_verification_status: verificationStatus,
        launch_price_checked: knownLaunchKrw != null,
        danawa_product_code: best.item.productCode,
        danawa_product_name: best.item.productName,
        danawa_product_url: best.item.danawaProductUrl,
        amount_krw: amountKrw,
        observed_at: observedIso,
        observation_payload: {
          model_id: String(sku.model_id),
          sku_id: String(sku.sku_id),
          seller_name: sellerName,
          amount_minor: amountKrw,
          currency: 'KRW',
          product_url: best.item.danawaProductUrl,
          observed_at: observedIso,
          checked_at: observedIso,
          status: 'normal',
        },
      });
    } else {
      state.catalogByCategory[cat].unmatchedSkus += 1;
      state.catalogReports.push({
        sku_id: String(sku.sku_id),
        model_id: String(sku.model_id),
        category_code: cat,
        brand: sku.brand,
        model_name: sku.model_name,
        model_number: sku.model_number,
        matched: false,
        ready_for_storage: false,
        failure_reason: lastErrorCode ? `ERROR:${lastErrorCode}` : (lastRejectReason || 'NO_MATCH'),
        observation_payload: null,
      });
    }
  }

  if (anyMatched) return { status: 'completed', reason: 'OK' };
  if (interruptedMidQuery) return { status: 'interrupted', reason: runner.getStats().stopReason || 'BUDGET_STOPPED' };
  if (anyHeld) return { status: 'held', reason: 'ABNORMAL_PREMIUM' };
  if (lastErrorCode) return { status: 'failed', reason: `ERROR:${lastErrorCode}` };
  return { status: 'unmatched', reason: lastRejectReason || 'NO_MATCH' };
}

function formatActionsSummaryMarkdown(result) {
  const lines = [
    `## Danawa Price Refresh Summary (\`${result.mode}\`)`,
    '',
    `- **Status**: \`${result.status}\``,
    `- **Evaluated At**: \`${result.evaluatedAt}\``,
    `- **Categories**: ${result.categories.map(c => `\`${c}\``).join(', ')}`,
  ];
  if (result.autoRefreshGate) {
    lines.push(
      `- **Auto-Refresh Gate (\`${result.autoRefreshGate.envVar}\`)**: scheduled=${result.autoRefreshGate.isScheduled}, enabled=${result.autoRefreshGate.enabled} (\`${result.autoRefreshGate.reason}\`)`
    );
  }
  lines.push(
    `- **External HTTP Attempts**: ${result.searchStats ? `${result.searchStats.httpAttempts ?? result.searchStats.requestsUsed} (cache hits: ${result.searchStats.cacheHits ?? 0}, unique cached: ${result.searchStats.uniqueQueriesCached}, sleep: ${result.searchStats.sleepMs ?? 0}ms, max concurrency: ${result.searchStats.maxConcurrentObserved ?? 0})` : '0 (plan only)'}`
  );
  if (result.progress) {
    lines.push(`- **Targets Processed**: ${result.progress.processedTargets} / ${result.progress.totalTargets} (unprocessed: ${result.progress.unprocessedTargets})`);
  }
  if (result.rotationState?.enabled) {
    const c = result.rotationState.countsByStatus || {};
    lines.push(
      `- **Rotation Cycle**: #${result.rotationState.cycleNumber} (tracked: ${result.rotationState.totalTrackedGroups}, completed: ${c.completed || 0}, held: ${c.held || 0}, unmatched: ${c.unmatched || 0}, failed: ${c.failed || 0}, interrupted: ${c.interrupted || 0})`
    );
  }
  if (result.searchStats?.externalBlocked) {
    lines.push(`- **External Block Detected**: \`${result.searchStats.blockReason}\` (subsequent searches halted)`);
  }
  if (result.crossModelCollisions && result.crossModelCollisions.length > 0) {
    lines.push(`- **Cross-Model pcode Collisions Blocked**: ${result.crossModelCollisions.length}`);
  }
  if (result.persistence && (result.persistence.smartphone || result.persistence.catalog)) {
    lines.push('');
    lines.push('| Scope | Applied | Inserted | Skipped Duplicates | Failures |');
    lines.push('|---|---|---:|---:|---:|');
    const sp = result.persistence.smartphone;
    const cat = result.persistence.catalog;
    if (sp) {
      lines.push(`| smartphone | ${sp.applied} | ${sp.insertedCount || 0} | ${sp.skippedDuplicatesCount || 0} | ${(sp.failures || []).length} |`);
    }
    if (cat) {
      lines.push(`| catalog (5 categories) | ${cat.applied} | ${cat.insertedCount || 0} | ${cat.skippedDuplicatesCount || 0} | ${(cat.failures || []).length} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function writeStepSummaryIfAvailable(result, env = process.env) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, formatActionsSummaryMarkdown(result), 'utf8');
}

async function runDanawaPriceRefresh(opts, deps = {}) {
  const startedAtMs = Date.now();
  const env = deps.env || process.env;
  const persistReserveSec = resolvePersistReserveSec(opts.maxRuntimeSec, opts.persistReserveSec);
  const searchRuntimeSec = Math.max(1, opts.maxRuntimeSec - persistReserveSec);
  const totalDeadlineMs = startedAtMs + opts.maxRuntimeSec * 1000;
  const rotationSeed = opts.rotationSeed != null
    ? opts.rotationSeed
    : Math.floor(startedAtMs / (12 * 60 * 60 * 1000));
  const evaluatedAt = new Date(startedAtMs).toISOString();

  // Enforce PRICE_AUTO_REFRESH_ENABLED gate BEFORE opening DB connections or executing any requests
  const autoRefreshGate = evaluateAutoRefreshGate({
    eventName: env.GITHUB_EVENT_NAME,
    enabledValue: env[PRICE_AUTO_REFRESH_ENV_VAR],
    scheduled: Boolean(opts.scheduled),
  });
  if (!autoRefreshGate.shouldExecute) {
    return {
      mode: opts.mode,
      status: 'skipped_auto_refresh_disabled',
      skipped: true,
      skipReason: autoRefreshGate.reason,
      autoRefreshGate,
      executedLiveRequest: false,
      dbWritesAttempted: 0,
      evaluatedAt,
      categories: opts.categories,
      searchStats: {
        requestsUsed: 0,
        httpAttempts: 0,
        cacheHits: 0,
        uniqueQueriesCached: 0,
        maxConcurrentObserved: 0,
        sleepMs: opts.sleepMs,
        sleepIntervalsApplied: 0,
        externalBlocked: false,
        blockReason: null,
        stopReason: autoRefreshGate.reason,
      },
      persistence: {
        smartphone: null,
        catalog: null,
      },
    };
  }

  const db = deps.db || await connection.connect();

  if (opts.mode === 'plan') {
    const plan = await buildUnifiedPlan(db, opts);
    return { ...plan, autoRefreshGate, evaluatedAt, persistReserveSec, searchRuntimeSec };
  }

  applySafeDanawaEnv();

  let lockHandle = null;
  if (opts.mode === 'apply') {
    const currentDbSql = db.getDialect?.() === 'postgres' ? 'SELECT current_database() AS name' : 'SELECT DATABASE() AS name';
    const [[actual]] = await db.query(currentDbSql);
    if (!actual || actual.name !== opts.targetDb) {
      throw Object.assign(
        new Error(`Target DB mismatch: expected=${opts.targetDb}`),
        { code: 'TARGET_DB_MISMATCH' }
      );
    }
    const acquireLock = deps.acquireLock || acquirePostgresAdvisoryLock;
    lockHandle = await acquireLock();
  }

  try {
    let searchFn = deps.searchFn;
    if (!searchFn) {
      const transport = phoneAdapter.createDanawaCliTransport({ timeoutMs: 15000, page: 1, limit: 10 });
      searchFn = ({ query, page, limit }) => transport({ query, page, limit });
    }

    // P2-②: Search stage uses (maxRuntimeSec - persistReserveSec) so persistence always has reserved time
    const runner = createBoundedSearchRunner({
      searchFn,
      maxRequests: opts.maxRequests,
      maxRuntimeMs: searchRuntimeSec * 1000,
      sleepMs: opts.sleepMs,
      startedAtMs,
      sleepFn: deps.sleepFn || sleep,
    });

    const includeSmartphone = opts.categories.includes('smartphone');
    const selectedCatalogCats = opts.categories.filter(c => CATALOG_CATEGORIES.includes(c));
    const usePersistentRotation = Boolean(opts.stateFile || deps.rotationState);
    const rotationState = usePersistentRotation
      ? (deps.rotationState || loadRotationState(opts.stateFile))
      : null;

    const queuesByCategory = {};
    let smartphoneMeta = null;
    if (includeSmartphone) {
      const { allGroups, existingFreshGroupKeys } = await loadSmartphoneRefreshGroups(db);
      const sortedGroups = (opts.includeFresh
        ? allGroups
        : allGroups.filter(g => !existingFreshGroupKeys.has(g.groupKey))
      ).sort((a, b) => {
        if (a.last_observed_at == null && b.last_observed_at != null) return -1;
        if (a.last_observed_at != null && b.last_observed_at == null) return 1;
        if (a.last_observed_at != null && b.last_observed_at != null && a.last_observed_at !== b.last_observed_at) {
          return a.last_observed_at - b.last_observed_at;
        }
        return a.groupKey.localeCompare(b.groupKey);
      });
      queuesByCategory.smartphone = sortedGroups.map(g => ({ type: 'smartphone', category: 'smartphone', group: g }));
      smartphoneMeta = {
        totalGroups: allGroups.length,
        existingFreshGroups: existingFreshGroupKeys.size,
        targetGroups: sortedGroups.length,
        processedGroups: 0,
        interruptedGroups: 0,
        unprocessedGroups: sortedGroups.length,
      };
    }

    const { queuesByCategory: catQueues, byCategorySummary } = await loadCatalogHardwareGroupsOrdered(db, selectedCatalogCats);
    for (const [cat, q] of Object.entries(catQueues)) {
      queuesByCategory[cat] = q;
    }

    // Prioritize unprocessed groups in current cycle when persistent rotation state is active;
    // otherwise fall back to deterministic stale-first + rotationSeed interleaving.
    const schedulePlan = prioritizeTargetsWithState(queuesByCategory, rotationState, rotationSeed);
    const scheduledTargets = schedulePlan.scheduledTargets;
    if (rotationState) {
      rotationState.cycleNumber = schedulePlan.cycleNumber;
    }

    const state = {
      smartphoneOffers: [],
      smartphoneUnmatched: [],
      smartphoneHeldExactColor: 0,
      catalogByCategory: byCategorySummary,
      catalogReports: [],
    };

    let completedTargets = 0;
    let interruptedTargets = 0;
    let heldTargets = 0;
    let failedTargets = 0;
    let startedTargets = 0;

    for (const target of scheduledTargets) {
      if (!runner.canContinue()) break;
      startedTargets += 1;
      const targetOutcome = target.type === 'smartphone'
        ? await processSmartphoneTarget(target.group, opts, runner, state)
        : await processCatalogTarget(target, opts, runner, state);

      if (rotationState) {
        const key = buildTargetStateKey(target);
        const prev = rotationState.groups[key] || {};
        const nowIso = new Date().toISOString();
        const isCompleted = targetOutcome.status === 'completed';
        const isInterrupted = targetOutcome.status === 'interrupted';
        rotationState.groups[key] = {
          category: target.category,
          type: target.type,
          status: targetOutcome.status,
          cycleNumber: rotationState.cycleNumber,
          lastAttemptedAt: nowIso,
          lastSucceededAt: isCompleted ? nowIso : (prev.lastSucceededAt || null),
          lastReason: targetOutcome.reason || null,
          consecutiveFailures: isCompleted
            ? 0
            : (isInterrupted ? (prev.consecutiveFailures || 0) : (prev.consecutiveFailures || 0) + 1),
        };
      }

      if (targetOutcome.status === 'interrupted') {
        interruptedTargets += 1;
        if (target.type === 'smartphone') {
          smartphoneMeta.interruptedGroups += 1;
          smartphoneMeta.unprocessedGroups -= 1;
        } else {
          state.catalogByCategory[target.category].interruptedGroups += 1;
          state.catalogByCategory[target.category].unprocessedGroups -= 1;
        }
      } else {
        if (targetOutcome.status === 'held') heldTargets += 1;
        if (targetOutcome.status === 'failed') failedTargets += 1;
        completedTargets += 1;
        if (target.type === 'smartphone') {
          smartphoneMeta.processedGroups += 1;
          smartphoneMeta.unprocessedGroups -= 1;
        } else {
          state.catalogByCategory[target.category].processedGroups += 1;
          state.catalogByCategory[target.category].unprocessedGroups -= 1;
        }
      }
    }

    let rotationStateSummary = null;
    if (rotationState) {
      const countsByStatus = { completed: 0, held: 0, unmatched: 0, interrupted: 0, failed: 0 };
      for (const entry of Object.values(rotationState.groups)) {
        if (entry && countsByStatus[entry.status] != null) {
          countsByStatus[entry.status] += 1;
        }
      }
      const unprocessedInCycleAfterRun = scheduledTargets.filter(target => {
        const entry = rotationState.groups[buildTargetStateKey(target)];
        return !entry || Number(entry.cycleNumber || 0) < rotationState.cycleNumber;
      }).length;
      if (opts.stateFile && deps.persistState !== false) {
        saveRotationState(opts.stateFile, rotationState);
      }
      rotationStateSummary = {
        enabled: true,
        stateFile: opts.stateFile || null,
        cycleNumber: rotationState.cycleNumber,
        cycleAdvanced: schedulePlan.cycleAdvanced,
        totalTrackedGroups: Object.keys(rotationState.groups).length,
        unprocessedInCycleBeforeRun: schedulePlan.unprocessedInCycleBeforeRun,
        unprocessedInCycleAfterRun,
        countsByStatus,
      };
    }

    // In-run cross-model pcode collision check + existing Supabase DB pcode collision check
    const inRunCollisionCheck = detectCrossModelPcodeCollisions(state.smartphoneOffers, state.catalogReports);
    const dbCollisionCheck = await checkExistingDbPcodeCollisions(
      db,
      inRunCollisionCheck.cleanSmartphoneOffers,
      inRunCollisionCheck.cleanCatalogReports
    );
    const allCollisions = [
      ...inRunCollisionCheck.rejectedCollisions,
      ...dbCollisionCheck.rejectedDbCollisions,
    ];

    const dedupeWindowMs = opts.dedupeWindowMinutes * 60 * 1000;
    const assertWriteGuards = async () => {
      if (Date.now() >= totalDeadlineMs) {
        throw Object.assign(new Error('Refresh total runtime deadline reached during persistence'), { code: 'MAX_RUNTIME_REACHED' });
      }
      if (lockHandle) await lockHandle.assertAlive();
    };

    let smartphonePersistence = { applied: false, reason: 'DRY_RUN_ONLY', insertedCount: 0, skippedDuplicatesCount: 0, failures: [] };
    let catalogPersistence = { applied: false, reason: 'DRY_RUN_ONLY', insertedCount: 0, skippedDuplicatesCount: 0, failures: [] };
    let persistStopReason = null;

    if (opts.mode === 'apply') {
      if (includeSmartphone && dbCollisionCheck.cleanSmartphoneOffers.length > 0) {
        try {
          smartphonePersistence = await phoneSync.persistDanawaReferenceObservations(
            db,
            dbCollisionCheck.cleanSmartphoneOffers,
            {
              apply: true,
              allowDbWrite: true,
              permissionRef: opts.permissionRef,
              ttlHours: 24,
              dedupeWindowMs,
              perTargetTransaction: true,
              beforeEachWrite: assertWriteGuards,
              beforeInsert: assertWriteGuards,
              beforeCommit: assertWriteGuards,
            }
          );
        } catch (err) {
          if (err && (err.code === 'MAX_RUNTIME_REACHED' || err.code === 'ADVISORY_LOCK_LOST')) {
            persistStopReason = err.code;
            smartphonePersistence = err.partialResult || { applied: true, stoppedEarly: true, stopReason: err.code, insertedCount: 0, skippedDuplicatesCount: 0, failures: [] };
          } else {
            throw err;
          }
        }
      } else if (includeSmartphone) {
        smartphonePersistence = { applied: true, insertedCount: 0, skippedDuplicatesCount: 0, failures: [] };
      }

      if (!persistStopReason && selectedCatalogCats.length && dbCollisionCheck.cleanCatalogReports.length > 0) {
        try {
          catalogPersistence = await catalogSync.persistCatalogDanawaObservations(
            db,
            dbCollisionCheck.cleanCatalogReports,
            {
              apply: true,
              allowDbWrite: true,
              permissionRef: opts.permissionRef,
              dedupeWindowMs,
              perTargetTransaction: true,
              beforeEachWrite: assertWriteGuards,
              beforeInsert: assertWriteGuards,
              beforeCommit: assertWriteGuards,
            }
          );
        } catch (err) {
          if (err && (err.code === 'MAX_RUNTIME_REACHED' || err.code === 'ADVISORY_LOCK_LOST')) {
            persistStopReason = err.code;
            catalogPersistence = err.partialResult || { applied: true, stoppedEarly: true, stopReason: err.code, insertedCount: 0, skippedDuplicatesCount: 0, failures: [] };
          } else {
            throw err;
          }
        }
      } else if (selectedCatalogCats.length && !persistStopReason) {
        catalogPersistence = { applied: true, insertedCount: 0, skippedDuplicatesCount: 0, failures: [] };
      }
    }

    const searchStats = runner.getStats();
    const totalFailures = (smartphonePersistence.failures?.length || 0) + (catalogPersistence.failures?.length || 0);
    const unprocessedTargets = scheduledTargets.length - startedTargets;

    let status = 'success';
    if (persistStopReason === 'ADVISORY_LOCK_LOST' || totalFailures > 0) status = 'partial_failure';
    else if (searchStats.externalBlocked) status = 'blocked';
    else if (unprocessedTargets > 0 || interruptedTargets > 0 || persistStopReason === 'MAX_RUNTIME_REACHED') status = 'incomplete';

    return {
      mode: opts.mode,
      status,
      autoRefreshGate,
      evaluatedAt,
      categories: opts.categories,
      scheduling: usePersistentRotation ? 'round_robin_persistent_state' : 'round_robin_stale_first_rotated',
      rotationSeed,
      rotationState: rotationStateSummary,
      timeBudget: {
        maxRuntimeSec: opts.maxRuntimeSec,
        searchRuntimeSec,
        persistReserveSec,
      },
      dedupeWindowMinutes: opts.dedupeWindowMinutes,
      progress: {
        totalTargets: scheduledTargets.length,
        processedTargets: completedTargets,
        interruptedTargets,
        unprocessedTargets,
        heldTargets,
        failedTargets,
        persistStopReason,
      },
      searchStats,
      smartphone: smartphoneMeta
        ? {
            ...smartphoneMeta,
            matchedCount: dbCollisionCheck.cleanSmartphoneOffers.length,
            heldExactColorCount: state.smartphoneHeldExactColor,
            unmatchedCount: state.smartphoneUnmatched.length,
            matchedOffers: dbCollisionCheck.cleanSmartphoneOffers.map(o => ({
              variant_id: o.variant?.variant_id || null,
              model_name: o.variant?.model_name || null,
              pcode: o.pcode || null,
              amount_krw: o.refPrice?.amount_krw || null,
              color_scope: o.refPrice?.color_scope || null,
              original_listing_color: o.originalListingColor || o.refPrice?.original_listing_color || null,
              danawa_product_url: o.danawaProductUrl || o.refPrice?.danawa_product_url || null,
            })),
          }
        : null,
      catalog: selectedCatalogCats.length
        ? {
            byCategory: state.catalogByCategory,
            matchedReadyCount: dbCollisionCheck.cleanCatalogReports.filter(r => r.matched && r.observation_payload).length,
          }
        : null,
      crossModelCollisions: allCollisions,
      persistence: {
        smartphone: includeSmartphone ? smartphonePersistence : null,
        catalog: selectedCatalogCats.length ? catalogPersistence : null,
      },
    };
  } finally {
    if (lockHandle) {
      await lockHandle.release();
    }
  }
}

async function main(argv = process.argv.slice(2)) {
  const opts = parseRefreshArgs(argv);
  try {
    const result = await runDanawaPriceRefresh(opts);
    if (opts.outPath) {
      fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
      fs.writeFileSync(opts.outPath, JSON.stringify(result, null, 2), 'utf8');
    }
    writeStepSummaryIfAvailable(result);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'blocked' || result.status === 'partial_failure') {
      process.exitCode = 1;
    }
    return result;
  } finally {
    await connection.close().catch(() => {});
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('REFRESH_DANAWA_PRICES_ERROR:', err.code || 'UNEXPECTED_ERROR');
    process.exitCode = 1;
  });
}

module.exports = {
  ALL_CATEGORIES,
  CATALOG_CATEGORIES,
  PRICE_AUTO_REFRESH_ENV_VAR,
  DEFAULT_SLEEP_MS,
  ADVISORY_LOCK_KEY_1,
  ADVISORY_LOCK_KEY_2,
  applySafeDanawaEnv,
  evaluateAutoRefreshGate,
  validateApprovalRef,
  parseRefreshArgs,
  extractUpstreamHttpStatus,
  isExternalBlockError,
  buildPgLockClientConfig,
  buildSmartphoneSearchQueries,
  detectCrossModelPcodeCollisions,
  checkExistingDbPcodeCollisions,
  interleaveCategoryQueues,
  createEmptyRotationState,
  loadRotationState,
  saveRotationState,
  buildTargetStateKey,
  prioritizeTargetsWithState,
  rotateArray,
  resolvePersistReserveSec,
  resolveCatalogKnownLaunchKrw,
  acquirePostgresAdvisoryLock,
  buildUnifiedPlan,
  createBoundedSearchRunner,
  formatActionsSummaryMarkdown,
  runDanawaPriceRefresh,
};
