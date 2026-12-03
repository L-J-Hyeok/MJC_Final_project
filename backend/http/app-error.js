'use strict';

function appError(code, status = 500, message) {
  return Object.assign(new Error(message || code), { code, status });
}

module.exports = appError;
module.exports.appError = appError;
module.exports.fail = appError;
