<template>
  <figure class="article-photo" :class="{ 'product-photo': photo?.kind==='product', 'photo-failed': failed }">
    <img v-if="photo && !failed" :src="photo.url" :alt="photo.kind==='product'?photo.title:'IT 기기 자료사진. 기사에 등장하는 특정 모델을 나타내지 않습니다.'" :loading="eager?'eager':'lazy'" decoding="async" @error="failed=true">
    <div v-else class="photo-fallback" aria-hidden="true"><span>기기로움</span><strong>TECH<br>JOURNAL.</strong></div>
    <div class="photo-content"><slot /></div>
    <figcaption v-if="photo && !failed">{{ photo.caption }}</figcaption>
  </figure>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { newsPhoto } from '../utils/newsPhotography'
const props=defineProps({article:{type:Object,required:true},eager:{type:Boolean,default:false}})
const photo=computed(()=>newsPhoto(props.article)),failed=ref(false)
watch(()=>photo.value?.url,()=>{failed.value=false})
</script>
<style scoped>
.article-photo{position:relative;isolation:isolate;display:flex;flex-direction:column;justify-content:flex-end;min-height:220px;margin:0;background:#17222e;color:#fff;overflow:hidden;box-sizing:border-box}.article-photo>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}.article-photo:after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,13,23,.06) 18%,rgba(8,13,23,.22) 46%,rgba(8,13,23,.88) 100%);z-index:-1;pointer-events:none}.product-photo{background:radial-gradient(ellipse at 60% 25%,#34485e,#101922 80%)}.product-photo>img{object-fit:contain;padding:24px 24px 55px;box-sizing:border-box}.photo-content{padding:65px 24px 14px;min-width:0}.photo-content:empty{display:none}figcaption{position:relative;font-size:9px;line-height:1.7;color:#c8cdd6;padding:12px 18px;margin:0;text-shadow:0 1px 3px #000;overflow-wrap:anywhere}.photo-fallback{position:absolute;inset:0;padding:22px;background:linear-gradient(145deg,#17334d,#28243e 65%,#141c2c);z-index:-2}.photo-fallback span{font-size:11px;color:#acb5c6}.photo-fallback strong{display:block;margin-top:24px;font-size:42px;letter-spacing:-.06em;line-height:1.05;color:#5b718c}@media(max-width:600px){.photo-content{padding:55px 20px 12px}.article-photo{min-height:210px}}
</style>
