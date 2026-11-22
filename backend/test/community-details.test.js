"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { createDetails, authorName } = require("../services/community-details");
const id = "11111111-1111-4111-8111-111111111111";
function fixture() {
  const f = {
    now: 0,
    enabled: true,
    post: { id, author_id: "5", active: true, hidden: false, deleted_at: null },
    count: 0,
    likes: new Set(),
    views: new Map(),
    device: null,
    phonePublic: true,
    catalogPublic: true,
    owned: new Map(),
    skuPublic: true,
  };
  let queue = Promise.resolve();
  const db = {
    getDialect: () => "postgres",
    transaction(fn) {
      const task = queue.then(async () => {
        const snapshot = structuredClone({
          count: f.count,
          likes: f.likes,
          views: f.views,
          device: f.device,
        });
        try {
          return await fn({});
        } catch (e) {
          Object.assign(f, snapshot);
          throw e;
        }
      });
      queue = task.catch(() => {});
      return task;
    },
    async query(sql, { replacements: v = {}, type } = {}) {
      let rows = [];
      if (sql.includes("to_regclass")) rows = [{ ready: f.enabled }];
      else if(sql.startsWith('SELECT variant_id,category,manual_specs_json FROM public.owned_devices')) { assert(sql.includes('user_id=:user')); assert(sql.includes('FOR SHARE'));const own=f.owned.get(v.id);rows=own&&own.user===v.user?[own]:[]; }
      else if(sql.startsWith('SELECT s.model_id,m.category_code FROM catalog_skus')){if(f.skuPublic&&v.sku==='22')rows=[{model_id:'17',category_code:'speaker'}];}
      else if (sql.includes("information_schema.COLUMNS")) return [];
      else if (sql.startsWith("SELECT * FROM public.editorial_posts"))
        rows =
          v.id === id && f.post.active && !f.post.hidden && !f.post.deleted_at
            ? [{ ...f.post }]
            : [];
      else if (sql.startsWith("SELECT s.model_name")) {
        assert(sql.includes("v.verified IS TRUE"));
        assert(sql.includes("s.is_test IS FALSE"));
        if (f.phonePublic && v.id === "17")
          rows = [
            {
              model_id: "8",
              variant_id: "17",
              model_name: "Test phone",
              brand: "unknown",
              model_number: "test",
            },
          ];
      } else if (sql.startsWith("SELECT m.id AS model_id")) {
        assert(sql.includes("m.publication_status='public'"));
        if (f.catalogPublic && v.id === "17" && v.category === "speaker")
          rows = [
            {
              model_id: "17",
              model_name: "Test speaker",
              brand: "unknown",
              model_number: "test",
            },
          ];
      } else if (sql.startsWith("INSERT INTO public.editorial_post_devices"))
        f.device = {
          category: v.category,
          smartphone_variant_id: v.variant,
          catalog_model_id: v.model,
        };
      else if (sql.startsWith("DELETE FROM public.editorial_post_devices"))
        f.device = null;
      else if (
        sql.startsWith("INSERT INTO public.editorial_post_recommendations")
      )
        f.likes.add(v.user);
      else if (
        sql.startsWith("DELETE FROM public.editorial_post_recommendations")
      )
        f.likes.delete(v.user);
      else if (sql.startsWith("DELETE FROM public.editorial_post_views")) {
        for (const [k, at] of f.views)
          if (at < f.now - 86400000) f.views.delete(k);
      } else if (sql.startsWith("INSERT INTO public.editorial_post_views")) {
        if (!f.views.has(v.hash) || f.views.get(v.hash) <= f.now - 1800000) {
          f.views.set(v.hash, f.now);
          rows = [{ post_id: id }];
        }
      } else if (sql.startsWith("INSERT INTO public.editorial_post_metrics"))
        f.count++;
      else if (sql.startsWith("SELECT COALESCE"))
        rows = [
          {
            view_count: String(f.count),
            recommendation_count: String(f.likes.size),
            recommended: f.likes.has(v.user),
          },
        ];
      else if (sql.startsWith("SELECT p.id,COALESCE"))
        rows = [
          {
            id,
            view_count: String(f.count),
            recommendation_count: String(f.likes.size),
            recommended: f.likes.has(v.user),
            ...f.device,
          },
        ];
      else throw Error("UNHANDLED_SQL");
      return type ? rows : [rows, {}];
    },
  };
  f.db = db;
  f.service = createDetails(
    () => db,
    () => "offline-secret-for-community-tests"
  );
  return f;
}
test("display aliases do not expose email/login; KST formatting uses created time", () => {
  const name = authorName("5", "test-secret");
  assert.equal(name, authorName("5", "test-secret"));
  assert.notEqual(name, authorName("6", "test-secret"));
  assert.match(name, /^기기친구-[A-F0-9]{8}$/);
  assert.equal(authorName(null, "test-secret"), "작성자 정보 없음");
  const vm = require("node:vm"),
    fs = require("node:fs"),
    path = require("node:path");
  const src = fs
    .readFileSync(
      path.resolve(__dirname, "../../front/src/utils/communityPresentation.js"),
      "utf8"
    )
    .replace(/export /g, "");
  const context = {};
  vm.runInNewContext(
    src + ';result=communityTime("2026-11-22T00:05:00Z");',
    context
  );
  assert.equal(context.result.replace(/\D/g, ""), "202611220905");
});
test("only exact selected-device hashtags become links; markup stays text", () => {
  const vm = require("node:vm"),
    fs = require("node:fs"),
    path = require("node:path");
  const src = fs
    .readFileSync(
      path.resolve(__dirname, "../../front/src/utils/communityPresentation.js"),
      "utf8"
    )
    .replace(/export /g, "");
  const c = {};
  vm.runInNewContext(
    src +
      ';parts=communityBodyParts("<script> #GalaxyS25 #GalaxyS25Ultra #다른태그",{hashtag:"#GalaxyS25"});',
    c
  );
  assert.equal(c.parts.filter((p) => p.linked).length, 1);
  assert.equal(
    c.parts.map((p) => p.text).join(""),
    "<script> #GalaxyS25 #GalaxyS25Ultra #다른태그"
  );
});
test("foreground view API deduplicates for 30 min, persists between instances and never counts hidden/deleted posts", async () => {
  const f = fixture(),
    s = f.service;
  await Promise.all([s.view(id, "user:8"), s.view(id, "user:8")]);
  assert.equal(f.count, 1);
  await createDetails(
    () => f.db,
    () => "offline-secret-for-community-tests"
  ).view(id, "user:8");
  assert.equal(f.count, 1);
  f.now = 1800000;
  await s.view(id, "user:8");
  assert.equal(f.count, 2);
  await s.view(id, "user:9");
  assert.equal(f.count, 3);
  f.post.hidden = true;
  await assert.rejects(s.view(id, "user:10"), { code: "NOT_FOUND" });
  assert.equal(f.count, 3);
  f.post.hidden = false;
  f.post.deleted_at = "deleted";
  await assert.rejects(s.view(id, "user:10"), { code: "NOT_FOUND" });
  f.post.deleted_at = null;
  f.post.active = false;
  await assert.rejects(s.view(id, "user:10"), { code: "NOT_FOUND" });
  await assert.rejects(s.view("invalid", "user:10"), { code: "NOT_FOUND" });
  assert([...f.views.keys()].every((k) => /^[a-f0-9]{64}$/.test(k)));
});
test("recommendation is user-unique, idempotent and self-recommendation is rejected", async () => {
  const f = fixture(),
    s = f.service;
  await Promise.all([
    s.recommend(id, "8", { recommended: true }),
    s.recommend(id, "8", { recommended: true }),
    s.recommend(id, "9", { recommended: true }),
  ]);
  assert.equal(f.likes.size, 2);
  const status = await s.recommend(id, "8", { recommended: true });
  assert.equal(status.recommended, true);
  assert.equal(status.recommendation_count, "2");
  await s.recommend(id, "8", { recommended: false });
  await s.recommend(id, "8", { recommended: false });
  assert.equal(f.likes.size, 1);
  await assert.rejects(s.recommend(id, "5", { recommended: true }), {
    code: "SELF_RECOMMENDATION",
  });
  await assert.rejects(
    s.recommend(id, "8", { recommended: true, user_id: "5" }),
    { code: "INVALID_INPUT" }
  );
  f.post.hidden = true;
  await assert.rejects(s.recommend(id, "8", { recommended: true }), {
    code: "NOT_FOUND",
  });
});
test("device references validate table/category/variant namespaces, current publication and real compare links", async () => {
  const f = fixture(),
    s = f.service;
  for (const d of [
    { category: "smartphone", model_id: "17" },
    { category: "speaker", variant_id: "17" },
    { category: "toString", model_id: "17" },
    { category: "speaker", model_id: "-1" },
    { category: "speaker", model_id: "17", url: "https://untrusted.invalid" },
  ])
    assert.throws(() => s.validateDevice(d), { code: "INVALID_INPUT" });
  await s.saveDevice(id, { category: "smartphone", variant_id: "17" }, {});
  assert.equal(f.device.smartphone_variant_id, "17");
  assert.equal(f.device.catalog_model_id, null);
  const phone = await s.resolveDevice({
    category: "smartphone",
    variant_id: "17",
  });
  assert.deepEqual(phone.info_route, {
    path: "/compare",
    query: { category: "smartphone", variants: "17" },
  });
  await s.saveDevice(id, { category: "speaker", model_id: "17" }, {});
  assert.equal(f.device.catalog_model_id, "17");
  const [decorated] = await s.decorate([f.post], "8");
  assert.deepEqual(decorated.related_device.info_route, {
    path: "/compare",
    query: { category: "speaker", model_id: "17" },
  });
  f.catalogPublic = false;
  assert.equal((await s.decorate([f.post], "8"))[0].related_device, null);
  await assert.rejects(
    s.saveDevice(id, { category: "speaker", model_id: "17" }, {}),
    { code: "DEVICE_UNAVAILABLE" }
  );
  await s.saveDevice(id, null, {});
  assert.equal(f.device, null);
  f.enabled = false;
  const [pending] = await s.decorate([f.post], "8");
  assert.equal(pending.metrics_ready, false);
  assert.equal(pending.view_count, null);
  await assert.rejects(s.view(id, "user:8"), {
    code: "EDITORIAL_UPGRADE_REQUIRED",
  });
});
test("new interaction endpoints retain session, Origin, CSRF and self-recommendation guards", async (t) => {
  const express = require("express"),
    connection = require("../db/connection");
  const helper = await require("./helpers/admin-dashboard-fixture")();
  const saved = connection.getDatabase;
  connection.getDatabase = () => helper.db;
  t.after(() => (connection.getDatabase = saved));
  const config = require("../auth/config")({
      SESSION_SECRET: "offline-http-test-".repeat(4),
      APP_ORIGIN: "http://127.0.0.1:8080",
    }),
    f = fixture();
  const app = express();
  app.use(express.json());
  app.use("/api", require("../auth/middleware")(config));
  app.use("/api/auth", require("../routes/auth")(config));
  app.use(
    "/api",
    require("../routes/community")({ store: {}, details: f.service })
  );
  app.use((e, _q, r, _n) =>
    r.status(e.status || 503).json({ error: { code: e.code } })
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  function client() {
    let cookie = "",
      token = "";
    return async (method, url, body, csrf = true, extra = {}) => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api" + url,
        {
          method,
          headers: {
            "Content-Type": "application/json",
            Origin: "http://127.0.0.1:8080",
            ...(cookie ? { Cookie: cookie } : {}),
            ...(csrf ? { "X-CSRF-Token": token } : {}),
            ...extra,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }
      );
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const data = await r.json();
      if (data.data?.csrf_token) token = data.data.csrf_token;
      return { status: r.status, data };
    };
  }
  const guest = client(),
    user = client(),
    owner = client();
  for (const [c, email, password] of [
    [user, "member@example.com", "user-password-123"],
    [owner, "mjc", "123456789"],
  ]) {
    await c("GET", "/auth/csrf");
    assert.equal(
      (await c("POST", "/auth/login", { email, password })).status,
      200
    );
  }
  const path = "/editorial/community/" + id;
  await guest("GET", "/auth/csrf");
  assert.equal(
    (await guest("PUT", path + "/recommendation", { recommended: true }))
      .status,
    401
  );
  assert.equal(
    (await user("PUT", path + "/recommendation", { recommended: true }, false))
      .status,
    403
  );
  assert.equal(
    (
      await user("PUT", path + "/recommendation", { recommended: true }, true, {
        Origin: "https://untrusted.invalid",
      })
    ).status,
    403
  );
  assert.equal(
    (await user("PUT", path + "/recommendation", { recommended: true })).status,
    200
  );
  assert.equal(f.likes.size, 1);
  assert.equal(
    (await owner("PUT", path + "/recommendation", { recommended: true }))
      .status,
    403
  );
  assert.equal(
    (
      await user("POST", path + "/view", {}, true, {
        "Sec-Purpose": "prefetch",
      })
    ).status,
    422
  );
  assert.equal(f.count, 0);
  assert.equal((await user("POST", path + "/view", {})).status, 200);
  assert.equal(f.count, 1);
});

test('owned-device link uses only owner data, validates SKU/model and survives owned-device removal',async()=>{
 const f=fixture(),s=f.service;
 f.owned.set('1',{user:'8',variant_id:'17',category:'smartphone',manual_specs_json:null,purchase_price_krw:999999,pain_points:'private'});
 await s.saveDevice(id,{owned_device_id:'1'},{},'8');assert.deepEqual(f.device,{category:'smartphone',smartphone_variant_id:'17',catalog_model_id:null});
 await assert.rejects(s.fromOwned('9','1',{}),{code:'NOT_FOUND'});
 assert.throws(()=>s.validateDevice({owned_device_id:'1',user_id:'8'}),{code:'INVALID_INPUT'});
 f.owned.delete('1');assert.equal(f.device.smartphone_variant_id,'17');assert(await s.resolveDevice({category:'smartphone',variant_id:'17'}));
 f.owned.set('2',{user:'8',variant_id:null,category:'speaker',manual_specs_json:{_catalog_ref:{category:'speaker',model_id:'17',sku_id:'22'}}});
 await s.saveDevice(id,{owned_device_id:'2'},{},'8');assert.equal(f.device.catalog_model_id,'17');
 f.owned.get('2').manual_specs_json._catalog_ref.model_id='18';await assert.rejects(s.fromOwned('8','2',{}),{code:'DEVICE_UNAVAILABLE'});
 f.owned.get('2').manual_specs_json._catalog_ref.model_id='17';f.skuPublic=false;await assert.rejects(s.fromOwned('8','2',{}),{code:'DEVICE_UNAVAILABLE'});
 f.owned.set('3',{user:'8',variant_id:null,category:'speaker',manual_specs_json:{}});await assert.rejects(s.fromOwned('8','3',{}),{code:'DEVICE_UNAVAILABLE'});
 f.phonePublic=false;f.owned.set('4',{user:'8',variant_id:'17',category:'smartphone'});await assert.rejects(s.fromOwned('8','4',{}),{code:'DEVICE_UNAVAILABLE'});
});
