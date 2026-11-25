'use strict';

const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const { parseAdminUserIds } = require('../auth/admin');
const publication = require('./product-publication');
const catalog = require('./smartphone-catalog');
const { categories: catalogCategories } = require('./catalog-validation');
const { toKstDateKey } = require('./price-history');

function safeJson(value) {
  if (!value) return null;
  if (typeof value !== 'string') return typeof value === 'object' ? value : null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function listAnnouncements(db, { onlyActive = false } = {}) {
  const where = onlyActive ? 'WHERE active IS TRUE' : '';
  const columns = onlyActive
    ? 'id, title, body, level, active, created_at, updated_at'
    : 'id, title, body, level, active, created_by, created_at, updated_at';
  const rows = await db.query(
    `SELECT ${columns}
     FROM admin_announcements
     ${where}
     ORDER BY created_at DESC
     LIMIT 50`,
    { type: QueryTypes.SELECT }
  );
  return rows.map((row) => {
    const entry = {
      id: row.id,
      title: row.title,
      body: row.body,
      level: row.level,
      active: Boolean(row.active),
      created_at: row.created_at,
      updated_at: row.updated_at ?? null
    };
    if (!onlyActive) {
      entry.created_by = row.created_by;
    }
    return entry;
  });
}

function announcementFields({ title, body, level = 'info', active = true } = {}) {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanBody = typeof body === 'string' ? body.trim() : '';
  const rawLevel = level === undefined || level === null || level === '' ? 'info' : level;
  if (!cleanTitle || cleanTitle.length > 100 || !cleanBody || cleanBody.length > 400 ||
      !['info', 'notice', 'maintenance'].includes(rawLevel)) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  return {
    title: cleanTitle,
    body: cleanBody,
    level: rawLevel,
    active: Boolean(active),
  };
}

async function createAnnouncement(db, input, adminUser) {
  const entry = {
    ...announcementFields(input),
    id: crypto.randomUUID(),
    created_by: adminUser?.email || 'admin',
    created_at: new Date().toISOString()
  };
  await db.query(
    `INSERT INTO admin_announcements (id, title, body, level, active, created_by, created_at)
     VALUES (:id, :title, :body, :level, :active, :created_by, :created_at)`,
    { replacements: entry, type: QueryTypes.INSERT }
  );
  return entry;
}

async function updateAnnouncement(db, id, input) {
  if (typeof input?.active !== 'boolean') throw catalog.fail('INVALID_INPUT', 422);
  const fields = announcementFields(input);
  const rows = await db.query(
    `UPDATE admin_announcements
     SET title = :title, body = :body, level = :level, active = :active, updated_at = :updatedAt
     WHERE id = :id
     RETURNING id, title, body, level, active, created_by, created_at, updated_at`,
    { replacements: { ...fields, id: String(id), updatedAt: new Date().toISOString() }, type: QueryTypes.SELECT }
  );
  if (!rows.length) throw catalog.fail('NOT_FOUND', 404);
  return { ...rows[0], active: Boolean(rows[0].active) };
}
async function toggleAnnouncement(db, id, active) {
  if (typeof active !== 'boolean') {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  const updatedAt = new Date().toISOString();
  const rows = await db.query(
    `UPDATE admin_announcements
     SET active = :active, updated_at = :updatedAt
     WHERE id = :id
     RETURNING id, title, body, level, active, created_by, created_at, updated_at`,
    { replacements: { id: String(id), active, updatedAt }, type: QueryTypes.SELECT }
  );
  if (!rows.length) throw catalog.fail('NOT_FOUND', 404);
  return { ...rows[0], active: Boolean(rows[0].active) };
}

async function deleteAnnouncement(db, id) {
  const rows = await db.query(
    `DELETE FROM admin_announcements WHERE id = :id RETURNING id`,
    { replacements: { id: String(id) }, type: QueryTypes.SELECT }
  );
  if (!rows.length) throw catalog.fail('NOT_FOUND', 404);
  return { deleted: true, id: String(id) };
}

async function runBounded(tasks, concurrency = 2) {
  const results = new Array(tasks.length);
  let nextIdx = 0;
  const workerCount = Math.min(Math.max(1, concurrency), tasks.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIdx < tasks.length) {
      const idx = nextIdx++;
      results[idx] = await tasks[idx]();
    }
  }));
  return results;
}

async function getDashboardOverview(db, { env = process.env, reviewSummary = null, now = new Date() } = {}) {
  const select = (sql, replacements = {}) => db.query(sql, { replacements, type: QueryTypes.SELECT });
  const since7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const since8d = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);
  const pubClause = await publication.sql(db);
  const adminIds = parseAdminUserIds(env);

  // Cap concurrent admin overview queries at 2 so live user requests keep headroom under DB_POOL_MAX=3
  const [
    [userRow],
    [profileRow],
    [ownedStat],
    popularOwned,
    [spCountRow],
    catModelRows,
    catSkuRows,
    [spPriceRow],
    catPriceRows,
    [recAggRow],
    recWindowRows,
    recSampleRows
  ] = await runBounded([
    () => select(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN created_at >= :since7d THEN 1 ELSE 0 END) AS new_7d
       FROM users`,
      { since7d }
    ),
    () => select(`SELECT COUNT(*) AS confirmed_count FROM profiles WHERE confirmed_at IS NOT NULL`),
    () => select(`SELECT COUNT(*) AS total_devices, COUNT(DISTINCT user_id) AS owners_count FROM owned_devices`),
    () => select(
      `SELECT COALESCE(s.brand, od.manual_brand) AS brand,
              COALESCE(s.model_name, od.manual_model_name) AS model_name,
              od.category,
              COUNT(*) AS cnt
       FROM owned_devices od
       LEFT JOIN smartphone_variants v ON v.id = od.variant_id
       LEFT JOIN smartphones s ON s.id = v.smartphone_id
       GROUP BY 1, 2, 3
       ORDER BY cnt DESC
       LIMIT 5`
    ),
    () => select(
      `SELECT COUNT(DISTINCT s.id) AS models,
              COUNT(DISTINCT v.id) AS skus
       FROM smartphones s
       JOIN smartphone_variants v ON v.smartphone_id = s.id
       WHERE s.brand IN ('apple','samsung') AND ${pubClause}`
    ),
    () => select(
      `SELECT category_code, COUNT(*) AS models
       FROM catalog_models
       WHERE publication_status = 'public' AND verification_status = 'verified' AND is_test IS FALSE
       GROUP BY category_code`
    ),
    () => select(
      `SELECT k.category_code, COUNT(*) AS skus
       FROM catalog_skus k
       JOIN catalog_models m ON m.id = k.model_id
       WHERE m.publication_status = 'public' AND m.verification_status = 'verified' AND m.is_test IS FALSE
         AND k.publication_status = 'public' AND k.verification_status = 'verified'
       GROUP BY k.category_code`
    ),
    () => select(`SELECT COUNT(*) AS cnt, MAX(observed_at) AS latest_at FROM price_observations`),
    () => select(
      `SELECT m.category_code, COUNT(*) AS cnt, MAX(p.observed_at) AS latest_at
       FROM catalog_price_observations p
       JOIN catalog_models m ON m.id = p.model_id
       WHERE p.currency = 'KRW' AND p.status = 'normal'
       GROUP BY m.category_code`
    ),
    () => select(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'recommend' THEN 1 ELSE 0 END) AS st_recommend,
              SUM(CASE WHEN status = 'keep' THEN 1 ELSE 0 END) AS st_keep,
              SUM(CASE WHEN status = 'no_match' THEN 1 ELSE 0 END) AS st_no_match,
              SUM(CASE WHEN status = 'clarify' THEN 1 ELSE 0 END) AS st_clarify,
              SUM(CASE WHEN status = 'defer' THEN 1 ELSE 0 END) AS st_defer,
              SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS st_failed,
              SUM(CASE WHEN created_at >= :since7d THEN 1 ELSE 0 END) AS recent_7d,
              SUM(CASE WHEN LOWER(COALESCE(model_name, '')) LIKE '%gemini%' THEN 1 ELSE 0 END) AS m_gemini,
              SUM(CASE WHEN LOWER(COALESCE(model_name, '')) LIKE '%mock%' THEN 1 ELSE 0 END) AS m_mock
       FROM recommendations`,
      { since7d }
    ),
    () => select(
      `SELECT to_char((created_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS day_key,
              COUNT(*)::integer AS cnt
       FROM recommendations
       WHERE created_at >= :since8d
       GROUP BY 1
       ORDER BY 1 ASC`,
      { since8d }
    ),
    () => select(
      `SELECT NULLIF(CONCAT('', r.id), '') AS id,
              r.status,
              r.model_name,
              r.input_snapshot,
              r.created_at,
              u.email AS user_email
       FROM recommendations r
       JOIN users u ON u.id = r.user_id
       ORDER BY r.id DESC
       LIMIT 300`
    )
  ], 2);

  // Build 6-category breakdown
  const modelMap = new Map(catModelRows.map((r) => [r.category_code, Number(r.models || 0)]));
  const skuMap = new Map(catSkuRows.map((r) => [r.category_code, Number(r.skus || 0)]));
  const priceMap = new Map(catPriceRows.map((r) => [r.category_code, { cnt: Number(r.cnt || 0), latest_at: r.latest_at }]));

  const categoryLabels = { smartphone: '스마트폰', ...catalogCategories };
  const byCategory = Object.entries(categoryLabels).map(([code, label]) => {
    if (code === 'smartphone') {
      return {
        code,
        label,
        models: Number(spCountRow?.models || 0),
        skus: Number(spCountRow?.skus || 0),
        price_points: Number(spPriceRow?.cnt || 0),
        latest_observed_at: spPriceRow?.latest_at || null
      };
    }
    return {
      code,
      label,
      models: modelMap.get(code) || 0,
      skus: skuMap.get(code) || 0,
      price_points: priceMap.get(code)?.cnt || 0,
      latest_observed_at: priceMap.get(code)?.latest_at || null
    };
  });

  // Initialize last 7 KST days for daily bar chart using exact 8-day window rows
  const dailyMap = new Map();
  for (let i = 6; i >= 0; i--) {
    const day = toKstDateKey(new Date(now.getTime() - i * 24 * 60 * 60 * 1000));
    if (day) dailyMap.set(day, { date: day, recommendations: 0 });
  }
  for (const r of recWindowRows) {
    if (r.day_key && dailyMap.has(r.day_key)) {
      dailyMap.get(r.day_key).recommendations += Number(r.cnt || 0);
    } else if (r.created_at) {
      const dayKey = toKstDateKey(r.created_at);
      if (dayKey && dailyMap.has(dayKey)) dailyMap.get(dayKey).recommendations++;
    }
  }

  // Exact SQL totals (not capped by LIMIT 300)
  const totalRecs = Number(recAggRow?.total || 0);
  const byStatus = {
    recommend: Number(recAggRow?.st_recommend || 0),
    keep: Number(recAggRow?.st_keep || 0),
    no_match: Number(recAggRow?.st_no_match || 0),
    clarify: Number(recAggRow?.st_clarify || 0),
    defer: Number(recAggRow?.st_defer || 0),
    failed: Number(recAggRow?.st_failed || 0)
  };
  const mGemini = Number(recAggRow?.m_gemini || 0);
  const mMock = Number(recAggRow?.m_mock || 0);
  const byModel = {
    gemini: mGemini,
    mock: mMock,
    other: Math.max(0, totalRecs - mGemini - mMock)
  };

  // Sample budget & usage traits from recent 300 recommendations (parse once per row)
  const usageCounts = new Map();
  let budgetSum = 0;
  let budgetCount = 0;
  let maxBudgetKrw = 0;
  const recentSamples = [];
  for (const r of recSampleRows) {
    const snap = safeJson(r.input_snapshot);
    const budget = Number(snap?.hard?.budget_max_krw);
    if (Number.isFinite(budget) && budget > 0) {
      budgetSum += budget;
      budgetCount++;
      if (budget > maxBudgetKrw) maxBudgetKrw = budget;
    }
    const usages = Array.isArray(snap?.hard?.usages) ? snap.hard.usages : [];
    for (const u of usages) usageCounts.set(u, (usageCounts.get(u) || 0) + 1);
    if (recentSamples.length < 8) {
      recentSamples.push({
        id: r.id,
        user_email: r.user_email,
        status: r.status,
        model_name: r.model_name || 'default',
        budget_krw: snap?.hard?.budget_max_krw || null,
        created_at: r.created_at
      });
    }
  }

  const catalogObsTotal = Array.from(priceMap.values()).reduce((sum, x) => sum + x.cnt, 0);
  const spLatestMs = spPriceRow?.latest_at ? Date.parse(spPriceRow.latest_at) : 0;
  const catLatestMs = Math.max(0, ...Array.from(priceMap.values()).map((x) => (x.latest_at ? Date.parse(x.latest_at) : 0)));
  const latestPriceMs = Math.max(spLatestMs, catLatestMs);

  return {
    generated_at: now.toISOString(),
    users: {
      total: Number(userRow?.total || 0),
      new_7d: Number(userRow?.new_7d || 0),
      profiles_confirmed: Number(profileRow?.confirmed_count || 0),
      with_owned_devices: Number(ownedStat?.owners_count || 0),
      total_owned_devices: Number(ownedStat?.total_devices || 0),
      admins_count: adminIds.size
    },
    catalog: {
      total_models: byCategory.reduce((s, c) => s + c.models, 0),
      total_skus: byCategory.reduce((s, c) => s + c.skus, 0),
      by_category: byCategory,
      popular_owned_devices: popularOwned.map((p) => ({
        brand: p.brand || '미확인',
        model_name: p.model_name || '미확인',
        category: p.category,
        count: Number(p.cnt || 0)
      }))
    },
    recommendations: {
      total: totalRecs,
      recent_7d: Number(recAggRow?.recent_7d || 0),
      by_status: byStatus,
      by_model: byModel,
      avg_budget_krw: budgetCount ? Math.round(budgetSum / budgetCount) : null,
      max_budget_krw: maxBudgetKrw || null,
      top_usages: Array.from(usageCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([key, count]) => ({ key, count })),
      daily_7d: Array.from(dailyMap.values()),
      recent: recentSamples
    },
    price_monitoring: {
      smartphone_observations: Number(spPriceRow?.cnt || 0),
      catalog_observations: catalogObsTotal,
      total_observations: Number(spPriceRow?.cnt || 0) + catalogObsTotal,
      latest_observed_at: latestPriceMs ? new Date(latestPriceMs).toISOString() : null
    },
    candidates: reviewSummary || null
  };
}

async function listPriceTargets(db, category) {
  const cat = String(category || '').trim().toLowerCase();
  if (cat === 'smartphone') {
    const pubClause = await publication.sql(db);
    const rows = await db.query(
      `SELECT NULLIF(CONCAT('', v.id), '') AS id,
              s.brand,
              s.model_name,
              v.storage_gb,
              v.color,
              v.launch_price_krw
       FROM smartphone_variants v
       JOIN smartphones s ON s.id = v.smartphone_id
       WHERE s.brand IN ('apple', 'samsung') AND s.is_test IS FALSE AND ${pubClause}
       ORDER BY s.brand ASC, s.model_name ASC, v.storage_gb ASC, v.color ASC`,
      { type: QueryTypes.SELECT }
    );
    return rows.map((r) => ({
      id: String(r.id),
      label: `${r.brand || ''} ${r.model_name} (${r.storage_gb || '-'}GB · ${r.color || '기본'})`.trim(),
      price: r.launch_price_krw ? Number(r.launch_price_krw) : null
    }));
  }

  if (!Object.hasOwn(catalogCategories, cat)) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  const rows = await db.query(
    `SELECT NULLIF(CONCAT('', m.id), '') AS id,
            m.brand AS brand_name,
            m.model_name,
            (SELECT MIN(p.amount_minor) FROM catalog_price_observations p WHERE p.model_id = m.id AND p.currency = 'KRW' AND p.status = 'normal') AS lowest_price
     FROM catalog_models m
     WHERE m.category_code = :cat
       AND m.publication_status = 'public'
       AND m.verification_status = 'verified'
       AND m.is_test IS FALSE
     ORDER BY m.brand ASC, m.model_name ASC`,
    { replacements: { cat }, type: QueryTypes.SELECT }
  );
  return rows.map((r) => ({
    id: String(r.id),
    label: `${r.brand_name || ''} ${r.model_name}`.trim(),
    price: r.lowest_price ? Number(r.lowest_price) : null
  }));
}

async function listUsersWithStats(db, { q = '', env = process.env } = {}) {
  const adminIds = parseAdminUserIds(env);
  const query = String(q || '').trim().toLowerCase();
  const rows = await db.query(
    `SELECT NULLIF(CONCAT('', u.id), '') AS id,
            u.email,
            u.created_at,
            CASE WHEN p.confirmed_at IS NOT NULL THEN TRUE ELSE FALSE END AS profile_confirmed,
            (SELECT COUNT(*) FROM owned_devices od WHERE od.user_id = u.id) AS owned_count,
            (SELECT COUNT(*) FROM recommendations r WHERE r.user_id = u.id) AS rec_count
     FROM users u
     LEFT JOIN profiles p ON p.user_id = u.id
     WHERE (:q = '' OR POSITION(:q IN LOWER(u.email)) > 0)
     ORDER BY u.id DESC
     LIMIT 100`,
    { replacements: { q: query }, type: QueryTypes.SELECT }
  );

  return rows.map((row) => ({
    id: String(row.id),
    email: row.email,
    created_at: row.created_at,
    is_admin: adminIds.has(String(row.id)),
    profile_confirmed: Boolean(row.profile_confirmed),
    owned_count: Number(row.owned_count || 0),
    recommendation_count: Number(row.rec_count || 0)
  }));
}

async function deleteNonAdminUser(db, targetUserId, { actorUserId, env = process.env } = {}) {
  const targetId = catalog.id(targetUserId);
  const adminIds = parseAdminUserIds(env);
  if (String(targetId) === String(actorUserId)) {
    throw catalog.fail('INVALID_INPUT', 422, '현재 로그인한 본인 계정은 삭제할 수 없습니다.');
  }
  if (adminIds.has(String(targetId))) {
    throw catalog.fail('ADMIN_REQUIRED', 403, '관리자 권한이 부여된 계정은 삭제할 수 없습니다.');
  }
  const user = await db.models.users.findByPk(targetId, { attributes: ['id', 'email'] });
  if (!user) throw catalog.fail('NOT_FOUND', 404);

  await db.transaction(async (t) => {
    await db.models.sessions.destroy({ where: { user_id: targetId }, transaction: t });
    await db.models.recommendations.destroy({ where: { user_id: targetId }, transaction: t });
    await db.models.owned_devices.destroy({ where: { user_id: targetId }, transaction: t });
    await db.models.profiles.destroy({ where: { user_id: targetId }, transaction: t });
    await db.models.users.destroy({ where: { id: targetId }, transaction: t });
  });

  return { deleted: true, id: String(targetId), email: user.email };
}

function parseHttpsProductUrl(raw) {
  if (typeof raw !== 'string') throw catalog.fail('INVALID_INPUT', 422);
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) throw catalog.fail('INVALID_INPUT', 422);
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  return trimmed;
}

async function recordAdminPriceSnapshot(db, { category, variantId = null, modelId = null, skuId = null, amountKrw, sellerName, productUrl = null }) {
  const cat = String(category || '').trim().toLowerCase();
  const amount = Number(amountKrw);
  const seller = typeof sellerName === 'string' ? sellerName.trim() : '';
  if (!Number.isInteger(amount) || amount < 1000 || amount > 50000000 || !seller || seller.length > 100) {
    throw catalog.fail('INVALID_INPUT', 422);
  }
  const url = parseHttpsProductUrl(productUrl);
  const now = new Date();

  if (cat === 'smartphone') {
    const vid = catalog.id(variantId || modelId);
    const [exists] = await db.query(
      `SELECT id FROM smartphone_variants WHERE id = CAST(:vid AS DECIMAL(20,0)) LIMIT 1`,
      { replacements: { vid }, type: QueryTypes.SELECT }
    );
    if (!exists) throw catalog.fail('NOT_FOUND', 404);
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await db.query(
      `INSERT INTO price_observations
       (variant_id, source_name, source_url, seller_name, amount_krw, shipping_krw, observed_at, expires_at, conditions_text, unconditional, in_stock, is_new, is_unlocked)
       VALUES (CAST(:vid AS DECIMAL(20,0)), 'admin_snapshot', :url, :seller, :amount, NULL, :now, :expiresAt, '관리자 수동 참고 가격 (판매조건·배송비·재고·자급제 미확인)', FALSE, FALSE, FALSE, FALSE)`,
      { replacements: { vid, url, seller, amount, now, expiresAt }, type: QueryTypes.INSERT }
    );
    return { category: 'smartphone', variant_id: String(vid), amount_krw: amount, seller_name: seller, observed_at: now.toISOString() };
  }

  if (!Object.hasOwn(catalogCategories, cat)) throw catalog.fail('INVALID_INPUT', 422);
  const mid = catalog.id(modelId);
  const sid = skuId !== undefined && skuId !== null && skuId !== '' ? catalog.id(skuId) : null;
  const [modelRow] = await db.query(
    `SELECT id FROM catalog_models WHERE id = CAST(:mid AS DECIMAL(20,0)) AND category_code = :cat LIMIT 1`,
    { replacements: { mid, cat }, type: QueryTypes.SELECT }
  );
  if (!modelRow) throw catalog.fail('NOT_FOUND', 404);

  if (sid) {
    const [skuRow] = await db.query(
      `SELECT id FROM catalog_skus WHERE id = CAST(:sid AS DECIMAL(20,0)) AND model_id = CAST(:mid AS DECIMAL(20,0)) AND category_code = :cat LIMIT 1`,
      { replacements: { sid, mid, cat }, type: QueryTypes.SELECT }
    );
    if (!skuRow) throw catalog.fail('NOT_FOUND', 404);
  }

  await db.query(
    `INSERT INTO catalog_price_observations
     (model_id, sku_id, seller_name, amount_minor, currency, product_url, observed_at, checked_at, status)
     VALUES (CAST(:mid AS DECIMAL(20,0)), ${sid ? 'CAST(:sid AS DECIMAL(20,0))' : 'NULL'}, :seller, :amount, 'KRW', :url, :now, :now, 'normal')`,
    { replacements: { mid, ...(sid ? { sid } : {}), seller, amount, url, now }, type: QueryTypes.INSERT }
  );
  return { category: cat, model_id: String(mid), sku_id: sid ? String(sid) : null, amount_krw: amount, seller_name: seller, observed_at: now.toISOString() };
}

module.exports = {
  getDashboardOverview,
  listPriceTargets,
  listUsersWithStats,
  deleteNonAdminUser,
  recordAdminPriceSnapshot,
  listAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  toggleAnnouncement,
  deleteAnnouncement
};
