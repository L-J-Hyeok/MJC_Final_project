"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { createStore } = require("../services/editorial-postgres");
const policy = require("../services/editorial-policy");
// Offline SQL adapter: never loads environment or connects to the shared DB.
function fixture() {
  const posts = new Map(),
    comments = new Map();
  const db = {
    transaction: async (fn) => {
      const p = structuredClone(posts),
        c = structuredClone(comments);
      try {
        return await fn({});
      } catch (e) {
        posts.clear();
        comments.clear();
        for (const [k, v] of p) posts.set(k, v);
        for (const [k, v] of c) comments.set(k, v);
        throw e;
      }
    },
    query: async (sql, { replacements: v = {} } = {}) => {
      if (sql.includes('to_regclass')) return [[{ready:true}],{}];
      if (sql.startsWith('SELECT m.id AS model_id')) return [[],{}];
      if (sql.includes("pg_advisory")) return [[], {}];
      const table = sql.includes("editorial_comments") ? comments : posts;
      if (sql.includes("count(*)"))
        return [
          [
            {
              count: [...table.values()].filter((r) =>
                v.uid
                  ? r.author_id === v.uid
                  : r.channel === (v.c || "community")
              ).length,
            },
          ],
          {},
        ];
      if (sql.startsWith("INSERT")) {
        const now = new Date().toISOString();
        const r = {
          ...v,
          channel: v.c || "community",
          author_id: v.uid,
          post_id: v.pid,
          hidden: false,
          active: v.active ?? true,
          deleted_at: null,
          created_at: now,
          updated_at: now,
          published_at: now,
        };
        table.set(v.id, r);
        return [[{ ...r }], {}];
      }
      let rows = [...table.values()].filter(
        (r) =>
          (!v.id || r.id === v.id) &&
          (table === posts || !v.pid || r.post_id === v.pid) &&
          (!v.c || r.channel === v.c)
      );
      if (sql.includes("hidden=false"))
        rows = rows.filter(
          (r) =>
            !r.hidden &&
            !r.deleted_at &&
            (!sql.includes("active=true") || r.active)
        );
      if (sql.startsWith("SELECT")) return [rows.map((r) => ({ ...r })), {}];
      if (sql.startsWith("DELETE")) {
        for (const r of rows) {
          table.delete(r.id);
          if (table === posts)
            for (const [k, c] of comments)
              if (c.post_id === r.id) comments.delete(k);
        }
        return [rows, {}];
      }
      if (sql.startsWith("UPDATE")) {
        for (const r of rows) {
          if (sql.includes("SET deleted_at"))
            r.deleted_at = new Date().toISOString();
          else if (sql.includes("SET hidden=")) r.hidden = v.hidden;
          else if (sql.includes("SET title="))
            Object.assign(r, {
              title: v.title,
              body: v.body,
              category: v.category,
              ...("active" in v ? { active: v.active } : {}),
            });
          else r.body = v.body;
        }
        return [rows.map((r) => ({ ...r })), {}];
      }
      throw Error("UNHANDLED_SQL");
    },
  };
  return { store: createStore(() => db), db, posts, comments };
}
const draft = {
  title: "구매 고민",
  body: "기기 사용 경험",
  category: "buying",
};
test('photo binding failure rolls back the entire new post',async()=>{
 const {db,posts}=fixture();
 const store=createStore(()=>db,{photos:{bind:async()=>{throw Object.assign(Error('PHOTO_FORBIDDEN'),{code:'PHOTO_FORBIDDEN'});}}});
 await assert.rejects(store.userPost('5',{...draft,photo_ids:['11111111-1111-4111-8111-111111111111']}),{code:'PHOTO_FORBIDDEN'});
 assert.equal(posts.size,0);
});
test('device validation failure rolls back the post; non-owner cannot change its device',async()=>{
 const f=fixture(),s=f.store;
 await assert.rejects(s.userPost('8',{...draft,device:{category:'speaker',model_id:'99999'}}),{code:'DEVICE_UNAVAILABLE'});assert.equal(f.posts.size,0);
 const p=await s.userPost('8',draft);
 await assert.rejects(s.userPost('9',{...draft,device:null},p.id),{code:'FORBIDDEN'});
 await assert.rejects(s.userPost('8',{...draft,title:'rollback',device:{category:'speaker',model_id:'99999'}},p.id),{code:'DEVICE_UNAVAILABLE'});
 assert.equal((await s.detail('community',p.id)).title,draft.title);
});
test("DB store persists across instances; ownership, hidden parent and permanent cascade", async () => {
  const f = fixture(),
    s = f.store;
  const p = await s.userPost("8", draft);
  const c = await s.comment("9", p.id, { body: "의견" });
  assert.equal(
    (await createStore(() => f.db).detail("community", p.id)).title,
    draft.title
  );
  await assert.rejects(s.userPost("9", draft, p.id), { code: "FORBIDDEN" });
  await assert.rejects(s.comment("8", p.id, { body: "수정" }, c.id), {
    code: "FORBIDDEN",
  });
  await s.userPost("8", { ...draft, title: "수정" }, p.id);
  await s.comment("9", p.id, { body: "수정 의견" }, c.id);
  assert.equal((await s.comments(p.id))[0].body, "수정 의견");
  await s.moderate("post", p.id, p.id, { hidden: true });
  assert.equal((await s.list("community")).length, 0);
  await assert.rejects(s.detail("community", p.id), { code: "NOT_FOUND" });
  await assert.rejects(s.comments(p.id), { code: "NOT_FOUND" });
  await assert.rejects(s.comment("9", p.id, { body: "추가" }), {
    code: "NOT_FOUND",
  });
  await s.moderate("post", p.id, p.id, { hidden: false });
  assert.equal((await s.comments(p.id)).length, 1);
  await s.moderate("comment", p.id, c.id, { hidden: true });
  assert.equal((await s.comments(p.id)).length, 0);
  await s.moderate("comment", p.id, c.id, { hidden: false });
  await s.comment("9", p.id, {}, c.id, true);
  await s.moderate("comment", p.id, c.id, { hidden: false });
  assert.equal((await s.comments(p.id)).length, 0);
  await s.userPost("8", {}, p.id, true);
  await s.moderate("post", p.id, p.id, { hidden: false });
  await assert.rejects(s.detail("community", p.id), { code: "NOT_FOUND" });
  await assert.rejects(s.save('community',{...draft,active:true},p.id),{code:'FORBIDDEN'});
  await assert.rejects(s.remove("community", p.id),{code:'FORBIDDEN'});
  await s.moderate('post',p.id,p.id,{},true);
  assert.equal(f.comments.size, 0);
});
test("strict fields, text filtering, length and missing IDs", async () => {
  const s = fixture().store;
  await assert.rejects(s.userPost("8", { ...draft, author_id: "9" }), {
    code: "INVALID_INPUT",
  });
  await assert.rejects(s.userPost("8", { ...draft, body: "시 발" }), {
    code: "CONTENT_BLOCKED",
  });
  await assert.rejects(s.userPost("8", { ...draft, title: "x".repeat(101) }), {
    code: "INVALID_INPUT",
  });
  await assert.rejects(s.userPost("8", { ...draft, body: "" }), {
    code: "INVALID_INPUT",
  });
  await assert.rejects(s.detail("community", "invalid"), { code: "NOT_FOUND" });
  assert.throws(
    () => policy.content("https://a https://b https://c https://d"),
    { code: "CONTENT_BLOCKED" }
  );
});
test("rate limit and channel cap are enforced in transaction; news remains admin-only API", async () => {
  const f = fixture(),
    s = f.store;
  for (let i = 0; i < 3; i++) await s.userPost("8", draft);
  await assert.rejects(s.userPost("8", draft), { code: "RATE_LIMITED" });
  assert.equal(f.posts.size, 3);
  const n = await s.save("news", {
    ...draft,
    category: "release",
    active: false,
    source_url: "https://example.invalid",
  });
  await assert.rejects(s.detail("news", n.id), { code: "NOT_FOUND" });
  await s.save(
    "news",
    {
      ...draft,
      category: "release",
      active: true,
      source_url: "https://example.invalid",
    },
    n.id
  );
  assert.equal((await s.list("news")).length, 1);
  for (let i = 0; i < 197; i++)
    f.posts.set("filler-" + i, {
      id: "filler-" + i,
      channel: "community",
      author_id: "other",
    });
  await assert.rejects(s.userPost("new", draft), { code: "EDITORIAL_LIMIT" });
});
test("HTTP routes use real session, Origin and CSRF guards with offline fixtures", async (t) => {
  const express = require("express");
  const connection = require("../db/connection");
  const { db } = await require("./helpers/admin-dashboard-fixture")();
  const saved = connection.getDatabase;
  connection.getDatabase = () => db;
  t.after(() => {
    connection.getDatabase = saved;
  });
  const config = require("../auth/config")({
    SESSION_SECRET: "offline-only-secret-".repeat(4),
    APP_ORIGIN: "http://127.0.0.1:8080",
  });
  const app = express();
  app.use(express.json());
  app.use("/api", require("../auth/middleware")(config));
  app.use("/api/auth", require("../routes/auth")(config));
  app.use(
    "/api",
    require("../routes/community")({
      store: fixture().store,
      photos:{capabilities:async()=>({enabled:true}),upload:async(uid,key,buffer)=>{assert(Buffer.isBuffer(buffer));if(buffer.length!==10*1024*1024)assert.equal(buffer.toString(),'offline-image');return {id:key};},adminFile:async(_id,actor)=>{assert(actor.id);return Buffer.from('review-image');}},
      admin: require("../auth/admin").requireAdmin({
        getDatabase: () => db,
        getEnv: () => ({ ADMIN_USER_IDS: "5,9" }),
      }),
    })
  );
  app.use((err, _req, res, _next) =>
    res.status(err.status || 503).json({ code: err.code })
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  function client() {
    let cookie = "",
      token = "";
    return async (
      method,
      path,
      body,
      origin = "http://127.0.0.1:8080",
      csrf = true
    ) => {
      const res = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api" + path,
        {
          method,
          headers: {
            "Content-Type": Buffer.isBuffer(body) ? "application/octet-stream" : "application/json",
            Origin: origin,
            ...(cookie ? { Cookie: cookie } : {}),
            ...(csrf ? { "X-CSRF-Token": token } : {}),
          },
          body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
        }
      );
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const data = res.headers.get('Content-Type')?.startsWith('image/') ? {data:Buffer.from(await res.arrayBuffer()).toString()} : await res.json();
      if (data.data?.csrf_token) token = data.data.csrf_token;
      return { status: res.status, data: data.data };
    };
  }
  const guest = client(),
    member = client(),
    admin = client();
  const login = async (c, email, password) => {
    await c("GET", "/auth/csrf");
    assert.equal(
      (await c("POST", "/auth/login", { email, password })).status,
      200
    );
  };
  await login(member, "member@example.com", "user-password-123");
  await login(admin, "mjc", "123456789");
  const photoPath='/editorial/community-photos/11111111-1111-4111-8111-111111111111',image=Buffer.from('offline-image');
  assert.equal((await member('PUT',photoPath,image)).status,200);
  assert.equal((await member('PUT',photoPath,Buffer.alloc(10*1024*1024))).status,200);
  assert.equal((await member('PUT',photoPath,Buffer.alloc(10*1024*1024+1))).status,413);
  assert.equal((await member('PUT',photoPath,image,undefined,false)).status,403);
  assert.equal((await member('PUT',photoPath,image,'https://untrusted.invalid')).status,403);
  const photoGuest=client();await photoGuest('GET','/auth/csrf');
  assert.equal((await photoGuest('PUT',photoPath,image)).status,401);
  const adminPhotoPath='/admin/community-photos/11111111-1111-4111-8111-111111111111';
  assert.equal((await photoGuest('GET',adminPhotoPath)).status,401);
  assert.equal((await member('GET',adminPhotoPath)).status,403);
  assert.equal((await admin('GET',adminPhotoPath)).data,'review-image');
  assert.equal(
    (await guest("POST", "/editorial/community", draft)).status,
    403
  );
  assert.equal(
    (
      await member(
        "POST",
        "/editorial/community",
        draft,
        "https://untrusted.invalid"
      )
    ).status,
    403
  );
  assert.equal(
    (await member("POST", "/editorial/community", draft, undefined, false))
      .status,
    403
  );
  const created = await member("POST", "/editorial/community", draft);
  assert.equal(created.status, 200);
  const p = created.data;
  assert.equal(
    (
      await member("POST", "/editorial/community/" + p.id + "/comments", {
        body: "의견",
      })
    ).status,
    200
  );
  assert.equal(
    (
      await member("PUT", "/admin/community/" + p.id + "/moderation", {
        hidden: true,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await admin("PUT", "/admin/community/" + p.id + "/moderation", {
        hidden: true,
      })
    ).status,
    200
  );
  assert.equal(
    (await guest("GET", "/editorial/community/" + p.id + "/comments")).status,
    404
  );
  assert.equal(
    (await admin("GET", "/admin/community/" + p.id + "/comments")).status,
    200
  );
  await guest("GET", "/auth/csrf");
  assert.equal(
    (await guest("POST", "/editorial/community", draft)).status,
    401
  );
});
