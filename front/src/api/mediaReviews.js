import { request } from './client'

export function fetchPcMediaReviews({ cpu = '', gpu = '', scope = 'combo', usage = 'gaming', games = [], resolution = '', quiet = false } = {}, signal) {
  const params = new URLSearchParams()
  if (cpu) params.set('cpu', cpu)
  if (gpu) params.set('gpu', gpu)
  if (scope) params.set('scope', scope)
  if (usage) params.set('usage', usage)
  if (Array.isArray(games) && games.length) params.set('games', games.join(','))
  if (resolution) params.set('resolution', resolution)
  if (quiet) params.set('quiet', 'true')
  return request(`/api/media-reviews/pc?${params.toString()}`, { signal })
}

export function fetchDeviceMediaReviews({ category = '', brand = '', model = '' } = {}, signal) {
  const params = new URLSearchParams()
  if (category) params.set('category', category)
  if (brand) params.set('brand', brand)
  if (model) params.set('model', model)
  return request(`/api/media-reviews/device?${params.toString()}`, { signal })
}
