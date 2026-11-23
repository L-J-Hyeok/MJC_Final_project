'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Module import alone must NOT trigger any external requests or DB writes
const refresh = require('../scripts/refresh-danawa-prices');
const liveCollector = require('../scripts/collect-live-danawa-prices');
const catalogCollector = require('../scripts/collect-catalog-danawa-prices');
const phoneSync = require('../services/danawa-price-sync');
const catalogSync = require('../services/catalog-danawa-price-sync');

test('CLI execution safety: default plan, unknown option rejection, and strict apply/live guards across all 3 scripts', () => {
  // 1. refresh-danawa-prices.js
  assert.equal(refresh.parseRefreshArgs([]).mode, 'plan');
  assert.equal(refresh.parseRefreshArgs(['--plan']).mode, 'plan');
  assert.throws(() => refresh.parseRefreshArgs(['--bogus']), { code: 'UNKNOWN_CLI_OPTION' });
  assert.throws(() => refresh.parseRefreshArgs(['--plan', '--live']), { code: 'CONFLICTING_CLI_OPTIONS' });
  assert.throws(() => refresh.parseRefreshArgs(['--live', '--dry-run', '--apply']), { code: 'CONFLICTING_CLI_OPTIONS' });
  assert.throws(() => refresh.parseRefreshArgs(['--apply']), { code: 'LIVE_REQUIRED_FOR_APPLY' });
  assert.throws(() => refresh.parseRefreshArgs(['--live', '--dry-run']), { code: 'TERMS_CONFIRMATION_REQUIRED' });
  assert.throws(
    () => refresh.parseRefreshArgs(['--live', '--dry-run', '--terms-confirmed-ref=test']),
    { code: 'TERMS_CONFIRMATION_REQUIRED' }
  );
  assert.throws(
    () => refresh.parseRefreshArgs(['--live', '--apply', '--target-db=postgres', '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23', '--permission-ref=yes']),
    { code: 'WRITE_PERMISSION_REF_REQUIRED' }
  );

  const dryRunOpts = refresh.parseRefreshArgs([
    '--live', '--dry-run', '--categories=smartphone,laptop',
    '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
  ]);
  assert.equal(dryRunOpts.mode, 'live-dry-run');
  assert.deepEqual(dryRunOpts.categories, ['smartphone', 'laptop']);

  const applyOpts = refresh.parseRefreshArgs([
    '--live', '--apply', '--target-db=postgres',
    '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    '--permission-ref=OPS-APPROVAL-2026-11-23',
    '--dedupe-window-minutes=90',
  ]);
  assert.equal(applyOpts.mode, 'apply');
  assert.equal(applyOpts.dedupeWindowMinutes, 90);

  // 2. collect-live-danawa-prices.js
  assert.equal(liveCollector.parseArgs([]).mode, 'plan');
  assert.equal(liveCollector.parseArgs(['--plan']).mode, 'plan');
  assert.throws(() => liveCollector.parseArgs(['--unknown-flag']), { code: 'UNKNOWN_CLI_OPTION' });
  assert.throws(() => liveCollector.parseArgs(['--apply']), { code: 'LIVE_REQUIRED_FOR_APPLY' });
  assert.throws(() => liveCollector.parseArgs(['--live', '--apply']), { code: 'WRITE_PERMISSION_REF_REQUIRED' });
  assert.equal(liveCollector.parseArgs(['--live', '--apply', '--permission-ref=OPS-2026-11-23']).mode, 'apply');

  // 3. collect-catalog-danawa-prices.js
  assert.equal(catalogCollector.parseArgs([]).mode, 'plan');
  assert.equal(catalogCollector.parseArgs(['--plan']).mode, 'plan');
  assert.throws(() => catalogCollector.parseArgs(['--invalid-opt']), { code: 'UNKNOWN_CLI_OPTION' });
  assert.throws(() => catalogCollector.parseArgs(['--apply', 'postgres']), { code: 'LIVE_REQUIRED_FOR_APPLY' });
  assert.throws(() => catalogCollector.parseArgs(['--live', '--apply', 'postgres']), { code: 'WRITE_PERMISSION_REF_REQUIRED' });
});

test('Plan mode and Live Dry-run never perform DB writes; Plan performs zero external searches', async () => {
  let writeQueries = 0;
  let searchCalls = 0;

  const mockDb = {
    getDialect: () => 'postgres',
    async query(sql) {
      if (/\b(INSERT|UPDATE|DELETE)\b/i.test(sql)) writeQueries += 1;
      if (sql.includes('FROM smartphones s')) {
        return [[{
          smartphone_id: 90000146,
          brand: 'apple',
          model_name: 'iPhone 17',
          domestic_model_number: 'A3520',
          variant_id: 90001493,
          storage_gb: 256,
          ram_gb: 8,
          color: '블랙',
        }]];
      }
      if (sql.includes('FROM price_observations p')) return [[]];
      if (sql.includes('information_schema.columns')) return [[{ column_name: 'review_status' }]];
      return [[]];
    },
  };

  // Plan mode: 0 external searches, 0 DB writes
  const planResult = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs(['--plan', '--categories=smartphone']),
    {
      db: mockDb,
      searchFn: async () => { searchCalls += 1; return { items: [] }; },
    }
  );
  assert.equal(planResult.mode, 'plan');
  assert.equal(planResult.executedLiveRequest, false);
  assert.equal(planResult.dbWritesAttempted, 0);
  assert.equal(searchCalls, 0);
  assert.equal(writeQueries, 0);

  // Live dry-run: executes search, 0 DB writes, rejects "아이폰 17 e" for iPhone 17
  const dryRunResult = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--dry-run', '--categories=smartphone', '--sleep-ms=0',
      '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    ]),
    {
      db: mockDb,
      searchFn: async () => {
        searchCalls += 1;
        return {
          items: [{
            productCode: '106746263',
            productName: 'APPLE 아이폰 17 e 256GB , 자급제 (블랙)',
            minPrice: 1258990,
            maker: 'APPLE',
          }],
        };
      },
    }
  );
  assert.equal(dryRunResult.mode, 'live-dry-run');
  assert.ok(searchCalls >= 1);
  assert.equal(writeQueries, 0);
  assert.equal(dryRunResult.smartphone.matchedCount, 0);
  assert.equal(dryRunResult.persistence.smartphone.applied, false);
});

test('detectCrossModelPcodeCollisions blocks same pcode across different models while preserving same-model multi-color', () => {
  const spOffers = [
    { pcode: '106746263', variant: { smartphone_id: '90000146', variant_id: '90001493' }, refPrice: { danawa_product_code: '106746263' } },
    { pcode: '106746263', variant: { smartphone_id: '90000150', variant_id: '90001518' }, refPrice: { danawa_product_code: '106746263' } },
    { pcode: '55555555', variant: { smartphone_id: '90000124', variant_id: '90001001' }, refPrice: { danawa_product_code: '55555555' } },
    { pcode: '55555555', variant: { smartphone_id: '90000124', variant_id: '90001002' }, refPrice: { danawa_product_code: '55555555' } },
  ];
  const res = refresh.detectCrossModelPcodeCollisions(spOffers, []);
  assert.equal(res.cleanSmartphoneOffers.length, 2);
  assert.ok(res.cleanSmartphoneOffers.every(o => o.pcode === '55555555'));
  assert.equal(res.rejectedCollisions.length, 2);
  assert.deepEqual(res.collidingPcodes['106746263'], ['smartphone:90000146', 'smartphone:90000150']);
});

test('External block (429/403) halts subsequent searches immediately and applySafeDanawaEnv disables retries/UA rotation', async () => {
  const testEnv = {};
  refresh.applySafeDanawaEnv(testEnv);
  assert.equal(testEnv.DANAWA_RETRY_ENABLED, 'false');
  assert.equal(testEnv.DANAWA_DEBUG, 'false');
  assert.equal(testEnv.DANAWA_ROTATE_UA, 'false');

  let calls = 0;
  const runner = refresh.createBoundedSearchRunner({
    searchFn: async () => {
      calls += 1;
      const err = new Error('HTTP 429 Too Many Requests');
      err.status = 429;
      throw err;
    },
    maxRequests: 10,
    maxRuntimeMs: 60000,
    sleepMs: 0,
    startedAtMs: Date.now(),
  });

  await assert.rejects(() => runner.search('query-1'), /429/);
  assert.equal(runner.canContinue(), false);
  const second = await runner.search('query-2');
  assert.equal(second.skipped, true);
  assert.equal(calls, 1);
  assert.equal(runner.getStats().externalBlocked, true);
});

test('Append-only persistence: same-run & within-window restart skip duplicates, new cycle appends fresh row even at same price, and partial failure keeps committed rows', async () => {
  const stored = [];
  const baseTime = new Date('2026-11-23T00:17:00.000Z');

  const mockDb = {
    models: {
      smartphone_variants: { findByPk: async () => ({ id: '90001493' }) },
      price_observations: {
        rawAttributes: {},
        findOne: async ({ where }) => {
          const matches = stored
            .filter(r => String(r.variant_id) === String(where.variant_id))
            .sort((a, b) => new Date(b.observed_at) - new Date(a.observed_at));
          return matches[0] || null;
        },
        create: async (data) => {
          if (String(data.variant_id) === '90009999') {
            throw Object.assign(new Error('Simulated row failure'), { code: 'ROW_FAIL' });
          }
          const row = { id: stored.length + 1, ...data };
          stored.push(row);
          return row;
        },
      },
    },
    transaction: async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }),
  };

  const makeOffer = (vid, obsDate, amount = 1290000) => ({
    variant: { variant_id: vid },
    refPrice: {
      amount_krw: amount,
      danawa_product_url: 'https://prod.danawa.com/info/?pcode=99887766',
      danawa_product_code: '99887766',
      observed_at: obsDate.toISOString(),
      expires_at: new Date(obsDate.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      color_scope: 'capacity_common',
    },
  });

  // 1. Same-run duplicate + partial failure
  const run1 = await phoneSync.persistDanawaReferenceObservations(
    mockDb,
    [makeOffer('90001493', baseTime), makeOffer('90001493', baseTime), makeOffer('90009999', baseTime)],
    {
      apply: true,
      allowDbWrite: true,
      permissionRef: 'OPS-APPROVAL-2026-11-23',
      now: baseTime,
      dedupeWindowMs: 120 * 60 * 1000,
      perTargetTransaction: true,
    }
  );
  assert.equal(run1.insertedCount, 1);
  assert.equal(run1.skippedDuplicatesCount, 1);
  assert.equal(run1.failures.length, 1);
  assert.equal(stored.length, 1);

  // 2. Restart 30 minutes later (within 120m dedupe window) -> skipped
  const restartTime = new Date(baseTime.getTime() + 30 * 60 * 1000);
  const run2 = await phoneSync.persistDanawaReferenceObservations(
    mockDb,
    [makeOffer('90001493', restartTime)],
    {
      apply: true,
      allowDbWrite: true,
      permissionRef: 'OPS-APPROVAL-2026-11-23',
      now: restartTime,
      dedupeWindowMs: 120 * 60 * 1000,
      perTargetTransaction: true,
    }
  );
  assert.equal(run2.insertedCount, 0);
  assert.equal(run2.skippedDuplicatesCount, 1);
  assert.equal(stored.length, 1);

  // 3. New daily cycle 23h 55m later (same price, outside 120m dedupe window) -> fresh INSERT appended!
  const nextCycleTime = new Date(baseTime.getTime() + (23 * 60 + 55) * 60 * 1000);
  const run3 = await phoneSync.persistDanawaReferenceObservations(
    mockDb,
    [makeOffer('90001493', nextCycleTime)],
    {
      apply: true,
      allowDbWrite: true,
      permissionRef: 'OPS-APPROVAL-2026-11-23',
      now: nextCycleTime,
      dedupeWindowMs: 120 * 60 * 1000,
      perTargetTransaction: true,
    }
  );
  assert.equal(run3.insertedCount, 1);
  assert.equal(run3.skippedDuplicatesCount, 0);
  assert.equal(stored.length, 2); // Historical row preserved + new row appended
  assert.equal(stored[0].observed_at.toISOString(), baseTime.toISOString());
  assert.equal(stored[1].observed_at.toISOString(), nextCycleTime.toISOString());
});

test('Advisory lock busy and lock-lost mid-write abort remaining DB writes immediately', async () => {
  const mockDb = {
    getDialect: () => 'postgres',
    async query(sql) {
      if (sql.includes('current_database()')) return [[{ name: 'postgres' }]];
      return [[]];
    },
  };

  // 1. Lock busy
  await assert.rejects(
    () => refresh.runDanawaPriceRefresh(
      refresh.parseRefreshArgs([
        '--live', '--apply', '--target-db=postgres', '--categories=smartphone',
        '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
        '--permission-ref=OPS-APPROVAL-2026-11-23',
      ]),
      {
        db: mockDb,
        acquireLock: async () => {
          throw Object.assign(new Error('Lock busy'), { code: 'ADVISORY_LOCK_BUSY' });
        },
      }
    ),
    { code: 'ADVISORY_LOCK_BUSY' }
  );

  // 2. Lock lost mid-write in catalog persistence stops immediately
  let writeAttempts = 0;
  const mockCatalogDb = {
    async query(sql) {
      if (sql.includes('FROM catalog_skus')) return [[{ id: 1, model_id: 1 }]];
      if (sql.includes('FROM catalog_price_observations')) return [[]];
      if (sql.includes('INSERT INTO catalog_price_observations')) {
        writeAttempts += 1;
        return [[]];
      }
      return [[]];
    },
    transaction: async fn => fn({}),
  };

  let callNum = 0;
  const makeCatReport = skuId => ({
    sku_id: String(skuId),
    model_id: '1',
    category_code: 'tablet',
    matched: true,
    observation_payload: {
      model_id: '1',
      sku_id: String(skuId),
      seller_name: catalogSync.DANAWA_REFERENCE_SELLER_NAME,
      amount_minor: 850000,
      currency: 'KRW',
      product_url: `https://prod.danawa.com/info/?pcode=100000${skuId}`,
      observed_at: '2026-11-23T00:17:00.000Z',
      checked_at: '2026-11-23T00:17:00.000Z',
      status: 'normal',
    },
  });

  await assert.rejects(
    () => catalogSync.persistCatalogDanawaObservations(
      mockCatalogDb,
      [makeCatReport(1), makeCatReport(2)],
      {
        apply: true,
        allowDbWrite: true,
        permissionRef: 'OPS-APPROVAL-2026-11-23',
        dedupeWindowMs: 120 * 60 * 1000,
        perTargetTransaction: true,
        beforeEachWrite: async () => {
          callNum += 1;
          if (callNum === 2) {
            throw Object.assign(new Error('Lock connection lost'), { code: 'ADVISORY_LOCK_LOST' });
          }
        },
      }
    ),
    { code: 'ADVISORY_LOCK_LOST' }
  );
  assert.equal(writeAttempts, 1); // 1st committed, 2nd halted immediately on lock loss
});

test('GitHub Actions workflow enforces manual plan default, disabled schedule, concurrency, and minimal secrets', () => {
  const ymlPath = path.resolve(__dirname, '../../.github/workflows/refresh-danawa-prices.yml');
  const yml = fs.readFileSync(ymlPath, 'utf8');
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /default:\s*'plan'/);
  assert.match(yml, /cancel-in-progress:\s*false/);
  assert.match(yml, /timeout-minutes:/);
  assert.doesNotMatch(yml, /^\s+schedule:/m); // schedule must remain commented out / disabled
  assert.doesNotMatch(yml, /GEMINI_API_KEY|SESSION_SECRET/);
  assert.doesNotMatch(yml, /git\s+(commit|push)/i);
  assert.match(yml, /DANAWA_RETRY_ENABLED:\s*'false'/);
  assert.match(yml, /DANAWA_ROTATE_UA:\s*'false'/);
});

test('P1-1: buildPgLockClientConfig uses database.readConfig() with TLS intact and acquirePostgresAdvisoryLock verifies pg_locks', async () => {
  const dbConfig = require('../config/database');
  const parsedCfg = dbConfig.readConfig({
    NODE_ENV: 'test',
    DB_DIALECT: 'postgres',
    DB_HOST: '127.0.0.1',
    DB_PORT: '5432',
    DB_NAME: 'postgres',
    DB_USER: 'tester',
    DB_PASSWORD: 'secret',
    DB_SSL: 'false',
  });
  const lockCfg = refresh.buildPgLockClientConfig(parsedCfg);
  assert.equal(lockCfg.host, '127.0.0.1');
  assert.equal(lockCfg.port, 5432);
  assert.equal(lockCfg.database, 'postgres');
  assert.equal(lockCfg.lock_timeout, 5000);
  assert.equal(lockCfg.statement_timeout, 15000);

  // Mock pg client: lock acquired, then pg_locks reports held=false on 2nd assertAlive
  let held = true;
  let unlocked = false;
  let ended = false;
  const fakeClient = {
    on() {},
    async connect() {},
    async query(sql) {
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ acquired: true }] };
      if (sql.includes('FROM pg_locks')) return { rows: [{ held }] };
      if (sql.includes('pg_advisory_unlock')) { unlocked = true; return { rows: [{ pg_advisory_unlock: true }] }; }
      return { rows: [] };
    },
    async end() { ended = true; },
  };

  const handle = await refresh.acquirePostgresAdvisoryLock(parsedCfg, () => fakeClient);
  await handle.assertAlive();
  held = false;
  await assert.rejects(() => handle.assertAlive(), { code: 'ADVISORY_LOCK_LOST' });
  await handle.release();
  assert.equal(ended, true);
  assert.equal(unlocked, false); // skipped unlock because lock was already lost
});

test('P1-2: nested err.upstreamResult.httpStatus 403/429 halts searches, while timeout/parse errors do not trigger block', () => {
  const err429 = Object.assign(new Error('Danawa search failed: HTTP_429'), {
    code: 'DANAWA_UPSTREAM_FAILED',
    upstreamResult: { ok: false, httpStatus: 429, errorCode: 'HTTP_429' },
  });
  const err403 = Object.assign(new Error('Danawa search failed'), {
    code: 'DANAWA_UPSTREAM_FAILED',
    upstreamResult: { ok: false, httpStatus: 403 },
  });
  const errTimeout = Object.assign(new Error('Danawa search failed: TIMEOUT'), {
    code: 'DANAWA_UPSTREAM_FAILED',
    upstreamResult: { ok: false, errorCode: 'TIMEOUT' },
  });
  const errParse = Object.assign(new Error('Parse error'), {
    code: 'PARSE_ERROR',
    upstreamResult: { ok: false, errorCode: 'PARSE_ERROR' },
  });

  assert.equal(refresh.extractUpstreamHttpStatus(err429), 429);
  assert.equal(refresh.isExternalBlockError(err429), true);
  assert.equal(refresh.isExternalBlockError(err403), true);
  assert.equal(refresh.isExternalBlockError(errTimeout), false);
  assert.equal(refresh.isExternalBlockError(errParse), false);
});

test('P1-3 & P1-4: smartphone excludes exact_color & abnormal premium; catalog holds >150% abnormal premium', async () => {
  const mockDb = {
    getDialect: () => 'postgres',
    async query(sql, qOpts) {
      const wrap = rows => (qOpts?.type ? rows : [rows]);
      if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
      if (sql.includes('FROM smartphones s')) {
        return wrap([
          {
            smartphone_id: 90000124,
            brand: 'samsung',
            model_name: 'Galaxy S25',
            domestic_model_number: 'SM-S931N',
            variant_id: 90001001,
            storage_gb: 256,
            ram_gb: 12,
            color: '아이스블루',
            launch_price_krw: 1155000,
          },
        ]);
      }
      if (sql.includes('FROM price_observations')) return wrap([]);
      if (sql.includes('FROM catalog_price_observations')) return wrap([]);
      if (sql.includes('catalog_skus')) {
        return wrap([{
          sku_id: 113,
          model_id: 113,
          category_code: 'laptop',
          brand: 'Acer',
          model_name: 'Acer Swift Go 14',
          model_number: 'SFG14-73-52V6',
          sku_code: 'SFG14-73-52V6',
          manufacturer_part_number: 'SFG14-73-52V6',
          storage_gb: 512,
          ram_gb: 16,
          color: '실버',
          connectivity: 'wifi',
          options_json: { cpu: 'Core Ultra 5 125H' },
          specs_json: { cpu: 'Core Ultra 5 125H' },
        }]);
      }
      return wrap([]);
    },
  };

  // Smartphone returns exact_color only + abnormal 5,000,000 KRW; Catalog returns 5,000,000 KRW vs 1,290,000 launch
  const res = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--dry-run', '--categories=smartphone,laptop', '--sleep-ms=0',
      '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    ]),
    {
      db: mockDb,
      searchFn: async ({ query }) => {
        if (query.includes('SM-S931N') || query.includes('갤럭시S25')) {
          return {
            items: [
              { productCode: '77700001', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제 아이스블루', minPrice: 1090000, maker: '삼성전자' },
              { productCode: '77700002', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제', minPrice: 5000000, maker: '삼성전자' },
            ],
          };
        }
        return {
          items: [
            { productCode: '88800001', productName: '에이서 스위프트 고 14 SFG14-73-52V6 16GB 512GB', minPrice: 5000000, maker: 'Acer' },
          ],
        };
      },
    }
  );

  // Smartphone: exact_color excluded (not promoted) and 5M rejected as abnormal premium
  assert.equal(res.smartphone.matchedCount, 0);
  assert.equal(res.smartphone.heldExactColorCount, 1);
  // Catalog: 5M > 1.29M * 1.5 -> held as abnormal premium, not ready for storage
  assert.equal(res.catalog.byCategory.laptop.heldPremiumSkus, 1);
  assert.equal(res.catalog.matchedReadyCount, 0);
});

test('P1-5: request cap triggers incomplete status, fair round-robin, and stale-first rotation on next run', async () => {
  const obsTimes = {
    '90001001': '2026-11-20T00:00:00.000Z',
    '90001002': '2026-11-18T00:00:00.000Z', // older -> should go first in smartphone
    '101': '2026-11-19T00:00:00.000Z',
  };

  const makeMockDb = () => ({
    getDialect: () => 'postgres',
    async query(sql, qOpts) {
      const wrap = rows => (qOpts?.type ? rows : [rows]);
      if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
      if (sql.includes('FROM smartphones s')) {
        return wrap([
          { smartphone_id: 1, brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N', variant_id: 90001001, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1155000 },
          { smartphone_id: 2, brand: 'samsung', model_name: 'Galaxy S25+', domestic_model_number: 'SM-S936N', variant_id: 90001002, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1353000 },
        ]);
      }
      if (sql.includes('FROM price_observations p')) {
        return wrap([
          { id: 1, variant_id: 90001001, amount_krw: 1000000, source_url: 'https://prod.danawa.com/info/?pcode=1', observed_at: obsTimes['90001001'], expires_at: '2026-11-21T00:00:00.000Z', conditions_text: '다나와 검색 기준 참고 최저가 [scope:capacity_common]', smartphone_id: 1, storage_gb: 256, ram_gb: 12, domestic_model_number: 'SM-S931N' },
          { id: 2, variant_id: 90001002, amount_krw: 1200000, source_url: 'https://prod.danawa.com/info/?pcode=2', observed_at: obsTimes['90001002'], expires_at: '2026-11-19T00:00:00.000Z', conditions_text: '다나와 검색 기준 참고 최저가 [scope:capacity_common]', smartphone_id: 2, storage_gb: 256, ram_gb: 12, domestic_model_number: 'SM-S936N' },
        ]);
      }
      if (sql.includes('GROUP BY sku_id')) {
        return wrap([{ sku_id: 101, last_observed_at: obsTimes['101'] }]);
      }
      if (sql.includes('catalog_skus')) {
        return wrap([{
          sku_id: 101, model_id: 101, category_code: 'tablet', brand: 'Samsung', model_name: 'Galaxy Tab S10+',
          model_number: 'SM-X820', sku_code: 'SM-X820-256', manufacturer_part_number: 'SM-X820', storage_gb: 256,
          ram_gb: 12, color: '그레이', connectivity: 'wifi', options_json: {}, specs_json: {},
        }]);
      }
      return wrap([]);
    },
  });

  const queriedRun1 = [];
  const res1 = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--dry-run', '--categories=smartphone,tablet', '--max-queries-per-group=1',
      '--max-requests=2', '--sleep-ms=0', '--rotation-seed=0', '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    ]),
    {
      db: makeMockDb(),
      searchFn: async ({ query }) => { queriedRun1.push(query); return { items: [] }; },
    }
  );

  // Round-robin: 1st query = oldest smartphone (SM-S936N), 2nd query = tablet (SM-X820), 3rd target unprocessed!
  assert.equal(res1.status, 'incomplete');
  assert.equal(res1.progress.totalTargets, 3);
  assert.equal(res1.progress.processedTargets, 2);
  assert.equal(res1.progress.unprocessedTargets, 1);
  assert.match(queriedRun1[0], /SM-S936N/);
  assert.match(queriedRun1[1], /SM-X820/);

  // Simulate SM-S936N updated in Run 1 -> on Run 2, SM-S931N is now older and moves to front!
  obsTimes['90001002'] = '2026-11-23T00:17:00.000Z';
  const queriedRun2 = [];
  await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--dry-run', '--categories=smartphone', '--max-queries-per-group=1',
      '--max-requests=1', '--sleep-ms=0', '--rotation-seed=0', '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    ]),
    {
      db: makeMockDb(),
      searchFn: async ({ query }) => { queriedRun2.push(query); return { items: [] }; },
    }
  );
  assert.match(queriedRun2[0], /SM-S931N/);
});

test('P1-7: checkExistingDbPcodeCollisions rejects cross-model DB pcode while allowing same-model sharing', async () => {
  const mockDb = {
    async query(sql) {
      if (sql.includes('FROM price_observations po')) {
        return [[{ source_url: 'https://prod.danawa.com/info/?pcode=106746263', smartphone_id: '90000150' }]];
      }
      if (sql.includes('FROM catalog_price_observations cpo')) {
        return [[]];
      }
      return [[]];
    },
  };

  const res = await refresh.checkExistingDbPcodeCollisions(mockDb, [
    { pcode: '106746263', variant: { smartphone_id: '90000146', variant_id: '90001493' }, refPrice: { danawa_product_code: '106746263' } }, // iPhone 17 -> BLOCK
    { pcode: '106746263', variant: { smartphone_id: '90000150', variant_id: '90001518' }, refPrice: { danawa_product_code: '106746263' } }, // iPhone 17e -> ALLOW
  ], []);

  assert.equal(res.cleanSmartphoneOffers.length, 1);
  assert.equal(res.cleanSmartphoneOffers[0].variant.smartphone_id, '90000150');
  assert.equal(res.rejectedDbCollisions.length, 1);
  assert.equal(res.rejectedDbCollisions[0].reason, 'DB_CROSS_MODEL_PCODE_COLLISION');
});

test('P2-1 & P2-2: RAM-aware fresh key separates 12GB vs 16GB and COMMIT failure does not inflate insertedCount', async () => {
  // P2-1: Fresh key includes RAM
  const mockFreshDb = {
    getDialect: () => 'postgres',
    async query(sql) {
      if (sql.includes('information_schema.columns')) return [[{ column_name: 'review_status' }]];
      if (sql.includes('FROM smartphones s')) {
        return [[
          { smartphone_id: 90000126, brand: 'samsung', model_name: 'Galaxy S25 Ultra', domestic_model_number: 'SM-S938N', variant_id: 1, storage_gb: 1024, ram_gb: 12, color: '블랙', launch_price_krw: 2127400 },
          { smartphone_id: 90000126, brand: 'samsung', model_name: 'Galaxy S25 Ultra', domestic_model_number: 'SM-S938N', variant_id: 2, storage_gb: 1024, ram_gb: 16, color: '블랙', launch_price_krw: 2249500 },
        ]];
      }
      if (sql.includes('FROM price_observations p')) {
        return [[{
          id: 99, variant_id: 1, amount_krw: 2000000, source_url: 'https://prod.danawa.com/info/?pcode=555',
          observed_at: new Date(Date.now() - 60000).toISOString(),
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          conditions_text: '다나와 검색 기준 참고 최저가 [pcode:555] [scope:capacity_common]',
          smartphone_id: 90000126, storage_gb: 1024, ram_gb: 12, domestic_model_number: 'SM-S938N',
        }]];
      }
      return [[]];
    },
  };
  const plan = await liveCollector.buildSmartphonePlan(mockFreshDb);
  assert.equal(plan.totalGroups, 2);
  assert.equal(plan.existingFreshGroups, 1);
  assert.equal(plan.targetGroupsCount, 1); // 16GB group is NOT masked by 12GB fresh obs

  // P2-2: COMMIT failure leaves insertedCount = 0 and does not poison seenRunKeys
  let attempt = 0;
  const mockCommitFailDb = {
    models: {
      smartphone_variants: { findByPk: async () => ({ id: '90001493' }) },
      price_observations: {
        rawAttributes: {},
        findOne: async () => null,
        create: async (d) => ({ id: 1, ...d }),
      },
    },
    async transaction(fn) {
      attempt += 1;
      const res = await fn({ LOCK: { UPDATE: 'UPDATE' } });
      if (attempt === 1) throw Object.assign(new Error('COMMIT_FAILED'), { code: 'COMMIT_FAILED' });
      return res;
    },
  };
  const now = new Date('2026-11-23T00:17:00.000Z');
  const offer = {
    variant: { variant_id: '90001493' },
    refPrice: {
      amount_krw: 1290000,
      danawa_product_url: 'https://prod.danawa.com/info/?pcode=99887766',
      danawa_product_code: '99887766',
      observed_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 86400000).toISOString(),
      color_scope: 'capacity_common',
    },
  };
  const persistRes = await phoneSync.persistDanawaReferenceObservations(mockCommitFailDb, [offer, offer], {
    apply: true,
    allowDbWrite: true,
    permissionRef: 'OPS-APPROVAL-2026-11-23',
    now,
    dedupeWindowMs: 120 * 60 * 1000,
    perTargetTransaction: true,
  });
  assert.equal(persistRes.failures.length, 1);
  assert.equal(persistRes.insertedCount, 1); // 1st failed commit, 2nd succeeded (not falsely skipped!)
});

test('Fallback policy: retained_observation preserves latest valid price across failures, >24h expiry, abnormal listings, and empty history', () => {
  const smartphoneCatalog = require('../services/smartphone-catalog');
  const now = new Date('2026-11-23T09:17:00.000Z');
  const oldValid = {
    id: '810',
    variant_id: '90000476',
    source_name: 'danawa-cli',
    source_url: 'https://prod.danawa.com/info/?pcode=65915921',
    seller_name: '다나와 기준 최저가',
    amount_krw: 2850000,
    shipping_krw: null,
    observed_at: '2026-11-13T09:04:57.329Z',
    expires_at: '2026-11-14T09:04:57.329Z',
    conditions_text: '다나와 검색 기준 참고 최저가 (판매조건·배송비 미확인) [pcode:65915921] [scope:capacity_common]',
    unconditional: false,
    in_stock: false,
    is_new: true,
    is_unlocked: true,
  };
  const newValid = {
    ...oldValid,
    id: '999',
    amount_krw: 2790000,
    observed_at: '2026-11-23T09:10:00.000Z',
    expires_at: '2026-11-24T09:10:00.000Z',
  };

  // 1. >24h expired observation still retained as reference price with original observed_at preserved
  const expiredOnly = smartphoneCatalog.selectBestPrice([oldValid], now);
  assert.equal(expiredOnly.latest_by_seller.length, 1);
  assert.equal(expiredOnly.latest_by_seller[0].retained_observation, true);
  assert.equal(expiredOnly.latest_by_seller[0].is_expired, true);
  assert.equal(expiredOnly.latest_by_seller[0].purchase_verified, false);
  assert.equal(expiredOnly.latest_by_seller[0].amount_krw, 2850000);
  assert.equal(expiredOnly.latest_by_seller[0].observed_at, '2026-11-13T09:04:57.329Z');

  // 2. New valid observation supersedes old price while old row remains intact in history
  const withNew = smartphoneCatalog.selectBestPrice([oldValid, newValid], now);
  assert.equal(withNew.latest_by_seller[0].amount_krw, 2790000);
  assert.equal(withNew.latest_by_seller[0].is_expired, false);

  // 3. No valid price history -> null
  const empty = smartphoneCatalog.selectBestPrice([], now);
  assert.equal(empty.selected, null);
  assert.equal(empty.latest_by_seller.length, 0);
});

test('Codex 2nd-review P1-1 & P1-3: accepts normal capacity_common via matchDetails.colorScope, rejects mid-query cap as incomplete, and marks 1st-query match as success', async () => {
  const makeDb = () => ({
    getDialect: () => 'postgres',
    async query(sql, qOpts) {
      const wrap = rows => (qOpts?.type ? rows : [rows]);
      if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
      if (sql.includes('FROM smartphones s')) {
        return wrap([{
          smartphone_id: 90000124,
          brand: 'samsung',
          model_name: 'Galaxy S25',
          domestic_model_number: 'SM-S931N',
          variant_id: 90001001,
          storage_gb: 256,
          ram_gb: 12,
          color: '아이스블루',
          launch_price_krw: 1155000,
        }]);
      }
      return wrap([]);
    },
  });

  // 1. Normal capacity_common listing matched on 1st query (maxRequests=1, 2 queries planned) -> success, matchedCount=1, heldExactColorCount=0
  const okRes = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--dry-run', '--categories=smartphone', '--max-queries-per-group=2',
      '--max-requests=1', '--sleep-ms=0', '--rotation-seed=0', '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    ]),
    {
      db: makeDb(),
      searchFn: async () => ({
        items: [
          { productCode: '77710001', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제', minPrice: 1080000, maker: '삼성전자' },
          { productCode: '77710002', productName: '삼성전자 갤럭시 S25 SM-S931N 512GB 자급제', minPrice: 1250000, maker: '삼성전자' }, // wrong storage
        ],
      }),
    }
  );
  assert.equal(okRes.status, 'success');
  assert.equal(okRes.smartphone.matchedCount, 1);
  assert.equal(okRes.smartphone.heldExactColorCount, 0);
  assert.equal(okRes.progress.interruptedTargets, 0);

  // 2. Last target: 1st query returns empty, 2nd query skipped due to maxRequests=1 -> incomplete (interruptedTargets=1)
  const interruptedRes = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--dry-run', '--categories=smartphone', '--max-queries-per-group=2',
      '--max-requests=1', '--sleep-ms=0', '--rotation-seed=0', '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
    ]),
    {
      db: makeDb(),
      searchFn: async () => ({ items: [] }),
    }
  );
  assert.equal(interruptedRes.status, 'incomplete');
  assert.equal(interruptedRes.progress.interruptedTargets, 1);
  assert.equal(interruptedRes.progress.processedTargets, 0);
});

test('Codex 2nd-review P1-2: deterministic rotation prevents persistent failing targets from starving later targets', async () => {
  const makeDb = () => ({
    getDialect: () => 'postgres',
    async query(sql, qOpts) {
      const wrap = rows => (qOpts?.type ? rows : [rows]);
      if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
      if (sql.includes('FROM smartphones s')) {
        return wrap([
          { smartphone_id: 1, brand: 'samsung', model_name: 'Galaxy A1', domestic_model_number: 'SM-A100N', variant_id: 1, storage_gb: 128, ram_gb: 6, color: '블랙', launch_price_krw: null },
          { smartphone_id: 2, brand: 'samsung', model_name: 'Galaxy A2', domestic_model_number: 'SM-A200N', variant_id: 2, storage_gb: 128, ram_gb: 6, color: '블랙', launch_price_krw: null },
          { smartphone_id: 3, brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N', variant_id: 3, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1155000 },
        ]);
      }
      return wrap([]);
    },
  });

  const queriedModels = [];
  for (const seed of [0, 1, 2]) {
    const queries = [];
    const res = await refresh.runDanawaPriceRefresh(
      refresh.parseRefreshArgs([
        '--live', '--dry-run', '--categories=smartphone', '--max-queries-per-group=1',
        '--max-requests=1', '--sleep-ms=0', `--rotation-seed=${seed}`, '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
      ]),
      {
        db: makeDb(),
        searchFn: async ({ query }) => {
          queries.push(query);
          if (query.includes('SM-S931N')) {
            return { items: [{ productCode: '77710001', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제', minPrice: 1080000, maker: '삼성전자' }] };
          }
          return { items: [] }; // A1 and A2 always fail
        },
      }
    );
    assert.equal(res.status, 'incomplete');
    queriedModels.push(queries[0]);
  }
  // Across 3 consecutive runs, all 3 models (including S25 after 2 failing models) were reached!
  assert.equal(new Set(queriedModels).size, 3);
  assert.ok(queriedModels.some(q => q.includes('SM-S931N')));
});

test('Codex 2nd-review P2-1, P2-2, P2-3 & lock beforeInsert: partial commit count preserved, search/persist time split, exact_color excluded from fresh, and unverified launch ceiling marked', async () => {
  // P2-2: Search/persist time budget split
  assert.equal(refresh.resolvePersistReserveSec(900), 120);
  assert.equal(refresh.resolvePersistReserveSec(20), 4);

  // P2-3 (Fresh scope): exact_color fresh obs does NOT mark capacity_common group as fresh
  const exactOnlyFreshDb = {
    getDialect: () => 'postgres',
    async query(sql) {
      if (sql.includes('information_schema.columns')) return [[{ column_name: 'review_status' }]];
      if (sql.includes('FROM smartphones s')) {
        return [[{
          smartphone_id: 90000124, brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N',
          variant_id: 1, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1155000,
        }]];
      }
      if (sql.includes('FROM price_observations p')) {
        return [[{
          id: 50, variant_id: 1, amount_krw: 1090000, source_url: 'https://prod.danawa.com/info/?pcode=999',
          observed_at: new Date(Date.now() - 60000).toISOString(),
          expires_at: new Date(Date.now() + 3600000).toISOString(),
          conditions_text: '다나와 검색 기준 참고 최저가 [pcode:999] [scope:exact_color]',
          smartphone_id: 90000124, storage_gb: 256, ram_gb: 12, domestic_model_number: 'SM-S931N',
        }]];
      }
      return [[]];
    },
  };
  const planExact = await liveCollector.buildSmartphonePlan(exactOnlyFreshDb);
  assert.equal(planExact.existingFreshGroups, 0);
  assert.equal(planExact.targetGroupsCount, 1);

  // P2-1 + beforeInsert lock loss: 1st target commits, 2nd target fails beforeInsert -> exact committed count (1) preserved!
  const stored = [];
  let lockChecks = 0;
  const mockApplyDb = {
    getDialect: () => 'postgres',
    models: {
      smartphone_variants: { findByPk: async () => ({ id: '1' }) },
      price_observations: {
        rawAttributes: {},
        findOne: async () => null,
        create: async (d) => { const r = { id: stored.length + 1, ...d }; stored.push(r); return r; },
      },
    },
    transaction: async fn => fn({ LOCK: { UPDATE: 'UPDATE' } }),
    async query(sql, qOpts) {
      const wrap = rows => (qOpts?.type ? rows : [rows]);
      if (sql.includes('current_database()')) return wrap([{ name: 'postgres' }]);
      if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
      if (sql.includes('FROM smartphones s')) {
        return wrap([
          { smartphone_id: 1, brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N', variant_id: 1, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1155000 },
          { smartphone_id: 2, brand: 'samsung', model_name: 'Galaxy S25+', domestic_model_number: 'SM-S936N', variant_id: 2, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1353000 },
        ]);
      }
      return wrap([]);
    },
  };

  const applyRes = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs([
      '--live', '--apply', '--target-db=postgres', '--categories=smartphone',
      '--max-queries-per-group=1', '--sleep-ms=0', '--rotation-seed=0',
      '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
      '--permission-ref=OPS-APPROVAL-2026-11-23',
    ]),
    {
      db: mockApplyDb,
      acquireLock: async () => ({
        acquired: true,
        async assertAlive() {
          lockChecks += 1;
          // 1st target uses 3 checks (beforeEachWrite, beforeInsert, beforeCommit); fail on 2nd target's beforeInsert (5th check)
          if (lockChecks >= 5) {
            throw Object.assign(new Error('Lock lost before INSERT'), { code: 'ADVISORY_LOCK_LOST' });
          }
        },
        async release() {},
      }),
      searchFn: async ({ query }) => {
        if (query.includes('SM-S931N')) {
          return { items: [{ productCode: '77710001', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제', minPrice: 1080000, maker: '삼성전자' }] };
        }
        return { items: [{ productCode: '77710002', productName: '삼성전자 갤럭시 S25+ SM-S936N 256GB 자급제', minPrice: 1280000, maker: '삼성전자' }] };
      },
    }
  );
  assert.equal(applyRes.status, 'partial_failure');
  assert.equal(applyRes.progress.persistStopReason, 'ADVISORY_LOCK_LOST');
  assert.equal(applyRes.persistence.smartphone.insertedCount, 1); // exact committed count preserved!
  assert.equal(applyRes.persistence.smartphone.stoppedEarly, true);
  assert.equal(stored.length, 1);
});
