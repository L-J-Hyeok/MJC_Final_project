<template>
  <section id="device-news" class="news-section" aria-labelledby="device-news-title" tabindex="-1">
    <div class="section-wrap">
      <header class="news-heading">
        <h2 id="device-news-title">최신 IT기기 뉴스</h2>
        <p>공식 기사 확인일 <time :datetime="catalog.checkedOn">{{ formatDate(catalog.checkedOn) }}</time></p>
      </header>

      <div class="news-grid">
        <article v-for="article in articles" :key="article.id" class="news-card">
          <p class="news-meta">
            <span>{{ article.category }}</span>
            <time :datetime="article.publishedOn">{{ formatDate(article.publishedOn) }}</time>
          </p>
          <h3>{{ article.title }}</h3>
          <p class="news-summary">{{ article.summary }}</p>
          <a :href="article.sourceUrl" class="news-source" target="_blank" rel="noopener noreferrer"
            :aria-label="`${article.title} — ${article.publisher} 원문 (새 창)`">
            {{ article.publisher }} 원문 <span aria-hidden="true">↗</span>
          </a>
        </article>
      </div>
    </div>
  </section>
</template>

<script setup>
import catalog from '../data/device-news.json'

const articles = [...catalog.articles].sort((a, b) => b.publishedOn.localeCompare(a.publishedOn))

function formatDate(date) {
  return date.replaceAll('-', '.')
}
</script>

<style scoped>
.news-section {
  padding: 64px 0;
  scroll-margin-top: 92px;
  background: #f7f7f8;
  color: #111;
}
.news-heading {
  margin-bottom: 24px;
}
.news-heading h2 {
  font-size: clamp(26px, 3vw, 36px);
  line-height: 1.2;
  letter-spacing: -0.035em;
}
.news-heading p,
.news-meta {
  color: #52525b;
  font-size: 14px;
}
.news-heading p {
  margin-top: 8px;
}
.news-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.news-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 24px;
  border: 1px solid #e5e5e7;
  border-radius: 16px;
  background: #fff;
  word-break: keep-all;
  overflow-wrap: anywhere;
}
.news-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
}
.news-card h3 {
  font-size: 19px;
  line-height: 1.4;
}
.news-summary {
  color: #52525b;
  line-height: 1.55;
}
.news-source {
  align-self: flex-start;
  margin-top: auto;
  padding: 6px 0;
  color: #111;
  font-size: 14px;
  font-weight: 650;
  text-underline-offset: 4px;
}
.news-source:hover {
  color: #52525b;
}
.news-source:focus-visible {
  outline: 2px solid #111;
  outline-offset: 3px;
}
@media (max-width: 680px) {
  .news-section { padding: 44px 0; }
  .news-grid { grid-template-columns: minmax(0, 1fr); }
  .news-card { padding: 20px; }
}
</style>
