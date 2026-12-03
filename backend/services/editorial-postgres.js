"use strict";
const { randomUUID } = require("node:crypto");
const connection = require("../db/connection");
const policy = require("./editorial-policy");
const { validatePost, publicSummary, channels } = require("./editorial-store");
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const visible = "active=true AND hidden=false AND deleted_at IS NULL";
function createStore(getDb = () => connection.getDatabase(), options = {}) {
  const details = require("./community-details").createDetails(getDb);
  const photos = options.photos || require('./community-photos').createPhotos(getDb);
  const query = async (sql, values = {}, transaction) => {
    const [rows] = await getDb().query(sql, {
      replacements: values,
      transaction,
    });
    return rows;
  };
  const channel = (c) => {
    if (!Object.hasOwn(channels, c)) throw policy.fail("NOT_FOUND", 404);
  };
  const aliases = require("./comment-aliases").createAliases(query);
  const identity = (id) => {
    if (!uuid(id)) throw policy.fail("NOT_FOUND", 404);
  };
  const transaction = (run) => getDb().transaction(run);
  async function post(c, id, t, admin = false, forUpdate = true) {
    channel(c);
    identity(id);
    const [row] = await query(
      `SELECT * FROM public.editorial_posts WHERE channel=:c AND id=:id ${
        admin ? "" : `AND ${visible}`
      }${forUpdate ? " FOR UPDATE" : ""}`,
      { c, id },
      t
    );
    if (!row) throw policy.fail("NOT_FOUND", 404);
    return row;
  }
  async function throttle(uid, kind, t) {
    await query(
      "SELECT pg_advisory_xact_lock(hashtext(:lock))",
      { lock: "editorial-user:" + uid },
      t
    );
    const table = kind === "post" ? "editorial_posts" : "editorial_comments";
    const [r] = await query(
      `SELECT count(*)::int AS count FROM public.${table} WHERE author_id=:uid AND created_at>now()-interval '1 minute'`,
      { uid },
      t
    );
    if (r.count >= (kind === "post" ? 3 : 10))
      throw policy.fail("RATE_LIMITED", 429);
  }
  const dto = (r) => ({
    ...publicSummary(r),
    author_id: r.author_id == null ? null : String(r.author_id),
    body: r.body,
    created_at: r.created_at,
    updated_at: r.updated_at,
  });
  return {
    async list(c, { admin = false } = {}) {
      channel(c);
      const rows = await query(
        `SELECT * FROM public.editorial_posts WHERE channel=:c ${
          admin ? "" : `AND ${visible}`
        } ORDER BY published_at DESC NULLS LAST,created_at DESC`,
        { c }
      );
      return c === 'community' ? photos.decorate(admin ? rows : rows.map(dto),admin) : admin ? rows : rows.map(dto);
    },
    async detail(c, id, {admin=false}={}) {
      identity(id);
      channel(c);
      const [r] = await query(
        `SELECT * FROM public.editorial_posts WHERE channel=:c AND id=:id ${admin?'':`AND ${visible}`}`,
        { c, id }
      );
      if (!r) throw policy.fail("NOT_FOUND", 404);
      return c === 'community' ? (await photos.decorate([admin?r:dto(r)],admin))[0] : dto(r);
    },
    save(c, input, id, uid = null) {
      channel(c);
      policy.fields(input, [
        "title",
        "body",
        "category",
        "active",
        "source_url",
      ]);
      const f = validatePost(c, input);
      return transaction(async (t) => {
        await query(
          "SELECT pg_advisory_xact_lock(hashtext(:lock))",
          { lock: "editorial-channel:" + c },
          t
        );
        if (id) {
          const previous = await post(c, id, t, true);
          if(c==='community' && previous.author_id!=null)throw policy.fail('FORBIDDEN',403);
          if (c === 'news' && previous.source_url !== f.source_url) {
            const [state] = await query("SELECT to_regclass('public.editorial_news_metadata') IS NOT NULL AS ready", {}, t);
            if (state.ready) await query('DELETE FROM public.editorial_news_metadata WHERE post_id=:id', { id }, t);
          }
          const [r] = await query(
            "UPDATE public.editorial_posts SET title=:title,body=:body,category=:category,active=:active,source_url=:source_url,updated_at=now(),published_at=CASE WHEN :active THEN COALESCE(published_at,now()) ELSE published_at END WHERE id=:id RETURNING *",
            { ...f, id },
            t
          );
          return r;
        }
        const [n] = await query(
          "SELECT count(*)::int AS count FROM public.editorial_posts WHERE channel=:c",
          { c },
          t
        );
        if (n.count >= 200) throw policy.fail("EDITORIAL_LIMIT", 409);
        const [r] = await query(
          "INSERT INTO public.editorial_posts(id,channel,title,body,category,active,source_url,author_id,published_at) VALUES(:id,:c,:title,:body,:category,:active,:source_url,:uid,CASE WHEN :active THEN now() ELSE NULL END) RETURNING *",
          { ...f, id: randomUUID(), c, uid },
          t
        );
        return r;
      });
    },
    async remove(c, id) {
      return transaction(async (t) => {
        const previous=await post(c, id, t, true);
        if(c==='community' && previous.author_id!=null)throw policy.fail('FORBIDDEN',403);
        await query(
          "DELETE FROM public.editorial_posts WHERE id=:id",
          { id },
          t
        );
        return { id, deleted: true };
      });
    },
    async userPost(uid, input, id, remove = false) {
      policy.fields(
        input,
        remove ? [] : ["title", "body", "category", "device", "photo_ids"]
      );
      const hasDevice = !remove && Object.hasOwn(input, "device");
      const hasPhotos = !remove && Object.hasOwn(input, 'photo_ids');
      if (hasPhotos) require('./community-photos').validateIds(input.photo_ids);
      if (hasDevice) details.validateDevice(input.device);
      return transaction(async (t) => {
        if (id) {
          const r = await post("community", id, t);
          if (String(r.author_id) !== uid) throw policy.fail("FORBIDDEN", 403);
          if (remove) {
            await query(
              "UPDATE public.editorial_posts SET deleted_at=now(),updated_at=now() WHERE id=:id",
              { id },
              t
            );
            return { id, deleted: true };
          }
        } else await throttle(uid, "post", t);
        const f = validatePost("community", { ...input, active: true });
        policy.content(f.title + " " + f.body);
        if (id) {
          const [r] = await query(
            "UPDATE public.editorial_posts SET title=:title,body=:body,category=:category,updated_at=now() WHERE id=:id RETURNING *",
            { ...f, id },
            t
          );
          if (hasDevice) await details.saveDevice(r.id, input.device, t, uid);
          if (hasPhotos) await photos.bind(r.id, uid, input.photo_ids, t);
          return dto(r);
        }
        await query(
          "SELECT pg_advisory_xact_lock(hashtext(:lock))",
          { lock: "editorial-channel:community" },
          t
        );
        const [n] = await query(
          "SELECT count(*)::int AS count FROM public.editorial_posts WHERE channel='community'",
          {},
          t
        );
        if (n.count >= 200) throw policy.fail("EDITORIAL_LIMIT", 409);
        const [r] = await query(
          "INSERT INTO public.editorial_posts(id,channel,title,body,category,active,author_id,published_at) VALUES(:id,'community',:title,:body,:category,true,:uid,now()) RETURNING *",
          { ...f, id: randomUUID(), uid },
          t
        );
        if (hasDevice) await details.saveDevice(r.id, input.device, t, uid);
        if (hasPhotos) await photos.bind(r.id, uid, input.photo_ids, t);
        return dto(r);
      });
    },
    async comments(pid, admin = false, viewer = null, options = {}) {
      identity(pid);
      const limit = Math.min(Math.max(Number(options.limit) || 500, 1), 1000);
      const parent = await post("community", pid, undefined, admin, false);
      const enabled = await aliases.ready();
      const rows = await query(
        `SELECT id,post_id,author_id,body,hidden,deleted_at,created_at,updated_at ${
          enabled ? ",anonymous_number,is_post_author" : ""
        } FROM public.editorial_comments WHERE post_id=:pid ${
          admin ? "" : "AND hidden=false AND deleted_at IS NULL"
        } ORDER BY created_at,id LIMIT :limit`,
        { pid, limit }
      );
      return rows.map((row) =>
        aliases.present(row, parent, viewer, enabled, admin)
      );
    },
    async comment(uid, pid, input, id, remove = false) {
      identity(pid);
      if (id) identity(id);
      policy.fields(input, remove ? [] : ["body"]);
      if (!remove) {
        if (
          typeof input.body !== "string" ||
          !input.body.trim() ||
          input.body.trim().length > 1000
        )
          throw policy.fail("INVALID_INPUT");
        policy.content(input.body);
      }
      return transaction(async (t) => {
        const parent = await post("community", pid, t);
        if (id) {
          const [r] = await query(
            "SELECT * FROM public.editorial_comments WHERE id=:id AND post_id=:pid AND hidden=false AND deleted_at IS NULL FOR UPDATE",
            { id, pid },
            t
          );
          if (!r) throw policy.fail("NOT_FOUND", 404);
          if (String(r.author_id) !== uid) throw policy.fail("FORBIDDEN", 403);
        } else await throttle(uid, "comment", t);
        if (remove) {
          await query(
            "UPDATE public.editorial_comments SET deleted_at=now(),updated_at=now() WHERE id=:id",
            { id },
            t
          );
          return { id, deleted: true };
        }
        const body = input.body.trim();
        const aliasEnabled = !id && (await aliases.ready(t));
        const alias = aliasEnabled
          ? await aliases.allocate(parent, uid, t)
          : {};
        const [r] = await query(
          id
            ? "UPDATE public.editorial_comments SET body=:body,updated_at=now() WHERE id=:id RETURNING *"
            : aliasEnabled
            ? "INSERT INTO public.editorial_comments(id,post_id,author_id,body,anonymous_number,is_post_author) VALUES(:id,:pid,:uid,:body,:anonymous_number,:is_post_author) RETURNING *"
            : "INSERT INTO public.editorial_comments(id,post_id,author_id,body) VALUES(:id,:pid,:uid,:body) RETURNING *",
          { id: id || randomUUID(), pid, uid, body, ...alias },
          t
        );
        return r;
      });
    },
    async moderate(kind, pid, id, input, purge = false) {
      identity(pid);
      identity(id);
      if (!purge) {
        policy.fields(input, ["hidden"]);
        if (typeof input.hidden !== "boolean")
          throw policy.fail("INVALID_INPUT");
      }
      return transaction(async (t) => {
        await post("community", pid, t, true);
        const table =
          kind === "post" ? "editorial_posts" : "editorial_comments";
        const rows = await query(
          purge
            ? `DELETE FROM public.${table} WHERE id=:id ${
                kind === "comment" ? "AND post_id=:pid" : ""
              } RETURNING id`
            : `UPDATE public.${table} SET hidden=:hidden,updated_at=now() WHERE id=:id ${
                kind === "comment" ? "AND post_id=:pid" : ""
              } RETURNING id`,
          { id, pid, hidden: input.hidden ?? false },
          t
        );
        if (!rows.length) throw policy.fail("NOT_FOUND", 404);
        return {
          id,
          ...(purge ? { deleted: true } : { hidden: input.hidden }),
        };
      });
    },
  };
}
module.exports = { createStore };
