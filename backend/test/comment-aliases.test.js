"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const pid = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
function fixture() {
  const posts = new Map([
      [pid, { id: pid, author_id: "5", active: true }],
      [other, { id: other, author_id: "6", active: true }],
    ]),
    aliases = [],
    comments = new Map();
  let q = Promise.resolve(),
    tick = 0;
  const f = { enabled: true, posts, aliases, comments };
  const db = {
    transaction(fn) {
      const r = q.then(() => fn({ locked: false }));
      q = r.catch(() => {});
      return r;
    },
    async query(sql, { replacements: v = {}, transaction: t } = {}) {
      if (sql.includes("to_regclass")) return [[{ ready: f.enabled }], {}];
      if (sql.includes("pg_advisory")) return [[], {}];
      if (sql.startsWith("SELECT * FROM public.editorial_posts")) {
        if (t) {
          assert(sql.includes("FOR UPDATE"));
          t.locked = true;
        } else {
          assert(!sql.includes("FOR UPDATE"));
        }
        const p = posts.get(v.id);
        return [p && p.active && !p.hidden && !p.deleted_at ? [p] : [], {}];
      }
      if (sql.includes("editorial_comment_aliases")) {
        assert(t.locked);
        if (sql.startsWith("SELECT"))
          return [
            aliases.filter((r) => r.post_id === v.pid && r.user_id === v.uid),
            {},
          ];
        const n =
          1 +
          Math.max(
            0,
            ...aliases
              .filter((r) => r.post_id === v.pid)
              .map((r) => r.anonymous_number)
          );
        const row = { post_id: v.pid, user_id: v.uid, anonymous_number: n };
        aliases.push(row);
        return [[row], {}];
      }
      if (sql.includes("count(*)")) return [[{ count: 0 }], {}];
      if (sql.startsWith("INSERT INTO public.editorial_comments")) {
        assert(t.locked);
        const now = new Date(1700000000000 + tick++ * 1000).toISOString();
        const row = {
          ...v,
          post_id: v.pid,
          author_id: v.uid,
          created_at: now,
          updated_at: now,
          hidden: false,
          deleted_at: null,
        };
        comments.set(v.id, row);
        return [[row], {}];
      }
      let rows = [...comments.values()].filter(
        (r) => (!v.id || r.id === v.id) && (!v.pid || r.post_id === v.pid)
      );
      if (sql.includes("hidden=false"))
        rows = rows.filter((r) => !r.hidden && !r.deleted_at);
      if (sql.startsWith("SELECT")) return [rows.map((r) => ({ ...r })), {}];
      if (sql.startsWith("DELETE")) {
        for (const r of rows) comments.delete(r.id);
        return [rows, {}];
      }
      if (sql.startsWith("UPDATE")) {
        for (const r of rows) {
          if (sql.includes("SET hidden")) r.hidden = v.hidden;
          else if (sql.includes("SET deleted_at")) r.deleted_at = "deleted";
          else {
            r.body = v.body;
            r.updated_at = new Date().toISOString();
          }
        }
        return [rows, {}];
      }
      throw Error("UNHANDLED_SQL");
    },
  };
  f.store = require("../services/editorial-postgres").createStore(() => db);
  return f;
}
test("post author excluded; aliases are post-local, shared across comments and persisted across store reads", async () => {
  const f = fixture(),
    s = f.store;
  await s.comment("5", pid, { body: "글쓴이" });
  await s.comment("8", pid, { body: "첫 댓글" });
  await s.comment("9", pid, { body: "둘째" });
  await s.comment("8", pid, { body: "재댓글" });
  await s.comment("9", other, { body: "다른 글" });
  const rows = await s.comments(pid, false, "8");
  assert.deepEqual(
    rows.map((r) => r.author_name),
    ["작성자", "익명 1", "익명 2", "익명 1"]
  );
  assert.deepEqual(
    rows.map((r) => r.can_edit),
    [false, true, false, true]
  );
  assert(rows.every((r) => !Object.hasOwn(r, "author_id")));
  assert.equal((await s.comments(other))[0].author_name, "익명 1");
  assert.deepEqual(
    [...(await s.comments(pid))].reverse().map((r) => r.author_name),
    ["익명 1", "익명 2", "익명 1", "작성자"]
  );
  assert.equal(f.aliases.length, 3);
});
test("hide, soft delete, permanent deletion and account removal never recycle aliases", async () => {
  const f = fixture(),
    s = f.store;
  const a = await s.comment("8", pid, { body: "첫 댓글" }),
    b = await s.comment("9", pid, { body: "둘째" });
  await s.moderate("comment", pid, a.id, { hidden: true });
  await s.comment("10", pid, { body: "셋째" });
  assert.equal((await s.comments(pid)).at(-1).author_name, "익명 3");
  await s.moderate("comment", pid, a.id, {}, true);
  await s.comment("11", pid, { body: "넷째" });
  assert.equal((await s.comments(pid)).at(-1).author_name, "익명 4");
  await s.comment("9", pid, {}, b.id, true);
  await s.comment("8", pid, { body: "다시 작성" });
  assert.equal((await s.comments(pid)).at(-1).author_name, "익명 1");
  const row = f.comments.get(b.id);
  row.deleted_at = null;
  row.author_id = null;
  f.aliases.find((r) => r.user_id === "9").user_id = null;
  assert.equal(
    (await s.comments(pid)).find((r) => r.id === b.id).author_name,
    "익명 2"
  );
});
test("simultaneous comments allocate one stable number per user under parent lock", async () => {
  const f = fixture(),
    s = f.store;
  await Promise.all([
    s.comment("8", pid, { body: "a" }),
    s.comment("9", pid, { body: "b" }),
    s.comment("8", pid, { body: "c" }),
  ]);
  assert.equal(f.aliases.length, 2);
  assert.deepEqual(
    (await s.comments(pid)).map((r) => r.author_name),
    ["익명 1", "익명 2", "익명 1"]
  );
});
test("pending migration never exposes numeric author IDs or breaks legacy comments", async () => {
  const f = fixture();
  f.enabled = false;
  await f.store.comment("8", pid, { body: "existing" });
  const r = (await f.store.comments(pid))[0];
  assert.equal(r.author_name, "익명");
  assert.equal(r.alias_ready, false);
  assert(!Object.hasOwn(r, "author_id"));
});
test("relative times clamp future dates, handle invalid dates and retain exact KST date after seven days", () => {
  const fs = require("node:fs"),
    path = require("node:path"),
    vm = require("node:vm");
  const src = fs
    .readFileSync(
      path.resolve(__dirname, "../../front/src/utils/communityPresentation.js"),
      "utf8"
    )
    .replace(/export /g, "");
  const c = {};
  vm.runInNewContext(
    src + ";relative=commentRelativeTime;absolute=communityTime;",
    c
  );
  const now = Date.parse("2026-11-22T03:00:00Z");
  const at = (sec) => new Date(now - sec * 1000).toISOString();
  for (const [sec, label] of [
    [0, "방금"],
    [59, "방금"],
    [180, "3분 전"],
    [7200, "2시간 전"],
    [86400, "어제"],
    [259200, "3일 전"],
    [-60, "방금"],
  ])
    assert.equal(c.relative(at(sec), now), label);
  assert.equal(c.relative("bad", now), "시간 정보 없음");
  assert.match(c.relative(at(604800), now), /2026/);
  assert(c.absolute("2026-11-22T03:00:00Z").includes("12:00"));
});
