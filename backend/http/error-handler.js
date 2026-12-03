'use strict';

const API_ERROR_STATUS_CODES = Object.freeze({
  INVALID_INPUT: 422,
  CSRF_INVALID: 403,
  RATE_LIMITED: 429,
  AUTH_BUSY: 429,
  REGISTRATION_CONFLICT: 409,
  INVALID_CREDENTIALS: 401,
  AUTH_REQUIRED: 401,
  ADMIN_REQUIRED: 403,
  ADMIN_REVIEW_DISABLED: 403,
  ADMIN_REGISTRATION_DISABLED: 403,
  APPROVAL_POLICY_VIOLATION: 409,
  DUPLICATE_CANDIDATE: 409,
  CATALOG_IMPORT_CONFLICT: 409,
  AUTH_CONFIG_INVALID: 503,
  CONVERSATION_CHANGED: 409,
  CONVERSATION_EXPIRED: 409,
  PROFILE_CHANGED: 409,
  PROFILE_INCOMPLETE: 409,
  CANDIDATES_CHANGED: 409,
  DEVICE_LIMIT: 409,
  NOT_FOUND: 404,
  VERSION_EXHAUSTED: 409,
  EDITORIAL_LIMIT: 409,
  AI_INVALID_RESULT: 502,
  AI_RESPONSE_PARSE_FAILED: 502,
  AI_RESPONSE_EMPTY: 502,
  AI_OUTPUT_TRUNCATED: 502,
  AI_UNAVAILABLE: 502,
  AI_TIMEOUT: 504,
  AI_KEY_MISSING: 503,
  AI_CONFIG_INVALID: 503,
  AI_MODEL_NOT_ALLOWED: 503,
  CONTENT_BLOCKED: 422,
  FORBIDDEN: 403,
  DEVICE_UNAVAILABLE: 422,
  EDITORIAL_UPGRADE_REQUIRED: 503,
  SELF_RECOMMENDATION: 403,
  INCOMPATIBLE_BUILD: 422,
  SAVED_LIMIT_REACHED: 409,
  INVALID_PHOTO: 422,
  PHOTO_FORBIDDEN: 403,
  PHOTO_CONFLICT: 409,
  PHOTO_LIMIT: 429,
  PHOTO_BUSY: 429,
  PHOTOS_UNAVAILABLE: 503,
  PHOTO_STORAGE_FAILED: 503
});

const STATIC_ERROR_MESSAGES = Object.freeze({
  AI_KEY_MISSING: 'AI API 키가 설정되지 않았습니다. backend/.env에 GEMINI_API_KEY를 설정하거나 AI_PROVIDER=mock으로 실행해 주세요.',
  ADMIN_REQUIRED: '관리자 권한이 필요합니다.',
  ADMIN_REVIEW_DISABLED: '운영 환경에서는 별도 승인 전까지 검수 상태 저장이 비활성화되어 있습니다.',
  ADMIN_REGISTRATION_DISABLED: '운영 환경에서는 별도 승인 전까지 후보 직접 등록이 비활성화되어 있습니다.',
  CONTENT_BLOCKED: '부적절한 표현이나 허용되지 않는 링크가 포함되어 등록할 수 없습니다.',
  DEVICE_UNAVAILABLE: '공개 검증된 기기 정보만 연결할 수 있습니다.',
  SELF_RECOMMENDATION: '본인이 작성한 게시글은 추천할 수 없습니다.',
  FORBIDDEN: '접근 또는 수정 권한이 없습니다.',
  EDITORIAL_LIMIT: '등록 가능한 게시물 한도를 초과했습니다.'
});

const DYNAMIC_FALLBACK_MESSAGES = Object.freeze({
  APPROVAL_POLICY_VIOLATION: '검증 근거가 불충분하여 승인할 수 없습니다.',
  DUPLICATE_CANDIDATE: '기존 DB와 중복되는 후보는 승인할 수 없습니다.',
  CATALOG_IMPORT_CONFLICT: '기존 카탈로그 모델 또는 SKU와 충돌하여 등록할 수 없습니다.',
  INCOMPATIBLE_BUILD: '호환성 검사를 통과하지 못한 견적은 저장할 수 없습니다.',
  SAVED_LIMIT_REACHED: '저장 가능한 견적 한도를 초과했습니다.'
});

function resolveErrorMessage(code, err, status) {
  if (STATIC_ERROR_MESSAGES[code]) return STATIC_ERROR_MESSAGES[code];
  if (DYNAMIC_FALLBACK_MESSAGES[code]) {
    if (code === 'INCOMPATIBLE_BUILD' || code === 'SAVED_LIMIT_REACHED') {
      const safeDomainMessage = (err.message && err.message !== code && status < 500) ? err.message : null;
      return safeDomainMessage || DYNAMIC_FALLBACK_MESSAGES[code];
    }
    return err.message || DYNAMIC_FALLBACK_MESSAGES[code];
  }
  return '요청을 처리할 수 없습니다.';
}

function errorHandler(err, req, res, _next) {
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    const knownStatus = API_ERROR_STATUS_CODES[err.code];
    const status = knownStatus || (err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : err.status === 404 ? 404 : 503);
    const code = knownStatus ? err.code : status === 400 ? 'INVALID_JSON' : status === 413 ? 'BODY_TOO_LARGE' : status === 404 ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE';
    const message = resolveErrorMessage(code, err, status);
    res.set('Cache-Control', 'no-store');
    if (status === 429) res.set('Retry-After', '60');
    return res.status(status).json({ error: { code, message } });
  }
  const nonApiStatus = err.status || 500;
  res.status(nonApiStatus).json({ error: { code: nonApiStatus === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR' } });
}

module.exports = errorHandler;
module.exports.API_ERROR_STATUS_CODES = API_ERROR_STATUS_CODES;
