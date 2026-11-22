<template>
  <section class="moderation">
    <h2>사용자 이야기·댓글 관리</h2>
    <p v-if="message" role="alert">{{ message }}</p>
    <button :disabled="busy" @click="run(load)">새로고침</button>
    <article v-for="post in rows" :key="post.id">
      <h3>{{ post.title }}</h3>
      <p>{{ post.body }}</p>
      <small>{{
        post.deleted_at
          ? "작성자 삭제"
          : post.hidden
          ? "관리자 숨김"
          : post.active
          ? "공개"
          : "비공개"
      }}</small>
      <button :disabled="busy" @click="moderate(post, !post.hidden)">
        {{ post.hidden ? "숨김 해제" : "숨기기" }}
      </button>
      <button :disabled="busy" @click="purge(post)">글 영구 삭제</button
      ><button :disabled="busy" @click="showComments(post)">댓글 관리</button>
      <div v-if="selected === post.id">
        <article v-for="comment in comments" :key="comment.id">
          <p>{{ comment.body }}</p>
          <small>{{
            comment.deleted_at
              ? "작성자 삭제"
              : comment.hidden
              ? "관리자 숨김"
              : "공개"
          }}</small
          ><button
            :disabled="busy"
            @click="moderate(post, !comment.hidden, comment)"
          >
            {{ comment.hidden ? "숨김 해제" : "숨기기" }}</button
          ><button :disabled="busy" @click="purge(post, comment)">
            댓글 영구 삭제
          </button>
        </article>
      </div>
    </article>
    <p v-if="!rows.length">게시글이 없습니다.</p>
  </section>
</template>
<script setup>
import { ref, onMounted } from "vue";
import { request } from "../api/client";
const rows = ref([]),
  comments = ref([]),
  selected = ref(""),
  message = ref(""),
  busy = ref(false);
async function load() {
  rows.value = (await request("/api/admin/editorial/community")).data;
}
async function run(fn) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    await fn();
  } catch {
    message.value = "처리하지 못했습니다. 권한과 서버 연결을 확인해 주세요.";
  } finally {
    busy.value = false;
  }
}
async function showComments(p) {
  await run(async () => {
    selected.value = p.id;
    comments.value = (
      await request("/api/admin/community/" + p.id + "/comments")
    ).data;
  });
}
const path = (p, c) =>
  "/api/admin/community/" + p.id + (c ? "/comments/" + c.id : "");
function moderate(p, hidden, c) {
  run(async () => {
    await request(path(p, c) + "/moderation", {
      method: "PUT",
      body: { hidden },
    });
    await load();
    if (c)
      comments.value = (
        await request("/api/admin/community/" + p.id + "/comments")
      ).data;
  });
}
function purge(p, c) {
  if (
    window.confirm(
      c
        ? "댓글을 영구 삭제할까요?"
        : "글과 모든 댓글을 영구 삭제할까요? 복구할 수 없습니다."
    )
  )
    run(async () => {
      await request(path(p, c) + "/purge", { method: "DELETE" });
      await load();
      if (c)
        comments.value = (
          await request("/api/admin/community/" + p.id + "/comments")
        ).data;
      else selected.value = "";
    });
}
onMounted(() => run(load));
</script>
<style scoped>
.moderation {
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: 16px;
}
.moderation article {
  padding: 16px 0;
  border-bottom: 1px solid var(--line);
}
.moderation p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.moderation button {
  padding: 8px;
  border: 1px solid var(--line2);
  border-radius: 8px;
  margin: 4px;
}
</style>
