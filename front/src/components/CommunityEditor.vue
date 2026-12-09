<template>
  <section class="community-editor" :class="'community-editor--' + mode">
    <p v-if="message" role="alert">{{ message }}</p>
    <template v-if="mode !== 'comments' && (!article || owns(article))">
      <button v-if="user" type="button" :disabled="busy || photoBusy" @click="toggleEditing">
        {{ article ? "내 글 수정" : "이야기 작성" }}
      </button>
      <router-link v-else to="/login?next=/community" class="community-login-cta"
        >로그인 후 작성하기</router-link
      >
      <form v-if="editing && user" @submit.prevent="savePost">
        <label
          >제목<input v-model="draft.title" required maxlength="100"
        /></label>
        <label
          >분류<select v-model="draft.category">
            <option v-for="(label, value) in boards.community.categories" :key="value" :value="value">{{ label }}</option>
          </select></label
        >
        <label
          >내용<textarea v-model="draft.body" required maxlength="2500" />
        </label>
        <CommunityDevicePicker v-if="featuresEnabled" v-model="device" />
        <CommunityPhotoEditor v-model="photoItems" :enabled="photosEnabled" :disabled="busy" :post-id="article?.id" @busy="photoBusy=$event" />
        <div class="form-actions">
          <button :disabled="busy || photoBusy || photoItems.some(p=>!p.id)">저장</button
          ><button type="button" :disabled="busy || photoBusy" @click="toggleEditing">취소</button>
        </div>
      </form>
      <button
        v-if="article && user"
        type="button"
        :disabled="busy"
        @click="deletePost"
      >
        내 글 삭제
      </button>
    </template>
    <template v-if="article && mode !== 'post'">
      <h2 class="comments-title">
        댓글 <span>{{ comments.length }}</span>
      </h2>
      <p v-if="!comments.length">아직 댓글이 없습니다.</p>
      <article v-for="item in comments" :key="item.id" class="comment-row">
        <header class="comment-meta">
          <strong :class="{ 'post-author-badge': item.is_post_author }">{{
            item.author_name || "익명"
          }}</strong>
          <time
            :datetime="item.created_at"
            :title="communityTime(item.created_at)"
            :aria-label="communityTime(item.created_at)"
            >{{ commentRelativeTime(item.created_at, now) }}</time
          >
          <small
            v-if="
              Date.parse(item.updated_at) - Date.parse(item.created_at) > 1000
            "
            >수정됨</small
          >
        </header>
        <template v-if="editId === item.id">
          <textarea
            v-model="editBody"
            required
            maxlength="1000"
            aria-label="댓글 수정"
          /><button :disabled="busy" @click="saveComment(item.id)">
            수정 저장</button
          ><button @click="editId = ''">취소</button></template
        >
        <p v-else>{{ item.body }}</p>
        <div v-if="item.can_edit && editId !== item.id" class="comment-actions">
          <button
            :disabled="busy"
            @click="
              editId = item.id;
              editBody = item.body;
            "
          >
            수정</button
          ><button :disabled="busy" @click="deleteComment(item.id)">
            삭제
          </button>
        </div>
      </article>
      <form v-if="user" @submit.prevent="saveComment()">
        <label>댓글<textarea v-model="body" required maxlength="1000" /></label
        ><button :disabled="busy">댓글 등록</button>
      </form>
      <router-link
        v-else
        :to="'/login?next=' + encodeURIComponent('/community/' + article.id)"
        >로그인 후 댓글 작성</router-link
      >
    </template>
  </section>
</template>
<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import { useStore } from "vuex";
import { useRouter } from "vue-router";
import { request } from "../api/client";
import { boards } from "../data/editorial";
import CommunityDevicePicker from "./CommunityDevicePicker.vue";
import CommunityPhotoEditor from "./CommunityPhotoEditor.vue";
import {
  communityDeviceInput,
  communityTime,
  commentRelativeTime,
} from "../utils/communityPresentation";
const props = defineProps({
  article: Object,
  mode: { type: String, default: "all" },
});
const now = ref(Date.now());
let relativeTimer;
onMounted(() => {
  if (props.article && props.mode !== "post")
    relativeTimer = setInterval(() => {
      now.value = Date.now();
    }, 60000);
});
onBeforeUnmount(() => clearInterval(relativeTimer));
const emit = defineEmits(["changed"]);
const photosEnabled=ref(false),photoItems=ref([]),photoBusy=ref(false);
async function toggleEditing(){
  if(busy.value||photoBusy.value)return;
  busy.value=true;
  try{
  if(editing.value){
    for(const photo of photoItems.value.filter(p=>p.id&&!p.existing)){
      try{await request('/api/editorial/community-photos/'+photo.id,{method:'DELETE'});}catch{/* Pending uploads remain tracked for cleanup. */}
    }
  }
  photoItems.value=(props.article?.photos || []).map(p=>({...p,existing:true}));
  draft.value={title:props.article?.title || '',body:props.article?.body || '',category:props.article?.category || 'buying'};
  device.value=communityDeviceInput(props.article?.related_device);
  editing.value=!editing.value;
  }finally{busy.value=false;}
}
const device = ref(communityDeviceInput(props.article?.related_device)),
  featuresEnabled = ref(Boolean(props.article?.metrics_ready));
onMounted(async () => {
  if (props.mode === "comments") return;
  try {
    const capabilities = (
      await request("/api/editorial/community-features")
    ).data;
    featuresEnabled.value=capabilities.enabled;
    photosEnabled.value=Boolean(capabilities.photos?.enabled);
  } catch {
    /* Existing text posting stays available. */
  }
});
const store = useStore(),
  router = useRouter(),
  user = computed(() => store.state.user);
const owns = (r) => user.value && String(user.value.id) === String(r.author_id);
const draft = ref({ title: "", body: "", category: "buying" }),
  editing = ref(false),
  comments = ref([]),
  body = ref(""),
  editId = ref(""),
  editBody = ref(""),
  busy = ref(false),
  message = ref("");
const base = () =>
  "/api/editorial/community" + (props.article ? "/" + props.article.id : "");
async function loadComments() {
  if (props.article && props.mode !== "post")
    comments.value = (await request(base() + "/comments")).data;
}
watch(
  () => props.article,
  async (a) => {
    device.value = communityDeviceInput(a?.related_device);
    photoItems.value=(a?.photos || []).map(p=>({...p,existing:true}));
    draft.value = {
      title: a?.title || "",
      body: a?.body || "",
      category: a?.category || "buying",
    };
    comments.value = [];
    editId.value = "";
    body.value = "";
    try {
      await loadComments();
    } catch {
      message.value = "댓글을 불러오지 못했습니다.";
    }
  },
  { immediate: true }
);
async function run(fn) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    await fn();
  } catch (e) {
    message.value =
      {
        CONTENT_BLOCKED: "금칙어 또는 반복·홍보 내용을 수정해 주세요.",
        RATE_LIMITED: "작성 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
        FORBIDDEN: "본인이 작성한 내용만 수정할 수 있습니다.",
        AUTH_REQUIRED: "로그인 후 이용해 주세요.",
        CSRF_INVALID: "새로고침 후 다시 시도해 주세요.",
        NOT_FOUND: "숨김·삭제되었거나 존재하지 않는 글입니다.",
        INVALID_INPUT: "입력 내용과 길이를 확인해 주세요.",
        PHOTO_FORBIDDEN: "첨부 사진의 소유권 또는 사용 상태를 확인해 주세요.",
        PHOTOS_UNAVAILABLE: "사진 저장소를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.",
        DEVICE_UNAVAILABLE:
          "선택한 기기를 연결할 수 없습니다. 다른 기기를 선택해 주세요.",
        EDITORIAL_UPGRADE_REQUIRED:
          "기기 연결 기능을 준비 중입니다. 잠시 후 다시 시도해 주세요.",
      }[e.code] || "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  } finally {
    busy.value = false;
  }
}
function savePost() {
  if(photoBusy.value || photoItems.value.some(p=>!p.id))return;
  run(async () => {
    await request(base(), {
      method: props.article ? "PUT" : "POST",
      body: {
        ...draft.value,
        ...(featuresEnabled.value ? { device: device.value } : {}),
        ...(photosEnabled.value ? { photo_ids:photoItems.value.map(p=>p.id) } : {}),
      },
    });
    editing.value = false;
    photoItems.value=[];
    draft.value = { title: "", body: "", category: "buying" };
    device.value = null;
    emit("changed");
  });
}
function deletePost() {
  if(photoBusy.value || busy.value)return;
  if (window.confirm("글을 삭제할까요? 삭제한 글은 복구할 수 없습니다."))
    run(async () => {
      await request(base(), { method: "DELETE" });
      await router.push("/community");
    });
}
function saveComment(id) {
  run(async () => {
    await request(base() + "/comments" + (id ? "/" + id : ""), {
      method: id ? "PUT" : "POST",
      body: { body: id ? editBody.value : body.value },
    });
    body.value = "";
    editId.value = "";
    await loadComments();
  });
}
function deleteComment(id) {
  if (window.confirm("댓글을 삭제할까요?"))
    run(async () => {
      await request(base() + "/comments/" + id, { method: "DELETE" });
      await loadComments();
    });
}
</script>
<style scoped>
.community-editor {
  color: var(--text);
  font-size: 14px;
  line-height: 1.65;
  min-width: 0;
}
.community-editor--all {
  margin: 16px 0;
  padding: 16px 20px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
}
.community-editor--all:has(> .community-login-cta) {
  padding: 0;
  border: 0;
  background: transparent;
}
.community-login-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 8px 18px;
  border-radius: 10px;
  background: var(--acc, #0077ff);
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 700;
  text-decoration: none;
  transition: opacity 0.15s ease;
}
.community-login-cta:hover {
  opacity: 0.9;
}
.community-editor--post {
  margin: 12px 0 18px;
}
.community-editor--post:empty {
  display: none;
}
.community-editor--comments {
  margin: 8px 0 0;
  padding: 22px 0 0;
  border-top: 1px solid var(--line);
}
.community-editor form {
  display: grid;
  gap: 12px;
  margin: 14px 0;
}
.community-editor label {
  display: grid;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}
.community-editor input,
.community-editor textarea,
.community-editor select {
  width: 100%;
  max-width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line2);
  border-radius: 10px;
  background: var(--card);
  color: var(--text);
  font: inherit;
}
.community-editor textarea {
  min-height: 94px;
  line-height: 1.7;
  resize: vertical;
}
.community-editor button {
  padding: 6px 11px;
  border: 1px solid var(--line2);
  border-radius: 8px;
  margin: 0 6px 0 0;
  font-size: 13px;
  min-height: 34px;
}
.community-editor button:disabled {
  opacity: 0.5;
}
.community-editor form > button {
  justify-self: end;
  margin: 0;
  min-height: 38px;
}
.comments-title {
  font-size: 18px;
  line-height: 1.4;
  margin: 0 0 18px;
  font-weight: 700;
}
.comments-title span {
  color: var(--acc);
  font-size: 15px;
  margin-left: 5px;
}
.comment-row {
  padding: 15px 0;
  border-bottom: 1px solid var(--line);
}
.comment-meta {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
}
.comment-meta strong {
  font-size: 13px;
  color: var(--text);
  font-weight: 650;
}
.comment-meta .post-author-badge {
  color: var(--acc);
  background: color-mix(in srgb, var(--acc) 12%, transparent);
  padding: 2px 7px;
  border-radius: 5px;
}
.comment-meta small {
  font-size: 11px;
}
.comment-row p {
  font-size: 14px;
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 8px 0 5px;
}
.comment-actions {
  display: flex;
  gap: 12px;
  margin-top: 7px;
}
.comment-actions button {
  border: 0;
  padding: 2px 0;
  margin: 0;
  background: transparent;
  min-height: 28px;
  font-size: 12px;
  color: var(--muted);
}
.comment-actions button:hover {
  color: var(--text);
  text-decoration: underline;
}
@media (max-width: 600px) {
  .community-editor--all {
    padding: 14px;
  }
  .comment-actions button {
    min-height: 36px;
  }
  .community-editor textarea {
    font-size: 16px;
  }
  .comments-title {
    font-size: 17px;
  }
}
.form-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
.form-actions button {
  margin: 0;
}
</style>
