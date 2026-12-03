'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CACHE_FILE_PATH = path.resolve(__dirname, '../.cache/media-reviews-cache.json');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const EXTERNAL_FETCH_TIMEOUT_MS = 5000;

const VIDEO_ID_RX = /^[A-Za-z0-9_-]{11}$/;
const CONTROL_CHAR_RX = /[\u0000-\u001F\u007F]/;
const DISQUALIFY_MEDIA_RX = /#shorts|쇼츠|\bshorts\b|특가|할인\s*코드|쿠팡\s*파트너스|최저가|중고|매입|수리|대여|렌탈|공구|무료\s*나눔/i;
const REVIEW_SIGNAL_RX = /리뷰|후기|사용기|실사용|벤치마크|benchmark|성능|프레임|fps|테스트|비교|장단점|온도|소음|review|test/i;
const DISTINCTIVE_TOKENS = ['ti', 'super', 'xtx', 'xt', 'x3d', 'ultra', 'pro', 'plus', 'max', 'mini', 'fe', 'air', 'fold', 'flip'];

const GAME_KO_LABELS = {
  'pubg-battlegrounds': '배그',
  pubg: '배그',
  'league-of-legends': '롤',
  valorant: '발로란트',
  'cyberpunk-2077': '사이버펑크',
  'monster-hunter-wilds': '몬헌 와일즈',
  overwatch: '오버워치',
  'overwatch-2': '오버워치',
  'fc-online': 'FC온라인',
  maplestory: '메이플스토리',
  'crimson-desert': '붉은사막'
};

const RES_LABELS = {
  '1080p': 'FHD',
  '1440p': 'QHD',
  '2160p': '4K'
};

const memoryCache = new Map();
let diskCacheLoaded = false;

function isValidYoutubeVideoId(id) {
  return typeof id === 'string' && VIDEO_ID_RX.test(id);
}

function safeExternalUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function stripHtml(raw) {
  return String(raw == null ? '' : raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeInputText(raw, maxLen = 120) {
  const s = String(raw == null ? '' : raw).replace(CONTROL_CHAR_RX, ' ').replace(/\s+/g, ' ').trim();
  return s.slice(0, maxLen);
}

function normalizePcPartToken(rawName, kind = 'gpu') {
  let text = sanitizeInputText(rawName, 140);
  if (!text || /내장\s*그래픽|igpu|integrated/i.test(text)) return '';

  if (kind === 'gpu') {
    const gpuMatch = text.match(/\b((?:RTX|GTX|RX|Arc)\s*[A-Z]?\d{3,4}(?:\s*(?:Ti|SUPER|XTX|XT|GRE))?)\b/i);
    const vramMatch = text.match(/\b(\d{1,2})\s*GB\b/i);
    if (gpuMatch) {
      const chip = gpuMatch[1].replace(/\s+/g, ' ').trim().toUpperCase()
        .replace(/\bTI\b/g, 'Ti')
        .replace(/\bSUPER\b/g, 'Super');
      return vramMatch ? `${chip} ${vramMatch[1]}GB` : chip;
    }
  }

  if (kind === 'cpu') {
    const ryzenMatch = text.match(/\b(Ryzen\s*[3579]\s*\d{4}(?:X3D|XT|X|G|F)?)\b/i);
    if (ryzenMatch) return ryzenMatch[1].replace(/\s+/g, ' ').trim();
    const intelUltra = text.match(/\b(Core\s*Ultra\s*[579]\s*\d{3}[KF]?)\b/i);
    if (intelUltra) return intelUltra[1].replace(/\s+/g, ' ').trim();
    const intelCore = text.match(/\b(i[3579][\s-]?\d{4,5}(?:KF|KS|K|F)?)\b/i);
    if (intelCore) return intelCore[1].replace(/\s+/g, ' ').trim();
  }

  return text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:OEM\/Tray|OEM|Tray|BLACK|WHITE|SILVER|OC|GDDR\dX?|D\d|Dual|Triple|Edition|Gaming|GeForce|Radeon|지포스|라데온|갤럭시|이엠텍|조텍|만리|컬러풀|대원씨티에스|인텍앤컴퍼니)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 5)
    .join(' ');
}

function normalizeDeviceToken(brand, modelName) {
  const b = sanitizeInputText(brand, 40);
  let m = sanitizeInputText(modelName, 120)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:SM-[A-Z0-9]+|A\d{4}|자급제|Wi-?Fi|Cellular|LTE|5G|\d{2,4}GB|\dTB)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!m) return b;
  if (b && !m.toLowerCase().includes(b.toLowerCase())) {
    return `${b} ${m}`.trim();
  }
  return m;
}

function extractDistinctiveTokens(normalizedName) {
  const lower = String(normalizedName || '').toLowerCase();
  const found = [];
  for (const tok of DISTINCTIVE_TOKENS) {
    const rx = new RegExp(`\\b${tok}\\b`, 'i');
    if (rx.test(lower)) found.push(tok);
  }
  return found;
}

function extractCoreNumbers(normalizedName) {
  const matches = String(normalizedName || '').match(/\b[a-z]?\d{2,5}[a-z0-9]*\b/gi) || [];
  return [...new Set(
    matches
      .map(s => s.toLowerCase())
      .filter(s => !['8gb', '12gb', '16gb', '24gb', '32gb', '64gb', '128gb', '256gb', '512gb', '1tb', '2tb', '1080p', '1440p', '2160p'].includes(s))
  )];
}

function buildPcMediaQuery({ cpu, gpu, scope = 'combo', usage = 'gaming', games = [], resolution = '', quiet = false }) {
  const normCpu = normalizePcPartToken(cpu, 'cpu');
  const normGpu = normalizePcPartToken(gpu, 'gpu');
  const effectiveScope = (scope === 'gpu' && !normGpu) ? 'cpu' : (scope === 'combo' && !normGpu ? 'cpu' : scope);

  const gameLabel = (Array.isArray(games) ? games : [])
    .map(g => GAME_KO_LABELS[String(g || '').toLowerCase()])
    .find(Boolean) || '';
  const resLabel = RES_LABELS[String(resolution || '').toLowerCase()] || '';
  const extraHint = quiet ? '소음' : (usage === 'coding_ai' ? 'AI 성능' : (usage === 'work' ? '작업 성능' : ''));

  if (effectiveScope === 'cpu') {
    const q = [normCpu, '리뷰', extraHint || '성능'].filter(Boolean).join(' ');
    return {
      scope: 'cpu',
      targetName: normCpu || sanitizeInputText(cpu, 80),
      rawName: sanitizeInputText(cpu, 120),
      youtubeQuery: q,
      blogQuery: [normCpu, '실사용 리뷰', extraHint].filter(Boolean).join(' ')
    };
  }

  if (effectiveScope === 'gpu') {
    const q = [normGpu, gameLabel, resLabel, '리뷰', extraHint || '성능'].filter(Boolean).join(' ');
    return {
      scope: 'gpu',
      targetName: normGpu || sanitizeInputText(gpu, 80),
      rawName: sanitizeInputText(gpu, 120),
      youtubeQuery: q,
      blogQuery: [normGpu, '실사용 후기', extraHint].filter(Boolean).join(' ')
    };
  }

  // combo (keep query concise so YouTube/Naver match real CPU+GPU combo reviews)
  const shortCpu = normCpu.replace(/^Ryzen\s*[3579]\s*/i, '').replace(/^Core\s*Ultra\s*[579]\s*/i, '').replace(/^i[3579][\s-]?/i, '');
  const shortGpu = normGpu.replace(/\s+\d{1,2}GB$/i, '');
  const qParts = [shortCpu || normCpu, shortGpu || normGpu, gameLabel, resLabel || (extraHint || '벤치마크')].filter(Boolean);
  return {
    scope: 'combo',
    targetName: [normCpu, normGpu].filter(Boolean).join(' + '),
    rawName: [sanitizeInputText(cpu, 80), sanitizeInputText(gpu, 80)].filter(Boolean).join(' + '),
    youtubeQuery: qParts.join(' '),
    blogQuery: [shortCpu || normCpu, shortGpu || normGpu, gameLabel || '후기'].filter(Boolean).join(' ')
  };
}

function buildDeviceMediaQuery({ category, brand, model }) {
  const norm = normalizeDeviceToken(brand, model);
  const catHint = {
    smartphone: '실사용 리뷰',
    tablet: '실사용 리뷰',
    laptop: '리뷰 성능',
    smartwatch: '실사용 리뷰',
    earbuds: '음질 노이즈캔슬링 리뷰',
    speaker: '음질 리뷰'
  }[String(category || '').toLowerCase()] || '실사용 리뷰';

  return {
    scope: 'device',
    targetName: norm,
    rawName: [sanitizeInputText(brand, 40), sanitizeInputText(model, 100)].filter(Boolean).join(' '),
    youtubeQuery: `${norm} ${catHint}`.trim(),
    blogQuery: `${norm} 실사용 후기 장단점`.trim()
  };
}

function matchesTargetTokens(title, targetName, strict = true) {
  const lower = String(title || '').toLowerCase();
  if (!lower || DISQUALIFY_MEDIA_RX.test(lower)) return false;

  const coreNums = extractCoreNumbers(targetName);
  if (coreNums.length > 0 && !coreNums.some(num => lower.includes(num))) {
    return false;
  }

  if (strict) {
    const distinct = extractDistinctiveTokens(targetName);
    for (const tok of distinct) {
      const rx = new RegExp(`\\b${tok}\\b`, 'i');
      if (!rx.test(lower)) return false;
    }
    // Reject reverse mismatch (e.g. searching RTX 5060 without Ti, but video is RTX 5060 Ti)
    const lowerTarget = String(targetName || '').toLowerCase();
    for (const tok of ['ti', 'super', 'xtx', 'xt', 'x3d', 'ultra', 'pro', 'max']) {
      const rx = new RegExp(`\\b${tok}\\b`, 'i');
      if (!rx.test(lowerTarget) && rx.test(lower)) return false;
    }
  }
  return true;
}

function filterAndRankItems(items, targetName, { maxItems = 4, textKey = 'title' } = {}) {
  const list = Array.isArray(items) ? items : [];
  const strictMatches = [];
  const relaxedMatches = [];

  for (const item of list) {
    const title = String(item[textKey] || '');
    if (matchesTargetTokens(title, targetName, true)) {
      const score = REVIEW_SIGNAL_RX.test(title) ? 2 : 1;
      strictMatches.push({ item, score });
    } else if (matchesTargetTokens(title, targetName, false)) {
      const score = REVIEW_SIGNAL_RX.test(title) ? 1 : 0;
      relaxedMatches.push({ item, score });
    }
  }

  strictMatches.sort((a, b) => b.score - a.score);
  if (strictMatches.length >= 2) {
    return strictMatches.slice(0, maxItems).map(x => x.item);
  }
  relaxedMatches.sort((a, b) => b.score - a.score);
  const seen = new Set(strictMatches.map(x => x.item.url || x.item.video_id));
  const combined = [...strictMatches.map(x => x.item)];
  for (const r of relaxedMatches) {
    const k = r.item.url || r.item.video_id;
    if (!seen.has(k)) {
      seen.add(k);
      combined.push(r.item);
    }
    if (combined.length >= maxItems) break;
  }
  return combined.slice(0, maxItems);
}

function buildSearchLinks(queryInfo) {
  return {
    youtube_search_url: `https://www.youtube.com/results?search_query=${encodeURIComponent(queryInfo.youtubeQuery)}`,
    naver_blog_search_url: `https://search.naver.com/search.naver?where=blog&query=${encodeURIComponent(queryInfo.blogQuery)}`
  };
}

function buildDeterministicDigest(queryInfo, videos, blogs) {
  const lines = [];
  if (videos.length > 0) {
    lines.push(`YouTube 정식 리뷰 ${videos.length}건이 매칭되었습니다. 영상 카드를 눌러 화면 안에서 바로 재생할 수 있습니다.`);
  }
  if (blogs.length > 0) {
    lines.push(`네이버 블로그 실사용 후기 ${blogs.length}건에서 '${queryInfo.targetName}' 관련 스니펫을 선별했습니다.`);
  }
  if (lines.length === 0) {
    lines.push(`'${queryInfo.targetName}' 기준 광고·쇼츠를 제외한 정제 검색어로 YouTube와 네이버 블로그에서 바로 리뷰를 확인할 수 있습니다.`);
  } else {
    lines.push('광고·쇼츠(#shorts)·특가 홍보글을 제외하고 모델 핵심 규격이 일치하는 리뷰만 필터링했습니다.');
  }
  return lines.slice(0, 3);
}

function loadDiskCacheOnce() {
  if (diskCacheLoaded) return;
  diskCacheLoaded = true;
  if (process.env.NODE_ENV === 'test') return;
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, 'utf8'));
    const now = Date.now();
    if (raw && typeof raw === 'object') {
      for (const [k, entry] of Object.entries(raw)) {
        if (entry && entry.expiresAt > now && entry.data) {
          memoryCache.set(k, entry);
        }
      }
    }
  } catch {
    // Cache file missing or unreadable — start empty safely
  }
}

let persistTimer = null;
let persistInFlight = Promise.resolve();

function persistDiskCache() {
  if (process.env.NODE_ENV === 'test') return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const payload = JSON.stringify(Object.fromEntries(memoryCache.entries()));
    const tmpPath = `${CACHE_FILE_PATH}.${process.pid}.tmp`;
    persistInFlight = persistInFlight
      .then(async () => {
        await fs.promises.mkdir(path.dirname(CACHE_FILE_PATH), { recursive: true });
        await fs.promises.writeFile(tmpPath, payload, 'utf8');
        await fs.promises.rename(tmpPath, CACHE_FILE_PATH);
      })
      .catch(() => {
        // Non-fatal disk cache write failure
      });
  }, 500);
  if (typeof persistTimer.unref === 'function') persistTimer.unref();
}

function getCachedReview(cacheKey) {
  loadDiskCacheOnce();
  const entry = memoryCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    memoryCache.delete(cacheKey);
    return null;
  }
  // LRU refresh
  memoryCache.delete(cacheKey);
  memoryCache.set(cacheKey, entry);
  return { ...entry.data, cached: true };
}

function setCachedReview(cacheKey, data, { persist = true } = {}) {
  loadDiskCacheOnce();
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data
  });
  if (persist) persistDiskCache();
}

function clearReviewCache() {
  memoryCache.clear();
}

async function fetchWithTimeout(url, options = {}, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTERNAL_FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYoutubeVideos(query, targetName, { apiKey, fetchImpl = globalThis.fetch } = {}) {
  if (!apiKey) return { status: 'no_key', items: [] };
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoDuration: 'medium',
    safeSearch: 'strict',
    relevanceLanguage: 'ko',
    order: 'relevance',
    maxResults: '10',
    q: query,
    key: apiKey
  });
  const url = `https://www.googleapis.com/youtube/v3/search?${params.toString()}`;
  try {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, fetchImpl);
    if (!res.ok) {
      return { status: res.status === 403 ? 'quota_exceeded' : 'error', items: [] };
    }
    const json = await res.json();
    const rawItems = (Array.isArray(json?.items) ? json.items : [])
      .map(it => {
        const vid = it?.id?.videoId;
        if (!isValidYoutubeVideoId(vid)) return null;
        const snip = it.snippet || {};
        const thumb = safeExternalUrl(snip.thumbnails?.medium?.url || snip.thumbnails?.high?.url || snip.thumbnails?.default?.url);
        return {
          video_id: vid,
          title: stripHtml(snip.title),
          channel: stripHtml(snip.channelTitle),
          published_at: typeof snip.publishedAt === 'string' ? snip.publishedAt.slice(0, 10) : '',
          thumbnail_url: thumb,
          url: `https://www.youtube.com/watch?v=${vid}`,
          embed_url: `https://www.youtube-nocookie.com/embed/${vid}`
        };
      })
      .filter(Boolean);
    return {
      status: 'ok',
      items: filterAndRankItems(rawItems, targetName, { maxItems: 3 })
    };
  } catch {
    return { status: 'error', items: [] };
  }
}

function toMobileNaverBlogUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)blog\.naver\.com$/i.test(u.hostname)) return null;
    u.hostname = 'm.blog.naver.com';
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return null;
  }
}

function isAllowedNaverThumbUrl(rawUrl) {
  const safe = safeExternalUrl(rawUrl);
  if (!safe) return null;
  if (/og_default|blog_og_image|naver_og_image|nstatic\.naver\.net/i.test(safe)) return null;
  try {
    const u = new URL(safe);
    if (/(^|\.)(pstatic\.net|naver\.net)$/i.test(u.hostname)) return safe;
    return null;
  } catch {
    return null;
  }
}

async function fetchNaverBlogThumbnail(blogUrl, fetchImpl = globalThis.fetch) {
  if (process.env.NODE_ENV === 'test' && fetchImpl === globalThis.fetch) return null;
  const mobileUrl = toMobileNaverBlogUrl(blogUrl);
  if (!mobileUrl) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetchImpl(mobileUrl, {
      headers: {
        Accept: 'text/html',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'
      },
      signal: controller.signal
    });
    if (!res || !res.ok || typeof res.text !== 'function') return null;
    const html = await res.text();
    const head = html.slice(0, 14000);
    const match =
      head.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      head.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if (!match || !match[1]) return null;
    const decoded = match[1].replace(/&amp;/g, '&').trim();
    return isAllowedNaverThumbUrl(decoded);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchNaverBlogs(query, targetName, { clientId, clientSecret, fetchImpl = globalThis.fetch } = {}) {
  if (!clientId || !clientSecret) return { status: 'no_key', items: [] };
  const params = new URLSearchParams({
    query,
    display: '10',
    sort: 'sim'
  });
  const url = `https://openapi.naver.com/v1/search/blog.json?${params.toString()}`;
  try {
    const res = await fetchWithTimeout(url, {
      headers: {
        Accept: 'application/json',
        'X-Naver-Client-Id': clientId,
        'X-Naver-Client-Secret': clientSecret
      }
    }, fetchImpl);
    if (!res.ok) {
      return { status: res.status === 429 ? 'quota_exceeded' : 'error', items: [] };
    }
    const json = await res.json();
    const rawItems = (Array.isArray(json?.items) ? json.items : [])
      .map(it => {
        const link = safeExternalUrl(it?.link);
        if (!link) return null;
        const rawDate = String(it?.postdate || '');
        const formattedDate = /^\d{8}$/.test(rawDate)
          ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
          : '';
        return {
          title: stripHtml(it.title),
          snippet: stripHtml(it.description).slice(0, 160),
          blogger: stripHtml(it.bloggername),
          published_at: formattedDate,
          thumbnail_url: null,
          url: link
        };
      })
      .filter(Boolean);
    const ranked = filterAndRankItems(rawItems, targetName, { maxItems: 3 });
    const enriched = await Promise.all(
      ranked.map(async item => {
        const thumb = await fetchNaverBlogThumbnail(item.url, fetchImpl);
        return thumb ? { ...item, thumbnail_url: thumb } : item;
      })
    );
    return {
      status: 'ok',
      items: enriched
    };
  } catch {
    return { status: 'error', items: [] };
  }
}

async function getMediaReviews(queryInfo, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const cacheKey = `v2:${queryInfo.scope}:${queryInfo.youtubeQuery.toLowerCase()}|${queryInfo.blogQuery.toLowerCase()}`;

  if (options.useCache !== false) {
    const cached = getCachedReview(cacheKey);
    if (cached) return cached;
  }

  const [ytRes, blogRes] = await Promise.all([
    fetchYoutubeVideos(queryInfo.youtubeQuery, queryInfo.targetName, { apiKey: env.YOUTUBE_API_KEY, fetchImpl }),
    fetchNaverBlogs(queryInfo.blogQuery, queryInfo.targetName, {
      clientId: env.NAVER_CLIENT_ID,
      clientSecret: env.NAVER_CLIENT_SECRET,
      fetchImpl
    })
  ]);

  const videos = ytRes.items || [];
  const blogs = blogRes.items || [];
  const hasAnyLive = videos.length > 0 || blogs.length > 0;
  const status = hasAnyLive ? 'live' : 'fallback';
  const fallbackReason = hasAnyLive
    ? null
    : (ytRes.status === 'quota_exceeded' || blogRes.status === 'quota_exceeded'
      ? 'quota_exceeded'
      : (ytRes.status === 'no_key' && blogRes.status === 'no_key' ? 'api_key_not_configured' : 'no_matching_results'));

  const payload = {
    status,
    fallback_reason: fallbackReason,
    cached: false,
    scope: queryInfo.scope,
    target_name: queryInfo.targetName,
    raw_name: queryInfo.rawName,
    normalized_queries: {
      youtube: queryInfo.youtubeQuery,
      blog: queryInfo.blogQuery
    },
    digest: buildDeterministicDigest(queryInfo, videos, blogs),
    videos,
    blogs,
    search_links: buildSearchLinks(queryInfo),
    sources: {
      youtube: ytRes.status,
      naver_blog: blogRes.status
    }
  };

  // Cache live results for 24h (do not permanently cache transient errors or missing-key fallbacks)
  if (hasAnyLive && options.useCache !== false) {
    setCachedReview(cacheKey, payload, { persist: options.persistCache !== false });
  }
  return payload;
}

module.exports = {
  isValidYoutubeVideoId,
  safeExternalUrl,
  stripHtml,
  normalizePcPartToken,
  normalizeDeviceToken,
  buildPcMediaQuery,
  buildDeviceMediaQuery,
  matchesTargetTokens,
  filterAndRankItems,
  getMediaReviews,
  clearReviewCache
};
