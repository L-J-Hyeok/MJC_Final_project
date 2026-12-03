var createError = require('http-errors');
var express = require('express');
var logger = require('morgan');
var { randomUUID } = require('node:crypto');
var opsMetrics = require('./services/ops-metrics');

var app = express();
require('./config/loadEnv')();
var authConfig = require('./auth/config')(process.env);
if (authConfig.trustProxy) app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(function (req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || (process.env.NODE_ENV === 'production' && req.get('x-forwarded-proto') === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(function (req, res, next) {
  var incoming = req.get('X-Request-Id');
  var rid = (typeof incoming === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(incoming)) ? incoming : randomUUID();
  var startedAt = Date.now();
  req.requestId = rid;
  res.setHeader('X-Request-Id', rid);
  res.on('finish', function () {
    var durationMs = Date.now() - startedAt;
    var safeRoute = opsMetrics.sanitizeRoutePath(req.originalUrl);
    opsMetrics.recordRequest(res.statusCode, durationMs, {
      requestId: rid,
      method: req.method,
      route: safeRoute
    });
    if (safeRoute.startsWith('/api/') && process.env.NODE_ENV !== 'test' && (res.statusCode >= 500 || durationMs >= opsMetrics.SLOW_REQUEST_MS)) {
      console.warn(JSON.stringify({
        level: res.statusCode >= 500 ? 'error' : 'warn',
        event: 'api_request',
        request_id: rid,
        method: req.method,
        route: safeRoute,
        status: res.statusCode,
        duration_ms: durationMs
      }));
    }
  });
  next();
});

// API query strings may contain credentials; do not log API URLs or bodies.
app.use(logger('dev', { skip: function (req) { return req.originalUrl.split('?')[0].startsWith('/api/'); } }));
app.use('/api/pc/builds', express.json({ limit: '64kb' }));
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));

app.get('/api/health/db', require('./routes/db-health'));
app.use('/api', require('./auth/middleware')(authConfig));
app.use('/api', require('./routes/community')());
app.use('/api', require('./routes/member'));
app.use('/api', require('./routes/smartphones'));
app.use('/api/catalog', require('./routes/catalog'));
app.use('/api/compare', require('./routes/compare-personalization'));
app.use('/api/pc', require('./routes/pc'));
app.use('/api/media-reviews', require('./routes/media-reviews'));
app.use('/api', require('./routes/upgrade-offers'));
app.use('/api', require('./routes/recommendations'));
const adminDashRoutes = require('./routes/admin-dashboard');
app.use('/api', adminDashRoutes.createPublicAnnouncementsRouter());
app.use('/api/admin', require('./routes/admin-candidates')());
app.use('/api/admin', adminDashRoutes.createAdminDashboardRouter());
app.use('/api/auth', require('./routes/auth')(authConfig));

// catch 404 and forward to error handler
app.use(function(req, res, next) {
  next(createError(404));
});

// error handler
app.use(require('./http/error-handler'));

module.exports = app;
