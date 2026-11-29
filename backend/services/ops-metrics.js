'use strict';

// In-memory PII-safe operational metrics (zero prompts, secrets, or user IDs stored).
const MAX_LATENCIES = 100;
const MAX_RECENT_ALERTS = 20;
const MAX_AUDIT_EVENTS = 50;
const SLOW_REQUEST_MS = 1000;
const startedAt = new Date().toISOString();

const state = {
  totalRequests: 0,
  status5xx: 0,
  status429: 0,
  slowRequests: 0,
  httpLatenciesMs: [],
  recentAlerts: [],
  adminAudit: [],
  aiCalls: 0,
  aiCacheHits: 0,
  aiFallbacks: 0,
  aiAnalysisFallbacks: 0,
  aiCircuitTrips: 0,
  aiTimeouts: 0,
  aiErrors: 0,
  securityInjectionDetections: 0,
  latenciesMs: []
};

function sanitizeRoutePath(rawUrl) {
  const pathOnly = String(rawUrl || '/').split('?')[0].split('#')[0];
  return pathOnly
    .replace(/\/[1-9][0-9]*\.[a-f0-9]{32,128}(?=\/|$)/gi, '/:token')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:uuid')
    .replace(/\/[a-f0-9]{32,128}(?=\/|$)/gi, '/:token')
    .replace(/\/[0-9]+(?=\/|$)/g, '/:id')
    .slice(0, 120);
}

function recordRequest(statusCode, durationMs = null, meta = null) {
  state.totalRequests++;
  if (statusCode >= 500) state.status5xx++;
  else if (statusCode === 429) state.status429++;

  const hasDuration = Number.isFinite(durationMs) && durationMs >= 0;
  const roundedMs = hasDuration ? Math.round(durationMs) : null;
  if (roundedMs !== null) {
    state.httpLatenciesMs.push(roundedMs);
    if (state.httpLatenciesMs.length > MAX_LATENCIES) state.httpLatenciesMs.shift();
    if (roundedMs >= SLOW_REQUEST_MS) state.slowRequests++;
  }

  if (meta && (statusCode >= 500 || (roundedMs !== null && roundedMs >= SLOW_REQUEST_MS))) {
    state.recentAlerts.push({
      ts: new Date().toISOString(),
      request_id: typeof meta.requestId === 'string' ? meta.requestId.slice(0, 64) : null,
      method: typeof meta.method === 'string' ? meta.method.toUpperCase().slice(0, 10) : null,
      route: sanitizeRoutePath(meta.route),
      status: Number(statusCode) || 0,
      duration_ms: roundedMs
    });
    if (state.recentAlerts.length > MAX_RECENT_ALERTS) state.recentAlerts.shift();
  }
}

function recordAiCall({
  latencyMs = null,
  fallback = false,
  analysisFallback = false,
  circuitTripped = false,
  timeout = false,
  error = false,
  cacheHit = false
} = {}) {
  if (cacheHit) {
    state.aiCacheHits++;
    return;
  }
  state.aiCalls++;
  if (fallback) state.aiFallbacks++;
  if (analysisFallback) state.aiAnalysisFallbacks++;
  if (circuitTripped) state.aiCircuitTrips++;
  if (timeout) state.aiTimeouts++;
  if (error) state.aiErrors++;
  if (Number.isFinite(latencyMs) && latencyMs >= 0) {
    state.latenciesMs.push(Math.round(latencyMs));
    if (state.latenciesMs.length > MAX_LATENCIES) state.latenciesMs.shift();
  }
}

function recordSecurityEvent({ kind = null } = {}) {
  if (kind === 'prompt_injection') {
    state.securityInjectionDetections++;
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function recordAdminAudit({ requestId = null, actorId = null, action, target = null, meta = null } = {}) {
  if (!action || typeof action !== 'string') return;
  const cleanMeta = meta && typeof meta === 'object' && !Array.isArray(meta)
    ? Object.fromEntries(
        Object.entries(meta)
          .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
          .slice(0, 6)
          .map(([k, v]) => [String(k).slice(0, 32), typeof v === 'string' ? v.slice(0, 80) : v])
      )
    : null;
  const entry = {
    ts: new Date().toISOString(),
    request_id: typeof requestId === 'string' ? requestId.slice(0, 64) : null,
    actor_id: actorId !== null && actorId !== undefined ? String(actorId).slice(0, 32) : null,
    action: action.slice(0, 64),
    target: target !== null && target !== undefined ? String(target).slice(0, 80) : null,
    ...(cleanMeta && Object.keys(cleanMeta).length ? { meta: cleanMeta } : {})
  };
  state.adminAudit.push(entry);
  if (state.adminAudit.length > MAX_AUDIT_EVENTS) state.adminAudit.shift();
  if (process.env.NODE_ENV !== 'test') {
    console.info(JSON.stringify({ level: 'info', event: 'admin_audit', ...entry }));
  }
}

function snapshot() {
  const sortedAi = [...state.latenciesMs].sort((a, b) => a - b);
  const sortedHttp = [...state.httpLatenciesMs].sort((a, b) => a - b);
  return {
    started_at: startedAt,
    uptime_sec: Math.round(process.uptime()),
    http: {
      total_requests: state.totalRequests,
      status_5xx: state.status5xx,
      status_429: state.status429,
      slow_requests: state.slowRequests,
      p50_ms: percentile(sortedHttp, 50),
      p95_ms: percentile(sortedHttp, 95),
      recent_alerts: state.recentAlerts.slice(-10)
    },
    ai: {
      calls: state.aiCalls,
      cache_hits: state.aiCacheHits,
      fallbacks: state.aiFallbacks,
      analysis_fallbacks: state.aiAnalysisFallbacks,
      circuit_trips: state.aiCircuitTrips,
      timeouts: state.aiTimeouts,
      errors: state.aiErrors,
      p50_ms: percentile(sortedAi, 50),
      p95_ms: percentile(sortedAi, 95)
    },
    security: {
      prompt_injection_detections: state.securityInjectionDetections
    },
    recent_admin_audit: state.adminAudit.slice(-20)
  };
}

module.exports = { recordRequest, recordAiCall, recordSecurityEvent, recordAdminAudit, snapshot, sanitizeRoutePath, SLOW_REQUEST_MS };
