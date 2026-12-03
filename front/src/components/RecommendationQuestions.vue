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
    <form v-if="questions.length" class="rq-unified-form" @submit.prevent="submitAll">
      <fieldset class="rq-fieldset" :disabled="busy">
        <div v-for="question in questions" :key="question.id" class="rq-block">
          <div class="rq-block-head">
            <legend class="rq-legend">{{ question.label }}</legend>
            <span class="rq-q-badge" :class="{ 'is-opt': question.optional }">
              {{ question.optional ? '선택' : '필수' }}
            </span>
          </div>

          <div class="rq-body">
            <div v-if="question.type === 'multiple'" class="rq-checkbox-group">
              <label
                v-for="option in question.options"
                :key="option.value"
                class="rq-checkbox-item"
                :class="{ 'is-checked': Array.isArray(drafts[question.id]) && drafts[question.id].includes(option.value) }"
              >
                <input type="checkbox" :value="option.value" v-model="drafts[question.id]">
                <span>{{ option.label }}</span>
              </label>
            </div>

            <select
              v-else-if="question.type === 'choice'"
              v-model="drafts[question.id]"
              class="rq-control"
              :aria-label="question.label"
              :required="!question.optional"
            >
              <option value="" disabled>선택해 주세요</option>
              <option v-for="option in question.options" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>

            <template v-else-if="question.type === 'number'">
              <div v-if="question.id === 'budget'" class="rq-quick-chips" role="group" aria-label="빠른 예산 선택">
                <button
                  type="button"
                  class="rq-chip-btn"
                  :class="{ 'is-on': specialSelections[question.id] === 'unlimited' }"
                  @click="pickBudgetQuick('unlimited', question.id)"
                >
                  예산 제한 없음
                </button>
                <button
                  v-for="preset in BUDGET_PRESETS"
                  :key="preset.value"
                  type="button"
                  class="rq-chip-btn"
                  :class="{ 'is-on': specialSelections[question.id] !== 'unlimited' && Number(drafts[question.id]) === preset.value }"
                  @click="pickBudgetQuick(preset.value, question.id)"
                >
                  {{ preset.label }}
                </button>
              </div>
              <input
                v-model.number="drafts[question.id]"
                class="rq-control"
                type="number"
                :aria-label="question.label"
                :min="question.min"
                :max="question.max"
                step="1"
                :placeholder="specialSelections[question.id] === 'unlimited' ? '예산 제한 없음 선택됨' : (question.id === 'budget' ? '직접 입력 (원)' : '')"
                :required="!question.optional && !specialSelections[question.id]"
                @input="clearSpecial(question.id)"
              />
            </template>

            <textarea
              v-else
              v-model.trim="drafts[question.id]"
              class="rq-control rq-textarea"
              rows="2"
              :aria-label="question.label"
              maxlength="300"
              :required="!question.optional && !specialSelections[question.id]"
              @input="clearSpecial(question.id)"
            />

            <div v-if="question.removeRequirement || question.optional" class="rq-quick-chips">
              <button
                v-if="question.removeRequirement"
                type="button"
                class="rq-chip-btn"
                :class="{ 'is-on': specialSelections[question.id] === 'remove' }"
                @click="toggleSpecial(question.id, 'remove')"
              >
                이 조건 제외하고 계속
              </button>
              <button
                v-if="question.optional"
                type="button"
                class="rq-chip-btn"
                :class="{ 'is-on': specialSelections[question.id] === 'unknown' }"
                @click="toggleSpecial(question.id, 'unknown')"
              >
                잘 모르겠어요
              </button>
            </div>
          </div>
        </div>

        <div class="rq-final-submit">
          <AppButton type="submit" block :loading="busy">
            {{ hasAnsweredAny ? '수정된 조건으로 다시 분석하기 ✓' : '입력한 조건으로 최종 분석하기 ✓' }}
          </AppButton>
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
const emit = defineEmits(['answer', 'answer-batch', 'resume'])
const drafts = reactive({})
const specialSelections = reactive({})
const BUDGET_PRESETS = [
  { label: '120만 원 이하', value: 1200000 },
  { label: '150만 원 이하', value: 1500000 },
  { label: '180만 원 이하', value: 1800000 },
  { label: '220만 원 이하', value: 2200000 }
]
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
const hasAnsweredAny = computed(() => questions.value.some(q => Object.hasOwn(q, 'answer')))

watch(questions, value => {
  for (const key of Object.keys(drafts)) {
    if (!value.some(question => question.id === key)) {
      delete drafts[key]
      delete specialSelections[key]
    }
  }
  for (const question of value) {
    if (Object.hasOwn(question, 'answer') || !Object.hasOwn(drafts, question.id)) {
      if (['unknown', 'unlimited', 'remove'].includes(question.answer)) {
        specialSelections[question.id] = question.answer
        drafts[question.id] = ''
      } else {
        delete specialSelections[question.id]
        drafts[question.id] = question.answer ?? (question.type === 'multiple' ? [] : '')
      }
    }
  }
}, { immediate: true })

function pickBudgetQuick(val, qId) {
  if (val === 'unlimited') {
    if (specialSelections[qId] === 'unlimited') {
      delete specialSelections[qId]
    } else {
      specialSelections[qId] = 'unlimited'
      drafts[qId] = ''
    }
  } else {
    delete specialSelections[qId]
    drafts[qId] = val
  }
}

function toggleSpecial(qId, mode) {
  if (specialSelections[qId] === mode) {
    delete specialSelections[qId]
  } else {
    specialSelections[qId] = mode
    if (mode === 'unknown' || mode === 'remove') {
      drafts[qId] = ''
    }
  }
}

function clearSpecial(qId) {
  if (specialSelections[qId]) {
    delete specialSelections[qId]
  }
}

function resolveQuestionValue(question) {
  const sp = specialSelections[question.id]
  if (sp) return sp
  const val = drafts[question.id]
  if (question.optional && (val === '' || val === null || val === undefined || (Array.isArray(val) && val.length === 0))) {
    return 'unknown'
  }
  return val
}

function submitAll() {
  const entries = []
  for (const question of questions.value) {
    const val = resolveQuestionValue(question)
    const isEmpty = val === '' || val === null || val === undefined || (Array.isArray(val) && val.length === 0)
    if (isEmpty) continue
    if (Object.hasOwn(question, 'answer') && JSON.stringify(question.answer) === JSON.stringify(val)) {
      continue
    }
    entries.push({ id: question.id, value: val })
  }
  if (!entries.length) {
    // 모든 질문이 이미 동일한 답변이면 resume 또는 첫 질문 재전송
    if (props.canResume) {
      emit('resume')
    } else if (questions.value.length) {
      const first = questions.value[0]
      emit('answer-batch', [{ id: first.id, value: resolveQuestionValue(first) }])
    }
    return
  }
  emit('answer-batch', entries)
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

.rq-unified-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.rq-block {
  border: 1px solid var(--line, #e5e5e7);
  background: var(--fill, #f5f5f7);
  border-radius: 12px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rq-block-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.rq-block-head .rq-legend {
  margin-bottom: 0;
}

.rq-q-badge {
  flex-shrink: 0;
  font-size: 11.5px;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(0, 119, 255, 0.14);
  color: var(--acc, #0077ff);
}

.rq-q-badge.is-opt {
  background: rgba(148, 163, 184, 0.18);
  color: var(--mute, #71717a);
}

.rq-quick-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.rq-chip-btn {
  padding: 6px 13px;
  border-radius: 999px;
  border: 1px solid var(--line, #e5e5e7);
  background: var(--card, #ffffff);
  color: var(--text, #111111);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.14s ease;
}

.rq-chip-btn.is-on {
  background: var(--acc, #0077ff);
  border-color: var(--acc, #0077ff);
  color: #ffffff;
}

.rq-final-submit {
  margin-top: 4px;
}

.rq-fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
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
