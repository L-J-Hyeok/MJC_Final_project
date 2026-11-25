<template>
  <fieldset class="photos" :disabled="disabled || uploading || selecting">
    <legend>사진 <small>{{ modelValue.length }} / 5</small></legend>
    <template v-if="enabled">
      <label>사진 추가<input type="file" accept="image/jpeg,image/png,image/webp" multiple :disabled="modelValue.length >= 5" @change="select" /></label>
      <p>JPG·PNG·WebP, 한 장당 10MB까지. 첫 번째 사진이 대표 사진입니다.</p>
      <ol>
        <li v-for="(photo,index) in modelValue" :key="photo.key || photo.id">
          <img :src="photo.src" :alt="'첨부 사진 ' + (index+1)" @error="$event.target.alt='사진 미리보기를 불러오지 못했습니다.'" />
          <span>{{ index === 0 ? '대표 사진' : '사진 ' + (index+1) }} · {{ photo.status || '완료' }}</span>
          <button v-if="!photo.id" type="button" @click="upload(photo)">다시 시도</button>
          <button type="button" :disabled="index===0" @click="move(index,0)">대표로</button>
          <button type="button" :disabled="index===0" @click="move(index,index-1)">앞으로</button>
          <button type="button" :disabled="index===modelValue.length-1" @click="move(index,index+1)">뒤로</button>
          <button type="button" @click="remove(index)">제거</button>
        </li>
      </ol>
      <p v-if="uploading" role="status">사진을 업로드하고 있습니다.</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
    <p v-else role="status">현재 사진 업로드를 사용할 수 없습니다. 글은 사진 없이 작성할 수 있습니다.</p>
  </fieldset>
</template>
<script setup>
import { ref, nextTick, onBeforeUnmount } from 'vue';
import { request } from '../api/client';
const props=defineProps({modelValue:{type:Array,default:()=>[]},enabled:Boolean,disabled:Boolean,postId:String});
const emit=defineEmits(['update:modelValue','busy']);
const uploading=ref(false),selecting=ref(false),error=ref(''),urls=new Set();
function update(items){emit('update:modelValue',items);}
function move(from,to){const items=[...props.modelValue];items.splice(to,0,items.splice(from,1)[0]);update(items);}
async function upload(photo){
  if(uploading.value || props.disabled)return;
  uploading.value=true;emit('busy',true);error.value='';photo.status='업로드 중';
  try{
    const result=await request('/api/editorial/community-photos/'+photo.key+(props.postId?'?post_id='+encodeURIComponent(props.postId):''),{method:'PUT',rawBody:photo.file});
    Object.assign(photo,result.data,{status:'완료'});update([...props.modelValue]);
    if(photo.previewUrl){URL.revokeObjectURL(photo.previewUrl);urls.delete(photo.previewUrl);delete photo.previewUrl;}
  }catch(e){photo.status='업로드 실패';error.value=({INVALID_PHOTO:'이미지 형식·크기·해상도를 확인해 주세요.',PHOTO_LIMIT:'첨부 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.',AUTH_REQUIRED:'로그인 후 다시 시도해 주세요.',PHOTOS_UNAVAILABLE:'사진 저장소를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.'})[e.code] || '사진 업로드에 실패했습니다. 다시 시도하거나 제거해 주세요.';}
  finally{uploading.value=false;emit('busy',selecting.value);}
}
async function select(event){
  if(selecting.value||uploading.value||props.disabled)return;
  const files=Array.from(event.target.files || []);event.target.value='';error.value='';
  if(files.length+props.modelValue.length>5){error.value='사진은 최대 5장까지 첨부할 수 있습니다.';return;}
  if(files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||!f.size||f.size>10*1024*1024)){error.value='JPG·PNG·WebP 파일을 한 장당 10MB 이하로 선택해 주세요.';return;}
  selecting.value=true;emit('busy',true);
  try{for(const file of files){const src=URL.createObjectURL(file);urls.add(src);const photo={key:crypto.randomUUID(),file,src,previewUrl:src,status:'대기'};update([...props.modelValue,photo]);await nextTick();await upload(photo);}}
  finally{selecting.value=false;emit('busy',false);}
}
async function remove(index){
  if(selecting.value||uploading.value||props.disabled)return;
  const items=[...props.modelValue],photo=items.splice(index,1)[0];update(items);
  if(photo.previewUrl){URL.revokeObjectURL(photo.previewUrl);urls.delete(photo.previewUrl);}
  if(photo.id && !photo.existing){uploading.value=true;emit('busy',true);try{await request('/api/editorial/community-photos/'+photo.id,{method:'DELETE'});}catch{/* Tracked pending uploads expire through cleanup. */}finally{uploading.value=false;emit('busy',false);}}
}
onBeforeUnmount(()=>{for(const url of urls)URL.revokeObjectURL(url);});
</script>
<style scoped>
.photos{border:1px solid var(--line);border-radius:12px;padding:14px;min-width:0;color:var(--text)}
.photos legend{font-weight:700}.photos p,.photos small{font-size:12px;color:var(--muted)}
.photos ol{list-style:none;padding:0;display:grid;gap:12px}.photos li{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.photos img{width:80px;height:72px;object-fit:contain;background:var(--card);border-radius:8px}.photos button{color:var(--text);background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px}
.photos input{max-width:100%}.photos button:disabled{opacity:.45}
</style>
