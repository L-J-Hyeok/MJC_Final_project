"use strict";
const connection = require("../db/connection");
const menuPaths = ["/recommend", "/compare", "/upgrade", "/pc"];
function createStorage(getDb = () => connection.getDatabase()) {
  async function read(key, transaction) {
    const [rows] = await getDb().query(
      "SELECT payload,revision FROM public.admin_storage_documents WHERE key=:key",
      { replacements: { key }, transaction }
    );
    return rows?.[0] || null;
  }
  async function lock(key, transaction) {
    await getDb().query("SELECT pg_advisory_xact_lock(hashtext(:key))", {
      replacements: { key: "admin-storage:" + key },
      transaction,
    });
  }
  async function write(key, payload, transaction) {
    await getDb().query(
      "INSERT INTO public.admin_storage_documents(key,payload) VALUES(:key,CAST(:payload AS jsonb)) ON CONFLICT(key) DO UPDATE SET payload=EXCLUDED.payload,revision=admin_storage_documents.revision+1,updated_at=now()",
      { replacements: { key, payload: JSON.stringify(payload) }, transaction }
    );
  }
  async function readMenu() {
    const row = await read("navigation");
    return row ? validateMenu(row.payload) : [...menuPaths];
  }
  async function saveMenu(value) {
    const selection = validateMenu(value);
    await getDb().transaction(async (t) => {
      await lock("navigation", t);
      await write("navigation", selection, t);
    });
    return selection;
  }
  function validateMenu(value) {
    if (!Array.isArray(value) || !value.every((v) => menuPaths.includes(v)))
      throw Object.assign(new Error("INVALID_INPUT"), {
        code: "INVALID_INPUT",
        status: 422,
      });
    return menuPaths.filter((p) => value.includes(p));
  }
  async function audit(state, t) {
    const entries = [];
    const candidateIds = new Set();
    for (const [candidateId, review] of Object.entries(state.reviews || {})) {
      for (const entry of review.history || []) {
        if (!entry.history_id) throw Error("REVIEW_HISTORY_INVALID");
        candidateIds.add(candidateId);
        entries.push([candidateId, entry]);
      }
    }
    if (!entries.length) return;
    const [existingRows] = await getDb().query(
      "SELECT candidate_id,history_id,entry FROM public.admin_candidate_review_history WHERE candidate_id IN (:candidateIds)",
      { replacements: { candidateIds: [...candidateIds] }, transaction: t }
    );
    const existingMap = new Map(
      (existingRows || []).map((row) => [
        `${row.candidate_id}\0${row.history_id}`,
        row.entry,
      ])
    );
    for (const [candidateId, entry] of entries) {
      const key = `${candidateId}\0${entry.history_id}`;
      if (existingMap.has(key)) {
        if (
          JSON.stringify(sort(existingMap.get(key))) !==
          JSON.stringify(sort(entry))
        )
          throw Error("REVIEW_HISTORY_CONFLICT");
      } else {
        await getDb().query(
          "INSERT INTO public.admin_candidate_review_history(candidate_id,history_id,entry) VALUES(:candidateId,:id,CAST(:entry AS jsonb))",
          {
            replacements: {
              candidateId,
              id: entry.history_id,
              entry: JSON.stringify(entry),
            },
            transaction: t,
          }
        );
        existingMap.set(key, entry);
      }
    }
  }
  async function runReview(method, args) {
    return getDb().transaction(async (t) => {
      await lock("candidate_reviews", t);
      const report = await read("candidate_report", t),
        state = await read("candidate_reviews", t);
      if (!report)
        throw Object.assign(new Error("CANDIDATE_REPORT_MISSING"), {
          code: "CANDIDATE_REPORT_MISSING",
        });
      const previous = state?.payload || {
        schema_version: 1,
        storage_kind: "supabase_postgres",
        reviews: {},
      };
      const engine =
        require("./smartphone-candidate-review-store").createCandidateReviewStore(
          {
            loadReport: () => report.payload,
            loadState: () => previous,
            saveState: async (next) => {
              next.storage_kind = "supabase_postgres";
              await audit(next, t);
              await write("candidate_reviews", next, t);
            },
          }
        );
      return engine[method](...args);
    });
  }
  return {
    read,
    write,
    lock,
    readMenu,
    saveMenu,
    validateMenu,
    audit,
    runReview,
  };
}
function sort(v) {
  if (Array.isArray(v)) return v.map(sort);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sort(v[k])])
    );
  return v;
}
function createReviewStore(getDb) {
  const storage = createStorage(getDb);
  return {
    storageMode: "supabase_postgres",
    ...Object.fromEntries(
      [
        "listCandidates",
        "getCandidateById",
        "reviewCandidate",
        "recordCandidateRegistration",
      ].map((method) => [method, (...args) => storage.runReview(method, args)])
    ),
  };
}
module.exports = { createStorage, createReviewStore, menuPaths, sort };
