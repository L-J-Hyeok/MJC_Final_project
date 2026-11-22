import { request } from './client'

export function listPcParts({ category, q, limit = 30 } = {}, signal) {
  const params = new URLSearchParams()
  if (category) params.set('category', category)
  if (q) params.set('q', q)
  if (limit) params.set('limit', String(limit))
  const qs = params.toString()
  return request(`/api/pc/parts${qs ? `?${qs}` : ''}`, { signal })
}

export function recommendPcBuilds(payload, signal) {
  return request('/api/pc/builds/recommend', { method: 'POST', body: payload, signal })
}

export function explainPcBuilds(payload, signal) {
  return request('/api/pc/builds/explain', { method: 'POST', body: payload, signal })
}

export function checkPcCompatibility(partIds, signal) {
  return request('/api/pc/compatibility', { method: 'POST', body: { part_ids: partIds }, signal })
}

export function swapPcBuildPart(payload, signal) {
  return request('/api/pc/builds/swap', { method: 'POST', body: payload, signal })
}

export function comparePcParts(idA, idB, signal) {
  return request('/api/pc/compare', { method: 'POST', body: { part_ids: [idA, idB] }, signal })
}

export function getOwnedPcDiagnosis({ games = [], tier = 'recommended' } = {}, signal) {
  const params = new URLSearchParams()
  if (games.length) params.set('games', games.join(','))
  if (tier) params.set('tier', tier)
  const qs = params.toString()
  return request(`/api/pc/owned/diagnosis${qs ? `?${qs}` : ''}`, { signal })
}

export function postOwnedPcDiagnosis(payload, signal) {
  return request('/api/pc/owned/diagnosis', { method: 'POST', body: payload, signal })
}

export function savePcBuild(payload, signal) {
  return request('/api/pc/builds/save', { method: 'POST', body: payload, signal })
}

export function listSavedPcBuilds(signal) {
  return request('/api/pc/builds/saved', { signal })
}

export function deleteSavedPcBuild(id, signal) {
  return request(`/api/pc/builds/saved/${encodeURIComponent(id)}`, { method: 'DELETE', signal })
}
