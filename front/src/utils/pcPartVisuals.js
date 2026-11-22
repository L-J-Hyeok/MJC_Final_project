/**
 * PC 8대 부품별 벡터 일러스트(SVG Data URI) 및 스펙 칩 / 선정 이유 생성 헬퍼
 * - 실제 image_url이 없을 때도 부품 형태와 브랜드 컬러를 직관적으로 식별할 수 있도록 제공합니다.
 */

const CATEGORY_META = {
  cpu: { label: 'CPU', accent: '#0077ff', bg: '#0f1c34' },
  gpu: { label: 'GPU', accent: '#76b900', bg: '#111e14' },
  motherboard: { label: 'M/B', accent: '#6366f1', bg: '#151833' },
  ram: { label: 'RAM', accent: '#06b6d4', bg: '#0c202a' },
  storage: { label: 'SSD', accent: '#f59e0b', bg: '#241b0c' },
  psu: { label: 'PSU', accent: '#ec4899', bg: '#251020' },
  cooler: { label: 'COOLER', accent: '#38bdf8', bg: '#0d2132' },
  case: { label: 'CASE', accent: '#a855f7', bg: '#1c122e' }
}

function resolveBrandAccent(category, part) {
  const text = `${part?.brand || ''} ${part?.model_name || ''}`.toLowerCase()
  if (text.includes('amd') || text.includes('ryzen') || text.includes('radeon')) return '#ef4444'
  if (text.includes('intel') || text.includes('core')) return '#0ea5e9'
  if (text.includes('geforce') || text.includes('nvidia') || text.includes('rtx')) return '#76b900'
  return (CATEGORY_META[category] || CATEGORY_META.cpu).accent
}

function shapePaths(category, accent) {
  if (category === 'cpu') {
    return `
      <rect x="26" y="26" width="68" height="68" rx="8" fill="#1e293b" stroke="${accent}" stroke-width="3"/>
      <rect x="38" y="38" width="44" height="44" rx="4" fill="#0f172a" stroke="${accent}" stroke-opacity="0.6" stroke-width="1.5"/>
      <path d="M36 20v6M48 20v6M60 20v6M72 20v6M84 20v6M36 94v6M48 94v6M60 94v6M72 94v6M84 94v6M20 36h6M20 48h6M20 60h6M20 72h6M20 84h6M94 36h6M94 48h6M94 60h6M94 72h6M94 84h6" stroke="${accent}" stroke-width="2" stroke-linecap="round"/>
      <circle cx="44" cy="44" r="2.5" fill="${accent}"/>
    `
  }
  if (category === 'gpu') {
    return `
      <rect x="16" y="34" width="88" height="50" rx="8" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <circle cx="42" cy="59" r="14" fill="#0f172a" stroke="${accent}" stroke-width="2"/>
      <circle cx="78" cy="59" r="14" fill="#0f172a" stroke="${accent}" stroke-width="2"/>
      <circle cx="42" cy="59" r="4" fill="${accent}"/>
      <circle cx="78" cy="59" r="4" fill="${accent}"/>
      <rect x="26" y="84" width="38" height="5" rx="1.5" fill="${accent}" fill-opacity="0.8"/>
    `
  }
  if (category === 'motherboard') {
    return `
      <rect x="22" y="18" width="76" height="84" rx="7" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <rect x="34" y="30" width="24" height="24" rx="3" fill="#0f172a" stroke="${accent}" stroke-width="2"/>
      <path d="M68 28v32M76 28v32M84 28v32" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
      <rect x="34" y="66" width="46" height="6" rx="2" fill="${accent}" fill-opacity="0.85"/>
      <rect x="34" y="78" width="34" height="5" rx="2" fill="#64748b"/>
    `
  }
  if (category === 'ram') {
    return `
      <rect x="18" y="40" width="84" height="32" rx="4" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <rect x="24" y="36" width="72" height="6" rx="2" fill="${accent}"/>
      <rect x="26" y="50" width="12" height="14" rx="1.5" fill="#0f172a" stroke="${accent}" stroke-opacity="0.6"/>
      <rect x="44" y="50" width="12" height="14" rx="1.5" fill="#0f172a" stroke="${accent}" stroke-opacity="0.6"/>
      <rect x="62" y="50" width="12" height="14" rx="1.5" fill="#0f172a" stroke="${accent}" stroke-opacity="0.6"/>
      <rect x="80" y="50" width="12" height="14" rx="1.5" fill="#0f172a" stroke="${accent}" stroke-opacity="0.6"/>
      <path d="M24 74h72" stroke="${accent}" stroke-width="3" stroke-dasharray="4 3"/>
    `
  }
  if (category === 'storage') {
    return `
      <rect x="18" y="42" width="84" height="34" rx="4" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <rect x="28" y="49" width="22" height="20" rx="2" fill="#0f172a" stroke="${accent}" stroke-width="1.5"/>
      <rect x="56" y="49" width="32" height="20" rx="2" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-width="1.5"/>
      <path d="M96 50v18" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
    `
  }
  if (category === 'psu') {
    return `
      <rect x="20" y="28" width="80" height="64" rx="8" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <circle cx="52" cy="60" r="20" fill="#0f172a" stroke="${accent}" stroke-width="2"/>
      <circle cx="52" cy="60" r="6" fill="${accent}"/>
      <rect x="80" y="38" width="12" height="10" rx="2" fill="${accent}" fill-opacity="0.75"/>
      <rect x="80" y="54" width="12" height="10" rx="2" fill="#475569"/>
      <rect x="80" y="70" width="12" height="10" rx="2" fill="#475569"/>
    `
  }
  if (category === 'cooler') {
    return `
      <rect x="24" y="24" width="72" height="72" rx="12" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <circle cx="60" cy="60" r="24" fill="#0f172a" stroke="${accent}" stroke-width="2"/>
      <path d="M60 36c6 8 6 16 0 24c-6 8-6 16 0 24M36 60c8-6 16-6 24 0c8 6 16 6 24 0" stroke="${accent}" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="60" cy="60" r="5" fill="${accent}"/>
    `
  }
  return `
    <rect x="30" y="18" width="60" height="84" rx="8" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
    <rect x="38" y="26" width="44" height="52" rx="4" fill="#0f172a" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5"/>
    <circle cx="60" cy="44" r="9" fill="none" stroke="${accent}" stroke-width="2"/>
    <circle cx="60" cy="64" r="9" fill="none" stroke="${accent}" stroke-width="2"/>
    <rect x="36" y="86" width="16" height="4" rx="2" fill="${accent}"/>
  `
}

export function getPcPartFallbackSvg(category, part) {
  const meta = CATEGORY_META[category] || CATEGORY_META.cpu
  const accent = resolveBrandAccent(category, part)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${meta.bg}"/>
        <stop offset="100%" stop-color="#090f1d"/>
      </linearGradient>
    </defs>
    <rect width="120" height="120" rx="18" fill="url(#g)" stroke="${accent}" stroke-opacity="0.35" stroke-width="2"/>
    ${shapePaths(category, accent)}
  </svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function getPcPartSpecChips(catKey, part) {
  const s = part?.specs_json
  if (!s) return []
  if (catKey === 'cpu') {
    const chips = [
      s.cores_total ? `${s.cores_total}코어 ${s.threads || ''}스레드`.trim() : null,
      s.boost_ghz ? `최대 속도 ${s.boost_ghz}GHz` : null,
      s.tdp_w ? `소비전력 ${s.tdp_w}W` : null,
      s.socket ? `${s.socket} 규격` : null
    ]
    if (s.has_igpu) chips.push('내장그래픽 포함')
    return chips.filter(Boolean).slice(0, 4)
  }
  if (catKey === 'gpu') {
    if (s.is_igpu) return ['내장그래픽 출력', '추가 전력 0W']
    return [
      s.chipset || null,
      s.vram_gb ? `그래픽 메모리 ${s.vram_gb}GB` : null,
      s.tdp_w ? `전력 ${s.tdp_w}W` : null,
      s.length_mm ? `길이 ${s.length_mm}mm` : null
    ].filter(Boolean)
  }
  if (catKey === 'motherboard') {
    return [
      s.socket ? `${s.socket} 소켓` : null,
      s.memory_type ? `${s.memory_type} 메모리` : null,
      s.form_factor ? `${s.form_factor} 크기` : null,
      s.has_wifi ? '무선 Wi-Fi 내장' : (s.m2_slots ? `SSD 슬롯 ${s.m2_slots}개` : null)
    ].filter(Boolean)
  }
  if (catKey === 'ram') {
    return [
      s.total_gb ? `용량 ${s.total_gb}GB` : null,
      s.memory_type ? `${s.memory_type}-${s.speed_mt_s || ''}` : null,
      s.module_count ? (s.module_count >= 2 ? `${s.module_count}개 듀얼 구성` : `${s.module_count}개 장착 (싱글)`) : null
    ].filter(Boolean)
  }
  if (catKey === 'storage') {
    return [
      s.capacity_gb ? `저장용량 ${s.capacity_gb >= 1000 ? `${s.capacity_gb / 1000}TB` : `${s.capacity_gb}GB`}` : null,
      s.interface || '고속 NVMe',
      s.has_dram ? '고성능 캐시 탑재' : '실속형 고속 저장'
    ].filter(Boolean)
  }
  if (catKey === 'psu') {
    return [
      s.wattage_w ? `정격 ${s.wattage_w}W` : null,
      s.efficiency ? `${s.efficiency} 효율` : null,
      s.atx_version || null
    ].filter(Boolean)
  }
  if (catKey === 'cooler') {
    return [
      s.water_cooled ? `수랭 냉각 (${s.radiator_mm || 240}mm)` : `공랭 냉각 (높이 ${s.height_mm || ''}mm)`,
      s.tdp_rating_w ? `최대 ${s.tdp_rating_w}W 발열 해소` : null
    ].filter(Boolean)
  }
  if (catKey === 'case') {
    return [
      (s.supported_form_factors || []).slice(0, 2).join('/'),
      s.max_gpu_length_mm ? `그래픽 최대 ${s.max_gpu_length_mm}mm` : null,
      s.max_cooler_height_mm ? `쿨러 최대 ${s.max_cooler_height_mm}mm` : null
    ].filter(Boolean)
  }
  return []
}

export function getPcPartInsight(catKey, part, build) {
  if (!part) return ''
  if (part.is_owned) {
    return '보유 중인 부품으로 0원 고정되었습니다. 나머지 부품만 호환 규격에 맞춰 추천합니다.'
  }
  const s = part.specs_json || {}
  if (catKey === 'cpu') {
    const bn = build?.bottleneck?.status === 'balanced' ? '그래픽카드와 병목 없이 균형을 이룹니다.' : '현재 용도·예산에 맞춘 주력 프로세서입니다.'
    return `${s.socket || ''} 플랫폼 기반 ${s.cores_total || ''}코어 CPU로, ${bn}`
  }
  if (catKey === 'gpu') {
    if (s.is_igpu) return '사무·웹서핑 용도에 맞춰 외장 그래픽카드 없이 내장그래픽으로 예산을 절약했습니다.'
    return `그래픽 메모리 ${s.vram_gb || ''}GB 기반으로 선택한 게임과 해상도 요구사양을 충족하는 핵심 그래픽카드입니다.`
  }
  if (catKey === 'motherboard') {
    return `${s.socket || ''} 규격과 ${s.memory_type || ''} 메모리를 지원하며 케이스 크기와 호환됩니다.`
  }
  if (catKey === 'ram') {
    return `${s.memory_type || 'DDR5'} ${s.total_gb || ''}GB 구성으로 여러 창을 동시에 켜거나 게임을 즐기기에 충분합니다.`
  }
  if (catKey === 'storage') {
    return `${s.capacity_gb >= 1000 ? `${s.capacity_gb / 1000}TB` : `${s.capacity_gb}GB`} 고속 SSD로 윈도우 부팅과 게임 로딩을 빠르게 처리합니다.`
  }
  if (catKey === 'psu') {
    const recW = build?.compatibility?.summary?.recommended_psu_w
    return recW
      ? `권장 ${recW}W 기준을 충족하는 정격 ${s.wattage_w}W 출력으로 안정적인 전력을 공급합니다.`
      : `정격 ${s.wattage_w}W 출력으로 부품 전체에 안정적인 전기를 공급합니다.`
  }
  if (catKey === 'cooler') {
    return `${s.water_cooled ? '수랭 쿨러' : '공랭 쿨러'}로 CPU 발열을 안정적으로 식혀줍니다.`
  }
  if (catKey === 'case') {
    if (build?.parts?.gpu?.specs_json?.is_igpu) {
      return '내장그래픽 기반 본체로 확장성과 공기 흐름이 넉넉한 케이스입니다.'
    }
    return `그래픽카드 길이(${build?.parts?.gpu?.specs_json?.length_mm || '-'}mm)와 쿨러 높이를 여유 있게 담는 본체 케이스입니다.`
  }
  return ''
}
