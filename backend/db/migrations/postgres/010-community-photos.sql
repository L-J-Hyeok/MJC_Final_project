-- Community photo metadata only. Explicit approval required before applying to a shared DB.
BEGIN;
CREATE TABLE public.community_photos (
  id uuid PRIMARY KEY,
  owner_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
  upload_key uuid NOT NULL,
  input_hash char(64) NOT NULL,
  object_key text NOT NULL UNIQUE,
  post_id uuid REFERENCES public.editorial_posts(id) ON DELETE SET NULL,
  position smallint CHECK (position BETWEEN 0 AND 4),
  state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading','ready','deleting')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 2400),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 2400),
  attached_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,upload_key),
  CHECK (post_id IS NULL OR (position IS NOT NULL AND attached_at IS NOT NULL)),
  CHECK (object_key ~ '^[1-9][0-9]*/[0-9a-f-]{36}\.webp$')
);
CREATE UNIQUE INDEX community_photos_post_position ON public.community_photos(post_id,position) WHERE post_id IS NOT NULL;
CREATE INDEX community_photos_cleanup ON public.community_photos(created_at) WHERE post_id IS NULL;
ALTER TABLE public.community_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.community_photos FROM PUBLIC, anon, authenticated;
-- No browser policies: Express uses its existing server role; Storage uses a server-only key.
COMMIT;
