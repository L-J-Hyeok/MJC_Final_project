"use strict";
function createAliases(query) {
  async function ready(t) {
    const [r] = await query(
      "SELECT to_regclass('public.editorial_comment_aliases') IS NOT NULL AS ready",
      {},
      t
    );
    return Boolean(r?.ready);
  }
  // Caller holds the parent post FOR UPDATE through comment insertion.
  async function allocate(post, user, t) {
    if (String(post.author_id) === String(user))
      return { anonymous_number: null, is_post_author: true };
    const [existing] = await query(
      "SELECT anonymous_number FROM public.editorial_comment_aliases WHERE post_id=:pid AND user_id=:uid",
      { pid: post.id, uid: user },
      t
    );
    if (existing)
      return {
        anonymous_number: existing.anonymous_number,
        is_post_author: false,
      };
    const [row] = await query(
      "INSERT INTO public.editorial_comment_aliases(post_id,user_id,anonymous_number) SELECT :pid,:uid,COALESCE(MAX(anonymous_number),0)+1 FROM public.editorial_comment_aliases WHERE post_id=:pid RETURNING anonymous_number",
      { pid: post.id, uid: user },
      t
    );
    return { anonymous_number: row.anonymous_number, is_post_author: false };
  }
  function present(row, post, viewer, enabled, admin = false) {
    const ownPost = enabled
      ? row.is_post_author
      : Boolean(
          row.author_id != null &&
            post.author_id != null &&
            String(row.author_id) === String(post.author_id)
        );
    const result = {
      ...row,
      is_post_author: ownPost,
      author_name: ownPost
        ? "작성자"
        : row.anonymous_number
        ? "익명 " + row.anonymous_number
        : row.author_id == null
        ? "탈퇴 회원"
        : "익명",
      alias_ready: enabled,
      can_edit: Boolean(
        viewer &&
          row.author_id != null &&
          String(row.author_id) === String(viewer)
      ),
    };
    if (!admin) delete result.author_id;
    return result;
  }
  return { ready, allocate, present };
}
module.exports = { createAliases };
