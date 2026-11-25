'use strict';

const { createHash } = require('node:crypto');
const opsMetrics = require('./ops-metrics');

function canonicalize(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v === undefined) continue;
      out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

function hashKey(input) {
  return createHash('sha256').update(JSON.stringify(canonicalize(input))).digest('hex');
}

function cloneValue(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  return structuredClone(val);
}

function makeAbortError(onAbortError) {
  if (typeof onAbortError === 'function') return onAbortError();
  return Object.assign(new Error('AI_TIMEOUT'), { code: 'AI_TIMEOUT', status: 504 });
}

function createAiResponseCache({
  ttlMs = 5 * 60 * 1000,
  maxEntries = 200,
  recordMetrics = true
} = {}) {
  const cache = new Map();
  const inflight = new Map();

  function get(key, now = Date.now()) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= now) {
      cache.delete(key);
      return null;
    }
    // Bump LRU position
    cache.delete(key);
    cache.set(key, hit);
    return hit.value;
  }

  function set(key, value, now = Date.now()) {
    if (maxEntries <= 0 || ttlMs <= 0) return;
    if (cache.size >= maxEntries && !cache.has(key)) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { value: cloneValue(value), expiresAt: now + ttlMs });
  }

  function clear() {
    cache.clear();
    inflight.clear();
  }

  async function run({
    keyInput,
    compute,
    shouldCache = () => true,
    signal = null,
    budgetMs = 45000,
    onAbortError = null
  }) {
    const key = typeof keyInput === 'string' ? keyInput : hashKey(keyInput);
    const cached = get(key);
    if (cached !== null) {
      if (recordMetrics) opsMetrics.recordAiCall({ cacheHit: true });
      return { value: cloneValue(cached), cache_hit: true, coalesced: false };
    }

    if (signal && signal.aborted) {
      throw makeAbortError(onAbortError);
    }

    let entry = inflight.get(key);
    let coalesced = true;
    if (!entry) {
      coalesced = false;
      const controller = new AbortController();
      const timeoutSig = Number.isFinite(budgetMs) && budgetMs > 0 ? AbortSignal.timeout(budgetMs) : null;
      const sharedSignal = timeoutSig ? AbortSignal.any([controller.signal, timeoutSig]) : controller.signal;
      entry = { controller, waiters: 0, promise: null };
      entry.promise = (async () => {
        const result = await compute(sharedSignal);
        if (shouldCache(result)) {
          set(key, result);
        }
        return result;
      })().finally(() => {
        if (inflight.get(key) === entry) inflight.delete(key);
      });
      // Prevent unhandledRejection when all waiters abort before compute settles
      entry.promise.catch(() => {});
      inflight.set(key, entry);
    }

    entry.waiters += 1;
    let released = false;
    const releaseWaiter = (abortIfLast, reason) => {
      if (released) return;
      released = true;
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (abortIfLast && entry.waiters === 0) {
        entry.controller.abort(reason);
      }
    };

    try {
      let result;
      if (!signal) {
        result = await entry.promise;
      } else {
        result = await new Promise((resolve, reject) => {
          let settled = false;
          const onAbort = () => {
            if (settled) return;
            settled = true;
            releaseWaiter(true, signal.reason);
            reject(makeAbortError(onAbortError));
          };
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener('abort', onAbort, { once: true });
          entry.promise.then(
            val => {
              if (settled) return;
              settled = true;
              signal.removeEventListener('abort', onAbort);
              resolve(val);
            },
            err => {
              if (settled) return;
              settled = true;
              signal.removeEventListener('abort', onAbort);
              reject(err);
            }
          );
        });
      }
      return { value: cloneValue(result), cache_hit: false, coalesced };
    } finally {
      releaseWaiter(false);
    }
  }

  function stats() {
    return { size: cache.size, inflight: inflight.size };
  }

  return { run, clear, stats, hashKey };
}

module.exports = { createAiResponseCache, hashKey, canonicalize };
