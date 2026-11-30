<template>
  <section v-if="article" class="related-news" aria-labelledby="related-news-title">
    <h2 id="related-news-title">관련 뉴스</h2>
    <router-link class="news-card" :to="'/news/' + encodeURIComponent(article.id)">
      <NewsArticleImage :key="article.id" :article="cardArticle" class="news-cover" />
      <div class="news-card-content">
        <h3>{{ article.title }}</h3>
        <p v-if="article.excerpt">{{ article.excerpt }}</p>
        <span>기사 읽기 <span aria-hidden="true">↗</span></span>
      </div>
    </router-link>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { fetchEditorial } from '../api/admin'
import NewsArticleImage from './NewsArticleImage.vue'
import { relatedDeviceNews, safeDeviceLink } from '../utils/deviceDetail'
import { mergeNewsArticles } from '../utils/newsEditorial'

const props = defineProps({ model: { type: Object, required: true } })
const rows = ref(mergeNewsArticles())
const article = computed(() => {
  const { category, model_id } = props.model
  return relatedDeviceNews(rows.value, category, model_id)[0]
})
const cardArticle = computed(() => {
  const { category, image_url, model_id, model_name } = props.model
  const linkedModel = article.value.related_devices.find(device =>
    device.category === category && String(device.model_id) === String(model_id))
  const url = safeDeviceLink(image_url, true) || safeDeviceLink(linkedModel?.image_url, true)
  return {
    ...article.value,
    related_devices: [],
    photo: url ? { url, title: model_name, kind: 'product' } : null,
  }
})

watch(() => [props.model.category, props.model.model_id], async (_, previous, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  try {
    const { data } = await fetchEditorial('news', undefined, controller.signal)
    if (!controller.signal.aborted && Array.isArray(data)) rows.value = mergeNewsArticles(data)
  } catch {
    // Bundled news is still available when the news API fails.
  }
}, { immediate: true })
</script>

<style scoped>
.related-news { min-width: 0; }
.related-news h2 { margin: 0 0 10px; font-size: 17px; color: var(--text); }
.news-card { display: block; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--surface-white); color: var(--text); text-decoration: none; }
.news-cover { min-height: 0; aspect-ratio: 16 / 9; }
.news-cover :deep(img) { padding: 10px 14px; }
.news-cover :deep(figcaption) { padding: 6px 10px; }
.news-card-content { display: grid; gap: 8px; padding: 14px 16px 16px; }
.news-card h3 { margin: 0; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
.news-card p { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; margin: 0; color: var(--text-sub); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.news-card-content > span { color: var(--acc2, var(--text)); font-size: 12px; font-weight: 650; }
.news-card:hover h3 { text-decoration: underline; text-underline-offset: 3px; }
.news-card:focus-visible { outline: 2px solid var(--text); outline-offset: 3px; }
</style>
