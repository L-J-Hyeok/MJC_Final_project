const variantLabels = {
  wifi: 'Wi-Fi',
  cellular_lte: 'LTE',
  cellular_5g: '5G',
  clamshell: '일반형',
  convertible: '2-in-1'
}

const osLabels = { ipados: 'iPadOS', android: 'Android', macos: 'macOS', windows: 'Windows' }

export function catalogVariantLabel(product) {
  return variantLabels[product.variant_type] || ''
}

export function catalogOsLabel(product) {
  return osLabels[product.os] || product.os || ''
}

function storageLabel(gb) {
  if (!gb) return ''
  return gb % 1024 === 0 ? `${gb / 1024}TB` : `${gb}GB`
}

export function catalogOptionLabel(product) {
  return [
    catalogVariantLabel(product),
    storageLabel(product.storage_gb),
    product.category === 'laptop' && product.ram_gb ? `RAM ${product.ram_gb}GB` : '',
    product.color
  ].filter(Boolean).join(' · ')
}

export function matchesCatalogOption(product, query) {
  const modelAlias = product.model_name
    .replace(/galaxy tab/ig, '갤럭시 탭')
    .replace(/galaxy book/ig, '갤럭시 북')
    .replace(/macbook air/ig, '맥북 에어')
    .replace(/ipad air/ig, '아이패드 에어')
    .replace(/pro/ig, '프로')
  const brandAlias = { samsung: '삼성전자', apple: '애플' }[product.brand]
  const typeAlias = { wifi: '와이파이', cellular_5g: '셀룰러', cellular_lte: '셀룰러', convertible: '투인원' }[product.variant_type]
  const fields = [product.brand, brandAlias, product.model_name, modelAlias, product.domestic_model_number,
    product.retail_sku, product.chipset, catalogOsLabel(product), typeAlias, catalogOptionLabel(product),
    product.storage_gb ? `${product.storage_gb}GB` : '', product.ram_gb ? `${product.ram_gb}GB` : '']
  const keywords = fields.filter(Boolean).join(' ').normalize('NFKC').toLowerCase()
  return query.normalize('NFKC').trim().toLowerCase().split(/\s+/).every(term => keywords.includes(term))
}
