'use strict';

require('../config/loadEnv');

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const connection = require('../db/connection');
const {
  buildFallbackQueries,
  isGoodMatch,
  isPriceReasonable,
  searchDanawa
} = require('./sync-pc-danawa-prices');

const DEFAULT_MAX_REQUESTS = 40;
const DEFAULT_SLEEP_MS = 15000;
const DEFAULT_STATE_FILE = path.resolve(__dirname, '../.cache/pc-danawa-refresh-state.json');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function parseArgs(argv = []) {
  const opts = {
    mode: 'plan',
    scheduled: false,
    maxRequests: DEFAULT_MAX_REQUESTS,
    sleepMs: DEFAULT_SLEEP_MS,
    stateFile: DEFAULT_STATE_FILE
  };
  for (const arg of argv) {
    if (arg === '--scheduled') opts.scheduled = true;
    else if (arg === '--plan') opts.mode = 'plan';
    else if (arg === '--dry-run') opts.mode = 'dry-run';
    else if (arg === '--apply') opts.mode = 'apply';
    else if (arg === '--live') {
      if (opts.mode === 'plan') opts.mode = 'dry-run';
    } else if (arg.startsWith('--max-requests=')) {
      const n = Number(arg.split('=')[1]);
      if (Number.isInteger(n) && n > 0 && n <= 200) opts.maxRequests = n;
    } else if (arg.startsWith('--sleep-ms=')) {
      const n = Number(arg.split('=')[1]);
      if (Number.isInteger(n) && n >= 0 && n <= 60000) opts.sleepMs = n;
    } else if (arg.startsWith('--state-file=')) {
      const p = arg.slice('--state-file='.length).trim();
      if (p) opts.stateFile = path.resolve(process.cwd(), p);
    }
  }
  return opts;
}

function loadState(stateFile) {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return {
      cursorId: Number(raw.cursorId) || 0,
      cycleNumber: Number(raw.cycleNumber) || 1,
      lastRunAt: raw.lastRunAt || null
    };
  } catch {
    return { cursorId: 0, cycleNumber: 1, lastRunAt: null };
  }
}

function saveState(stateFile, state) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8');
}

function selectRotationTargets(parts, state, maxRequests) {
  // Priority: 1) unpriced/expired parts, 2) oldest observed_at, rotated past cursorId
  const now = Date.now();
  const scored = parts.map(p => {
    const hasPrice = Number.isSafeInteger(Number(p.amount_krw)) && Number(p.amount_krw) > 0;
    const expMs = p.expires_at ? new Date(p.expires_at).getTime() : 0;
    const obsMs = p.observed_at ? new Date(p.observed_at).getTime() : 0;
    const isExpired = !hasPrice || !expMs || expMs < now;
    const afterCursor = Number(p.id) > state.cursorId ? 0 : 1;
    return { part: p, isExpired, obsMs, afterCursor };
  });

  scored.sort((a, b) => {
    if (a.afterCursor !== b.afterCursor) return a.afterCursor - b.afterCursor;
    if (a.isExpired !== b.isExpired) return a.isExpired ? -1 : 1;
    if (a.obsMs !== b.obsMs) return a.obsMs - b.obsMs;
    return Number(a.part.id) - Number(b.part.id);
  });

  return scored.slice(0, maxRequests).map(s => s.part);
}

async function runPcPriceRefresh(opts) {
  if (opts.scheduled && String(process.env.PRICE_AUTO_REFRESH_ENABLED || 'false').toLowerCase() !== 'true') {
    console.log('[pc-price-refresh] Scheduled run skipped (PRICE_AUTO_REFRESH_ENABLED != true).');
    return { skipped: true, reason: 'auto_refresh_disabled' };
  }

  const db = await connection.connect();
  try {
    const [parts] = await db.query(`
      SELECT p.id, p.canonical_key, p.category, p.brand, p.model_name, p.model_code,
             p.danawa_pcode, p.specs_json,
             po.amount_krw, po.observed_at, po.expires_at
      FROM public.pc_parts p
      LEFT JOIN LATERAL (
        SELECT amount_krw, observed_at, expires_at
        FROM public.pc_part_price_observations
        WHERE part_id = p.id AND status = 'normal'
        ORDER BY observed_at DESC
        LIMIT 1
      ) po ON true
      WHERE p.publication_status = 'public' AND p.is_test = false
      ORDER BY p.id ASC
    `);

    const state = loadState(opts.stateFile);
    const targets = selectRotationTargets(parts, state, opts.maxRequests);

    console.log(`[pc-price-refresh] mode=${opts.mode}, totalParts=${parts.length}, selected=${targets.length}, cursorId=${state.cursorId}, cycle=${state.cycleNumber}`);

    if (opts.mode === 'plan') {
      for (const t of targets.slice(0, 10)) {
        const curPrice = t.amount_krw ? `${Number(t.amount_krw).toLocaleString('ko-KR')}원` : '미등록';
        console.log(`  - [${t.id}] (${t.category}) ${t.model_name} | current=${curPrice}`);
      }
      if (targets.length > 10) console.log(`  ... and ${targets.length - 10} more`);
      return { mode: 'plan', totalParts: parts.length, selectedCount: targets.length };
    }

    let requestsMade = 0;
    let updatedCount = 0;
    let rejectedOutliers = 0;
    let failedCount = 0;
    let lastProcessedId = state.cursorId;

    for (let i = 0; i < targets.length; i++) {
      if (requestsMade >= opts.maxRequests) break;
      const part = targets[i];
      lastProcessedId = Number(part.id);

      const queries = buildFallbackQueries(part);
      let matched = null;
      for (const q of queries.slice(0, 2)) {
        if (requestsMade >= opts.maxRequests) break;
        if (requestsMade > 0 && opts.sleepMs > 0) await sleep(opts.sleepMs);
        requestsMade++;
        const items = await searchDanawa(q);
        matched = items.find(it => isGoodMatch(part, it));
        if (matched) break;
      }

      if (!matched) {
        failedCount++;
        continue;
      }

      const price = Math.round(Number(matched.minPrice));
      if (!isPriceReasonable(part, price)) {
        rejectedOutliers++;
        continue;
      }

      const pcode = String(matched.productCode);
      const cleanName = String(matched.productName || '').replace(/<[^>]+>/g, '').trim();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      if (opts.mode === 'apply') {
        const obsKey = sha256(`pc-price:${part.id}:${pcode}:${price}:${now.toISOString().slice(0, 10)}`);
        await db.query(
          `INSERT INTO public.pc_part_price_observations (
            part_id, danawa_pcode, price_source, source_name, product_url,
            seller_name, amount_krw, shipping_krw, currency, observed_at,
            expires_at, status, conditions_text, observation_key
          ) VALUES (
            :part_id, :danawa_pcode, 'danawa_reference', '다나와', :product_url,
            NULL, :amount_krw, NULL, 'KRW', :observed_at,
            :expires_at, 'normal', :conditions_text, :observation_key
          )
          ON CONFLICT (observation_key) DO UPDATE SET
            amount_krw = EXCLUDED.amount_krw,
            observed_at = EXCLUDED.observed_at,
            expires_at = EXCLUDED.expires_at,
            checked_at = CURRENT_TIMESTAMP(3)`,
          {
            replacements: {
              part_id: Number(part.id),
              danawa_pcode: pcode,
              product_url: `https://prod.danawa.com/info/?pcode=${pcode}`,
              amount_krw: price,
              observed_at: now.toISOString(),
              expires_at: expiresAt.toISOString(),
              conditions_text: cleanName.slice(0, 300),
              observation_key: obsKey
            }
          }
        );
      }
      updatedCount++;
      console.log(`  [OK] ${part.model_name} -> ${price.toLocaleString('ko-KR')}원 (pcode=${pcode})`);
    }

    if (opts.mode === 'apply') {
      const wrapped = targets.length > 0 && Number(targets[targets.length - 1].id) <= state.cursorId;
      saveState(opts.stateFile, {
        cursorId: lastProcessedId,
        cycleNumber: wrapped ? state.cycleNumber + 1 : state.cycleNumber,
        lastRunAt: new Date().toISOString()
      });
    }

    console.log(`[pc-price-refresh] done: requests=${requestsMade}, updated=${updatedCount}, rejectedOutliers=${rejectedOutliers}, noMatch=${failedCount}`);
    return { mode: opts.mode, requestsMade, updatedCount, rejectedOutliers, failedCount };
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  const opts = parseArgs(process.argv.slice(2));
  runPcPriceRefresh(opts).catch(err => {
    console.error('[pc-price-refresh] FAILED:', err.message);
    process.exit(1);
  });
}

module.exports = {
  parseArgs,
  selectRotationTargets,
  runPcPriceRefresh
};
