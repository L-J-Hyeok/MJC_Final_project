import { formatStorage } from './storageCapacity.js'
export const deviceCategories = {
  smartphone: '스마트폰', tablet: '태블릿', laptop: '노트북',
  smartwatch: '스마트워치', earbuds: '이어폰', speaker: '스피커',
}

const fields = {
  chipset: ['칩셋'], cpu: ['프로세서'], gpu: ['그래픽'], os: ['운영체제'],
  screen_inches: ['화면 크기', '인치'], display: ['디스플레이'], refresh_hz: ['주사율', 'Hz'],
  storage_gb: ['저장 용량'], ram_gb: ['메모리', 'GB'], storage_type: ['저장 장치'],
  battery_mah: ['배터리 용량', 'mAh'], battery_wh: ['배터리 에너지', 'Wh'],
  weight_g: ['무게', 'g'], supports_5g: ['5G'], wireless_charging: ['무선 충전'],
  main_camera_mp: ['메인 카메라', 'MP'], ultrawide_camera_mp: ['초광각 카메라', 'MP'],
  front_camera_mp: ['전면 카메라', 'MP'], telephoto_cameras: ['망원 카메라'], ois: ['광학 손떨림 보정'],
  connectivity: ['연결 방식'], pen_supported: ['펜 지원'], keyboard_supported: ['키보드 지원'],
  ports: ['포트'], compatible_os: ['호환 운영체제'], sensors: ['센서'], gps: ['GPS'],
  case_size_mm: ['케이스 크기', 'mm'], case_material: ['케이스 소재'], band: ['밴드'],
  water_resistance: ['방수·방진'], anc: ['노이즈 캔슬링'], driver: ['드라이버'], codecs: ['코덱'],
  latency_ms: ['오디오 지연', 'ms'], battery_hours: ['배터리 사용 시간', '시간'],
  battery_condition: ['배터리 측정 조건'], bluetooth_version: ['블루투스'],
  power_w: ['출력', 'W'], audio_configuration: ['오디오 구성'], audio_formats: ['오디오 포맷'],
  power_supply: ['전원 방식'], dimensions_mm: ['크기', 'mm'], color: ['색상'],
}
const categoryFields = {
  smartphone: ['chipset','screen_inches','storage_gb','ram_gb','os','refresh_hz','battery_mah','weight_g','supports_5g','wireless_charging','main_camera_mp','ultrawide_camera_mp','telephoto_cameras','front_camera_mp','ois','color'],
  tablet: ['chipset','screen_inches','storage_gb','ram_gb','display','connectivity','pen_supported','keyboard_supported','battery_wh','battery_mah','weight_g','color'],
  laptop: ['cpu','gpu','ram_gb','storage_gb','storage_type','display','screen_inches','refresh_hz','battery_wh','os','ports','weight_g','color'],
  smartwatch: ['compatible_os','case_size_mm','sensors','gps','screen_inches','display','battery_mah','water_resistance','connectivity','case_material','band','weight_g','color'],
  earbuds: ['anc','driver','codecs','battery_hours','battery_condition','latency_ms','wireless_charging','water_resistance','connectivity','bluetooth_version','weight_g','color'],
  speaker: ['power_w','connectivity','audio_configuration','power_supply','audio_formats','battery_hours','battery_condition','water_resistance','bluetooth_version','dimensions_mm','weight_g','color'],
}

export function validDeviceId(value) {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n
}

export function detailSelection(params, query = {}) {
  const { category, modelId } = params
  const key = category === 'smartphone' ? 'variant' : 'sku'
  if (!Object.hasOwn(deviceCategories, category) || !validDeviceId(modelId) ||
      (query[key] !== undefined && !validDeviceId(query[key])) ||
      query[category === 'smartphone' ? 'sku' : 'variant'] !== undefined) {
    throw Object.assign(new Error('Invalid device selection'), { code: 'INVALID_DEVICE' })
  }
  return { category, modelId, skuId: query[key] || null }
}

export async function loadDeviceDetail(api, selection, signal) {
  const { category, modelId, skuId } = selection
  const { data: model } = await api.model(category, modelId, signal)
  if (!model || String(model.model_id) !== modelId || model.category !== category) throw Object.assign(new Error('Unavailable model'), { status: 404 })
  const skus = await api.skus(category, modelId, signal)
  if (!Array.isArray(skus) || skus.some(row => String(row.model_id) !== modelId)) throw new Error('Invalid catalog response')
  const sku = skuId ? skus.find(row => String(row.sku_id) === skuId) : skus.length === 1 ? skus[0] : null
  if (skuId && !sku) throw Object.assign(new Error('Unavailable option'), { status: 404 })
  return { model, skus, sku }
}

export function detailCompareRoute(category, model, sku) {
  return { path: '/compare', query: category === 'smartphone'
    ? { category, variants: String(sku.sku_id) }
    : { category, model_id: String(model.model_id), sku_id: String(sku.sku_id) } }
}

export function safeDeviceLink(value, image = false) {
  if (typeof value !== 'string') return null
  if (image && /^\/images\/[a-zA-Z0-9_./% -]+$/.test(value) && !value.split('/').includes('..')) return value
  try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null } catch { return null }
}

const DETAIL_OS_LABELS = { ios: 'iOS', ipados: 'iPadOS', macos: 'macOS', android: 'Android', windows: 'Windows', watchos: 'watchOS', wearos: 'Wear OS', chromeos: 'ChromeOS', linux: 'Linux' }
const DETAIL_CONN_LABELS = { wifi: 'Wi-Fi', 'wi-fi': 'Wi-Fi', cellular: '셀룰러', 'wifi+cellular': 'Wi-Fi + 셀룰러', bluetooth: 'Bluetooth', gps: 'GPS', lte: 'LTE', '5g': '5G', wired: '유선', wireless: '무선', 'usb-c': 'USB-C', nfc: 'NFC' }
function formatOsLabel(v) { const raw = String(v || '').trim(); return raw ? (DETAIL_OS_LABELS[raw.toLowerCase().replace(/\s+/g, '')] || raw) : '' }
function formatConnectivityLabel(v) { const raw = String(v || '').trim(); return raw ? raw.split(/[,/|]+/).map(p => DETAIL_CONN_LABELS[p.trim().toLowerCase()] || p.trim()).filter(Boolean).join(' · ') : '' }

function formatTelephoto(value) {
  if (!value) return ''
  if (Array.isArray(value)) return value.map(formatTelephoto).filter(Boolean).join(' · ')
  if (typeof value === 'object') {
    const mp = value.mp != null ? `${value.mp}MP` : ''
    const zoom = value.optical_zoom_x != null ? `(${value.optical_zoom_x}배 광학 줌)` : ''
    return [mp, zoom].filter(Boolean).join(' ')
  }
  return String(value)
}

function display(value) {
  if (typeof value === 'boolean') return value ? '지원' : '미지원'
  if (Array.isArray(value)) return value.map(display).filter(Boolean).join(', ')
  if (value && typeof value === 'object') return Object.entries(value).map(([key,v]) => `${key}: ${display(v)}`).join(' · ')
  return value == null ? '' : String(value)
}

export function formatChipSpec(key, value) {
  if (typeof value !== 'string') return value
  if (key === 'cpu') return value.replace(/^(Apple M\d+(?: (?:Pro|Max|Ultra))?) \((\d+코어 CPU) \/ \d+코어 GPU\)$/, '$1 $2')
  if (key === 'gpu') return value.replace(/\b(\d+)-core(?=\s+GPU\b)/gi, '$1코어')
  return value
}

export function deviceSpecRows(category, model, sku) {
  const specs = model.specifications || {}, details = specs.details || {}, options = sku?.options || {}
  return (categoryFields[category] || []).flatMap(key => {
    const value = sku?.[key] ?? options[key] ?? (key === 'weight_g' ? model.weight_g : undefined) ?? specs[key] ?? details[key]
    let text = ''
    if (key === 'telephoto_cameras') text = formatTelephoto(value)
    else if (key === 'os') text = formatOsLabel(value, '')
    else if (key === 'connectivity') text = formatConnectivityLabel(value, '')
    else text = formatChipSpec(key, display(value))
    if (!text) return []
    const [label, unit] = fields[key]
    const row = { key, label, text: key==='storage_gb' ? formatStorage(value) : text + (unit ? ` ${unit}` : '') }
    if ((key === 'sensors' || key === 'compatible_os') && Array.isArray(value)) row.items = value.map(display).filter(Boolean)
    return [row]
  })
}

export function skuLabel(sku) {
  return [sku.sku_code || sku.manufacturer_part_number, sku.storage_gb ? formatStorage(sku.storage_gb) : null,
    sku.ram_gb ? `메모리 ${sku.ram_gb}GB` : null, sku.connectivity ? formatConnectivityLabel(sku.connectivity, '') : null, sku.color,
    ...['cpu','gpu','case_size_mm','case_material','band'].map(key => formatChipSpec(key, sku.options?.[key]))].filter(v => v != null && v !== '').join(' · ')
}

export function detailPrice(sku) {
  const price = sku?.reference_price
  if (!price || price.currency !== 'KRW' || !/^[0-9]+$/.test(String(price.amount_minor)) || BigInt(price.amount_minor) <= 0n) return null
  return { ...price, text: BigInt(price.amount_minor).toLocaleString('ko-KR') + '원' }
}

// The same icon → value → caption hierarchy used in SpecComparison.
export function detailVisualSpecs(category, rows) {
  const layouts = {
    smartphone: [['screen_inches','mdi-cellphone','refresh_hz'],['chipset','mdi-cpu-64-bit','os'],['main_camera_mp','mdi-camera-outline','ultrawide_camera_mp'],['ram_gb','mdi-memory'],['storage_gb','mdi-sd'],['battery_mah','mdi-battery-high','wireless_charging'],['supports_5g','mdi-signal-5g','connectivity'],['weight_g','mdi-scale-balance']],
    tablet: [['screen_inches','mdi-tablet','display'],['chipset','mdi-cpu-64-bit'],['ram_gb','mdi-memory'],['storage_gb','mdi-sd'],['pen_supported','mdi-pen','keyboard_supported'],['battery_wh','mdi-battery-high','battery_mah'],['weight_g','mdi-scale-balance']],
    laptop: [['screen_inches','mdi-laptop','display'],['cpu','mdi-cpu-64-bit'],['gpu','mdi-expansion-card'],['ram_gb','mdi-memory'],['storage_gb','mdi-harddisk','storage_type'],['battery_wh','mdi-battery-high'],['weight_g','mdi-scale-balance']],
    smartwatch: [['case_size_mm','mdi-watch','display'],['compatible_os','mdi-cellphone-link'],['sensors','mdi-heart-pulse'],['gps','mdi-crosshairs-gps'],['battery_mah','mdi-battery-high'],['water_resistance','mdi-water'],['weight_g','mdi-scale-balance']],
    earbuds: [['anc','mdi-headphones'],['driver','mdi-speaker'],['codecs','mdi-music-note'],['battery_hours','mdi-battery-high','battery_condition'],['wireless_charging','mdi-battery-charging-wireless'],['water_resistance','mdi-water'],['weight_g','mdi-scale-balance']],
    speaker: [['power_w','mdi-speaker'],['audio_configuration','mdi-surround-sound'],['connectivity','mdi-bluetooth'],['power_supply','mdi-power-plug'],['battery_hours','mdi-battery-high','battery_condition'],['water_resistance','mdi-water'],['weight_g','mdi-scale-balance']],
  }
  const byKey=new Map(rows.map(row => [row.key,row]))
  return (layouts[category] || []).flatMap(([key,icon,secondary]) => {
    const row=byKey.get(key)
    if (!row) return []
    const extra=byKey.get(secondary)
    const value=key==='supports_5g' ? `5G ${row.text}` : ['anc','gps','wireless_charging','pen_supported'].includes(key) ? `${row.label} ${row.text}` : row.text
    const caption=[row.label,extra ? `${extra.label} ${extra.text}` : null].filter(Boolean).join(' · ')
    if (category === 'smartwatch') {
      if (key === 'sensors' && row.items?.length > 1) {
        return [{key,icon,value:row.label,detailList:row.items}]
      }
      if (key === 'compatible_os') {
        const [primary = value, ...other] = row.items ?? [value]
        const compatibility = primary.match(/^(.+?)\s+\(([^()]+)\)$/)
        const requirements = compatibility ? compatibility[2].split(',').map(text => text.trim()).filter(Boolean) : []
        const detailList = [...requirements, ...other]
        if (detailList.length) return [{key,icon,value:compatibility?.[1] ?? primary,caption,detailList}]
      }
    }
    const chip = category === 'tablet' && key === 'chipset' ? value.match(/^(.+?)\s+\(([^(),]+) CPU,\s*([^(),]+) GPU\)$/) : null
    if (chip) return [{key,icon,value:chip[1],caption,chipDetails:[{label:'CPU',text:chip[2]},{label:'GPU',text:chip[3]}]}]
    return [{key,icon,value,caption}]
  })
}

export function detailImageBounds({data, width, height}) {
  let left=width, top=height, right=-1, bottom=-1
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    if(data[(y*width+x)*4+3]===0)continue
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  if(right<left)return null
  const pad=Math.max(2,Math.ceil(Math.max(right-left+1,bottom-top+1)*.04))
  const x=Math.max(0,left-pad),y=Math.max(0,top-pad)
  return {x,y,width:Math.min(width,right+pad+1)-x,height:Math.min(height,bottom+pad+1)-y}
}

export function relatedDeviceNews(rows, category, modelId) {
  const timestamp=row=>Date.parse(row.source_published_on)||0
  return rows.filter(row=>Array.isArray(row.related_devices)&&row.related_devices.some(device=>
    device.category===category && String(device.model_id)===String(modelId)))
    .sort((a,b)=>timestamp(b)-timestamp(a)).slice(0,1)
}
