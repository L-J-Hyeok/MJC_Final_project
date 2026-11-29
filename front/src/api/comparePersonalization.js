import { request } from './client'

export function createComparePersonalizationApi(call = request) {
  return {
    insights: (body, signal) => call('/api/compare/personalized-insights', { method: 'POST', body, signal }),
    report: (body, signal) => call('/api/compare/personalized-report', { method: 'POST', body, signal })
  }
}
