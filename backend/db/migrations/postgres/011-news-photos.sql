CREATE TABLE public.editorial_news_photos (
  article_id TEXT PRIMARY KEY CHECK (article_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  post_id UUID REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
  article_source_url TEXT NOT NULL CHECK (article_source_url ~ '^https://'),
  url TEXT NOT NULL CHECK (url ~ '^https://'),
  alt TEXT NOT NULL CHECK (length(trim(alt)) > 0),
  caption TEXT NOT NULL CHECK (length(trim(caption)) > 0),
  credit TEXT NOT NULL CHECK (length(trim(credit)) > 0),
  source_url TEXT NOT NULL CHECK (source_url ~ '^https://'),
  rights_url TEXT NOT NULL CHECK (rights_url ~ '^https://'),
  CHECK (post_id IS NULL OR article_id = post_id::text)
);

ALTER TABLE public.editorial_news_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.editorial_news_photos FROM PUBLIC, anon, authenticated;
