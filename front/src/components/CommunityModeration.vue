<template>
  <section class="moderation" aria-label="사용자 이야기·댓글 관리" :aria-busy="busy">
    <header><div><h2>사용자 이야기·댓글 관리</h2><p>원문을 보존하며 첨부 사진을 검토하고 공개 노출을 관리합니다.</p></div><button :disabled="busy" @click="run(load)">새로고침</button></header>
    <p v-if="message" role="status">{{ message }}</p><p v-if="error" role="alert">{{ error }}</p><p v-if="busy" role="status">처리 중입니다.</p>
    <div class="moderation-filters"><label>제목 검색<input v-model="query" type="search" maxlength="100" /></label><label>상태<select v-model="filter"><option value="all">전체</option><option value="공개">공개</option><option value="관리자 숨김">관리자 숨김</option><option value="작성자 삭제">작성자 삭제</option><option value="비공개">비공개</option></select></label></div>
    <div v-if="inspected" class="review" tabindex="-1" ref="review">
      <button :disabled="busy" @click="back">← 목록으로</button>
      <h3>{{ inspected.title }}</h3><span class="state">{{ status(inspected) }}</span><p class="body">{{ inspected.body }}</p>
      <p>첨부 사진 {{ inspected.photos?.length || 0 }}장</p>
      <CommunityPhotoGallery :key="'photos:'+inspected.id" :photos="inspected.photos || []" :title="inspected.title" />
      <CommunityDeviceCard v-if="inspected.related_device" :key="'device:'+inspected.id" :device="inspected.related_device" />
      <p v-if="inspected.deleted_at">작성자가 삭제한 글입니다. 숨김을 해제해도 공개되지 않습니다.</p>
      <div class="actions"><button :disabled="busy || !!inspected.deleted_at" @click="moderate(inspected,!inspected.hidden)">{{ inspected.hidden ? '숨김 해제' : '숨기기' }}</button><button :disabled="busy" @click="showComments(inspected)">댓글 관리</button><button class="danger" :disabled="busy" @click="purge(inspected)">글 영구 삭제</button></div>
      <div v-if="commentsFor === inspected.id"><h4>댓글 관리</h4><p v-if="!comments.length">댓글이 없습니다.</p><article v-for="comment in comments" :key="comment.id"><p class="body">{{ comment.body }}</p><small>{{ status(comment) }}</small><div class="actions"><button :disabled="busy || !!comment.deleted_at" @click="moderate(inspected,!comment.hidden,comment)">{{ comment.hidden ? '숨김 해제' : '숨기기' }}</button><button class="danger" :disabled="busy" @click="purge(inspected,comment)">댓글 영구 삭제</button></div></article></div>
    </div>
    <template v-else><ul v-if="visibleRows.length" class="review-list"><li v-for="post in visibleRows" :key="post.id"><button :data-review-id="post.id" :disabled="busy" @click="inspect(post)"><strong>{{ post.title }}</strong><span>{{ status(post) }} · 사진 {{ post.photos?.length || 0 }}장</span><span>검토하기 →</span></button></li></ul><p v-else-if="!busy && !error">{{ rows.length ? '조건에 맞는 게시글이 없습니다.' : '게시글이 없습니다.' }}</p></template>
  </section>
</template>
<script setup>
import { ref, computed, nextTick, onMounted } from 'vue';
import { request } from '../api/client';
import CommunityPhotoGallery from './CommunityPhotoGallery.vue';
import CommunityDeviceCard from './CommunityDeviceCard.vue';
const rows=ref([]),comments=ref([]),commentsFor=ref(''),inspected=ref(null),message=ref(''),error=ref(''),busy=ref(false),query=ref(''),filter=ref('all'),review=ref(null);
const status=p=>p.deleted_at?'작성자 삭제':p.hidden?'관리자 숨김':p.active===false?'비공개':'공개';
const visibleRows=computed(()=>rows.value.filter(p=>p.title.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())&&(filter.value==='all'||status(p)===filter.value)));
const path=(p,c)=>'/api/admin/community/'+p.id+(c?'/comments/'+c.id:'');
async function load(){rows.value=(await request('/api/admin/editorial/community')).data;}
async function run(fn){
  if(busy.value)return;busy.value=true;error.value='';message.value='';
  try{await fn();}catch(e){error.value=({AUTH_REQUIRED:'로그인이 만료되었습니다. 다시 로그인해 주세요.',ADMIN_REQUIRED:'관리자 권한이 필요합니다.',CSRF_INVALID:'새로고침 후 다시 시도해 주세요.',NOT_FOUND:'삭제되었거나 존재하지 않는 대상입니다.',PHOTOS_UNAVAILABLE:'사진 저장소를 사용할 수 없습니다.'})[e.code]||'처리하지 못했습니다. 서버 연결을 확인하고 다시 시도해 주세요.';if(e.code==='NOT_FOUND'){inspected.value=null;comments.value=[];commentsFor.value='';}}finally{busy.value=false;}
}
async function inspect(p){await run(async()=>{inspected.value=(await request(path(p))).data;comments.value=[];commentsFor.value='';await nextTick();review.value?.focus();});}
async function back(){if(busy.value)return;const id=inspected.value?.id;inspected.value=null;comments.value=[];commentsFor.value='';await nextTick();document.querySelector('[data-review-id="'+id+'"]')?.focus();}
async function showComments(p){await run(async()=>{comments.value=(await request(path(p)+'/comments')).data;commentsFor.value=p.id;});}
function moderate(p,hidden,c){
  if(busy.value)return;
  const impact=hidden?(c?'댓글이 사용자 화면에서 숨겨집니다.':'글과 첨부 사진이 사용자 화면에서 숨겨집니다. 사진은 보존됩니다.'):'숨김을 해제합니다. 비공개·작성자 삭제 상태는 변경하지 않습니다.';
  if(!window.confirm((c?'선택한 댓글':'“'+p.title+'”')+'\n'+impact))return;
  return run(async()=>{await request(path(p,c)+'/moderation',{method:'PUT',body:{hidden}});await load();inspected.value=(await request(path(p))).data;if(c)comments.value=(await request(path(p)+'/comments')).data;message.value=hidden?'숨김 처리했습니다.':'숨김을 해제했습니다.';});
}
function purge(p,c){
  if(busy.value||!window.confirm(c?'선택한 댓글을 영구 삭제할까요? 복구할 수 없습니다.':'“'+p.title+'” 글과 모든 댓글을 영구 삭제할까요? 사진 접근이 차단되며 복구할 수 없습니다.'))return;
  return run(async()=>{await request(path(p,c)+'/purge',{method:'DELETE'});await load();if(c)comments.value=(await request(path(p)+'/comments')).data;else{inspected.value=null;comments.value=[];commentsFor.value='';}message.value='영구 삭제했습니다.';});
}
onMounted(()=>run(load));
</script>
<style scoped>
.moderation{padding:clamp(14px,3vw,24px);border:1px solid var(--line);border-radius:16px;background:var(--card);color:var(--text);min-width:0}
.moderation header,.moderation-filters,.actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.moderation header{justify-content:space-between}.moderation h2{font-size:19px}.moderation header p,.state,.review-list span{color:var(--muted);font-size:13px}.moderation-filters{margin:18px 0}.moderation label{display:grid;gap:6px;max-width:100%}
.moderation input,.moderation select,.moderation button{background:var(--card);color:var(--text);border:1px solid var(--line2);border-radius:8px;padding:9px 12px;max-width:100%;font:inherit}.moderation button{cursor:pointer}.moderation button:disabled{opacity:.5;cursor:default}.moderation button:focus-visible,.moderation input:focus-visible,.moderation select:focus-visible{outline:2px solid var(--acc);outline-offset:3px}
.review-list{list-style:none;padding:0;margin:0}.review-list li+li{margin-top:8px}.review-list button{width:100%;display:grid;gap:6px;text-align:left}.review-list strong,.body,.review h3{overflow-wrap:anywhere}.body{white-space:pre-wrap;line-height:1.8}.review{border-top:1px solid var(--line);padding-top:18px}.review article{padding:14px 0;border-bottom:1px solid var(--line)}.actions{margin:16px 0}.moderation .danger{border-style:dashed}
@media(max-width:600px){.moderation-filters label{width:100%}.moderation-filters input,.moderation-filters select{width:100%;min-width:0}.actions button{flex:1 1 auto}}
</style>
