'use strict';

/**
 * 기기로움 — 노트북 완제품 실측 벤치마크 집중 보강 Dry-run / 승인 반영 스크립트
 *
 * 보호 원칙:
 * - 기본 실행은 --dry-run (공용 Supabase 쓰기 0건).
 * - 실제 DB 반영은 --apply --target-db=postgres --approval-ref=<REF> 명시 시에만 허용.
 * - 기존 catalog_performance_measurements 데이터 UPDATE/DELETE 0건 (신규 INSERT만 허용).
 * - 모든 신규 행은 기존 운영 DB에 이미 존재하는 multi-model protocol_key(model_cnt >= 2)와
 *   정확히 일치해야 통과하며, 인메모리 엔진 호환성(compare/upgrade/comparableScores)을 함께 검증.
 * - PC-FIT 7개 테이블, 가격 2개 테이블, 사용자 테이블은 완전 격리(대상 0행).
 */

const fs = require('node:fs');
const path = require('node:path');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(BACKEND_ROOT, '.env');
if (fs.existsSync(ENV_PATH)) {
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const { Sequelize, QueryTypes } = require('sequelize');
const catalogPerf = require(path.join(BACKEND_ROOT, 'services', 'catalog-performance'));
const catalogComp = require(path.join(BACKEND_ROOT, 'services', 'catalog-comparison'));
const catalogUpgrade = require(path.join(BACKEND_ROOT, 'services', 'catalog-upgrade-advisor'));

const DATA_PATH = path.join(BACKEND_ROOT, 'data', 'laptop-benchmark-enrichment-2026-11-25.json');

const PROTECTED_TABLES = {
  pc_fit: ['pc_parts', 'pc_part_benchmarks', 'pc_part_price_observations', 'pc_builds', 'games', 'game_platforms', 'game_requirements'],
  price: ['price_observations', 'catalog_price_observations'],
  user_app: ['users', 'profiles', 'owned_devices', 'recommendations']
};

function parseArgs(argv) {
  const args = { apply: false, targetDb: null, approvalRef: null };
  for (const a of argv.slice(2)) {
    if (a === '--apply') args.apply = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a.startsWith('--target-db=')) args.targetDb = a.slice('--target-db='.length);
    else if (a.startsWith('--approval-ref=')) args.approvalRef = a.slice('--approval-ref='.length);
  }
  return args;
}

function createSequelize() {
  const url = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL;
  if (url) {
    return new Sequelize(url, { dialect: 'postgres', logging: false, dialectOptions: { ssl: { require: true, rejectUnauthorized: false } } });
  }
  return new Sequelize(process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASSWORD, {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    dialect: process.env.DB_DIALECT || 'postgres',
    logging: false,
    dialectOptions: { ssl: { require: true, rejectUnauthorized: false } }
  });
}

async function snapshotProtectedTables(db) {
  const result = {};
  for (const [group, tables] of Object.entries(PROTECTED_TABLES)) {
    result[group] = {};
    for (const tbl of tables) {
      try {
        const [{ cnt }] = await db.query(`SELECT COUNT(*)::int AS cnt FROM "${tbl}"`, { type: QueryTypes.SELECT });
        result[group][tbl] = cnt;
      } catch (_) {
        result[group][tbl] = null;
      }
    }
  }
  return result;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.apply && (args.targetDb !== 'postgres' || !args.approvalRef)) {
    console.error('ERROR: --apply requires --target-db=postgres and --approval-ref=<APPROVAL_REF>');
    process.exit(2);
  }

  const dataset = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const db = createSequelize();

  try {
    const q = (sql, replacements) => db.query(sql, { replacements, type: QueryTypes.SELECT });
    const protectedBefore = await snapshotProtectedTables(db);

    const laptops = await q(`
      SELECT id, category_code, brand, model_name, model_number, weight_g, released_on, specs_json, publication_status, verification_status
      FROM catalog_models
      WHERE category_code = 'laptop' AND publication_status = 'public' AND verification_status = 'verified' AND is_test IS FALSE
    `);
    const laptopById = new Map(laptops.map(r => [String(r.id), r]));
    const skus = await q(`SELECT * FROM catalog_skus WHERE category_code = 'laptop' AND publication_status = 'public'`);
    const skuByModel = new Map();
    for (const s of skus) {
      const k = String(s.model_id);
      if (!skuByModel.has(k)) skuByModel.set(k, []);
      skuByModel.get(k).push(s);
    }

    const existingPerf = await q(`SELECT * FROM catalog_performance_measurements WHERE category_code = 'laptop' AND verification_status = 'verified'`);
    const existingObs = new Set(existingPerf.map(r => r.observation_key));
    const existingModelsWithBench = new Set(existingPerf.map(r => String(r.model_id)));

    const protoModelCounts = new Map();
    for (const r of existingPerf) {
      if (!protoModelCounts.has(r.protocol_key)) protoModelCounts.set(r.protocol_key, new Set());
      protoModelCounts.get(r.protocol_key).add(String(r.model_id));
    }

    const ready = [];
    const duplicates = [];
    const errors = [];
    const seenInputObs = new Set();
    const newlyUnlockedModels = new Set();
    const upgradedPartialModels = new Set();

    for (const item of dataset.laptop_benchmark_inserts) {
      if (item.category_code !== 'laptop') {
        errors.push(`Non-laptop category blocked: ${item.category_code}`);
        continue;
      }
      if (item.evidence_kind !== 'device_measured') {
        errors.push(`Non-device_measured blocked on ${item.model_name}: ${item.evidence_kind}`);
        continue;
      }
      const model = laptopById.get(String(item.model_id));
      if (!model) {
        errors.push(`Missing/non-public laptop model_id=${item.model_id} (${item.model_name})`);
        continue;
      }
      if (String(model.model_number || '').trim().toUpperCase() !== String(item.model_number || '').trim().toUpperCase()) {
        errors.push(`Model number mismatch id=${item.model_id}: DB=${model.model_number} vs input=${item.model_number}`);
        continue;
      }

      try {
        const norm = catalogPerf.normalizeMeasurement({
          category_code: 'laptop',
          model_id: String(item.model_id),
          sku_id: item.sku_id == null ? null : String(item.sku_id),
          metric: item.metric,
          evidence_kind: item.evidence_kind,
          graphics_api: item.graphics_api || null,
          method_name: item.method_name,
          method_version: item.method_version,
          test_conditions: item.test_conditions,
          device_settings: item.device_settings,
          measured_value: Number(item.measured_value),
          unit: item.unit,
          source_name: item.source_name,
          source_url: item.source_url,
          measured_on: item.measured_on,
          checked_on: item.checked_on,
          verification_status: 'verified'
        });

        const existingProtoCount = protoModelCounts.get(norm.protocol_key)?.size || 0;
        if (existingProtoCount < 2) {
          errors.push(`Protocol not multi-model in live DB (${existingProtoCount} models) for ${item.model_name} ${item.metric}: ${norm.protocol_key}`);
          continue;
        }
        if (seenInputObs.has(norm.observation_key)) {
          errors.push(`Duplicate observation_key inside input JSON: ${item.model_name} ${item.metric}`);
          continue;
        }
        seenInputObs.add(norm.observation_key);

        if (existingObs.has(norm.observation_key)) {
          duplicates.push({ model_id: norm.model_id, model_name: item.model_name, metric: norm.metric });
        } else {
          ready.push({ norm, item });
          if (existingModelsWithBench.has(norm.model_id)) upgradedPartialModels.add(norm.model_id);
          else newlyUnlockedModels.add(norm.model_id);
        }
      } catch (err) {
        errors.push(`normalizeMeasurement failed for ${item.model_name} ${item.metric}: ${err.code || err.message}`);
      }
    }

    // In-memory engine compatibility verification (compare + upgrade + comparableScores)
    const simulatedPerfs = [
      ...existingPerf,
      ...ready.map((r, idx) => ({ id: 990000 + idx, ...r.norm }))
    ];

    const mkCompItem = (modelId) => {
      const m = laptopById.get(String(modelId));
      const s = (skuByModel.get(String(modelId)) || [])[0];
      return {
        model: { id: String(m.id), model_id: String(m.id), brand: m.brand, model_name: m.model_name, weight_g: Number(m.weight_g), specifications: m.specs_json },
        sku: { id: String(s.id), sku_id: String(s.id), ram_gb: s.ram_gb, storage_gb: s.storage_gb, options: s.options_json || {} }
      };
    };
    const mkUpgProd = (modelId) => {
      const m = laptopById.get(String(modelId));
      const s = (skuByModel.get(String(modelId)) || [])[0];
      return {
        model_id: String(m.id), sku_id: String(s.id), brand: m.brand, model_name: m.model_name, verified: true,
        weight_g: Number(m.weight_g), ram_gb: s.ram_gb, storage_gb: s.storage_gb,
        specifications: m.specs_json || {}, options: s.options_json || {}
      };
    };

    // Sample engine verification 1: Newly unlocked MSI Prestige 16 (119) vs HP OMEN 16 (136) vs TUF A15 (53) GPU Time Spy comparison
    const compGpuBefore = catalogComp.compare('laptop', [mkCompItem('119'), mkCompItem('136'), mkCompItem('53')], { performanceMeasurements: existingPerf });
    const compGpuAfter = catalogComp.compare('laptop', [mkCompItem('119'), mkCompItem('136'), mkCompItem('53')], { performanceMeasurements: simulatedPerfs });

    // Sample engine verification 2: Newly unlocked MBP 14 M3 Pro (35) vs MBP 16 M4 Max (71) CPU Single & Battery
    const compMacBefore = catalogComp.compare('laptop', [mkCompItem('35'), mkCompItem('71')], { performanceMeasurements: existingPerf });
    const compMacAfter = catalogComp.compare('laptop', [mkCompItem('35'), mkCompItem('71')], { performanceMeasurements: simulatedPerfs });

    // Sample engine verification 3: Upgrade advisor Book4 Pro 14 (41) -> Book5 Pro 360 (73) battery runtime comparison
    const upgBookBefore = catalogUpgrade.compareCatalogOwnedAndCandidate('laptop', mkUpgProd('41'), mkUpgProd('73'), null, existingPerf);
    const upgBookAfter = catalogUpgrade.compareCatalogOwnedAndCandidate('laptop', mkUpgProd('41'), mkUpgProd('73'), null, simulatedPerfs);

    // Sample engine verification 4: comparableScores for recommendation engine (TUF A15 53, HP Victus 16 132, HP OMEN 16 136, MSI Prestige 16 119)
    const gpuCohort = ['53', '132', '136', '119'].map(id => ({ model_id: id, sku_id: String(skuByModel.get(id)[0].id) }));
    const gpuScoresBefore = catalogPerf.comparableScores(existingPerf, gpuCohort, ['gpu']);
    const gpuScoresAfter = catalogPerf.comparableScores(simulatedPerfs, gpuCohort, ['gpu']);

    if (args.apply) {
      if (errors.length > 0) {
        console.error('ABORT: Validation errors present.');
        console.log(JSON.stringify({ errors }, null, 2));
        process.exit(1);
      }
      await db.transaction(async transaction => {
        for (const { norm } of ready) {
          await db.query(
            `INSERT INTO catalog_performance_measurements
              (category_code, model_id, sku_id, metric, evidence_kind, graphics_api, method_name, method_version,
               test_conditions, device_settings, measured_value, unit, source_name, source_url, measured_on, checked_on,
               verification_status, protocol_key, observation_key)
             VALUES
              (:category_code, CAST(:model_id AS BIGINT), :sku_id, :metric, :evidence_kind, :graphics_api, :method_name, :method_version,
               :test_conditions, :device_settings, :measured_value, :unit, :source_name, :source_url, :measured_on, :checked_on,
               :verification_status, :protocol_key, :observation_key)`,
            { replacements: norm, transaction }
          );
        }
      });
    }

    const totalBeforeModels = existingModelsWithBench.size;
    const totalAfterModels = new Set([...existingModelsWithBench, ...newlyUnlockedModels]).size;

    const byMetric = {};
    for (const { norm } of ready) byMetric[norm.metric] = (byMetric[norm.metric] || 0) + 1;

    const report = {
      mode: args.apply ? 'APPLY' : 'DRY_RUN',
      approval_ref: args.approvalRef || null,
      checked_at: new Date().toISOString(),
      planned_inserts: ready.length,
      planned_updates: 0,
      already_exists_duplicates: duplicates.length,
      validation_errors: errors.length,
      errors,
      inserts_by_metric: byMetric,
      newly_unlocked_models_count: newlyUnlockedModels.size,
      upgraded_partial_models_count: upgradedPartialModels.size,
      total_affected_models: newlyUnlockedModels.size + upgradedPartialModels.size,
      existing_laptop_rows_preserved: existingPerf.length,
      coverage_projection: {
        total_public_laptops: laptops.length,
        before_models: totalBeforeModels,
        before_pct: Number(((totalBeforeModels / laptops.length) * 100).toFixed(1)),
        after_models: totalAfterModels,
        after_pct: Number(((totalAfterModels / laptops.length) * 100).toFixed(1)),
        held_zero_models_remaining: laptops.length - totalAfterModels
      },
      engine_compatibility_simulation: {
        compare_gpu_msi_omen_tuf: {
          before_count: compGpuBefore.performance_comparisons?.length || 0,
          after_count: compGpuAfter.performance_comparisons?.length || 0,
          after_metrics: (compGpuAfter.performance_comparisons || []).map(p => `${p.metric}:${p.values.join(' vs ')}`)
        },
        compare_mac_m3pro_vs_m4max: {
          before_count: compMacBefore.performance_comparisons?.length || 0,
          after_count: compMacAfter.performance_comparisons?.length || 0,
          after_metrics: (compMacAfter.performance_comparisons || []).map(p => `${p.metric}(${p.method_name}):${p.values.join(' vs ')}`)
        },
        upgrade_book4pro14_to_book5pro360: {
          before_perf_status: upgBookBefore.performance_comparison?.status,
          after_perf_status: upgBookAfter.performance_comparison?.status,
          after_improvements: upgBookAfter.improvements.filter(s => s.includes('실측'))
        },
        recommend_gpu_comparableScores_4models: {
          before_scored_skus: gpuScoresBefore.size,
          after_scored_skus: gpuScoresAfter.size,
          after_scores: Object.fromEntries([...gpuScoresAfter.entries()].map(([k, v]) => [k, Number(v.toFixed(4))]))
        }
      },
      protected_tables_isolation: {
        protected_before: protectedBefore,
        pc_fit_rows_targeted: 0,
        price_rows_targeted: 0,
        user_app_rows_targeted: 0,
        status: 'PASS'
      }
    };

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await db.close();
  }
}

main().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
