<template>
  <section v-if="photos.length" class="photo-gallery" aria-label="첨부 사진">
    <button v-for="(photo,index) in photos" :key="photo.id" type="button" @click="open(index,$event)">
      <img :src="photo.src" :alt="title + ' · 사진 ' + (index+1)" loading="lazy" @error="fail" />
    </button>
    <dialog ref="dialog" aria-label="첨부 사진 확대" @close="restore" @click="backdrop" @keydown="keys" @touchstart="touchStart" @touchend="touchEnd">
      <div class="gallery-tools"><button type="button" autofocus @click="close">닫기</button><button type="button" :disabled="photos.length<2" @click="step(-1)">이전 사진</button><span>{{ selected+1 }} / {{ photos.length }}</span><button type="button" :disabled="photos.length<2" @click="step(1)">다음 사진</button></div>
      <img v-if="photos[selected]" :src="photos[selected].src" :alt="title + ' · 사진 ' + (selected+1)" @error="fail" />
    </dialog>
  </section>
</template>
<script setup>
import { ref, watch } from 'vue';
const props=defineProps({photos:{type:Array,default:()=>[]},title:{type:String,default:'게시글'}});
const selected=ref(0),dialog=ref(null);let trigger,touchX=0;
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
.photo-gallery{display:grid;gap:14px;margin:24px 0}.photo-gallery>button{width:100%;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:8px;cursor:zoom-in;overflow:hidden}
.photo-gallery img{display:block;max-width:100%;max-height:650px;height:auto;margin:auto;object-fit:contain}
dialog{max-width:min(1100px,94vw);max-height:94dvh;padding:16px;background:var(--card,#111827);color:var(--text,#fff);border:1px solid var(--line);border-radius:14px}dialog::backdrop{background:rgb(0 0 0 / .8)}dialog img{max-height:76dvh}
.gallery-tools{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:12px}.gallery-tools button{padding:8px 12px;border:1px solid var(--line);border-radius:8px;color:inherit}
</style>
