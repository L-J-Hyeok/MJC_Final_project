"use strict";
const { createHmac } = require("node:crypto");
const connection = require("../db/connection");
const policy = require("./editorial-policy");
const publication = require("./product-publication");
const { resolveProductImageUrl } = require("./product-image-resolver");
const categories = {
  smartphone: "스마트폰",
  tablet: "태블릿",
  laptop: "노트북",
  smartwatch: "스마트워치",
  earbuds: "이어폰",
  speaker: "스피커",
};
const positive = (v) =>
  typeof v === "string" &&
  /^[1-9][0-9]{0,18}$/.test(v) &&
  BigInt(v) <= 9223372036854775807n;
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function digest(secret, value) {
  if (!secret) throw policy.fail("AUTH_CONFIG_INVALID", 503);
  return createHmac("sha256", secret).update(value).digest("hex");
}
function authorName(id, secret) {
  return id == null
    ? "작성자 정보 없음"
    : "기기친구-" +
        digest(secret, "public-author:" + id)
          .slice(0, 8)
          .toUpperCase();
}
function createDetails(
  getDb = () => connection.getDatabase(),
  getSecret = () => process.env.SESSION_SECRET
) {
  const query = async (sql, v = {}, transaction) => {
    const [r] = await getDb().query(sql, { replacements: v, transaction });
    return r;
  };
  async function ready(transaction) {
    const [r] = await query(
      "SELECT to_regclass('public.editorial_post_devices') IS NOT NULL AND to_regclass('public.editorial_post_metrics') IS NOT NULL AND to_regclass('public.editorial_post_views') IS NOT NULL AND to_regclass('public.editorial_post_recommendations') IS NOT NULL AS ready",
      {},
      transaction
    );
    return Boolean(r?.ready);
  }
  async function requireReady(t) {
    if (!(await ready(t))) throw policy.fail("EDITORIAL_UPGRADE_REQUIRED", 503);
  }
  async function publicPost(id, t) {
    if (!uuid(id)) throw policy.fail("NOT_FOUND", 404);
    const [p] = await query(
      "SELECT * FROM public.editorial_posts WHERE id=:id AND channel='community' AND active=true AND hidden=false AND deleted_at IS NULL FOR UPDATE",
      { id },
      t
    );
    if (!p) throw policy.fail("NOT_FOUND", 404);
    return p;
  }
  function validateDevice(d) {
    if (d === null) return null;
    if (d && Object.hasOwn(d, "owned_device_id")) {
      policy.fields(d, ["owned_device_id"]);
      if (!positive(d.owned_device_id)) throw policy.fail("INVALID_INPUT");
      return d;
    }
    policy.fields(d, ["category", "variant_id", "model_id"]);
    if (!Object.hasOwn(categories, d.category))
      throw policy.fail("INVALID_INPUT");
    if (d.category === "smartphone") {
      if (!positive(d.variant_id) || d.model_id !== undefined)
        throw policy.fail("INVALID_INPUT");
    } else if (!positive(d.model_id) || d.variant_id !== undefined)
      throw policy.fail("INVALID_INPUT");
    return d;
  }
  function formatDevice(category, r) {
    if (!r) return null;
    return {
      category,
      category_label: categories[category],
      model_id: String(r.model_id),
      ...(r.variant_id ? { variant_id: String(r.variant_id) } : {}),
      name: r.model_name,
      hashtag: "#" + r.model_name.replace(/\s+/g, ""),
      brand: r.brand,
      storage_gb: r.storage_gb ?? null,
      color: r.color ?? null,
      image_url: resolveProductImageUrl({
        category,
        brand: r.brand,
        model_name: r.model_name,
        model_number: r.model_number,
        color: r.color,
      }),
      info_route: {
        path: "/products/" + category + "/" + String(r.model_id),
        query:
          category === "smartphone"
            ? { variant: String(r.variant_id) }
            : {},
      },
    };
  }
  async function resolveDevice(d, t) {
    if (!d) return null;
    validateDevice(d);
    if (Object.hasOwn(d, "owned_device_id")) throw policy.fail("INVALID_INPUT");
    let rows;
    if (d.category === "smartphone") {
      const clause = await publication.sql(getDb(), { transaction: t });
      rows = await query(
        `SELECT s.model_name,s.brand,s.domestic_model_number AS model_number,v.id AS variant_id,s.id AS model_id,v.storage_gb,v.color FROM smartphones s JOIN smartphone_variants v ON v.smartphone_id=s.id WHERE v.id=:id AND s.brand IN ('apple','samsung') AND ${clause}`,
        { id: d.variant_id },
        t
      );
    } else
      rows = await query(
        "SELECT m.id AS model_id,m.model_name,m.brand,m.model_number FROM catalog_models m WHERE m.id=:id AND m.category_code=:category AND m.publication_status='public' AND m.verification_status='verified' AND m.is_test IS FALSE",
        { id: d.model_id, category: d.category },
        t
      );
    return formatDevice(d.category, rows[0]);
  }
  async function resolveDevicesBatch(requests) {
    const devices = new Map();
    const phoneReqs = [];
    const catalogReqs = [];
    for (const req of requests) {
      if (req.category === "smartphone") phoneReqs.push(req);
      else catalogReqs.push(req);
    }
    if (phoneReqs.length === 1) {
      const req = phoneReqs[0];
      devices.set(req.key, await resolveDevice({ category: req.category, variant_id: req.id }));
    } else if (phoneReqs.length > 1) {
      const clause = await publication.sql(getDb());
      const ids = [...new Set(phoneReqs.map((r) => r.id))];
      const rows = await query(
        `SELECT s.model_name,s.brand,s.domestic_model_number AS model_number,v.id AS variant_id,s.id AS model_id,v.storage_gb,v.color FROM smartphones s JOIN smartphone_variants v ON v.smartphone_id=s.id WHERE v.id IN (:ids) AND s.brand IN ('apple','samsung') AND ${clause}`,
        { ids }
      );
      const byVariant = new Map(rows.map((r) => [String(r.variant_id), r]));
      for (const req of phoneReqs) {
        devices.set(req.key, formatDevice("smartphone", byVariant.get(req.id)));
      }
    }
    if (catalogReqs.length === 1) {
      const req = catalogReqs[0];
      devices.set(req.key, await resolveDevice({ category: req.category, model_id: req.id }));
    } else if (catalogReqs.length > 1) {
      const ids = [...new Set(catalogReqs.map((r) => r.id))];
      const rows = await query(
        "SELECT m.id AS model_id,m.category_code,m.model_name,m.brand,m.model_number FROM catalog_models m WHERE m.id IN (:ids) AND m.publication_status='public' AND m.verification_status='verified' AND m.is_test IS FALSE",
        { ids }
      );
      const byCatModel = new Map(rows.map((r) => [`${r.category_code}:${r.model_id}`, r]));
      for (const req of catalogReqs) {
        devices.set(req.key, formatDevice(req.category, byCatModel.get(req.key)));
      }
    }
    return devices;
  }
  async function fromOwned(user, id, t) {
    if (!user || !positive(id)) throw policy.fail("INVALID_INPUT");
    const [row] = await query(
      "SELECT variant_id,category,manual_specs_json FROM public.owned_devices WHERE id=:id AND user_id=:user FOR SHARE",
      { id, user },
      t
    );
    if (!row) throw policy.fail("NOT_FOUND", 404);
    if (row.variant_id != null) {
      const d = { category: "smartphone", variant_id: String(row.variant_id) };
      if (!(await resolveDevice(d, t))) throw policy.fail("DEVICE_UNAVAILABLE");
      return d;
    }
    const specs =
      typeof row.manual_specs_json === "string"
        ? JSON.parse(row.manual_specs_json)
        : row.manual_specs_json;
    const ref = specs?._catalog_ref;
    if (!ref) throw policy.fail("DEVICE_UNAVAILABLE");
    let model = ref.model_id == null ? null : String(ref.model_id),
      category = ref.category || specs._catalog_category || row.category;
    if (category === "watch") category = "smartwatch";
    if (ref.sku_id != null) {
      if (!positive(String(ref.sku_id)))
        throw policy.fail("DEVICE_UNAVAILABLE");
      const [sku] = await query(
        "SELECT s.model_id,m.category_code FROM catalog_skus s JOIN catalog_models m ON m.id=s.model_id WHERE s.id=:sku AND s.publication_status='public' AND s.verification_status='verified' AND m.publication_status='public' AND m.verification_status='verified' AND m.is_test IS FALSE",
        { sku: String(ref.sku_id) },
        t
      );
      if (
        !sku ||
        (model && String(sku.model_id) !== model) ||
        sku.category_code !== category
      )
        throw policy.fail("DEVICE_UNAVAILABLE");
      model = String(sku.model_id);
    }
    const d = { category, model_id: model };
    validateDevice(d);
    if (category === "smartphone" || !(await resolveDevice(d, t)))
      throw policy.fail("DEVICE_UNAVAILABLE");
    return d;
  }
  async function saveDevice(postId, input, t, user) {
    validateDevice(input);
    if (input && Object.hasOwn(input, "owned_device_id"))
      input = await fromOwned(user, input.owned_device_id, t);
    await requireReady(t);
    if (input !== null && !(await resolveDevice(input, t)))
      throw policy.fail("DEVICE_UNAVAILABLE");
    if (input === null) {
      await query(
        "DELETE FROM public.editorial_post_devices WHERE post_id=:id",
        { id: postId },
        t
      );
      return;
    }
    await query(
      "INSERT INTO public.editorial_post_devices(post_id,category,smartphone_variant_id,catalog_model_id) VALUES(:id,:category,:variant,:model) ON CONFLICT(post_id) DO UPDATE SET category=EXCLUDED.category,smartphone_variant_id=EXCLUDED.smartphone_variant_id,catalog_model_id=EXCLUDED.catalog_model_id",
      {
        id: postId,
        category: input.category,
        variant: input.variant_id ?? null,
        model: input.model_id ?? null,
      },
      t
    );
  }
  async function stats(id, user, t) {
    const [r] = await query(
      "SELECT COALESCE((SELECT view_count FROM public.editorial_post_metrics WHERE post_id=:id),0)::text AS view_count,(SELECT count(*) FROM public.editorial_post_recommendations WHERE post_id=:id)::text AS recommendation_count,EXISTS(SELECT 1 FROM public.editorial_post_recommendations WHERE post_id=:id AND user_id=:user) AS recommended",
      { id, user: user || null },
      t
    );
    return r;
  }
  async function decorate(rows, user) {
    const available = await ready();
    const aggregate =
      available && rows.length
        ? await query(
            "SELECT p.id,COALESCE(m.view_count,0)::text AS view_count,(SELECT count(*) FROM public.editorial_post_recommendations r WHERE r.post_id=p.id)::text AS recommendation_count,EXISTS(SELECT 1 FROM public.editorial_post_recommendations r WHERE r.post_id=p.id AND r.user_id=:user) AS recommended,d.category,d.smartphone_variant_id,d.catalog_model_id FROM public.editorial_posts p LEFT JOIN public.editorial_post_metrics m ON m.post_id=p.id LEFT JOIN public.editorial_post_devices d ON d.post_id=p.id WHERE p.id IN (:ids)",
            { ids: rows.map((r) => r.id), user: user || null }
          )
        : [];
    const byId = new Map(aggregate.map((r) => [r.id, r])),
      deviceRequests = new Map(),
      result = [];
    for (const r of aggregate) {
      if (!r.category) continue;
      const id = String(r.category === "smartphone" ? r.smartphone_variant_id : r.catalog_model_id);
      const key = `${r.category}:${id}`;
      if (!deviceRequests.has(key)) deviceRequests.set(key, { key, category: r.category, id });
    }
    const devices = deviceRequests.size ? await resolveDevicesBatch([...deviceRequests.values()]) : new Map();
    for (const row of rows) {
      const base = {
        ...row,
        author_name: authorName(row.author_id, getSecret()),
        metrics_ready: available,
        view_count: null,
        recommendation_count: null,
        recommended: false,
        related_device: null,
      };
      const r = byId.get(row.id);
      if (!r) {
        result.push(base);
        continue;
      }
      let related = null;
      if (r.category) {
        const key =
          r.category + ":" + (r.smartphone_variant_id || r.catalog_model_id);
        related = devices.get(key) ?? null;
      }
      result.push({
        ...base,
        view_count: r.view_count,
        recommendation_count: r.recommendation_count,
        recommended: r.recommended,
        related_device: related,
      });
    }
    return result;
  }
  async function recommend(id, user, input) {
    policy.fields(input, ["recommended"]);
    if (typeof input.recommended !== "boolean")
      throw policy.fail("INVALID_INPUT");
    return getDb().transaction(async (t) => {
      await requireReady(t);
      const p = await publicPost(id, t);
      if (String(p.author_id) === user)
        throw policy.fail("SELF_RECOMMENDATION", 403);
      await query(
        input.recommended
          ? "INSERT INTO public.editorial_post_recommendations(post_id,user_id) VALUES(:id,:user) ON CONFLICT DO NOTHING"
          : "DELETE FROM public.editorial_post_recommendations WHERE post_id=:id AND user_id=:user",
        { id, user },
        t
      );
      return stats(id, user, t);
    });
  }
  async function view(id, identity) {
    if (!identity) throw policy.fail("INVALID_INPUT");
    const hash = digest(getSecret(), "post-visitor:" + identity);
    return getDb().transaction(async (t) => {
      await requireReady(t);
      await publicPost(id, t);
      await query(
        "DELETE FROM public.editorial_post_views WHERE post_id=:id AND last_view_at<now()-interval '1 day'",
        { id },
        t
      );
      const rows = await query(
        "INSERT INTO public.editorial_post_views(post_id,visitor_hash,last_view_at) VALUES(:id,:hash,now()) ON CONFLICT(post_id,visitor_hash) DO UPDATE SET last_view_at=EXCLUDED.last_view_at WHERE editorial_post_views.last_view_at<=now()-interval '30 minutes' RETURNING post_id",
        { id, hash },
        t
      );
      if (rows.length)
        await query(
          "INSERT INTO public.editorial_post_metrics(post_id,view_count) VALUES(:id,1) ON CONFLICT(post_id) DO UPDATE SET view_count=editorial_post_metrics.view_count+1",
          { id },
          t
        );
      return stats(id, null, t);
    });
  }
  return {
    ready,
    validateDevice,
    resolveDevice,
    saveDevice,
    fromOwned,
    decorate,
    recommend,
    view,
  };
}
module.exports = { createDetails, authorName, digest };
