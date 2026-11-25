<template>
  <section
    v-if="photos.length"
    class="photo-gallery"
    :class="galleryLayoutClass"
    aria-label="첨부 사진"
  >
    <div class="photo-grid">
      <button
        v-for="(photo,index) in photos"
        :key="photo.id"
        type="button"
        class="photo-tile"
        :class="{ 'photo-tile--lead': isLeadTile(index) }"
        :aria-label="title + ' · 사진 ' + (index+1) + ' 크게 보기'"
        @click="open(index,$event)"
      >
        <img :src="photo.src" :alt="title + ' · 사진 ' + (index+1)" loading="lazy" decoding="async" @error="fail" />
        <span class="photo-tile-zoom" aria-hidden="true">크게 보기</span>
        <span v-if="photos.length > 1" class="photo-tile-index" aria-hidden="true">{{ index + 1 }} / {{ photos.length }}</span>
      </button>
    </div>
    <dialog ref="dialog" class="photo-dialog" aria-label="첨부 사진 확대" @close="restore" @click="backdrop" @keydown="keys" @touchstart="touchStart" @touchend="touchEnd">
      <header class="gallery-tools">
        <div class="gallery-meta">
          <strong class="gallery-title">{{ title }}</strong>
          <span class="gallery-counter">{{ selected+1 }} / {{ photos.length }}</span>
        </div>
        <div class="gallery-nav">
          <button type="button" :disabled="photos.length<2" @click="step(-1)">이전 사진</button>
          <button type="button" :disabled="photos.length<2" @click="step(1)">다음 사진</button>
          <button type="button" class="gallery-close" autofocus @click="close">닫기</button>
        </div>
      </header>
      <div class="dialog-stage">
        <img v-if="photos[selected]" :src="photos[selected].src" :alt="title + ' · 사진 ' + (selected+1)" @error="fail" />
      </div>
      <div v-if="photos.length > 1" class="dialog-thumbs" role="group" aria-label="사진 선택">
        <button
          v-for="(photo,index) in photos"
          :key="'thumb-' + photo.id"
          type="button"
          class="dialog-thumb"
          :class="{ 'is-active': selected === index }"
          :aria-pressed="selected === index"
          :aria-label="'사진 ' + (index + 1) + ' 보기'"
          @click="selected = index"
        >
          <img :src="photo.src" :alt="''" loading="lazy" @error="fail" />
        </button>
      </div>
    </dialog>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
const props=defineProps({photos:{type:Array,default:()=>[]},title:{type:String,default:'게시글'}});
const selected=ref(0),dialog=ref(null);let trigger,touchX=0;
const galleryLayoutClass=computed(()=>{
  const count=props.photos.length;
  if(count<=1)return 'photo-gallery--single';
  if(count===2)return 'photo-gallery--two';
  return count%2===1?'photo-gallery--odd':'photo-gallery--even';
});
function isLeadTile(index){return index===0 && props.photos.length>=3 && props.photos.length%2===1;}
function open(index,event){selected.value=index;trigger=event.currentTarget;dialog.value.showModal();}
function restore(){trigger?.focus();}
function close(){dialog.value.close();}
function step(delta){if(props.photos.length)selected.value=(selected.value+delta+props.photos.length)%props.photos.length;}
watch(()=>props.photos.map(p=>p.id).join(','),()=>{selected.value=0;if(dialog.value?.open)dialog.value.close();});
function keys(event){if(event.key==='ArrowLeft'){event.preventDefault();step(-1);}if(event.key==='ArrowRight'){event.preventDefault();step(1);}}
function backdrop(event){if(event.target===dialog.value)close();}
function touchStart(event){touchX=event.changedTouches[0].clientX;}
function touchEnd(event){const delta=event.changedTouches[0].clientX-touchX;if(Math.abs(delta)>60)step(delta<0?1:-1);}
function fail(event){event.target.alt='사진을 불러오지 못했습니다.';}
</script>
<style scoped>
.photo-gallery {
  margin: 22px 0 14px;
  min-width: 0;
}
.photo-grid {
  display: grid;
  gap: 12px;
}
.photo-gallery--single .photo-grid {
  grid-template-columns: minmax(0, 1fr);
}
.photo-gallery--two .photo-grid,
.photo-gallery--even .photo-grid,
.photo-gallery--odd .photo-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.photo-tile {
  position: relative;
  width: 100%;
  margin: 0;
  padding: 12px;
  border: 1px solid var(--line, rgba(148, 163, 184, 0.2));
  border-radius: 16px;
  background: var(--fill, rgba(148, 163, 184, 0.06));
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: zoom-in;
  aspect-ratio: 4 / 3;
  transition: border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease;
}
.photo-gallery--single .photo-tile {
  aspect-ratio: auto;
  min-height: 180px;
  max-height: 460px;
  padding: 16px;
}
.photo-tile--lead {
  grid-column: 1 / -1;
  aspect-ratio: 16 / 9;
  max-height: 380px;
}
.photo-tile:hover {
  border-color: var(--acc, #0077ff);
  background: var(--fill2, rgba(148, 163, 184, 0.1));
  box-shadow: 0 10px 28px -14px rgba(0, 0, 0, 0.35);
}
.photo-tile:focus-visible {
  outline: 2px solid var(--acc, #0077ff);
  outline-offset: 2px;
}
.photo-tile img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: 10px;
}
.photo-gallery--single .photo-tile img {
  max-height: 424px;
}
.photo-tile-zoom {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.16s ease;
}
.photo-tile:hover .photo-tile-zoom,
.photo-tile:focus-visible .photo-tile-zoom {
  opacity: 1;
}
.photo-tile-index {
  position: absolute;
  right: 10px;
  bottom: 10px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.76);
  color: #f8fafc;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.photo-dialog {
  position: fixed;
  inset: 0;
  margin: auto;
  width: fit-content;
  min-width: min(440px, 92vw);
  max-width: min(920px, 92vw);
  max-height: 92dvh;
  padding: 0;
  overflow: hidden;
  background: var(--card, #0f172a);
  color: var(--text, #f8fafc);
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.28));
  border-radius: 18px;
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.52);
}
.photo-dialog[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
}
.photo-dialog::backdrop {
  background: rgb(2 6 15 / 0.78);
  backdrop-filter: blur(6px);
}
.gallery-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: center;
  justify-content: space-between;
  padding: 13px 16px;
  border-bottom: 1px solid var(--line, rgba(148, 163, 184, 0.18));
  background: var(--card-inner, var(--card, #0f172a));
}
.gallery-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 160px;
}
.gallery-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text, #f8fafc);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gallery-counter {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--a15, rgba(0, 150, 255, 0.16));
  color: var(--acc, #0077ff);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.gallery-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.gallery-tools button {
  padding: 7px 12px;
  min-height: 36px;
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.3));
  border-radius: 9px;
  background: var(--fill, rgba(148, 163, 184, 0.1));
  color: var(--text, inherit);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}
.gallery-tools button:hover:not(:disabled) {
  border-color: var(--acc, #0077ff);
  background: var(--a08, rgba(0, 150, 255, 0.12));
}
.gallery-tools button:focus-visible {
  outline: 2px solid var(--acc, #0077ff);
  outline-offset: 2px;
}
.gallery-tools button:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.gallery-close {
  border-color: transparent;
  background: var(--acc, #0077ff);
  color: #ffffff;
}
.gallery-close:hover:not(:disabled) {
  filter: brightness(1.08);
  background: var(--acc, #0077ff);
  border-color: transparent;
}
.dialog-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: min(320px, 50dvh);
  max-height: 68dvh;
  padding: 20px;
  background: var(--fill, rgba(148, 163, 184, 0.05));
  overflow: auto;
}
.dialog-stage img {
  display: block;
  max-width: 100%;
  max-height: 62dvh;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
}
.dialog-thumbs {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--line, rgba(148, 163, 184, 0.18));
  background: var(--card-inner, var(--card, #0f172a));
  overflow-x: auto;
}
.dialog-thumb {
  width: 60px;
  height: 48px;
  padding: 3px;
  border-radius: 8px;
  border: 2px solid var(--line, rgba(148, 163, 184, 0.22));
  background: var(--fill, rgba(148, 163, 184, 0.08));
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.16s ease, opacity 0.16s ease;
  opacity: 0.72;
}
.dialog-thumb:hover,
.dialog-thumb.is-active {
  opacity: 1;
  border-color: var(--acc, #0077ff);
}
.dialog-thumb:focus-visible {
  outline: 2px solid var(--acc, #0077ff);
  outline-offset: 2px;
}
.dialog-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  border-radius: 4px;
}
@media (max-width: 600px) {
  .photo-gallery {
    margin: 16px 0 10px;
  }
  .photo-grid {
    gap: 8px;
  }
  .photo-gallery--two .photo-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .photo-tile {
    padding: 8px;
    border-radius: 12px;
  }
  .photo-gallery--single .photo-tile {
    max-height: 360px;
    padding: 10px;
  }
  .photo-gallery--single .photo-tile img {
    max-height: 336px;
  }
  .photo-tile--lead {
    aspect-ratio: 4 / 3;
    max-height: 280px;
  }
  .photo-dialog {
    min-width: min(320px, 94vw);
    max-width: 94vw;
    border-radius: 14px;
  }
  .gallery-tools {
    padding: 11px 12px;
  }
  .dialog-stage {
    min-height: 220px;
    padding: 12px;
  }
  .dialog-thumbs {
    padding: 10px 12px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .photo-tile,
  .photo-tile-zoom,
  .gallery-tools button,
  .dialog-thumb {
    transition: none;
  }
}
</style>
