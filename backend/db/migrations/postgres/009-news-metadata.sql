BEGIN;
CREATE TABLE IF NOT EXISTS public.editorial_news_metadata (
 post_id UUID PRIMARY KEY REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 publisher TEXT NOT NULL,
 source_title TEXT NOT NULL,
 source_published_on DATE NOT NULL,
 product_category TEXT NOT NULL CHECK(product_category IN ('smartphone','tablet','laptop','smartwatch','earbuds','speaker','pc','industry')),
 devices JSONB NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(devices)='array'),
 connection_note TEXT NOT NULL,
 verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.editorial_news_metadata ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.editorial_news_metadata FROM PUBLIC,anon,authenticated;
COMMIT;
