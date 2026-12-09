<template>
  <section ref="rootEl" class="rms-wrap" aria-label="유튜브 및 블로그 리뷰 추천">
    <div class="rms-head">
      <div>
        <span class="rms-eyebrow">실사용 영상 · 블로그 리뷰</span>
        <h3 class="rms-title">{{ sectionTitle }}</h3>
        <p class="rms-sub">{{ sectionSubtitle }}</p>
      </div>
      <span v-if="activeData" class="rms-badge" :class="activeData.status === 'live' ? 'is-live' : 'is-fb'">
        {{ activeData.status === 'live' ? (activeData.cached ? '24시간 캐시 · 정상' : '실시간 리뷰 매칭') : '정제 검색어 바로가기' }}
      </span>
    </div>

    <div v-if="mode === 'pc' && pcTabs.length > 1" class="rms-tabs" role="tablist" aria-label="리뷰 대상 선택">
      <button
        v-for="tab in pcTabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="rms-tab"
        :class="{ active: activeScope === tab.id }"
        :aria-selected="activeScope === tab.id"
        @click="selectScope(tab.id)"
      >
        {{ tab.label }}
      </button>
    </div>

    <div v-if="loading" class="rms-loading" role="status">
      광고·쇼츠를 제외한 실사용 리뷰를 불러오고 있습니다...
    </div>

    <div v-else-if="errorMsg" class="rms-error" role="alert">
      <span>{{ errorMsg }}</span>
      <button type="button" class="rms-btn" @click="loadScope(activeScope, true)">다시 시도</button>
    </div>

    <template v-else-if="activeData">
      <div v-if="activeData.digest?.length" class="rms-digest">
        <div class="rms-digest-head">
          <strong>리뷰 핵심 요약</strong>
          <small>검색어: {{ activeData.normalized_queries?.youtube }}</small>
        </div>
        <ul>
          <li v-for="(line, i) in activeData.digest" :key="i">{{ line }}</li>
        </ul>
      </div>

      <div v-if="activeData.status === 'live' && (activeData.videos?.length || activeData.blogs?.length)" class="rms-grid">
        <article v-for="v in activeData.videos" :key="v.video_id" class="rms-card">
          <button type="button" class="rms-thumb" @click="openVideoModal(v)">
            <img v-if="v.thumbnail_url" :src="v.thumbnail_url" :alt="v.title" loading="lazy" />
            <span class="rms-src rms-src--yt">▶ YouTube</span>
            <span class="rms-play-pill">화면에서 재생</span>
          </button>
          <div class="rms-body">
            <h4 class="rms-card-title">{{ v.title }}</h4>
            <div class="rms-meta">
              <span>{{ v.channel }}</span>
              <span v-if="v.published_at">{{ v.published_at }}</span>
            </div>
            <button type="button" class="rms-card-btn" @click="openVideoModal(v)">바로 재생</button>
          </div>
        </article>

        <article v-for="(b, idx) in activeData.blogs" :key="'b-' + idx" class="rms-card">
          <a
            :href="b.url"
            target="_blank"
            rel="noopener noreferrer"
            class="rms-thumb rms-thumb--blog"
            :aria-label="`${b.title} 블로그 원문 보기`"
          >
            <img
              v-if="b.thumbnail_url && !failedBlogThumbs[b.url]"
              :src="b.thumbnail_url"
              :alt="b.title"
              loading="lazy"
              referrerpolicy="no-referrer"
              @error="markBlogThumbFailed(b.url)"
            />
            <div v-else class="rms-blog-cover">
              <span class="rms-blog-cover-mark">N</span>
              <span class="rms-blog-cover-name">{{ b.blogger || '네이버 블로그' }}</span>
            </div>
            <span class="rms-src rms-src--blog rms-src--overlay">네이버 블로그</span>
          </a>
          <div class="rms-body">
            <h4 class="rms-card-title">{{ b.title }}</h4>
            <div class="rms-meta">
              <span>{{ b.blogger }}</span>
              <span v-if="b.published_at">{{ b.published_at }}</span>
            </div>
            <a :href="b.url" target="_blank" rel="noopener noreferrer" class="rms-card-btn">
              블로그 원문 보기 ↗
            </a>
          </div>
        </article>
      </div>

      <div v-else class="rms-fallback">
        <p class="rms-fallback-text">
          광고·쇼츠를 제외한 정제 키워드(<strong>{{ activeData.normalized_queries?.youtube }}</strong>)로 바로 실사용 리뷰를 확인해 보세요.
        </p>
        <div class="rms-fallback-links">
          <a
            v-if="activeData.search_links?.youtube_search_url"
            :href="activeData.search_links.youtube_search_url"
            target="_blank"
            rel="noopener noreferrer"
            class="rms-link-btn rms-link-btn--yt"
          >
            ▶ YouTube 정식 리뷰 검색 ↗
          </a>
          <a
            v-if="activeData.search_links?.naver_blog_search_url"
            :href="activeData.search_links.naver_blog_search_url"
            target="_blank"
            rel="noopener noreferrer"
            class="rms-link-btn rms-link-btn--blog"
          >
            네이버 블로그 후기 검색 ↗
          </a>
        </div>
      </div>
    </template>

    <!-- In-app YouTube Modal -->
    <div v-if="modalVideo" class="rms-modal-bg" role="dialog" aria-modal="true" @click.self="modalVideo = null">
      <div class="rms-modal">
        <div class="rms-modal-head">
          <strong>{{ modalVideo.title }}</strong>
          <button type="button" class="rms-btn" @click="modalVideo = null">닫기 ✕</button>
        </div>
        <div class="rms-player-wrap">
          <iframe
            v-if="safeEmbedUrl"
            :src="safeEmbedUrl"
            :title="modalVideo.title"
            frameborder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
          />
        </div>
        <div class="rms-modal-foot">
          <span>{{ modalVideo.channel }}</span>
          <a :href="modalVideo.url" target="_blank" rel="noopener noreferrer">YouTube에서 열기 ↗</a>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { fetchPcMediaReviews, fetchDeviceMediaReviews } from '../../api/mediaReviews'

const props = defineProps({
  mode: { type: String, default: 'pc' }, // 'pc' | 'device'
  cpuName: { type: String, default: '' },
  gpuName: { type: String, default: '' },
  usage: { type: String, default: 'gaming' },
  targetGames: { type: Array, default: () => [] },
  displayResolution: { type: String, default: '' },
  quiet: { type: Boolean, default: false },
  category: { type: String, default: '' },
  brand: { type: String, default: '' },
  modelName: { type: String, default: '' }
})

const rootEl = ref(null)
const isVisible = ref(false)
const activeScope = ref('combo')
const loading = ref(false)
const errorMsg = ref('')
const modalVideo = ref(null)
const cacheByKey = ref({})
const failedBlogThumbs = ref({})

function markBlogThumbFailed(url) {
  if (!url) return
  failedBlogThumbs.value = { ...failedBlogThumbs.value, [url]: true }
}

let observer = null
let activeAbort = null

const hasDiscreteGpu = computed(() => Boolean(props.gpuName && !/내장\s*그래픽|igpu|integrated/i.test(props.gpuName)))

const pcTabs = computed(() => {
  if (props.mode !== 'pc') return []
  const tabs = []
  if (hasDiscreteGpu.value) {
    tabs.push({ id: 'combo', label: 'CPU + GPU 조합 벤치마크' })
  }
  if (props.cpuName) {
    tabs.push({ id: 'cpu', label: `CPU · ${props.cpuName}` })
  }
  if (hasDiscreteGpu.value) {
    tabs.push({ id: 'gpu', label: `GPU · ${props.gpuName}` })
  }
  return tabs
})

const sectionTitle = computed(() => {
  if (props.mode === 'device') {
    return `${props.modelName || '선택 기기'} 실사용 리뷰`
  }
  return '추천된 CPU · GPU 실성능 영상 및 후기'
})

const sectionSubtitle = computed(() => {
  if (props.mode === 'device') {
    return '광고·쇼츠를 제외하고 실제 사용기와 비교 리뷰만 모았습니다.'
  }
  return '선택하신 용도와 핵심 부품에 맞춘 벤치마크 영상과 실사용 블로그 후기입니다.'
})

const targetSignature = computed(() => {
  if (props.mode === 'device') {
    return `device:${props.category}:${props.brand}:${props.modelName}`
  }
  return `pc:${props.cpuName}:${props.gpuName}:${props.usage}:${(props.targetGames || []).join(',')}:${props.displayResolution}:${props.quiet}`
})

function scopeCacheKey(scope) {
  return `${targetSignature.value}|${scope}`
}

const activeData = computed(() => cacheByKey.value[scopeCacheKey(activeScope.value)] || null)

const safeEmbedUrl = computed(() => {
  const vid = modalVideo.value?.video_id
  if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) return ''
  return `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`
})

function openVideoModal(video) {
  if (!video?.video_id || !/^[A-Za-z0-9_-]{11}$/.test(video.video_id)) return
  modalVideo.value = video
}

async function loadScope(scope, force = false) {
  const key = scopeCacheKey(scope)
  if (!force && cacheByKey.value[key]) {
    errorMsg.value = ''
    return
  }
  if (props.mode === 'pc' && !props.cpuName && !props.gpuName) return
  if (props.mode === 'device' && !props.modelName) return

  if (activeAbort) activeAbort.abort()
  activeAbort = new AbortController()
  loading.value = true
  errorMsg.value = ''
  try {
    const res = props.mode === 'device'
      ? await fetchDeviceMediaReviews({ category: props.category, brand: props.brand, model: props.modelName }, activeAbort.signal)
      : await fetchPcMediaReviews({
          cpu: props.cpuName,
          gpu: hasDiscreteGpu.value ? props.gpuName : '',
          scope,
          usage: props.usage,
          games: props.targetGames,
          resolution: props.displayResolution,
          quiet: props.quiet
        }, activeAbort.signal)
    if (res?.data) {
      cacheByKey.value = { ...cacheByKey.value, [key]: res.data }
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      errorMsg.value = err?.message || '리뷰 정보를 불러오지 못했습니다.'
    }
  } finally {
    loading.value = false
  }
}

function selectScope(scope) {
  activeScope.value = scope
  loadScope(scope, false)
}

watch(targetSignature, () => {
  activeScope.value = props.mode === 'pc' ? (hasDiscreteGpu.value ? 'combo' : 'cpu') : 'device'
  errorMsg.value = ''
  if (isVisible.value) {
    loadScope(activeScope.value, false)
  }
})

onMounted(() => {
  activeScope.value = props.mode === 'pc' ? (hasDiscreteGpu.value ? 'combo' : 'cpu') : 'device'
  if (typeof IntersectionObserver !== 'undefined' && rootEl.value) {
    observer = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) {
        isVisible.value = true
        loadScope(activeScope.value, false)
        observer?.disconnect()
      }
    }, { rootMargin: '180px 0px' })
    observer.observe(rootEl.value)
  } else {
    isVisible.value = true
    loadScope(activeScope.value, false)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  activeAbort?.abort()
})
</script>

<style scoped>
.rms-wrap {
  margin-top: 22px;
  padding: 20px 22px;
  border-radius: 16px;
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e2e8f0);
  display: grid;
  gap: 14px;
}
.rms-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}
.rms-eyebrow {
  display: block;
  font-size: 11px;
  font-weight: 800;
  color: var(--acc, #2563eb);
  letter-spacing: 0.04em;
  margin-bottom: 3px;
}
.rms-title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  color: var(--text, #0b1324);
}
.rms-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--mute, #64748b);
}
.rms-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.rms-badge.is-live {
  background: rgba(16, 185, 129, 0.14);
  color: var(--sem-ok-ink, #047857);
}
.rms-badge.is-fb {
  background: rgba(37, 99, 235, 0.1);
  color: var(--acc, #2563eb);
}
.rms-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  border-bottom: 1px solid var(--line, #e2e8f0);
  padding-bottom: 10px;
}
.rms-tab {
  border: 1px solid var(--line, #e2e8f0);
  background: transparent;
  color: var(--text2, #334155);
  font-size: 12.5px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 9px;
  cursor: pointer;
}
.rms-tab.active {
  border-color: var(--acc, #2563eb);
  color: var(--acc, #2563eb);
  background: rgba(37, 99, 235, 0.08);
}
.rms-loading,
.rms-error {
  font-size: 13px;
  color: var(--mute, #64748b);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.rms-digest {
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(37, 99, 235, 0.06);
  border: 1px solid rgba(37, 99, 235, 0.16);
}
.rms-digest-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  font-size: 12.5px;
  color: var(--acc, #2563eb);
  margin-bottom: 6px;
}
.rms-digest ul {
  margin: 0;
  padding-left: 18px;
  font-size: 12.5px;
  color: var(--text2, #334155);
  display: grid;
  gap: 3px;
}
.rms-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 12px;
}
.rms-card {
  border: 1px solid var(--line, #e2e8f0);
  border-radius: 12px;
  background: var(--bg, #f8fafc);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.rms-thumb {
  position: relative;
  display: block;
  border: 0;
  padding: 0;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #0f172a;
  cursor: pointer;
  overflow: hidden;
  text-decoration: none;
}
.rms-thumb--blog {
  background: linear-gradient(135deg, #064e3b 0%, #0f172a 100%);
}
.rms-blog-cover {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px;
  color: #ecfdf5;
}
.rms-blog-cover-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #03c75a;
  color: #ffffff;
  font-size: 16px;
  font-weight: 900;
}
.rms-blog-cover-name {
  font-size: 12px;
  font-weight: 700;
  opacity: 0.9;
  max-width: 90%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rms-src--overlay {
  position: absolute;
  left: 8px;
  top: 8px;
  background: rgba(255, 255, 255, 0.94) !important;
  color: #028a3f !important;
}
.rms-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.rms-play-pill {
  position: absolute;
  right: 8px;
  bottom: 8px;
  background: rgba(15, 23, 42, 0.82);
  color: #fff;
  font-size: 10.5px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
}
.rms-src {
  font-size: 10.5px;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
}
.rms-src--yt {
  position: absolute;
  left: 8px;
  top: 8px;
  background: rgba(255, 255, 255, 0.92);
  color: #dc2626;
}
.rms-src--blog {
  background: rgba(3, 199, 90, 0.14);
  color: #028a3f;
}
.rms-body {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1;
}
.rms-card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
  color: var(--text, #0b1324);
}
.rms-snippet {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text2, #334155);
}
.rms-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--mute, #64748b);
}
.rms-card-btn,
.rms-btn {
  margin-top: auto;
  display: inline-block;
  text-align: center;
  text-decoration: none;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--line, #e2e8f0);
  background: var(--card, #ffffff);
  color: var(--text, #0b1324);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.rms-fallback {
  display: grid;
  gap: 10px;
}
.rms-fallback-text {
  margin: 0;
  font-size: 13px;
  color: var(--text2, #334155);
}
.rms-fallback-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.rms-link-btn {
  text-decoration: none;
  padding: 8px 14px;
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 700;
  border: 1px solid var(--line, #e2e8f0);
  background: var(--bg, #f8fafc);
  color: var(--text, #0b1324);
}
.rms-link-btn--yt:hover { border-color: #dc2626; color: #dc2626; }
.rms-link-btn--blog:hover { border-color: #03c75a; color: #028a3f; }
.rms-modal-bg {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 200;
  padding: 16px;
}
.rms-modal {
  width: 100%;
  max-width: 760px;
  border-radius: 16px;
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e2e8f0);
  overflow: hidden;
}
.rms-modal-head,
.rms-modal-foot {
  padding: 12px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  font-size: 13px;
}
.rms-player-wrap {
  aspect-ratio: 16 / 9;
  background: #000;
}
.rms-player-wrap iframe {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
