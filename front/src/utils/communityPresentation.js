const kst = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export function communityTime(value) {
  const d = Date.parse(value);
  return Number.isFinite(d) ? kst.format(d) : "작성 시각 확인 중";
}
export function commentRelativeTime(value, now = Date.now()) {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return "시간 정보 없음";
  const seconds = Math.max(0, Math.floor((now - stamp) / 1000));
  if (seconds < 60) return "방금";
  if (seconds < 3600) return Math.floor(seconds / 60) + "분 전";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "시간 전";
  if (seconds < 172800) return "어제";
  if (seconds < 604800) return Math.floor(seconds / 86400) + "일 전";
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(stamp);
}
export function communityDeviceInput(device) {
  return device
    ? device.category === "smartphone"
      ? { category: "smartphone", variant_id: String(device.variant_id) }
      : { category: device.category, model_id: String(device.model_id) }
    : null;
}
// Derive the destination from the actual IDs, including responses from an older server.
export function deviceInfoRoute(device) {
  if (!device || !['smartphone','tablet','laptop','smartwatch','earbuds','speaker'].includes(device.category)) return null;
  const valid = value => /^[1-9][0-9]{0,18}$/.test(String(value)) && BigInt(value) <= 9223372036854775807n;
  if (!valid(device.model_id) || (device.category === 'smartphone' && !valid(device.variant_id)) ||
      (device.sku_id != null && !valid(device.sku_id))) return null;
  return { path: '/products/' + device.category + '/' + device.model_id,
    query: device.category === 'smartphone' ? {variant:String(device.variant_id)} : device.sku_id != null ? {sku:String(device.sku_id)} : {} };
}

// A trailing product link keeps the second model in the post without adding another side card.
export function communityComparisonDevice(body) {
  const match = /\n\n\[([^\]\r\n]+)\]\(\/products\/(smartphone|tablet|laptop|smartwatch|earbuds|speaker)\/([1-9]\d{0,18})(?:\?variant=([1-9]\d{0,18}))?\)$/.exec(body || "");
  if (!match) return null;
  const [, name, category, modelId, variantId] = match;
  if ((category === "smartphone") !== Boolean(variantId)) return null;
  const route = deviceInfoRoute({ category, model_id: modelId, variant_id: variantId });
  return route ? { body: body.slice(0, match.index), name, route } : null;
}

export function communityExcerpt(post) {
  const comparison = post.category === "compare" && communityComparisonDevice(post.body);
  if (!comparison) return post.excerpt;
  const excerpt = comparison.body.replace(/\s+/g, " ");
  return excerpt.length > 150 ? excerpt.slice(0, 150) + "…" : excerpt;
}

export function communityBodyParts(body, device) {
  const text = String(body || ""),
    tag = device?.hashtag;
  if (!tag) return [{ text, linked: false }];
  const parts = [];
  let cursor = 0,
    scan = 0,
    index;
  while ((index = text.indexOf(tag, scan)) !== -1) {
    const end = index + tag.length;
    scan = end;
    const before = text.slice(0, index).at(-1) || "",
      after = Array.from(text.slice(end))[0] || "";
    if (/[\p{L}\p{N}_]/u.test(before) || /[\p{L}\p{N}_+-]/u.test(after))
      continue;
    if (index > cursor)
      parts.push({ text: text.slice(cursor, index), linked: false });
    parts.push({ text: tag, linked: true });
    cursor = end;
  }
  if (cursor < text.length || !parts.length)
    parts.push({ text: text.slice(cursor), linked: false });
  return parts;
}
