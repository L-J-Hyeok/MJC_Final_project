<script setup>
import { computed, ref, watch } from 'vue'
import { resolveDeviceImage } from '../../utils/deviceImages.js'

const props = defineProps({
  user: {
    type: Object,
    required: true,
  },
  profile: {
    type: Object,
    default: null,
  },
  devices: {
    type: Array,
    default: () => [],
  },
  offer: {
    type: Object,
    default: null,
  },
  catalogProducts: {
    type: Array,
    default: () => [],
  },
  loading: {
    type: Boolean,
    default: false,
  },
})

const USAGE_LABELS = {
  communication: '연락·소통',
  video: '영상 시청',
  coding: '코딩',
  gaming: '게임',
  camera: '사진·촬영',
  work: '업무',
}
const PRIORITY_LABELS = {
  battery: '배터리',
  camera: '카메라',
  performance: '성능',
  portability: '휴대성',
  display: '화면',
}
const SPENDING_LABELS = {
  value: '가성비 중심',
  balanced: '균형 중심',
  premium: '프리미엄 중심',
}
const BRAND_LABELS = {
  samsung: '삼성',
  apple: 'Apple',
}
const OS_LABELS = {
  android: 'Android',
  ios: 'iOS',
}
const CATEGORY_LABELS = {
  smartphone: '스마트폰',
  laptop: '노트북',
  tablet: '태블릿',
  smartwatch: '스마트워치',
  watch: '스마트워치',
  earbuds: '무선이어폰',
  speaker: '스피커',
  pc: '데스크톱 PC',
}

const imgBroken = ref(false)
const activeDeviceIndex = ref(0)

// Mask email local-part if no explicit display name is provided (minimize PII exposure)
const displayName = computed(() => {
  const rawName = typeof props.user?.name === 'string' ? props.user.name.trim() : ''
  if (rawName) return rawName
  const email = typeof props.user?.email === 'string' ? props.user.email.trim() : ''
  if (!email) return '회원'
  const local = email.split('@')[0] || '회원'
  if (local.length <= 2) return `${local[0]}*`
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(4, local.length - 2))}`
})

const profileConfirmed = computed(() => Boolean(props.profile?.confirmed_at))

const orderedDevices = computed(() => {
  const list = Array.isArray(props.devices) ? props.devices : []
  if (!list.length) return []
  const curId = props.offer?.current_device?.owned_device_id
  if (curId != null) {
    const idx = list.findIndex((d) => String(d.id) === String(curId))
    if (idx > 0) {
      const copy = [...list]
      const [picked] = copy.splice(idx, 1)
      return [picked, ...copy]
    }
    if (idx === 0) return list
  }
  const phoneIdx = list.findIndex((d) => d.category === 'smartphone')
  if (phoneIdx > 0) {
    const copy = [...list]
    const [picked] = copy.splice(phoneIdx, 1)
    return [picked, ...copy]
  }
  return list
})

const spotlightDevice = computed(() => orderedDevices.value[activeDeviceIndex.value] || orderedDevices.value[0] || null)

watch(orderedDevices, (list) => {
  if (!list.length || activeDeviceIndex.value >= list.length) {
    activeDeviceIndex.value = 0
  }
})

function stepDevice(delta) {
  const len = orderedDevices.value.length
  if (len <= 1) return
  activeDeviceIndex.value = (activeDeviceIndex.value + delta + len) % len
}

const isSpotlightCurrent = computed(() => {
  const d = spotlightDevice.value
  const curId = props.offer?.current_device?.owned_device_id
  return Boolean(d && curId != null && String(curId) === String(d.id))
})

const matchedCatalogProduct = computed(() => {
  const d = spotlightDevice.value
  if (!d || !Array.isArray(props.catalogProducts) || !props.catalogProducts.length) return null
  const cat = d.category === 'watch' ? 'smartwatch' : d.category
  const targetModelId = d.product?.smartphone_id ?? d.product?.model_id ?? d.catalog_model_id ?? null
  if (targetModelId != null) {
    const byId = props.catalogProducts.find(
      (p) => p.category?.dbCategory === cat && String(p.modelId) === String(targetModelId),
    )
    if (byId) return byId
  }
  const modelName = String(d.product?.model_name || d.manual_model_name || '').trim().toLowerCase()
  if (!modelName) return null
  return (
    props.catalogProducts.find(
      (p) => p.category?.dbCategory === cat && String(p.name || '').trim().toLowerCase() === modelName,
    ) || null
  )
})

function sanitizeImageUrl(url) {
  if (typeof url !== 'string') return null
  const trimmed = url.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/images/')) return trimmed
  if (/^https:\/\//i.test(trimmed)) return trimmed
  return null
}

const brokenImages = ref({})

function resolveDeviceThumb(d) {
  if (!d || brokenImages.value[String(d.id)]) return null
  if (d.product) {
    const resolved = resolveDeviceImage({
      category: d.category,
      brand: d.product.brand,
      model_name: d.product.model_name,
      domestic_model_number: d.product.domestic_model_number,
      model_number: d.product.model_number,
      color: d.product.color,
      variant_image_url: d.product.variant_image_url,
      image_url: d.product.image_url,
    })
    const src = typeof resolved === 'string' ? resolved : resolved?.src || null
    const safe = sanitizeImageUrl(src)
    if (safe) return safe
  }
  const cat = d.category === 'watch' ? 'smartwatch' : d.category
  const targetModelId = d.product?.smartphone_id ?? d.product?.model_id ?? d.catalog_model_id ?? null
  const matched = Array.isArray(props.catalogProducts)
    ? props.catalogProducts.find((p) => {
        if (targetModelId != null && p.category?.dbCategory === cat && String(p.modelId) === String(targetModelId)) {
          return true
        }
        const mn = String(d.product?.model_name || d.manual_model_name || '').trim().toLowerCase()
        return Boolean(mn && p.category?.dbCategory === cat && String(p.name || '').trim().toLowerCase() === mn)
      })
    : null
  return sanitizeImageUrl(matched?.thumbnailUrl || null)
}

function resolveDeviceRoute(d) {
  if (!d) return '/profile#my-devices'
  const cat = d.category === 'watch' ? 'smartwatch' : d.category === 'notebook' ? 'laptop' : d.category
  const modelId = d.product?.smartphone_id ?? d.product?.model_id ?? d.catalog_model_id ?? null
  let variantId = d.product?.variant_id ?? d.catalog_variant_id ?? null
  const skuId = d.product?.sku_id ?? d.catalog_sku_id ?? null
  if (cat === 'smartphone' && variantId == null && modelId != null && Array.isArray(props.catalogProducts)) {
    const matched = props.catalogProducts.find(
      (p) => p.category?.dbCategory === 'smartphone' && String(p.modelId) === String(modelId),
    )
    if (matched?.defaultVariantId != null) variantId = matched.defaultVariantId
  }
  if (cat && modelId != null) {
    const base = `/products/${encodeURIComponent(String(cat))}/${encodeURIComponent(String(modelId))}`
    if (cat === 'smartphone' && variantId != null) {
      return `${base}?variant=${encodeURIComponent(String(variantId))}`
    }
    if (cat !== 'smartphone' && skuId != null) {
      return `${base}?sku=${encodeURIComponent(String(skuId))}`
    }
    return base
  }
  return `/upgrade?device=${encodeURIComponent(String(d.id))}`
}

const deviceGalleryItems = computed(() => {
  const curId = props.offer?.current_device?.owned_device_id
  return orderedDevices.value.map((d) => ({
    id: d.id,
    isCurrent: curId != null && String(curId) === String(d.id),
    categoryLabel:
      curId != null && String(curId) === String(d.id)
        ? '대표 기기'
        : CATEGORY_LABELS[d.category] || '보유 기기',
    brand: d.product?.brand || d.manual_brand || '',
    title: d.product?.model_name || d.manual_model_name || '등록된 기기',
    thumb: resolveDeviceThumb(d),
    to: resolveDeviceRoute(d),
  }))
})

watch(orderedDevices, () => {
  brokenImages.value = {}
})

const spotlightCategoryLabel = computed(() => {
  const d = spotlightDevice.value
  if (!d) return ''
  if (isSpotlightCurrent.value) return '대표 스마트폰'
  return CATEGORY_LABELS[d.category] || '보유 기기'
})

const spotlightBrand = computed(() => {
  const d = spotlightDevice.value
  if (!d) return ''
  return d.product?.brand || d.manual_brand || ''
})

const spotlightTitle = computed(() => {
  const d = spotlightDevice.value
  if (!d) return ''
  return d.product?.model_name || d.manual_model_name || '등록된 기기'
})

const spotlightOptionLine = computed(() => {
  const d = spotlightDevice.value
  if (!d) return ''
  const storage = d.product?.storage_gb ?? d.manual_storage_gb
  const parts = [
    storage ? (storage >= 1024 ? `${Math.round(storage / 1024)}TB` : `${storage}GB`) : null,
    d.product?.ram_gb ? `RAM ${d.product.ram_gb}GB` : null,
    d.product?.color && d.product.color !== 'unspecified' ? d.product.color : null,
    d.product?.released_on_kr ? `${String(d.product.released_on_kr).slice(0, 4)}년 출시` : null,
  ].filter(Boolean)
  return parts.join(' · ') || (d.source === 'manual' ? '수동 등록 기기' : '공식 카탈로그 연동')
})

const spotlightSpecChips = computed(() => {
  const d = spotlightDevice.value
  if (!d) return []
  const chips = []
  const catProd = matchedCatalogProduct.value
  if (catProd?.keySpecText && catProd.keySpecText !== '공식 사양 비교 가능' && catProd.keySpecText !== '상세 스펙 비교 가능') {
    for (const seg of String(catProd.keySpecText).split('·')) {
      const clean = seg.trim()
      if (clean && !chips.includes(clean)) chips.push(clean)
    }
  }
  const prodSpecs = d.product?.specifications || {}
  if (prodSpecs.chipset && !chips.length) chips.push(String(prodSpecs.chipset))
  if (prodSpecs.cpu && !chips.length) chips.push(String(prodSpecs.cpu))
  if (prodSpecs.screen_inches && chips.length < 3) chips.push(`${prodSpecs.screen_inches}인치`)
  const manSpecs = d.manual_specs_json || {}
  if (!chips.length) {
    if (manSpecs.processor_model) chips.push(String(manSpecs.processor_model))
    if (manSpecs.ram_gb) chips.push(`RAM ${manSpecs.ram_gb}GB`)
    if (manSpecs.os_name) chips.push(String(manSpecs.os_name))
  }
  return chips.slice(0, 3)
})

const preferenceChips = computed(() => {
  if (!profileConfirmed.value || !props.profile) return []
  const common = props.profile.common || {}
  const sp = props.profile.smartphone || {}
  const chips = []
  if (common.spending_style && SPENDING_LABELS[common.spending_style]) {
    chips.push(SPENDING_LABELS[common.spending_style])
  }
  if (Array.isArray(sp.priorities) && sp.priorities.length) {
    const topPrios = sp.priorities
      .slice(0, 2)
      .map((k) => PRIORITY_LABELS[k] || k)
      .join(' · ')
    chips.push(`우선: ${topPrios}`)
  }
  if (Array.isArray(common.usages) && common.usages.length) {
    const topUsages = common.usages
      .slice(0, 2)
      .map((k) => USAGE_LABELS[k] || k)
      .join(' · ')
    chips.push(`용도: ${topUsages}`)
  }
  if (Array.isArray(sp.preferred_brands) && sp.preferred_brands.length) {
    chips.push(`선호: ${sp.preferred_brands.map((k) => BRAND_LABELS[k] || k).join('/')}`)
  } else if (sp.preferred_os && OS_LABELS[sp.preferred_os]) {
    chips.push(`OS: ${OS_LABELS[sp.preferred_os]}`)
  }
  if (sp.min_storage_gb) {
    chips.push(sp.min_storage_gb >= 1024 ? '1TB 이상' : `${sp.min_storage_gb}GB 이상`)
  }
  return chips.slice(0, 5)
})

const cardMode = computed(() => {
  if (props.loading) return 'loading'
  if (!profileConfirmed.value && !spotlightDevice.value) return 'empty'
  if (profileConfirmed.value && spotlightDevice.value) return 'ready'
  return 'partial'
})

const statusBadgeText = computed(() => {
  if (cardMode.value === 'loading') return '불러오는 중'
  if (cardMode.value === 'empty') return '설정 필요'
  if (cardMode.value === 'ready') return `보유 ${orderedDevices.value.length}대 · 성향 연동`
  return spotlightDevice.value ? '성향 미설정' : '기기 미등록'
})

const upgradeRoute = computed(() => {
  const d = spotlightDevice.value
  return d ? `/upgrade?device=${encodeURIComponent(String(d.id))}` : '/upgrade'
})
</script>

<template>
  <aside class="hmc-card glass" aria-label="내 기기 및 성향 요약">
    <div class="hmc-head">
      <span class="hmc-kicker">{{ displayName }}님의 맞춤 대시보드</span>
      <span class="hmc-status" :class="`is-${cardMode}`">{{ statusBadgeText }}</span>
    </div>

    <!-- State 0: Loading -->
    <div v-if="cardMode === 'loading'" class="hmc-loading" role="status">
      <div class="hmc-skel hmc-skel-lg" />
      <div class="hmc-skel hmc-skel-sm" />
      <div class="hmc-skel hmc-skel-sm" />
    </div>

    <!-- State 1: Empty (Right after signup, neither profile nor devices set) -->
    <template v-else-if="cardMode === 'empty'">
      <div class="hmc-empty-copy">
        <h2>환영합니다, {{ displayName }}님</h2>
        <p>
          아래 2가지를 설정하면 메인 화면에서 내 기기 관리·교체 타이밍·맞춤 추천을 바로 시작할 수 있습니다.
        </p>
      </div>

      <div class="hmc-big-setup-grid">
        <router-link to="/profile#preferences" class="hmc-big-setup-btn is-primary">
          <span class="hmc-setup-badge">STEP 1 · 미설정</span>
          <strong>지금 성향 설정하러 가기 →</strong>
          <small>예산·용도·선호 브랜드를 고르면 AI 추천 정확도가 올라갑니다.</small>
        </router-link>
        <router-link to="/profile#my-devices" class="hmc-big-setup-btn">
          <span class="hmc-setup-badge">STEP 2 · 0대 등록</span>
          <strong>현재 사용 기기 등록 +</strong>
          <small>내 기기를 추가하면 유지/교체 진단과 맞춤 비교가 열립니다.</small>
        </router-link>
      </div>
    </template>

    <!-- State 2 & 3: Partial or Fully Configured -->
    <template v-else>
      <!-- Registered Devices Photo Grid (click photo -> go to product) -->
      <div v-if="deviceGalleryItems.length" class="hmc-gallery-wrap">
        <div class="hmc-gallery-head">
          <span>등록된 내 기기 ({{ deviceGalleryItems.length }}대)</span>
          <router-link to="/profile#my-devices" class="hmc-edit-link">+ 기기 추가/관리</router-link>
        </div>
        <div class="hmc-photo-grid">
          <router-link
            v-for="item in deviceGalleryItems"
            :key="item.id"
            :to="item.to"
            class="hmc-photo-card"
            :class="{ 'is-primary': item.isCurrent }"
          >
            <div class="hmc-photo-box">
              <img
                v-if="item.thumb"
                :src="item.thumb"
                :alt="item.title"
                loading="lazy"
                decoding="async"
                @error="brokenImages = { ...brokenImages, [String(item.id)]: true }"
              />
              <svg v-else class="hmc-fallback-ico" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="6" y="2" width="12" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="1.8" />
                <path d="M10 5h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                <circle cx="12" cy="18.5" r="1" fill="currentColor" />
              </svg>
            </div>
            <span class="hmc-photo-cat">{{ item.categoryLabel }}</span>
            <strong class="hmc-photo-name">{{ item.title }}</strong>
          </router-link>
        </div>
      </div>

      <router-link v-else to="/profile#my-devices" class="hmc-big-setup-btn">
        <span class="hmc-setup-badge">대표 기기 미등록</span>
        <strong>대표 사용 기기 등록하기 →</strong>
        <small>사용 중인 기기를 등록하면 사진과 유지/교체 진단이 바로 표시됩니다.</small>
      </router-link>

      <!-- Preference Summary (or big setup CTA when missing) -->
      <div v-if="profileConfirmed" class="hmc-pref-box">
        <div class="hmc-pref-head">
          <span>저장된 나의 성향</span>
          <router-link to="/profile#preferences" class="hmc-edit-link">수정</router-link>
        </div>
        <div v-if="preferenceChips.length" class="hmc-chips">
          <span v-for="chip in preferenceChips" :key="chip" class="hmc-chip">{{ chip }}</span>
        </div>
        <p v-else class="hmc-pref-empty">기본 성향이 저장되어 있습니다.</p>
      </div>

      <router-link v-else to="/profile#preferences" class="hmc-big-setup-btn is-primary">
        <span class="hmc-setup-badge">성향 미설정</span>
        <strong>내 성향 설정하러 가기 →</strong>
        <small>예산·용도·중요 기준을 저장하면 딱 맞는 기기를 골라줍니다.</small>
      </router-link>

      <!-- Quick Actions -->
      <div class="hmc-actions">
        <router-link :to="upgradeRoute" class="hmc-btn hmc-btn-acc">
          유지 · 교체 진단 →
        </router-link>
        <router-link to="/recommend" class="hmc-btn hmc-btn-ghost">
          맞춤 AI 추천
        </router-link>
        <router-link to="/profile#my-devices" class="hmc-btn hmc-btn-ghost hmc-btn-compact">
          기기 관리
        </router-link>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.hmc-card {
  width: 100%;
  padding: clamp(18px, 2.2vw, 24px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-color: var(--hairline-strong, var(--line2));
  background: var(--glass-s, var(--glass));
}

.hmc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.hmc-kicker {
  font: 700 13px var(--font-sans);
  color: var(--acc2);
  padding: 5px 11px;
  border-radius: 99px;
  background: var(--a15, rgba(0, 150, 255, 0.14));
}

.hmc-status {
  font: 600 12px var(--font-sans);
  padding: 4px 10px;
  border-radius: 8px;
  background: var(--fill);
  color: var(--mute);
}

.hmc-status.is-ready {
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.14));
  color: var(--sem-ok-ink, #34d399);
}

.hmc-status.is-empty,
.hmc-status.is-partial {
  background: var(--sem-warn-bg, rgba(245, 158, 11, 0.14));
  color: var(--sem-warn-ink, #fbbf24);
}

.hmc-loading {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 0;
}

.hmc-skel {
  border-radius: 12px;
  background: var(--fill2);
  opacity: 0.6;
}

.hmc-skel-lg {
  height: 92px;
}

.hmc-skel-sm {
  height: 36px;
}

.hmc-empty-copy h2 {
  margin: 0 0 6px;
  font: 800 19px var(--font-sans);
  color: var(--text);
  letter-spacing: -0.03em;
}

.hmc-empty-copy p {
  margin: 0;
  font: 400 13.5px/1.55 var(--font-sans);
  color: var(--mute);
}

.hmc-big-setup-grid {
  display: grid;
  gap: 10px;
}

.hmc-big-setup-btn {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 16px 18px;
  border-radius: 14px;
  text-decoration: none;
  background: var(--card-inner, var(--fill));
  border: 1.5px solid var(--line2);
  color: var(--text);
  transition: transform 0.18s ease, border-color 0.18s ease, background 0.18s ease;
}

.hmc-big-setup-btn.is-primary {
  background: var(--a15, rgba(0, 150, 255, 0.14));
  border-color: var(--acc2);
}

.hmc-big-setup-btn:hover {
  transform: translateY(-1px);
  border-color: var(--acc2);
}

.hmc-setup-badge {
  font: 700 11px var(--font-mono);
  color: var(--sem-warn-ink, #fbbf24);
}

.hmc-big-setup-btn strong {
  font: 800 16px var(--font-sans);
  color: var(--text);
}

.hmc-big-setup-btn small {
  font: 500 12.5px/1.45 var(--font-sans);
  color: var(--mute);
}

.hmc-gallery-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.hmc-gallery-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font: 700 12.5px var(--font-sans);
  color: var(--mute);
}

.hmc-photo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
  gap: 10px;
}

.hmc-photo-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding: 12px 10px;
  border-radius: 14px;
  text-decoration: none;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
  transition: transform 0.18s ease, border-color 0.18s ease;
}

.hmc-photo-card.is-primary {
  border-color: var(--acc2);
}

.hmc-photo-card:hover {
  transform: translateY(-2px);
  border-color: var(--acc2);
}

.hmc-photo-box {
  width: 78px;
  height: 78px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  overflow: hidden;
}

.hmc-photo-box img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.hmc-photo-cat {
  font: 700 10.5px var(--font-sans);
  color: var(--acc2);
}

.hmc-photo-name {
  font: 700 12.5px var(--font-sans);
  color: var(--text);
  width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hmc-stat-box {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hmc-stat-box span {
  font: 500 12px var(--font-sans);
  color: var(--mute);
}

.hmc-stat-box strong {
  font: 700 14.5px var(--font-sans);
  color: var(--text);
}

.hmc-stat-box strong.is-warn {
  color: var(--sem-warn-ink, #fbbf24);
}

.hmc-device {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 14px;
  border-radius: 14px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
}

.hmc-thumb {
  width: 72px;
  height: 96px;
  border-radius: 12px;
  background: var(--chip);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  padding: 6px;
}

.hmc-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.hmc-fallback-ico {
  width: 34px;
  height: 34px;
  color: var(--acc2);
}

.hmc-device-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hmc-device-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.hmc-device-cat {
  font: 600 12px var(--font-sans);
  color: var(--acc2);
}

.hmc-carousel-nav {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.hmc-nav-btn {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--chip, rgba(148, 163, 184, 0.14));
  color: var(--text);
  font-size: 15px;
  line-height: 1;
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;
}

.hmc-nav-btn:hover {
  border-color: var(--acc);
  color: var(--acc);
}

.hmc-nav-count {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--mute);
  min-width: 28px;
  text-align: center;
}

.hmc-device-name {
  font: 800 17px/1.25 var(--font-sans);
  color: var(--text);
  letter-spacing: -0.025em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hmc-device-opt {
  font: 500 12.5px var(--font-sans);
  color: var(--mute);
}

.hmc-pref-box {
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hmc-pref-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font: 600 12.5px var(--font-sans);
  color: var(--text2);
}

.hmc-edit-link {
  font: 600 12px var(--font-sans);
  color: var(--acc2);
  text-decoration: underline;
}

.hmc-pref-empty {
  margin: 0;
  font: 400 12.5px var(--font-sans);
  color: var(--mute);
}

.hmc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.hmc-chip {
  font: 500 12px var(--font-sans);
  color: var(--text2);
  background: var(--chip);
  border: 1px solid var(--line);
  padding: 3px 9px;
  border-radius: 99px;
}

.hmc-missing-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--card-inner, var(--fill));
  border: 1px dashed var(--line2);
}

.hmc-missing-box strong {
  display: block;
  font: 700 13.5px var(--font-sans);
  color: var(--text);
}

.hmc-missing-box p {
  margin: 3px 0 0;
  font: 400 12px/1.45 var(--font-sans);
  color: var(--mute);
}

.hmc-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.hmc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 40px;
  padding: 0 16px;
  border-radius: 12px;
  font: 600 13px var(--font-sans);
  text-decoration: none;
  white-space: nowrap;
  flex: 1 1 auto;
  transition: transform 0.2s var(--ease), opacity 0.2s;
}

.hmc-btn:hover {
  transform: translateY(-1px);
}

.hmc-btn-acc {
  background: var(--acc);
  color: #ffffff;
}

.hmc-btn-ghost {
  background: var(--chip);
  color: var(--text);
  border: 1px solid var(--line2);
}

.hmc-btn-compact {
  flex: 0 0 auto;
}

.hmc-btn-xs {
  height: 34px;
  padding: 0 12px;
  font-size: 12px;
  flex: 0 0 auto;
}
</style>
