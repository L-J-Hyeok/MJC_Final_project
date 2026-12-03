export const DEVICE_CATEGORIES = Object.freeze([
  { code: 'smartphone', label: '스마트폰' },
  { code: 'tablet', label: '태블릿' },
  { code: 'laptop', label: '노트북' },
  { code: 'smartwatch', label: '스마트워치' },
  { code: 'earbuds', label: '무선이어폰' },
  { code: 'speaker', label: '스피커' }
])

export const CATEGORY_LABEL_MAP = Object.freeze({
  smartphone: '스마트폰',
  tablet: '태블릿',
  laptop: '노트북',
  smartwatch: '스마트워치',
  watch: '스마트워치',
  earbuds: '무선이어폰',
  speaker: '스피커'
})

export function getCategoryLabel(code, fallback = '기기') {
  return CATEGORY_LABEL_MAP[String(code || '').toLowerCase()] || fallback
}
