const BRAND_CANONICAL = Object.freeze({
  apple: 'Apple',
  samsung: 'Samsung',
  lg: 'LG',
  asus: 'ASUS',
  lenovo: 'Lenovo',
  sony: 'Sony',
  bose: 'Bose',
  garmin: 'Garmin',
  xiaomi: 'Xiaomi',
  jbl: 'JBL',
  hp: 'HP',
  dell: 'Dell',
  msi: 'MSI',
  sennheiser: 'Sennheiser',
  'harman kardon': 'Harman Kardon',
})

export function resolveBrandInfo(brandInput) {
  const raw = String(brandInput || '').trim()
  const lower = raw.toLowerCase()
  let slug = 'brand'
  if (lower.includes('apple') || lower.includes('애플')) slug = 'apple'
  else if (lower.includes('samsung') || lower.includes('삼성')) slug = 'samsung'
  else if (lower.includes('lg') || lower.includes('엘지')) slug = 'lg'
  else if (lower.includes('asus') || lower.includes('에이수스')) slug = 'asus'
  else if (lower.includes('lenovo') || lower.includes('레노버')) slug = 'lenovo'
  else if (lower.includes('sony') || lower.includes('소니')) slug = 'sony'
  else if (lower.includes('bose') || lower.includes('보스')) slug = 'bose'
  else if (lower.includes('garmin') || lower.includes('가민')) slug = 'garmin'
  else if (lower.includes('xiaomi') || lower.includes('샤오미')) slug = 'xiaomi'
  else if (lower.includes('jbl')) slug = 'jbl'
  else if (lower.includes('sennheiser') || lower.includes('젠하이저')) slug = 'sennheiser'
  else if (lower.includes('harman') || lower.includes('하만카돈')) slug = 'harman kardon'
  else if (lower === 'hp') slug = 'hp'
  else if (lower.includes('dell') || lower.includes('델')) slug = 'dell'
  else if (lower === 'msi') slug = 'msi'
  else if (lower) slug = lower.replace(/[^a-z0-9]+/g, '-')

  const normalizedName = BRAND_CANONICAL[slug] || raw || '공식 브랜드'
  return {
    slug: slug.replace(/\s+/g, '-'),
    name: normalizedName,
  }
}

export function buildDanawaSearchUrl({ name, brand }) {
  const productName = String(name || '').trim()
  const brandName = String(brand || '').trim()
  const query = brandName && !productName.toLowerCase().includes(brandName.toLowerCase())
    ? `${brandName} ${productName}`.trim()
    : productName
  return `https://search.danawa.com/dsearch.php?k1=${encodeURIComponent(query)}&module=goods&act=dispMain`
}
