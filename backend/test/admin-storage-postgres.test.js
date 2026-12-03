"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  createStorage,
  createReviewStore,
} = require("../services/admin-storage-postgres");
function fixture() {
  const docs = new Map([
      [
        "candidate_report",
        {
          payload: {
            checked_at: "2026-11-12",
            candidates: [
              {
                candidate_id: "sample",
                candidate_kind: "new_model",
                verification_status: "REVIEW_REQUIRED",
                model_name: "Offline sample",
              },
            ],
          },
          revision: 1,
        },
      ],
    ]),
    history = new Map();
  let queue = Promise.resolve();
  const db = {
    transaction(fn) {
      const result = queue.then(async () => {
        const d = structuredClone(docs),
          h = structuredClone(history);
        try {
          return await fn({});
        } catch (e) {
          docs.clear();
          history.clear();
          for (const [k, v] of d) docs.set(k, v);
          for (const [k, v] of h) history.set(k, v);
          throw e;
        }
      });
      queue = result.catch(() => {});
      return result;
    },
    async query(sql, { replacements: v = {} } = {}) {
      if (sql.includes("pg_advisory")) return [[], {}];
      if (sql.startsWith("SELECT payload"))
        return [
          [...(docs.has(v.key) ? [structuredClone(docs.get(v.key))] : [])],
          {},
        ];
      if (sql.startsWith("INSERT INTO public.admin_storage_documents")) {
        docs.set(v.key, {
          payload: JSON.parse(v.payload),
          revision: (docs.get(v.key)?.revision || 0) + 1,
        });
        return [[], {}];
      }
      if (sql.startsWith("SELECT candidate_id,history_id,entry")) {
        const ids = new Set(v.candidateIds || []);
        const rows = [];
        for (const [k, entry] of history) {
          const sep = k.indexOf(":");
          const cid = k.slice(0, sep), hid = k.slice(sep + 1);
          if (ids.has(cid)) rows.push({ candidate_id: cid, history_id: hid, entry: structuredClone(entry) });
        }
        return [rows, {}];
      }
      const key = v.candidateId + ":" + v.id;
      if (sql.startsWith("SELECT entry"))
        return [
          history.has(key)
            ? [{ entry: structuredClone(history.get(key)) }]
            : [],
          {},
        ];
      if (sql.startsWith("INSERT INTO public.admin_candidate_review_history")) {
        assert(!history.has(key));
        history.set(key, JSON.parse(v.entry));
        return [[], {}];
      }
      throw Error("UNEXPECTED_SQL");
    },
  };
  return { db, docs, history };
}
test("menu settings are shared between store instances and invalid paths rejected", async () => {
  const f = fixture(),
    a = createStorage(() => f.db),
    b = createStorage(() => f.db);
  assert.deepEqual(await a.readMenu(), [
    "/recommend",
    "/compare",
    "/upgrade",
    "/pc",
  ]);
  await a.saveMenu(["/compare"]);
  assert.deepEqual(await b.readMenu(), ["/compare"]);
  await assert.rejects(a.saveMenu(["/admin"]), { code: "INVALID_INPUT" });
  await b.saveMenu([]);
  assert.deepEqual(await createStorage(() => f.db).readMenu(), []);
});
test("concurrent reviews preserve transitions and audit, duplicate request is idempotent", async () => {
  const f = fixture(),
    a = createReviewStore(() => f.db),
    b = createReviewStore(() => f.db);
  const input = {
    candidateId: "sample",
    adminUser: { id: "5", email: "offline@example.invalid" },
    liveIndex: null,
  };
  await Promise.all([
    a.reviewCandidate({ ...input, action: "hold", reason: "확인 필요" }),
    b.reviewCandidate({ ...input, action: "reject", reason: "근거 부족" }),
  ]);
  const row = await a.getCandidateById("sample");
  assert.equal(row.admin_review.history.length, 2);
  assert.equal(f.history.size, 2);
  assert.equal(row.admin_review.history[1].from_admin_status, "held");
  await b.reviewCandidate({ ...input, action: "reject", reason: "근거 부족" });
  assert.equal(f.history.size, 2);
  const reloaded = await createReviewStore(() => f.db).getCandidateById(
    "sample"
  );
  assert.equal(reloaded.admin_review.admin_status, "rejected");
  assert.equal(reloaded.admin_review.reviewed_by.id, "5");
  const storage = createStorage(() => f.db),
    old = f.history.values().next().value;
  await assert.rejects(
    f.db.transaction((t) =>
      storage.audit(
        { reviews: { sample: { history: [{ ...old, reason: "tampered" }] } } },
        t
      )
    ),
    /REVIEW_HISTORY_CONFLICT/
  );
  assert.equal(f.history.size, 2);
});
test("failed asynchronous persistence rolls back a review", async () => {
  let saved = false;
  const {
    createCandidateReviewStore,
  } = require("../services/smartphone-candidate-review-store");
  const s = createCandidateReviewStore({
    loadReport: () => ({
      candidates: [
        { candidate_id: "sample", verification_status: "REVIEW_REQUIRED" },
      ],
    }),
    loadState: () => ({ reviews: {} }),
    saveState: async () => {
      saved = true;
      throw Error("WRITE_FAILED");
    },
  });
  await assert.rejects(
    s.reviewCandidate({
      candidateId: "sample",
      action: "hold",
      reason: "확인 필요",
      adminUser: { id: "5", email: "offline@example.invalid" },
      liveIndex: null,
    }),
    /WRITE_FAILED/
  );
  assert(saved);
});
test("HTTP menu and review use existing session, admin and CSRF boundaries", async (t) => {
  const express = require("express"),
    connection = require("../db/connection");
  const helper = await require("./helpers/admin-dashboard-fixture")();
  const f = fixture();
  helper.db.query = f.db.query;
  helper.db.transaction = f.db.transaction;
  const saved = connection.getDatabase;
  connection.getDatabase = () => helper.db;
  t.after(() => (connection.getDatabase = saved));
  const config = require("../auth/config")({
    SESSION_SECRET: "offline-test-secret-".repeat(4),
    APP_ORIGIN: "http://127.0.0.1:8080",
  });
  const opts = {
    getDatabase: () => helper.db,
    getEnv: () => ({ ADMIN_USER_IDS: "5,9", NODE_ENV: "production" }),
    loadLiveIndex: async () => null,
  };
  const app = express();
  app.use(express.json());
  app.use("/api", require("../auth/middleware")(config));
  app.use("/api/auth", require("../routes/auth")(config));
  app.use(
    "/api",
    require("../routes/admin-dashboard").createPublicAnnouncementsRouter(opts)
  );
  app.use("/api/admin", require("../routes/admin-candidates")(opts));
  app.use(
    "/api/admin",
    require("../routes/admin-dashboard").createAdminDashboardRouter(opts)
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
    return async (method, url, body, csrf = true) => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api" + url,
        {
          method,
          headers: {
            "Content-Type": "application/json",
            Origin: "http://127.0.0.1:8080",
            ...(cookie ? { Cookie: cookie } : {}),
            ...(csrf ? { "X-CSRF-Token": token } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }
      );
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const data = await r.json();
      if (data.data?.csrf_token) token = data.data.csrf_token;
      return { status: r.status, data: data.data };
    };
  }
  const admin = client(),
    user = client(),
    guest = client();
  for (const [c, email, password] of [
    [admin, "mjc", "123456789"],
    [user, "member@example.com", "user-password-123"],
  ]) {
    await c("GET", "/auth/csrf");
    assert.equal(
      (await c("POST", "/auth/login", { email, password })).status,
      200
    );
  }
  assert.equal(
    (await user("PUT", "/admin/navigation-settings", { visible: [] })).status,
    403
  );
  assert.equal(
    (await admin("PUT", "/admin/navigation-settings", { visible: [] }, false))
      .status,
    403
  );
  assert.equal(
    (
      await admin("PUT", "/admin/navigation-settings", {
        visible: ["/compare"],
      })
    ).status,
    200
  );
  assert.deepEqual((await guest("GET", "/navigation-settings")).data, [
    "/compare",
  ]);
  assert.equal(
    (
      await user("POST", "/admin/candidates/sample/review", {
        action: "hold",
        reason: "검토 필요",
      })
    ).status,
    403
  );
  assert.equal(
    (
      await admin("POST", "/admin/candidates/sample/review", {
        action: "hold",
        reason: "검토 필요",
      })
    ).status,
    200
  );
  assert.equal(
    (await admin("GET", "/admin/session")).data.review_persistence_mode,
    "supabase_postgres"
  );
});
