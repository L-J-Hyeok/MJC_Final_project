<template>
  <figure v-if="photo && !failed" class="article-photo"
    :class="[editorial ? 'editorial-photo' : 'product-photo', { 'caption-hidden': hideCaption }]">
    <img :src="photo.url" :alt="photo.alt || photo.caption" :loading="eager ? 'eager' : 'lazy'"
      :referrerpolicy="editorial ? 'no-referrer' : undefined" decoding="async" @error="imageFailed">
    <div class="photo-content"><slot /></div>
    <template v-if="!hideCaption">
      <figcaption v-if="editorial" class="editorial-caption">
        <span>{{ photo.caption }}</span>
        <span class="caption-links">
          <a :href="photo.source_url" target="_blank" rel="noopener noreferrer">{{ photo.credit }}</a>
          <a :href="photo.rights_url" target="_blank" rel="noopener noreferrer">사진 이용 조건</a>
        </span>
      </figcaption>
      <figcaption v-else>{{ photo.caption }}</figcaption>
    </template>
  </figure>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { newsPhoto } from '../utils/newsPhotography'
const props = defineProps({
  article: { type: Object, required: true },
  eager: Boolean,
  editorial: Boolean,
  hideCaption: Boolean,
})
const photo = computed(() => props.editorial ? props.article.editorial_photo : newsPhoto(props.article))
const failed = ref(false)
const emit = defineEmits(['unavailable'])
watch(() => photo.value?.url, () => { failed.value = false })

function imageFailed() {
  failed.value = true
  if (photo.value) emit('unavailable', photo.value.url)
}
</script>
<style scoped>
.article-photo { display: grid; grid-template-rows: minmax(0, 1fr) auto; min-height: 0; margin: 0; overflow: hidden; background: var(--fill); color: var(--text-sub); }
.article-photo.caption-hidden { grid-template-rows: minmax(0, 1fr); }
.article-photo img { display: block; width: 100%; height: 100%; min-height: 0; padding: 10px; object-fit: contain; }
.photo-content { grid-row: 2; }
.photo-content:empty { display: none; }
.article-photo figcaption { margin: 0; padding: 5px 10px; font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
.editorial-photo img { padding: 0; }
.editorial-caption { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; }
.caption-links { display: flex; flex-wrap: wrap; gap: 2px 10px; }
.editorial-caption a { color: var(--acc2); text-underline-offset: 2px; }
</style>
