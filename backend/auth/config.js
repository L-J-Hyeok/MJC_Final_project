'use strict';
module.exports = function (env) {
  var production = env.NODE_ENV === 'production';
  var secret = env.SESSION_SECRET;
  var origin = env.APP_ORIGIN || (!production && 'http://localhost:3000');
  function invalid() { throw Object.assign(new Error('AUTH_CONFIG_INVALID'), { code: 'AUTH_CONFIG_INVALID' }); }
  if (!secret || Buffer.byteLength(secret) < 32) invalid();
  try {
    var url = new URL(origin);
    if (url.origin !== origin || url.username || url.password ||
        (production ? url.protocol !== 'https:' : !['http:', 'https:'].includes(url.protocol)) ||
        (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) invalid();
  } catch (_) { invalid(); }
  // Local development aliases only, with the configured protocol/port unchanged.
  var allowedOrigins = [origin];
  if (!production && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) {
    var alias = new URL(origin);
    alias.hostname = url.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    allowedOrigins.push(alias.origin);
    if (!env.APP_ORIGIN || url.port === '3000') {
      for (var devOrigin of ['http://localhost:8080', 'http://127.0.0.1:8080']) {
        if (!allowedOrigins.includes(devOrigin)) allowedOrigins.push(devOrigin);
      }
    }
  }
  return { secret: secret, origin: origin, allowedOrigins: allowedOrigins, production: production,
    trustProxy: env.TRUST_PROXY_LOOPBACK === 'true',
    cookie: { httpOnly: true, sameSite: 'lax', secure: production || origin.startsWith('https:'), path: '/' } };
};
