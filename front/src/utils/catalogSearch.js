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

const SORTED_ALIAS_KEYS = Array.from(TOKEN_SYNONYM_MAP.keys())
  .filter((k) => k.length >= 2)
  .sort((a, b) => b.length - a.length)

export function buildProductSearchMeta(item) {
  const rawName = String(item?.name || '')
  const rawBrand = String(item?.brand?.name || '')
  const rawSeries = String(item?.series || '')
  const rawCat = String(item?.category?.name || '')
  const rawModelNo = String(item?.baseModelNumber || '')
  const rawSpecs = String(item?.keySpecText || '')

  const nameTokens = tokenize(rawName)
  const seriesTokens = tokenize(rawSeries)
  const identityTokens = Array.from(new Set([...nameTokens, ...seriesTokens]))
  const nameExpanded = collectKoreanAndEnglishTerms(identityTokens)

  const brandCatText = `${rawBrand} ${rawCat}`.trim()
  const primaryText = `${rawName} ${brandCatText} ${rawSeries}`.trim()
  const primaryTokens = tokenize(primaryText)
  const expandedAliases = collectKoreanAndEnglishTerms(primaryTokens)
  const primarySearchTokens = Array.from(new Set([...primaryTokens, ...expandedAliases]))

  const modelNoTokens = tokenize(rawModelNo)
  const specTokens = tokenize(rawSpecs)
  const allTokens = Array.from(new Set([...primarySearchTokens, ...modelNoTokens, ...specTokens]))

  const nameCompact = normalizeCompact(rawName)
  const brandCompact = normalizeCompact(`${rawBrand} ${expandedAliases.join(' ')}`)
  const primaryCompact = normalizeCompact(`${primaryText} ${expandedAliases.join(' ')}`)

  const choseongTokens = primarySearchTokens
    .map((t) => extractChoseong(t))
    .filter((c) => c.length > 0)
  const choseongJoined = normalizeCompact(choseongTokens.join(' '))

  return {
    nameLower: rawName.toLowerCase(),
    nameCompact,
    brandCompact,
    primaryCompact,
    nameTokens,
    identityTokens,
    nameExpanded,
    primarySearchTokens,
    modelNoTokens,
    specTokens,
    allTokens,
    releaseYear: item?.releaseYear ? String(item.releaseYear) : '',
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

function hasExactNumberInWord(word, num) {
  const re = new RegExp(`(^|[^0-9])${num}([^0-9]|$)`)
  return re.test(word)
}

function includesWithDigitBoundary(haystack, needle) {
  if (!needle) return false
  let idx = haystack.indexOf(needle)
  const startsWithDigit = /^\d/.test(needle)
  const endsWithDigit = /\d$/.test(needle)
  while (idx !== -1) {
    const prevChar = idx > 0 ? haystack[idx - 1] : ''
    const nextChar = idx + needle.length < haystack.length ? haystack[idx + needle.length] : ''
    const prevOk = !startsWithDigit || !/\d/.test(prevChar)
    const nextOk = !endsWithDigit || !/\d/.test(nextChar)
    if (prevOk && nextOk) return true
    idx = haystack.indexOf(needle, idx + 1)
  }
  return false
}

function splitCompoundToken(rawTok) {
  const tok = String(rawTok || '').trim().toLowerCase()
  if (!tok) return []
  if (/^[ㄱ-ㅎ]+$/.test(tok) || TOKEN_SYNONYM_MAP.has(tok) || /^\d+$/.test(tok)) {
    return [tok]
  }

  // "갤s25", "갤탭s11" 등 1글자 별칭("갤") + 영숫자 결합 분리
  if (tok.startsWith('갤') && tok.length >= 2 && /[a-z0-9]/.test(tok[1])) {
    return ['갤', ...splitCompoundToken(tok.slice(1))]
  }

  // 알려진 별칭 접두사 분리 ("아이폰17프로" -> ["아이폰", "17", "프로"], "iphone17" -> ["iphone", "17"])
  for (const key of SORTED_ALIAS_KEYS) {
    if (tok.length > key.length && tok.startsWith(key)) {
      const rest = tok.slice(key.length)
      // 영문 단어 중간 오분리 방지 (예: "tablet"이 "tab"+"let"으로 쪼개지지 않도록)
      const isBothAsciiLetters = /^[a-z]+$/.test(key) && /^[a-z]/.test(rest) && !TOKEN_SYNONYM_MAP.has(rest)
      if (!isBothAsciiLetters) {
        return [key, ...splitCompoundToken(rest)]
      }
    }
  }

  // 한글-영숫자 / 숫자-한글 경계 분리 ("17프로" -> ["17", "프로"], "에어팟4" -> ["에어팟", "4"])
  const boundaryParts = tok
    .replace(/([가-힣])([a-z0-9])/g, '$1 $2')
    .replace(/([a-z0-9])([가-힣])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean)

  if (boundaryParts.length > 1) {
    return boundaryParts.flatMap((p) => splitCompoundToken(p))
  }

  // 알려진 별칭 접미사 분리 ("s25ultra" -> ["s25", "ultra"], "17pro" -> ["17", "pro"])
  for (const key of SORTED_ALIAS_KEYS) {
    if (tok.length > key.length && tok.endsWith(key)) {
      const head = tok.slice(0, tok.length - key.length)
      if (/\d$/.test(head) || TOKEN_SYNONYM_MAP.has(head)) {
        return [...splitCompoundToken(head), key]
      }
    }
  }

  return [tok]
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

  // 순수 숫자 토큰 ("17", "25", "4", "14", "2025"):
  // 스펙 텍스트(무게 170g, 배터리 4170mAh, A17 등)나 모델번호 오매칭을 차단하고
  // 모델명·시리즈 토큰의 독립 숫자 경계에서만 매칭
  if (/^\d+$/.test(compactTok)) {
    if (meta.identityTokens.some((w) => w === compactTok)) return 115
    if (meta.identityTokens.some((w) => hasExactNumberInWord(w, compactTok))) return 100
    if (compactTok.length === 4 && meta.releaseYear === compactTok) return 70
    // 1자리 숫자 입력 중("아이폰 1" -> "아이폰 17" 타이핑 과정)만 모델명 숫자 prefix 허용
    if (compactTok.length === 1 && meta.identityTokens.some((w) => w.startsWith(compactTok))) return 45
    return 0
  }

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
    const endsWithDigit = /\d$/.test(v)

    if (
      meta.nameLower.startsWith(v) ||
      (meta.nameCompact.startsWith(vc) && (!endsWithDigit || !/^\d/.test(meta.nameCompact.slice(vc.length))))
    ) {
      best = Math.max(best, 120)
    } else if (
      meta.identityTokens.some((w) => w === v) ||
      meta.nameExpanded.some((w) => w === v)
    ) {
      best = Math.max(best, 110)
    } else if (
      meta.identityTokens.some((w) => w.startsWith(v) && (!endsWithDigit || !/^\d/.test(w.slice(v.length)))) ||
      meta.nameExpanded.some((w) => w.startsWith(v) && (!endsWithDigit || !/^\d/.test(w.slice(v.length))))
    ) {
      best = Math.max(best, 95)
    } else if (
      meta.primarySearchTokens.some((w) => w.startsWith(v) && (!endsWithDigit || !/^\d/.test(w.slice(v.length))))
    ) {
      best = Math.max(best, 80)
    } else if (vc.length >= 2 && includesWithDigitBoundary(meta.nameCompact, vc)) {
      best = Math.max(best, 60)
    } else if (
      meta.specTokens.some((w) => w === v || (v.length >= 2 && w.startsWith(v) && (!endsWithDigit || !/^\d/.test(w.slice(v.length)))))
    ) {
      best = Math.max(best, 45)
    } else if (v.length >= 3 && meta.modelNoTokens.some((w) => w.includes(v))) {
      best = Math.max(best, 40)
    }
  }
  return best
}

export function scoreSearchMatch(item, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase()
  if (!q) return 1

  const meta = item._searchMeta || buildProductSearchMeta(item)
  if (!item._searchMeta) item._searchMeta = meta

  const rawTokens = q.split(/[\s\-_./()·]+/).filter(Boolean)
  if (rawTokens.length === 0) return 1

  // 공백 없는 연속 입력("아이폰17", "iphone17", "아이폰17프로", "갤럭시s25울트라", "버즈3")을
  // 의미 단위 토큰으로 분리해 공백 입력과 동일하게 엄격 매칭
  const tokens = rawTokens.flatMap((t) => splitCompoundToken(t))
  if (tokens.length === 0) return 1

  let total = 0
  for (const tok of tokens) {
    const sc = scoreSingleToken(meta, tok)
    if (sc === 0) return 0
    total += sc
  }
  return Math.round(total / tokens.length)
}
