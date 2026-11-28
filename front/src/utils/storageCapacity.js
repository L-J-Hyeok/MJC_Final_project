// Device catalogs encode 1TB as 1024GB; PC SSD data uses decimal GB (1000).
export function formatStorage(gb, gbPerTb = 1024) {
  if (!['number','string'].includes(typeof gb) || String(gb).trim()==='') return '정보 없음'
  const value = Number(gb)
  if (!Number.isFinite(value) || value <= 0) return '정보 없음'
  return value >= gbPerTb ? `${value / gbPerTb}TB` : `${value}GB`
}
