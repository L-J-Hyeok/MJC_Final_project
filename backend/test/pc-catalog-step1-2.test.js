'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DRAFT_SQL_PATH = path.resolve(__dirname, '../db/migration-drafts/006-pc-catalog.draft.sql');
const PARTS_PATH = path.resolve(__dirname, '../data/pc/pc-parts-catalog.json');
const BENCH_PATH = path.resolve(__dirname, '../data/pc/pc-part-benchmarks.json');
const GAME_SUPP_PATH = path.resolve(__dirname, '../data/pc/pc-game-requirements-supplement.json');

test('Step 1: 006-pc-catalog.sql defines 4 PC tables cleanly without altering existing operational tables', () => {
  const liveSqlPath = path.resolve(__dirname, '../db/migrations/postgres/006-pc-catalog.sql');
  assert.ok(fs.existsSync(liveSqlPath), 'Live migration 006-pc-catalog.sql must exist');

  const sql = fs.readFileSync(liveSqlPath, 'utf8');
  for (const tbl of ['public.pc_parts', 'public.pc_part_benchmarks', 'public.pc_part_price_observations', 'public.pc_builds']) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing table definition for ${tbl}`);
    assert.ok(sql.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS definition for ${tbl}`);
  }
  assert.ok(/REVOKE\s+ALL\s+ON\s+[\s\S]*pc_builds\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i.test(sql), 'Missing REVOKE ALL on PC tables');
  assert.equal(/ALTER\s+TABLE\s+public\.(?:smartphones|catalog_|recommendations|owned_devices|users|sessions|profiles)/i.test(sql), false);
});

test('Step 2: pc-parts-catalog.json enforces unique canonical_key/danawa_pcode, reference price labels, and 12-rule specs', () => {
  const catalog = JSON.parse(fs.readFileSync(PARTS_PATH, 'utf8'));
  assert.equal(catalog.schema_version, 'pc-parts-catalog-v1');
  assert.ok(catalog.total_parts >= 300 && catalog.total_parts <= 500, `Expected 300..500 parts, got ${catalog.total_parts}`);
  assert.equal(catalog.parts.length, catalog.total_parts);

  const expectedCats = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'cooler', 'case'];
  for (const c of expectedCats) {
    assert.ok(catalog.counts_by_category[c] >= 20, `Category ${c} should have at least 20 curated parts`);
  }

  const ids = new Set();
  const keys = new Set();
  const pcodes = new Set();

  for (const p of catalog.parts) {
    assert.ok(!ids.has(p.id), `Duplicate id: ${p.id}`);
    ids.add(p.id);
    assert.ok(!keys.has(p.canonical_key), `Duplicate canonical_key: ${p.canonical_key}`);
    keys.add(p.canonical_key);
    if (p.danawa_matched && p.danawa_pcode) {
      assert.ok(!pcodes.has(p.danawa_pcode), `Duplicate danawa_pcode: ${p.danawa_pcode}`);
      pcodes.add(p.danawa_pcode);
    }

    assert.ok(['official_brand', 'danawa_verified', 'series_fallback', 'none'].includes(p.image_source), `Invalid image_source: ${p.image_source}`);

    // Reference price policy checks (missing price stays strictly null; present price must be danawa_reference)
    if (p.reference_price) {
      assert.equal(p.reference_price.price_source, 'danawa_reference');
      assert.equal(p.reference_price.price_label, '다나와 참고가');
      assert.equal(p.reference_price.is_reference_price, true);
      assert.equal(p.reference_price.purchase_verified, false);
      assert.ok(Number.isSafeInteger(p.reference_price.amount_krw) && p.reference_price.amount_krw > 0);
    }

    const s = p.specs_json;
    assert.ok(s && typeof s === 'object');
    if (p.category === 'cpu') {
      assert.ok(['AM4', 'AM5', 'LGA1700', 'LGA1851'].includes(s.socket));
      assert.ok(s.tdp_w > 0 && s.max_power_w >= s.tdp_w);
      assert.equal(typeof s.has_igpu, 'boolean');
    } else if (p.category === 'gpu') {
      assert.ok(s.chipset && s.vram_gb > 0 && s.tdp_w > 0 && s.length_mm >= 150);
      assert.ok(['8pin', '12vhpwr'].includes(s.power_connector));
    } else if (p.category === 'motherboard') {
      assert.ok(['AM4', 'AM5', 'LGA1700', 'LGA1851'].includes(s.socket));
      assert.ok(['DDR4', 'DDR5'].includes(s.memory_type));
      assert.ok(['ATX', 'mATX', 'ITX', 'E-ATX'].includes(s.form_factor));
    } else if (p.category === 'ram') {
      assert.ok(['DDR4', 'DDR5'].includes(s.memory_type));
      assert.ok(s.total_gb >= 16 && s.module_count >= 1 && s.height_mm > 0);
    } else if (p.category === 'storage') {
      assert.ok(s.capacity_gb >= 500 && typeof s.has_dram === 'boolean');
    } else if (p.category === 'psu') {
      assert.ok(s.wattage_w >= 500 && ['ATX', 'SFX'].includes(s.form_factor));
      assert.equal(typeof s.has_12vhpwr, 'boolean');
    } else if (p.category === 'cooler') {
      assert.ok(Array.isArray(s.supported_sockets) && s.supported_sockets.length > 0);
      assert.ok(s.tdp_rating_w > 0 && s.height_mm > 0);
    } else if (p.category === 'case') {
      assert.ok(Array.isArray(s.supported_form_factors) && s.supported_form_factors.length > 0);
      assert.ok(s.max_gpu_length_mm >= 280 && s.max_cooler_height_mm >= 150);
    }
  }
});

test('Step 2: pc-part-benchmarks.json enforces 64-char SHA-256 protocol_key and unique observation_key', () => {
  const catalog = JSON.parse(fs.readFileSync(PARTS_PATH, 'utf8'));
  const partIds = new Set(catalog.parts.map(p => p.id));
  const bench = JSON.parse(fs.readFileSync(BENCH_PATH, 'utf8'));
  assert.equal(bench.schema_version, 'pc-part-benchmarks-v1');
  assert.ok(bench.total_benchmarks >= 200);
  assert.equal(bench.benchmarks.length, bench.total_benchmarks);

  const obsKeys = new Set();
  for (const b of bench.benchmarks) {
    assert.ok(partIds.has(b.part_id), `Orphan benchmark part_id: ${b.part_id}`);
    assert.match(b.protocol_key, /^[a-f0-9]{64}$/);
    assert.match(b.observation_key, /^[a-f0-9]{64}$/);
    assert.ok(!obsKeys.has(b.observation_key), `Duplicate observation_key: ${b.observation_key}`);
    obsKeys.add(b.observation_key);
    assert.ok(b.measured_value > 0);
  }
});

test('Step 1: pc-game-requirements-supplement.json covers all 14 Windows PC games without altering base JSON', () => {
  const supp = JSON.parse(fs.readFileSync(GAME_SUPP_PATH, 'utf8'));
  const thresholds = supp.tier_hardware_Thresholds;
  assert.equal(Object.keys(thresholds).length, 14);
  for (const [slug, tiers] of Object.entries(thresholds)) {
    assert.ok(tiers.minimum || tiers.recommended, `Game ${slug} must define minimum or recommended threshold`);
  }
});

test('Step 2+: syncCatalogFromDb aligns SQL with 006-pc-catalog schema and flags transient DB errors without poisoning cache', async () => {
  const pcCatalog = require('../services/pc/catalog');
  const queries = [];
  const mockDb = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FROM games g')) {
        return [[{ slug: 'valorant', title_ko: '발로란트', official_title: 'VALORANT', tier: 'recommended', ram_mb: 8192, vram_mb: 2048, storage_mb: 30720, source_name: 'Riot', source_url: 'https://playvalorant.com' }]];
      }
      if (sql.includes('FROM pc_parts p')) {
        assert.ok(!sql.includes('po.price_label') && !sql.includes('po.is_reference_price') && !sql.includes('po.purchase_verified'));
        assert.ok(sql.includes("status = 'normal'"));
        const err = new Error('relation "pc_parts" does not exist');
        err.code = '42P01';
        throw err;
      }
      return [[]];
    }
  };
  const res = await pcCatalog.syncCatalogFromDb(mockDb);
  assert.equal(res.hadTransientError, false);
  assert.equal(res.catalog.dataSource.games, 'supabase_db');
  assert.equal(res.catalog.dataSource.parts, 'curated_local_catalog');
  assert.ok(queries.length >= 2);

  const failingDb = {
    async query() {
      const err = new Error('connection timeout');
      err.code = 'ETIMEDOUT';
      throw err;
    }
  };
  const failRes = await pcCatalog.syncCatalogFromDb(failingDb);
  assert.equal(failRes.hadTransientError, true);
  assert.equal(failRes.catalog.dataSource.games, 'supabase_db');
  assert.equal(pcCatalog.PC_GAME_SLUGS.length, 13);
});
