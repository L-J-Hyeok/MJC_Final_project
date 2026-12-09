<template>
  <section class="news-page">
    <nav class="news-nav" aria-label="소식 메뉴">
      <router-link to="/community">기기 이야기</router-link>
      <router-link to="/news" aria-current="page">IT 뉴스</router-link>
      <router-link to="/notices">공지사항</router-link>
    </nav>

    <template v-if="!route.params.id">
      <NewsHeadlines v-if="hero.length" :items="hero" :labels="labels" @photo-unavailable="excludeHeadlinePhoto" />
      <header v-else class="news-intro">
        <h1>IT 뉴스</h1>
        <p>새로운 기기와 소프트웨어 업데이트 소식을 전합니다.</p>
      </header>

      <section id="news-feed" aria-labelledby="feed-heading">
        <div class="feed-heading">
          <h2 id="feed-heading">기사 목록</h2>
          <span>{{ filtered.length }}개 기사</span>
        </div>
        <div class="news-tools">
          <label>
            <span>기사 검색</span>
            <input v-model="search" type="search" placeholder="제목, 요약, 관련 기기 검색" maxlength="100">
          </label>
          <label class="related-filter">
            <input v-model="relatedOnly" type="checkbox">
            관련 기기 있는 기사
          </label>
        </div>
        <div class="news-filters" role="group" aria-label="제품군 필터">
          <button v-for="(label, key) in { all: '전체', ...labels }" :key="key" type="button" :aria-pressed="category === key" @click="category = key">{{ label }}</button>
        </div>
        <p v-if="loading && !rows.length" class="news-state" role="status">소식을 불러오고 있습니다.</p>
        <div v-else-if="error" class="news-state" role="alert">
          <p>{{ error }}</p>
          <button type="button" @click="retry++">다시 불러오기</button>
        </div>
        <p v-else-if="!filtered.length" class="news-state">
          {{ rows.length ? '검색 조건에 맞는 기사가 없습니다.' : '아직 공개된 IT 뉴스가 없습니다.' }}
        </p>
        <p v-if="feedNotice" class="feed-notice" role="status">{{ feedNotice }} <button type="button" @click="retry++">다시 불러오기</button></p>

        <div v-if="feedRows.length" class="news-grid">
          <article v-for="item in feedRows.slice(0, limit)" :key="item.id" class="news-card">
            <router-link :to="articlePath(item)" class="news-card-link">
              <div class="news-card-copy">
                <div class="source-line">
                  <span>{{ item.publisher || sourceHost(item) }}</span>
                  <time v-if="item.source_published_on" :datetime="item.source_published_on">{{ date(item.source_published_on) }}</time>
                </div>
                <h3>{{ item.title }}</h3>
                <p>{{ intro(item) }}</p>
                <span v-if="item.related_devices?.length" class="device-badge">관련 기기 {{ item.related_devices.length }}개</span>
              </div>
              <NewsArticleImage :article="item" editorial hide-caption class="feed-photo" />
            </router-link>
          </article>
        </div>
        <button v-if="limit < feedRows.length" type="button" class="more-news" @click="limit += pageSize">기사 더 보기</button>
      </section>
    </template>

    <template v-else>
      <router-link class="back-link" to="/news">← IT 뉴스 목록</router-link>
      <p v-if="loading" class="news-state" role="status">기사를 불러오고 있습니다.</p>
      <div v-else-if="error" class="news-state" role="alert">
        <p>{{ error }}</p>
        <button v-if="retryable" type="button" @click="retry++">다시 시도</button>
      </div>
      <article v-else-if="article" class="news-detail">
        <div class="eyebrow">{{ labels[article.product_category] || 'IT 뉴스' }}</div>
        <h1>{{ article.title }}</h1>
        <p v-if="lead" class="article-lead">{{ lead }}</p>
        <p class="detail-source">
          {{ article.publisher || sourceHost(article) }}
          <template v-if="article.source_published_on">
            · 원문 발행 <time :datetime="article.source_published_on">{{ date(article.source_published_on) }}</time>
          </template>
        </p>
        <NewsArticleImage :article="article" editorial eager class="detail-photo" />
        <div class="detail-body">
          <template v-for="(block, index) in articleBlocks" :key="index">
            <h2 v-if="block.heading">{{ block.heading }}</h2>
            <p v-else>{{ block.text }}</p>
          </template>
        </div>
        <section v-if="article.related_devices?.length" class="related-devices"
          :class="{ 'three-across': article.related_devices.length === 3 }">
          <h2>기사 속 기기</h2>
          <CommunityDeviceCard v-for="device in article.related_devices" :key="device.category + ':' + device.model_id + ':' + (device.variant_id || '')" :device="device" />
        </section>
        <footer v-if="sourceUrl" class="article-sources">
          <h2>출처와 원문</h2>
          <a :href="sourceUrl" target="_blank" rel="noopener noreferrer">원문에서 확인하기 ↗</a>
          <p v-if="article.source_title">{{ article.source_title }}</p>
        </footer>
        <small v-if="article.published_at" class="registration-date">서비스 공개일 {{ date(article.published_at) }}</small>
      </article>
    </template>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchEditorial, fetchNewsPhotos } from '../api/admin'
import CommunityDeviceCard from '../components/CommunityDeviceCard.vue'
import NewsHeadlines from '../components/NewsHeadlines.vue'
import NewsArticleImage from '../components/NewsArticleImage.vue'
import bundledPhotos from '../data/news-photos.json'
import { selectHeadlineStories } from '../utils/headlineRotation'
import { findEditionArticle, isNewsArticle, mergeNewsArticles, mixNewsFeedPhotos, withNewsSummary } from '../utils/newsEditorial'
import { indexEditorialPhotos, withEditorialPhoto } from '../utils/newsPhotography'
import { safeDeviceLink } from '../utils/deviceDetail'

const labels = { smartphone: '스마트폰', tablet: '태블릿', laptop: '노트북', smartwatch: '스마트워치', earbuds: '이어폰', speaker: '스피커', pc: 'PC·부품', industry: '산업·기술' }
const route = useRoute()
const remoteRows = ref([])
const selected = ref(null)
const photos = ref(new Map())
const unavailableHeadlinePhotos = ref(new Set())
const rows = computed(() => mergeNewsArticles(remoteRows.value).map(item => withEditorialPhoto(item, photos.value)))
const article = computed(() => selected.value && withEditorialPhoto(selected.value, photos.value))
const loading = ref(false)
const error = ref('')
const retryable = ref(false)
const feedNotice = ref('')
const retry = ref(0)
const search = ref('')
const category = ref('all')
const relatedOnly = ref(false)
const pageSize = 6
const limit = ref(pageSize)
const dateFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium' })

const articlePath = item => '/news/' + encodeURIComponent(item.id)
const sourceHost = item => { try { return new URL(item.source_url).hostname } catch { return '출처 확인' } }
const date = value => {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? dateFormat.format(timestamp) : '날짜 정보 없음'
}
const intro = item => (item.body || '').replace(/\r\n/g, '\n').split(/\n\s*\n/)
  .map(paragraph => paragraph.trim()).filter(paragraph => paragraph && !paragraph.startsWith('## '))
  .slice(0, 2).join(' ') || item.excerpt || ''
const hero = computed(() => selectHeadlineStories(rows.value.filter(item =>
  item.editorial_photo && !unavailableHeadlinePhotos.value.has(item.editorial_photo.url)), 6))

function excludeHeadlinePhoto(url) {
  unavailableHeadlinePhotos.value.add(url)
}
const filtered = computed(() => {
  const term = search.value.trim().toLocaleLowerCase()
  return rows.value.filter(item => {
    if (category.value !== 'all' && item.product_category !== category.value) return false
    if (relatedOnly.value && !item.related_devices?.length) return false
    return [item.title, item.excerpt, item.body, ...(item.related_devices || []).map(device => device.name)]
      .join(' ').toLocaleLowerCase().includes(term)
  })
})
const feedRows = computed(() => search.value.trim() || category.value !== 'all' || relatedOnly.value
  ? filtered.value
  : mixNewsFeedPhotos(filtered.value.filter(item => !hero.value.some(featured => featured.id === item.id)), pageSize))
const articleBlocks = computed(() => (article.value?.body || '').split(/\n\s*\n/).filter(Boolean)
  .map(text => text.startsWith('## ') ? { heading: text.slice(3) } : { text }))
const lead = computed(() => {
  const excerpt = article.value?.excerpt?.trim()
  if (!excerpt || articleBlocks.value[0]?.text?.startsWith(excerpt.replace(/(?:…|\.\.\.)$/, ''))) return ''
  return excerpt
})
const sourceUrl = computed(() => safeDeviceLink(article.value?.source_url))

watch(() => [route.params.id, retry.value], async ([id], previous, onCleanup) => {
  const controller = new AbortController()
  const { signal } = controller
  onCleanup(() => controller.abort())
  loading.value = true
  error.value = ''
  retryable.value = false
  feedNotice.value = ''
  selected.value = null
  unavailableHeadlinePhotos.value.clear()

  const photographRequest = fetchNewsPhotos(signal).then(({ data }) => {
    if (!signal.aborted) photos.value = indexEditorialPhotos(data)
  }).catch(err => {
    // A front-end preview may still be using an older server without the photo route.
    if (!signal.aborted) photos.value = indexEditorialPhotos(err.status === 404 ? bundledPhotos : [])
  })

  try {
    if (!id) {
      const { data } = await fetchEditorial('news', undefined, signal)
      if (!signal.aborted && Array.isArray(data)) remoteRows.value = data
      return
    }

    const bundled = findEditionArticle(id)
    const item = bundled || (!String(id).startsWith('guide-') && (await fetchEditorial('news', id, signal)).data)
    if (signal.aborted) return
    if (isNewsArticle(item)) selected.value = withNewsSummary(item)
    else error.value = '기사가 없거나 현재 공개되지 않았습니다.'
  } catch (err) {
    if (signal.aborted) return
    if (!id && rows.value.length) feedNotice.value = '일부 소식을 불러오지 못했습니다.'
    else if (err.status === 404) error.value = '기사가 없거나 현재 공개되지 않았습니다.'
    else {
      error.value = '뉴스를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'
      retryable.value = true
    }
  } finally {
    if (!signal.aborted) loading.value = false
    await photographRequest
  }
}, { immediate: true })

watch([search, category, relatedOnly], () => { limit.value = pageSize })
</script>

<style scoped>
.news-page { box-sizing: border-box; width: 100%; max-width: 1200px; min-width: 0; margin: 0 auto; padding: 30px 28px 88px; color: var(--text); }
.news-nav { display: flex; flex-wrap: wrap; gap: 12px 24px; padding-bottom: 12px; border-bottom: 1px solid var(--line); font-size: 13px; }
.news-nav a { color: var(--text-sub); text-decoration: none; padding-bottom: 10px; }
.news-nav a:hover, .news-nav [aria-current] { color: var(--text); }
.news-nav [aria-current] { box-shadow: inset 0 -2px var(--acc, #0077ff); font-weight: 700; }
.news-intro { padding: 36px 0; }
.news-intro h1 { margin: 0 0 12px; font-size: clamp(32px, 5vw, 48px); letter-spacing: -.04em; }
.news-intro p { margin: 0; color: var(--text-sub); }
.feed-heading { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px 16px; margin-bottom: 18px; }
.feed-heading h2 { margin: 0; font-size: 24px; letter-spacing: -.035em; }
.feed-heading > span { color: var(--text-sub); font-size: 13px; }
.news-tools { display: flex; flex-wrap: wrap; align-items: end; gap: 12px 24px; }
.news-tools label:first-child { flex: 1 1 250px; min-width: 0; }
.news-tools label > span { display: block; margin-bottom: 6px; color: var(--text-sub); font-size: 13px; }
.news-tools input[type='search'] { width: 100%; min-height: 44px; padding: 10px 12px; border: 1px solid var(--line2); border-radius: 10px; background: var(--surface-white); color: var(--text); }
.news-tools input::placeholder { color: var(--text-sub); }
.related-filter { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; font-size: 13px; cursor: pointer; }
.related-filter input { width: 16px; height: 16px; accent-color: var(--acc, #0077ff); color-scheme: dark light; cursor: pointer; }
.news-filters { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 22px; }
.news-page button { min-height: 38px; padding: 7px 13px; border: 1px solid var(--line2); border-radius: 9px; background: var(--surface-white); color: var(--text); cursor: pointer; }
.news-filters button { border: 0; background: transparent; color: var(--text-sub); }
.news-filters button:hover { color: var(--text); }
.news-filters [aria-pressed='true'] { background: color-mix(in srgb, var(--acc, #0077ff) 15%, transparent); color: var(--acc2, var(--acc, #0077ff)); font-weight: 700; }
.news-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: stretch; gap: 20px; }
.news-card { display: flex; min-width: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 16px; background: var(--surface-white); }
.news-card:last-child:nth-child(odd) { grid-column: 1 / -1; }
.news-card-link { display: flex; flex: 1; min-width: 0; min-height: 260px; align-items: flex-start; gap: 18px; padding: 22px; color: inherit; text-decoration: none; }
.news-card-link:focus-visible { outline-offset: -4px; }
.news-card-link:hover h3 { text-decoration: underline; text-underline-offset: 3px; }
.news-card-copy { display: flex; flex: 1; flex-direction: column; align-self: stretch; min-width: 0; gap: 10px; }
.news-card-link .feed-photo { flex: none; width: clamp(120px, 14vw, 176px); aspect-ratio: 3 / 2; border-radius: 10px; background: transparent; }
.news-card-link .feed-photo :deep(img) { height: 100%; object-fit: contain; }
.source-line { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 10px; color: var(--text-sub); font-size: 12px; }
.news-card h3, .news-card p { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
.news-card h3 { margin: 0; font-size: 18px; line-height: 1.5; -webkit-line-clamp: 3; }
.news-card p { margin: 0; color: var(--text-sub); font-size: 14px; line-height: 1.75; -webkit-line-clamp: 5; }
.device-badge { margin-top: auto; color: var(--acc2); font-size: 12px; }
.news-state, .feed-notice { color: var(--text-sub); font-size: 14px; }
.news-state { padding: 36px 0; text-align: center; }
.feed-notice { margin: 10px 0 16px; }
.more-news { display: block; margin: 22px auto 0; }
.back-link { display: inline-block; margin: 24px 0; color: var(--acc2); }
.news-detail { max-width: 760px; margin: 0 auto; }
.eyebrow { color: var(--acc2); font-size: 13px; font-weight: 700; }
.news-detail h1 { margin: 8px 0 14px; font-size: clamp(25px, 4vw, 39px); line-height: 1.28; letter-spacing: -.035em; }
.article-lead { margin: 0 0 12px; color: var(--text2); font-size: 16px; line-height: 1.7; }
.detail-source, .registration-date, .article-sources p { color: var(--text-sub); font-size: 12px; }
.detail-photo { margin: 22px 0; border: 1px solid var(--line); border-radius: 14px; }
.detail-photo :deep(img) { height: auto; max-height: 520px; }
.detail-photo :deep(figcaption) { padding: 8px 12px; font-size: 12px; }
.detail-body { margin-top: 26px; color: var(--text); font-size: 15px; line-height: 1.85; }
.detail-body p { margin: 0 0 16px; white-space: pre-line; }
.detail-body h2 { margin: 28px 0 8px; font-size: 20px; }
.related-devices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 26px 0; }
.related-devices.three-across { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.related-devices > h2 { grid-column: 1 / -1; margin: 0; font-size: 18px; }
.related-devices :deep(.device-card) { position: static; min-width: 0; padding: 14px; border-color: var(--line); background: var(--surface-white); }
.related-devices :deep(img) { width: 100%; max-height: 120px; object-fit: contain; }
.three-across :deep(.device-card) { display: flex; flex-direction: column; align-self: stretch; }
.three-across :deep(.device-card a) { margin-top: auto; }
.article-sources { margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--line); }
.article-sources h2 { margin: 0 0 8px; font-size: 17px; }
.article-sources a { color: var(--acc2); }
.registration-date { display: block; margin-top: 14px; }
.news-page { overflow-wrap: anywhere; }
.news-page :focus-visible { outline: 2px solid var(--acc2); outline-offset: 3px; }
@media (max-width: 900px) {
  .news-grid { grid-template-columns: minmax(0, 1fr); }
  .news-card-link .feed-photo { width: clamp(160px, 28vw, 240px); }
}
@media (max-width: 580px) {
  .news-page { padding: 20px 16px 54px; }
  .related-devices { grid-template-columns: minmax(0, 1fr); }
  .related-devices.three-across { gap: 6px; }
  .three-across :deep(.device-card) { padding: 8px; border-radius: 12px; }
  .three-across :deep(img) { margin: 8px 0; max-height: 84px; }
  .three-across :deep(.device-card h2) { margin: 6px 0 8px; font-size: 13px; }
  .three-across :deep(.device-card a) { display: grid; place-items: center; min-height: 44px; padding: 6px 3px; font-size: 11px; word-break: keep-all; }
  .news-grid { gap: 16px; }
  .news-card-link { flex-direction: column; min-height: 0; gap: 16px; padding: 18px; }
  .news-card-link .feed-photo { order: -1; width: 100%; max-height: 180px; aspect-ratio: 16 / 9; }
  .news-card h3 { font-size: 17px; }
}
</style>
