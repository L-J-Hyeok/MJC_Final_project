"use strict";
// Bounded deploy: only approved 005/006 and existing local data. No catalog import.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createStorage, sort } = require("../services/admin-storage-postgres");
const migrations = [
  ["005-editorial-community.sql", ["editorial_posts", "editorial_comments"]],
  [
    "006-admin-storage.sql",
    ["admin_storage_documents", "admin_candidate_review_history"],
  ],
];
const sources = [
  ["navigation", "admin-navigation.local.json"],
  ["candidate_reviews", "candidate-review-state.json"],
  ["candidate_report", "smartphone-verification-report-2026-11-12.json"],
];
function sourceData() {
  return sources.map(([key, file]) => {
    const full = path.resolve(__dirname, "../data", file);
    return {
      key,
      file,
      full,
      raw: fs.existsSync(full) ? fs.readFileSync(full) : null,
    };
  });
}
function validateDocument(key, payload) {
  if (key === "navigation") createStorage().validateMenu(payload);
  else if (key === "candidate_report") {
    if (
      !payload ||
      !Array.isArray(payload.candidates) ||
      payload.candidates.some(
        (c) => !c || typeof c.candidate_id !== "string" || !c.candidate_id
      ) ||
      new Set(payload.candidates.map((c) => c.candidate_id)).size !==
        payload.candidates.length
    )
      throw Error("INVALID_CANDIDATE_REPORT");
  } else {
    if (
      !payload ||
      typeof payload.reviews !== "object" ||
      Array.isArray(payload.reviews) ||
      payload.reviews === null
    )
      throw Error("INVALID_REVIEW_STATE");
    for (const [id, r] of Object.entries(payload.reviews))
      if (
        !id ||
        !r ||
        !["pending", "approved", "held", "rejected"].includes(r.admin_status) ||
        !Array.isArray(r.history)
      )
        throw Error("INVALID_REVIEW_STATE");
  }
}
async function deploy(db, { apply = false, backupRoot } = {}) {
  const data = sourceData();
  for (const s of data)
    if (s.raw) {
      s.payload = JSON.parse(s.raw.toString("utf8"));
      validateDocument(s.key, s.payload);
    }
  const before = {};
  for (const [, tables] of migrations)
    for (const table of tables) {
      const [rows] = await db.query(
        "SELECT to_regclass(:name) IS NOT NULL AS present",
        { replacements: { name: "public." + table } }
      );
      before[table] = rows[0].present;
    }
  if (!apply)
    return {
      mode: "plan",
      tables: before,
      sources: data.map((s) => ({
        file: s.file,
        present: !!s.raw,
        records:
          s.key === "candidate_report"
            ? s.payload?.candidates.length
            : s.key === "candidate_reviews"
            ? Object.keys(s.payload?.reviews || {}).length
            : undefined,
      })),
    };
  if (!backupRoot) throw Error("BACKUP_REQUIRED");
  fs.mkdirSync(backupRoot, { recursive: true });
  const manifest = {
    created_at: new Date().toISOString(),
    tables_before: before,
    files: [],
  };
  for (const s of data) {
    if (s.raw) {
      fs.writeFileSync(path.join(backupRoot, s.file), s.raw, { flag: "wx" });
      manifest.files.push({
        file: s.file,
        sha256: crypto.createHash("sha256").update(s.raw).digest("hex"),
      });
    }
  }
  const editorial = path.resolve(__dirname, "../data/editorial.local.json");
  if (fs.existsSync(editorial)) {
    const raw = fs.readFileSync(editorial);
    fs.writeFileSync(path.join(backupRoot, "editorial.local.json"), raw, {
      flag: "wx",
    });
    manifest.files.push({
      file: "editorial.local.json",
      sha256: crypto.createHash("sha256").update(raw).digest("hex"),
    });
  }
  fs.writeFileSync(
    path.join(backupRoot, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    { flag: "wx" }
  );
  const storage = createStorage(() => db);
  await db.transaction(async (transaction) => {
    await storage.lock("deploy", transaction);
    for (const [file, tables] of migrations) {
      const present = [];
      for (const table of tables) {
        const [r] = await db.query(
          "SELECT to_regclass(:name) IS NOT NULL AS present",
          { replacements: { name: "public." + table }, transaction }
        );
        present.push(r[0].present);
      }
      if (present.some(Boolean) && !present.every(Boolean))
        throw Error("PARTIAL_SCHEMA_STOP");
      if (!present.some(Boolean)) {
        const sql = fs
          .readFileSync(
            path.resolve(__dirname, "../db/migrations/postgres", file),
            "utf8"
          )
          .replace(/^BEGIN;\s*$/m, "")
          .replace(/^COMMIT;\s*$/m, "");
        await db.query(sql, { transaction });
      }
    }
    await validateSchema(db, transaction);
    for (const s of data) {
      if (!s.raw) continue;
      await storage.lock(
        s.key === "candidate_report" ? "candidate_reviews" : s.key,
        transaction
      );
      const existing = await storage.read(s.key, transaction);
      if (
        existing &&
        JSON.stringify(sort(existing.payload)) !==
          JSON.stringify(sort(s.payload))
      )
        throw Error("DOCUMENT_CONFLICT_" + s.key);
      if (!existing) await storage.write(s.key, s.payload, transaction);
      if (s.key === "candidate_reviews")
        await storage.audit(s.payload, transaction);
    }
  });
  return {
    mode: "applied",
    tables: await validateSchema(db),
    sources: data.map((s) => ({ file: s.file, imported: !!s.raw })),
  };
}
async function validateSchema(db, transaction) {
  const expected = {
    editorial_posts: [
      "id",
      "channel",
      "title",
      "body",
      "category",
      "active",
      "source_url",
      "author_id",
      "hidden",
      "deleted_at",
      "created_at",
      "updated_at",
      "published_at",
    ],
    editorial_comments: [
      "id",
      "post_id",
      "author_id",
      "body",
      "hidden",
      "deleted_at",
      "created_at",
      "updated_at",
    ],
    admin_storage_documents: ["key", "payload", "revision", "updated_at"],
    admin_candidate_review_history: [
      "candidate_id",
      "history_id",
      "entry",
      "recorded_at",
    ],
  };
  const result = {};
  for (const [table, columns] of Object.entries(expected)) {
    const [rows] = await db.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=:table",
      { replacements: { table }, transaction }
    );
    if (columns.some((c) => !rows.some((r) => r.column_name === c)))
      throw Error("SCHEMA_COLUMNS_MISMATCH_" + table);
    const [security] = await db.query(
      "SELECT c.relrowsecurity AS rls, pg_has_role(current_user,c.relowner,'USAGE') AS owner_access, (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS bypass, has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS anon_access,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS authenticated_access FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=:table",
      { replacements: { table }, transaction }
    );
    const s = security[0];
    if (
      !s?.rls ||
      s.anon_access ||
      s.authenticated_access ||
      (!s.owner_access && !s.bypass)
    )
      throw Error("SCHEMA_SECURITY_MISMATCH_" + table);
    result[table] = { rls: s.rls, browser_access: false, server_access: true };
  }
  return result;
}
if (require.main === module) {
  require("../config/loadEnv")();
  const db = require("../db/connection");
  (async () => {
    try {
      const c = await db.connect({ skipModels: true });
      const apply = process.argv.includes("--apply");
      console.log(
        JSON.stringify(
          await deploy(c, {
            apply,
            backupRoot: apply
              ? path.resolve(
                  __dirname,
                  "../../.tmp/admin-storage-backups",
                  new Date().toISOString().replace(/[:.]/g, "-")
                )
              : undefined,
          }),
          null,
          2
        )
      );
    } catch (e) {
      const safe =
        /^(PARTIAL_SCHEMA_STOP|DOCUMENT_CONFLICT_\w+|SCHEMA_\w+|INVALID_\w+|REVIEW_HISTORY_\w+)$/.test(
          e.message
        )
          ? e.message
          : "ADMIN_STORAGE_DEPLOY_FAILED";
      console.error(safe);
      const code = e.original?.code;
      if (/^[A-Z0-9]{5}$/.test(code || "")) console.error("SQLSTATE_" + code);
      process.exitCode = 1;
    } finally {
      await db.close();
    }
  })();
}
module.exports = { deploy, validateSchema, validateDocument };
