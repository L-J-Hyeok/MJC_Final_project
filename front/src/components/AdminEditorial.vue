<template>
  <section class="publishing" aria-label="콘텐츠 발행 도구">
    <nav class="publishing-channels" aria-label="게시판 선택">
      <button v-for="(item, key) in boards" :key="key" type="button" :disabled="saving" :aria-pressed="channel === key" @click="chooseChannel(key)">{{ item.title }}</button>
      <router-link :to="board.path">공개 페이지 보기 ↗</router-link>
    </nav>
    <p v-if="message" role="status" class="publishing-message">{{ message }}</p>
    <p v-if="error" role="alert" class="publishing-error">{{ error }}</p>

    <div class="publishing-layout">
      <v-card class="member-card publishing-card">
        <div class="publishing-header">
          <h2>{{ board.title }} 목록</h2>
          <v-btn size="small" variant="tonal" :disabled="saving" @click="startDraft">새 글</v-btn>
        </div>
        <div class="publishing-filters">
          <input v-model="query" type="search" aria-label="제목 검색" placeholder="제목 검색" />
          <select v-model="visibility" aria-label="공개 상태">
            <option value="all">전체 상태</option>
            <option value="published">공개</option>
            <option value="hidden">비공개</option>
          </select>
        </div>
        <p v-if="loading" role="status">목록을 불러오는 중입니다.</p>
        <template v-else-if="loadFailed">
          <p>게시물 목록을 불러오지 못했습니다.</p>
          <v-btn variant="text" @click="retry++">다시 불러오기</v-btn>
        </template>
        <p v-else-if="!filteredRows.length">{{ rows.length ? '조건에 맞는 게시물이 없습니다.' : '아직 등록된 글이 없습니다.' }}</p>
        <ul v-else class="publishing-list">
          <li v-for="item in filteredRows" :key="item.id">
            <button type="button" :aria-pressed="editingId === item.id" :disabled="saving" @click="edit(item)">
              <span class="publishing-status" :class="{ published: item.active }">{{ item.active ? '공개' : '비공개' }}</span>
              <span class="publishing-row-title">{{ item.title }}</span>
              <time>{{ editorialDate(item.updated_at || item.created_at) }}</time>
            </button>
          </li>
        </ul>
      </v-card>

      <v-card class="member-card publishing-card publishing-editor">
        <div class="publishing-header">
          <h2>{{ editingId ? '게시물 수정' : '게시물 작성' }}</h2>
          <small v-if="editingId">공개 상태도 함께 변경할 수 있습니다.</small>
        </div>
        <form class="member-form" @submit.prevent="save">
          <p v-if="readOnly" role="status">사용자 이야기는 위의 이야기·댓글 관리에서 검토·숨김 처리할 수 있습니다. 원문은 수정하지 않습니다.</p>
          <fieldset :disabled="saving || readOnly">
            <label for="editorial-category">{{ isNotice ? '공지 유형' : '주제' }}</label>
            <select id="editorial-category" v-model="draft.category" required>
              <option v-for="(label, key) in board.categories" :key="key" :value="key">{{ label }}</option>
            </select>
            <label for="editorial-title">제목</label>
            <input id="editorial-title" ref="titleInput" v-model.trim="draft.title" maxlength="100" required placeholder="목록에 표시할 제목" />
            <template v-if="channel === 'news'">
              <label for="editorial-source">원문 링크 (HTTPS)</label>
              <input id="editorial-source" v-model.trim="draft.source_url" type="url" maxlength="500" placeholder="https://" required />
            </template>
            <label for="editorial-body">본문</label>
            <textarea id="editorial-body" v-model.trim="draft.body" rows="7" :maxlength="bodyLimit" required />
            <small v-if="dirty" role="status">저장하지 않은 변경사항이 있습니다.</small>
            <small class="publishing-length">{{ draft.body.length }} / {{ bodyLimit }}</small>
            <label class="publishing-toggle"><input type="checkbox" v-model="draft.active" /> 저장 후 공개</label>
            <div class="publishing-actions">
              <AppButton type="submit" :loading="saving" :disabled="saving || loading">{{ editingId ? '변경 저장' : draft.active ? '공개 발행' : '비공개 저장' }}</AppButton>
              <template v-if="editingId">
                <v-btn v-if="!confirmDelete" variant="text" color="error" @click="confirmDelete = true">삭제</v-btn>
                <template v-else>
                  <v-btn variant="outlined" color="error" @click="remove">삭제 확인</v-btn>
                  <v-btn variant="text" @click="confirmDelete = false">취소</v-btn>
                </template>
              </template>
            </div>
          </fieldset>
        </form>
      </v-card>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import AppButton from './AppButton.vue'
import {
  createAdminAnnouncement, deleteAdminAnnouncement, fetchAdminAnnouncements, updateAdminAnnouncement,
  deleteAdminEditorial, fetchAdminEditorial, saveAdminEditorial,
} from '../api/admin'
import { boards, editorialDate } from '../data/editorial'

const emit = defineEmits(['announcements-updated','dirty-change'])
const channel = ref('community')
const board = computed(() => boards[channel.value])
const isNotice = computed(() => channel.value === 'notices')
const bodyLimit = computed(() => isNotice.value ? 400 : 2500)
const rows = ref([])
const loading = ref(false)
const loadFailed = ref(false)
const retry = ref(0)
const query = ref('')
const visibility = ref('all')
const editingId = ref(null)
const readOnly = computed(()=>channel.value==='community' && editingId.value && rows.value.some(row=>row.id===editingId.value && row.author_id!=null))
const draft = ref({})
const titleInput = ref(null)
const saving = ref(false)
const message = ref('')
const error = ref('')
const confirmDelete = ref(false)
const baseline = ref('{}')
const dirty = computed(() => JSON.stringify(draft.value) !== baseline.value)
watch(dirty,value=>emit('dirty-change',value),{immediate:true})
function allowDiscard(){return !dirty.value || (typeof window !== 'undefined' && window.confirm('저장하지 않은 글이 있습니다. 변경사항을 버릴까요?'))}
function chooseChannel(key){if(key!==channel.value && allowDiscard())channel.value=key}
function startDraft(){if(allowDiscard())newDraft(true)}

const filteredRows = computed(() => {
  const q = query.value.trim().toLocaleLowerCase()
  return rows.value.filter(row => row.title.toLocaleLowerCase().includes(q) &&
    (visibility.value === 'all' || row.active === (visibility.value === 'published')))
})

function clearFeedback() {
  message.value = ''
  error.value = ''
  confirmDelete.value = false
}

function newDraft(focus = false) {
  clearFeedback()
  editingId.value = null
  draft.value = { title: '', body: '', category: Object.keys(board.value.categories)[0], source_url: '', active: false }
  baseline.value = JSON.stringify(draft.value)
  if (focus) nextTick(() => titleInput.value?.focus())
}

function edit(row,force=false) {
  if (!force && !allowDiscard()) return
  clearFeedback()
  editingId.value = row.id
  draft.value = {
    title: row.title, body: row.body, category: row.category || row.level,
    source_url: row.source_url || '', active: row.active,
  }
  baseline.value = JSON.stringify(draft.value)
}

watch([channel, retry], async ([key], [prevKey] = [], onCleanup) => {
  if (key !== prevKey) {
    newDraft()
    rows.value = []
    query.value = ''
    visibility.value = 'all'
  }
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  loading.value = true
  loadFailed.value = false
  try {
    const response = key === 'notices' ? await fetchAdminAnnouncements(controller.signal) : await fetchAdminEditorial(key, controller.signal)
    if (!controller.signal.aborted) rows.value = response.data
  } catch {
    if (!controller.signal.aborted) loadFailed.value = true
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })

async function save() {
  if (saving.value || loading.value || readOnly.value) return
  clearFeedback()
  saving.value = true
  try {
    const { title, body, category, source_url, active } = draft.value
    let response
    if (isNotice.value) {
      const payload = { title, body, level: category, active }
      response = editingId.value ? await updateAdminAnnouncement(editingId.value, payload) : await createAdminAnnouncement(payload)
    } else {
      response = await saveAdminEditorial(channel.value, { title, body, category, source_url, active }, editingId.value)
    }
    const row = response.data
    const index = rows.value.findIndex(item => item.id === row.id)
    if (index === -1) rows.value.unshift(row)
    else rows.value.splice(index, 1, row)
    edit(row, true)
    message.value = active ? '게시물을 공개했습니다.' : '비공개 상태로 저장했습니다.'
    if (isNotice.value) emit('announcements-updated')
  } catch (err) {
    if (err.code === 'EDITORIAL_LIMIT') error.value = '게시판의 저장 한도에 도달했습니다. 사용하지 않는 글을 정리해 주세요.'
    else if (err.status === 422) error.value = '제목, 본문, 주제와 원문 주소를 확인해 주세요.'
    else error.value = '게시물을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (saving.value || !editingId.value || readOnly.value) return
  saving.value = true
  const id = editingId.value
  try {
    if (isNotice.value) await deleteAdminAnnouncement(id)
    else await deleteAdminEditorial(channel.value, id)
    rows.value = rows.value.filter(item => item.id !== id)
    newDraft()
    message.value = '게시물을 삭제했습니다.'
    if (isNotice.value) emit('announcements-updated')
  } catch {
    error.value = '게시물을 삭제하지 못했습니다.'
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.publishing-channels,.publishing-header,.publishing-actions,.publishing-filters { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
.publishing-channels { padding:10px; border-radius:14px; border:1px solid var(--divider,var(--line)); margin-bottom:16px; }
.publishing-channels button { border-radius:9px; padding:10px 14px; font-size:14px; }
.publishing-channels button[aria-pressed="true"] { background:color-mix(in srgb,var(--acc) 20%,transparent); font-weight:750; }
.publishing-channels a { margin-left:auto; padding:8px; color:var(--acc,#0077ff); font-size:13px; }
.publishing-layout { display:grid; grid-template-columns:minmax(270px,.9fr) minmax(0,1.1fr); gap:16px; align-items:start; }
.publishing-card { margin:0; color:var(--text,var(--ink)); background:var(--card,var(--panel)); }
.publishing-header { justify-content:space-between; margin-bottom:16px; }
.publishing-header h2 { margin:0; font-size:19px; }
.publishing-header small { margin:0; color:var(--mute,var(--muted)); }
.publishing-filters { margin-bottom:8px; }
.publishing-filters input,.publishing-filters select { min-width:0; color:var(--text,var(--ink)); background:var(--bg); border:1px solid var(--divider,var(--line)); border-radius:8px; padding:8px 10px; font-size:13px; }
.publishing-filters input { flex:1; }
.publishing-card p { color:var(--mute,var(--muted)); font-size:14px; }
.publishing-list { list-style:none; padding:0; }
.publishing-list li+li { border-top:1px solid var(--divider,var(--line)); }
.publishing-list button { display:grid; grid-template-columns:auto minmax(0,1fr); gap:4px 10px; padding:12px 8px; width:100%; text-align:left; border-radius:8px; }
.publishing-list button[aria-pressed="true"] { background:color-mix(in srgb,var(--acc) 12%,transparent); }
.publishing-row-title { font-weight:650; overflow-wrap:anywhere; }
.publishing-list time { grid-column:2; color:var(--mute,var(--muted)); font-size:12px; }
.publishing-status { font-size:11px; padding:3px 6px; align-self:start; border:1px solid var(--divider,var(--line)); border-radius:30px; }
.publishing-status.published { background:color-mix(in srgb,var(--acc) 17%,transparent); color:var(--text,var(--ink)); }
.publishing-editor :is(select,input:not([type="checkbox"]),textarea) { background:var(--bg); color:var(--text,var(--ink)); border-color:var(--divider,var(--line)); }
.publishing-editor .publishing-toggle { display:flex !important; align-items:center; gap:8px; }
.publishing-length { text-align:right; }
.publishing-message,.publishing-error { margin:10px 0; padding:8px 12px; border-radius:8px; color:var(--text,var(--ink)); background:color-mix(in srgb,var(--acc) 16%,transparent); }
.publishing-error { background:color-mix(in srgb,#fd6b70 18%,transparent); }
@media(max-width:1100px) { .publishing-layout { grid-template-columns:1fr; } }
@media(max-width:500px) { .publishing-channels { gap:3px; } .publishing-channels button { font-size:12px; padding:8px; } .publishing-channels a { margin-left:0; } }
</style>
