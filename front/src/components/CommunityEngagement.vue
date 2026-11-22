<template>
  <section class="engagement">
    <button
      v-if="article.metrics_ready"
      type="button"
      :disabled="busy || own"
      :aria-pressed="article.recommended"
      @click="recommend"
    >
      {{ article.recommended ? "도움됐어요 취소" : "도움됐어요" }} ·
      {{ article.recommendation_count }}
    </button>
    <small v-if="own && article.metrics_ready">내가 작성한 글입니다.</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { useStore } from "vuex";
import { request } from "../api/client";
const props = defineProps({ article: { type: Object, required: true } }),
  emit = defineEmits(["metrics"]);
const store = useStore(),
  busy = ref(false),
  error = ref(""),
  own = computed(
    () =>
      store.state.user &&
      String(store.state.user.id) === String(props.article.author_id)
  );
let timer,
  disposed = false,
  counted = false;
function schedule() {
  if (
    disposed ||
    counted ||
    !props.article.metrics_ready ||
    document.visibilityState !== "visible" ||
    document.prerendering
  )
    return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (disposed || document.visibilityState !== "visible") return;
    try {
      const r = await request(
        "/api/editorial/community/" + props.article.id + "/view",
        { method: "POST", body: {} }
      );
      counted = true;
      if (!disposed) emit("metrics", { view_count: r.data.view_count });
    } catch {
      /* Reading remains available if metrics are unavailable. */
    }
  }, 2000);
}
function visibility() {
  clearTimeout(timer);
  schedule();
}
onMounted(() => {
  schedule();
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("prerenderingchange", visibility);
});
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(timer);
  document.removeEventListener("visibilitychange", visibility);
  document.removeEventListener("prerenderingchange", visibility);
});
async function recommend() {
  if (!store.state.user) {
    error.value = "로그인 후 추천할 수 있습니다.";
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    const r = await request(
      "/api/editorial/community/" + props.article.id + "/recommendation",
      { method: "PUT", body: { recommended: !props.article.recommended } }
    );
    emit("metrics", r.data);
  } catch {
    error.value = "추천을 처리하지 못했습니다. 새로고침 후 다시 시도해 주세요.";
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.engagement {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 24px 0;
}
.engagement button {
  border: 1px solid var(--line2);
  border-radius: 9999px;
  padding: 12px 20px;
  color: var(--acc);
}
.engagement button[aria-pressed="true"] {
  background: color-mix(in srgb, var(--acc) 12%, transparent);
}
.engagement button:disabled {
  opacity: 0.6;
}
.engagement small {
  color: var(--muted);
}
.engagement{padding:16px 0;gap:10px}.engagement button{font-size:13px;line-height:1.4;padding:9px 16px;min-height:38px}.engagement small{font-size:12px}
</style>
