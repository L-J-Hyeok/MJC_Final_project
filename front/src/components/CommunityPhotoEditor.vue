<template>
  <fieldset class="photos" :disabled="disabled || uploading || selecting">
    <legend class="sr-only">사진 {{ modelValue.length }} / 5</legend>
    <div class="photos-head">
      <div class="photos-title">
        <strong>사진 첨부</strong>
        <span class="photos-count">{{ modelValue.length }} / 5</span>
      </div>
      <label
        v-if="enabled"
        class="photo-upload-btn"
        :class="{ 'is-disabled': disabled || uploading || selecting || modelValue.length >= 5 }"
      >
        <input
          class="photo-file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          :disabled="disabled || uploading || selecting || modelValue.length >= 5"
          @change="select"
        />
        <span>+ 사진 추가</span>
      </label>
    </div>

    <template v-if="enabled">
      <p class="photos-hint">JPG·PNG·WebP, 한 장당 최대 10MB · 첫 번째 사진이 대표 사진입니다.</p>
      <ol v-if="modelValue.length" class="photo-list">
        <li
          v-for="(photo,index) in modelValue"
          :key="photo.key || photo.id"
          class="photo-item"
          :class="{ 'is-cover': index === 0, 'is-failed': photo.status === '업로드 실패' }"
        >
          <div class="photo-thumb">
            <img :src="photo.src" :alt="'첨부 사진 ' + (index+1)" @error="$event.target.alt='사진 미리보기를 불러오지 못했습니다.'" />
          </div>
          <div class="photo-info">
            <div class="photo-badges">
              <span class="photo-role" :class="{ 'photo-role--cover': index === 0 }">
                {{ index === 0 ? '대표 사진' : '사진 ' + (index+1) }}
              </span>
              <span
                class="photo-status"
                :class="{
                  'photo-status--error': photo.status === '업로드 실패',
                  'photo-status--busy': photo.status === '업로드 중' || photo.status === '대기',
                }"
              >
                {{ photo.status || '완료' }}
              </span>
            </div>
            <div class="photo-actions">
              <button v-if="!photo.id" type="button" class="photo-btn photo-btn--retry" @click="upload(photo)">다시 시도</button>
              <button type="button" class="photo-btn" :disabled="index===0" @click="move(index,0)">대표로</button>
              <button type="button" class="photo-btn" :disabled="index===0" @click="move(index,index-1)">앞으로</button>
              <button type="button" class="photo-btn" :disabled="index===modelValue.length-1" @click="move(index,index+1)">뒤로</button>
              <button type="button" class="photo-btn photo-btn--remove" @click="remove(index)">제거</button>
            </div>
          </div>
        </li>
      </ol>
      <p v-if="uploading" role="status" class="photos-feedback">사진을 업로드하고 있습니다.</p>
      <p v-if="error" role="alert" class="photos-error">{{ error }}</p>
    </template>
    <p v-else role="status" class="photos-hint">현재 사진 업로드를 사용할 수 없습니다. 글은 사진 없이 작성할 수 있습니다.</p>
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
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.photos {
  margin: 0;
  padding: 16px;
  border: 1px solid var(--line, rgba(148, 163, 184, 0.2));
  border-radius: 14px;
  background: var(--fill, rgba(148, 163, 184, 0.05));
  color: var(--text);
  min-width: 0;
  display: grid;
  gap: 12px;
}
.photos-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.photos-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.photos-title strong {
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
}
.photos-count {
  font-size: 12px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--a15, rgba(0, 150, 255, 0.15));
  color: var(--acc, #0077ff);
  font-variant-numeric: tabular-nums;
}
.photo-upload-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 15px;
  min-height: 36px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition: opacity 0.16s ease, filter 0.16s ease, transform 0.16s ease;
}
.photo-upload-btn:hover:not(.is-disabled) {
  filter: brightness(1.08);
}
.photo-upload-btn:focus-within {
  outline: 2px solid var(--text, #111111);
  outline-offset: 2px;
}
.photo-upload-btn.is-disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.photo-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.photos-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--mute, var(--muted));
}
.photo-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}
.photo-item {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  padding: 10px;
  border-radius: 12px;
  border: 1px solid var(--line, rgba(148, 163, 184, 0.2));
  background: var(--card, transparent);
  min-width: 0;
}
.photo-item.is-cover {
  border-color: var(--a40, rgba(0, 150, 255, 0.35));
}
.photo-item.is-failed {
  border-color: var(--sem-err-ink, #ef4444);
}
.photo-thumb {
  width: 76px;
  height: 68px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--line, rgba(148, 163, 184, 0.2));
  background: var(--fill, rgba(148, 163, 184, 0.08));
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.photo-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
.photo-info {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.photo-badges {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.photo-role {
  font-size: 12px;
  font-weight: 700;
  color: var(--text2, var(--text));
}
.photo-role--cover {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--a15, rgba(0, 150, 255, 0.15));
  color: var(--acc, #0077ff);
}
.photo-status {
  font-size: 12px;
  color: var(--mute, var(--muted));
}
.photo-status--busy {
  color: var(--acc, #0077ff);
  font-weight: 600;
}
.photo-status--error {
  color: var(--sem-err-ink, #ef4444);
  font-weight: 700;
}
.photo-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.photo-btn {
  padding: 5px 10px;
  min-height: 30px;
  border-radius: 8px;
  border: 1px solid var(--line2, rgba(148, 163, 184, 0.28));
  background: var(--fill, rgba(148, 163, 184, 0.08));
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;
}
.photo-btn:hover:not(:disabled) {
  border-color: var(--acc, #0077ff);
  background: var(--a08, rgba(0, 150, 255, 0.08));
}
.photo-btn:focus-visible {
  outline: 2px solid var(--acc, #0077ff);
  outline-offset: 2px;
}
.photo-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.photo-btn--retry {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
.photo-btn--remove:hover:not(:disabled) {
  border-color: var(--sem-err-ink, #ef4444);
  color: var(--sem-err-ink, #ef4444);
  background: color-mix(in srgb, #ef4444 10%, transparent);
}
.photos-feedback,
.photos-error {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  padding: 8px 10px;
  border-radius: 8px;
}
.photos-feedback {
  color: var(--acc, #0077ff);
  background: var(--a08, rgba(0, 150, 255, 0.08));
}
.photos-error {
  color: var(--sem-err-ink, #ef4444);
  background: color-mix(in srgb, #ef4444 12%, transparent);
}
@media (max-width: 600px) {
  .photos {
    padding: 13px;
  }
  .photo-item {
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 10px;
    padding: 9px;
  }
  .photo-thumb {
    width: 64px;
    height: 60px;
  }
  .photo-btn {
    min-height: 34px;
    padding: 6px 9px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .photo-upload-btn,
  .photo-btn {
    transition: none;
  }
}
</style>
