<template>
  <section class="member-page section-wrap recommend-page">
    <header class="member-heading">
      <span class="eyebrow">{{ isUpgradeRoute ? '보유 기기 유지·교체 판단' : currentCategoryLabel + ' 구매 가이드' }}</span>
      <h1>{{ isUpgradeRoute ? `지금 ${currentCategoryLabel}${['스마트폰', '노트북', '태블릿', '무선이어폰'].includes(currentCategoryLabel) ? '을' : '를'} 바꿀 때일까요?` : `나에게 맞는 ${currentCategoryLabel} 찾기` }}</h1>
      <p>{{ isUpgradeRoute ? `현재 보유 중인 ${currentCategoryLabel}과 불편 항목을 바탕으로 유지·보류·교체 추천을 객관적으로 판단해 드려요.` : '단계별로 조건을 선택하면 저장된 프로필과 내부 제품 데이터를 바탕으로 AI가 추천해 드려요.' }}</p>

      <!-- Category Tabs (Identical to CompareView) -->
      <div class="category-tabs" role="tablist" aria-label="기기 카테고리 전환">
        <button
          v-for="cat in categories"
          :key="cat.code"
          type="button"
          role="tab"
          :class="['cat-tab-btn', { active: activeCategory === cat.code }]"
          :aria-selected="activeCategory === cat.code"
          @click="switchCategory(cat.code)"
        >
          {{ cat.label }}
        </button>
      </div>
    </header>

    <p v-if="profileLoading" role="status" class="status-note">저장된 프로필을 확인하고 있어요.</p>
    <v-alert v-if="profileError" type="error" variant="tonal" role="alert" class="mb-6">
      {{ profileError }}
      <v-btn variant="text" @click="loadProfile">다시 확인</v-btn>
    </v-alert>
    <v-alert v-if="profile && !ready" type="warning" variant="tonal" class="mb-6">
      추천 전에 사용 목적과 구매 성향을 저장해 주세요.
      <router-link to="/profile" class="alert-link">내 프로필 설정하기</router-link>
    </v-alert>

    <form class="member-form" @submit.prevent="startConversation">
      <v-card class="member-card">
        <h2>{{ isUpgradeRoute ? `지금 기기에서 어떤 점이 고민인가요?` : `어떤 ${currentCategorySubject} 필요한가요?` }}</h2>
        <label v-if="isUpgradeRoute" for="conversation-device">평가할 보유 {{ currentCategoryLabel }}</label>
        <select v-if="isUpgradeRoute" id="conversation-device" v-model="form.deviceId" :disabled="busy" required>
          <option value="">기기를 선택해 주세요</option>
          <option v-for="d in filteredDevices" :key="d.id" :value="String(d.id)">
            {{ d.product?.model_name || d.manual_model_name }}{{ capacityText(d) ? ` · ${capacityText(d)}` : '' }}
          </option>
        </select>
        <p v-if="isUpgradeRoute && !profileLoading && !filteredDevices.length && !devicesError">
          등록된 {{ currentCategoryLabel }}{{ currentCategorySubject }} 없어요. <router-link to="/profile#my-devices">보유 기기 등록</router-link>
        </p>
        <p v-if="isUpgradeRoute && devicesError" role="alert">{{ devicesError }}</p>
        <div class="nl-prompt-header">
          <span class="nl-prompt-badge">AI 자연어 상담</span>
          <label for="conversation-text" class="nl-prompt-label">{{ isUpgradeRoute ? '만족도·불편·교체 이유' : '구매 목적·예산·필수 조건' }}</label>
          <span class="nl-prompt-hint">{{ isUpgradeRoute ? '현재 기기에서 불편한 점과 예산, 원하는 개선 방향을 편하게 적어보세요.' : '예산, 사용 목적, 선호 브랜드나 꼭 필요한 기능을 문장으로 입력해 보세요.' }}</span>
        </div>
        <textarea
          id="conversation-text"
          v-model="conversationText"
          class="nl-prompt-textarea"
          rows="3"
          maxlength="2000"
          :disabled="busy"
          :placeholder="isUpgradeRoute ? '예: 배터리가 너무 빨리 닳고 버벅거려서 150만원 이하로 바꾸고 싶어요.' : `예: 150만 원 이하에서 ${categoryPlaceholderText}`"
          required
        />
        <div class="nl-example-row" aria-label="입력 예시">
          <span class="nl-example-caption">예시 클릭:</span>
          <button
            v-for="ex in nlExamplePrompts"
            :key="ex"
            type="button"
            class="nl-example-chip"
            :disabled="busy"
            @click="conversationText = ex"
          >
            {{ ex }}
          </button>
        </div>
        <AppButton
          type="submit"
          :loading="busy"
          :disabled="busy || !ready || !conversationText.trim() || (isUpgradeRoute && !form.deviceId)"
        >
          {{ dialog ? '이 내용으로 새 상담 시작' : 'AI 상담 시작' }}
        </AppButton>
      </v-card>
    </form>
    <RecommendationQuestions
      v-if="dialog"
      class="conversation-questions"
      :conversation="dialog"
      :busy="busy"
      :can-resume="retryConversation"
      :needs-revision="result?.status === 'clarify' && !dialog.questions?.length && !retryConversation"
      @answer="sendAnswer"
      @answer-batch="sendAnswerBatch"
      @resume="resumeConversation"
    />

    <details class="manual-recommendation">
      <summary>조건을 직접 선택하기</summary>
      <!-- Step-by-step Wizard Navigation Bar -->
      <nav class="wizard-steps-nav" aria-label="추천 조건 입력 단계">
        <button
          type="button"
          :class="['wizard-step-btn', { active: currentStep === 1, done: hasBudget }]"
          :aria-current="currentStep === 1 ? 'step' : undefined"
          @click="currentStep = 1"
        >
          <span class="step-num">01</span>
          <div class="step-meta">
            <strong>예산 설정</strong>
            <small>{{ hasBudget ? `${Number(form.budget).toLocaleString('ko-KR')}원` : '필수 입력' }}</small>
          </div>
        </button>

        <button
          type="button"
          :class="['wizard-step-btn', { active: currentStep === 2, done: form.usages.length > 0 }]"
          :aria-current="currentStep === 2 ? 'step' : undefined"
          @click="currentStep = 2"
        >
          <span class="step-num">02</span>
          <div class="step-meta">
            <strong>사용 목적</strong>
            <small>{{ form.usages.length ? `${form.usages.length}개 선택` : '1개 이상 선택' }}</small>
          </div>
        </button>

        <button
          type="button"
          :class="['wizard-step-btn', { active: currentStep === 3 }]"
          :aria-current="currentStep === 3 ? 'step' : undefined"
          @click="currentStep = 3"
        >
          <span class="step-num">03</span>
          <div class="step-meta">
            <strong>선호 제조사 · 실행</strong>
            <small>{{ brandSummaryText }}</small>
          </div>
        </button>
      </nav>

      <form class="member-form" @submit.prevent="submit" novalidate>
        <fieldset :disabled="busy || profileLoading || !ready">
          <v-card class="member-card">
            <h2>현재 기기를 계속 사용할까요?</h2>
            <p v-if="devicesError" role="alert">{{ devicesError }}</p>
            <label for="upgrade-device">평가할 보유 {{ currentCategoryLabel }}</label>
            <select id="upgrade-device" v-model="form.deviceId">
              <option value="">기기 선택 없이 일반 구매 추천</option>
              <option v-for="d in filteredDevices" :key="d.id" :value="String(d.id)">
                {{ d.product?.model_name || d.manual_model_name }} · {{ capacityText(d) }}
              </option>
            </select>
            <p v-if="!profileLoading && !filteredDevices.length && !devicesError">
              등록된 {{ currentCategoryLabel }}{{ currentCategorySubject }} 없어요. <router-link to="/profile#my-devices">보유 기기 등록</router-link>
            </p>
            <template v-if="form.deviceId">
              <label for="upgrade-reason">교체를 고려하는 이유</label>
              <textarea id="upgrade-reason" v-model="form.reason" maxlength="300" rows="3" />
              <label for="upgrade-intent">현재 사용 만족도·교체 의향</label>
              <select id="upgrade-intent" v-model="form.intent">
                <option value="low_or_keep_if_okay">만족하며 가능하면 유지</option>
                <option value="moderate">유지와 교체를 비교하고 싶음</option>
                <option value="high">불편해서 교체하고 싶음</option>
              </select>
              <fieldset class="aspect-fieldset">
                <legend class="aspect-legend">만족하는 항목 <span class="aspect-count">({{ form.satisfied.length }}/6)</span></legend>
                <div class="aspect-chip-grid">
                  <label
                    v-for="(label, key) in aspects"
                    :key="key"
                    class="aspect-chip"
                    :class="{ 'is-selected': form.satisfied.includes(key), 'is-disabled': (!form.satisfied.includes(key) && form.satisfied.length >= 6) || form.pains.includes(key) }"
                  >
                    <input
                      v-model="form.satisfied"
                      type="checkbox"
                      :value="key"
                      :disabled="(!form.satisfied.includes(key) && form.satisfied.length >= 6) || form.pains.includes(key)"
                    >
                    <span>{{ label }}</span>
                  </label>
                </div>
              </fieldset>
              <fieldset class="aspect-fieldset">
                <legend class="aspect-legend">개선하고 싶은 불편 <span class="aspect-count">({{ form.pains.length }}/6)</span></legend>
                <div class="aspect-chip-grid">
                  <label
                    v-for="(label, key) in aspects"
                    :key="key"
                    class="aspect-chip"
                    :class="{ 'is-selected': form.pains.includes(key), 'is-disabled': (!form.pains.includes(key) && form.pains.length >= 6) || form.satisfied.includes(key) }"
                  >
                    <input
                      v-model="form.pains"
                      type="checkbox"
                      :value="key"
                      :disabled="(!form.pains.includes(key) && form.pains.length >= 6) || form.satisfied.includes(key)"
                    >
                    <span>{{ label }}</span>
                  </label>
                </div>
              </fieldset>
              <label v-if="['smartphone', 'smartwatch', 'tablet', 'laptop'].includes(activeCategory)" for="upgrade-os">선호 운영체제</label>
              <select v-if="['smartphone', 'smartwatch', 'tablet'].includes(activeCategory)" id="upgrade-os" v-model="form.os">
                <option value="">상관없음</option>
                <option value="android">Android</option>
                <option value="ios">iOS</option>
              </select>
              <select v-else-if="activeCategory === 'laptop'" id="upgrade-os" v-model="form.os">
                <option value="">상관없음</option>
                <option value="macos">macOS</option>
                <option value="windows">Windows</option>
              </select>
              <p>평소 중요도는 저장된 프로필을 사용합니다. 검증된 비교 근거가 없으면 교체를 단정하지 않습니다.</p>
            </template>
          </v-card>

          <v-card class="member-card wizard-card">
            <!-- STEP 1: Budget -->
            <div v-show="currentStep === 1" class="wizard-panel">
              <div class="panel-header">
                <span class="step-badge">STEP 01</span>
                <h2>어느 정도 예산을 생각하고 계신가요?</h2>
                <p>선택한 최대 예산 내에서 구매 후보와 기기 유지 여부를 함께 검토합니다.</p>
              </div>

              <div class="budget-presets" role="group" aria-label="빠른 예산 선택">
                <button
                  v-for="preset in budgetPresets"
                  :key="preset.value"
                  type="button"
                  :class="['preset-chip', { active: String(form.budget) === String(preset.value) }]"
                  @click="form.budget = preset.value"
                >
                  {{ preset.label }}
                </button>
              </div>

              <label for="recommend-budget">최대 예산 · 원 (직접 입력 가능)</label>
              <input
                id="recommend-budget"
                v-model="form.budget"
                type="number"
                min="1"
                max="20000000"
                step="1"
                inputmode="numeric"
                placeholder="예: 1200000"
                required
                aria-describedby="budget-help"
              >
              <small id="budget-help">최대 2천만 원. 참고 가격은 실제 결제 조건에 따라 달라질 수 있습니다.</small>

              <div class="wizard-footer-nav end">
                <button type="button" class="nav-next-btn" @click="currentStep = 2">
                  다음: 사용 목적 선택 →
                </button>
              </div>
            </div>

            <!-- STEP 2: Usage Purposes -->
            <div v-show="currentStep === 2" class="wizard-panel">
              <div class="panel-header">
                <span class="step-badge">STEP 02</span>
                <h2>{{ currentCategoryLabel }}으로 주로 무엇을 하시나요?</h2>
                <p>가장 자주 활용하는 작업을 1개 이상 선택해 주세요. (중복 선택 가능)</p>
              </div>

              <fieldset class="choice-group usage-grid">
                <legend class="sr-only">주요 사용 목적 · 1개 이상</legend>
                <label
                  v-for="item in purposeItems"
                  :key="item.key"
                  :class="['usage-tile', { checked: form.usages.includes(item.key) }]"
                >
                  <input v-model="form.usages" type="checkbox" :value="item.key">
                  <span class="tile-icon" aria-hidden="true">
                    <v-icon :icon="item.icon" size="22" />
                  </span>
                  <span class="tile-copy">
                    <strong>{{ item.label }}</strong>
                    <small>{{ item.desc }}</small>
                  </span>
                </label>
              </fieldset>

              <!-- Category Extra Requirements -->
              <div v-if="activeCategory !== 'smartphone'" class="category-extra-options mt-4">
                <h3>{{ currentCategoryLabel }} 필수 조건 (선택)</h3>
                <div v-if="activeCategory === 'laptop'" class="extra-controls">
                  <label class="control-label">운영체제(OS) 제한</label>
                  <div class="choice-group mini">
                    <button type="button" :class="['brand-tile mini', { checked: !form.os }]" @click="form.os = ''">상관없음</button>
                    <button type="button" :class="['brand-tile mini', { checked: form.os === 'macos' }]" @click="form.os = 'macos'">macOS (MacBook)</button>
                    <button type="button" :class="['brand-tile mini', { checked: form.os === 'windows' }]" @click="form.os = 'windows'">Windows</button>
                  </div>
                  <label class="check-line mt-2">
                    <input v-model="form.require_discrete_gpu" type="checkbox"> 외장 그래픽(dGPU) 탑재 모델만 추천
                  </label>
                </div>
                <div v-else-if="activeCategory === 'tablet'" class="extra-controls">
                  <label class="control-label">운영체제(OS) 제한</label>
                  <div class="choice-group mini">
                    <button type="button" :class="['brand-tile mini', { checked: !form.os }]" @click="form.os = ''">상관없음</button>
                    <button type="button" :class="['brand-tile mini', { checked: form.os === 'android' }]" @click="form.os = 'android'">Android</button>
                    <button type="button" :class="['brand-tile mini', { checked: form.os === 'ios' }]" @click="form.os = 'ios'">iPadOS (iOS)</button>
                  </div>
                  <label class="check-line mt-2">
                    <input v-model="form.require_pen" type="checkbox"> S펜 / 애플펜슬 등 스타일러스 펜 지원 필수
                  </label>
                  <label class="check-line mt-2">
                    <input v-model="form.require_cellular" type="checkbox"> 셀룰러(LTE/5G) 지원 모델만 추천
                  </label>
                </div>
                <div v-else-if="activeCategory === 'smartwatch'" class="extra-controls">
                  <label class="control-label">스마트폰 연동 호환 OS</label>
                  <div class="choice-group mini">
                    <button type="button" :class="['brand-tile mini', { checked: !form.os }]" @click="form.os = ''">상관없음</button>
                    <button type="button" :class="['brand-tile mini', { checked: form.os === 'android' }]" @click="form.os = 'android'">Android 호환</button>
                    <button type="button" :class="['brand-tile mini', { checked: form.os === 'ios' }]" @click="form.os = 'ios'">iPhone(iOS) 호환</button>
                  </div>
                  <label class="check-line mt-2">
                    <input v-model="form.require_water_resistance" type="checkbox"> 방수 기능(5ATM/IP68 이상) 필수
                  </label>
                </div>
                <div v-else-if="activeCategory === 'earbuds'" class="extra-controls">
                  <label class="check-line mt-2">
                    <input v-model="form.require_anc" type="checkbox"> 액티브 노이즈 캔슬링(ANC) 필수
                  </label>
                  <label class="check-line mt-2">
                    <input v-model="form.require_water_resistance" type="checkbox"> 생활 방수(IPX4 이상) 필수
                  </label>
                </div>
                <div v-else-if="activeCategory === 'speaker'" class="extra-controls">
                  <label class="check-line mt-2">
                    <input v-model="form.require_water_resistance" type="checkbox"> 방수/아웃도어 방수 필수
                  </label>
                </div>
              </div>

              <div class="wizard-footer-nav">
                <button type="button" class="nav-prev-btn" @click="currentStep = 1">
                  ← 이전: 예산 설정
                </button>
                <button type="button" class="nav-next-btn" @click="currentStep = 3">
                  다음: 선호 제조사 · 확인 →
                </button>
              </div>
            </div>

            <!-- STEP 3: Brand Preference & Submit -->
            <div v-show="currentStep === 3" class="wizard-panel">
              <div class="panel-header">
                <span class="step-badge">STEP 03</span>
                <h2>선호하는 제조사가 있으신가요?</h2>
                <p>제조사 선호는 우선순위이며 필수 제한이 아닙니다. 이번 조건은 영구 프로필을 변경하지 않습니다.</p>
              </div>

              <fieldset class="choice-group brand-grid">
                <legend class="sr-only">선호 제조사 · 선택</legend>
                <button
                  type="button"
                  :class="['brand-tile', { checked: form.brands.length === 0 }]"
                  @click="form.brands = []"
                >
                  <strong>상관없음 (전체)</strong>
                  <small>제조사 구분 없이 최적 기기 탐색</small>
                </button>

                <label
                  v-for="b in currentBrandOptions"
                  :key="b.value"
                  :class="['brand-tile', { checked: form.brands.includes(b.value) }]"
                >
                  <input v-model="form.brands" type="checkbox" :value="b.value">
                  <strong>{{ b.label }}</strong>
                  <small>{{ b.sub }}</small>
                </label>
              </fieldset>

              <!-- Live Condition Summary Strip -->
              <div class="wizard-summary-box" aria-label="선택한 추천 조건 요약">
                <div class="summary-row">
                  <span class="sum-key">카테고리</span>
                  <strong class="sum-val">{{ currentCategoryLabel }}</strong>
                </div>
                <div class="summary-row">
                  <span class="sum-key">최대 예산</span>
                  <strong class="sum-val">{{ hasBudget ? `${Number(form.budget).toLocaleString('ko-KR')}원` : '미입력 (필수)' }}</strong>
                </div>
                <div class="summary-row">
                  <span class="sum-key">주요 목적</span>
                  <strong class="sum-val">{{ usageSummaryText }}</strong>
                </div>
                <div class="summary-row">
                  <span class="sum-key">선호 제조사</span>
                  <strong class="sum-val">{{ brandSummaryText }}</strong>
                </div>
                <div v-if="form.os" class="summary-row">
                  <span class="sum-key">선호 OS</span>
                  <strong class="sum-val">{{ form.os.toUpperCase() }}</strong>
                </div>
              </div>

              <div class="submit-zone">
                <div class="wizard-footer-nav">
                  <button type="button" class="nav-prev-btn" @click="currentStep = 2">
                    ← 이전: 사용 목적
                  </button>
                  <div class="submit-cta-wrap">
                    <p class="submit-caption">버튼을 누르면 AI 추천을 요청하고 서버에 결과가 저장됩니다.</p>
                    <AppButton type="submit" block :loading="busy" :disabled="busy || !ready">
                      {{ busy ? '추천을 확인하고 있어요' : 'AI 추천 받기' }}
                    </AppButton>
                  </div>
                </div>
              </div>
            </div>
          </v-card>
        </fieldset>
      </form>
    </details>

    <div ref="resultRegion" tabindex="-1" class="recommendation-output">
      <!-- AI Recognized Conditions Chip Bar (Hidden while clarifying missing answers in Step 2) -->
      <div
        v-if="recognizedConditionChips.length && result && !(dialog?.questions?.length && result?.status === 'clarify')"
        class="recognized-conditions-bar"
        role="region"
        aria-label="AI가 인식한 추천 조건"
      >
        <div class="recognized-bar-header">
          <div class="recognized-title-wrap">
            <span class="recognized-badge">AI 조건 인식</span>
            <strong>자연어에서 추출된 맞춤 필터</strong>
            <small>태그의 ✕ 버튼을 누르면 해당 제약 조건을 해제하고 즉시 다시 추천합니다.</small>
          </div>
          <button
            v-if="hasRemovableConditionChips"
            type="button"
            class="recognized-reset-btn"
            :disabled="busy"
            @click="resetOptionalConditions"
          >
            부가 제약 모두 해제
          </button>
        </div>
        <div class="recognized-chips-list">
          <span
            v-for="chip in recognizedConditionChips"
            :key="chip.id"
            :class="['recognized-chip', `chip-${chip.tone || 'default'}`]"
          >
            <span class="chip-category">{{ chip.group }}</span>
            <strong class="chip-value">{{ chip.label }}</strong>
            <button
              v-if="chip.removable"
              type="button"
              class="chip-remove-btn"
              :disabled="busy"
              :aria-label="`${chip.group} ${chip.label} 조건 해제`"
              @click="removeConditionChip(chip)"
            >
              ✕
            </button>
          </span>
        </div>

        <!-- Interactive Priority Ranking Bar (Activated when >=2 priorities detected) -->
        <PriorityRankerBar
          v-if="activePriorityList.length >= 2"
          :priorities="activePriorityList"
          :initial-priorities="initialPriorityOrder"
          :mode="activePriorityMode"
          :category="appliedRecommendationBody?.category || activeCategory"
          :disabled="busy"
          :default-open="false"
          @apply="applyPriorityReorder"
        />

        <!-- One-Click Relaxation Suggestions when result.status === 'no_match' -->
        <div
          v-if="result.status === 'no_match' && noMatchRelaxActions.length"
          class="nomatch-relax-strip"
          role="region"
          aria-label="원클릭 조건 완화 재추천"
        >
          <span class="nomatch-relax-label">⚡ 바로 완화해 재추천받기:</span>
          <div class="nomatch-relax-btns">
            <button
              v-for="act in noMatchRelaxActions"
              :key="act.id"
              type="button"
              class="nomatch-relax-btn"
              :disabled="busy"
              @click="applyNoMatchRelaxAction(act)"
            >
              {{ act.label }}
            </button>
          </div>
        </div>
      </div>

      <RecommendationResult
        :result="dialog?.questions?.length && result?.status === 'clarify' ? null : result"
        :loading="busy"
        :error="error"
        :owned-variant-id="selectedOwnedVariantId"
      />
    </div>
  </section>
</template>

<script setup>
import { USAGE_LABELS } from '../constants/usages'
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import AppButton from '../components/AppButton.vue'
import PriorityRankerBar from '../components/PriorityRankerBar.vue'
import RecommendationQuestions from '../components/RecommendationQuestions.vue'
import RecommendationResult from '../components/RecommendationResult.vue'
import { useMemberApi } from '../composables/useMemberApi'
import { createRecommendationApi, buildRecommendationRequest, recommendationMessage } from '../api/recommendations'
import { DEVICE_CATEGORIES } from '../constants/categories'
import { detectCategoryFromText, parseLocalBudgetFallback } from '../utils/recommendCategoryDetect'

const callApi = useMemberApi()
const api = createRecommendationApi(callApi)
const profile = ref(null)
const profileLoading = ref(false)
const profileError = ref('')
const busy = ref(false)
const error = ref('')
const result = ref(null)
const dialog = ref(null)
const conversationText = ref('')
const retryConversation = ref(false)
const resultRegion = ref(null)
const currentStep = ref(1)
const appliedRecommendationBody = ref(null)
const initialPriorityOrder = ref([])

const activePriorityList = computed(() => {
  const list = appliedRecommendationBody.value?.soft?.priorities
  return Array.isArray(list) ? list : []
})

const activePriorityMode = computed(() => {
  const mode = appliedRecommendationBody.value?.soft?.priority_mode
  return mode === 'ranked' || mode === 'equal' ? mode : 'auto'
})

async function applyPriorityReorder({ priorities, priority_mode }) {
  if (!appliedRecommendationBody.value || !Array.isArray(priorities) || priorities.length < 2) return
  const next = JSON.parse(JSON.stringify(appliedRecommendationBody.value))
  next.soft = next.soft || {}
  next.soft.priorities = [...priorities]
  next.soft.priority_mode = priority_mode === 'equal' ? 'equal' : (priority_mode === 'auto' ? 'auto' : 'ranked')
  await reRunWithModifiedBody(next)
}

const BRAND_DISPLAY_KR = {
  samsung: '삼성',
  apple: 'Apple',
  lg: 'LG',
  asus: 'ASUS',
  lenovo: '레노버',
  hp: 'HP',
  dell: 'Dell',
  acer: 'Acer',
  msi: 'MSI',
  sony: '소니',
  bose: '보스',
  sennheiser: '젠하이저',
  jbl: 'JBL',
  marshall: 'Marshall',
  'harman kardon': 'Harman Kardon'
}

const PRIORITY_DISPLAY_KR = {
  price: '가격·예산',
  battery: '배터리',
  performance: '성능',
  camera: '카메라',
  weight: '가벼운 무게',
  portability: '휴대성',
  display: '디스플레이',
  storage: '저장용량',
  ram: '메모리(RAM)',
  sound: '음질·출력',
  anc: '노이즈캔슬링',
  durability: '내구성·방수',
  gaming: '게이밍',
  health: '건강·운동 센서',
  connectivity: '연결성'
}

const SPENDING_INTENT_KR = {
  budget_strict: '초가성비·최저가 우선',
  value: '가성비 중심',
  flagship: '프리미엄·플래그십 우선'
}

const recognizedConditionChips = computed(() => {
  const body = appliedRecommendationBody.value
  if (!body || !body.hard) return []
  const h = body.hard || {}
  const s = body.soft || {}
  const chips = []

  if (h.budget_unlimited) {
    chips.push({ id: 'budget_unlimited', group: '예산', label: '예산 제한 없음', tone: 'hard', removable: false })
  } else if (Number(h.budget_max_krw) > 0) {
    chips.push({
      id: 'budget_max_krw',
      group: '최대 예산',
      label: `${Number(h.budget_max_krw).toLocaleString('ko-KR')}원 이하`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.budget_min_krw) > 0) {
    chips.push({
      id: 'budget_min_krw',
      group: '최소 예산',
      label: `${Number(h.budget_min_krw).toLocaleString('ko-KR')}원 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Array.isArray(h.usages) && h.usages.length) {
    chips.push({
      id: 'usages',
      group: '용도',
      label: h.usages.map(u => purposes[u] || u).join(' · '),
      tone: 'hard',
      removable: false
    })
  }

  const isDefaultAllSmartphoneBrands =
    (body.category || activeCategory.value) === 'smartphone' &&
    Array.isArray(h.allowed_brands) &&
    h.allowed_brands.length >= 2

  if (!isDefaultAllSmartphoneBrands && Array.isArray(h.allowed_brands) && h.allowed_brands.length) {
    for (const b of h.allowed_brands) {
      chips.push({
        id: `allowed_brand:${b}`,
        field: 'allowed_brands',
        val: b,
        group: '필수 제조사',
        label: BRAND_DISPLAY_KR[String(b).toLowerCase()] || b,
        tone: 'hard',
        removable: true
      })
    }
  }

  if (Array.isArray(h.excluded_brands) && h.excluded_brands.length) {
    for (const b of h.excluded_brands) {
      chips.push({
        id: `excluded_brand:${b}`,
        field: 'excluded_brands',
        val: b,
        group: '제외 제조사',
        label: `${BRAND_DISPLAY_KR[String(b).toLowerCase()] || b} 제외`,
        tone: 'warn',
        removable: true
      })
    }
  }

  if (h.required_os) {
    chips.push({
      id: 'required_os',
      field: 'required_os',
      group: '필수 OS',
      label: String(h.required_os).toUpperCase(),
      tone: 'hard',
      removable: true
    })
  }

  if (h.compatible_os) {
    chips.push({
      id: 'compatible_os',
      field: 'compatible_os',
      group: '호환 OS',
      label: `${String(h.compatible_os).toUpperCase()} 연동`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_ram_gb) > 0) {
    chips.push({
      id: 'min_ram_gb',
      field: 'min_ram_gb',
      group: 'RAM',
      label: `${h.min_ram_gb}GB 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_storage_gb) > 0) {
    chips.push({
      id: 'min_storage_gb',
      field: 'min_storage_gb',
      group: '저장용량',
      label: h.min_storage_gb >= 1024 ? `${h.min_storage_gb / 1024}TB 이상` : `${h.min_storage_gb}GB 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.max_weight_g) > 0) {
    chips.push({
      id: 'max_weight_g',
      field: 'max_weight_g',
      group: '무게 상한',
      label: `${Number(h.max_weight_g).toLocaleString('ko-KR')}g 이하`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_refresh_hz) > 0) {
    chips.push({
      id: 'min_refresh_hz',
      field: 'min_refresh_hz',
      group: '주사율',
      label: `${h.min_refresh_hz}Hz 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_screen_inches) > 0) {
    chips.push({
      id: 'min_screen_inches',
      field: 'min_screen_inches',
      group: '화면 하한',
      label: `${h.min_screen_inches}인치 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.max_screen_inches) > 0) {
    chips.push({
      id: 'max_screen_inches',
      field: 'max_screen_inches',
      group: '화면 상한',
      label: `${h.max_screen_inches}인치 이하`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_battery_mah) > 0) {
    chips.push({
      id: 'min_battery_mah',
      field: 'min_battery_mah',
      group: '배터리 용량',
      label: `${Number(h.min_battery_mah).toLocaleString('ko-KR')}mAh 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_battery_wh) > 0) {
    chips.push({
      id: 'min_battery_wh',
      field: 'min_battery_wh',
      group: '배터리 용량',
      label: `${h.min_battery_wh}Wh 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_battery_hours) > 0) {
    chips.push({
      id: 'min_battery_hours',
      field: 'min_battery_hours',
      group: '재생 시간',
      label: `${h.min_battery_hours}시간 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_wired_charging_w) > 0) {
    chips.push({
      id: 'min_wired_charging_w',
      field: 'min_wired_charging_w',
      group: '고속 충전',
      label: `${h.min_wired_charging_w}W 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_power_w) > 0) {
    chips.push({
      id: 'min_power_w',
      field: 'min_power_w',
      group: '정격 출력',
      label: `${h.min_power_w}W 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_water_resistance_rank) > 0) {
    const rankLabel = h.min_water_resistance_rank >= 90 ? '5ATM 이상'
      : h.min_water_resistance_rank >= 77 ? 'IP68 이상'
      : h.min_water_resistance_rank >= 76 ? 'IP67 이상'
      : 'IPX4 이상'
    chips.push({
      id: 'min_water_resistance_rank',
      field: 'min_water_resistance_rank',
      group: '방수 등급',
      label: rankLabel,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_gpu_tier) > 0) {
    chips.push({
      id: 'min_gpu_tier',
      field: 'min_gpu_tier',
      group: 'GPU 등급',
      label: `RTX ${h.min_gpu_tier} 이상`,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_case_size_mm) > 0 || Number(h.max_case_size_mm) > 0) {
    const label = h.min_case_size_mm && h.max_case_size_mm
      ? `${h.min_case_size_mm}~${h.max_case_size_mm}mm`
      : h.min_case_size_mm ? `${h.min_case_size_mm}mm 이상` : `${h.max_case_size_mm}mm 이하`
    chips.push({
      id: 'case_size_mm',
      field: 'case_size_mm',
      group: '워치 크기',
      label,
      tone: 'hard',
      removable: true
    })
  }

  if (Number(h.min_release_year) > 0) {
    chips.push({
      id: 'min_release_year',
      field: 'min_release_year',
      group: '출시 연도',
      label: `${h.min_release_year}년 이후`,
      tone: 'hard',
      removable: true
    })
  }

  if (Array.isArray(h.required_codecs) && h.required_codecs.length) {
    for (const c of h.required_codecs) {
      chips.push({
        id: `codec:${c}`,
        field: 'required_codecs',
        val: c,
        group: '필수 코덱',
        label: c,
        tone: 'hard',
        removable: true
      })
    }
  }

  if (Array.isArray(h.required_ports) && h.required_ports.length) {
    for (const p of h.required_ports) {
      chips.push({
        id: `port:${p}`,
        field: 'required_ports',
        val: p,
        group: '필수 포트',
        label: String(p).toUpperCase(),
        tone: 'hard',
        removable: true
      })
    }
  }

  const boolGates = [
    ['require_pen', '스타일러스 펜 필수'],
    ['require_keyboard', '키보드 지원 필수'],
    ['require_cellular', '셀룰러(LTE/5G) 필수'],
    ['require_discrete_gpu', '외장 그래픽(dGPU) 필수'],
    ['require_anc', '노이즈캔슬링(ANC) 필수'],
    ['require_water_resistance', '방수 지원 필수'],
    ['require_gps', '단독 GPS 필수'],
    ['require_wireless_charging', '무선충전 필수'],
    ['require_5g', '5G 지원 필수'],
    ['require_multipoint', '멀티포인트 필수'],
    ['require_transparency_mode', '주변소리 듣기 필수'],
    ['require_multipairing', '멀티페어링 필수'],
    ['exclude_foldable', '폴더블 제외']
  ]
  for (const [k, label] of boolGates) {
    if (h[k]) {
      chips.push({ id: k, field: k, group: '필수 기능', label, tone: 'hard', removable: true })
    }
  }

  if (s.spending_intent && SPENDING_INTENT_KR[s.spending_intent]) {
    chips.push({
      id: 'spending_intent',
      field: 'spending_intent',
      scope: 'soft',
      group: '소비 성향',
      label: SPENDING_INTENT_KR[s.spending_intent],
      tone: 'soft',
      removable: true
    })
  }

  if (Array.isArray(s.preferred_brands) && s.preferred_brands.length) {
    for (const b of s.preferred_brands) {
      if (!isDefaultAllSmartphoneBrands && Array.isArray(h.allowed_brands) && h.allowed_brands.includes(b)) continue
      chips.push({
        id: `preferred_brand:${b}`,
        field: 'preferred_brands',
        scope: 'soft',
        val: b,
        group: '선호 제조사',
        label: BRAND_DISPLAY_KR[String(b).toLowerCase()] || b,
        tone: 'soft',
        removable: true
      })
    }
  }

  if (Array.isArray(s.priorities) && s.priorities.length) {
    const isEqual = s.priority_mode === 'equal'
    chips.push({
      id: 'priorities',
      field: 'priorities',
      scope: 'soft',
      group: isEqual ? '우선순위 (동등)' : '우선순위',
      label: isEqual
        ? s.priorities.map(p => PRIORITY_DISPLAY_KR[p] || p).join(' = ')
        : s.priorities.map((p, idx) => `${idx + 1}.${PRIORITY_DISPLAY_KR[p] || p}`).join(' > '),
      tone: 'soft',
      removable: true
    })
  }

  if (Array.isArray(s.conceded_axes) && s.conceded_axes.length) {
    chips.push({
      id: 'conceded_axes',
      field: 'conceded_axes',
      scope: 'soft',
      group: '양보 축',
      label: s.conceded_axes.map(ax => `${PRIORITY_DISPLAY_KR[ax] || ax} 무관`).join(' · '),
      tone: 'soft',
      removable: true
    })
  }

  if (Array.isArray(s.target_games) && s.target_games.length) {
    chips.push({
      id: 'target_games',
      field: 'target_games',
      scope: 'soft',
      group: '타겟 게임',
      label: s.target_games.join(', '),
      tone: 'soft',
      removable: true
    })
  }

  return chips
})

const hasRemovableConditionChips = computed(() => recognizedConditionChips.value.some(c => c.removable))

const noMatchRelaxActions = computed(() => {
  if (result.value?.status !== 'no_match' || !appliedRecommendationBody.value) return []
  const h = appliedRecommendationBody.value.hard || {}
  const actions = []

  const altFirst = Array.isArray(result.value?.budget_alternatives) ? result.value.budget_alternatives[0] : null
  if (altFirst && Number(altFirst.price_krw) > 0) {
    const bumpedBudget = Math.ceil(Number(altFirst.price_krw) / 10000) * 10000
    actions.push({
      id: 'bump_budget_alt',
      label: `예산을 ${bumpedBudget.toLocaleString('ko-KR')}원으로 완화 (${altFirst.model_name} 포함)`,
      mutate: (next) => {
        next.hard.budget_max_krw = bumpedBudget
        delete next.hard.budget_unlimited
      }
    })
  } else if (Number(h.budget_max_krw) > 0) {
    const plus30 = Math.round((Number(h.budget_max_krw) * 1.3) / 50000) * 50000
    actions.push({
      id: 'bump_budget_30pct',
      label: `예산을 ${plus30.toLocaleString('ko-KR')}원으로 +30% 완화`,
      mutate: (next) => {
        next.hard.budget_max_krw = plus30
      }
    })
  }

  if (Number(h.min_ram_gb) > 8) {
    actions.push({
      id: 'relax_ram',
      label: `RAM 제한(${h.min_ram_gb}GB+) 해제`,
      mutate: (next) => { delete next.hard.min_ram_gb }
    })
  }

  if (Number(h.min_storage_gb) > 128) {
    actions.push({
      id: 'relax_storage',
      label: `저장용량 제한(${h.min_storage_gb}GB+) 해제`,
      mutate: (next) => { delete next.hard.min_storage_gb }
    })
  }

  if (Number(h.max_weight_g) > 0) {
    actions.push({
      id: 'relax_weight',
      label: `무게 상한(${h.max_weight_g}g 이하) 해제`,
      mutate: (next) => { delete next.hard.max_weight_g }
    })
  }

  if (Number(h.min_gpu_tier) > 0) {
    actions.push({
      id: 'relax_gpu_tier',
      label: `RTX 등급(RTX ${h.min_gpu_tier}+) 제한 완화`,
      mutate: (next) => { delete next.hard.min_gpu_tier }
    })
  }

  if (Number(h.min_screen_inches) > 0 || Number(h.max_screen_inches) > 0) {
    actions.push({
      id: 'relax_screen',
      label: '화면 크기(인치) 제한 해제',
      mutate: (next) => {
        delete next.hard.min_screen_inches
        delete next.hard.max_screen_inches
      }
    })
  }

  if (Number(h.min_battery_mah) > 0 || Number(h.min_battery_wh) > 0 || Number(h.min_battery_hours) > 0) {
    actions.push({
      id: 'relax_battery',
      label: '배터리 수치 제한 해제',
      mutate: (next) => {
        delete next.hard.min_battery_mah
        delete next.hard.min_battery_wh
        delete next.hard.min_battery_hours
      }
    })
  }

  if (
    Number(h.min_wired_charging_w) > 0 ||
    Number(h.min_power_w) > 0 ||
    Number(h.min_water_resistance_rank) > 0 ||
    Number(h.min_case_size_mm) > 0 ||
    Number(h.max_case_size_mm) > 0 ||
    Number(h.min_release_year) > 0 ||
    (Array.isArray(h.required_codecs) && h.required_codecs.length) ||
    (Array.isArray(h.required_ports) && h.required_ports.length) ||
    h.require_multipoint ||
    h.require_transparency_mode ||
    h.require_multipairing
  ) {
    actions.push({
      id: 'relax_fine_specs',
      label: '세부 물리·코덱·포트 제한 일괄 해제',
      mutate: (next) => {
        delete next.hard.min_wired_charging_w
        delete next.hard.min_power_w
        delete next.hard.min_water_resistance_rank
        delete next.hard.min_case_size_mm
        delete next.hard.max_case_size_mm
        delete next.hard.min_release_year
        delete next.hard.required_codecs
        delete next.hard.required_ports
        delete next.hard.require_multipoint
        delete next.hard.require_transparency_mode
        delete next.hard.require_multipairing
      }
    })
  }

  if ((Array.isArray(h.allowed_brands) && h.allowed_brands.length) || (Array.isArray(h.excluded_brands) && h.excluded_brands.length) || h.required_os) {
    actions.push({
      id: 'relax_brand_os',
      label: '제조사 · OS 필수 제한 해제',
      mutate: (next) => {
        delete next.hard.allowed_brands
        delete next.hard.excluded_brands
        delete next.hard.required_os
      }
    })
  }

  return actions.slice(0, 4)
})

async function applyNoMatchRelaxAction(act) {
  if (!act || typeof act.mutate !== 'function' || !appliedRecommendationBody.value) return
  const next = JSON.parse(JSON.stringify(appliedRecommendationBody.value))
  next.hard = next.hard || {}
  next.soft = next.soft || {}
  act.mutate(next)
  if (next.hard.budget_max_krw) form.budget = next.hard.budget_max_krw
  await reRunWithModifiedBody(next)
}

async function reRunWithModifiedBody(nextBody) {
  if (busy.value || !ready.value || !nextBody) return
  busy.value = true
  error.value = ''
  try {
    profile.value = (await api.profile(controller.signal)).data
    nextBody.expected_profile_version = profile.value.version
    const response = await api.recommend(nextBody, controller.signal)
    if (!['recommend', 'no_match', 'clarify', 'keep', 'defer'].includes(response.data?.status)) {
      throw { code: 'INVALID_RESPONSE' }
    }
    appliedRecommendationBody.value = JSON.parse(JSON.stringify(nextBody))
    result.value = response.data
  } catch (e) {
    if (e.name !== 'AbortError') error.value = recommendationMessage(e)
  } finally {
    busy.value = false
    await nextTick()
    resultRegion.value?.focus()
  }
}

async function removeConditionChip(chip) {
  if (!chip?.removable || !appliedRecommendationBody.value) return
  const next = JSON.parse(JSON.stringify(appliedRecommendationBody.value))
  next.hard = next.hard || {}
  next.soft = next.soft || {}

  if (chip.id === 'budget_max_krw') {
    delete next.hard.budget_max_krw
    next.hard.budget_unlimited = true
  } else if (chip.id === 'budget_min_krw') {
    delete next.hard.budget_min_krw
  } else if (chip.scope === 'soft') {
    if (chip.field === 'preferred_brands' && chip.val) {
      next.soft.preferred_brands = (next.soft.preferred_brands || []).filter(b => b !== chip.val)
    } else {
      delete next.soft[chip.field]
    }
  } else if (['allowed_brands', 'excluded_brands', 'required_codecs', 'required_ports'].includes(chip.field)) {
    next.hard[chip.field] = (next.hard[chip.field] || []).filter(b => b !== chip.val)
    if (!next.hard[chip.field].length) delete next.hard[chip.field]
  } else if (chip.field === 'case_size_mm') {
    delete next.hard.min_case_size_mm
    delete next.hard.max_case_size_mm
  } else if (chip.field) {
    delete next.hard[chip.field]
  }

  await reRunWithModifiedBody(next)
}

async function resetOptionalConditions() {
  if (!appliedRecommendationBody.value) return
  const prev = appliedRecommendationBody.value
  const next = {
    category: prev.category || activeCategory.value,
    expected_profile_version: profile.value?.version,
    purchase_reason: prev.purchase_reason || conversationText.value || '조건 완화 재추천',
    hard: {
      ...(prev.hard?.budget_max_krw ? { budget_max_krw: prev.hard.budget_max_krw } : { budget_unlimited: true }),
      usages: Array.isArray(prev.hard?.usages) && prev.hard.usages.length ? prev.hard.usages : ['communication']
    },
    soft: {
      preferred_brands: [],
      priorities: []
    },
    ...(prev.replacement_device_id ? { replacement_device_id: prev.replacement_device_id } : {}),
    ...(prev.upgrade_context ? { upgrade_context: prev.upgrade_context } : {})
  }
  await reRunWithModifiedBody(next)
}

const route = useRoute() || { query: {} }
const devices = ref([])
const devicesError = ref('')
const aspects = {
  battery: '배터리',
  camera: '카메라',
  performance: '성능',
  portability: '휴대성',
  display: '화면',
  storage: '저장 용량',
  price: '비용',
  os_ecosystem: 'OS·생태계'
}

const categories = DEVICE_CATEGORIES
const activeCategory = ref('smartphone')
const currentCategoryLabel = computed(() => categories.find(c => c.code === activeCategory.value)?.label || '기기')
const currentCategorySubject = computed(() => {
  const label = currentCategoryLabel.value
  const last = label.charCodeAt(label.length - 1)
  const hasBatchim = last >= 0xAC00 && last <= 0xD7A3 && (last - 0xAC00) % 28 !== 0
  return `${label}${hasBatchim ? '이' : '가'}`
})

const form = reactive({
  budget: '',
  usages: [],
  brands: [],
  allowed_brands: [],
  deviceId: '',
  reason: '',
  intent: 'moderate',
  satisfied: [],
  pains: [],
  os: '',
  compatible_os: '',
  priorities: [],
  min_storage_gb: null,
  min_ram_gb: null,
  max_weight_g: null,
  min_refresh_hz: null,
  require_pen: false,
  require_keyboard: false,
  require_cellular: false,
  require_discrete_gpu: false,
  require_anc: false,
  require_water_resistance: false,
  require_gps: false,
  require_wireless_charging: false,
  unsupported_requirements: [],
  no_pain_confirmed: false
})

const ready = computed(() => !!profile.value?.confirmed_at && !!profile.value?.common?.spending_style && !!profile.value?.common?.usages?.length)
const isUpgradeRoute = computed(() => route.path === '/upgrade')

const filteredDevices = computed(() => {
  return devices.value.filter(d => {
    const cat = d.category === 'watch' ? 'smartwatch' : d.category
    return cat === activeCategory.value
  })
})

const selectedOwnedVariantId = computed(() => {
  const selected = devices.value.find(d => String(d.id) === String(form.deviceId))
  return result.value?.owned_variant_id || selected?.product?.variant_id || selected?.variant_id || ''
})

const budgetPresets = [
  { label: '50만 원 이하', value: 500000 },
  { label: '80만 원대', value: 850000 },
  { label: '120만 원대', value: 1200000 },
  { label: '150만 원 이상', value: 1500000 }
]

const purposes = USAGE_LABELS

const purposeItems = [
  { key: 'communication', label: '연락·소통', desc: '통화·메신저·일상 검색', icon: 'mdi-message-text-outline' },
  { key: 'video', label: '영상 시청', desc: '유튜브·OTT 스트리밍', icon: 'mdi-play-circle-outline' },
  { key: 'coding', label: '코딩', desc: '개발·문서·멀티태스킹', icon: 'mdi-code-tags' },
  { key: 'gaming', label: '게임', desc: '고사양 3D·고주사율', icon: 'mdi-gamepad-variant-outline' },
  { key: 'camera', label: '사진·영상 촬영', desc: '야간·인물·여행 기록', icon: 'mdi-camera-outline' },
  { key: 'work', label: '업무', desc: '메일·화상회의·보안', icon: 'mdi-briefcase-outline' },
  { key: 'music', label: USAGE_LABELS.music, desc: '음악·팟캐스트 감상', icon: 'mdi-music-note' },
  { key: 'study', label: USAGE_LABELS.study, desc: '강의·필기·학습 자료', icon: 'mdi-book-open-variant' },
  { key: 'fitness', label: USAGE_LABELS.fitness, desc: '운동 기록·건강 관리', icon: 'mdi-heart-pulse' },
  { key: 'creative', label: USAGE_LABELS.creative, desc: '디자인·드로잉·영상 편집', icon: 'mdi-palette-outline' }
]

const brandsByCategory = {
  smartphone: [
    { value: 'samsung', label: '삼성', sub: '갤럭시 시리즈 우선 고려' },
    { value: 'apple', label: '애플', sub: '아이폰 시리즈 우선 고려' }
  ],
  tablet: [
    { value: 'samsung', label: '삼성', sub: '갤럭시 탭 시리즈' },
    { value: 'apple', label: '애플', sub: '아이패드 시리즈' },
    { value: 'lenovo', label: '레노버', sub: '가성비 태블릿' }
  ],
  laptop: [
    { value: 'apple', label: '애플', sub: 'MacBook 시리즈' },
    { value: 'samsung', label: '삼성', sub: '갤럭시북 시리즈' },
    { value: 'lg', label: 'LG', sub: '그램 시리즈' },
    { value: 'asus', label: 'ASUS', sub: '젠북·비보북·ROG 시리즈' },
    { value: 'lenovo', label: '레노버', sub: '씽크패드·요가 시리즈' },
    { value: 'hp', label: 'HP', sub: 'OMEN·빅터스·스펙터' },
    { value: 'dell', label: 'Dell', sub: 'XPS·인스피론 시리즈' },
    { value: 'acer', label: 'Acer', sub: '스위프트·프레데터' },
    { value: 'msi', label: 'MSI', sub: '프레스티지·게이밍' }
  ],
  smartwatch: [
    { value: 'samsung', label: '삼성', sub: '갤럭시 워치' },
    { value: 'apple', label: '애플', sub: 'Apple Watch' }
  ],
  earbuds: [
    { value: 'apple', label: '애플', sub: 'AirPods 시리즈' },
    { value: 'samsung', label: '삼성', sub: '갤럭시 버즈 시리즈' },
    { value: 'sony', label: '소니', sub: 'WF 시리즈' },
    { value: 'bose', label: '보스', sub: 'QC 시리즈' },
    { value: 'sennheiser', label: '젠하이저', sub: '모멘텀 시리즈' },
    { value: 'jbl', label: 'JBL', sub: '투어·라이브 시리즈' },
    { value: 'lg', label: 'LG', sub: '톤프리 시리즈' }
  ],
  speaker: [
    { value: 'jbl', label: 'JBL', sub: '블루투스 스피커' },
    { value: 'lg', label: 'LG', sub: '엑스붐 시리즈' },
    { value: 'harman kardon', label: 'Harman Kardon', sub: '오닉스·고플레이 시리즈' },
    { value: 'sony', label: '소니', sub: 'ULT·SRS 시리즈' }
  ]
}

const currentBrandOptions = computed(() => brandsByCategory[activeCategory.value] || brandsByCategory.smartphone)

const categoryPlaceholderText = computed(() => {
  switch (activeCategory.value) {
    case 'laptop': return '코딩·업무용 노트북이 필요해요.'
    case 'tablet': return '인강·필기용 가벼운 태블릿이 필요해요.'
    case 'smartwatch': return '운동용 방수 스마트워치가 필요해요.'
    case 'earbuds': return '통화와 노이즈캔슬링이 좋은 무선이어폰이 필요해요.'
    case 'speaker': return '아웃도어 방수 블루투스 스피커가 필요해요.'
    default: return '사진을 많이 찍을 스마트폰이 필요해요.'
  }
})

const hasBudget = computed(() => {
  const n = Number(form.budget)
  return form.budget !== '' && Number.isFinite(n) && n > 0
})

const usageSummaryText = computed(() => {
  if (!form.usages.length) return '선택 없음 (1개 이상 필수)'
  return form.usages.map(k => purposes[k] || k).join(', ')
})

const brandSummaryText = computed(() => {
  if (!form.brands.length) return '전체 (상관없음)'
  return form.brands.map(b => BRAND_DISPLAY_KR[b] || b).join(', ')
})

const nlExamplePrompts = computed(() => {
  if (isUpgradeRoute.value) {
    const upgradeMap = {
      smartphone: [
        '배터리가 너무 빨리 닳고 버벅거려서 150만원 이하로 바꾸고 싶어요',
        '지금 쓰는 기기 고장도 없고 불만 없는데 바꿀 필요 있을까요?',
        '카메라 화질이 아쉽고 용량도 부족해서 180만원 이하로 교체하려고요'
      ],
      tablet: [
        '필기 펜 지연이 있고 화면이 작아서 130만원 이하 태블릿으로 바꾸고 싶어요',
        '지금 태블릿 별 불편 없고 만족하는데 신형으로 바꿀 필요 있을까요?',
        '영상 시청과 문서 작업용으로 80만원 이하 태블릿 교체 추천해 주세요'
      ],
      laptop: [
        '램이 부족하고 버벅거려서 200만원 이하 코딩용으로 바꾸고 싶어요',
        '지금 노트북 별 불편 없고 아직 쓸만한데 바꿀 필요 있을까요?',
        '맥북 쓰다가 윈도우 노트북 190만원 이하로 넘어가고 싶어요'
      ],
      smartwatch: [
        '배터리가 하루도 못 가서 50만원 이하 러닝 GPS 워치로 바꾸고 싶어요',
        '지금 스마트워치 불편 없이 잘 쓰고 있는데 바꿀 필요 있을까요?',
        '아이폰과 잘 연동되는 60만원 이하 워치로 교체하고 싶어요'
      ],
      earbuds: [
        '노캔이 약해서 30만원 이하 출퇴근용 무선 이어폰으로 바꾸고 싶어요',
        '지금 이어폰 음질도 좋고 불편 없는데 바꿀 필요 있을까요?',
        '통화 품질과 멀티포인트가 좋은 25만원 이하 이어폰으로 교체하려고요'
      ],
      speaker: [
        '출력이 아쉽고 야외 방수가 필요해서 25만원 이하 스피커로 바꾸고 싶어요',
        '지금 스피커 음질 만족하는데 바꿀 필요 있을까요?',
        '실내용 고음질 블루투스 스피커 40만원 이하로 교체하고 싶어요'
      ]
    }
    return upgradeMap[activeCategory.value] || upgradeMap.smartphone
  }
  const map = {
    smartphone: ['180만원 이하 카메라 제일 좋은 스마트폰', '100만원 이하 게임 잘 돌아가는 가성비 폰', '애플 아니면 안 써요 150만원 이하 가벼운 폰'],
    tablet: ['130만원 이하 필기 펜 지원 태블릿', '50만원 이하 인강·영상용 가성비 태블릿', '180만원 이하 그림 그리기 좋은 최고급 태블릿'],
    laptop: ['200만원 이하 대학생 코딩용 가벼운 노트북', '250만원 이하 영상편집 외장그래픽 노트북', '190만원 이하 맥북 말고 윈도우 노트북'],
    smartwatch: ['50만원 이하 러닝 GPS 방수 스마트워치', '60만원 이하 아이폰 호환 애플워치', '30만원대 배터리 오래가는 워치'],
    earbuds: ['30만원 이하 노캔 성능 좋은 무선 이어폰', '15만원 이하 출퇴근용 가성비 이어폰', '고음질 LDAC 멀티포인트 이어폰 35만원 이하'],
    speaker: ['15만원 이하 캠핑 야외 방수 스피커', '40만원 이하 음질 좋은 블루투스 스피커', '실내용 출력 강한 스피커 30만원대']
  }
  return map[activeCategory.value] || map.smartphone
})

function capacityText(d) {
  const cap = d.product?.storage_gb || d.manual_storage_gb
  if (cap) return cap >= 1024 && cap % 1024 === 0 ? `${cap / 1024}TB` : `${cap}GB`
  if (d.product?.ram_gb) return `RAM ${d.product.ram_gb}GB`
  if (['smartwatch', 'watch', 'earbuds', 'speaker'].includes(d.category)) return d.product?.color || ''
  return d.product?.color || '용량 미확인'
}

function switchCategory(code) {
  if (activeCategory.value === code) return
  activeCategory.value = code
  result.value = null
  appliedRecommendationBody.value = null
  error.value = ''
  dialog.value = null
  const match = filteredDevices.value[0]
  form.deviceId = match ? String(match.id) : ''
  form.min_storage_gb = null
  form.min_ram_gb = null
  form.max_weight_g = null
  form.min_refresh_hz = null
  form.require_pen = false
  form.require_keyboard = false
  form.require_cellular = false
  form.require_discrete_gpu = false
  form.require_anc = false
  form.require_water_resistance = false
  form.require_gps = false
  form.require_wireless_charging = false
  form.unsupported_requirements = []
  form.allowed_brands = []
  form.no_pain_confirmed = false
  form.pains = []
  form.satisfied = []
  form.intent = 'moderate'
  form.brands = []
  form.os = ''
  form.priorities = []
}

const controller = new AbortController()

async function applyDefaultUpgradeDevice() {
  if (route.path !== '/upgrade' || route.query.device || form.deviceId || !devices.value.length) return
  let preferredId = ''
  try {
    const offer = await callApi('/api/upgrade-offer', { signal: controller.signal })
    const offeredId = offer?.data?.current_device?.owned_device_id
    if (offeredId && devices.value.some(d => String(d.id) === String(offeredId))) {
      preferredId = String(offeredId)
    }
  } catch (_) {
    // ignore
  }
  if (!preferredId) {
    const fallbackDevice = filteredDevices.value.find(d => d.product?.verified) || filteredDevices.value[0] || devices.value[0]
    preferredId = fallbackDevice ? String(fallbackDevice.id) : ''
  }
  if (preferredId) form.deviceId = preferredId
}

watch(
  () => [route.path, route.query.device, route.query.category],
  async ([newPath, newDevice, newCategory]) => {
    if (newCategory && categories.some(c => c.code === newCategory)) {
      activeCategory.value = newCategory
    }
    if (newDevice && devices.value.some(d => String(d.id) === String(newDevice))) {
      devicesError.value = ''
      const matched = devices.value.find(d => String(d.id) === String(newDevice))
      if (matched) {
        const cat = matched.category === 'watch' ? 'smartwatch' : matched.category
        if (categories.some(c => c.code === cat)) activeCategory.value = cat
      }
      form.deviceId = String(newDevice)
      return
    }
    if (newPath === '/upgrade') {
      await applyDefaultUpgradeDevice()
    }
  }
)

async function loadProfile() {
  if (profileLoading.value) return
  profileLoading.value = true
  profileError.value = ''
  try {
    profile.value = (await api.profile(controller.signal)).data
    if (!form.usages.length) form.usages = [...(profile.value.common?.usages || [])]
    try {
      devices.value = (await api.devices(controller.signal)).data || []
      if (route.query.device && devices.value.some(d => String(d.id) === String(route.query.device))) {
        const matched = devices.value.find(d => String(d.id) === String(route.query.device))
        if (matched) {
          const cat = matched.category === 'watch' ? 'smartwatch' : matched.category
          if (categories.some(c => c.code === cat)) activeCategory.value = cat
        }
        form.deviceId = String(route.query.device)
      } else if (route.query.device) {
        devicesError.value = '선택한 기기를 찾을 수 없습니다. 본인의 등록 기기를 선택해 주세요.'
      } else if (route.query.category && categories.some(c => c.code === route.query.category)) {
        activeCategory.value = route.query.category
      } else {
        await applyDefaultUpgradeDevice()
      }
    } catch (e) {
      devicesError.value = recommendationMessage(e)
    }
  } catch (e) {
    if (e.name !== 'AbortError') profileError.value = recommendationMessage(e)
  } finally {
    profileLoading.value = false
  }
}

function restoreConversation(data) {
  if (!data?.conversation || Boolean(data.conversation.replacement_device_id) !== isUpgradeRoute.value) return
  dialog.value = data.conversation
  retryConversation.value = data.can_resume === true
  if (!conversationText.value) conversationText.value = data.conversation.text
  if (isUpgradeRoute.value) form.deviceId = data.conversation.replacement_device_id
  result.value = data
  const snap = data.applied_conditions || data.input_snapshot || (data.conversation?.confirmed ? {
    hard: data.conversation.confirmed,
    soft: data.conversation.confirmed_soft || {}
  } : null)
  if (snap && (snap.hard || snap.soft)) {
    appliedRecommendationBody.value = {
      category: 'smartphone',
      expected_profile_version: profile.value?.version,
      purchase_reason: data.conversation?.text || conversationText.value || '스마트폰 자연어 상담',
      hard: {
        ...(snap.hard || {}),
        usages: Array.isArray(snap.hard?.usages) && snap.hard.usages.length ? snap.hard.usages : (form.usages.length ? form.usages : ['communication'])
      },
      soft: { ...(snap.soft || {}) },
      ...(data.conversation?.replacement_device_id ? { replacement_device_id: data.conversation.replacement_device_id } : {})
    }
    initialPriorityOrder.value = Array.isArray(snap.soft?.priorities) ? [...snap.soft.priorities] : []
  }
}

async function sendTurn(body) {
  if (busy.value || !ready.value) return
  error.value = ''
  retryConversation.value = false
  busy.value = true
  try {
    const response = await api.sendConversation(body, controller.signal)
    const data = response?.data
    if (!data?.conversation || !['recommend', 'no_match', 'clarify', 'keep', 'defer'].includes(data.status)) throw { code: 'INVALID_RESPONSE' }
    restoreConversation(data)
  } catch (e) {
    if (e.name === 'AbortError') return
    error.value = e.code === 'INVALID_INPUT' ? '답변 형식이나 선택한 항목을 확인해 주세요.' : recommendationMessage(e)
    if (!['INVALID_INPUT', 'PROFILE_CHANGED', 'AUTH_REQUIRED', 'CSRF_INVALID', 'CONVERSATION_EXPIRED'].includes(e.code)) {
      try {
        const { data } = await api.conversation(controller.signal)
        restoreConversation(data)
        retryConversation.value = data?.can_resume === true
      } catch (_) { /* preserve */ }
    }
  } finally {
    busy.value = false
    await nextTick()
    if (dialog.value?.questions?.length && !error.value) {
      document.querySelector('.conversation-questions input, .conversation-questions select, .conversation-questions textarea')?.focus()
    } else {
      resultRegion.value?.focus()
    }
  }
}

async function startConversation() {
  if (!conversationText.value.trim() || (isUpgradeRoute.value && !form.deviceId)) return
  if (!isUpgradeRoute.value) {
    const detected = detectCategoryFromText(conversationText.value)
    if (detected && detected !== activeCategory.value) {
      switchCategory(detected)
    }
  }
  if (activeCategory.value === 'smartphone') {
    return sendTurn({
      action: 'start',
      mode: isUpgradeRoute.value ? 'upgrade' : 'purchase',
      text: conversationText.value,
      ...(isUpgradeRoute.value ? { replacement_device_id: form.deviceId } : {})
    })
  }

  // Multi-category NL analysis & direct recommendation
  if (busy.value || !ready.value) return
  busy.value = true
  error.value = ''
  result.value = null
  try {
    profile.value = (await api.profile(controller.signal)).data
    if (!ready.value) throw { code: 'PROFILE_INCOMPLETE' }

    let draft = {}
    let analysisQuestions = []
    let analysisUncertainties = []
    const isRefinementPatch = Boolean(
      !isUpgradeRoute.value &&
      appliedRecommendationBody.value &&
      appliedRecommendationBody.value.category === activeCategory.value &&
      /(?:올려|늘려|보태|더\s*쓰|추가|낮춰|줄여|깎아|내려|빼고|빼줘|제외|풀어|해제|없이|말고|상관없|무관|대신|말고는|에서\s+\d)/.test(conversationText.value)
    )
    let analysisIntentType = null
    if (!isRefinementPatch) {
      form.pains = []
      form.satisfied = []
      form.intent = 'moderate'
      form.no_pain_confirmed = false
    }
    try {
      const analysisRes = await api.analyze({
        purpose: 'purchase',
        text: conversationText.value,
        category: activeCategory.value,
        ...(isRefinementPatch ? {
          previous_draft: {
            category: activeCategory.value,
            hard: appliedRecommendationBody.value.hard || {},
            soft: appliedRecommendationBody.value.soft || {}
          }
        } : {})
      }, controller.signal)
      draft = analysisRes.data?.draft || {}
      analysisQuestions = Array.isArray(analysisRes.data?.questions) ? analysisRes.data.questions : []
      analysisUncertainties = Array.isArray(analysisRes.data?.uncertainties) ? analysisRes.data.uncertainties : []
      analysisIntentType = analysisRes.data?.ai_meta?.intent_type || draft.intent_type || null
    } catch (_) {
      // If AI analysis times out or falls back, recover budget deterministically from user text
      const fallbackBudget = parseLocalBudgetFallback(conversationText.value)
      if (fallbackBudget.budget_unlimited) {
        draft = { hard: { budget_unlimited: true } }
      } else if (fallbackBudget.budget_max_krw) {
        draft = { hard: { budget_max_krw: fallbackBudget.budget_max_krw } }
      }
    }

    if (analysisIntentType === 'out_of_domain') {
      result.value = {
        status: 'no_match',
        category: activeCategory.value,
        items: [],
        questions: analysisQuestions.length ? analysisQuestions : ['기기로움은 스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커(및 조립 PC)만 추천합니다. 원하시는 IT 제품군과 예산·용도를 알려 주세요.'],
        uncertainties: analysisUncertainties
      }
      return
    }

    // 이전 자연어 상담의 임시 필터 상태가 다음 상담으로 누수되지 않도록 초기화 후 이번 draft 기준으로 반영
    if (draft.hard?.budget_max_krw) form.budget = draft.hard.budget_max_krw
    if (Array.isArray(draft.hard?.usages) && draft.hard.usages.length) form.usages = [...draft.hard.usages]
    if (Array.isArray(draft.soft?.preferred_brands) && draft.soft.preferred_brands.length) {
      form.brands = [...draft.soft.preferred_brands]
    }
    if (Array.isArray(draft.soft?.priorities) && draft.soft.priorities.length) {
      form.priorities = [...draft.soft.priorities]
    }

    const isBudgetUnlimited = draft.hard?.budget_unlimited === true
    const resolvedBudget = isBudgetUnlimited
      ? null
      : (draft.hard?.budget_max_krw || (Number(form.budget) > 0 ? Number(form.budget) : null))

    // 예산 미입력(무제한 아님) 또는 분석 단계에서 충돌·확인 질문이 발생한 경우 임의 예산(200만원)으로 강행하지 않고 clarify로 안내
    if (!isBudgetUnlimited && !resolvedBudget && !(isUpgradeRoute.value && form.deviceId)) {
      result.value = {
        status: 'clarify',
        category: activeCategory.value,
        items: [],
        questions: analysisQuestions.length ? analysisQuestions : ['이번 구매의 최대 예산(원)을 알려주세요.'],
        uncertainties: analysisUncertainties
      }
      return
    }

    const CATEGORY_DEFAULT_USAGES = {
      tablet: ['study', 'video'],
      laptop: ['work', 'video'],
      smartwatch: ['fitness', 'communication'],
      earbuds: ['music', 'communication'],
      speaker: ['music', 'video']
    }
    const resolvedUsages = (draft.hard?.usages && draft.hard.usages.length)
      ? draft.hard.usages
      : (activeCategory.value === 'smartphone'
          ? (form.usages.length ? form.usages : ['video'])
          : (CATEGORY_DEFAULT_USAGES[activeCategory.value] || ['video']))

    const hasNlBrandOrOs =
      (Array.isArray(draft.hard?.allowed_brands) && draft.hard.allowed_brands.length > 0) ||
      (Array.isArray(draft.hard?.excluded_brands) && draft.hard.excluded_brands.length > 0) ||
      (Array.isArray(draft.soft?.preferred_brands) && draft.soft.preferred_brands.length > 0) ||
      Boolean(draft.hard?.required_os || draft.hard?.compatible_os || draft.soft?.preferred_os)

    let inferredWatchCompatOs = draft.hard?.compatible_os || null
    if (activeCategory.value === 'smartwatch' && !inferredWatchCompatOs && !hasNlBrandOrOs) {
      const eco = String(profile.value?.common?.ecosystem || '').toLowerCase()
      const spOs = String(profile.value?.smartphone?.preferred_os || '').toLowerCase()
      const spBrands = Array.isArray(profile.value?.smartphone?.preferred_brands)
        ? profile.value.smartphone.preferred_brands.map(b => String(b).toLowerCase())
        : []
      if (eco === 'apple' || spOs === 'ios' || (spBrands.length === 1 && spBrands[0] === 'apple')) {
        inferredWatchCompatOs = 'ios'
      } else if (eco === 'android' || spOs === 'android' || (spBrands.length === 1 && spBrands[0] === 'samsung')) {
        inferredWatchCompatOs = 'android'
      }
    }

    const hard = {
      ...(draft.hard?.budget_min_krw ? { budget_min_krw: draft.hard.budget_min_krw } : {}),
      ...(isBudgetUnlimited ? { budget_unlimited: true } : (resolvedBudget ? { budget_max_krw: resolvedBudget } : {})),
      usages: resolvedUsages,
      ...(draft.hard?.required_os ? { required_os: draft.hard.required_os } : {}),
      ...(inferredWatchCompatOs ? { compatible_os: inferredWatchCompatOs } : {}),
      ...(Array.isArray(draft.hard?.allowed_brands) && draft.hard.allowed_brands.length ? { allowed_brands: draft.hard.allowed_brands } : {}),
      ...(Array.isArray(draft.hard?.excluded_brands) && draft.hard.excluded_brands.length ? { excluded_brands: draft.hard.excluded_brands } : {}),
      ...(draft.hard?.min_storage_gb ? { min_storage_gb: draft.hard.min_storage_gb } : {}),
      ...(draft.hard?.min_ram_gb ? { min_ram_gb: draft.hard.min_ram_gb } : {}),
      ...(draft.hard?.max_weight_g ? { max_weight_g: draft.hard.max_weight_g } : {}),
      ...(draft.hard?.min_refresh_hz ? { min_refresh_hz: draft.hard.min_refresh_hz } : {}),
      ...(draft.hard?.min_screen_inches ? { min_screen_inches: draft.hard.min_screen_inches } : {}),
      ...(draft.hard?.max_screen_inches ? { max_screen_inches: draft.hard.max_screen_inches } : {}),
      ...(draft.hard?.min_battery_mah ? { min_battery_mah: draft.hard.min_battery_mah } : {}),
      ...(draft.hard?.min_battery_wh ? { min_battery_wh: draft.hard.min_battery_wh } : {}),
      ...(draft.hard?.min_battery_hours ? { min_battery_hours: draft.hard.min_battery_hours } : {}),
      ...(draft.hard?.min_wired_charging_w ? { min_wired_charging_w: draft.hard.min_wired_charging_w } : {}),
      ...(draft.hard?.min_power_w ? { min_power_w: draft.hard.min_power_w } : {}),
      ...(draft.hard?.min_water_resistance_rank ? { min_water_resistance_rank: draft.hard.min_water_resistance_rank } : {}),
      ...(draft.hard?.min_gpu_tier ? { min_gpu_tier: draft.hard.min_gpu_tier } : {}),
      ...(draft.hard?.min_case_size_mm ? { min_case_size_mm: draft.hard.min_case_size_mm } : {}),
      ...(draft.hard?.max_case_size_mm ? { max_case_size_mm: draft.hard.max_case_size_mm } : {}),
      ...(draft.hard?.min_release_year ? { min_release_year: draft.hard.min_release_year } : {}),
      ...(Array.isArray(draft.hard?.required_codecs) && draft.hard.required_codecs.length ? { required_codecs: draft.hard.required_codecs } : {}),
      ...(Array.isArray(draft.hard?.required_ports) && draft.hard.required_ports.length ? { required_ports: draft.hard.required_ports } : {}),
      ...(draft.hard?.require_pen ? { require_pen: true } : {}),
      ...(draft.hard?.require_keyboard ? { require_keyboard: true } : {}),
      ...(draft.hard?.require_cellular ? { require_cellular: true } : {}),
      ...(draft.hard?.require_anc ? { require_anc: true } : {}),
      ...(draft.hard?.require_water_resistance ? { require_water_resistance: true } : {}),
      ...(draft.hard?.require_discrete_gpu ? { require_discrete_gpu: true } : {}),
      ...(draft.hard?.require_gps ? { require_gps: true } : {}),
      ...(draft.hard?.require_wireless_charging ? { require_wireless_charging: true } : {}),
      ...(draft.hard?.require_multipoint ? { require_multipoint: true } : {}),
      ...(draft.hard?.require_transparency_mode ? { require_transparency_mode: true } : {}),
      ...(draft.hard?.require_multipairing ? { require_multipairing: true } : {}),
      ...(Array.isArray(draft.hard?.unsupported_requirements) && draft.hard.unsupported_requirements.length ? { unsupported_requirements: draft.hard.unsupported_requirements } : {})
    }

    const soft = {
      preferred_brands: Array.isArray(draft.soft?.preferred_brands)
        ? draft.soft.preferred_brands
        : (hasNlBrandOrOs ? [] : (form.brands || [])),
      priorities: Array.isArray(draft.soft?.priorities) && draft.soft.priorities.length
        ? draft.soft.priorities
        : (form.priorities || []),
      preferred_os: draft.soft?.preferred_os || null,
      ...(draft.soft?.spending_intent ? { spending_intent: draft.soft.spending_intent } : {}),
      ...(draft.soft?.value_focus ? { value_focus: draft.soft.value_focus } : {}),
      ...(Array.isArray(draft.soft?.conceded_axes) && draft.soft.conceded_axes.length ? { conceded_axes: draft.soft.conceded_axes } : {}),
      ...(Array.isArray(draft.soft?.target_games) && draft.soft.target_games.length ? { target_games: draft.soft.target_games } : {}),
      ...(draft.soft?.game_tier ? { game_tier: draft.soft.game_tier } : {})
    }

    const recBody = {
      category: activeCategory.value,
      expected_profile_version: profile.value.version,
      purchase_reason: conversationText.value.trim().slice(0, 300),
      hard,
      soft
    }

    if (isUpgradeRoute.value && form.deviceId) {
      const textLowIntent = /만족|불편\s*(이|은)?\s*없|교체\s*의향\s*(이|은)?\s*낮|바꿀\s*생각\s*(이|은)?\s*없|계속\s*쓰|그대로\s*쓸|유지|문제\s*(이|은)?\s*없|고장\s*(이|은)?\s*없/.test(conversationText.value)
      const textHighIntent = /교체하고\s*싶|바꾸고\s*싶|바꿀래|교체\s*의향\s*(이|은)?\s*높|새로\s*사|불편해서\s*못|고장\s*나|너무\s*느려/.test(conversationText.value)

      let upgradeIntent = 'moderate'
      if (draft.upgrade?.replacement_intent && ['low_or_keep_if_okay', 'high', 'moderate'].includes(draft.upgrade.replacement_intent)) {
        upgradeIntent = draft.upgrade.replacement_intent
      } else if (textLowIntent && !textHighIntent) {
        upgradeIntent = 'low_or_keep_if_okay'
      } else if (textHighIntent && !textLowIntent) {
        upgradeIntent = 'high'
      } else if (form.intent && ['low_or_keep_if_okay', 'high'].includes(form.intent)) {
        upgradeIntent = form.intent
      } else if (form.intent) {
        upgradeIntent = form.intent
      }

      let upgradePains = Array.isArray(draft.upgrade?.pain_points)
        ? draft.upgrade.pain_points
        : (Array.isArray(form.pains) ? form.pains : [])

      if (/불편\s*(이|은)?\s*없|문제\s*(이|은)?\s*없|고장\s*(이|은)?\s*없/.test(conversationText.value)) {
        upgradePains = []
      }

      const upgradeSatisfied = Array.isArray(form.satisfied) && form.satisfied.length
        ? form.satisfied
        : (Array.isArray(draft.upgrade?.satisfied_aspects) ? draft.upgrade.satisfied_aspects : [])

      const isLowOrKeep = upgradeIntent === 'low_or_keep_if_okay'
      const userStatedNoPain = /불편\s*(이|은)?\s*없|문제\s*(이|은)?\s*없|고장\s*(이|은)?\s*없/.test(conversationText.value)
      const noPain = Boolean(
        upgradePains.length === 0 && (
          form.no_pain_confirmed ||
          (isLowOrKeep && userStatedNoPain) ||
          isLowOrKeep
        )
      )

      form.intent = upgradeIntent
      form.pains = upgradePains
      form.satisfied = upgradeSatisfied
      form.no_pain_confirmed = noPain

      recBody.replacement_device_id = String(form.deviceId)
      recBody.purchase_reason = draft.upgrade?.reason || conversationText.value
      recBody.upgrade_context = {
        replacement_intent: upgradeIntent,
        satisfied_aspects: upgradeSatisfied,
        pain_points: upgradePains,
        ...(noPain && upgradePains.length === 0 ? { no_pain_confirmed: true } : {})
      }
    }

    const response = await api.recommend(recBody, controller.signal)
    if (!['recommend', 'no_match', 'clarify', 'keep', 'defer'].includes(response.data?.status)) {
      throw { code: 'INVALID_RESPONSE' }
    }
    appliedRecommendationBody.value = JSON.parse(JSON.stringify(recBody))
    initialPriorityOrder.value = Array.isArray(recBody.soft?.priorities) ? [...recBody.soft.priorities] : []
    result.value = response.data
    if (response.data?.status === 'clarify' && response.data?.questions?.length) {
      dialog.value = {
        text: conversationText.value,
        questions: response.data.questions.map((q, idx) => ({ id: 'q_' + idx, label: q, type: 'text' }))
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') error.value = recommendationMessage(e)
  } finally {
    busy.value = false
    await nextTick()
    resultRegion.value?.focus()
  }
}

function sendAnswer(questionId, answer) {
  return sendAnswerBatch([{ id: questionId, value: answer }])
}

async function sendAnswerBatch(entries) {
  if (!Array.isArray(entries) || !entries.length) return
  if (activeCategory.value === 'smartphone') {
    if (busy.value || !ready.value) return
    error.value = ''
    retryConversation.value = false
    busy.value = true
    let curId = dialog.value?.id
    let curRevision = dialog.value?.revision
    let lastData = null
    try {
      for (const entry of entries) {
        const response = await api.sendConversation(
          { action: 'answer', id: curId, revision: curRevision, question_id: entry.id, answer: entry.value },
          controller.signal
        )
        const data = response?.data
        if (!data?.conversation || !['recommend', 'no_match', 'clarify', 'keep', 'defer'].includes(data.status)) {
          throw { code: 'INVALID_RESPONSE' }
        }
        lastData = data
        curId = data.conversation.id
        curRevision = data.conversation.revision
        if (data.status !== 'clarify' || !data.conversation?.questions?.length) {
          break
        }
      }
      if (lastData) {
        restoreConversation(lastData)
      }
    } catch (e) {
      if (e.name === 'AbortError') return
      error.value = e.code === 'INVALID_INPUT' ? '답변 형식이나 선택한 항목을 확인해 주세요.' : recommendationMessage(e)
      if (!['INVALID_INPUT', 'PROFILE_CHANGED', 'AUTH_REQUIRED', 'CSRF_INVALID', 'CONVERSATION_EXPIRED'].includes(e.code)) {
        try {
          const { data } = await api.conversation(controller.signal)
          restoreConversation(data)
          retryConversation.value = data?.can_resume === true
        } catch (_) { /* preserve */ }
      }
    } finally {
      busy.value = false
      await nextTick()
      if (dialog.value?.questions?.length && !error.value) {
        document.querySelector('.conversation-questions input, .conversation-questions select, .conversation-questions textarea')?.focus()
      } else {
        resultRegion.value?.focus()
      }
    }
    return
  }

  // For other categories, apply all answers and re-run once
  for (const entry of entries) {
    const answer = entry.value
    conversationText.value += ` (추가 답변: ${answer})`
    const numMatch = String(answer).replace(/,/g, '').match(/\d+/)
    if (numMatch) {
      const val = Number(numMatch[0])
      if (/예산|가격|원/.test(String(answer)) || val > 10000) {
        form.budget = val > 10000 ? val : val * 10000
      } else if (/ram|램/i.test(String(answer))) {
        form.min_ram_gb = val
      } else if (/용량|저장|gb/i.test(String(answer))) {
        form.min_storage_gb = val
      }
    }
  }
  dialog.value = null
  return startConversation()
}

function resumeConversation() {
  if (activeCategory.value === 'smartphone') {
    const { id, revision } = dialog.value
    return sendTurn({ action: 'resume', id, revision })
  }
  dialog.value = null
  return startConversation()
}

async function submit() {
  if (busy.value || !ready.value) return
  error.value = ''
  result.value = null
  let reqBody
  try {
    reqBody = buildRecommendationRequest(form, profile.value.version, activeCategory.value)
  } catch (e) {
    error.value = e.message
    if (!hasBudget.value) currentStep.value = 1
    else if (!form.usages.length) currentStep.value = 2
    await nextTick()
    resultRegion.value?.focus()
    return
  }
  busy.value = true
  try {
    profile.value = (await api.profile(controller.signal)).data
    if (!ready.value) throw { code: 'PROFILE_INCOMPLETE' }
    const response = await api.recommend(reqBody, controller.signal)
    if (!['recommend', 'no_match', 'clarify', 'keep', 'defer'].includes(response.data?.status)) {
      throw { code: 'INVALID_RESPONSE' }
    }
    appliedRecommendationBody.value = JSON.parse(JSON.stringify(reqBody))
    result.value = response.data
  } catch (e) {
    if (e.name !== 'AbortError') error.value = recommendationMessage(e)
  } finally {
    busy.value = false
    await nextTick()
    resultRegion.value?.focus()
  }
}

async function loadConversation() {
  if (!ready.value || activeCategory.value !== 'smartphone') return
  try {
    restoreConversation((await api.conversation(controller.signal)).data)
  } catch (_) {
    /* starting a new conversation remains available */
  }
}

watch(isUpgradeRoute, () => {
  dialog.value = null
  result.value = null
  conversationText.value = ''
  retryConversation.value = false
  if (activeCategory.value === 'smartphone') loadConversation()
})

onMounted(async () => {
  await loadProfile()
  await loadConversation()
})
onBeforeUnmount(() => controller.abort())
</script>

<style scoped>
.recommend-page .member-heading p {
  max-width: none;
  word-break: keep-all;
}

.status-note {
  margin-bottom: 16px;
  font-size: 14px;
  color: var(--text2, #52525b);
}

.recognized-conditions-bar {
  margin: 18px 0 14px;
  padding: 16px 18px;
  border-radius: 16px;
  border: 1px solid var(--line, #e5e5e7);
  background: var(--card, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.recognized-bar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.recognized-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13.5px;
}

.recognized-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 9999px;
  background: #1d4ed8;
  color: #ffffff;
  font-size: 11px;
  font-weight: 750;
}

.recognized-title-wrap small {
  color: var(--mute, #71717a);
  font-size: 12px;
}

.recognized-reset-btn {
  background: transparent;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 9999px;
  padding: 4px 12px;
  font-size: 12px;
  font-weight: 650;
  color: var(--text2, #52525b);
  cursor: pointer;
}

.recognized-reset-btn:hover:not(:disabled) {
  border-color: var(--acc, #111111);
  color: var(--text, #111111);
}

.recognized-chips-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.recognized-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 9999px;
  font-size: 12.5px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--fill, #f8fafc);
  color: var(--text, #111111);
}

.recognized-chip.chip-hard {
  border-color: rgba(37, 99, 235, 0.3);
  background: rgba(37, 99, 235, 0.06);
}

.recognized-chip.chip-warn {
  border-color: rgba(220, 38, 38, 0.3);
  background: rgba(220, 38, 38, 0.06);
}

.recognized-chip.chip-soft {
  border-color: rgba(16, 185, 129, 0.3);
  background: rgba(16, 185, 129, 0.07);
}

.chip-category {
  font-size: 11px;
  color: var(--mute, #71717a);
  font-weight: 600;
}

.chip-value {
  font-weight: 700;
}

.chip-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: none;
  background: rgba(0, 0, 0, 0.08);
  color: var(--text, #111111);
  font-size: 10px;
  font-weight: 800;
  cursor: pointer;
  padding: 0;
  line-height: 1;
}

.chip-remove-btn:hover:not(:disabled) {
  background: rgba(220, 38, 38, 0.18);
  color: #b91c1c;
}

.nomatch-relax-strip {
  margin-top: 6px;
  padding-top: 12px;
  border-top: 1px dashed var(--line2, #d4d4d8);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.nomatch-relax-label {
  font-size: 12.5px;
  font-weight: 700;
  color: #b45309;
}

.nomatch-relax-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.nomatch-relax-btn {
  padding: 6px 13px;
  border-radius: 9999px;
  border: 1px solid rgba(217, 119, 6, 0.4);
  background: rgba(245, 158, 11, 0.1);
  color: var(--text, #111111);
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
  transition: all 0.15s ease;
}

.nomatch-relax-btn:hover:not(:disabled) {
  background: #d97706;
  border-color: #d97706;
  color: #ffffff;
}

.alert-link {
  font-weight: 700;
  text-decoration: underline;
  margin-left: 8px;
  color: inherit;
}

/* Category Tabs (Identical to CompareView) */
.category-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.cat-tab-btn {
  padding: 9px 20px;
  font-size: 14px;
  font-weight: 600;
  border-radius: 9999px;
  border: 1px solid var(--line2, #e5e5e7);
  background: var(--card, #ffffff);
  color: var(--text2, #52525b);
  cursor: pointer;
  transition: all .15s ease;
}
.cat-tab-btn:hover {
  background: var(--fill2, #f5f5f7);
  color: var(--text, #111111);
  border-color: var(--acc, #d4d4d8);
}
.cat-tab-btn.active {
  background: var(--acc, #111111);
  border-color: var(--acc, #111111);
  color: #ffffff;
  font-weight: 700;
}

/* Wizard Stepper Bar */
.wizard-steps-nav {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 24px;
}

.wizard-step-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--card, #ffffff);
  color: var(--text, #111111);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 14px;
  padding: 14px 18px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.wizard-step-btn:hover {
  background: var(--fill, #fafafa);
  border-color: var(--line2, #d4d4d8);
}

.wizard-step-btn.active {
  background: var(--acc, #111111);
  border-color: var(--acc, #111111);
  color: #ffffff;
}

.step-num {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--fill2, #f5f5f7);
  color: var(--text, #111111);
  font-size: 12px;
  font-weight: 800;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.wizard-step-btn.active .step-num {
  background: #ffffff;
  color: #0b1324;
}

.wizard-step-btn.done:not(.active) .step-num {
  background: var(--acc, #111111);
  color: #ffffff;
}

.step-meta strong {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: inherit;
}

.step-meta small {
  display: block;
  font-size: 11px;
  color: var(--mute, #71717a);
  margin-top: 2px;
}

.wizard-step-btn.active .step-meta small {
  color: rgba(255, 255, 255, 0.8);
}

.wizard-card {
  padding: 32px !important;
}

.panel-header {
  margin-bottom: 28px;
}

.step-badge {
  display: inline-block;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: var(--acc2, #52525b);
  background: var(--a15, #f4f4f5);
  padding: 4px 10px;
  border-radius: 6px;
  margin-bottom: 12px;
}

.panel-header h2 {
  font-size: 24px;
  font-weight: 800;
  letter-spacing: -0.03em;
  margin-bottom: 8px;
}

.panel-header p {
  font-size: 14px;
  color: var(--text2, #52525b);
  line-height: 1.5;
}

/* Quick budget preset chips */
.budget-presets {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}

.preset-chip {
  padding: 9px 18px;
  font-size: 14px;
  font-weight: 600;
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 9999px;
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  cursor: pointer;
  transition: all 0.15s ease;
}

.preset-chip:hover {
  border-color: var(--acc, #d4d4d8);
  background: var(--fill2, #f5f5f7);
  color: var(--text, #111111);
}

.preset-chip.active {
  background: var(--acc, #111111);
  border-color: var(--acc, #111111);
  color: #ffffff;
}

/* Usage Purposes Grid */
.usage-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 28px;
}

.usage-tile {
  display: flex !important;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  background: var(--card-inner, #ffffff);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 14px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.usage-tile:hover {
  background: var(--fill, #fafafa);
  border-color: var(--line2, #d4d4d8);
}

.usage-tile.checked {
  border-color: var(--acc, #111111);
  background: var(--a08, #fbfbfb);
  box-shadow: inset 0 0 0 1px var(--acc, #111111);
}

.usage-tile input {
  margin-top: 3px;
}

.tile-icon {
  color: var(--text2, #52525b);
  margin-top: 2px;
}

.usage-tile.checked .tile-icon {
  color: var(--acc2, #111111);
}

.tile-copy strong {
  display: block;
  font-size: 15px;
  font-weight: 700;
  color: var(--text, #111111);
}

.tile-copy small {
  display: block;
  font-size: 13px;
  color: var(--mute, #71717a);
  margin-top: 3px;
  line-height: 1.45;
}

/* Category Extra Requirements Box */
.category-extra-options {
  margin-top: 24px;
  padding: 20px;
  background: var(--fill, #f9f9fb);
  border-radius: 14px;
  border: 1px solid var(--line, #e5e5e7);
}
.category-extra-options h3 {
  font-size: 15px;
  font-weight: 700;
  margin-bottom: 12px;
  color: var(--text, #111111);
}
.extra-controls {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.control-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text2, #52525b);
}
.choice-group.mini {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.brand-tile.mini {
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 8px;
  border: 1px solid var(--line, #e5e5e7);
  background: var(--card-inner, #fff);
  color: var(--text, #111);
  cursor: pointer;
}
.brand-tile.mini.checked {
  background: var(--acc, #111);
  color: #fff;
  border-color: var(--acc, #111);
}

/* Brand Grid */
.brand-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 28px;
}

.brand-tile {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  padding: 20px 14px;
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 14px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.brand-tile input {
  display: none;
}

.brand-tile:hover {
  background: var(--fill, #fafafa);
  border-color: var(--line2, #d4d4d8);
}

.brand-tile.checked {
  border-color: var(--acc, #111111);
  background: var(--acc, #111111);
  color: #ffffff;
}

.brand-tile strong {
  font-size: 15px;
  font-weight: 700;
}

.brand-tile small {
  font-size: 12px;
  color: var(--mute, #71717a);
  margin-top: 4px;
}

.brand-tile.checked small {
  color: rgba(255, 255, 255, 0.8);
}

/* Live summary strip */
.wizard-summary-box {
  background: var(--fill, #f5f5f7);
  border-radius: 14px;
  padding: 16px 20px;
  margin-bottom: 24px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 16px;
}

.summary-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sum-key {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--mute, #71717a);
  letter-spacing: 0.05em;
}

.sum-val {
  font-size: 14px;
  font-weight: 700;
  color: var(--text, #111111);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Stepper Bottom Navigation */
.wizard-footer-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid var(--line, #f0f0f2);
}

.wizard-footer-nav.end {
  justify-content: flex-end;
}

.nav-prev-btn, .nav-next-btn {
  padding: 12px 20px;
  font-size: 14px;
  font-weight: 700;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.nav-prev-btn {
  background: var(--fill, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  color: var(--text, #111111);
}

.nav-prev-btn:hover {
  background: var(--fill2, #ebebee);
}

.nav-next-btn {
  background: var(--acc, #111111);
  border: 1px solid var(--acc, #111111);
  color: #ffffff;
}

.nav-next-btn:hover {
  background: var(--acc2, #27272a);
}

.submit-zone {
  margin-top: 16px;
}

.submit-cta-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.submit-caption {
  font-size: 12px;
  color: var(--mute, #71717a);
  margin: 0;
}

.manual-recommendation {
  margin-top: 32px;
  border-top: 1px solid var(--line, #e5e5e7);
  padding-top: 24px;
}

.manual-recommendation summary {
  font-size: 16px;
  font-weight: 700;
  cursor: pointer;
  padding: 8px 0;
  color: var(--text, #111111);
}

.nl-prompt-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  margin-bottom: 10px;
}

.nl-prompt-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  background: linear-gradient(135deg, #2563eb, #4f46e5);
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.02em;
  box-shadow: 0 3px 10px rgba(37, 99, 235, 0.25);
}

.nl-prompt-label {
  font-size: 16px !important;
  font-weight: 800 !important;
  color: var(--text, #1e3a8a) !important;
  margin: 0 !important;
}

.nl-prompt-hint {
  font-size: 13px;
  color: var(--mute, #475569);
  font-weight: 500;
}

.nl-prompt-textarea {
  width: 100%;
  padding: 14px 16px !important;
  font-size: 15.5px !important;
  line-height: 1.65 !important;
  color: var(--text, #0f172a) !important;
  background: var(--card-inner, #ffffff) !important;
  border: 1.5px solid var(--line2, #93c5fd) !important;
  border-radius: 14px !important;
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.08);
  transition: border-color 0.2s ease, box-shadow 0.2s ease, background-color 0.2s ease;
}

.nl-prompt-textarea:focus {
  outline: none !important;
  border-color: var(--acc, #2563eb) !important;
  background: var(--card, #ffffff) !important;
  box-shadow: 0 0 0 4px var(--a15, rgba(37, 99, 235, 0.16)) !important;
}

.nl-prompt-textarea::placeholder {
  color: var(--mute, #64748b);
  font-weight: 500;
}

.nl-example-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 10px 0 14px;
}

.nl-example-caption {
  font-size: 12px;
  font-weight: 700;
  color: var(--acc2, #2563eb);
}

.nl-example-chip {
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--a25, #bfdbfe);
  background: var(--a08, #eff6ff);
  color: var(--acc2, #1d4ed8);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, transform 0.15s ease;
}

.nl-example-chip:hover:not(:disabled) {
  background: var(--a15, #dbeafe);
  transform: translateY(-1px);
}

.aspect-fieldset {
  border: 0;
  padding: 0;
  margin: 18px 0 6px;
}
.aspect-legend {
  font-size: 14px;
  font-weight: 700;
  color: var(--text, #0f172a);
  margin-bottom: 10px;
}
.aspect-count {
  font-size: 12px;
  font-weight: 600;
  color: var(--mute, #64748b);
  margin-left: 4px;
}
.aspect-chip-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.aspect-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--line2, #cbd5e1);
  background: var(--card-inner, #f8fafc);
  color: var(--text2, #334155);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
.aspect-chip input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.aspect-chip.is-selected {
  border-color: var(--acc, #0077ff);
  background: var(--a15, rgba(0, 119, 255, 0.14));
  color: var(--acc2, #0077ff);
}
.aspect-chip.is-disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.recommendation-output {
  margin-top: 48px;
}

@media (max-width: 768px) {
  .wizard-steps-nav {
    grid-template-columns: 1fr;
  }
  .usage-grid, .brand-grid {
    grid-template-columns: 1fr;
  }
  .wizard-card {
    padding: 20px !important;
  }
  .wizard-footer-nav {
    flex-direction: column;
    align-items: stretch;
  }
  .submit-cta-wrap {
    align-items: stretch;
  }
}
</style>
