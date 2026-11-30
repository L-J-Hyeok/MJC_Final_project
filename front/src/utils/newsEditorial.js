import edition from '../data/news-edition.json'

const testArticleId = 'dea59b41-31c5-4ece-8458-ec66ecb67158'

export function isNewsArticle(article) {
  return Boolean(article && typeof article.id === 'string' && !article.id.startsWith('guide-') &&
    article.id !== testArticleId && article.kind !== 'device-guide' &&
    typeof article.title === 'string' && article.title.trim() &&
    typeof article.body === 'string' && article.body.trim())
}

export function withNewsSummary(article) {
  const excerpt = article.excerpt?.trim()
  if (excerpt && !excerpt.includes('##') && !/(?:…|\.\.\.)$/.test(excerpt)) return article

  const intro = article.body.replace(/\r\n/g, '\n').split(/\n\s*\n/)
    .find(paragraph => paragraph.trim() && !paragraph.trimStart().startsWith('## '))
  return { ...article, excerpt: intro?.trim().split(/(?<=[.!?])\s+/).slice(0, 2).join(' ') || '' }
}

export function mergeNewsArticles(remote = []) {
  const sources = new Set()
  const ids = new Set()
  return [...edition, ...remote].filter(article => {
    if (!isNewsArticle(article) || ids.has(article.id) || (article.source_url && sources.has(article.source_url))) return false
    ids.add(article.id)
    if (article.source_url) sources.add(article.source_url)
    return true
  }).map(withNewsSummary)
    .sort((a, b) => String(b.source_published_on || b.published_at || '').localeCompare(String(a.source_published_on || a.published_at || '')))
}

export function mixNewsFeedPhotos(rows, pageSize) {
  const photoSlots = Math.floor(Math.min(rows.length, pageSize) / 3)
  const firstPagePhotoCount = rows.slice(0, pageSize).filter(item => item.editorial_photo).length
  if (firstPagePhotoCount >= photoSlots) return rows

  const photos = rows.filter(item => item.editorial_photo).slice(0, photoSlots)
  if (photos.length <= firstPagePhotoCount) return rows

  const photoIds = new Set(photos.map(item => item.id))
  const remaining = rows.filter(item => !photoIds.has(item.id))
  const remainingFirstPageSize = pageSize - photos.length
  const firstPage = remaining.slice(0, remainingFirstPageSize)
  photos.forEach((photo, index) => firstPage.splice(index * 3 + 1, 0, photo))
  return firstPage.concat(remaining.slice(remainingFirstPageSize))
}

export function findEditionArticle(id) {
  return edition.find(article => article.id === id)
}
