'use strict';

/**
 * 게임 최소·권장 사양 DB 마이그레이션 및 적재 스크립트
 * - 기본 실행: Dry-run (DB 쓰기 없음)
 * - --migrate: backend/db/migrations/postgres/003-game-requirements.sql 실행 (--apply 함께 필요)
 * - --apply: 트랜잭션 내 실제 INSERT 수행 (기존 행 삭제·덮어쓰기 없음, 중복 방지)
 * - 민감한 환경변수/접속정보 로그 출력 금지
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const connection = require('../db/connection');

const DEFAULT_JSON_PATH = path.resolve(__dirname, '../data/game-requirements-2026-11-19.json');
const MIGRATION_SQL_PATH = path.resolve(__dirname, '../db/migrations/postgres/003-game-requirements.sql');

const ALLOWED_GROUPS = new Set(['pc', 'mobile', 'pc_and_mobile', 'separate']);
const ALLOWED_RELEASE_STATUS = new Set(['released', 'console_only', 'upcoming', 'discontinued']);
const ALLOWED_GAME_VERIFICATION = new Set(['verified', 'partial', 'unverified', 'unpublished']);
const ALLOWED_PLATFORMS = new Set(['windows', 'macos', 'android', 'ios', 'console']);
const ALLOWED_TIERS = new Set(['minimum', 'recommended', 'high', 'ultra']);
const ELIGIBLE_REQ_STATUS = new Set(['verified', 'partial']);
const DEFERRED_REQ_STATUS = new Set(['unverified', 'unpublished']);

function isIsoDate(val) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function isValidHttpsUrl(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  try {
    const u = new URL(val);
    return u.protocol === 'https:' && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function sha256Canonical(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

function inferDistributionChannel(game, platform) {
  if (platform === 'android') return 'Google Play Store / Official APK';
  if (platform === 'ios') return 'Apple App Store';
  if (platform === 'macos') {
    const urls = (game.requirements || []).filter((r) => r.platform === 'macos').map((r) => r.source_url);
    if (urls.some((u) => u && u.includes('apps.apple.com'))) return 'Mac App Store / Official Client';
    return 'Official macOS Client';
  }
  if (platform === 'windows') {
    const urls = (game.requirements || []).filter((r) => r.platform === 'windows').map((r) => r.source_url);
    if (urls.some((u) => u && u.includes('store.steampowered.com'))) return 'Steam / Official Launcher';
    if (game.requested_list_group === 'mobile') return 'Google Play Games on PC';
    return 'Official Windows Launcher';
  }
  return null;
}

function validateAndPrepareDataset(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.games)) {
    throw new Error('INVALID_DATASET_ROOT');
  }

  const seenSlugs = new Set();
  const seenReqKeys = new Set();
  const preparedGames = [];
  const deferredItems = [];

  for (const game of raw.games) {
    if (!game.slug || !/^[a-z0-9-]+$/.test(game.slug)) {
      throw new Error(`INVALID_GAME_SLUG:${String(game && game.slug)}`);
    }
    if (seenSlugs.has(game.slug)) {
      throw new Error(`DUPLICATE_GAME_SLUG:${game.slug}`);
    }
    seenSlugs.add(game.slug);

    if (!ALLOWED_GROUPS.has(game.requested_list_group)) {
      throw new Error(`INVALID_GAME_GROUP:${game.slug}`);
    }
    if (!game.official_title || !game.title_ko) {
      throw new Error(`MISSING_GAME_TITLES:${game.slug}`);
    }
    if (!ALLOWED_RELEASE_STATUS.has(game.release_status)) {
      throw new Error(`INVALID_RELEASE_STATUS:${game.slug}`);
    }
    if (game.released_on !== null && game.released_on !== undefined && !isIsoDate(game.released_on)) {
      throw new Error(`INVALID_RELEASE_DATE:${game.slug}`);
    }
    if (!ALLOWED_GAME_VERIFICATION.has(game.verification_status)) {
      throw new Error(`INVALID_GAME_VERIFICATION:${game.slug}`);
    }
    if (game.official_site_url && !isValidHttpsUrl(game.official_site_url)) {
      throw new Error(`INVALID_OFFICIAL_SITE_URL:${game.slug}`);
    }

    const supported = Array.isArray(game.platforms_supported) ? game.platforms_supported : [];
    const reqs = Array.isArray(game.requirements) ? game.requirements : [];

    let preparedPlatforms = [];
    if (game.verification_status === 'unpublished') {
      if (reqs.length > 0) {
        throw new Error(`UNPUBLISHED_GAME_MUST_NOT_HAVE_SPECS:${game.slug}`);
      }
      if (supported.some((p) => ['windows', 'macos', 'android', 'ios'].includes(p))) {
        throw new Error(`UNPUBLISHED_GAME_MUST_NOT_HAVE_PC_MOBILE_PLATFORMS:${game.slug}`);
      }
      deferredItems.push({
        type: 'unpublished_game_specs',
        slug: game.slug,
        title_ko: game.title_ko,
        console_platforms: supported,
        reason: game.notes || 'PC/모바일 사양 공식 미발표 (마스터 게임 정보만 등록, 플랫폼·요구사양 0건 유지)'
      });
    } else {
      for (const p of supported) {
        if (!ALLOWED_PLATFORMS.has(p)) {
          throw new Error(`INVALID_PLATFORM:${game.slug}:${p}`);
        }
      }
      preparedPlatforms = supported.map((osFamily) => ({
        os_family: osFamily,
        distribution_channel: inferDistributionChannel(game, osFamily),
        is_supported: true,
        notes: null
      }));
    }

    const preparedReqs = [];
    for (const req of reqs) {
      if (!ALLOWED_PLATFORMS.has(req.platform)) {
        throw new Error(`INVALID_REQ_PLATFORM:${game.slug}:${req.platform}`);
      }
      if (!supported.includes(req.platform)) {
        throw new Error(`PLATFORM_NOT_SUPPORTED_BY_GAME:${game.slug}:${req.platform}`);
      }
      if (req.os_family !== req.platform) {
        throw new Error(`OS_FAMILY_MISMATCH:${game.slug}:${req.platform}:${req.os_family}`);
      }
      if (!ALLOWED_TIERS.has(req.tier)) {
        throw new Error(`INVALID_TIER:${game.slug}:${req.tier}`);
      }
      if (!isValidHttpsUrl(req.source_url)) {
        throw new Error(`INVALID_REQ_SOURCE_URL:${game.slug}:${req.platform}:${req.tier}`);
      }
      if (!isIsoDate(req.checked_on)) {
        throw new Error(`INVALID_CHECKED_ON:${game.slug}:${req.platform}:${req.tier}`);
      }

      const specVersion = (req.spec_version && String(req.spec_version).trim()) || `baseline-${req.checked_on}`;
      const uniqKey = `${game.slug}::${req.platform}::${req.tier}::${specVersion}`;
      if (seenReqKeys.has(uniqKey)) {
        throw new Error(`DUPLICATE_REQ_IN_JSON:${uniqKey}`);
      }
      seenReqKeys.add(uniqKey);

      if (DEFERRED_REQ_STATUS.has(req.verification_status)) {
        const hasHardwareSpec = Boolean(
          req.os_min_raw || req.cpu_raw || req.gpu_raw ||
          req.ram_mb !== null || req.vram_mb !== null || req.storage_mb !== null
        );
        if (hasHardwareSpec) {
          throw new Error(`UNVERIFIED_ROW_CONTAINS_SPECS:${game.slug}:${req.platform}:${req.tier}`);
        }
        deferredItems.push({
          type: 'unverified_requirement',
          slug: game.slug,
          title_ko: game.title_ko,
          platform: req.platform,
          tier: req.tier,
          verification_status: req.verification_status,
          source_url: req.source_url,
          reason: req.notes || '공식 페이지에서 세부 요구 사양 수치 미확인으로 game_requirements 등록 보류'
        });
        continue;
      }

      if (!ELIGIBLE_REQ_STATUS.has(req.verification_status)) {
        throw new Error(`INVALID_REQ_STATUS:${game.slug}:${req.verification_status}`);
      }

      if (req.cpu_alternatives !== null && req.cpu_alternatives !== undefined) {
        if (!Array.isArray(req.cpu_alternatives)) {
          throw new Error(`INVALID_CPU_ALT_ARRAY:${game.slug}:${req.platform}:${req.tier}`);
        }
        for (const item of req.cpu_alternatives) {
          if (!item || !item.vendor || !item.model) {
            throw new Error(`INVALID_CPU_ALT_ENTRY:${game.slug}:${req.platform}:${req.tier}`);
          }
        }
      }
      if (req.gpu_alternatives !== null && req.gpu_alternatives !== undefined) {
        if (!Array.isArray(req.gpu_alternatives)) {
          throw new Error(`INVALID_GPU_ALT_ARRAY:${game.slug}:${req.platform}:${req.tier}`);
        }
        for (const item of req.gpu_alternatives) {
          if (!item || !item.vendor || !item.model) {
            throw new Error(`INVALID_GPU_ALT_ENTRY:${game.slug}:${req.platform}:${req.tier}`);
          }
        }
      }

      for (const numField of ['ram_mb', 'vram_mb', 'storage_mb', 'target_fps']) {
        const v = req[numField];
        if (v !== null && v !== undefined && (!Number.isInteger(v) || v <= 0)) {
          throw new Error(`INVALID_POSITIVE_INT:${game.slug}:${req.platform}:${req.tier}:${numField}`);
        }
      }

      const payload = {
        platform: req.platform,
        tier: req.tier,
        spec_version: specVersion,
        verification_status: req.verification_status,
        source_priority: Number(req.source_priority),
        source_name: String(req.source_name).trim(),
        source_url: req.source_url.trim(),
        checked_on: req.checked_on,
        os_min_raw: req.os_min_raw ?? null,
        os_min_version: req.os_min_version ?? null,
        architecture: req.architecture ?? null,
        cpu_raw: req.cpu_raw ?? null,
        cpu_alternatives: req.cpu_alternatives ?? null,
        gpu_raw: req.gpu_raw ?? null,
        gpu_alternatives: req.gpu_alternatives ?? null,
        ram_mb: req.ram_mb ?? null,
        ram_raw: req.ram_raw ?? null,
        vram_mb: req.vram_mb ?? null,
        storage_mb: req.storage_mb ?? null,
        storage_raw: req.storage_raw ?? null,
        ssd_required: typeof req.ssd_required === 'boolean' ? req.ssd_required : null,
        graphics_api: req.graphics_api ?? null,
        supported_chipsets: req.supported_chipsets ?? null,
        supported_devices: req.supported_devices ?? null,
        target_resolution: req.target_resolution ?? null,
        target_fps: req.target_fps ?? null,
        graphics_preset: req.graphics_preset ?? null,
        extra_conditions: req.extra_conditions ?? null,
        notes: req.notes ?? null
      };

      payload.record_hash = sha256Canonical(payload);
      preparedReqs.push(payload);
    }

    preparedGames.push({
      slug: game.slug,
      requested_list_group: game.requested_list_group,
      official_title: game.official_title,
      title_ko: game.title_ko,
      developer: game.developer ?? null,
      publisher: game.publisher ?? null,
      release_status: game.release_status,
      released_on: game.released_on ?? null,
      official_site_url: game.official_site_url ?? null,
      verification_status: game.verification_status,
      metadata_json: {
        requested_index: game.requested_index ?? null,
        requested_title: game.requested_title ?? null,
        platforms_supported_raw: supported,
        notes: game.notes ?? null
      },
      platforms: preparedPlatforms,
      requirements: preparedReqs
    });
  }

  return {
    schema_version: raw.schema_version || null,
    checked_on: raw.checked_on || null,
    games: preparedGames,
    deferredItems,
    summary: {
      games_total: preparedGames.length,
      platforms_total: preparedGames.reduce((acc, g) => acc + g.platforms.length, 0),
      eligible_requirements_total: preparedGames.reduce((acc, g) => acc + g.requirements.length, 0),
      deferred_count: deferredItems.length
    }
  };
}

async function inspectExistingGameTables(db) {
  const [rows] = await db.query(
    `SELECT tablename FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename IN ('games', 'game_platforms', 'game_requirements')
     ORDER BY tablename`
  );
  const existing = rows.map((r) => r.tablename);
  const counts = {};
  for (const tbl of existing) {
    const [[row]] = await db.query(`SELECT COUNT(*)::int AS cnt FROM public."${tbl}"`);
    counts[tbl] = row.cnt;
  }
  return { existing, counts };
}

async function runImport({ apply = false, migrate = false, jsonPath = DEFAULT_JSON_PATH } = {}) {
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const prepared = validateAndPrepareDataset(raw);

  const db = await connection.connect({ skipModels: true });
  try {
    if (db.getDialect() !== 'postgres') {
      throw new Error('TARGET_DB_NOT_POSTGRES');
    }

    const host = String(db.config.host || '');
    const isSupabaseHost = host.endsWith('.supabase.com') || host.endsWith('.supabase.co');
    if (!isSupabaseHost) {
      throw new Error('TARGET_HOST_NOT_SUPABASE');
    }

    const beforeTables = await inspectExistingGameTables(db);
    const hasAllTables = ['games', 'game_platforms', 'game_requirements'].every((t) =>
      beforeTables.existing.includes(t)
    );

    if (!apply) {
      let existingReqMap = new Set();
      if (hasAllTables) {
        const [existingKeys] = await db.query(
          `SELECT g.slug, gp.os_family, gr.tier, gr.spec_version
           FROM public.game_requirements gr
           JOIN public.game_platforms gp ON gp.id = gr.platform_id
           JOIN public.games g ON g.id = gr.game_id`
        );
        existingReqMap = new Set(
          existingKeys.map((r) => `${r.slug}::${r.os_family}::${r.tier}::${r.spec_version}`)
        );
      }

      const wouldInsertReqs = prepared.games.reduce(
        (acc, g) =>
          acc +
          g.requirements.filter(
            (r) => !existingReqMap.has(`${g.slug}::${r.platform}::${r.tier}::${r.spec_version}`)
          ).length,
        0
      );

      return {
        mode: 'dry-run',
        target: { dialect: 'postgres', supabase_host: true },
        migration_needed: !hasAllTables,
        existing_game_tables: beforeTables,
        dataset_summary: prepared.summary,
        dry_run_plan: {
          would_run_migration: migrate && !hasAllTables,
          would_insert_requirements: wouldInsertReqs,
          would_skip_existing_requirements: prepared.summary.eligible_requirements_total - wouldInsertReqs
        },
        deferred_items: prepared.deferredItems
      };
    }

    if (!hasAllTables && !migrate) {
      throw new Error('GAME_TABLES_MISSING_RUN_WITH_MIGRATE');
    }

    const stats = {
      migration_executed: false,
      games_inserted: 0,
      games_skipped_existing: 0,
      platforms_inserted: 0,
      platforms_skipped_existing: 0,
      requirements_inserted: 0,
      requirements_skipped_duplicate_version: 0,
      requirements_superseded_versions: 0
    };

    const tx = await db.transaction();
    try {
      if (migrate) {
        const ddlSql = fs.readFileSync(MIGRATION_SQL_PATH, 'utf8');
        await db.query(ddlSql, { transaction: tx });
        stats.migration_executed = true;
      }

      for (const game of prepared.games) {
        const [insertedGameRows] = await db.query(
          `INSERT INTO public.games (
             slug, requested_list_group, official_title, title_ko,
             developer, publisher, release_status, released_on,
             official_site_url, verification_status, metadata_json
           ) VALUES (
             :slug, :requested_list_group, :official_title, :title_ko,
             :developer, :publisher, :release_status, :released_on,
             :official_site_url, :verification_status, CAST(:metadata_json AS jsonb)
           )
           ON CONFLICT (slug) DO NOTHING
           RETURNING id`,
          {
            transaction: tx,
            replacements: {
              slug: game.slug,
              requested_list_group: game.requested_list_group,
              official_title: game.official_title,
              title_ko: game.title_ko,
              developer: game.developer,
              publisher: game.publisher,
              release_status: game.release_status,
              released_on: game.released_on,
              official_site_url: game.official_site_url,
              verification_status: game.verification_status,
              metadata_json: JSON.stringify(game.metadata_json)
            }
          }
        );

        let gameId;
        if (insertedGameRows.length > 0) {
          gameId = Number(insertedGameRows[0].id);
          stats.games_inserted += 1;
        } else {
          const [[existingGame]] = await db.query(
            'SELECT id FROM public.games WHERE slug = :slug',
            { transaction: tx, replacements: { slug: game.slug } }
          );
          gameId = Number(existingGame.id);
          stats.games_skipped_existing += 1;
        }

        const platformIdByOs = new Map();
        for (const plat of game.platforms) {
          const [insertedPlatRows] = await db.query(
            `INSERT INTO public.game_platforms (
               game_id, os_family, distribution_channel, is_supported, notes
             ) VALUES (
               :game_id, :os_family, :distribution_channel, :is_supported, :notes
             )
             ON CONFLICT (game_id, os_family) DO NOTHING
             RETURNING id`,
            {
              transaction: tx,
              replacements: {
                game_id: gameId,
                os_family: plat.os_family,
                distribution_channel: plat.distribution_channel,
                is_supported: plat.is_supported,
                notes: plat.notes
              }
            }
          );

          let platformId;
          if (insertedPlatRows.length > 0) {
            platformId = Number(insertedPlatRows[0].id);
            stats.platforms_inserted += 1;
          } else {
            const [[existingPlat]] = await db.query(
              'SELECT id FROM public.game_platforms WHERE game_id = :game_id AND os_family = :os_family',
              { transaction: tx, replacements: { game_id: gameId, os_family: plat.os_family } }
            );
            platformId = Number(existingPlat.id);
            stats.platforms_skipped_existing += 1;
          }
          platformIdByOs.set(plat.os_family, platformId);
        }

        for (const req of game.requirements) {
          const platformId = platformIdByOs.get(req.platform);
          if (!platformId) {
            throw new Error(`MISSING_PLATFORM_FK:${game.slug}:${req.platform}`);
          }

          const [[exactVersion]] = await db.query(
            `SELECT id FROM public.game_requirements
             WHERE platform_id = :platform_id AND tier = :tier AND spec_version = :spec_version`,
            {
              transaction: tx,
              replacements: {
                platform_id: platformId,
                tier: req.tier,
                spec_version: req.spec_version
              }
            }
          );

          if (exactVersion) {
            stats.requirements_skipped_duplicate_version += 1;
            continue;
          }

          // New spec_version for an existing tier: preserve history by marking prior active row non-current
          const [superseded] = await db.query(
            `UPDATE public.game_requirements
             SET is_current = FALSE, superseded_at = CURRENT_TIMESTAMP(3)
             WHERE platform_id = :platform_id AND tier = :tier AND is_current = TRUE
             RETURNING id`,
            {
              transaction: tx,
              replacements: { platform_id: platformId, tier: req.tier }
            }
          );
          if (superseded.length > 0) {
            stats.requirements_superseded_versions += superseded.length;
          }

          await db.query(
            `INSERT INTO public.game_requirements (
               game_id, platform_id, tier, spec_version, is_current, effective_from,
               verification_status, source_priority, source_name, source_url, checked_on,
               os_min_raw, os_min_version, architecture,
               cpu_raw, cpu_alternatives, gpu_raw, gpu_alternatives,
               ram_mb, ram_raw, vram_mb, storage_mb, storage_raw, ssd_required,
               graphics_api, supported_chipsets, supported_devices,
               target_resolution, target_fps, graphics_preset, extra_conditions, notes, record_hash
             ) VALUES (
               :game_id, :platform_id, :tier, :spec_version, TRUE, :effective_from,
               :verification_status, :source_priority, :source_name, :source_url, :checked_on,
               :os_min_raw, :os_min_version, :architecture,
               :cpu_raw, CAST(:cpu_alternatives AS jsonb), :gpu_raw, CAST(:gpu_alternatives AS jsonb),
               :ram_mb, :ram_raw, :vram_mb, :storage_mb, :storage_raw, :ssd_required,
               :graphics_api, CAST(:supported_chipsets AS jsonb), CAST(:supported_devices AS jsonb),
               :target_resolution, :target_fps, :graphics_preset, CAST(:extra_conditions AS jsonb), :notes, :record_hash
             )`,
            {
              transaction: tx,
              replacements: {
                game_id: gameId,
                platform_id: platformId,
                tier: req.tier,
                spec_version: req.spec_version,
                effective_from: req.checked_on,
                verification_status: req.verification_status,
                source_priority: req.source_priority,
                source_name: req.source_name,
                source_url: req.source_url,
                checked_on: req.checked_on,
                os_min_raw: req.os_min_raw,
                os_min_version: req.os_min_version,
                architecture: req.architecture,
                cpu_raw: req.cpu_raw,
                cpu_alternatives: req.cpu_alternatives === null ? null : JSON.stringify(req.cpu_alternatives),
                gpu_raw: req.gpu_raw,
                gpu_alternatives: req.gpu_alternatives === null ? null : JSON.stringify(req.gpu_alternatives),
                ram_mb: req.ram_mb,
                ram_raw: req.ram_raw,
                vram_mb: req.vram_mb,
                storage_mb: req.storage_mb,
                storage_raw: req.storage_raw,
                ssd_required: req.ssd_required,
                graphics_api: req.graphics_api,
                supported_chipsets: req.supported_chipsets === null ? null : JSON.stringify(req.supported_chipsets),
                supported_devices: req.supported_devices === null ? null : JSON.stringify(req.supported_devices),
                target_resolution: req.target_resolution,
                target_fps: req.target_fps,
                graphics_preset: req.graphics_preset,
                extra_conditions: req.extra_conditions === null ? null : JSON.stringify(req.extra_conditions),
                notes: req.notes,
                record_hash: req.record_hash
              }
            }
          );

          stats.requirements_inserted += 1;
        }
      }

      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    const afterTables = await inspectExistingGameTables(db);
    return {
      mode: 'applied',
      target: { dialect: 'postgres', supabase_host: true },
      stats,
      after_game_tables: afterTables,
      deferred_items: prepared.deferredItems
    };
  } finally {
    await connection.close().catch(() => {});
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const migrate = args.has('--migrate');
  const result = await runImport({ apply, migrate });
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error('IMPORT_GAME_REQUIREMENTS_FAILED:', err && err.message ? err.message : 'UNKNOWN_ERROR');
    process.exitCode = 1;
  });
}

module.exports = {
  validateAndPrepareDataset,
  runImport
};
