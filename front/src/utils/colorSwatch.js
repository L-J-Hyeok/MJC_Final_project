export function normalizeColorKey(color) {
  return String(color || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
}

const COLOR_SWATCH_TABLE = [
  [/버건디|burgundy|와인/, '#5c2432'],
  [/글래시어|아이스블루|아이스 블루|스카이블루|스카이 블루|glacier|iceblue|skyblue|미스트블루/, '#b8cde0'],
  [/울트라마린|코발트|네이비|navy|블루베리|blueberry/, '#2a4b8d'],
  [/블루티타늄|블루 블랙|블루블랙/, '#2f455c'],
  [/블루|blue|틸|teal/, '#4f7ea8'],
  [/제트블랙|스페이스블랙|오닉스블랙|크래프티드블랙|팬텀블랙|티타늄제트블랙|jetblack|spaceblack|onyx/, '#18181b'],
  [/티타늄블랙|어썸블랙|블랙|black|차콜|charcoal/, '#27272a'],
  [/그라파이트|스페이스그레이|스페이스 그레이|graphite|spacegray/, '#52525b'],
  [/티타늄그레이|마블그레이|문스톤그레이|그레이|gray|grey|어썸그레이/, '#8e9299'],
  [/플래티넘실버|실버쉐도우|티타늄실버|실버|silver/, '#d1d5db'],
  [/스타화이트|클라우드화이트|어썸화이트|화이트티타늄|화이트|white/, '#f4f4f5'],
  [/스타라이트|크림|cream|베이지|beige|starlight|샌드/, '#ede6d6'],
  [/내추럴티타늄|natural/, '#a59e92'],
  [/데저트티타늄|라이트골드|핑크골드|로즈골드|gold/, '#d9c2ae'],
  [/코랄|coral|레드|red/, '#d9534f'],
  [/소프트핑크|핑크|pink/, '#e8b4bc'],
  [/바이올렛|라벤더|라일락|퍼플|violet|lavender|purple/, '#9e8dc7'],
  [/세이지|피스타치오|민트|그린|green|mint|sage/, '#8ab89f'],
  [/앰버옐로우|옐로|옐로우|yellow/, '#e8cf68'],
  [/나이트스카이|미드나이트|midnight|nightsky/, '#232b3a']
]

export function getColorSwatchHex(colorName) {
  const key = normalizeColorKey(colorName)
  if (!key) return '#a1a1aa'
  for (const [pattern, hex] of COLOR_SWATCH_TABLE) {
    if (pattern.test(key)) return hex
  }
  return '#a1a1aa'
}
