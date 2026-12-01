'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Module import alone must NOT trigger any external requests or DB writes
const refresh = require('../scripts/refresh-danawa-prices');
const liveCollector = require('../scripts/collect-live-danawa-prices');
const catalogCollector = require('../scripts/collect-catalog-danawa-prices');
const phoneMatcher = require('../services/danawa-price-matcher');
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

test('GitHub Actions workflow keeps schedule disabled (commented out) while preserving PRICE_AUTO_REFRESH_ENABLED guard, manual plan default, rotation state cache, concurrency, and minimal secrets', () => {
  const ymlPath = path.resolve(__dirname, '../../.github/workflows/refresh-danawa-prices.yml');
  const yml = fs.readFileSync(ymlPath, 'utf8');
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /default:\s*'plan'/);
  assert.doesNotMatch(yml, /^\s+schedule:/m); // daily cron disabled to prevent automated Danawa requests
  assert.match(yml, /#\s*schedule:/);
  assert.match(yml, /vars\.PRICE_AUTO_REFRESH_ENABLED\s*==\s*'true'/);
  assert.match(yml, /PRICE_AUTO_REFRESH_ENABLED:\s*\$\{\{\s*vars\.PRICE_AUTO_REFRESH_ENABLED\s*\|\|\s*'false'\s*\}\}/);
  assert.match(yml, /github\.event_name\s*==\s*'workflow_dispatch'\s*\|\|\s*vars\.PRICE_AUTO_REFRESH_ENABLED\s*==\s*'true'/);
  assert.match(yml, /actions\/cache\/restore@v4/);
  assert.match(yml, /actions\/cache\/save@v4/);
  assert.match(yml, /danawa-refresh-state\.json/);
  assert.match(yml, /--sleep-ms=/);
  assert.match(yml, /default:\s*'15000'/);
  assert.match(yml, /cancel-in-progress:\s*false/);
  assert.match(yml, /timeout-minutes:/);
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

test('P1-3 & P1-4: smartphone accepts color-agnostic listing as capacity_common with original color/link while rejecting abnormal premium; catalog holds >150% abnormal premium', async () => {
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
            color: '네이비',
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

  // Smartphone returns different-color valid listing (아이스블루 vs rep_color 네이비) + abnormal 5,000,000 KRW;
  // Catalog returns 5,000,000 KRW vs 1,290,000 launch.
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

  // Smartphone: color-agnostic common policy accepts 아이스블루 as capacity_common, records original color + link, rejects 5M
  assert.equal(res.smartphone.matchedCount, 1);
  assert.equal(res.smartphone.matchedOffers[0].amount_krw, 1090000);
  assert.equal(res.smartphone.matchedOffers[0].color_scope, 'capacity_common');
  assert.equal(res.smartphone.matchedOffers[0].original_listing_color, '아이스블루');
  assert.equal(res.smartphone.matchedOffers[0].danawa_product_url, 'https://prod.danawa.com/info/?pcode=77700001');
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

test('Auto-refresh gate (PRICE_AUTO_REFRESH_ENABLED): unset/false skips scheduled runs with 0 DB/HTTP activity; true allows scheduled run; manual dispatch works when OFF', async () => {
  // 1. Unit checks for evaluateAutoRefreshGate
  const unsetGate = refresh.evaluateAutoRefreshGate({ eventName: 'schedule', enabledValue: undefined });
  assert.equal(unsetGate.shouldExecute, false);
  assert.equal(unsetGate.enabled, false);
  assert.equal(unsetGate.reason, 'AUTO_REFRESH_VAR_UNSET');

  const falseGate = refresh.evaluateAutoRefreshGate({ eventName: 'schedule', enabledValue: 'false' });
  assert.equal(falseGate.shouldExecute, false);
  assert.equal(falseGate.enabled, false);
  assert.equal(falseGate.reason, 'AUTO_REFRESH_DISABLED');

  const invalidGate = refresh.evaluateAutoRefreshGate({ eventName: 'schedule', enabledValue: '1' });
  assert.equal(invalidGate.shouldExecute, false);
  assert.equal(invalidGate.reason, 'AUTO_REFRESH_DISABLED');

  const trueGate = refresh.evaluateAutoRefreshGate({ eventName: 'schedule', enabledValue: 'true' });
  assert.equal(trueGate.shouldExecute, true);
  assert.equal(trueGate.enabled, true);
  assert.equal(trueGate.reason, 'AUTO_REFRESH_ENABLED');

  const manualOffGate = refresh.evaluateAutoRefreshGate({ eventName: 'workflow_dispatch', enabledValue: 'false' });
  assert.equal(manualOffGate.shouldExecute, true);
  assert.equal(manualOffGate.isScheduled, false);
  assert.equal(manualOffGate.reason, 'MANUAL_EXECUTION');

  // 2. End-to-end runDanawaPriceRefresh with --scheduled + unset / false -> 0 DB queries, 0 HTTP calls, 0 writes
  let dbQueried = 0;
  let httpCalls = 0;
  let writes = 0;
  const untouchedDb = {
    getDialect: () => 'postgres',
    models: {
      price_observations: { create: async () => { writes += 1; } },
      catalog_price_observations: { create: async () => { writes += 1; } },
    },
    async query() {
      dbQueried += 1;
      return [[]];
    },
  };

  const scheduledApplyArgs = refresh.parseRefreshArgs([
    '--scheduled', '--live', '--apply', '--target-db=postgres',
    '--categories=smartphone', '--sleep-ms=0',
    '--terms-confirmed-ref=SCHEDULE-AUTO-REFRESH-TERMS',
    '--permission-ref=SCHEDULE-AUTO-REFRESH-ENABLED',
  ]);

  const skippedUnset = await refresh.runDanawaPriceRefresh(scheduledApplyArgs, {
    db: untouchedDb,
    env: { GITHUB_EVENT_NAME: 'schedule' },
    searchFn: async () => { httpCalls += 1; return { items: [] }; },
  });
  assert.equal(skippedUnset.status, 'skipped_auto_refresh_disabled');
  assert.equal(skippedUnset.skipped, true);
  assert.equal(skippedUnset.skipReason, 'AUTO_REFRESH_VAR_UNSET');
  assert.equal(skippedUnset.executedLiveRequest, false);
  assert.equal(skippedUnset.dbWritesAttempted, 0);
  assert.equal(dbQueried, 0);
  assert.equal(httpCalls, 0);
  assert.equal(writes, 0);

  const skippedFalse = await refresh.runDanawaPriceRefresh(scheduledApplyArgs, {
    db: untouchedDb,
    env: { GITHUB_EVENT_NAME: 'schedule', PRICE_AUTO_REFRESH_ENABLED: 'false' },
    searchFn: async () => { httpCalls += 1; return { items: [] }; },
  });
  assert.equal(skippedFalse.status, 'skipped_auto_refresh_disabled');
  assert.equal(skippedFalse.skipReason, 'AUTO_REFRESH_DISABLED');
  assert.equal(dbQueried, 0);
  assert.equal(httpCalls, 0);
  assert.equal(writes, 0);

  // 3. Scheduled with PRICE_AUTO_REFRESH_ENABLED=true passes gate and runs
  const enabledDb = {
    getDialect: () => 'postgres',
    async query(sql, qOpts) {
      const wrap = rows => (qOpts?.type ? rows : [rows]);
      if (sql.includes('current_database()')) return wrap([{ name: 'postgres' }]);
      if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
      if (sql.includes('FROM smartphones s')) {
        return wrap([{
          smartphone_id: 1, brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N',
          variant_id: 101, storage_gb: 256, ram_gb: 12, color: '네이비', launch_price_krw: 1155000,
        }]);
      }
      return wrap([]);
    },
  };
  const scheduledDryArgs = refresh.parseRefreshArgs([
    '--scheduled', '--live', '--dry-run', '--categories=smartphone', '--sleep-ms=0',
    '--terms-confirmed-ref=SCHEDULE-AUTO-REFRESH-TERMS',
  ]);
  const enabledRes = await refresh.runDanawaPriceRefresh(scheduledDryArgs, {
    db: enabledDb,
    env: { GITHUB_EVENT_NAME: 'schedule', PRICE_AUTO_REFRESH_ENABLED: 'true' },
    searchFn: async () => {
      httpCalls += 1;
      return { items: [{ productCode: '99100001', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제 실버 쉐도우', minPrice: 1050000, maker: '삼성전자' }] };
    },
  });
  assert.equal(enabledRes.status, 'success');
  assert.equal(enabledRes.autoRefreshGate.shouldExecute, true);
  assert.equal(enabledRes.autoRefreshGate.enabled, true);
  assert.equal(httpCalls, 1);
  assert.equal(enabledRes.persistence.smartphone.applied, false);

  // 4. Manual workflow_dispatch plan runs cleanly even when PRICE_AUTO_REFRESH_ENABLED=false, with 0 HTTP & 0 writes
  const manualPlanRes = await refresh.runDanawaPriceRefresh(
    refresh.parseRefreshArgs(['--categories=smartphone']),
    {
      db: enabledDb,
      env: { GITHUB_EVENT_NAME: 'workflow_dispatch', PRICE_AUTO_REFRESH_ENABLED: 'false' },
    }
  );
  assert.equal(manualPlanRes.mode, 'plan');
  assert.equal(manualPlanRes.status, 'success');
  assert.equal(manualPlanRes.executedLiveRequest, false);
  assert.equal(manualPlanRes.dbWritesAttempted, 0);
});

test('Smartphone color-agnostic matching accepts different colors & same-base Samsung SKU with original color/link while blocking similar models & disqualifiers', () => {
  const s25Variant = {
    variant_id: '90001001',
    smartphone_id: '90000124',
    brand: 'samsung',
    model_name: 'Galaxy S25',
    domestic_model_number: 'SM-S931N',
    storage_gb: 256,
    ram_gb: 12,
    color: '네이비',
    launch_price_krw: 1155000,
  };

  const commonOpts = {
    requireDomesticModelNumber: false,
    allowSpecificColorAsCommon: true,
    forceCapacityCommon: true,
  };

  // Different color (실버 쉐도우 vs 네이비) + full domestic color SKU SM-S931NZSEKOO -> accepted as capacity_common
  const diffColorMatch = phoneMatcher.matchDanawaItemToVariant({
    productCode: '77755501',
    productName: '삼성전자 갤럭시 S25 SM-S931NZSEKOO 12GB 256GB 자급제 실버 쉐도우',
    minPrice: 1080000,
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=77755501',
    maker: '삼성전자',
  }, s25Variant, commonOpts);
  assert.equal(diffColorMatch.matched, true);
  assert.equal(diffColorMatch.matchDetails.colorScope, 'capacity_common');
  assert.equal(diffColorMatch.matchDetails.originalListingColor, '실버 쉐도우');

  const refPrice = phoneSync.buildDanawaReferencePrice(diffColorMatch, s25Variant, { isMock: false });
  assert.equal(refPrice.color_scope, 'capacity_common');
  assert.equal(refPrice.original_listing_color, '실버 쉐도우');
  assert.equal(refPrice.danawa_product_url, 'https://prod.danawa.com/info/?pcode=77755501');
  const obsPayload = phoneSync.mapDanawaReferenceToObservationPayload(refPrice, s25Variant);
  assert.match(obsPayload.conditions_text, /\[color_origin:실버 쉐도우\]/);
  assert.match(obsPayload.conditions_text, /\[scope:capacity_common\]/);
  assert.equal(obsPayload.source_url, 'https://prod.danawa.com/info/?pcode=77755501');

  // Similar-name other models must be strictly blocked
  const plusReject = phoneMatcher.matchDanawaItemToVariant({
    productCode: '77755502',
    productName: '삼성전자 갤럭시 S25+ SM-S936N 256GB 자급제 실버',
    minPrice: 1290000,
    maker: '삼성전자',
  }, s25Variant, commonOpts);
  assert.equal(plusReject.matched, false);

  const ultraReject = phoneMatcher.matchDanawaItemToVariant({
    productCode: '77755503',
    productName: '삼성전자 갤럭시 S25 울트라 256GB 자급제 블랙',
    minPrice: 1590000,
    maker: '삼성전자',
  }, s25Variant, commonOpts);
  assert.equal(ultraReject.matched, false);

  // Used / carrier / overseas / wrong storage / wrong RAM must be strictly blocked
  for (const badTitle of [
    '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제 중고 민트급',
    '삼성전자 갤럭시 S25 SM-S931N 256GB SKT 번호이동 선택약정',
    '삼성전자 갤럭시 S25 256GB 자급제 해외직구 글로벌판',
    '삼성전자 갤럭시 S25 SM-S931N 512GB 자급제 블랙',
    '삼성전자 갤럭시 S25 SM-S931N 16GB/256GB 자급제 블랙',
  ]) {
    const res = phoneMatcher.matchDanawaItemToVariant({
      productCode: '77755509',
      productName: badTitle,
      minPrice: 1050000,
      maker: '삼성전자',
    }, s25Variant, commonOpts);
    assert.equal(res.matched, false, `Expected rejection for: ${badTitle}`);
  }
});

test('Laptop CPU/GPU strict verification blocks 226V vs 228V, Arc 130V vs Arc 140V, RTX mismatches, and ambiguous configs', () => {
  const book5Pro226v = {
    sku_id: '501',
    model_id: '501',
    category_code: 'laptop',
    brand: 'Samsung',
    model_name: 'Galaxy Book5 Pro 14',
    model_number: 'NT940XHA-KC51G',
    manufacturer_part_number: 'NT940XHA-KC51G',
    ram_gb: 16,
    storage_gb: 512,
    options_json: { cpu: 'Intel Core Ultra 5 226V', gpu: 'Intel Arc Graphics' },
    specs_json: { cpu: 'Intel Core Ultra 5 226V', gpu: 'Intel Arc Graphics' },
  };

  const mkLaptopItem = (productCode, productName, minPrice, maker) => ({
    productCode,
    productName,
    minPrice,
    danawaProductUrl: `https://prod.danawa.com/info/?pcode=${productCode}`,
    category: '860|869',
    maker,
  });

  // Valid 226V + Arc 130V passes
  const ok226v = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66001', '삼성전자 갤럭시북5 프로 14 NT940XHA-KC51G 코어 울트라5 226V Arc 130V 16GB 512GB', 1790000, '삼성전자'),
    book5Pro226v
  );
  assert.equal(ok226v.matched, true);

  // 226V vs 228V MUST be blocked
  const mismatch228v = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66002', '삼성전자 갤럭시북5 프로 14 NT940XHA-KC51G 코어 울트라5 228V 16GB 512GB', 1890000, '삼성전자'),
    book5Pro226v
  );
  assert.equal(mismatch228v.matched, false);
  assert.equal(mismatch228v.exclusionCategory, 'cpu_mismatch');
  assert.match(mismatch228v.reasons[0], /226V.*228V/);

  // Arc 130V (implied by 226V) vs Arc 140V MUST be blocked
  const mismatchArc140v = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66003', '삼성전자 갤럭시북5 프로 14 NT940XHA-KC51G 코어 울트라5 226V Arc 140V 16GB 512GB', 1850000, '삼성전자'),
    book5Pro226v
  );
  assert.equal(mismatchArc140v.matched, false);
  assert.equal(mismatchArc140v.exclusionCategory, 'gpu_mismatch');
  assert.match(mismatchArc140v.reasons[0], /130V.*140V/);

  // Ambiguous multi-CPU listing ("226V/228V") MUST be blocked
  const ambiguousCpu = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66004', '삼성전자 갤럭시북5 프로 14 NT940XHA-KC51G 226V/228V 16GB 512GB', 1790000, '삼성전자'),
    book5Pro226v
  );
  assert.equal(ambiguousCpu.matched, false);
  assert.equal(ambiguousCpu.exclusionCategory, 'cpu_ambiguous');

  // Zenbook S 14 (258V + Arc 140V): Arc 130V MUST be blocked; 258V + Arc 140V passes
  const zenbook258v = {
    sku_id: '502',
    model_id: '502',
    category_code: 'laptop',
    brand: 'ASUS',
    model_name: 'ASUS Zenbook S 14',
    model_number: 'UX5406SA-PV153W',
    manufacturer_part_number: 'UX5406SA-PV153W',
    ram_gb: 32,
    storage_gb: 1024,
    options_json: { cpu: 'Intel Core Ultra 7 258V', gpu: 'Intel Arc 140V' },
    specs_json: { cpu: 'Intel Core Ultra 7 258V', gpu: 'Intel Arc 140V' },
  };
  const zenbookBadArc = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66005', 'ASUS 젠북 S 14 UX5406SA-PV153W 울트라7 258V Arc 130V 32GB 1TB', 2190000, 'ASUS'),
    zenbook258v
  );
  assert.equal(zenbookBadArc.matched, false);
  assert.equal(zenbookBadArc.exclusionCategory, 'gpu_mismatch');

  const zenbookOk = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66006', 'ASUS 젠북 S 14 UX5406SA-PV153W 울트라7 258V Arc 140V 32GB 1TB', 2190000, 'ASUS'),
    zenbook258v
  );
  assert.equal(zenbookOk.matched, true);

  // Gaming laptop RTX 4060 vs RTX 4070 & iGPU laptop vs RTX 4050 MUST be blocked
  const victus4060 = {
    sku_id: '503',
    model_id: '503',
    category_code: 'laptop',
    brand: 'HP',
    model_name: 'HP Victus 16',
    model_number: '16-r0094TX',
    manufacturer_part_number: '16-r0094TX',
    ram_gb: 16,
    storage_gb: 512,
    options_json: { cpu: 'Intel Core i5-13500HX', gpu: 'NVIDIA GeForce RTX 4060' },
    specs_json: { cpu: 'Intel Core i5-13500HX', gpu: 'NVIDIA GeForce RTX 4060' },
  };
  const victusWrongGpu = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66007', 'HP 빅터스 16 16-r0094TX i5-13500HX RTX4070 16GB 512GB', 1590000, 'HP'),
    victus4060
  );
  assert.equal(victusWrongGpu.matched, false);
  assert.equal(victusWrongGpu.exclusionCategory, 'gpu_mismatch');

  const igpuWithRtx = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66008', '삼성전자 갤럭시북5 프로 14 NT940XHA-KC51G 코어 울트라5 226V RTX 4050 16GB 512GB', 1990000, '삼성전자'),
    book5Pro226v
  );
  assert.equal(igpuWithRtx.matched, false);
  assert.equal(igpuWithRtx.exclusionCategory, 'gpu_mismatch');

  // Unclear CPU without exact config MPN (series-only model_number 17Z90T) MUST be blocked
  const gramSeriesOnly = {
    sku_id: '504',
    model_id: '504',
    category_code: 'laptop',
    brand: 'LG',
    model_name: 'LG gram 17 (2025)',
    model_number: '17Z90T',
    manufacturer_part_number: '17Z90T-GA5SK',
    ram_gb: 16,
    storage_gb: 512,
    options_json: { cpu: 'Intel Core Ultra 5 225H', gpu: 'Intel Arc Graphics' },
    specs_json: { cpu: 'Intel Core Ultra 5 225H', gpu: 'Intel Arc Graphics' },
  };
  const unclearCpu = catalogSync.matchDanawaItemToCatalogSku(
    mkLaptopItem('66009', 'LG전자 그램 17 17Z90T 16GB 512GB', 1890000, 'LG전자'),
    gramSeriesOnly
  );
  assert.equal(unclearCpu.matched, false);
  assert.equal(unclearCpu.exclusionCategory, 'cpu_missing');
});

test('Request control: default 15s interval, strict max concurrency=1, actual HTTP attempt counting, same-run dedupe cache, and 403/429 halt', async () => {
  // Default sleepMs is 15000ms (15s)
  assert.equal(refresh.DEFAULT_SLEEP_MS, 15000);
  assert.equal(refresh.parseRefreshArgs([]).sleepMs, 15000);
  assert.equal(refresh.parseRefreshArgs(['--sleep-ms=20000']).sleepMs, 20000);

  const sleepCalls = [];
  let inFlight = 0;
  let peakInFlight = 0;
  let actualHttpCalls = 0;

  const runner = refresh.createBoundedSearchRunner({
    maxRequests: 5,
    maxRuntimeMs: 60000,
    sleepMs: 15000,
    startedAtMs: Date.now(),
    sleepFn: async ms => { sleepCalls.push(ms); },
    searchFn: async ({ query }) => {
      actualHttpCalls += 1;
      inFlight += 1;
      if (inFlight > peakInFlight) peakInFlight = inFlight;
      await new Promise(resolve => setTimeout(resolve, 10));
      inFlight -= 1;
      if (query === 'fail-timeout') {
        throw Object.assign(new Error('timeout'), { code: 'TIMEOUT' });
      }
      return { items: [{ productCode: '123', productName: query, minPrice: 100000 }] };
    },
  });

  // Launch concurrent searches (including duplicate query and a transient error)
  const [r1, r2, r3, r4] = await Promise.allSettled([
    runner.search('query-A', 10),
    runner.search('query-B', 10),
    runner.search('query-A', 10), // duplicate -> hits cache after query-A finishes
    runner.search('fail-timeout', 10), // failed HTTP attempt still counted!
  ]);
  assert.equal(r1.status, 'fulfilled');
  assert.equal(r2.status, 'fulfilled');
  assert.equal(r3.status, 'fulfilled');
  assert.equal(r4.status, 'rejected');

  // Extra cache hit for query-B
  await runner.search('query-B', 10);

  const stats = runner.getStats();
  assert.equal(peakInFlight, 1); // strictly 1 concurrent HTTP request
  assert.equal(stats.maxConcurrentObserved, 1);
  assert.equal(actualHttpCalls, 3); // query-A, query-B, fail-timeout (NOT cached duplicates)
  assert.equal(stats.httpAttempts, 3);
  assert.equal(stats.requestsUsed, 3);
  assert.equal(stats.cacheHits, 2); // duplicate query-A + duplicate query-B
  assert.deepEqual(sleepCalls, [15000, 15000]); // 15s sleep before 2nd and 3rd HTTP attempts
  assert.equal(stats.sleepIntervalsApplied, 2);

  // HTTP 403 immediate halt verification
  let callsAfter403 = 0;
  const runner403 = refresh.createBoundedSearchRunner({
    maxRequests: 10,
    maxRuntimeMs: 60000,
    sleepMs: 15000,
    startedAtMs: Date.now(),
    sleepFn: async () => {},
    searchFn: async () => {
      callsAfter403 += 1;
      throw Object.assign(new Error('Forbidden'), { upstreamResult: { httpStatus: 403 } });
    },
  });
  await assert.rejects(() => runner403.search('first-403', 10));
  const blockedSkip = await runner403.search('second-should-skip', 10);
  assert.equal(blockedSkip.skipped, true);
  assert.equal(callsAfter403, 1);
  assert.equal(runner403.getStats().externalBlocked, true);
  assert.equal(runner403.getStats().blockReason, 'EXTERNAL_BLOCKED:403');
});

test('254-group persistent rotation state: partial batch prioritizes unprocessed groups on next run and tracks failed/held states without DB schema changes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danawa-rot-state-'));
  const stateFile = path.join(tmpDir, 'danawa-refresh-state.json');

  try {
    const queriedModelsRun1 = [];
    const queriedModelsRun2 = [];

    const mockDb = {
      getDialect: () => 'postgres',
      async query(sql, qOpts) {
        const wrap = rows => (qOpts?.type ? rows : [rows]);
        if (sql.includes('information_schema.columns')) return wrap([{ column_name: 'review_status' }]);
        if (sql.includes('FROM smartphones s')) {
          return wrap([
            { smartphone_id: 1, brand: 'samsung', model_name: 'Galaxy S25', domestic_model_number: 'SM-S931N', variant_id: 1001, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1155000 },
            { smartphone_id: 2, brand: 'samsung', model_name: 'Galaxy S25+', domestic_model_number: 'SM-S936N', variant_id: 1002, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1353000 },
            { smartphone_id: 3, brand: 'samsung', model_name: 'Galaxy S25 Ultra', domestic_model_number: 'SM-S938N', variant_id: 1003, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1698400 },
            { smartphone_id: 4, brand: 'samsung', model_name: 'Galaxy Z Flip7', domestic_model_number: 'SM-F766N', variant_id: 1004, storage_gb: 256, ram_gb: 12, color: '블랙', launch_price_krw: 1485000 },
          ]);
        }
        return wrap([]);
      },
    };

    // Run 1: max-requests=2 processes first 2 of 4 groups (SM-F766N fails with TIMEOUT, SM-S931N succeeds)
    const run1 = await refresh.runDanawaPriceRefresh(
      refresh.parseRefreshArgs([
        '--live', '--dry-run', '--categories=smartphone',
        '--max-queries-per-group=1', '--max-requests=2', '--sleep-ms=0',
        `--state-file=${stateFile}`,
        '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
      ]),
      {
        db: mockDb,
        searchFn: async ({ query }) => {
          queriedModelsRun1.push(query);
          if (query.includes('SM-S931N')) {
            return { items: [{ productCode: '80001', productName: '삼성전자 갤럭시 S25 SM-S931N 256GB 자급제 실버', minPrice: 1090000, maker: '삼성전자' }] };
          }
          if (query.includes('SM-F766N')) {
            throw Object.assign(new Error('Upstream timeout'), { code: 'TIMEOUT' });
          }
          return { items: [] };
        },
      }
    );

    assert.equal(run1.status, 'incomplete');
    assert.equal(run1.progress.processedTargets, 2);
    assert.equal(run1.progress.unprocessedTargets, 2);
    assert.equal(run1.rotationState.enabled, true);
    assert.equal(run1.rotationState.cycleNumber, 1);
    assert.equal(run1.rotationState.countsByStatus.completed, 1);
    assert.equal(run1.rotationState.countsByStatus.failed, 1);
    assert.equal(run1.rotationState.unprocessedInCycleAfterRun, 2);
    assert.equal(fs.existsSync(stateFile), true);

    // Run 2: reloads persisted state file -> MUST prioritize the 2 unprocessed groups (SM-S936N, SM-S938N) FIRST
    const run2 = await refresh.runDanawaPriceRefresh(
      refresh.parseRefreshArgs([
        '--live', '--dry-run', '--categories=smartphone',
        '--max-queries-per-group=1', '--max-requests=2', '--sleep-ms=0',
        `--state-file=${stateFile}`,
        '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
      ]),
      {
        db: mockDb,
        searchFn: async ({ query }) => {
          queriedModelsRun2.push(query);
          if (query.includes('SM-S936N')) {
            return { items: [{ productCode: '80002', productName: '삼성전자 갤럭시 S25+ SM-S936N 256GB 자급제 실버', minPrice: 1290000, maker: '삼성전자' }] };
          }
          if (query.includes('SM-S938N')) {
            return { items: [{ productCode: '80003', productName: '삼성전자 갤럭시 S25 울트라 SM-S938N 256GB 자급제 블랙', minPrice: 1590000, maker: '삼성전자' }] };
          }
          return { items: [] };
        },
      }
    );

    // Zero overlap between Run 1's 2 processed groups (SM-F766N, SM-S931N) and Run 2's 2 unprocessed groups (SM-S936N, SM-S938N)!
    assert.equal(queriedModelsRun2.some(q => q.includes('SM-S931N') || q.includes('SM-F766N')), false);
    assert.equal(queriedModelsRun2.some(q => q.includes('SM-S936N')), true);
    assert.equal(queriedModelsRun2.some(q => q.includes('SM-S938N')), true);
    assert.equal(run2.rotationState.unprocessedInCycleAfterRun, 0);
    assert.equal(run2.rotationState.countsByStatus.completed, 3);
    assert.equal(run2.rotationState.countsByStatus.failed, 1);

    // Run 3: all unprocessed are done -> failed group (SM-F766N) is retried BEFORE already-completed groups
    const queriedModelsRun3 = [];
    const run3 = await refresh.runDanawaPriceRefresh(
      refresh.parseRefreshArgs([
        '--live', '--dry-run', '--categories=smartphone',
        '--max-queries-per-group=1', '--max-requests=1', '--sleep-ms=0',
        `--state-file=${stateFile}`,
        '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
      ]),
      {
        db: mockDb,
        searchFn: async ({ query }) => {
          queriedModelsRun3.push(query);
          return { items: [{ productCode: '80004', productName: '삼성전자 갤럭시 Z 플립7 SM-F766N 256GB 자급제 블랙', minPrice: 1390000, maker: '삼성전자' }] };
        },
      }
    );
    assert.equal(queriedModelsRun3.length, 1);
    assert.match(queriedModelsRun3[0], /SM-F766N/);
    assert.equal(run3.rotationState.countsByStatus.completed, 4);
    assert.equal(run3.rotationState.countsByStatus.failed, 0);

    // Run 4: all 4 groups completed in cycle 1 -> automatically advances to cycle 2!
    const run4 = await refresh.runDanawaPriceRefresh(
      refresh.parseRefreshArgs([
        '--live', '--dry-run', '--categories=smartphone',
        '--max-queries-per-group=1', '--max-requests=1', '--sleep-ms=0',
        `--state-file=${stateFile}`,
        '--terms-confirmed-ref=DANAWA-TERMS-2026-11-23',
      ]),
      {
        db: mockDb,
        searchFn: async () => ({ items: [] }),
      }
    );
    assert.equal(run4.rotationState.cycleNumber, 2);
    assert.equal(run4.rotationState.cycleAdvanced, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
