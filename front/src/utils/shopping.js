const BRAND_MALL_NAMES = {
  apple: 'Apple 공식 스토어',
  samsung: '삼성닷컴 공식몰',
  lg: 'LGE.COM 공식몰',
  asus: 'ASUS 공식 스토어',
  lenovo: '레노버 공식 스토어',
  sony: '소니코리아 공식몰',
  bose: 'BOSE 공식몰',
  garmin: '가민코리아 공식몰',
  xiaomi: '샤오미 공식 스토어',
  jbl: 'JBL 코리아 공식몰',
}

const BRAND_OFFICIAL_URLS = {
  apple: 'https://www.apple.com/kr/',
  samsung: 'https://www.samsung.com/sec/',
  lg: 'https://www.lge.co.kr/',
  asus: 'https://www.asus.com/kr/',
  lenovo: 'https://www.lenovo.com/kr/ko/',
  sony: 'https://store.sony.co.kr/',
  bose: 'https://www.bose.co.kr/',
  garmin: 'https://www.garmin.co.kr/',
  xiaomi: 'https://www.mi.com/kr/',
  jbl: 'https://kr.jbl.com/',
}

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
  else if (lower) slug = lower.replace(/[^a-z0-9]+/g, '-')

  return {
    slug,
    name: raw || '공식 브랜드',
    officialWebsite: BRAND_OFFICIAL_URLS[slug] || null,
  }
}

export function buildShoppingMallLinks(input) {
  const brandPrefix =
    input.brandName && !String(input.name || '').toLowerCase().includes(String(input.brandName).toLowerCase())
      ? `${input.brandName} `
      : ''
  const query = `${brandPrefix}${input.name || ''}`.trim()
  const encoded = encodeURIComponent(query)
  const slugKey = String(input.brandSlug || '').toLowerCase()
  const officialLabel = BRAND_MALL_NAMES[slugKey] ?? `${input.brandName || '브랜드'} 공식몰`

  const links = [
    {
      id: 'danawa',
      label: '다나와 최저가',
      shortLabel: '다나와',
      badge: '가격비교',
      url: `https://search.danawa.com/dsearch.php?k1=${encoded}&module=goods&act=dispMain`,
    },
    {
      id: 'naver',
      label: '네이버 쇼핑',
      shortLabel: '네이버',
      badge: 'N페이',
      url: `https://search.shopping.naver.com/search/all?query=${encoded}`,
    },
    {
      id: 'coupang',
      label: '쿠팡 로켓배송',
      shortLabel: '쿠팡',
      badge: '로켓',
      url: `https://www.coupang.com/np/search?q=${encoded}`,
    },
  ]

  const officialUrl = input.officialWebsite || BRAND_OFFICIAL_URLS[slugKey] || null
  if (officialUrl) {
    links.push({
      id: 'official',
      label: officialLabel,
      shortLabel: '공식몰',
      badge: '정품',
      url: officialUrl,
    })
  }

  return links
}
