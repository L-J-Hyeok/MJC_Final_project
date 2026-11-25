'use strict';
module.exports = function createLimiter(options) {
  var maxEntries = (options && Number.isInteger(options.maxEntries) && options.maxEntries > 0) ? options.maxEntries : 10000;
  var sweepIntervalMs = 60000;
  var entries = new Map();
  var nextSweepAt = 0;
  function prune(now) {
    for (var [k, v] of entries) {
      if (v.until <= now) entries.delete(k);
    }
    nextSweepAt = now + sweepIntervalMs;
  }
  return {
    take: function (key, limit, duration) {
      var now = Date.now();
      if (now >= nextSweepAt) prune(now);
      var item = entries.get(key);
      if (item) {
        entries.delete(key);
        if (item.until <= now) item = undefined;
      }
      if (!item) {
        if (entries.size >= maxEntries) prune(now);
        // Evict least-recently-used key instead of locking out legitimate callers when full.
        while (entries.size >= maxEntries) {
          var oldestKey = entries.keys().next().value;
          if (oldestKey === undefined) break;
          entries.delete(oldestKey);
        }
        item = { count: 0, until: now + duration };
      }
      entries.set(key, item);
      if (item.count >= limit) return null;
      item.count++;
      return function release() { item.count = Math.max(0, item.count - 1); };
    }
  };
};
