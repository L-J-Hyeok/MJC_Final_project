-- Team approval confirmed; applied 2026-11-22 KST. Do not rerun 005/006.
BEGIN;
CREATE TABLE public.editorial_post_devices (
 post_id UUID PRIMARY KEY REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 category TEXT NOT NULL CHECK(category IN ('smartphone','tablet','laptop','smartwatch','earbuds','speaker')),
 smartphone_variant_id BIGINT REFERENCES public.smartphone_variants(id) ON DELETE CASCADE,
 catalog_model_id BIGINT REFERENCES public.catalog_models(id) ON DELETE CASCADE,
 CHECK ((category='smartphone' AND smartphone_variant_id IS NOT NULL AND catalog_model_id IS NULL) OR
        (category<>'smartphone' AND catalog_model_id IS NOT NULL AND smartphone_variant_id IS NULL))
);
CREATE TABLE public.editorial_post_metrics (
 post_id UUID PRIMARY KEY REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 view_count BIGINT NOT NULL DEFAULT 0 CHECK(view_count>=0)
);
CREATE TABLE public.editorial_post_views (
 post_id UUID NOT NULL REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 visitor_hash CHAR(64) NOT NULL,
 last_view_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(post_id,visitor_hash)
);
CREATE INDEX editorial_post_views_age ON public.editorial_post_views(last_view_at);
CREATE TABLE public.editorial_post_recommendations (
 post_id UUID NOT NULL REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(post_id,user_id)
);
ALTER TABLE public.editorial_post_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.editorial_post_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.editorial_post_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.editorial_post_recommendations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.editorial_post_devices, public.editorial_post_metrics,
 public.editorial_post_views, public.editorial_post_recommendations FROM PUBLIC,anon,authenticated;
COMMIT;
