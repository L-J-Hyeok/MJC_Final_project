<template>
  <section class="editorial section-wrap" :class="'editorial--' + channel">
    <nav class="editorial-nav" aria-label="게시판 메뉴">
      <router-link
        v-for="(item, key) in boards"
        :key="item.path"
        :to="item.path"
        :class="{ 'is-current': channel === key }"
        :aria-current="channel === key ? 'page' : undefined"
      >{{ item.title }}</router-link>
    </nav>

    <header v-if="!articleId" class="editorial-header" :class="{ 'news-masthead': channel === 'news' }">
      <div>
        <h1>{{ board.title }}</h1>
        <p v-if="channel === 'community'">스마트폰부터 노트북, 이어폰까지. 써 본 기기와 궁금한 점을 나눠보세요.</p>
        <p v-else-if="channel === 'news'">신제품 발표, 소프트웨어 업데이트, IT 업계 소식.</p>
        <p v-else>기기로움의 서비스 변경과 점검 일정을 확인하세요.</p>
      </div>
    </header>

      <router-link v-if="articleId" :to="board.path" class="return-link">← {{ board.title }} 목록</router-link>
      <p v-if="loading" class="editorial-state" role="status">게시물을 불러오는 중입니다.</p>
      <div v-else-if="error" class="editorial-state" role="alert">
        <p>{{ error }}</p>
        <button v-if="!notFound" type="button" @click="load">다시 불러오기</button>
      </div>

      <template v-else-if="article">
        <div class="article-layout" :class="{'has-device': channel === 'community' && article.related_device}">
        <div class="article-main">
        <article class="article-detail surface">
          <div class="article-meta">
            <span>{{ board.categories[article.category] }}</span>
            <strong v-if="channel === 'community'" class="story-author">{{ article.author_name || '작성자 정보 없음' }}</strong>
            <time :datetime="article.created_at || article.published_at">{{ channel === 'community' ? communityTime(article.created_at) : editorialDate(article.published_at) }}</time>
            <template v-if="channel === 'community'"><span>조회 {{ article.view_count ?? '—' }}</span><span>추천 {{ article.recommendation_count ?? '—' }}</span></template>
          </div>
          <h1>{{ article.title }}</h1>

          <p class="article-body"><template v-for="(part,index) in communityBodyParts(comparisonDevice?.body ?? article.body, channel === 'community' ? article.related_device : null)" :key="index"><router-link v-if="part.linked" class="device-hashtag" :to="deviceInfoRoute(article.related_device)">{{ part.text }}</router-link><span v-else>{{ part.text }}</span></template></p>
          <router-link v-if="channel === 'community' && article.related_device" class="device-hashtag" :to="deviceInfoRoute(article.related_device)">{{ article.related_device.hashtag }}</router-link>
          <router-link v-if="comparisonDevice" class="device-hashtag comparison-device-link" :to="comparisonDevice.route">함께 비교한 기기 · {{ comparisonDevice.name }}</router-link>
          <CommunityPhotoGallery v-if="channel === 'community'" :photos="article.photos || []" :title="article.title" />
          <a v-if="safeDeviceLink(article.source_url)" class="return-link" :href="safeDeviceLink(article.source_url)" target="_blank" rel="noopener noreferrer">원문 · 출처 보기 ↗</a>
          <CommunityEditor v-if="channel === 'community'" class="article-management" mode="post" :article="article" @changed="load" />
        </article>
        <CommunityEngagement v-if="channel === 'community'" :article="article" @metrics="Object.assign(article,$event)" />
        <CommunityEditor v-if="channel === 'community'" mode="comments" :article="article" @changed="load" />
        </div>
        <CommunityDeviceCard v-if="channel === 'community' && article.related_device" :device="article.related_device" />
        </div>
      </template>

      <div v-else>
        <CommunityEditor v-if="channel === 'community'" @changed="load" />
        <label v-if="channel === 'news'">제목·본문 검색 <input v-model="search" type="search" maxlength="100" /></label>
        <div class="board-toolbar" :class="{ 'board-toolbar--community': channel === 'community' }">
          <div class="topic-filter" role="group" :aria-label="channel === 'notices' ? '공지 유형' : '주제 필터'">
            <button type="button" :aria-pressed="category === ''" @click="category = ''">전체</button>
            <button v-for="(label, value) in board.categories" :key="value" type="button"
              :aria-pressed="category === value" @click="category = value">{{ label }}</button>
          </div>
          <input v-if="channel === 'community'" v-model="search" class="community-search" type="search"
            maxlength="100" placeholder="게시글 검색" aria-label="게시글 검색" />
        </div>

        <p v-if="!visibleRows.length" class="editorial-state board-empty">{{ emptyMessage }}</p>

        <div v-else-if="channel === 'notices'" class="notice-list surface">
          <details v-for="notice in visibleRows" :key="notice.id" name="site-notices">
            <summary>
              <span class="notice-type" :class="'notice-type--' + notice.level">{{ board.categories[notice.level] }}</span>
              <strong>{{ notice.title }}</strong>
              <time :datetime="notice.created_at">{{ editorialDate(notice.created_at) }}</time>
            </summary>
            <p class="article-body">{{ notice.body }}</p>
          </details>
        </div>

        <section v-else-if="channel === 'community'" class="community-feed" aria-labelledby="community-feed-title">
          <div class="feed-heading"><h2 id="community-feed-title">최근 이야기</h2><small>{{ visibleRows.length }}건 · 최신순</small></div>
          <ol class="story-list">
            <li v-for="post in visibleRows" :key="post.id">
              <router-link :to="board.path + '/' + post.id" class="story-row">
                <span class="story-topic">{{ board.categories[post.category] }}</span>
                <div class="story-content" :class="{ 'has-photo': post.photos?.length }">
                  <div class="story-text">
                    <h3>
                      {{ post.title }}
                    </h3>
                    <p>{{ communityExcerpt(post) }}</p>
                  </div>
                  <img v-if="post.photos?.length" class="story-photo" :src="post.photos[0].src" :alt="post.title + ' 대표 사진'" loading="lazy" @error="$event.target.alt='사진을 불러오지 못했습니다.'" />
                </div>
                <div class="story-meta">
                  <span class="story-author">{{ post.author_name || '작성자 정보 없음' }}</span>
                  <time :datetime="post.created_at">{{ communityTime(post.created_at) }}</time>
                  <span>조회 {{ post.view_count ?? '—' }} · 추천 {{ post.recommendation_count ?? '—' }}</span>
                </div>
                <span aria-hidden="true" class="story-arrow">↗</span>
              </router-link>
            </li>
          </ol>
        </section>

        <section v-else class="news-desk" :class="{ 'single-story': visibleRows.length === 1 }" aria-label="발행 기사">
          <article class="lead-story">
            <router-link :to="board.path + '/' + visibleRows[0].id">
              <div class="article-meta"><span>{{ board.categories[visibleRows[0].category] }}</span><time :datetime="visibleRows[0].published_at">{{ editorialDate(visibleRows[0].published_at) }}</time></div>
              <h2>{{ visibleRows[0].title }}</h2>
              <p>{{ visibleRows[0].excerpt }}</p>
              <span class="lead-action">기사 읽기 <span aria-hidden="true">→</span></span>
            </router-link>
          </article>
          <section v-if="visibleRows.length > 1" class="news-index" aria-labelledby="news-index-title">
            <h2 id="news-index-title">최신 소식</h2>
            <ol>
              <li v-for="post in visibleRows.slice(1)" :key="post.id">
                <router-link :to="board.path + '/' + post.id">
                  <div class="brief-meta"><span>{{ board.categories[post.category] }}</span><time :datetime="post.published_at">{{ editorialDate(post.published_at) }}</time></div>
                  <h3>{{ post.title }}</h3>
                </router-link>
              </li>
            </ol>
          </section>
        </section>
      </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchEditorial, fetchPublicAnnouncements } from '../api/admin'
import { boards, editorialDate } from '../data/editorial'
import CommunityEditor from '../components/CommunityEditor.vue'
import CommunityPhotoGallery from '../components/CommunityPhotoGallery.vue'
import CommunityEngagement from '../components/CommunityEngagement.vue'
import CommunityDeviceCard from '../components/CommunityDeviceCard.vue'
import {communityTime,communityBodyParts,communityComparisonDevice,communityExcerpt,deviceInfoRoute} from '../utils/communityPresentation'
import { safeDeviceLink } from '../utils/deviceDetail'

const props = defineProps({ channel: { type: String, required: true } })
const route = useRoute()
const board = computed(() => boards[props.channel])
const articleId = computed(() => route.params.id || '')
const rows = ref([])
const article = ref(null)
const comparisonDevice = computed(() => props.channel === 'community' && article.value?.category === 'compare'
  ? communityComparisonDevice(article.value.body)
  : null)
const category = ref('')
const search = ref('')
const loading = ref(false)
const error = ref('')
const notFound = ref(false)
const visibleRows = computed(() => {
  const searched = rows.value.filter(row => !search.value.trim() || (row.title + ' ' + (row.body || row.excerpt)).toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))
  const filtered = category.value
    ? searched.filter(row => (row.category || row.level) === category.value)
    : searched
  if (props.channel !== 'community') return filtered
  return filtered
})
const emptyMessage = computed(() => {
  if (props.channel === 'notices') return category.value ? '이 유형에 공개된 공지가 없습니다.' : '현재 공개된 공지가 없습니다.'
  if (props.channel === 'community' && search.value.trim()) return '검색 조건에 맞는 게시글이 없습니다.'
  if (category.value) return '이 주제에 공개된 게시물이 없습니다.'
  return props.channel === 'news' ? '아직 발행된 뉴스가 없습니다.' : '아직 공개된 이야기가 없습니다.'
})
const retry = ref(0)

function load() { retry.value++ }

watch(() => [props.channel, articleId.value, retry.value], async ([channel, id], previous, onCleanup) => {
  if (channel !== previous?.[0]) {
    category.value = ''
    search.value = ''
  }
  rows.value = []
  article.value = null
  error.value = ''
  notFound.value = false
  loading.value = true
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  try {
    const response = channel === 'notices' ? await fetchPublicAnnouncements(controller.signal) : await fetchEditorial(channel, id, controller.signal)
    if (controller.signal.aborted) return
    if (id) article.value = response.data
    else rows.value = response.data
  } catch (err) {
    if (controller.signal.aborted) return
    notFound.value = err.status === 404
    error.value = notFound.value ? '공개된 게시물을 찾을 수 없습니다.' : '게시물을 불러오지 못했습니다.'
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })
</script>

<style scoped>
.story-content.has-photo { display:grid; grid-template-columns:minmax(0,1fr) 84px; gap:4px 14px; align-items:center; }
.story-text { min-width:0; }
.story-photo { width:84px; height:64px; object-fit:contain; padding:4px; border:1px solid var(--line); border-radius:10px; background:var(--fill,var(--card)); display:block; }
.device-hashtag{display:inline-block;margin:0 0 4px;color:var(--acc);font-weight:650;overflow-wrap:anywhere}.device-hashtag:hover{text-decoration:underline}
.comparison-device-link{display:table}
.article-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;margin-top:24px}.article-layout.has-device{grid-template-columns:minmax(0,1fr) 300px}.article-main{min-width:0}.story-meta{display:flex;flex-direction:column;align-items:flex-start;gap:5px}.article-meta{flex-wrap:wrap}
@media(max-width:850px){.article-layout.has-device{grid-template-columns:minmax(0,1fr)}}
.editorial { max-width:1240px; padding-top:36px; padding-bottom:80px; }
.editorial-nav {
  display: flex;
  align-items: stretch;
  gap: clamp(14px, 2vw, 24px);
  border-bottom:1px solid var(--divider,var(--line));
}
.editorial-nav a {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding-inline: 4px;
  white-space: nowrap;
  color: var(--mute,var(--muted));
  font-size: clamp(12px, 2vw, 14px);
}
.editorial-nav a:hover,.editorial-nav .is-current { color:var(--text,var(--ink)); }
.editorial-nav .is-current { box-shadow:inset 0 -2px var(--acc,#0077ff); font-weight:750; }
.editorial-header { display:flex; justify-content:space-between; align-items:end; gap:16px 28px; flex-wrap:wrap; margin:32px 0 28px; }
.editorial-header h1 { font-size:clamp(32px,5vw,58px); letter-spacing:-.025em; line-height:1.15; }
.editorial-header p { color:var(--mute,var(--muted)); font-size:15px; margin-top:12px; }
.news-masthead { border-bottom:2px solid var(--acc,#0077ff); padding-bottom:24px; margin-bottom:20px; }
.news-masthead h1 { font-size:clamp(38px,6vw,68px); }
.board-toolbar,.feed-heading { display:flex; justify-content:space-between; align-items:center; gap:12px 18px; flex-wrap:wrap; }
.board-toolbar { margin-bottom:20px; }
.board-toolbar--community { display:grid; grid-template-columns:auto minmax(0,1fr); }
.community-search {
  justify-self:end;
  width:min(100%, 460px);
  min-width:0;
  min-height:44px;
  padding:10px 12px;
  border:1px solid var(--line2);
  border-radius:10px;
  background:var(--surface-white);
  color:var(--text);
  caret-color:currentColor;
  font:inherit;
  font-size:14px;
}
.community-search::placeholder { color:var(--text-sub); opacity:1; }
.community-search:focus-visible { outline:2px solid var(--acc2); outline-offset:2px; }
.editorial--notices .board-toolbar { padding-top:2px; }
.topic-filter { display:flex; flex-wrap:wrap; gap:6px; }
.topic-filter button { min-height:38px; padding:7px 13px; border-radius:9px; color:var(--mute,var(--muted)); font-size:13px; }
.topic-filter button:hover { color:var(--text,var(--ink)); }
.topic-filter [aria-pressed="true"] { background:color-mix(in srgb,var(--acc) 15%,transparent); color:var(--text,var(--ink)); font-weight:700; }
.surface,.editorial-state { background:var(--card,var(--panel)); border:1px solid var(--divider,var(--line)); border-radius:18px; }
.development-note,.feed-heading small { font-size:12px; color:var(--mute,var(--muted)); }
.development-note strong { color:var(--text,var(--ink)); font-weight:650; }
.feed-heading { padding:14px 0; border-bottom:1px solid var(--divider,var(--line)); }
.feed-heading h2,.news-index h2 { font-size:17px; letter-spacing:-.02em; }
.story-list,.news-index ol { list-style:none; margin:0; padding:0; }
.story-row { display:grid; grid-template-columns:minmax(105px,.15fr) minmax(0,1fr) auto auto; align-items:center; gap:12px 20px; padding:19px 10px; border-bottom:1px solid var(--divider,var(--line)); }
.story-row:hover { background:color-mix(in srgb,var(--acc) 6%,transparent); }
.story-topic { color:var(--acc,#0077ff); font-size:12px; font-weight:720; }
.story-content h3,.news-index h3 { font-size:17px; letter-spacing:-.02em; overflow-wrap:anywhere; }
.story-content p,.lead-story p { color:var(--mute,var(--muted)); font-size:14px; overflow-wrap:anywhere; }
.story-content p { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:4px; }
.story-meta,.brief-meta { color:var(--mute,var(--muted)); font-size:12px; }
.story-meta { display:grid; justify-items:end; gap:2px; }
.story-author { color:var(--text2,var(--ink)); }
.story-comment-count { display:inline-block; margin-inline-start:3px; color:var(--acc,var(--blue)); font-size:13px; }
.story-arrow,.return-link { color:var(--acc,#0077ff); }
.board-empty { text-align:left; padding:30px 18px; }
.editorial--community .board-empty { border-width:1px 0; border-radius:0; background:transparent; }
.editorial--news .board-empty { border-left:3px solid var(--acc,#0077ff); }
.news-desk { display:grid; grid-template-columns:minmax(0,1.55fr) minmax(0,1fr); gap:clamp(20px,3vw,40px); align-items:start; }
.news-desk.single-story { grid-template-columns:minmax(0,1fr); }
.lead-story { border:1px solid var(--divider,var(--line)); border-radius:18px; background:color-mix(in srgb,var(--acc) 10%,var(--card,var(--bg))); }
.lead-story a { display:block; padding:clamp(24px,4vw,46px); border-radius:inherit; }
.lead-story h2 { font-size:clamp(25px,4vw,43px); line-height:1.22; letter-spacing:-.045em; overflow-wrap:anywhere; margin:17px 0 9px; }
.lead-action { display:inline-flex; gap:10px; align-items:center; margin-top:24px; color:var(--acc,#0077ff); font-weight:700; font-size:14px; }
.lead-story a:hover h2,.news-index a:hover h3 { color:var(--acc,#0077ff); }
.news-index h2 { border-bottom:1px solid var(--divider,var(--line)); padding:10px 0 14px; }
.news-index a { display:block; padding:15px 0; border-bottom:1px solid var(--divider,var(--line)); }
.brief-meta { display:flex; gap:9px; margin-bottom:5px; }
.brief-meta span { color:var(--acc,#0077ff); font-weight:700; }
.article-meta { display:flex; align-items:center; gap:10px; color:var(--mute,var(--muted)); font-size:12px; }
.article-meta span { color:var(--text,var(--ink)); background:color-mix(in srgb,var(--acc) 18%,transparent); border-radius:20px; padding:3px 9px; font-weight:680; }
.article-detail { padding:clamp(20px,5vw,52px); max-width:850px; }
.article-detail h1 { font-size:clamp(24px,3vw,40px); margin:16px 0; overflow-wrap:anywhere; }
.article-body { white-space:pre-wrap; overflow-wrap:anywhere; color:var(--text,var(--ink)); }
.return-link { display:inline-block; margin:12px 0; font-size:14px; font-weight:650; }
.notice-list details+details { border-top:1px solid var(--divider,var(--line)); }
.notice-list summary {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto 12px;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  list-style: none;
  cursor: pointer;
}
.notice-list summary::-webkit-details-marker { display:none; }
.notice-list summary:hover strong { color:var(--acc,#0077ff); }
.notice-list summary::after {
  content:'';
  justify-self:center;
  width:7px;
  height:7px;
  border:solid var(--mute,var(--muted));
  border-width:0 1.5px 1.5px 0;
  transform:translateY(-2px) rotate(45deg);
}
.notice-list details[open] summary::after { transform:translateY(2px) rotate(225deg); }
.notice-type {
  justify-self: start;
  border-radius: 20px;
  background: color-mix(in srgb,var(--acc) 15%,transparent);
  padding: 3px 9px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.notice-type--notice { background:color-mix(in srgb,#ffb547 21%,transparent); }
.notice-type--maintenance { background:color-mix(in srgb,#8f7af4 23%,transparent); }
.notice-list summary strong { overflow-wrap:anywhere; }
.notice-list time { color:var(--mute,var(--muted)); white-space:nowrap; font-size:12px; font-variant-numeric:tabular-nums; text-align:right; }
.notice-list .article-body { max-width:80ch; padding:6px 24px 20px 84px; }
.editorial-state { text-align:center; padding:36px 20px; color:var(--mute,var(--muted)); }
.editorial-state button { margin-top:10px; text-decoration:underline; }
@media(max-width:700px) {
  .news-desk { grid-template-columns:1fr; }
  .editorial-header { margin:24px 0; }
  .story-row { grid-template-columns:minmax(0,1fr) auto; gap:5px 10px; padding:15px 4px; }
  .story-content { grid-column:1/-1; }
  .story-meta { grid-row:1; grid-column:2; display:flex; flex-wrap:wrap; justify-content:flex-end; column-gap:7px; }
  .story-arrow { display:none; }
  .notice-list summary { grid-template-columns:auto minmax(0,1fr) 12px; column-gap:10px; row-gap:4px; padding:14px; }
  .notice-list summary::after { grid-column:3; grid-row:1; }
  .notice-list time { grid-column:2; text-align:left; }
  .notice-list .article-body { padding:2px 14px 16px; }
}
@media(max-width:580px) {
  .board-toolbar--community { grid-template-columns:minmax(0,1fr); }
  .community-search { width:100%; font-size:16px; }
}
@media(max-width:480px) {
  .editorial-nav { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
  .topic-filter { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); width:100%; gap:4px; }
  .topic-filter button { padding-inline:3px; font-size:clamp(11px,3.1vw,13px); white-space:nowrap; }
}

.editorial--community .article-layout:not(.has-device){max-width:900px;margin-inline:auto}
.editorial--community .article-detail{padding:28px 30px;max-width:none;width:100%}
.editorial--community .article-detail h1{font-size:28px;line-height:1.35;letter-spacing:-.025em;margin:14px 0 18px;font-weight:720}
.editorial--community .article-body{font-size:15px;line-height:1.85;margin:0 0 18px}
.editorial--community .article-meta{font-size:12px;gap:8px 10px;line-height:1.6}
.editorial--community .article-meta span:not(:first-child){background:transparent;color:var(--muted);font-weight:500;padding:0}
.editorial--community .article-meta strong{font-weight:600}
@media(max-width:600px){.editorial--community .article-detail{padding:20px 18px}.editorial--community .article-detail h1{font-size:23px}.editorial--community .article-body{font-size:15px;line-height:1.8}}
.article-management{margin-top:24px;padding-top:14px;border-top:1px solid var(--line);text-align:right}.article-management:empty{display:none}.article-management :deep(form){text-align:left}.article-management :deep(button){font-size:12px}.article-management :deep(form:focus-within){scroll-margin-top:100px}@media(max-width:600px){.article-management{margin-top:18px}.article-management :deep(button){min-height:36px}}
</style>
