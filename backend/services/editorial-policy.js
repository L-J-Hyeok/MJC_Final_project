"use strict";
// Reviewed, versioned server policy. Do not accept client-provided author/status fields.
const blocked = ["시발", "씨발", "병신", "카지노", "불법대출"];
const fail = (code, status = 422) =>
  Object.assign(new Error(code), { code, status });
function fields(input, allowed) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !allowed.includes(k))
  )
    throw fail("INVALID_INPUT");
}
function content(text) {
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u200b-\u200f\ufeff._*-]/g, "");
  if (
    blocked.some((w) => normalized.includes(w)) ||
    (text.match(/https?:\/\//gi) || []).length > 3 ||
    /(.)\1{19}/u.test(text)
  )
    throw fail("CONTENT_BLOCKED");
}
module.exports = { fields, content, fail };
