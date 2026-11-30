function productImage(url) {
  return typeof url === 'string' && (/^\/images\/[^?#]+$/.test(url) || /^https:\/\//.test(url))
}

function withCaption(photo) {
  const captionLabel = photo.kind === 'series' ? '같은 시리즈 이미지' : '제품 이미지'
  return { ...photo, caption: `${photo.title} · ${captionLabel}` }
}

export function newsPhoto(article = {}) {
  const photo = article.photo
  if (photo?.title && productImage(photo.url) && ['product', 'series'].includes(photo.kind)) {
    return withCaption(photo)
  }
  const device = article.related_devices?.find(device => typeof device.image_url === 'string' && device.image_url.startsWith('/images/'))
  if (device) return withCaption({ url: device.image_url, title: device.name, kind: 'product' })
  return null
}

function securePhotoLink(value) {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

function validEditorialPhoto(photo) {
  return typeof photo?.article_id === 'string' &&
    [photo.article_source_url, photo.url, photo.source_url, photo.rights_url].every(securePhotoLink) &&
    [photo.alt, photo.caption, photo.credit].every(text => typeof text === 'string' && text.trim())
}

export function indexEditorialPhotos(rows) {
  const photos = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (validEditorialPhoto(row)) photos.set(row.article_id, row)
  }
  return photos
}

export function withEditorialPhoto(article, photos) {
  const candidates = [photos.get(article.id), article.editorial_photo]
  const photo = candidates.find(photo => validEditorialPhoto(photo) &&
    photo.article_id === article.id && photo.article_source_url === article.source_url)
  return { ...article, editorial_photo: photo ?? null }
}
