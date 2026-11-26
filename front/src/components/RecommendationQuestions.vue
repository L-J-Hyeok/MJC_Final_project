<template>
  <div v-if="conversation" class="member-card rq-card">
    <h2>상담 조건 확인</h2>
    <p v-if="conversation.text" class="rq-query">{{ conversation.text }}</p>
    <ul v-if="hasConfirmed" class="rq-confirmed-list">
      <li v-if="conversation.confirmed?.budget_min_krw" class="rq-chip">최소 예산 {{ conversation.confirmed.budget_min_krw.toLocaleString('ko-KR') }}원</li>
      <li v-if="conversation.confirmed?.budget_max_krw" class="rq-chip">최대 예산 {{ conversation.confirmed.budget_max_krw.toLocaleString('ko-KR') }}원</li>
      <li v-if="conversation.confirmed?.budget_unlimited" class="rq-chip">예산 상한 없음</li>
      <li v-if="conversation.confirmed?.max_weight_g" class="rq-chip">최대 무게 {{ conversation.confirmed.max_weight_g }}g</li>
      <li v-if="conversation.confirmed?.min_storage_gb" class="rq-chip">최소 저장 용량 {{ conversation.confirmed.min_storage_gb }}GB</li>
      <li v-for="condition in conversation.confirmed?.unsupported_requirements || []" :key="condition" class="rq-chip rq-chip--warn">확인 불가한 필수 조건: {{ condition }}</li>
    </ul>
    <form v-for="question in questions" :key="question.id" class="rq-form" @submit.prevent="submit(question)">
      <fieldset class="rq-fieldset" :disabled="busy">
        <legend class="rq-legend">{{ question.label }}</legend>
        <div class="rq-body">
          <div v-if="question.type === 'multiple'" class="rq-checkbox-group">
            <label v-for="option in question.options" :key="option.value" class="rq-checkbox-item">
              <input type="checkbox" :value="option.value" v-model="drafts[question.id]">
              <span>{{ option.label }}</span>
            </label>
          </div>
          <select v-else-if="question.type === 'choice'" v-model="drafts[question.id]" class="rq-control" :aria-label="question.label" required>
            <option value="" disabled>선택해 주세요</option>
            <option v-for="option in question.options" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <input v-else-if="question.type === 'number'" v-model.number="drafts[question.id]" class="rq-control" type="number"
            :aria-label="question.label" :min="question.min" :max="question.max" step="1" :required="!question.optional">
          <textarea v-else v-model.trim="drafts[question.id]" class="rq-control rq-textarea" rows="3" :aria-label="question.label" maxlength="300" required />
          <p v-if="question.answer === 'unlimited' || question.answer === 'remove'" class="rq-answer-note">
            선택한 답변: {{ question.answer === 'unlimited' ? '예산 제한 없음' : '이 조건 제외' }}
          </p>
          <div class="rq-actions">
            <AppButton type="submit">{{ Object.hasOwn(question, 'answer') ? '이 답변 수정' : '답변 제출' }}</AppButton>
            <button v-if="question.id === 'budget'" type="button" class="rq-secondary-btn" @click="$emit('answer', question.id, 'unlimited')">예산 제한 없음</button>
            <button v-if="question.removeRequirement" type="button" class="rq-secondary-btn" @click="$emit('answer', question.id, 'remove')">이 조건 제외하고 계속</button>
            <button v-if="question.optional" type="button" class="rq-secondary-btn" @click="$emit('answer', question.id, 'unknown')">잘 모르겠어요</button>
          </div>
        </div>
      </fieldset>
    </form>
    <p v-if="needsRevision" class="rq-notice">위 요청 내용을 수정한 뒤 새 상담을 시작해 주세요.</p>
    <div v-if="canResume && !conversation.limit_reached" class="rq-actions rq-resume-row">
      <button type="button" class="rq-secondary-btn" :disabled="busy" @click="$emit('resume')">현재 답변으로 다시 시도</button>
    </div>
    <p v-if="conversation.limit_reached" role="status" class="rq-notice">답변 수정 한도에 도달했어요. 처음 입력을 확인하고 새 상담을 시작해 주세요.</p>
  </div>
</template>

<script setup>
import { computed, reactive, watch } from 'vue'
import AppButton from './AppButton.vue'

const props = defineProps({ conversation: Object, busy: Boolean, canResume: Boolean, needsRevision: Boolean })
const emit = defineEmits(['answer', 'resume'])
const drafts = reactive({})
const hasConfirmed = computed(() => {
  const c = props.conversation?.confirmed
  if (!c) return false
  return Boolean(
    c.budget_min_krw ||
    c.budget_max_krw ||
    c.budget_unlimited ||
    c.max_weight_g ||
    c.min_storage_gb ||
    (c.unsupported_requirements && c.unsupported_requirements.length)
  )
})
const questions = computed(() => props.conversation?.limit_reached ? [] : [
  ...(props.conversation?.questions || []), ...(props.conversation?.answered || [])
])
watch(questions, value => {
  for (const key of Object.keys(drafts)) {
    if (!value.some(question => question.id === key)) delete drafts[key]
  }
  for (const question of value) {
    if (Object.hasOwn(question, 'answer') || !Object.hasOwn(drafts, question.id)) {
      drafts[question.id] = ['unknown', 'unlimited', 'remove'].includes(question.answer) ? '' :
        (question.answer ?? (question.type === 'multiple' ? [] : ''))
    }
  }
}, { immediate: true })
function submit(question) {
  const value = drafts[question.id]
  emit('answer', question.id, question.optional && value === '' ? 'unknown' : value)
}
</script>

<style scoped>
.rq-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  background-color: var(--card, #ffffff);
  color: var(--text, #111111);
  border-color: var(--line, #e5e5e7);
}

.rq-card h2 {
  margin-bottom: 0;
}

.rq-query {
  padding: 12px 16px;
  border-radius: 10px;
  background: var(--fill, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  color: var(--text, #111111);
  font-size: 14.5px;
  line-height: 1.6;
  word-break: keep-all;
}

.rq-confirmed-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.rq-chip {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border-radius: 9999px;
  background: var(--fill2, #eef2fc);
  border: 1px solid var(--line2, #d4d4d8);
  color: var(--text, #111111);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}

.rq-chip--warn {
  background: var(--sem-warn-bg, #fff7ed);
  border-color: var(--sem-warn-ink, #c2410c);
  color: var(--sem-warn-ink, #9a3412);
}

.rq-form {
  padding-top: 18px;
  border-top: 1px solid var(--line, #e5e5e7);
}

.rq-fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}

.rq-legend {
  display: block;
  width: 100%;
  padding: 0;
  margin-bottom: 12px;
  font-size: 15.5px;
  font-weight: 700;
  line-height: 1.5;
  color: var(--text, #111111);
  word-break: keep-all;
}

.rq-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.rq-control {
  display: block;
  width: 100%;
  max-width: 100%;
  min-height: 46px;
  padding: 11px 14px;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 10px;
  background: var(--frag, #ffffff);
  color: var(--text, #111111);
  font: inherit;
  font-size: 14.5px;
  line-height: 1.5;
  box-sizing: border-box;
  transition: border-color 0.15s ease;
}

.rq-control:focus-visible {
  outline: 2px solid var(--acc, #0077ff);
  outline-offset: 2px;
  border-color: var(--acc, #0077ff);
}

.rq-textarea {
  min-height: 92px;
  resize: vertical;
}

.rq-checkbox-group {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.rq-checkbox-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 8px 14px;
  border-radius: 10px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--frag, #ffffff);
  color: var(--text, #111111);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}

.rq-checkbox-item input[type='checkbox'] {
  width: 17px;
  height: 17px;
  margin: 0;
  accent-color: var(--acc, #0077ff);
  flex-shrink: 0;
}

.rq-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.rq-secondary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 18px;
  border-radius: 9999px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--fill, #f5f5f7);
  color: var(--text, #111111);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.rq-secondary-btn:hover:not(:disabled) {
  background: var(--fill2, #e5e7eb);
  border-color: var(--acc, #0077ff);
}

.rq-secondary-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.rq-answer-note,
.rq-notice {
  font-size: 13.5px;
  color: var(--text2, #52525b);
  line-height: 1.6;
}

.rq-resume-row {
  padding-top: 8px;
}

@media (max-width: 650px) {
  .rq-actions {
    flex-direction: column;
    align-items: stretch;
  }

  .rq-secondary-btn {
    width: 100%;
  }
}
</style>
