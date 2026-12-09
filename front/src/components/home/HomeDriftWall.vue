<script setup>
import { computed } from 'vue'
import { deviceInfoRoute } from '../../utils/communityPresentation.js'

const props = defineProps({
  paused: {
    type: Boolean,
    default: false,
  },
  totalCount: {
    type: Number,
    default: 183,
  },
  pcTotalCount: {
    type: Number,
    default: 358,
  },
  catalogProducts: {
    type: Array,
    default: () => [],
  },
})

const OFFICIAL_TILES = [
  { cat: '스마트폰', slug: 'smartphone', name: 'Galaxy S25 Ultra', code: 'sm-s938n', aliases: ['갤럭시 s25 울트라', 'galaxy s25 ultra'], img: '/images/official/variants/smartphone/sm-s938n/titanium-black.png' },
  { cat: '노트북', slug: 'laptop', name: 'MacBook Air M4', code: 'a3240', aliases: ['macbook air m4', '맥북 에어 m4'], img: '/images/official/variants/laptop/a3240/midnight.png' },
  { cat: '무선이어폰', slug: 'earbuds', name: 'Galaxy Buds3 Pro', code: 'sm-r530', aliases: ['갤럭시 버즈3 프로', 'galaxy buds3 pro'], img: '/images/official/variants/earbuds/sm-r530/silver.png' },
  { cat: '스피커', slug: 'speaker', name: 'JBL Flip 7', code: 'flip-7', aliases: ['jbl flip 7', 'flip 7'], img: '/images/official/variants/speaker/flip-7/blue.png' },

  { cat: '스마트폰', slug: 'smartphone', name: 'iPhone 16 Pro Max', code: 'a3102', aliases: ['아이폰 16 프로 맥스', 'iphone 16 pro max'], img: '/images/official/variants/smartphone/a3102/black-titanium.jpg' },
  { cat: '태블릿', slug: 'tablet', name: 'iPad Pro M4', code: 'a2925', aliases: ['ipad pro m4', '아이패드 프로 m4'], img: '/images/official/variants/tablet/a2925/spaceblack.jpg' },
  { cat: '스마트워치', slug: 'smartwatch', name: 'Apple Watch Ultra', code: 'a2986', aliases: ['apple watch ultra', '애플 워치 울트라'], img: '/images/official/variants/smartwatch/a2986/natural-titanium.jpg' },
  { cat: '노트북', slug: 'laptop', name: 'LG gram Pro 16', code: '16z95u-gs5wk', aliases: ['lg gram pro 16', '그램 프로 16', 'gram pro 16'], img: '/images/official/variants/laptop/16z95u-gs5wk/white.webp' },

  { cat: '스마트폰', slug: 'smartphone', name: 'Galaxy S25', code: 'sm-s931n', aliases: ['갤럭시 s25', 'galaxy s25'], img: '/images/official/variants/smartphone/sm-s931n/ice-blue.png' },
  { cat: '노트북', slug: 'laptop', name: 'MacBook Pro 14', code: 'a3112', aliases: ['macbook pro 14', '맥북 프로 14'], img: '/images/official/variants/laptop/a3112/space-black.png' },
  { cat: '무선이어폰', slug: 'earbuds', name: 'Sony WF-1000XM6', code: 'wf-1000xm6', aliases: ['wf-1000xm6', 'sony wf-1000xm6'], img: '/images/official/variants/earbuds/wf-1000xm6/black.jpg' },
  { cat: '스피커', slug: 'speaker', name: 'Harman Kardon Go+3', code: 'hk-go-play-3', aliases: ['go+3', 'go + play 3', 'go+play 3', 'harman kardon go'], img: '/images/official/variants/speaker/hk-go-play-3/black.png' },

  { cat: '스마트폰', slug: 'smartphone', name: 'Galaxy S25 Edge', code: 'sm-s937n', aliases: ['갤럭시 s25 엣지', 'galaxy s25 edge'], img: '/images/official/variants/smartphone/sm-s937n/titanium-iceblue.png' },
  { cat: '태블릿', slug: 'tablet', name: 'iPad Air', code: 'a2993', aliases: ['ipad air', '아이패드 에어'], img: '/images/official/variants/tablet/a2993/purple.jpg' },
  { cat: '스마트워치', slug: 'smartwatch', name: 'Galaxy Watch 7', code: 'sm-l300', aliases: ['갤럭시 워치7', '갤럭시 워치 7', 'galaxy watch 7', 'galaxy watch7'], img: '/images/official/variants/smartwatch/sm-l300/cream.png' },
  { cat: '무선이어폰', slug: 'earbuds', name: 'Bose QC Ultra', code: 'qc-ultra-eb', aliases: ['quietcomfort ultra', 'qc ultra', 'bose qc ultra'], img: '/images/official/variants/earbuds/qc-ultra-eb/white-smoke.jpg' },
]

function norm(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '')
}

function getProductCategory(product) {
  const raw =
    product?.category?.dbCategory ||
    product?.category?.slug ||
    (typeof product?.category === 'string' ? product.category : '')
  return raw === 'notebook' ? 'laptop' : raw
}

function resolveTileRoute(tile, products) {
  const fallback = { path: '/products', query: { category: tile.slug, q: tile.name } }
  if (!Array.isArray(products) || !products.length) return fallback

  const sameCat = products.filter((p) => getProductCategory(p) === tile.slug)
  if (!sameCat.length) return fallback

  const codeNorm = norm(tile.code)
  const aliasNorms = [norm(tile.name), ...(tile.aliases || []).map(norm)].filter(Boolean)

  // 1. Exact model code or slug/image match
  let match = sameCat.find((p) => {
    const pCode = norm(p.modelCode || p.code || '')
    const pSlug = norm(p.slug || '')
    const pImg = norm(p.image || '')
    return (codeNorm && (pCode === codeNorm || pSlug.includes(codeNorm) || pImg.includes(codeNorm)))
  })

  // 2. Exact normalized model name match
  if (!match) {
    match = sameCat.find((p) => {
      const pName = norm(p.name || p.modelName || '')
      return aliasNorms.some((a) => pName === a)
    })
  }

  // 3. Substring normalized match (longest alias first to avoid Galaxy S25 matching S25 Ultra)
  if (!match) {
    const sortedAliases = [...aliasNorms].sort((a, b) => b.length - a.length)
    match = sameCat.find((p) => {
      const pName = norm(p.name || p.modelName || '')
      return sortedAliases.some((a) => a.length >= 5 && pName.includes(a))
    })
  }

  if (!match) return fallback

  const route = deviceInfoRoute({
    category: tile.slug,
    model_id: match.modelId ?? match.model_id ?? match.id,
    variant_id: match.defaultVariantId ?? match.variant_id,
    sku_id: match.compareRoute?.query?.sku_id ?? match.sku_id,
  })
  return route || fallback
}

const resolvedTiles = computed(() =>
  OFFICIAL_TILES.map((tile) => ({
    ...tile,
    to: resolveTileRoute(tile, props.catalogProducts),
  })),
)

const columns = computed(() => {
  const cols = [[], [], [], []]
  resolvedTiles.value.forEach((item, idx) => {
    cols[idx % 4].push(item)
  })
  return cols
})
</script>

<template>
  <div class="drift-wall-root" :class="{ 'is-paused': paused }">
    <!-- Compact Header Bar at Top -->
    <div class="drift-overlay">
      <div class="drift-head">
        <div class="drift-copy">
          <h2 class="drift-title">
            주요 사양을 나란히, <em>{{ totalCount }}종</em> · PC <em>{{ pcTotalCount }}종</em>
          </h2>
          <p class="drift-lead">2~3대 동시 비교 · 차이 항목 하이라이트 · 카드 클릭 시 기기 상세 이동</p>
        </div>
        <div class="drift-actions">
          <router-link :to="{ path: '/compare', query: { category: 'smartphone' } }" class="drift-btn-primary">
            스펙 비교 →
          </router-link>
          <router-link to="/products" class="drift-btn-ghost">
            전체 {{ totalCount }}종
          </router-link>
          <router-link to="/pc" class="drift-btn-ghost">
            조립 PC →
          </router-link>
        </div>
      </div>
    </div>

    <!-- GPU-Optimized Flat 2D Drift Wall Strictly Below Header -->
    <div class="drift-viewport" aria-label="6개 제품군 공식 기기 스튜디오 갤러리">
      <div class="drift-plane">
        <div
          v-for="(col, colIdx) in columns"
          :key="colIdx"
          class="drift-col"
          :class="{ 'dir-down': colIdx % 2 === 1, 'is-slow': colIdx === 2 }"
        >
          <template v-for="rep in 2" :key="rep">
            <router-link
              v-for="tile in col"
              :key="`${rep}-${tile.name}`"
              :to="tile.to"
              class="drift-tile"
            >
              <div class="drift-img-stage">
                <img :src="tile.img" :alt="tile.name" loading="lazy" decoding="async" />
              </div>
              <div class="drift-tile-meta">
                <div class="drift-tile-info">
                  <span class="drift-tile-cat">{{ tile.cat }}</span>
                  <strong class="drift-tile-name">{{ tile.name }}</strong>
                </div>
                <span class="drift-tile-cta" aria-hidden="true">상세 →</span>
              </div>
            </router-link>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.drift-wall-root {
  position: relative;
  width: 100%;
  height: calc(100vh - 110px);
  min-height: 520px;
  max-height: 820px;
  overflow: hidden;
  contain: layout style paint;
  display: flex;
  flex-direction: column;
  gap: 14px;
  font-family: var(--font-sans, 'Pretendard Variable', Pretendard, -apple-system, sans-serif);
}

.drift-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  width: 100%;
  max-width: min(1160px, 94vw);
  margin: 0 auto;
  overflow: hidden;
  border-radius: 16px;
}

.drift-viewport::before,
.drift-viewport::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 44px;
  z-index: 6;
  pointer-events: none;
}

.drift-viewport::before {
  top: 0;
  background: linear-gradient(to bottom, var(--bg, #02050b) 0%, transparent 100%);
}

.drift-viewport::after {
  bottom: 0;
  background: linear-gradient(to top, var(--bg, #02050b) 0%, transparent 100%);
}

.drift-plane {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  padding: 0 12px;
}

.drift-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  animation: driftUp 34s linear infinite;
}

.drift-col.dir-down {
  animation-name: driftDown;
  animation-duration: 38s;
}

.drift-col.is-slow {
  animation-duration: 42s;
}

.drift-col:hover,
.drift-wall-root.is-paused .drift-col {
  animation-play-state: paused;
}

@keyframes driftUp {
  0% { transform: translate3d(0, 0, 0); }
  100% { transform: translate3d(0, -50%, 0); }
}

@keyframes driftDown {
  0% { transform: translate3d(0, -50%, 0); }
  100% { transform: translate3d(0, 0, 0); }
}

.drift-tile {
  display: block;
  text-decoration: none;
  border-radius: 14px;
  padding: 8px;
  background: var(--glass-s, rgba(11, 21, 40, 0.96));
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.28));
  contain: layout style paint;
  transition: transform 0.2s ease, border-color 0.2s ease;
}

.drift-tile:hover,
.drift-tile:focus-visible {
  transform: translateY(-2px);
  border-color: var(--acc2, #38bdf8);
  outline: none;
  z-index: 15;
}

.drift-img-stage {
  height: 100px;
  border-radius: 10px;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  overflow: hidden;
}

.drift-img-stage img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.drift-tile-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 6px 3px;
}

.drift-tile-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.drift-tile-cat {
  font-family: var(--font-sans);
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.01em;
  color: var(--acc2, #38bdf8);
}

.drift-tile-name {
  font-family: var(--font-sans);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.02em;
  color: var(--text, #f8fafc);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.drift-tile-cta {
  font-family: var(--font-sans);
  font-size: 12px;
  font-weight: 700;
  color: var(--acc2, #38bdf8);
  opacity: 0.82;
  flex-shrink: 0;
  transition: opacity 0.18s ease;
}

.drift-tile:hover .drift-tile-cta,
.drift-tile:focus-visible .drift-tile-cta {
  opacity: 1;
}

.drift-overlay {
  position: relative;
  z-index: 12;
  max-width: min(1080px, 94vw);
  width: 100%;
  margin: 0 auto;
  padding: 0 clamp(12px, 2vw, 24px);
  pointer-events: none;
}

.drift-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 20px;
  border-radius: 16px;
  background: var(--glass-s, rgba(8, 15, 30, 0.96));
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.28));
  pointer-events: auto;
}

.drift-title {
  font-family: var(--font-sans);
  font-size: clamp(20px, 2.2vw, 26px);
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.25;
  color: var(--text, #f8fafc);
}

.drift-title em {
  font-style: normal;
  color: var(--acc2, #38bdf8);
}

.drift-lead {
  color: var(--text2, #cbd5e1);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.45;
  letter-spacing: -0.01em;
  margin-top: 4px;
}

.drift-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.drift-btn-primary,
.drift-btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 38px;
  padding: 0 16px;
  border-radius: 999px;
  font-family: var(--font-sans);
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  text-decoration: none;
  white-space: nowrap;
  transition: transform 0.18s ease, background 0.18s ease;
}

.drift-btn-primary {
  background: var(--acc, #0096ff);
  color: #ffffff;
}

.drift-btn-primary:hover {
  transform: translateY(-1px);
}

.drift-btn-ghost {
  background: var(--fill, rgba(255, 255, 255, 0.08));
  color: var(--text, #f8fafc);
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.3));
}

.drift-btn-ghost:hover {
  background: var(--fill2, rgba(255, 255, 255, 0.14));
  transform: translateY(-1px);
}

:global([data-home-theme='white']) .drift-head,
:global([data-home-theme='white']) .drift-tile {
  background: #ffffff;
  border-color: rgba(15, 23, 42, 0.14);
}

:global([data-home-theme='white']) .drift-title,
:global([data-home-theme='white']) .drift-tile-name,
:global([data-home-theme='white']) .drift-btn-ghost {
  color: #111111;
}

:global([data-home-theme='white']) .drift-lead {
  color: #3f3f46;
}

:global([data-home-theme='white']) .drift-tile-cat,
:global([data-home-theme='white']) .drift-tile-cta,
:global([data-home-theme='white']) .drift-title em {
  color: #0284c7;
}

@media (prefers-reduced-motion: reduce) {
  .drift-col {
    animation: none !important;
  }
}

@media (max-width: 900px) {
  .drift-wall-root {
    height: 620px;
  }
  .drift-plane {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 0 12px;
  }
}
</style>
