-- Apply ONLY after team approval. No seed or existing table changes.
BEGIN;
CREATE TABLE public.editorial_posts (
 id UUID PRIMARY KEY, channel TEXT NOT NULL CHECK(channel IN ('community','news')),
 title VARCHAR(100) NOT NULL CHECK(length(trim(title))>0),
 body VARCHAR(2500) NOT NULL CHECK(length(trim(body))>0), category TEXT NOT NULL,
 active BOOLEAN NOT NULL DEFAULT true, source_url VARCHAR(500),
 author_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
 hidden BOOLEAN NOT NULL DEFAULT false, deleted_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), published_at TIMESTAMPTZ,
 CHECK ((channel='community' AND category IN ('buying','usage','compare')) OR
        (channel='news' AND category IN ('release','software','industry') AND source_url IS NOT NULL AND source_url ~ '^https://'))
);
CREATE INDEX editorial_posts_channel_date ON public.editorial_posts(channel, published_at DESC);
CREATE TABLE public.editorial_comments (
 id UUID PRIMARY KEY, post_id UUID NOT NULL REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 author_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
 body VARCHAR(1000) NOT NULL CHECK(length(trim(body))>0), hidden BOOLEAN NOT NULL DEFAULT false,
 deleted_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX editorial_comments_post_date ON public.editorial_comments(post_id,created_at);
ALTER TABLE public.editorial_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.editorial_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.editorial_posts, public.editorial_comments FROM PUBLIC, anon, authenticated;
-- Existing trusted server DB role needs explicit privileges if it is not the owner.
COMMIT;
