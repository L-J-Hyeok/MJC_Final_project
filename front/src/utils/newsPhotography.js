import credits from '../data/news-photo-credits.json'
export function newsPhoto(article = {}) {
  const device = article.related_devices?.find(device => typeof device.image_url === 'string' && device.image_url.startsWith('/images/'))
  if (device) return { url: device.image_url, title: device.name, kind: 'product', caption: device.name + ' · 제품 이미지' }
  const category = article.product_category || 'industry'
  const photo = credits[category] || credits[category === 'industry' ? 'pc' : category === 'speaker' ? 'earbuds' : 'laptop'] || credits.smartphone
  return photo ? { ...photo, caption: '제품군 자료사진 · 기사 속 모델의 사진이 아닙니다' } : null
}
