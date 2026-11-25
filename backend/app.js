var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');

var indexRouter = require('./routes/index');
var usersRouter = require('./routes/users');

var app = express();
require('./config/loadEnv')();
var authConfig = require('./auth/config')(process.env);
if (authConfig.trustProxy) app.set('trust proxy', 'loopback');
app.disable('x-powered-by');

// view engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'jade');

// API query strings may contain credentials; do not log API URLs or bodies.
app.use(logger('dev', { skip: function (req) { return req.originalUrl.split('?')[0].startsWith('/api/'); } }));
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/', indexRouter);
app.use('/users', usersRouter);
app.get('/api/health/db', require('./routes/db-health'));
app.use('/api', require('./auth/middleware')(authConfig));
app.use('/api', require('./routes/community')());
app.use('/api', require('./routes/member'));
app.use('/api', require('./routes/smartphones'));
app.use('/api/catalog', require('./routes/catalog'));
app.use('/api/pc', require('./routes/pc'));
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
app.use(function(err, req, res, next) {
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    var codes = { INVALID_INPUT: 422, CSRF_INVALID: 403, RATE_LIMITED: 429,
      AUTH_BUSY: 429, REGISTRATION_CONFLICT: 409, INVALID_CREDENTIALS: 401, AUTH_REQUIRED: 401,
      ADMIN_REQUIRED: 403, ADMIN_REVIEW_DISABLED: 403, APPROVAL_POLICY_VIOLATION: 409, DUPLICATE_CANDIDATE: 409,
      CONVERSATION_CHANGED: 409, CONVERSATION_EXPIRED: 409, PROFILE_CHANGED: 409, PROFILE_INCOMPLETE: 409, CANDIDATES_CHANGED: 409, DEVICE_LIMIT: 409,
      NOT_FOUND: 404, VERSION_EXHAUSTED: 409, EDITORIAL_LIMIT: 409,
      AI_INVALID_RESULT: 502, AI_RESPONSE_PARSE_FAILED: 502, AI_RESPONSE_EMPTY: 502, AI_OUTPUT_TRUNCATED: 502, AI_UNAVAILABLE: 502, AI_TIMEOUT: 504, AI_KEY_MISSING: 503, AI_CONFIG_INVALID: 503, AI_MODEL_NOT_ALLOWED: 503 };
    Object.assign(codes, { CONTENT_BLOCKED: 422, FORBIDDEN: 403, DEVICE_UNAVAILABLE: 422, EDITORIAL_UPGRADE_REQUIRED: 503, SELF_RECOMMENDATION: 403 });
    Object.assign(codes, { INVALID_PHOTO:422, PHOTO_FORBIDDEN:403, PHOTO_CONFLICT:409, PHOTO_LIMIT:429, PHOTO_BUSY:429, PHOTOS_UNAVAILABLE:503, PHOTO_STORAGE_FAILED:503 });
    var status = codes[err.code] || (err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : err.status === 404 ? 404 : 503);
    var code = codes[err.code] ? err.code : status === 400 ? 'INVALID_JSON' : status === 413 ? 'BODY_TOO_LARGE' : status === 404 ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE';
    var adminMessages = {
      ADMIN_REQUIRED: '관리자 권한이 필요합니다.',
      ADMIN_REVIEW_DISABLED: '운영 환경에서는 별도 승인 전까지 검수 상태 저장이 비활성화되어 있습니다.',
      APPROVAL_POLICY_VIOLATION: err.message || '검증 근거가 불충분하여 승인할 수 없습니다.',
      DUPLICATE_CANDIDATE: err.message || '기존 DB와 중복되는 후보는 승인할 수 없습니다.'
    };
    var msg = code === 'AI_KEY_MISSING'
      ? 'AI API 키가 설정되지 않았습니다. backend/.env에 GEMINI_API_KEY를 설정하거나 AI_PROVIDER=mock으로 실행해 주세요.'
      : adminMessages[code] || '요청을 처리할 수 없습니다.';
    res.set('Cache-Control', 'no-store');
    if (status === 429) res.set('Retry-After', '60');
    return res.status(status).json({ error: { code: code, message: msg } });
  }
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.render('error');
});

module.exports = app;
