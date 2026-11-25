import { skuDimensions, skuValue, chooseSku } from './catalogComparison'

const labels = {storage_gb:'저장 용량',ram_gb:'메모리',color:'색상',connectivity:'연결 방식',cpu:'프로세서',gpu:'그래픽',storage_type:'저장 장치',display:'디스플레이',case_size_mm:'케이스 크기',case_material:'케이스 소재',band:'밴드',audio_configuration:'오디오 구성'}
export function detailOptionGroups(category, skus) {
  const groups = category === 'smartphone'
    ? ['storage_gb','color'].map(key => ({key,values:[...new Set(skus.map(sku => skuValue(sku,key)))].filter(value => value != null && value !== '')}))
    : skuDimensions(category,skus)
  return groups.filter(group => group.values.length).map(group => ({...group,label:labels[group.key] || group.key}))
}
export function optionText(key,value) {
  return String(value) + (['storage_gb','ram_gb'].includes(key) ? 'GB' : key === 'case_size_mm' ? 'mm' : '')
}
export function matchingDetailSkus(skus, pending) {
  return skus.filter(sku => Object.entries(pending).every(([key,value]) => skuValue(sku,key) === value))
}
export function planDetailOption(skus,groups,current,pending,key,value) {
  if (!groups.some(group => group.key === key && group.values.includes(value))) return null
  if (current) {
    const result=chooseSku(skus,groups,current,key,value,()=>false)
    if (!result) return null
    return {sku:result.sku,pending:{},notice:result.changed.length
      ? `${result.changed.map(changed => labels[changed] || changed).join('·')}도 함께 변경했습니다. 선택한 실제 구성을 확인해 주세요.` : ''}
  }
  const next={...pending,[key]:value},matches=matchingDetailSkus(skus,next)
  if (!matches.length) return null
  return {sku:matches.length === 1 ? matches[0] : null,pending:next,notice:matches.length>1 ? '나머지 옵션이나 아래의 실제 구성을 선택해 주세요.' : ''}
}
