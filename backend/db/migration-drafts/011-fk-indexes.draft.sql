-- =============================================================================
-- Draft Migration: 011-fk-indexes.draft.sql
-- Purpose: Add missing covering B-tree indexes for 18 unindexed foreign keys
--          identified via read-only pg_catalog audit on 2026-11-26.
-- Safety:  DRAFT ONLY — do NOT apply to the shared Supabase DB without explicit
--          team agreement. Contains only idempotent CREATE INDEX IF NOT EXISTS.
-- =============================================================================

BEGIN;

-- 1. Core / Smartphone tables (001)
CREATE INDEX IF NOT EXISTS ix_owned_devices_variant_id
  ON public.owned_devices (variant_id);

CREATE INDEX IF NOT EXISTS ix_smartphone_perf_variant_id
  ON public.smartphone_performance_measurements (variant_id);

-- 2. Common Catalog tables (001, 004)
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

CREATE INDEX IF NOT EXISTS ix_catalog_price_obs_model_sku
  ON public.catalog_price_observations (model_id, sku_id);

CREATE INDEX IF NOT EXISTS ix_catalog_skus_category_model
  ON public.catalog_skus (category_code, model_id);

CREATE INDEX IF NOT EXISTS ix_catalog_skus_model_group_cfg
  ON public.catalog_skus (model_id, price_group_id, configuration_key);

-- 3. Game Requirements table (003)
CREATE INDEX IF NOT EXISTS ix_game_requirements_game_id
  ON public.game_requirements (game_id);

-- 4. Editorial / Community / Photo tables (005, 007, 008, 010)
CREATE INDEX IF NOT EXISTS ix_editorial_posts_author_id
  ON public.editorial_posts (author_id);

CREATE INDEX IF NOT EXISTS ix_editorial_comments_author_id
  ON public.editorial_comments (author_id);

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

COMMIT;
