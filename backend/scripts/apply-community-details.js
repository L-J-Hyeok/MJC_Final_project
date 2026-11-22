"use strict";
// Explicitly approved 007 only. Does not write posts, users, views or recommendations.
const fs = require("node:fs"),
  path = require("node:path");
const tables = [
  "editorial_post_devices",
  "editorial_post_metrics",
  "editorial_post_views",
  "editorial_post_recommendations",
];
async function check(db, transaction) {
  const rows = [];
  for (const table of tables) {
    const [r] = await db.query(
      "SELECT c.relname AS name,c.relrowsecurity AS rls, has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS anon_access,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS authenticated_access FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=:table",
      { replacements: { table }, transaction }
    );
    if (!r[0]?.rls || r[0].anon_access || r[0].authenticated_access)
      throw Error("COMMUNITY_SCHEMA_SECURITY_INVALID");
    rows.push({ name: table, rls: true, browser_access: false });
  }
  return rows;
}
async function main() {
  require("../config/loadEnv")();
  const db = require("../db/connection");
  try {
    const c = await db.connect({ skipModels: true }),
      apply = process.argv.includes("--apply");
    const [before] = await c.query(
      "SELECT (SELECT count(*)::int FROM public.editorial_posts) AS posts,(SELECT count(*)::int FROM public.editorial_comments) AS comments"
    );
    const present = [];
    for (const table of tables) {
      const [r] = await c.query(
        "SELECT to_regclass(:name) IS NOT NULL AS present",
        { replacements: { name: "public." + table } }
      );
      present.push(r[0].present);
    }
    if (!apply) {
      console.log(
        JSON.stringify({
          mode: "plan",
          existing_tables: present.filter(Boolean).length,
          total_tables: 4,
          existing_data: before[0],
        })
      );
      return;
    }
    const folder = path.resolve(
      __dirname,
      "../../.tmp/community-details-backups",
      new Date().toISOString().replace(/[:.]/g, "-")
    );
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, "schema-before.json"),
      JSON.stringify(
        {
          tables: tables.map((name, i) => ({ name, present: present[i] })),
          existing_data: before[0],
        },
        null,
        2
      ),
      { flag: "wx" }
    );
    let applied = false;
    await c.transaction(async (transaction) => {
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtext('community-details-007'))",
        { transaction }
      );
      const current = [];
      for (const table of tables) {
        const [r] = await c.query(
          "SELECT to_regclass(:name) IS NOT NULL AS present",
          { replacements: { name: "public." + table }, transaction }
        );
        current.push(r[0].present);
      }
      if (current.some(Boolean) && !current.every(Boolean))
        throw Error("COMMUNITY_PARTIAL_SCHEMA_STOP");
      if (!current.some(Boolean)) {
        const sql = fs
          .readFileSync(
            path.resolve(
              __dirname,
              "../db/migrations/postgres/007-community-details.sql"
            ),
            "utf8"
          )
          .replace(/^BEGIN;\s*$/m, "")
          .replace(/^COMMIT;\s*$/m, "");
        await c.query(sql, { transaction });
        applied = true;
      }
      await check(c, transaction);
    });
    const [after] = await c.query(
      "SELECT (SELECT count(*)::int FROM public.editorial_posts) AS posts,(SELECT count(*)::int FROM public.editorial_comments) AS comments"
    );
    console.log(
      JSON.stringify(
        {
          mode: applied ? "applied" : "already_present",
          tables: await check(c),
          before: before[0],
          after: after[0],
        },
        null,
        2
      )
    );
  } catch (e) {
    console.error(
      /^COMMUNITY_[A-Z_]+$/.test(e.message)
        ? e.message
        : "COMMUNITY_DETAILS_APPLY_FAILED"
    );
    if (/^[A-Z0-9]{5}$/.test(e.original?.code || ""))
      console.error("SQLSTATE_" + e.original.code);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
if (require.main === module) main();
module.exports = { check };
