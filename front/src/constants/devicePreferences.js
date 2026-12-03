import schema from '../../../shared/device-preferences.json'

export const DEVICE_PREFERENCE_SCHEMA = schema
export const PREFERENCE_CATEGORIES = Object.entries(schema).map(([code, config]) => ({ code, ...config }))

// Presentation only: all other schema fields remain available in 추가 설정.
export const PREFERENCE_BASIC_FIELDS = {
  smartphone: ['screen_size', 'preferred_brands', 'preferred_os'],
  tablet: ['screen_size', 'preferred_brands', 'pen'],
  laptop: ['weight_preference', 'preferred_brands', 'preferred_os'],
  smartwatch: ['size_preference', 'preferred_brands', 'compatible_os', 'health_sensors'],
  earbuds: ['wearing_type', 'preferred_brands', 'anc', 'multipoint'],
  speaker: ['usage_place', 'preferred_brands', 'power_supply', 'connectivity']
}

export function categoryPreferences(smartphone, preferences, category) {
  return (category === 'smartphone' ? smartphone : preferences?.[category]) || {}
}

export function hasPreferences(values = {}) {
  return Object.values(values).some(value => Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== '')
}

export function preferenceSummary(category, values = {}) {
  const config = schema[category]
  if (!config) return []
  const entries = config.fields.flatMap(field => {
    const value = values[field.key]
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) return []
    const label = v => field.options?.find(option => option.value === v)?.label || `${v}${field.unit || ''}`
    return [{ label: field.label + (field.referenceOnly ? ' · 상담 참고' : ''), value: Array.isArray(value) ? value.map(label).join(' · ') : label(value) }]
  })
  if (values.priorities?.length) entries.push({ label: '중요한 항목 우선순위', value: values.priorities.map(value => {
    const item = config.priorities.find(item => item.value === value)
    return item ? item.label + (!item.metrics.length ? ' (참고용)' : '') : value
  }).join(' → ') })
  return entries
}
