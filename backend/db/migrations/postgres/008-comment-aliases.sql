-- Approved scope. Apply only 008 after backup, never rerun 005/006/007.
BEGIN;
CREATE TABLE public.editorial_comment_aliases (
 post_id UUID NOT NULL REFERENCES public.editorial_posts(id) ON DELETE CASCADE,
 user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
 anonymous_number INTEGER NOT NULL CHECK(anonymous_number>0),
 PRIMARY KEY(post_id,anonymous_number), UNIQUE(post_id,user_id)
);
ALTER TABLE public.editorial_comments ADD COLUMN anonymous_number INTEGER CHECK(anonymous_number>0);
ALTER TABLE public.editorial_comments ADD COLUMN is_post_author BOOLEAN NOT NULL DEFAULT false;
UPDATE public.editorial_comments c SET is_post_author=(c.author_id IS NOT NULL AND c.author_id IS NOT DISTINCT FROM p.author_id)
 FROM public.editorial_posts p WHERE p.id=c.post_id;
-- Include hidden and soft-deleted comments so sorting/filtering never renumbers users.
WITH first_comment AS (
 SELECT DISTINCT ON(c.post_id,c.author_id) c.post_id,c.author_id,c.created_at,c.id
 FROM public.editorial_comments c WHERE c.author_id IS NOT NULL AND c.is_post_author=false
 ORDER BY c.post_id,c.author_id,c.created_at,c.id
), numbered AS (
 SELECT post_id,author_id,row_number() OVER(PARTITION BY post_id ORDER BY created_at,id)::int AS n FROM first_comment
)
INSERT INTO public.editorial_comment_aliases(post_id,user_id,anonymous_number) SELECT post_id,author_id,n FROM numbered;
UPDATE public.editorial_comments c SET anonymous_number=a.anonymous_number FROM public.editorial_comment_aliases a
 WHERE c.post_id=a.post_id AND c.author_id=a.user_id AND c.is_post_author=false;
ALTER TABLE public.editorial_comments ADD CONSTRAINT editorial_comment_author_number CHECK(NOT is_post_author OR anonymous_number IS NULL);
ALTER TABLE public.editorial_comment_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.editorial_comment_aliases FROM PUBLIC,anon,authenticated;
-- Compatibility guard: older running servers may INSERT without new columns.
-- Invoker privileges only; serialize every assignment on the same parent row.
CREATE FUNCTION public.assign_editorial_comment_alias() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE post_author BIGINT; assigned INTEGER;
BEGIN
 SELECT author_id INTO post_author FROM public.editorial_posts WHERE id=NEW.post_id FOR UPDATE;
 NEW.is_post_author := NEW.author_id IS NOT NULL AND NEW.author_id IS NOT DISTINCT FROM post_author;
 IF NEW.is_post_author OR NEW.author_id IS NULL THEN
  NEW.anonymous_number := NULL;
 ELSE
  SELECT anonymous_number INTO assigned FROM public.editorial_comment_aliases WHERE post_id=NEW.post_id AND user_id=NEW.author_id;
  IF assigned IS NULL THEN
   SELECT COALESCE(MAX(anonymous_number),0)+1 INTO assigned FROM public.editorial_comment_aliases WHERE post_id=NEW.post_id;
   INSERT INTO public.editorial_comment_aliases(post_id,user_id,anonymous_number) VALUES(NEW.post_id,NEW.author_id,assigned);
  END IF;
  NEW.anonymous_number := assigned;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_editorial_comment_alias() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER editorial_comment_alias_before_insert BEFORE INSERT ON public.editorial_comments
 FOR EACH ROW EXECUTE FUNCTION public.assign_editorial_comment_alias();
COMMIT;
