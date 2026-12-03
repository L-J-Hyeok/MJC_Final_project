const CATEGORY_PATTERNS = [
  {
    category: 'tablet',
    rx: /태블릿|타블렛|아이패드|ipados|아이패드\s*os|갤럭시\s*탭|갤탭|ipad|galaxy\s*tab|tablet/i
  },
  {
    category: 'laptop',
    rx: /노트북|랩탑|맥북|그램|갤럭시\s*북|갤북|씽크패드|울트라북|게이밍\s*노트북|laptop|macbook|thinkpad|zenbook|vivobook|lg\s*gram/i
  },
  {
    category: 'smartwatch',
    rx: /스마트워치|스마트\s*워치|애플워치|애플\s*워치|갤럭시\s*워치|갤워치|워치|watchos|워치\s*os|wear\s*os|웨어\s*os|apple\s*watch|galaxy\s*watch|smartwatch/i
  },
  {
    category: 'earbuds',
    rx: /무선\s*이어폰|블루투스\s*이어폰|이어폰|이어버드|에어팟|갤럭시\s*버즈|버즈|노캔\s*이어폰|earbuds?|airpods?|galaxy\s*buds?/i
  },
  {
    category: 'speaker',
    rx: /블루투스\s*스피커|무선\s*스피커|스피커|사운드바|speaker|soundbar|마샬|marshall|하만카돈|harman\s*kardon|jbl/i
  },
  {
    category: 'smartphone',
    rx: /스마트폰|휴대폰|핸드폰|자급제\s*폰|아이폰|갤럭시\s*s\d|갤럭시\s*z|갤럭시\s*a\d|플립|폴드|iphone|smartphone/i
  }
]

const ECOSYSTEM_PAIRING_RX = /(?:아이폰|갤럭시|안드로이드|애플|삼성)\s*(?:쓰는|사용|유저|연동|호환|이랑|하고\s*쓸|에서\s*쓸|용)/i

/**
 * Detect a clear single IT device category from Korean/English natural language.
 * Returns one of: 'smartphone' | 'tablet' | 'laptop' | 'smartwatch' | 'earbuds' | 'speaker' | null
 */
export function detectCategoryFromText(text) {
  const raw = String(text || '').trim()
  if (!raw) return null

  let matched = CATEGORY_PATTERNS
    .filter(entry => entry.rx.test(raw))
    .map(entry => entry.category)

  if (matched.length === 0) return null

  // Handle ecosystem pairing (e.g. "아이폰이랑 쓸 스마트워치", "갤럭시용 무선이어폰")
  if (
    matched.length >= 2 &&
    matched.includes('smartphone') &&
    (matched.includes('smartwatch') || matched.includes('earbuds') || matched.includes('tablet')) &&
    ECOSYSTEM_PAIRING_RX.test(raw)
  ) {
    matched = matched.filter(c => c !== 'smartphone')
  }

  return matched.length === 1 ? matched[0] : null
}

/**
 * Lightweight local fallback budget parser in case /api/analysis fails or times out.
 */
export function parseLocalBudgetFallback(text) {
  const raw = String(text || '').trim()
  if (!raw) return { budget_max_krw: null, budget_unlimited: false }
  if (/예산\s*(?:상관\s*없|무관|제한\s*없|무제한)|가격\s*상관\s*없|돈\s*상관\s*없/i.test(raw)) {
    return { budget_max_krw: null, budget_unlimited: true }
  }
  const manMatch = raw.match(/(\d+(?:\.\d+)?)\s*만\s*원?/)
  if (manMatch) {
    const val = Math.round(Number(manMatch[1]) * 10000)
    if (Number.isFinite(val) && val >= 10000 && val <= 20000000) {
      return { budget_max_krw: val, budget_unlimited: false }
    }
  }
  const wonMatch = raw.match(/(\d{1,3}(?:,\d{3})+|\d{5,8})\s*원/)
  if (wonMatch) {
    const val = Number(wonMatch[1].replace(/,/g, ''))
    if (Number.isFinite(val) && val >= 10000 && val <= 20000000) {
      return { budget_max_krw: val, budget_unlimited: false }
    }
  }
  return { budget_max_krw: null, budget_unlimited: false }
}
