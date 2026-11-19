<template>
  <section class="thread-comments" aria-labelledby="thread-comments-heading">
    <header class="comments-header">
      <div class="comments-heading">
        <h2 id="thread-comments-heading">댓글 <span>{{ total }}</span></h2>
        <small v-if="isPreview" class="preview-label">시연용</small>
      </div>
      <div v-if="items.length" class="comment-sort" role="group" aria-label="댓글 정렬">
        <button
          v-for="option in sortOptions"
          :key="option.id"
          type="button"
          :aria-pressed="sort === option.id"
          @click="sort = option.id"
        >{{ option.label }}</button>
      </div>
    </header>

    <ol v-if="items.length" class="comment-list">
      <li v-for="item in sortedItems" :key="item.id" class="comment">
        <div class="comment-meta">
          <strong>{{ item.author }}</strong>
          <span v-if="item.author === postAuthor" class="author-label">글쓴이</span>
          <time :datetime="item.createdAt">{{ commentTime(item.createdAt) }}</time>
        </div>
        <p class="comment-text">{{ item.body }}</p>
        <div class="comment-actions">
          <span class="reactions"><v-icon icon="mdi-thumb-up-outline" size="15" aria-hidden="true" /> 공감 {{ item.reactions }}</span>
          <button v-if="isPreview" type="button" @click="startReply(item.author)">답글 쓰기</button>
          <button
            v-if="item.replies.length"
            type="button"
            :aria-expanded="expanded.has(item.id)"
            :aria-controls="item.id + '-replies'"
            @click="toggleReplies(item.id)"
          >답글 {{ item.replies.length }}개 {{ expanded.has(item.id) ? '접기' : '보기' }}</button>
        </div>

        <ol v-if="item.replies.length" v-show="expanded.has(item.id)" :id="item.id + '-replies'" class="comment-replies">
          <li v-for="reply in item.replies" :key="reply.id">
            <div class="comment-meta">
              <strong>{{ reply.author }}</strong>
              <span v-if="reply.author === postAuthor" class="author-label">글쓴이</span>
              <time :datetime="reply.createdAt">{{ commentTime(reply.createdAt) }}</time>
            </div>
            <p class="comment-text">{{ reply.body }}</p>
            <span class="reactions"><v-icon icon="mdi-thumb-up-outline" size="15" aria-hidden="true" /> 공감 {{ reply.reactions }}</span>
          </li>
        </ol>
      </li>
    </ol>
    <p v-else class="comment-empty">댓글 기능은 준비 중입니다.</p>

    <div class="comment-composer">
      <div v-if="replyTo" class="reply-target">
        <span><strong>{{ replyTo }}</strong>님에게 답글</span>
        <button type="button" @click="replyTo = ''">취소</button>
      </div>
      <label for="thread-comment-text">{{ replyTo ? '답글 작성' : '댓글 작성' }}</label>
      <textarea
        id="thread-comment-text"
        ref="textarea"
        v-model="draft"
        :disabled="!isPreview"
        :placeholder="isPreview ? '기기에 대한 경험이나 의견을 남겨보세요.' : '댓글 작성은 준비 중입니다.'"
        aria-describedby="thread-comment-note"
        :maxlength="draftLimit"
        rows="3"
      />
      <div class="composer-footer">
        <small id="thread-comment-note">{{ isPreview ? '시연용입니다. 입력한 내용은 저장되지 않습니다.' : '댓글 등록 기능은 개발 예정입니다.' }}</small>
        <div class="composer-actions">
          <small v-if="isPreview">{{ draft.length }}/{{ draftLimit }}</small>
          <v-btn type="button" variant="flat" disabled>등록</v-btn>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { countThreadComments } from '../data/editorial'

const props = defineProps({
  items: { type: Array, default: () => [] },
  postAuthor: { type: String, default: '' },
  isPreview: Boolean,
})

const draftLimit = 400
const sortOptions = [
  { id: 'oldest', label: '등록순' },
  { id: 'newest', label: '최신순' },
  { id: 'liked', label: '공감순' },
]
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Seoul',
})
const sort = ref('oldest')
const expanded = ref(new Set())
const replyTo = ref('')
const draft = ref('')
const textarea = ref(null)
const total = computed(() => countThreadComments(props.items))

const sortedItems = computed(() => [...props.items].sort((a, b) => {
  const byDate = a.createdAt.localeCompare(b.createdAt)
  if (sort.value === 'liked') return b.reactions - a.reactions || byDate
  return sort.value === 'newest' ? -byDate : byDate
}))

function commentTime(value) {
  const time = Date.parse(value)
  return Number.isFinite(time) ? dateFormat.format(time) : '—'
}

function toggleReplies(id) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}

async function startReply(author) {
  replyTo.value = author
  await nextTick()
  textarea.value?.focus()
}
</script>

<style scoped>
.thread-comments {
  width: min(100%, 850px);
  margin-top: 18px;
  padding: clamp(16px, 4vw, 34px);
  border: 1px solid var(--divider, var(--line));
  border-radius: 18px;
  background: var(--card, var(--surface-white));
}
.comments-header, .comments-heading, .comment-sort, .comment-meta, .comment-actions,
.reactions, .reply-target, .composer-footer, .composer-actions {
  display: flex;
  align-items: center;
}
.comments-header, .reply-target, .composer-footer {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.comments-heading { gap: 9px; }
.comments-heading h2 { font-size: 21px; line-height: 1.35; }
.comments-heading h2 span {
  color: var(--acc, var(--blue));
  font-variant-numeric: tabular-nums;
}
.preview-label, .author-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text, var(--ink));
  background: color-mix(in srgb, var(--acc, var(--blue)) 16%, transparent);
  border-radius: 20px;
  padding: 2px 7px;
  white-space: nowrap;
}
.comment-sort { gap: 2px; }
.comment-sort button, .comment-actions button, .reply-target button {
  min-height: 36px;
  color: var(--mute, var(--muted));
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 6px;
}
.comment-sort [aria-pressed="true"] {
  color: var(--text, var(--ink));
  font-weight: 720;
  background: color-mix(in srgb, var(--acc, var(--blue)) 14%, transparent);
}
.comment-list, .comment-replies {
  list-style: none;
  padding: 0;
  margin: 0;
}
.comment, .comment-replies li {
  padding: 13px 0;
  border-bottom: 1px solid var(--divider, var(--line));
}
.comment:last-child, .comment-replies li:last-child { border-bottom: 0; }
.comment-meta { flex-wrap: wrap; gap: 4px 8px; min-width: 0; }
.comment-meta strong { font-size: 13px; overflow-wrap: anywhere; }
.comment-meta time, .reactions, .composer-footer small, .comment-empty {
  color: var(--mute, var(--muted));
  font-size: 12px;
}
.comment-text {
  margin: 5px 0 2px;
  font-size: 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text2, var(--ink));
}
.comment-actions { gap: 4px 8px; flex-wrap: wrap; }
.comment-actions button:hover, .reply-target button:hover { color: var(--acc, var(--blue)); }
.reactions { gap: 4px; }
.comment-replies {
  margin: 4px 0 0 12px;
  padding-inline-start: 14px;
  border-inline-start: 2px solid var(--divider, var(--line));
}
.comment-replies li { padding: 8px 0; }
.comment-replies .reactions { margin-top: 5px; }
.comment-empty { padding: 15px 0; }
.comment-composer {
  margin-top: 10px;
  padding-top: 15px;
  border-top: 1px solid var(--divider, var(--line));
}
.comment-composer label { display: block; margin-bottom: 7px; font-size: 14px; font-weight: 650; }
.comment-composer textarea {
  display: block;
  width: 100%;
  padding: 10px 12px;
  resize: vertical;
  color: var(--text, var(--ink));
  background: var(--bg, var(--surface-gray));
  border: 1px solid var(--divider, var(--line));
  border-radius: 9px;
  font: inherit;
  font-size: 14px;
}
.comment-composer textarea:focus-visible { outline: 2px solid var(--acc, var(--blue)); outline-offset: 2px; }
.comment-composer textarea::placeholder { color: var(--mute, var(--muted)); }
.reply-target { margin-bottom: 7px; font-size: 13px; }
.composer-footer { margin-top: 9px; }
.composer-actions { gap: 10px; margin-inline-start: auto; }
@media (max-width: 480px) {
  .comment-replies { margin-inline-start: 4px; padding-inline-start: 10px; }
  .comment-actions button { min-height: 40px; }
}
</style>
