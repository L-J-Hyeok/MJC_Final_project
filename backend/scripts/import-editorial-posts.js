"use strict";
// Default: validate only. --apply is an explicit operator action after team approval.
const fs = require("node:fs");
const path = require("node:path");
const { validatePost } = require("../services/editorial-store");
const source = path.resolve(__dirname, "../data/editorial.local.json");
async function main() {
  const data = JSON.parse(fs.readFileSync(source, "utf8"));
  const rows = [];
  for (const channel of ["community", "news"]) {
    if (!Array.isArray(data[channel]) || data[channel].length > 200)
      throw Error("IMPORT_INVALID");
    for (const r of data[channel]) {
      validatePost(channel, r);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          r.id
        ) ||
        !Number.isFinite(Date.parse(r.created_at)) ||
        !Number.isFinite(Date.parse(r.updated_at)) ||
        (r.published_at !== null &&
          !Number.isFinite(Date.parse(r.published_at)))
      )
        throw Error("IMPORT_INVALID");
      rows.push({ ...r, channel, source_url: r.source_url || null });
    }
  }
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error("IMPORT_DUPLICATE");
  if (!process.argv.includes("--apply")) {
    console.log(
      "IMPORT_VALIDATED rows=" + rows.length + "; no DB connection or writes"
    );
    return;
  }
  require("../config/loadEnv")();
  const db = require("../db/connection");
  try {
    const c = await db.connect();
    await c.transaction(async (transaction) => {
      for (const channel of ["community", "news"])
        await c.query("SELECT pg_advisory_xact_lock(hashtext(:lock))", {
          replacements: { lock: "editorial-channel:" + channel },
          transaction,
        });
      for (const r of rows) {
        const [existing] = await c.query(
          "SELECT * FROM public.editorial_posts WHERE id=:id",
          { replacements: r, transaction }
        );
        if (existing.length) {
          const e = existing[0];
          if (
            [
              "channel",
              "title",
              "body",
              "category",
              "active",
              "source_url",
            ].some((k) => e[k] !== r[k]) ||
            ["created_at", "updated_at", "published_at"].some(
              (k) =>
                (e[k] == null ? null : +new Date(e[k])) !==
                (r[k] == null ? null : +new Date(r[k]))
            )
          )
            throw Error("IMPORT_CONFLICT");
          continue;
        }
        await c.query(
          "INSERT INTO public.editorial_posts(id,channel,title,body,category,active,source_url,created_at,updated_at,published_at) VALUES(:id,:channel,:title,:body,:category,:active,:source_url,:created_at,:updated_at,:published_at)",
          { replacements: r, transaction }
        );
      }
      const [counts] = await c.query(
        "SELECT channel,count(*)::int AS count FROM public.editorial_posts GROUP BY channel",
        { transaction }
      );
      if (counts.some((r) => r.count > 200)) throw Error("IMPORT_LIMIT");
    });
    console.log("IMPORT_COMMITTED");
  } finally {
    await db.close();
  }
}
main().catch(() => {
  console.error(
    "IMPORT_FAILED: source, schema, permissions or conflict; no source file removed"
  );
  process.exitCode = 1;
});
