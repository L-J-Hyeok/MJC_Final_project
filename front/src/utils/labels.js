export const OS_LABELS = Object.freeze({
  ios: 'iOS',
  ipados: 'iPadOS',
  macos: 'macOS',
  android: 'Android',
  windows: 'Windows',
  watchos: 'watchOS',
  wearos: 'Wear OS',
  chromeos: 'ChromeOS',
  linux: 'Linux',
})

export const CONNECTIVITY_LABELS = Object.freeze({
  wifi: 'Wi-Fi',
  'wi-fi': 'Wi-Fi',
  cellular: '셀룰러',
  'wifi+cellular': 'Wi-Fi + 셀룰러',
  bluetooth: 'Bluetooth',
  gps: 'GPS',
  lte: 'LTE',
  '5g': '5G',
  wired: '유선',
  wireless: '무선',
  'usb-c': 'USB-C',
  nfc: 'NFC',
})

export const PORT_LABELS = Object.freeze({
  thunderbolt: '썬더볼트',
  thunderbolt4: '썬더볼트 4',
  'usb-c': 'USB-C',
  usbc: 'USB-C',
  'usb-a': 'USB-A',
  usba: 'USB-A',
  hdmi: 'HDMI',
  sd: 'SD 카드',
  'sd-card': 'SD 카드',
  audio_jack: '3.5mm 이어폰 단자',
  '3.5mm': '3.5mm 이어폰 단자',
})

export const PRIORITY_LABELS = Object.freeze({
  battery: '배터리',
  camera: '카메라',
  portability: '휴대성',
  performance: '성능',
  display: '화면',
  price: '가격 · 가성비',
  value: '가격 · 가성비',
  weight: '무게 · 휴대성',
  storage: '저장 용량',
  ram: '메모리(RAM)',
  sound: '음질',
  anc: '노이즈 캔슬링',
  durability: '내구성 · 방수',
  gaming: '게임 성능',
  health: '건강 · 피트니스',
  connectivity: '연결성',
})

export function formatOsLabel(value, fallback = '정보 없음') {
  const raw = String(value || '').trim()
  if (!raw) return fallback
  const key = raw.toLowerCase().replace(/\s+/g, '')
  return OS_LABELS[key] || raw
}

export function formatConnectivityLabel(value, fallback = '정보 없음') {
  const raw = String(value || '').trim()
  if (!raw) return fallback
  const parts = raw
    .split(/[,/|]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length) return fallback
  return parts
    .map((part) => CONNECTIVITY_LABELS[part.toLowerCase()] || part)
    .join(' · ')
}

export function formatPortLabel(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  const key = raw.toLowerCase().replace(/\s+/g, '')
  return PORT_LABELS[key] || PORT_LABELS[raw.toLowerCase()] || raw
}

export function formatPriorityLabel(key) {
  const raw = String(key || '').trim()
  if (!raw) return ''
  return PRIORITY_LABELS[raw.toLowerCase()] || raw
}

export function formatStorageCapacity(gb) {
  const num = Number(gb)
  if (!Number.isFinite(num) || num <= 0) return ''
  if (num >= 1024) {
    const tb = num / 1024
    return Number.isInteger(tb) ? `${tb}TB` : `${tb.toFixed(1)}TB`
  }
  return `${num}GB`
}
