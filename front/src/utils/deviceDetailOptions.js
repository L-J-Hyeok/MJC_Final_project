import { formatStorage } from './storageCapacity.js'
import { skuDimensions, skuValue, chooseSku } from './catalogComparison'
import { formatChipSpec } from './deviceDetail'

const labels = {storage_gb:'저장 용량',ram_gb:'메모리',color:'색상',connectivity:'연결 방식',cpu:'프로세서',gpu:'그래픽',storage_type:'저장 장치',display:'디스플레이',case_size_mm:'케이스 크기',case_material:'케이스 소재',band:'밴드',audio_configuration:'오디오 구성'}
const connectivityLabels = new Map([
  ['wifi', 'Wi-Fi'], ['wi-fi', 'Wi-Fi'], ['gps', 'GPS'],
  ['bluetooth', 'Bluetooth'], ['bt', 'Bluetooth'], ['lte', 'LTE'], ['5g', '5G'],
])
const storageTypeLabels = new Map([['ssd', 'SSD'], ['hdd', 'HDD']])
export function detailOptionGroups(category, skus) {
  const groups = category === 'smartphone'
    ? ['storage_gb','color'].map(key => ({key,values:[...new Set(skus.map(sku => skuValue(sku,key)))].filter(value => value != null && value !== '')}))
    : skuDimensions(category,skus)
  return groups.filter(group => group.values.length).map(group => ({...group,label:labels[group.key] || group.key}))
}
export function optionText(key, value) {
  const text = String(value)
  switch (key) {
    case 'connectivity':
      return connectivityLabels.get(text.trim().toLowerCase()) ?? text
    case 'storage_type':
      return storageTypeLabels.get(text.trim().toLowerCase()) ?? text
    case 'storage_gb': {
      const withUnit = text.trim().match(/^(\d+(?:\.\d+)?)\s*(GB|TB)$/i)
      if (withUnit) return `${withUnit[1]}${withUnit[2].toUpperCase()}`
      return typeof value !== 'string' || Number.isFinite(Number(text)) ? formatStorage(value) : text
    }
    case 'ram_gb':
    case 'case_size_mm': {
      const unit = key === 'ram_gb' ? 'GB' : 'mm'
      const pattern = key === 'ram_gb' ? /^(\d+(?:\.\d+)?)(?:\s*GB)?$/i : /^(\d+(?:\.\d+)?)(?:\s*mm)?$/i
      const match = text.trim().match(pattern)
      return match ? `${match[1]}${unit}` : text
    }
    case 'display':
      return text.replace(/\b(\d{3,5})\s*[xX×]\s*(\d{3,5})\b/g, '$1 × $2')
    case 'cpu':
    case 'gpu':
      return formatChipSpec(key, text)
    default:
      return text
  }
}
// Keep the same column tracks through the last row; never redistribute leftovers.
export function detailOptionLayout(groups) {
  const layout = groups.map(group => ({...group,wide:group.values.some(value=>optionText(group.key,value).length>32)}))
  const regular = layout.filter(group=>!group.wide)
  // Longer processor/graphics/display names need more room than short option chips.
  const needsRoom = regular.some(group=>group.values.some(value=>optionText(group.key,value).length>22))
  const columns = !needsRoom && (regular.length===3 || regular.length>4) ? 3 : 2
  return layout.map(group=>({...group,
    desktopSpan:group.wide || groups.length===1 ? 6 : 6/columns,
    mobileSpan:group.wide || groups.length===1 ? 6 : 3,
  }))
}
// Estimate text at the existing 14px size; CJK glyphs need more room than Latin.
function optionWidth(group) {
  return Math.max(0,...group.values.map(value=>[...optionText(group.key,value)].reduce(
    (width,char)=>width+(/\s/u.test(char)?4.5:char.codePointAt(0)>255?14:7.8),
    28+(group.key==='color'?19:0),
  )))
}
export function colorOptionLayout(values, width) {
  const gap = 8
  const widths = values.map(value => optionWidth({ key:'color', values:[value] }) + 8)
  for (let limit = widths.length; limit > 1; limit--) {
    const rows = Math.ceil(widths.length / limit)
    const columns = Math.ceil(widths.length / rows)
    const tracks = Array(columns).fill(0)
    const starts = []
    let index = 0
    for (let row = 0; row < rows; row++) {
      if (row > 0) starts.push(index)
      const count = Math.floor(widths.length / rows) + (row < widths.length % rows ? 1 : 0)
      for (let column = 0; column < count; column++) {
        tracks[column] = Math.max(tracks[column], widths[index++])
      }
    }
    if (tracks.reduce((total, track) => total + track, 0) + gap * (columns - 1) <= width) {
      return { columns, starts }
    }
  }
  return { columns:1, starts:[] }
}
function optionRows(groups,columns) {
  let rows=0,used=0
  for(const group of groups){
    if(used+group.span>columns){rows++;used=0}
    used+=group.span
    if(used===columns){rows++;used=0}
  }
  return rows+(used>0?1:0)
}
export function responsiveDetailOptionLayout(groups,width=480,{maxColumns=4}={}) {
  const available=Number.isFinite(width)&&width>0?width:480
  const capacity=available<=300?1:Math.max(1,Math.min(maxColumns,Math.floor((available+16)/140)))
  // Small sets stay relaxed; larger sets share fixed tracks, including the last row.
  const columns=Math.max(1,Math.min(groups.length,capacity,groups.length===4?2:capacity))
  const layout=groups.map(group=>({...group,span:1}))
  const cellWidth=(available-16*(columns-1))/columns
  const rowLimit=available>=460?Math.max(3,Math.ceil(groups.length/columns)):Infinity
  const longestFirst=layout.map((group,index)=>({index,width:optionWidth(group)})).sort((a,b)=>b.width-a.width)
  for(const item of longestFirst){
    if(columns<2 || item.width<=cellWidth*2.1)continue
    layout[item.index].span=2
    if(optionRows(layout,columns)>rowLimit)layout[item.index].span=1
  }
  return {columns,groups:layout,rows:optionRows(layout,columns)}
}
export function matchingDetailSkus(skus, pending) {
  return skus.filter(sku => Object.entries(pending).every(([key,value]) => skuValue(sku,key) === value))
}
function detailOptionField(group, sku) {
  const value = skuValue(sku, group.key)
  return { key:group.key, label:group.label, text:value == null ? '정보 없음' : optionText(group.key, value) }
}

export function detailConfigurationChoices(groups,skus) {
  const different=groups.filter(group=>new Set(skus.map(sku=>JSON.stringify(skuValue(sku,group.key) ?? null))).size>1)
  const choices=skus.map(sku=>({id:sku.sku_id,fields:different.map(group=>detailOptionField(group, sku)),code:sku.sku_code || sku.manufacturer_part_number || ''}))
  const signature=choice=>JSON.stringify(choice.fields.map(field=>[field.key,field.text]))
  return choices.map(choice=>{
    const peers=choices.filter(other=>signature(other)===signature(choice))
    const identifier=peers.length>1
      ? choice.code && peers.filter(other=>other.code===choice.code).length===1
        ? choice.code : [choice.code,`등록 옵션 #${choice.id}`].filter(Boolean).join(' · ')
      : ''
    return {id:choice.id,fields:choice.fields,identifier,
      description:[...choice.fields.map(field=>`${field.label} ${field.text}`),identifier].filter(Boolean).join(' · ') || '선택한 옵션과 일치하는 구성'}
  })
}

export function detailExactConfigurationChoices(groups, skus) {
  if (skus.length < 2) return []

  const choices = detailConfigurationChoices(groups, skus)
  if (choices.some(choice => choice.identifier)) return choices

  // A missing value has no chip. The other available values must identify the SKU on their own.
  const needsExactChoice = skus.some(sku => {
    const available = groups.flatMap(({key, values}) => {
      const value = skuValue(sku, key)
      return values.includes(value) ? [[key, value]] : []
    })
    return matchingDetailSkus(skus, Object.fromEntries(available)).length !== 1
  })
  return needsExactChoice ? choices : []
}

export function detailConfigurationCards(groups, skus) {
  if (skus.length < 2) return null
  const coupled = skus.some(current => groups.some(group => group.values.some(value =>
    value !== skuValue(current, group.key) && chooseSku(skus, groups, current, group.key, value, () => false)?.changed.length > 0,
  )))
  if (!coupled) return null

  const sharedGroups = groups.filter(({key}) => {
    const first = skuValue(skus[0], key)
    return first != null && first !== '' && skus.every(sku => skuValue(sku, key) === first)
  })
  return {
    shared: sharedGroups.map(group => detailOptionField(group, skus[0])),
    choices: detailConfigurationChoices(groups, skus),
  }
}

export function planDetailOption(skus,groups,current,pending,key,value) {
  if (!groups.some(group => group.key === key && group.values.includes(value))) return null
  if (current) {
    if (skuValue(current, key) === value) return {sku:current,pending:{},notice:''}
    const result=chooseSku(skus,groups,current,key,value,()=>false)
    if (!result) return null
    return {sku:result.sku,pending:{},notice:result.changed.length
      ? `${result.changed.map(changed => labels[changed] || changed).join('·')}도 함께 변경했습니다. 선택한 실제 구성을 확인해 주세요.` : ''}
  }
  const next={...pending,[key]:value},matches=matchingDetailSkus(skus,next)
  if (!matches.length) return null
  return {sku:matches.length === 1 ? matches[0] : null,pending:next,notice:matches.length>1 ? '나머지 옵션을 선택해 주세요.' : ''}
}
