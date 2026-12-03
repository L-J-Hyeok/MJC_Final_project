-- =============================================================================
-- Migration: 012-rls-and-indexes.sql
-- Purpose:
--   1. Enforce Row Level Security (RLS) + REVOKE ALL on the 20 core/catalog/game
--      tables from migrations 001..004 (matching migrations 005..011 and
--      docs/DATABASE.md).
--   2. Add missing covering B-tree indexes for 19 unindexed foreign keys and
--      hot runtime query paths (editorial rate-limit, recommendation housekeeping
--      & cursor pagination, catalog price history, news photos).
-- Safety:
--   100% idempotent (ENABLE ROW LEVEL SECURITY, REVOKE ALL, CREATE INDEX IF NOT EXISTS).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. RLS & Privilege Hardening for 001..004 Tables (20 tables)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  target_tables TEXT[] := ARRAY[
    'users',
    'sessions',
    'profiles',
    'smartphones',
    'smartphone_variants',
    'price_observations',
    'owned_devices',
    'recommendations',
    'smartphone_performance_measurements',
    'catalog_categories',
    'catalog_models',
    'catalog_price_groups',
    'catalog_skus',
    'catalog_price_observations',
    'catalog_admin_events',
    'admin_announcements',
    'games',
    'game_platforms',
    'game_requirements',
    'catalog_performance_measurements'
  ];
BEGIN
  FOREACH tbl IN ARRAY target_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', tbl);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', tbl);
      END IF;
    END IF;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Missing Foreign Key & Hot-Path Covering Indexes
-- -----------------------------------------------------------------------------

-- Core / Smartphone tables (001)
CREATE INDEX IF NOT EXISTS ix_owned_devices_variant_id
  ON public.owned_devices (variant_id);

CREATE INDEX IF NOT EXISTS ix_smartphone_perf_variant_id
  ON public.smartphone_performance_measurements (variant_id);

-- Recommendations hot paths: 15-min housekeeping & cursor pagination
CREATE INDEX IF NOT EXISTS ix_recommendations_processing_created
  ON public.recommendations (created_at)
  WHERE status = 'processing';

CREATE INDEX IF NOT EXISTS ix_recommendations_user_id_id
  ON public.recommendations (user_id, id);

-- Common Catalog tables (001, 004)
CREATE INDEX IF NOT EXISTS ix_catalog_admin_events_actor_user_id
  ON public.catalog_admin_events (actor_user_id);

CREATE INDEX IF NOT EXISTS ix_catalog_admin_events_model_sku
  ON public.catalog_admin_events (model_id, sku_id);

CREATE INDEX IF NOT EXISTS ix_catalog_perf_sku_id
  ON public.catalog_performance_measurements (sku_id);

CREATE INDEX IF NOT EXISTS ix_catalog_price_groups_category_model
  ON public.catalog_price_groups (category_code, model_id);

CREATE INDEX IF NOT EXISTS ix_catalog_price_obs_model_group
  ON public.catalog_price_observations (model_id, price_group_id);

CREATE INDEX IF NOT EXISTS ix_catalog_price_obs_model_sku_status_observed
  ON public.catalog_price_observations (model_id, sku_id, status, observed_at DESC);

CREATE INDEX IF NOT EXISTS ix_catalog_skus_category_model
  ON public.catalog_skus (category_code, model_id);

CREATE INDEX IF NOT EXISTS ix_catalog_skus_model_group_cfg
  ON public.catalog_skus (model_id, price_group_id, configuration_key);

-- Game Requirements table (003)
CREATE INDEX IF NOT EXISTS ix_game_requirements_game_id
  ON public.game_requirements (game_id);

-- Editorial / Community / Photo tables (005, 007, 008, 010, 011)
CREATE INDEX IF NOT EXISTS ix_editorial_posts_author_created
  ON public.editorial_posts (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_editorial_comments_author_created
  ON public.editorial_comments (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_editorial_post_devices_catalog_model_id
  ON public.editorial_post_devices (catalog_model_id);

CREATE INDEX IF NOT EXISTS ix_editorial_post_devices_smartphone_variant_id
  ON public.editorial_post_devices (smartphone_variant_id);

CREATE INDEX IF NOT EXISTS ix_editorial_post_recommendations_user_id
  ON public.editorial_post_recommendations (user_id);

CREATE INDEX IF NOT EXISTS ix_editorial_comment_aliases_user_id
  ON public.editorial_comment_aliases (user_id);

CREATE INDEX IF NOT EXISTS ix_community_photos_post_id
  ON public.community_photos (post_id);

CREATE INDEX IF NOT EXISTS ix_editorial_news_photos_post_id
  ON public.editorial_news_photos (post_id);
