export function verdictTone(v) {
  if (!v) return 'muted'
  if (['a_leads', 'b_leads', 'leader'].includes(v.status)) return 'lead'
  if (v.status === 'tie') return 'tie'
  return 'muted'
}

export function verdictText(v, emptyFallback = '') {
  if (!v) return emptyFallback
  if (v.status === 'a_leads') {
    const idx = Array.isArray(v.leader_indices) && v.leader_indices.length ? v.leader_indices[0] : 0
    return `기기 ${idx + 1} 우세`
  }
  if (v.status === 'b_leads') {
    const idx = Array.isArray(v.leader_indices) && v.leader_indices.length ? v.leader_indices[0] : 1
    return `기기 ${idx + 1} 우세`
  }
  if (v.status === 'leader') {
    const indices = Array.isArray(v.leader_indices) ? v.leader_indices : []
    return indices.length === 1 ? `기기 ${indices[0] + 1} 우세` : '공동 우세'
  }
  if (v.status === 'tie') return '동등'
  return '비교 불가'
}

export function normalizePersonalFieldKey(key) {
  if (key === 'price_amount' || key === 'reference_price') return 'price_krw'
  return key
}

export function isPersonalKeyFieldFor(active, insights, fieldKey) {
  if (!active || !insights) return false
  const list = insights.important_fields
  if (!Array.isArray(list)) return false
  const mapped = normalizePersonalFieldKey(fieldKey)
  return list.includes(fieldKey) || list.includes(mapped)
}

export function personalFieldReasonFor(active, insights, fieldKey) {
  if (!active || !insights?.field_recommendations) return ''
  const mapped = normalizePersonalFieldKey(fieldKey)
  const rec = insights.field_recommendations[fieldKey] || insights.field_recommendations[mapped]
  return rec?.reason_label || ''
}

export function isPersonalWinnerFor(active, insights, fieldKey, itemId) {
  if (!active || !itemId || !insights?.field_recommendations) return false
  const mapped = normalizePersonalFieldKey(fieldKey)
  const rec = insights.field_recommendations[fieldKey] || insights.field_recommendations[mapped]
  if (!rec || !Array.isArray(rec.winner_ids)) return false
  return rec.winner_ids.includes(String(itemId))
}

export function personalWinHighlightsFor(active, insights, itemId, labelMap = {}, limit = 3) {
  if (!active || !itemId || !insights?.field_recommendations) return []
  const idStr = String(itemId)
  const labels = []
  for (const [k, rec] of Object.entries(insights.field_recommendations)) {
    if (rec && Array.isArray(rec.winner_ids) && rec.winner_ids.includes(idStr)) {
      const label = labelMap[k] || (k === 'price_krw' ? '가격' : k)
      if (!labels.includes(label)) labels.push(label)
    }
  }
  return labels.slice(0, limit)
}
