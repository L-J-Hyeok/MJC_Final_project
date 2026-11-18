const CHOSEONG_LIST = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
]

// 한 <-> 영 브랜드·라인업·제품군 양방향 별칭 사전
const ALIAS_GROUPS = [
  ['apple', '애플'],
  ['samsung', '삼성', '삼성전자'],
  ['lg', '엘지', '엘지전자'],
  ['sony', '소니'],
  ['bose', '보스'],
  ['garmin', '가민'],
  ['xiaomi', '샤오미'],
  ['lenovo', '레노버', '리노보'],
  ['asus', '에이수스', '아수스'],
  ['jbl', '제이비엘'],
  ['iphone', '아이폰'],
  ['ipad', '아이패드'],
  ['macbook', '맥북'],
  ['watch', '워치', '스마트워치', '애플워치'],
  ['airpods', '에어팟'],
  ['galaxy', '갤럭시', '갤'],
  ['buds', '버즈'],
  ['tab', '탭', '갤탭', '갤럭시탭'],
  ['book', '북', '갤럭시북'],
  ['gram', '그램'],
  ['zenbook', '젠북'],
  ['vivobook', '비보북'],
  ['thinkpad', '싱크패드', '씽크패드'],
  ['ideapad', '아이디어패드'],
  ['legion', '리전'],
  ['yoga', '요가'],
  ['tuf', '터프'],
  ['rog', '로그'],
  ['flip', '플립', '제트플립'],
  ['fold', '폴드', '제트폴드'],
  ['ultra', '울트라'],
  ['pro', '프로'],
  ['max', '맥스'],
  ['plus', '플러스'],
  ['mini', '미니'],
  ['air', '에어'],
  ['duo', '듀오'],
  ['edge', '엣지'],
  ['slim', '슬림'],
  ['studio', '스튜디오'],
  ['speaker', '스피커'],
  ['earbuds', '이어버드', '이어폰'],
  ['smartphone', '스마트폰', '휴대폰', '핸드폰'],
  ['tablet', '태블릿', '테블릿'],
  ['laptop', '노트북', '랩톱'],
  ['audio', '오디오'],
  ['quietcomfort', '콰이어트컴포트'],
  ['forerunner', '포러너'],
  ['fenix', '피닉스'],
  ['venu', '베뉴'],
  ['instinct', '인스팅트'],
  ['redmi', '레드미'],
  ['pad', '패드'],
  ['gaming', '게이밍'],
]

const TOKEN_SYNONYM_MAP = new Map()
for (const group of ALIAS_GROUPS) {
  const normalized = group.map((g) => g.toLowerCase())
  for (const term of normalized) {
    if (!TOKEN_SYNONYM_MAP.has(term)) {
      TOKEN_SYNONYM_MAP.set(term, new Set(normalized))
    } else {
      const existing = TOKEN_SYNONYM_MAP.get(term)
      normalized.forEach((n) => existing.add(n))
    }
  }
}

export function normalizeCompact(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s\-_./()·]+/g, '')
}

export function extractChoseong(str) {
  let out = ''
  const s = String(str || '')
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = Math.floor((code - 0xac00) / (21 * 28))
      out += CHOSEONG_LIST[idx] || ''
    } else if (code >= 0x3131 && code <= 0x314e) {
      out += s[i]
    }
  }
  return out
}

function tokenize(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[\s\-_./()·]+/)
    .map((t) => t.trim())
    .filter(Boolean)
}

function collectKoreanAndEnglishTerms(sourceTokens) {
  const expanded = new Set()
  for (const tok of sourceTokens) {
    expanded.add(tok)
    const syns = TOKEN_SYNONYM_MAP.get(tok)
    if (syns) syns.forEach((s) => expanded.add(s))

    // 영문+숫자/접두 결합 토큰 (예: s25ultra, zflip7 -> flip 등)만 확장 ('tablet'->'tab' 오매칭 방지)
    if (!syns && tok.length >= 4) {
      for (const [key, groupSet] of TOKEN_SYNONYM_MAP.entries()) {
        if (key.length >= 4 && tok.startsWith(key)) {
          groupSet.forEach((s) => expanded.add(s))
        }
      }
    }
  }
  return Array.from(expanded)
}

export function buildProductSearchMeta(item) {
  const rawName = String(item?.name || '')
  const rawBrand = String(item?.brand?.name || '')
  const rawSeries = String(item?.series || '')
  const rawCat = String(item?.category?.name || '')
  const rawModelNo = String(item?.baseModelNumber || '')
  const rawSpecs = String(item?.keySpecText || '')

  const primaryText = `${rawName} ${rawBrand} ${rawSeries} ${rawCat} ${rawModelNo}`.trim()
  const primaryTokens = tokenize(primaryText)
  const specTokens = tokenize(rawSpecs)
  const expandedAliases = collectKoreanAndEnglishTerms(primaryTokens)

  const primarySearchTokens = Array.from(new Set([...primaryTokens, ...expandedAliases]))
  const allTokens = Array.from(new Set([...primarySearchTokens, ...specTokens]))
  const nameTokens = tokenize(rawName)
  const nameExpanded = collectKoreanAndEnglishTerms(nameTokens)

  const hay = `${primaryText} ${expandedAliases.join(' ')} ${rawSpecs}`.toLowerCase()
  const hayCompact = normalizeCompact(hay)
  const nameCompact = normalizeCompact(rawName)
  const brandCompact = normalizeCompact(`${rawBrand} ${expandedAliases.join(' ')}`)

  const choseongTokens = primarySearchTokens
    .map((t) => extractChoseong(t))
    .filter((c) => c.length > 0)
  const choseongJoined = normalizeCompact(choseongTokens.join(' '))

  return {
    nameLower: rawName.toLowerCase(),
    nameCompact,
    brandCompact,
    nameTokens,
    nameExpanded,
    primarySearchTokens,
    allTokens,
    hay,
    hayCompact,
    choseongTokens,
    choseongJoined,
  }
}

function getQueryVariants(token) {
  const variants = new Set([token])
  const direct = TOKEN_SYNONYM_MAP.get(token)
  if (direct) {
    direct.forEach((v) => variants.add(v))
    return Array.from(variants)
  }

  // 부분 입력(미완성 단어, 예: "아이", "갤럭", "애플워")일 때만 사전 키 prefix 확장
  if (token.length >= 2) {
    for (const [key, groupSet] of TOKEN_SYNONYM_MAP.entries()) {
      if (key.startsWith(token)) {
        groupSet.forEach((s) => variants.add(s))
      }
    }
  }
  return Array.from(variants)
}

function scoreSingleToken(meta, token) {
  if (!token) return 1
  const isPureChoseong = /^[ㄱ-ㅎ]+$/.test(token)
  if (isPureChoseong) {
    if (meta.choseongTokens.some((c) => c.startsWith(token))) return 75
    if (meta.choseongJoined.includes(token)) return 45
    return 0
  }

  const compactTok = normalizeCompact(token)
  const variants = getQueryVariants(token)

  // 1글자 영숫자("i", "s", "g") 또는 1글자 한글("아", "갤", "맥"):
  // 모델명/단어/별칭의 시작(접두사) 일치에 최고 점수 부여, 스펙 내부 철자(예: Core i7) 오염 방지
  if (compactTok.length === 1) {
    if (meta.nameLower.startsWith(compactTok)) return 120
    if (meta.nameTokens.some((w) => w.startsWith(compactTok))) return 95
    if (meta.nameExpanded.some((w) => w.startsWith(compactTok))) return 85
    if (meta.primarySearchTokens.some((w) => w.startsWith(compactTok))) return 65
    return 0
  }

  let best = 0
  for (const v of variants) {
    const vc = normalizeCompact(v)
    if (!vc) continue

    if (meta.nameLower.startsWith(v) || meta.nameCompact.startsWith(vc)) {
      best = Math.max(best, 120)
    } else if (meta.nameTokens.some((w) => w.startsWith(v)) || meta.nameExpanded.some((w) => w.startsWith(v))) {
      best = Math.max(best, 95)
    } else if (meta.allTokens.some((w) => w.startsWith(v))) {
      best = Math.max(best, 75)
    } else if (meta.nameCompact.includes(vc)) {
      best = Math.max(best, 55)
    } else if (meta.hay.includes(v) || meta.hayCompact.includes(vc)) {
      best = Math.max(best, 30)
    }
  }
  return best
}

export function scoreSearchMatch(item, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase()
  if (!q) return 1

  const meta = item._searchMeta || buildProductSearchMeta(item)
  if (!item._searchMeta) item._searchMeta = meta

  const tokens = q.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return 1

  // 공백 없는 연속 입력 ("아이폰17", "갤S25")도 한 번에 매칭되도록 처리
  if (tokens.length === 1) {
    const score = scoreSingleToken(meta, tokens[0])
    if (score > 0) return score

    // 예: "아이폰17" -> prefix alias "아이폰"->"iphone" + 나머지 "17"
    const t = tokens[0]
    for (const [key, groupSet] of TOKEN_SYNONYM_MAP.entries()) {
      if (key.length >= 2 && t.length > key.length && t.startsWith(key)) {
        const rest = normalizeCompact(t.slice(key.length))
        const hasAliasMatch = Array.from(groupSet).some((g) => meta.hayCompact.includes(normalizeCompact(g)))
        if (hasAliasMatch && rest && meta.hayCompact.includes(rest)) {
          return 95
        }
      }
    }
    return 0
  }

  let total = 0
  for (const tok of tokens) {
    const sc = scoreSingleToken(meta, tok)
    if (sc === 0) return 0
    total += sc
  }
  return Math.round(total / tokens.length)
}
