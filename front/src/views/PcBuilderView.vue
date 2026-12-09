<template>
  <section class="pc-page" :data-home-theme="themeStore.current">
    <div class="pc-wrap">
      <header class="pc-head">
        <div class="pc-eyebrow">PC-FIT · 12대 호환성 자동 검증</div>
        <h1 class="pc-title">맞춤 8부품 조립 PC 추천</h1>
        <p class="pc-lead">
          용도·예산 선택 → 크기·전력·규격 호환 자동 검증 · <span class="pc-inline-ref">다나와 참고가</span> 기준
        </p>

        <div class="pc-tabs" role="tablist" aria-label="조립 PC 기능 탭">
          <button
            type="button"
            role="tab"
            class="pc-tab"
            :class="{ 'is-active': activeTab === 'build' }"
            :aria-selected="activeTab === 'build' ? 'true' : 'false'"
            @click="activeTab = 'build'"
          >
            견적 추천 · 호환성 검사
          </button>
          <button
            v-if="false"
            type="button"
            role="tab"
            class="pc-tab"
            :class="{ 'is-active': activeTab === 'owned' }"
            :aria-selected="activeTab === 'owned' ? 'true' : 'false'"
            @click="switchToOwnedTab"
          >
            내 PC 부품 진단 (KEEP / REPLACE)
          </button>
          <button
            type="button"
            role="tab"
            class="pc-tab"
            :class="{ 'is-active': activeTab === 'saved' }"
            :aria-selected="activeTab === 'saved' ? 'true' : 'false'"
            @click="switchToSavedTab"
          >
            내 저장 견적함<span v-if="savedBuilds.length" class="pc-tab-count"> ({{ savedBuilds.length }})</span>
          </button>
          <button
            type="button"
            class="pc-help-pill"
            aria-label="컴퓨터 부품 역할 쉽게 보기"
            @click="showHelpModal = true"
          >
            <span class="pc-qmark">?</span> 부품 역할 쉽게 보기
          </button>
        </div>
      </header>

      <!-- TAB 1: 견적 만들기 -->
      <div v-if="activeTab === 'build'" class="pc-section">
        <div class="pc-card pc-wizard">
          <!-- 자연어 빠른 입력 (Gemini AI 구조화 분석 + 1~3단계 자동 동기화) -->
          <div class="pc-nl-box">
            <div class="pc-nl-head">
              <label for="pc-nl-input" class="pc-label">자연어 한 줄 요청 (선택)</label>
              <span class="pc-ai-badge">Gemini AI 자연어 견적</span>
            </div>
            <div class="pc-nl-row">
              <textarea
                id="pc-nl-input"
                v-model="nlText"
                rows="2"
                class="pc-input pc-nl-textarea"
                placeholder="예: 250만원으로 몬헌 와일즈 QHD 조용하게 돌릴 화이트 게이밍 PC 맞춰줘"
                @keydown.enter.exact.prevent="runRecommend(true)"
              />
              <button type="button" class="pc-btn pc-btn--primary" :disabled="loading || !nlText.trim()" @click="runRecommend(true)">
                {{ loading ? 'AI 분석·계산 중...' : '바로 견적 산출' }}
              </button>
            </div>
            <div class="pc-nl-examples" aria-label="자연어 예시 프롬프트">
              <button
                v-for="ex in nlExamples"
                :key="ex"
                type="button"
                class="pc-ex-chip"
                :disabled="loading"
                @click="applyNlExample(ex)"
              >
                "{{ ex }}"
              </button>
            </div>
            <div v-if="result?.interpreted_input" class="pc-nl-understood" role="status">
              <div class="pc-nl-understood__head">
                <strong>AI가 이렇게 이해했어요</strong>
                <span class="pc-muted">({{ result.interpreted_input.parser_provider === 'gemini' ? 'Gemini AI 분석' : '정밀 규칙 분석' }} · 아래 1~3단계에 자동 반영됨)</span>
              </div>
              <p class="pc-nl-understood__text">{{ result.interpreted_input.summary }}</p>
              <div v-if="pcRecognizedChips.length" class="pc-nl-chip-row" aria-label="추출된 PC 견적 조건">
                <span v-for="c in pcRecognizedChips" :key="c.id" class="pc-nl-cond-chip">
                  <small>{{ c.group }}</small>
                  <strong>{{ c.label }}</strong>
                </span>
              </div>
              <ul v-if="result.interpreted_input.assumptions?.length" class="pc-nl-assumptions">
                <li v-for="(a, idx) in result.interpreted_input.assumptions" :key="idx">{{ a }}</li>
              </ul>
              <PriorityRankerBar
                v-if="pcActivePriorities.length >= 2"
                :priorities="pcActivePriorities"
                :initial-priorities="pcInitialPriorityOrder"
                :mode="form.priorityMode"
                category="pc"
                :disabled="loading"
                :default-open="false"
                apply-label="이 우선순위로 견적 다시 산출"
                @apply="applyPcPriorityReorder"
              />
            </div>
          </div>

          <div class="pc-manual-toggle-row">
            <button
              type="button"
              class="pc-manual-toggle-btn"
              :aria-expanded="showManualWizard ? 'true' : 'false'"
              @click="showManualWizard = !showManualWizard"
            >
              <span>{{ showManualWizard ? '직접 조건 선택 접기' : '조건을 직접 선택하기' }}</span>
              <span class="pc-manual-toggle-caret" aria-hidden="true">{{ showManualWizard ? '▴' : '▾' }}</span>
            </button>
          </div>

          <div v-if="showManualWizard" class="pc-manual-wizard">
          <div class="pc-stepbar" aria-label="단계별 조건 설정">
            <button
              v-for="s in [1, 2, 3]"
              :key="s"
              type="button"
              class="pc-stepbar__item"
              :class="{ 'is-on': step >= s }"
              @click="step = s"
            >
              0{{ s }} {{ s === 1 ? '용도 · 해상도' : s === 2 ? '게임 · 목표 사양' : '예산 · 브랜드 · 우선순위' }}
            </button>
          </div>

          <!-- Step 1: 용도 & 모니터 해상도 -->
          <div v-if="step === 1" class="pc-step-body">
            <p class="pc-q">주 사용 목적을 선택해 주세요</p>
            <div class="pc-opt-grid">
              <button
                v-for="u in usageOptions"
                :key="u.id"
                type="button"
                class="pc-opt"
                :class="{ 'is-on': form.usage === u.id }"
                @click="selectUsage(u.id)"
              >
                <strong>{{ u.label }}</strong>
                <span>{{ u.desc }}</span>
              </button>
            </div>

            <div class="pc-subrow">
              <div>
                <p class="pc-q pc-q--sm">모니터 해상도 · 주사율</p>
                <div class="pc-chips">
                  <button
                    v-for="d in displayOptions"
                    :key="d.id"
                    type="button"
                    class="pc-chip"
                    :class="{ 'is-on': form.displayKey === d.id }"
                    @click="form.displayKey = d.id"
                  >
                    {{ d.label }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Step 2: 목표 게임 & 옵션 티어 -->
          <div v-if="step === 2" class="pc-step-body">
            <p class="pc-q">주로 실행할 게임을 선택해 주세요 <small class="pc-muted">(최대 5개 · 공식 사양 DB 대조)</small></p>
            <div class="pc-chips">
              <button
                v-for="g in gameOptions"
                :key="g.slug"
                type="button"
                class="pc-chip"
                :class="{ 'is-on': form.targetGames.includes(g.slug) }"
                @click="toggleGame(g.slug)"
              >
                {{ g.title }}
              </button>
            </div>

            <p class="pc-q pc-q--sm" style="margin-top: 18px">목표 사양 티어</p>
            <div class="pc-chips">
              <button
                v-for="t in tierOptions"
                :key="t.id"
                type="button"
                class="pc-chip"
                :class="{ 'is-on': form.gameTier === t.id }"
                @click="form.gameTier = t.id"
              >
                {{ t.label }}
              </button>
            </div>
          </div>

          <!-- Step 3: 예산 · 브랜드 · 우선순위 -->
          <div v-if="step === 3" class="pc-step-body">
            <div class="pc-row-between">
              <p class="pc-q" style="margin: 0">목표 예산 상한</p>
              <strong class="pc-budget-num num">{{ formatManWon(form.budgetKrw) }} ({{ formatWon(form.budgetKrw) }})</strong>
            </div>
            <input
              v-model.number="form.budgetKrw"
              type="range"
              min="600000"
              max="4500000"
              step="50000"
              class="pc-range"
              aria-label="목표 예산 슬라이더"
            />
            <div class="pc-row-between pc-muted">
              <span>60만 원</span>
              <span>450만 원</span>
            </div>

            <div class="pc-subgrid">
              <div>
                <p class="pc-q pc-q--sm">선호 CPU 브랜드</p>
                <div class="pc-chips">
                  <button
                    v-for="b in brandOptions"
                    :key="b.id"
                    type="button"
                    class="pc-chip"
                    :class="{ 'is-on': form.cpuBrand === b.id }"
                    @click="form.cpuBrand = b.id"
                  >
                    {{ b.label }}
                  </button>
                </div>
              </div>

              <div>
                <p class="pc-q pc-q--sm">소비 성향</p>
                <div class="pc-chips">
                  <button
                    v-for="s in intentOptions"
                    :key="s.id"
                    type="button"
                    class="pc-chip"
                    :class="{ 'is-on': form.spendingIntent === s.id }"
                    @click="form.spendingIntent = s.id"
                  >
                    {{ s.label }}
                  </button>
                </div>
              </div>
            </div>

            <p class="pc-q pc-q--sm" style="margin-top: 16px">가중치 우선순위 (선택 순서대로 차등 반영)</p>
            <div class="pc-chips">
              <button
                v-for="p in priorityOptions"
                :key="p.id"
                type="button"
                class="pc-chip"
                :class="{ 'is-on': form.priorities.includes(p.id) }"
                @click="togglePriority(p.id)"
              >
                <span v-if="form.priorities.includes(p.id)" class="pc-prio-idx num">
                  {{ form.priorities.indexOf(p.id) + 1 }}
                </span>
                {{ p.label }}
              </button>
            </div>

            <PriorityRankerBar
              v-if="form.priorities.length >= 2"
              :priorities="form.priorities"
              :initial-priorities="pcInitialPriorityOrder.length ? pcInitialPriorityOrder : form.priorities"
              :mode="form.priorityMode"
              category="pc"
              :disabled="loading"
              :default-open="true"
              :show-apply-button="Boolean(result)"
              apply-label="이 우선순위로 견적 다시 산출"
              @change="onPcPriorityDraftChange"
              @apply="applyPcPriorityReorder"
            />

            <div v-if="Object.keys(keepOwnedPartIds).length" class="pc-keep-banner">
              <label class="pc-checkbox">
                <input v-model="useKeepOwned" type="checkbox" />
                <span>
                  진단된 내 보유 부품(<strong>{{ Object.keys(keepOwnedPartIds).join(', ').toUpperCase() }}</strong>)을 고정하고 나머지 부품만 맞춤 견적 받기
                </span>
              </label>
            </div>
          </div>

          <div class="pc-row-between pc-wizard__foot">
            <button type="button" class="pc-btn pc-btn--ghost" :disabled="step === 1" @click="step--">
              이전 단계
            </button>
            <div class="pc-wizard__actions">
              <button v-if="step < 3" type="button" class="pc-btn pc-btn--ghost" @click="step++">
                다음 단계
              </button>
              <button type="button" class="pc-btn pc-btn--primary" :disabled="loading" @click="runRecommend(false)">
                {{ loading ? '호환성·가중치 계산 중...' : '맞춤 8부품 견적 산출' }}
              </button>
            </div>
          </div>
          </div>
        </div>

        <p v-if="errorMsg" class="pc-alert pc-alert--err" role="alert">{{ errorMsg }}</p>

        <!-- no_match 안내 + 원클릭 대안 재산출 -->
        <div v-if="result && result.status === 'no_match'" class="pc-card pc-nomatch" role="status">
          <h3>조건을 모두 만족하는 호환 견적을 찾지 못했습니다</h3>
          <p v-for="(q, idx) in result.questions || []" :key="idx" class="pc-muted">{{ q }}</p>

          <div class="pc-nomatch-actions">
            <button
              v-if="form.gameTier === 'ultra'"
              type="button"
              class="pc-btn pc-btn--primary pc-btn--sm"
              :disabled="loading"
              @click="applyLowerTierAndRetry('high')"
            >
              고사양(High 144Hz/QHD)로 바로 다시 산출
            </button>
            <button
              v-else-if="form.gameTier === 'high'"
              type="button"
              class="pc-btn pc-btn--primary pc-btn--sm"
              :disabled="loading"
              @click="applyLowerTierAndRetry('recommended')"
            >
              권장 사양(표준)으로 바로 다시 산출
            </button>
            <button
              v-if="form.budgetKrw < 4500000"
              type="button"
              class="pc-btn pc-btn--ghost pc-btn--sm"
              :disabled="loading"
              @click="applyBudgetBoostAndRetry(500000)"
            >
              예산 +50만 원 올려서 다시 산출
            </button>
          </div>

          <div v-if="result.budget_alternatives?.length" class="pc-alt-box">
            <strong>예산 소폭 초과 대안</strong>
            <div v-for="(alt, i) in result.budget_alternatives" :key="i" class="pc-alt-row">
              <p style="margin: 0">{{ alt.summary }}</p>
              <button
                type="button"
                class="pc-mini-btn pc-mini-btn--acc"
                :disabled="loading"
                @click="applyBudgetAlternative(alt)"
              >
                이 대안으로 바로 적용
              </button>
            </div>
          </div>
        </div>

        <!-- 추천 결과 Top 1~3 -->
        <div v-if="activeBuild" ref="pcResultEl" class="pc-result">
          <!-- 입력한 자연어 · 성향 요약 배너 -->
          <div v-if="result?.interpreted_input?.raw_text || pcRecognizedChips.length" class="pc-result-context" role="region" aria-label="적용된 조건 및 성향 요약">
            <div v-if="result?.interpreted_input?.raw_text" class="pc-result-context__nl">
              <span class="pc-nl-pill">자연어 입력</span>
              <strong class="pc-nl-quote">“{{ result.interpreted_input.raw_text }}”</strong>
            </div>
            <div v-if="pcRecognizedChips.length" class="pc-nl-chip-row">
              <span v-for="c in pcRecognizedChips" :key="'res-chip-' + c.id" class="pc-nl-cond-chip">
                <small>{{ c.group }}</small>
                <strong>{{ c.label }}</strong>
              </span>
            </div>
          </div>

          <!-- 뷰 전환 탭 (간략하게 보기 | 상세보기 | 1·2·3순위 비교) + 순위 선택 -->
          <div class="pc-view-controls">
            <div class="pc-view-tabs" role="tablist" aria-label="견적 보기 방식">
              <button
                type="button"
                role="tab"
                class="pc-view-tab"
                :class="{ 'is-on': pcResultViewMode === 'simple' }"
                :aria-selected="pcResultViewMode === 'simple'"
                @click="pcResultViewMode = 'simple'"
              >
                간략하게 보기
              </button>
              <button
                type="button"
                role="tab"
                class="pc-view-tab"
                :class="{ 'is-on': pcResultViewMode === 'detail' }"
                :aria-selected="pcResultViewMode === 'detail'"
                @click="pcResultViewMode = 'detail'"
              >
                상세보기
              </button>
              <button
                v-if="builds.length > 1"
                type="button"
                role="tab"
                class="pc-view-tab"
                :class="{ 'is-on': pcResultViewMode === 'compare' }"
                :aria-selected="pcResultViewMode === 'compare'"
                @click="pcResultViewMode = 'compare'"
              >
                {{ builds.length === 2 ? '1·2순위 서로 비교하기' : '1·2·3순위 서로 비교하기' }}
              </button>
            </div>

            <div v-if="builds.length > 1 && pcResultViewMode !== 'compare'" class="pc-next-rec-wrap">
              <span class="pc-current-rank-pill">
                현재 <strong>{{ activeBuild.rank }}순위</strong> · 등급 {{ activeBuild.grade }}
              </span>
              <button
                type="button"
                class="pc-next-rec-btn"
                @click="cycleNextBuild"
              >
                다른 추천 받기 (다음 {{ ((selectedBuildIdx + 1) % builds.length) + 1 }}순위 →)
              </button>
            </div>
          </div>

          <!-- 1) 간략하게 보기 (기본 화면: 가독성 중심 큰 부품명 + 핵심 요약) -->
          <div v-if="pcResultViewMode === 'simple'" class="pc-grid">
            <div class="pc-card">
              <div class="pc-row-between" style="margin-bottom: 14px">
                <div class="pc-title-wrap">
                  <div class="pc-grade-badge" style="width: 40px; height: 40px; font-size: 18px">{{ activeBuild.grade }}</div>
                  <div>
                    <h2 class="pc-build-title" style="margin: 0">{{ activeBuild.rank }}순위 맞춤 8부품 요약</h2>
                    <p class="pc-muted" style="margin: 2px 0 0; font-size: 13px">{{ activeBuild.headline || buildShortSummary }}</p>
                  </div>
                </div>
                <div class="pc-head-actions">
                  <button
                    type="button"
                    class="pc-mini-btn pc-mini-btn--acc"
                    :disabled="saveLoading"
                    @click="handleSaveBuild"
                  >
                    {{ saveLoading ? '저장 중...' : '내 견적함에 저장' }}
                  </button>
                </div>
              </div>
              <p v-if="saveNotice" class="pc-save-notice" :class="{ 'is-err': saveNoticeError }">
                {{ saveNotice }}
                <router-link v-if="saveNeedsLogin" to="/login?next=/pc" class="pc-inline-link">로그인하러 가기 →</router-link>
              </p>

              <div class="pc-simple-grid">
                <article
                  v-for="cat in categoryOrder"
                  :key="'simple-' + cat.key"
                  class="pc-simple-card"
                  :class="{ 'is-owned': activeBuild.parts[cat.key]?.is_owned }"
                >
                  <div class="pc-simple-card__row">
                    <div class="pc-part-thumb" :class="{ 'is-photo': Boolean(activeBuild.parts[cat.key]?.image_url) }">
                      <img
                        :src="getPartImageSrc(cat.key, activeBuild.parts[cat.key])"
                        :alt="activeBuild.parts[cat.key]?.model_name || cat.label"
                        loading="lazy"
                        referrerpolicy="no-referrer"
                        @error="e => onPartImgError(e, cat.key, activeBuild.parts[cat.key])"
                      />
                    </div>
                    <div class="pc-simple-card__body">
                      <div class="pc-simple-card__head">
                        <span class="pc-part-cat">{{ cat.label }}</span>
                        <span v-if="activeBuild.parts[cat.key]?.is_owned" class="pc-tag pc-tag--ok">보유 부품 유지</span>
                      </div>
                      <h3 class="pc-simple-card__name" :title="activeBuild.parts[cat.key]?.model_name">
                        {{ activeBuild.parts[cat.key]?.model_name || '미선택' }}
                      </h3>
                      <div class="pc-simple-card__price num">
                        <template v-if="activeBuild.parts[cat.key]?.is_owned">0원 (재사용)</template>
                        <template v-else-if="activeBuild.parts[cat.key]?.reference_price?.amount_krw > 0">
                          {{ formatWon(activeBuild.parts[cat.key].reference_price.amount_krw) }}
                        </template>
                        <template v-else>추가 비용 없음</template>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </div>

            <aside class="pc-side">
              <div class="pc-card">
                <h3 class="pc-side-title">{{ activeBuild.rank }}순위 총 견적 합계</h3>
                <strong class="pc-total-num num">{{ formatWon(activeBuild.total_reference_krw) }}</strong>
                <small class="pc-ref-label">{{ buildPriceMetaLabel(activeBuild) }}</small>

                <div class="pc-meter" :class="{ 'is-over': activeBuild.total_reference_krw > form.budgetKrw }">
                  <div :style="{ width: Math.min(100, Math.round((activeBuild.total_reference_krw / form.budgetKrw) * 100)) + '%' }"></div>
                </div>
                <p class="pc-muted">
                  목표 예산({{ formatManWon(form.budgetKrw) }}) 대비
                  <strong class="num">{{ Math.round((activeBuild.total_reference_krw / form.budgetKrw) * 100) }}%</strong> 사용
                </p>

                <div style="margin-top: 12px">
                  <span
                    class="pc-tag"
                    :class="activeBuild.compatibility?.is_compatible ? 'pc-tag--ok' : 'pc-tag--err'"
                  >
                    {{ activeBuild.compatibility?.is_compatible ? '✓ 12대 호환성 이상 없음' : `오류 ${activeBuild.compatibility?.error_count}건` }}
                  </span>
                </div>

                <div v-if="activeBuild.game_evaluations?.length" class="pc-simple-game-note">
                  <strong>게임 체감:</strong>
                  {{ activeBuild.game_evaluations[0].title }} · {{ formatGameVerdict(activeBuild.game_evaluations[0]) }}
                </div>

                <div class="pc-simple-side-actions">
                  <button
                    v-if="builds.length > 1"
                    type="button"
                    class="pc-btn pc-btn--primary"
                    @click="pcResultViewMode = 'compare'"
                  >
                    1·2·3순위 서로 비교하기
                  </button>
                  <button
                    type="button"
                    class="pc-btn pc-btn--ghost"
                    @click="pcResultViewMode = 'detail'"
                  >
                    스펙 · 호환성 상세보기 ▾
                  </button>
                </div>
              </div>
            </aside>
          </div>

          <!-- 2) 1·2·3순위 서로 비교하기 (/compare 스타일 매트릭스 + 초록색 성향 추천 배지) -->
          <div v-else-if="pcResultViewMode === 'compare'" class="pc-card pc-rank-compare">
            <div class="pc-row-between" style="margin-bottom: 12px">
              <div>
                <h2 class="pc-build-title" style="margin: 0">추천 견적 나란히 비교</h2>
                <p class="pc-muted" style="margin: 4px 0 0">
                  입력하신 자연어·성향 기준으로 왜 각 순위와 부품이 선택되었는지 한눈에 비교합니다.
                </p>
              </div>
              <label class="pc-compare-diff-toggle">
                <input v-model="pcCompareOnlyDiff" type="checkbox" />
                <span>서로 다른 부품만 보기</span>
              </label>
            </div>

            <div class="pc-cmp-verdict-banner" role="status">
              <span class="pc-cmp-verdict-eyebrow">PERSONALIZED PC VERDICT</span>
              <strong>{{ pcCompareVerdictHeadline }}</strong>
              <p>{{ pcCompareVerdictSub }}</p>
            </div>

            <div class="pc-cmp-matrix">
              <div class="pc-cmp-matrix-row" :style="{ '--cmp-cols': builds.length }">
                <div class="pc-cmp-row-label">견적 요약</div>
                <div
                  v-for="(b, idx) in builds"
                  :key="'cmp-head-' + b.rank"
                  class="pc-cmp-head-cell"
                  :class="{ 'is-selected': selectedBuildIdx === idx, 'is-pref-win': idx === 0 }"
                >
                  <div class="pc-cmp-head-top">
                    <span class="pc-cmp-rank-tag">{{ b.rank }}순위 · 등급 {{ b.grade }}</span>
                    <span v-if="idx === 0" class="pc-cmp-green-pill">★ 성향·자연어 1순위</span>
                  </div>
                  <strong class="pc-cmp-head-price num">{{ formatWon(b.total_reference_krw) }}</strong>
                  <span class="pc-muted" style="font-size: 12px">
                    <template v-if="idx === 0">기준 추천 견적</template>
                    <template v-else>
                      1순위 대비 {{ b.total_reference_krw - builds[0].total_reference_krw >= 0 ? '+' : '-' }}{{ formatWon(Math.abs(b.total_reference_krw - builds[0].total_reference_krw)) }}
                    </template>
                  </span>
                  <span class="pc-cmp-reason-chip" :class="idx === 0 ? 'is-green' : ''">{{ getBuildCompareReason(b, idx) }}</span>
                  <button
                    type="button"
                    class="pc-btn pc-btn--sm"
                    :class="selectedBuildIdx === idx ? 'pc-btn--primary' : 'pc-btn--ghost'"
                    style="margin-top: 6px"
                    @click="selectBuildFromCompare(idx)"
                  >
                    {{ selectedBuildIdx === idx ? '현재 선택됨 ✓' : '이 견적으로 선택' }}
                  </button>
                </div>
              </div>

              <template v-for="cat in categoryOrder" :key="'cmp-cat-' + cat.key">
                <div
                  v-if="!pcCompareOnlyDiff || isPartDifferentAcrossBuilds(cat.key)"
                  class="pc-cmp-matrix-row"
                  :style="{ '--cmp-cols': builds.length }"
                >
                  <div class="pc-cmp-row-label">
                    <div>
                      <div>{{ cat.label }}</div>
                      <span v-if="isPartDifferentAcrossBuilds(cat.key)" class="pc-cmp-diff-pill">순위별 차이</span>
                    </div>
                  </div>
                  <div
                    v-for="(b, bIdx) in builds"
                    :key="'cmp-cell-' + b.rank + '-' + cat.key"
                    class="pc-cmp-part-cell"
                    :class="{
                      'is-pref-win': getComparePartHighlight(cat.key, b, bIdx).isWinner,
                      'is-diff': isPartDifferentAcrossBuilds(cat.key) && !getComparePartHighlight(cat.key, b, bIdx).isWinner
                    }"
                  >
                    <span v-if="getComparePartHighlight(cat.key, b, bIdx).badge" class="pc-cmp-green-pill pc-cmp-green-pill--sm">
                      {{ getComparePartHighlight(cat.key, b, bIdx).badge }}
                    </span>
                    <div class="pc-cmp-part-row">
                      <div class="pc-part-thumb pc-part-thumb--xs" :class="{ 'is-photo': Boolean(b.parts?.[cat.key]?.image_url) }">
                        <img
                          :src="getPartImageSrc(cat.key, b.parts?.[cat.key])"
                          :alt="b.parts?.[cat.key]?.model_name || cat.label"
                          loading="lazy"
                          referrerpolicy="no-referrer"
                          @error="e => onPartImgError(e, cat.key, b.parts?.[cat.key])"
                        />
                      </div>
                      <div class="pc-cmp-part-info">
                        <strong class="pc-cmp-part-name">{{ b.parts?.[cat.key]?.model_name || '미선택' }}</strong>
                        <span class="pc-muted num" style="font-size: 13px">
                          <template v-if="b.parts?.[cat.key]?.is_owned">0원 (보유 부품)</template>
                          <template v-else-if="b.parts?.[cat.key]?.reference_price?.amount_krw > 0">
                            {{ formatWon(b.parts[cat.key].reference_price.amount_krw) }}
                          </template>
                          <template v-else>추가 비용 없음</template>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <!-- 3) 상세보기 (기존 전체 8부품 상세 + 호환성 + 병목 + 게임 사양) -->
          <div v-else class="pc-grid">
            <!-- 좌측: 8대 부품 상세 & 교체 -->
            <div class="pc-card">
              <div class="pc-grade-head">
                <div class="pc-grade-badge">{{ activeBuild.grade }}</div>
                <div style="flex: 1; min-width: 0">
                  <div class="pc-row-between">
                    <div class="pc-title-wrap">
                      <h2 class="pc-build-title">{{ activeBuild.rank }}순위 맞춤 조립 구성</h2>
                      <span class="pc-ai-badge">
                        {{ result?.ai_report_meta?.provider === 'gemini' ? 'Gemini AI 피드백 리포트' : 'AI 맞춤 분석 리포트' }}
                      </span>
                    </div>
                    <div class="pc-head-actions">
                      <button
                        type="button"
                        class="pc-mini-btn pc-mini-btn--acc"
                        :disabled="saveLoading"
                        @click="handleSaveBuild"
                      >
                        {{ saveLoading ? '저장 중...' : '내 견적함에 저장' }}
                      </button>
                      <button
                        type="button"
                        class="pc-mini-btn"
                        @click="copyBuildSummary"
                      >
                        {{ copiedNotice ? '복사됨 ✓' : '견적 요약 복사' }}
                      </button>
                    </div>
                  </div>
                  <p v-if="saveNotice" class="pc-save-notice" :class="{ 'is-err': saveNoticeError }">
                    {{ saveNotice }}
                    <router-link v-if="saveNeedsLogin" to="/login?next=/pc" class="pc-inline-link">로그인하러 가기 →</router-link>
                  </p>
                  <p class="pc-headline">{{ activeBuild.headline || buildShortSummary }}</p>
                </div>
              </div>

              <!-- AI 추천 이유 & 피드백 리포트 (기본 접힘 → 핵심만 노출) -->
              <details
                v-if="aiReportLoading || activeBuild.pros?.length || activeBuild.upgrade_tip || activeBuild.explanation"
                class="pc-report-card pc-report-details"
                :class="{ 'is-loading': aiReportLoading }"
              >
                <summary class="pc-report-summary">
                  <span>
                    <strong>AI 상세 피드백 리포트</strong>
                    <small v-if="activeBuild.pros?.length" class="pc-report-hint">
                      · 핵심 장점 {{ activeBuild.pros.length }}건 · 체크 {{ (activeBuild.cons || []).length }}건
                    </small>
                  </span>
                  <span class="pc-report-toggle">펼쳐 보기 ▾</span>
                </summary>
                <div v-if="aiReportLoading" class="pc-report-loading">
                  <span class="pc-spinner" aria-hidden="true"></span>
                  <span>AI 맞춤 리포트 작성 중...</span>
                </div>
                <p v-if="activeBuild.explanation" class="pc-explanation" style="margin-top: 10px">{{ activeBuild.explanation }}</p>
                <div class="pc-report-grid">
                  <div v-if="activeBuild.pros?.length" class="pc-report-col">
                    <h3 class="pc-report-sub pc-report-sub--pro">핵심 장점</h3>
                    <ul class="pc-report-list">
                      <li v-for="(pro, i) in activeBuild.pros" :key="'p-' + i">{{ pro }}</li>
                    </ul>
                  </div>
                  <div v-if="activeBuild.cons?.length" class="pc-report-col">
                    <h3 class="pc-report-sub pc-report-sub--con">체크 포인트</h3>
                    <ul class="pc-report-list pc-report-list--con">
                      <li v-for="(con, i) in activeBuild.cons" :key="'c-' + i">{{ con }}</li>
                    </ul>
                  </div>
                </div>
                <p v-if="activeBuild.upgrade_tip" class="pc-upgrade-tip">
                  <strong>업그레이드 팁:</strong> {{ activeBuild.upgrade_tip }}
                </p>
              </details>

              <!-- 부품군별 예산 배분 시각화 차트 -->
              <div v-if="budgetBreakdown.total > 0" class="pc-alloc-card" aria-label="예산 배분 시각화">
                <div class="pc-row-between" style="margin-bottom: 8px">
                  <strong class="pc-alloc-title">예산 배분 밸런스 (총 {{ formatWon(budgetBreakdown.total) }})</strong>
                  <span class="pc-alloc-badge">{{ budgetBreakdown.verdict }}</span>
                </div>
                <div class="pc-alloc-bar" role="img" :aria-label="budgetBreakdown.ariaLabel">
                  <div
                    v-for="seg in budgetBreakdown.segments"
                    :key="seg.key"
                    class="pc-alloc-seg"
                    :class="'pc-alloc-seg--' + seg.key"
                    :style="{ width: seg.pct + '%' }"
                    :title="`${seg.label}: ${formatWon(seg.amount)} (${seg.pct}%)`"
                  ></div>
                </div>
                <div class="pc-alloc-legend">
                  <div v-for="seg in budgetBreakdown.segments" :key="'leg-' + seg.key" class="pc-alloc-item">
                    <span class="pc-alloc-dot" :class="'pc-alloc-dot--' + seg.key"></span>
                    <span class="pc-alloc-name">{{ seg.label }}</span>
                    <strong class="num">{{ seg.pct }}%</strong>
                    <span class="pc-muted num">({{ formatManWon(seg.amount) }})</span>
                  </div>
                </div>
              </div>

              <div class="pc-parts-grid">
                <article
                  v-for="cat in categoryOrder"
                  :key="cat.key"
                  class="pc-part-card"
                  :class="{ 'is-owned': activeBuild.parts[cat.key]?.is_owned }"
                >
                  <div class="pc-part-card__top">
                    <div class="pc-part-thumb" :class="{ 'is-photo': Boolean(activeBuild.parts[cat.key]?.image_url) }">
                      <img
                        :src="getPartImageSrc(cat.key, activeBuild.parts[cat.key])"
                        :alt="activeBuild.parts[cat.key]?.model_name || cat.label"
                        loading="lazy"
                        referrerpolicy="no-referrer"
                        @error="e => onPartImgError(e, cat.key, activeBuild.parts[cat.key])"
                      />
                    </div>
                    <div class="pc-part-head">
                      <div class="pc-part-head__meta">
                        <span class="pc-part-cat">{{ cat.label }}</span>
                        <span class="pc-part-role">{{ cat.role }}</span>
                        <span v-if="activeBuild.parts[cat.key]?.is_owned" class="pc-tag pc-tag--ok">보유 부품 유지</span>
                      </div>
                      <h3 class="pc-part-name" :title="activeBuild.parts[cat.key]?.model_name">
                        {{ activeBuild.parts[cat.key]?.model_name || '미선택' }}
                      </h3>
                      <div class="pc-part-price-inline">
                        <template v-if="activeBuild.parts[cat.key]?.is_owned">
                          <strong class="num">0원</strong>
                          <span class="pc-ref-inline">보유 부품 재사용</span>
                        </template>
                        <template v-else-if="activeBuild.parts[cat.key]?.reference_price?.amount_krw > 0">
                          <strong class="num">{{ formatWon(activeBuild.parts[cat.key].reference_price.amount_krw) }}</strong>
                          <span class="pc-ref-inline">{{ formatPriceRefLabel(activeBuild.parts[cat.key].reference_price) }}</span>
                        </template>
                        <template v-else>
                          <strong>—</strong>
                          <span class="pc-ref-inline">추가 비용 없음</span>
                        </template>
                      </div>
                    </div>
                  </div>

                  <div class="pc-spec-chips" aria-label="핵심 사양">
                    <span
                      v-for="(chip, cIdx) in getPcPartSpecChips(cat.key, activeBuild.parts[cat.key])"
                      :key="cIdx"
                      class="pc-spec-chip"
                    >
                      {{ chip }}
                    </span>
                  </div>

                  <div
                    v-if="activeBuild.parts[cat.key] && !activeBuild.parts[cat.key].is_owned"
                    class="pc-part-footer"
                  >
                    <div class="pc-part-actions">
                      <button
                        v-if="(cat.key === 'cpu' || cat.key === 'gpu') && activeBuild.parts[cat.key]?.alternatives?.better"
                        type="button"
                        class="pc-mini-btn pc-mini-btn--acc"
                        @click="openCompareModal(cat.key)"
                      >
                        성능 비교
                      </button>
                    </div>
                    <div class="pc-mall-group">
                      <a
                        v-if="!activeBuild.parts[cat.key].specs_json?.is_igpu"
                        :href="getPartDanawaUrl(activeBuild.parts[cat.key])"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="pc-mall-link"
                      >
                        다나와
                      </a>
                    </div>
                  </div>
                </article>
              </div>
            </div>

            <!-- 우측: 합계 · 12대 호환성 · 전력 · 병목 · 게임 사양 -->
            <aside class="pc-side">
              <div class="pc-card">
                <h3 class="pc-side-title">총 견적 합계</h3>
                <strong class="pc-total-num num">{{ formatWon(activeBuild.total_reference_krw) }}</strong>
                <small class="pc-ref-label">{{ buildPriceMetaLabel(activeBuild) }}</small>

                <div class="pc-meter" :class="{ 'is-over': activeBuild.total_reference_krw > form.budgetKrw }">
                  <div :style="{ width: Math.min(100, Math.round((activeBuild.total_reference_krw / form.budgetKrw) * 100)) + '%' }"></div>
                </div>
                <p class="pc-muted">
                  목표 예산({{ formatManWon(form.budgetKrw) }}) 대비
                  <strong class="num">{{ Math.round((activeBuild.total_reference_krw / form.budgetKrw) * 100) }}%</strong> 사용
                </p>

                <div v-if="result?.budget_alternatives?.length" class="pc-overrun-box">
                  <strong>예산 소폭 초과 대안</strong>
                  <div v-for="(alt, idx) in result.budget_alternatives" :key="idx" class="pc-alt-row">
                    <p class="pc-muted" style="margin: 0">{{ alt.summary }}</p>
                    <button
                      type="button"
                      class="pc-mini-btn pc-mini-btn--acc"
                      :disabled="loading"
                      @click="applyBudgetAlternative(alt)"
                    >
                      이 대안으로 바로 적용
                    </button>
                  </div>
                </div>
              </div>

              <div class="pc-card">
                <div class="pc-row-between">
                  <div style="display: flex; align-items: center; gap: 6px">
                    <h3 class="pc-side-title" style="margin: 0">12대 물리 · 전력 호환성</h3>
                    <button type="button" class="pc-qmark-btn" title="호환성이란?" @click="showHelpModal = true">?</button>
                  </div>
                  <span
                    class="pc-tag"
                    :class="activeBuild.compatibility?.is_compatible ? 'pc-tag--ok' : 'pc-tag--err'"
                  >
                    {{ activeBuild.compatibility?.is_compatible ? '문제없이 조립 가능' : `오류 ${activeBuild.compatibility?.error_count}건` }}
                  </span>
                </div>

                <div v-if="activeBuild.suggested_fixes?.length" class="pc-autofix-box">
                  <p class="pc-muted" style="margin: 0 0 8px">종속 부품 소켓·규격 불일치가 감지되었습니다.</p>
                  <button type="button" class="pc-btn pc-btn--primary pc-btn--sm" @click="applyAutoFixAll">
                    호환 부품으로 일괄 자동 맞춤
                  </button>
                </div>

                <ul class="pc-check-list">
                  <li v-for="(iss, idx) in activeBuild.compatibility?.issues || []" :key="'i-' + idx" class="pc-check-item">
                    <span class="pc-dot" :class="iss.severity === 'error' ? 'is-err' : 'is-warn'">!</span>
                    <span>{{ iss.message }}</span>
                  </li>
                  <li
                    v-for="(ok, idx) in visibleCompatPasses"
                    :key="'p-' + idx"
                    class="pc-check-item"
                  >
                    <span class="pc-dot is-ok">✓</span>
                    <span>{{ ok.message }}</span>
                  </li>
                </ul>
                <button
                  v-if="(activeBuild.compatibility?.rules_passed || []).length > 3"
                  type="button"
                  class="pc-text-toggle"
                  @click="showAllCompat = !showAllCompat"
                >
                  {{ showAllCompat ? '핵심 3가지만 보기' : `적용된 호환성 검사 ${(activeBuild.compatibility?.rules_passed || []).length}건 모두 보기` }}
                </button>
              </div>

              <div class="pc-card">
                <h3 class="pc-side-title">전력 및 CPU · GPU 병목 밸런스</h3>
                <div class="pc-row-between pc-muted">
                  <span>예상 피크 소비전력</span>
                  <strong class="num">{{ activeBuild.compatibility?.estimated_peak_w || 0 }}W / 권장 파워 {{ activeBuild.compatibility?.recommended_psu_w || 0 }}W</strong>
                </div>
                <div class="pc-meter">
                  <div :style="{ width: Math.min(100, activeBuild.compatibility?.psu_load_pct || 50) + '%' }"></div>
                </div>
                <p class="pc-muted" style="margin-top: 10px">{{ activeBuild.bottleneck?.message }}</p>
              </div>

              <div v-if="activeBuild.game_compatibility?.length" class="pc-card">
                <div class="pc-row-between" style="margin-bottom: 6px">
                  <h3 class="pc-side-title" style="margin: 0">선택한 게임 실행 가능 여부</h3>
                  <button type="button" class="pc-qmark-btn" title="사양 기준 안내" @click="showHelpModal = true">?</button>
                </div>
                <div v-for="g in activeBuild.game_compatibility" :key="g.game_slug" class="pc-game-item">
                  <div class="pc-game-row" style="border-top: 0; padding: 0">
                    <strong>{{ g.title_ko }}</strong>
                    <span class="pc-tag" :class="g.passed ? 'pc-tag--ok' : 'pc-tag--err'">
                      {{ formatGameVerdict(g) }}
                    </span>
                  </div>
                  <div class="pc-game-gauge-wrap">
                    <div class="pc-game-gauge">
                      <div
                        class="pc-game-gauge__fill"
                        :class="'is-' + getGameExperienceMeter(g).level"
                        :style="{ width: getGameExperienceMeter(g).pct + '%' }"
                      ></div>
                    </div>
                    <span class="pc-game-gauge__label">{{ getGameExperienceMeter(g).label }}</span>
                  </div>
                  <p v-if="formatGameEvidence(g)" class="pc-game-evidence">{{ formatGameEvidence(g) }}</p>
                </div>
                <small class="pc-ref-label" style="margin-top: 8px">공식 게임 요구사양(메모리·그래픽·CPU) 실제 대조 결과</small>
              </div>
            </aside>
          </div>

          <ReviewMediaShelf
            mode="pc"
            :cpu-name="activeBuild.parts?.cpu?.model_name || ''"
            :gpu-name="activeBuild.parts?.gpu?.model_name || ''"
            :usage="form.usage"
            :target-games="form.targetGames"
            :display-resolution="(displayOptions.find(d => d.id === form.displayKey) || {}).resolution || ''"
            :quiet="form.priorities.includes('quiet')"
          />
        </div>
      </div>

      <!-- TAB 2: 내 PC 진단 (임시 비활성화) -->
      <div v-if="false && activeTab === 'owned'" class="pc-section">
        <div class="pc-grid">
          <div class="pc-card">
            <h2 class="pc-build-title">보유 PC 부품 진단 (KEEP / REPLACE / CLARIFY)</h2>
            <p class="pc-muted">
              현재 보유 중인 주요 부품 모델명을 입력하거나 마이페이지 보유 기기에서 불러와 목표 게임 기준 병목·업그레이드 대상을 진단합니다.
            </p>

            <div class="pc-owned-form">
              <div v-for="slot in ownedFormSlots" :key="slot.category" class="pc-owned-input-row">
                <label class="pc-part-cat">{{ slot.label }}</label>
                <input
                  v-model="slot.modelName"
                  type="text"
                  class="pc-input"
                  :placeholder="slot.placeholder"
                />
              </div>
              <button type="button" class="pc-btn pc-btn--primary" :disabled="diagLoading" @click="runOwnedDiagnosis">
                {{ diagLoading ? '진단 중...' : '선택한 목표 게임 기준으로 내 PC 진단하기' }}
              </button>
            </div>

            <div v-if="diagnosisResult" class="pc-verdict-list">
              <div v-for="(v, idx) in diagnosisResult.part_verdicts" :key="idx" class="pc-owned-card">
                <div class="pc-part-thumb pc-part-thumb--sm">
                  <img
                    :src="getPartImageSrc(v.category, { model_name: v.model_name })"
                    :alt="v.model_name"
                    loading="lazy"
                    @error="e => onPartImgError(e, v.category, { model_name: v.model_name })"
                  />
                </div>
                <div class="pc-owned-card__body">
                  <div class="pc-part-head__meta">
                    <span class="pc-part-cat">{{ categoryLabel(v.category) }}</span>
                    <span class="pc-tag" :class="verdictClass(v.decision)">{{ verdictLabel(v.decision) }}</span>
                  </div>
                  <div class="pc-part-name">{{ v.model_name }}</div>
                  <div class="pc-owned-reason">{{ v.reason }}</div>
                </div>
              </div>
            </div>
          </div>

          <aside class="pc-side">
            <div class="pc-card">
              <h3 class="pc-side-title">진단 요약 및 보유 부품 유지 견적</h3>
              <p v-if="diagnosisResult" class="pc-explanation">
                종합 판정: <strong>{{ diagnosisResult.overall_decision }}</strong> —
                {{ diagnosisResult.summary_message || diagnosisResult.bottleneck?.message }}
              </p>
              <p v-else class="pc-muted">좌측에서 보유 부품을 입력하고 진단하기를 눌러주세요.</p>

              <button
                v-if="diagnosisResult && Object.keys(diagnosisResult.keep_owned_part_ids || {}).length"
                type="button"
                class="pc-btn pc-btn--primary"
                style="width: 100%; margin-top: 14px"
                @click="applyKeepOwnedAndRecommend"
              >
                KEEP 부품 유지하고 나머지 부품만 맞춤 견적 받기
              </button>
            </div>
          </aside>
        </div>
      </div>

      <!-- TAB 3: 내 저장 견적함 (public.pc_builds) -->
      <div v-if="activeTab === 'saved'" class="pc-section">
        <div class="pc-card">
          <div class="pc-row-between" style="margin-bottom: 14px">
            <div>
              <h2 class="pc-build-title">내 저장 견적함</h2>
              <p class="pc-muted" style="margin: 4px 0 0">
                저장한 8부품 견적을 불러와 부품을 교체하거나, 저장 당시 대비 최신 다나와 참고가 변동을 확인할 수 있습니다. (최대 20개)
              </p>
            </div>
            <div class="pc-head-actions">
              <button
                v-if="selectedSavedCompareIds.length === 2"
                type="button"
                class="pc-btn pc-btn--primary pc-btn--sm"
                @click="showSavedCompareModal = true"
              >
                선택한 2개 견적 나란히 비교하기
              </button>
              <button type="button" class="pc-mini-btn" :disabled="savedLoading" @click="fetchSavedBuilds">
                {{ savedLoading ? '불러오는 중...' : '새로고침' }}
              </button>
            </div>
          </div>

          <div v-if="savedAuthRequired" class="pc-empty-box">
            <p>로그인하시면 맞춤 8부품 견적을 계정에 저장하고 언제든 다시 불러올 수 있습니다.</p>
            <router-link to="/login?next=/pc" class="pc-btn pc-btn--primary" style="display: inline-flex; align-items: center; text-decoration: none">
              로그인하고 내 견적함 보기
            </router-link>
          </div>

          <p v-else-if="savedError" class="pc-alert pc-alert--err" role="alert">{{ savedError }}</p>

          <div v-else-if="!savedLoading && savedBuilds.length === 0" class="pc-empty-box">
            <p>아직 저장한 조립 PC 견적이 없습니다.</p>
            <button type="button" class="pc-btn pc-btn--primary" @click="activeTab = 'build'">
              견적 추천 받으러 가기
            </button>
          </div>

          <div v-else class="pc-saved-grid">
            <article
              v-for="item in savedBuilds"
              :key="item.id"
              class="pc-saved-card"
              :class="{ 'is-selected': selectedSavedCompareIds.includes(item.id) }"
            >
              <div class="pc-row-between">
                <div class="pc-title-wrap">
                  <label class="pc-compare-chk" title="2개 선택해 나란히 비교">
                    <input
                      type="checkbox"
                      :checked="selectedSavedCompareIds.includes(item.id)"
                      :disabled="!selectedSavedCompareIds.includes(item.id) && selectedSavedCompareIds.length >= 2"
                      @change="toggleSavedCompare(item.id)"
                    />
                    <span>비교</span>
                  </label>
                  <span class="pc-tag pc-tag--ok">등급 {{ item.grade }}</span>
                  <strong class="pc-saved-title">{{ item.title }}</strong>
                </div>
                <span class="pc-muted" style="font-size: 12px; white-space: nowrap; flex-shrink: 0">{{ formatSavedDate(item.created_at) }}</span>
              </div>
              <p class="pc-saved-parts">
                {{ item.cpu_name || 'CPU' }} + {{ item.gpu_name || 'GPU' }}
              </p>
              <div class="pc-saved-prices">
                <div>
                  <span class="pc-muted">저장 당시 참고가</span>
                  <strong class="num">{{ formatWon(item.saved_total_krw) }}</strong>
                </div>
                <div>
                  <span class="pc-muted">현재 참고가</span>
                  <strong class="num">{{ formatWon(item.current_total_krw) }}</strong>
                  <span
                    v-if="item.price_diff_krw !== 0"
                    class="pc-diff-tag"
                    :class="item.price_diff_krw > 0 ? 'is-up' : 'is-down'"
                  >
                    {{ item.price_diff_krw > 0 ? '+' : '' }}{{ formatWon(item.price_diff_krw) }}
                  </span>
                </div>
              </div>
              <div class="pc-saved-actions">
                <button type="button" class="pc-btn pc-btn--primary pc-btn--sm" @click="restoreSavedBuild(item)">
                  견적 불러오기
                </button>
                <button type="button" class="pc-mini-btn" @click="handleDeleteSaved(item.id)">
                  삭제
                </button>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>

    <!-- 저장 견적 2개 나란히 비교 모달 -->
    <div v-if="showSavedCompareModal && comparedSavedPair.length === 2" class="pc-modal-bg" role="dialog" aria-modal="true" @click.self="showSavedCompareModal = false">
      <div class="pc-card pc-modal pc-modal--wide">
        <div class="pc-row-between" style="margin-bottom: 12px">
          <h3 style="margin: 0">저장 견적 2개 나란히 비교</h3>
          <button type="button" class="pc-mini-btn" aria-label="닫기" @click="showSavedCompareModal = false">✕</button>
        </div>

        <div class="pc-cmp-summary">
          <div class="pc-cmp-col">
            <span class="pc-tag pc-tag--ok">견적 A · 등급 {{ comparedSavedPair[0].grade }}</span>
            <strong>{{ comparedSavedPair[0].title }}</strong>
            <div class="num pc-cmp-price">{{ formatWon(comparedSavedPair[0].current_total_krw) }}</div>
            <div class="pc-muted" style="font-size: 12px">
              피크 전력 {{ comparedSavedPair[0].compatibility_report?.compatibility?.estimated_peak_w || '—' }}W ·
              {{ comparedSavedPair[0].compatibility_report?.bottleneck?.status === 'balanced' ? '병목 균형 우수' : '밸런스 확인' }}
            </div>
          </div>
          <div class="pc-cmp-vs">
            <span>가격 차이</span>
            <strong class="num">
              {{ comparedSavedPair[1].current_total_krw - comparedSavedPair[0].current_total_krw >= 0 ? '+' : '' }}{{ formatWon(comparedSavedPair[1].current_total_krw - comparedSavedPair[0].current_total_krw) }}
            </strong>
          </div>
          <div class="pc-cmp-col">
            <span class="pc-tag pc-tag--ok">견적 B · 등급 {{ comparedSavedPair[1].grade }}</span>
            <strong>{{ comparedSavedPair[1].title }}</strong>
            <div class="num pc-cmp-price">{{ formatWon(comparedSavedPair[1].current_total_krw) }}</div>
            <div class="pc-muted" style="font-size: 12px">
              피크 전력 {{ comparedSavedPair[1].compatibility_report?.compatibility?.estimated_peak_w || '—' }}W ·
              {{ comparedSavedPair[1].compatibility_report?.bottleneck?.status === 'balanced' ? '병목 균형 우수' : '밸런스 확인' }}
            </div>
          </div>
        </div>

        <table class="pc-table">
          <thead>
            <tr>
              <th>부품</th>
              <th>견적 A</th>
              <th>견적 B</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="cat in categoryOrder"
              :key="'cmp-' + cat.key"
              :class="{ 'is-diff': comparedSavedPair[0].parts_snapshot?.[cat.key]?.model_name !== comparedSavedPair[1].parts_snapshot?.[cat.key]?.model_name }"
            >
              <td><strong>{{ cat.label }}</strong></td>
              <td>
                <div>{{ comparedSavedPair[0].parts_snapshot?.[cat.key]?.model_name || '—' }}</div>
                <small class="pc-muted num">{{ formatWon(comparedSavedPair[0].parts_snapshot?.[cat.key]?.amount_krw || 0) }}</small>
              </td>
              <td>
                <div>{{ comparedSavedPair[1].parts_snapshot?.[cat.key]?.model_name || '—' }}</div>
                <small class="pc-muted num">{{ formatWon(comparedSavedPair[1].parts_snapshot?.[cat.key]?.amount_krw || 0) }}</small>
              </td>
            </tr>
          </tbody>
        </table>

        <div class="pc-saved-actions" style="margin-top: 16px">
          <button type="button" class="pc-btn pc-btn--primary pc-btn--sm" style="flex: 1" @click="showSavedCompareModal = false; restoreSavedBuild(comparedSavedPair[0])">
            견적 A 불러오기
          </button>
          <button type="button" class="pc-btn pc-btn--primary pc-btn--sm" style="flex: 1" @click="showSavedCompareModal = false; restoreSavedBuild(comparedSavedPair[1])">
            견적 B 불러오기
          </button>
        </div>
      </div>
    </div>

    <!-- 초보자용 컴퓨터 부품 역할 가이드 팝업 -->
    <div v-if="showHelpModal" class="pc-modal-bg" role="dialog" aria-modal="true" @click.self="showHelpModal = false">
      <div class="pc-card pc-modal">
        <div class="pc-row-between" style="margin-bottom: 10px">
          <h3 style="margin: 0">컴퓨터 부품, 각각 무슨 역할을 하나요?</h3>
          <button type="button" class="pc-mini-btn" aria-label="닫기" @click="showHelpModal = false">✕</button>
        </div>
        <p class="pc-muted" style="margin-top: 0">
          조립 PC는 아래 8가지 핵심 부품이 서로 규격이 맞을 때 정상 작동합니다. 어려운 용어 없이 핵심 역할만 정리했습니다.
        </p>
        <div class="pc-guide-grid">
          <div v-for="item in partRoleGuide" :key="item.name" class="pc-guide-item">
            <div class="pc-guide-item__row">
              <div class="pc-guide-thumb-wrap">
                <img :src="getPcPartFallbackSvg(item.key)" :alt="item.name" class="pc-guide-thumb" />
              </div>
              <div class="pc-guide-item__body">
                <strong>{{ item.name }}</strong>
                <p>{{ item.desc }}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 동일 protocol_key 2부품 벤치마크 비교 모달 -->
    <div v-if="compareModal" class="pc-modal-bg" role="dialog" aria-modal="true" @click.self="compareModal = null">
      <div class="pc-card pc-modal">
        <div class="pc-row-between">
          <h3 style="margin: 0">{{ compareModal.part_a.model_name }} vs {{ compareModal.part_b.model_name }}</h3>
          <button type="button" class="pc-mini-btn" aria-label="닫기" @click="compareModal = null">✕</button>
        </div>
        <p class="pc-muted">동일 벤치마크 기준 실측 점수 및 다나와 참고가 차액 비교</p>

        <div class="pc-verdict-box">
          참고가 차액:
          <strong class="num">
            {{ compareModal.price_comparison.diff_krw >= 0 ? '+' : '' }}{{ formatWon(compareModal.price_comparison.diff_krw) }}
            ({{ compareModal.price_comparison.diff_pct }}%)
          </strong>
          / 평균 벤치마크 성능 차이:
          <strong class="num">
            {{ compareModal.summary.avg_performance_diff_pct >= 0 ? '+' : '' }}{{ compareModal.summary.avg_performance_diff_pct }}%
          </strong>
        </div>

        <table class="pc-table">
          <thead>
            <tr>
              <th>벤치마크 항목</th>
              <th>현재 부품</th>
              <th>상위 대안</th>
              <th>격차</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in compareModal.benchmark_comparisons" :key="b.protocol_key">
              <td>{{ b.method_name }}</td>
              <td class="num">{{ b.a_value.toLocaleString() }} {{ b.unit }}</td>
              <td class="num">{{ b.b_value.toLocaleString() }} {{ b.unit }}</td>
              <td class="num">{{ b.b_vs_a_pct >= 0 ? '+' : '' }}{{ b.b_vs_a_pct }}%</td>
            </tr>
          </tbody>
        </table>

        <button
          type="button"
          class="pc-btn pc-btn--primary"
          style="width: 100%; margin-top: 16px"
          @click="applyComparedPart(compareModal.category, compareModal.part_b.id)"
        >
          {{ compareModal.part_b.model_name }}(으)로 교체하기
        </button>
      </div>
    </div>

    <!-- 견적 산출 완료 팝업 토스트 -->
    <Transition name="pc-toast-fade">
      <div
        v-if="recommendPopup"
        class="pc-complete-toast"
        role="status"
        aria-live="polite"
      >
        <div class="pc-complete-toast__badge">{{ recommendPopup.grade }}</div>
        <div class="pc-complete-toast__body">
          <strong>맞춤 견적 {{ recommendPopup.count }}종 산출 완료</strong>
          <p>
            1순위 견적 <b>{{ formatWon(recommendPopup.totalKrw) }}</b> · 호환성 검증 통과
          </p>
        </div>
        <button
          type="button"
          class="pc-complete-toast__close"
          aria-label="완료 알림 닫기"
          @click="dismissRecommendPopup"
        >
          ✕
        </button>
      </div>
    </Transition>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useStore } from 'vuex'
import PriorityRankerBar from '../components/PriorityRankerBar.vue'
import { useHomeTheme } from '../composables/useHomeTheme'
import { request } from '../api/client'
import { buildDanawaSearchUrl } from '../utils/shopping'
import { getDanawaProductUrl } from '../utils/priceDisplay'
import { getPcPartFallbackSvg, getPcPartInsight, getPcPartSpecChips } from '../utils/pcPartVisuals'
import ReviewMediaShelf from '../components/common/ReviewMediaShelf.vue'
import {
  comparePcParts,
  deleteSavedPcBuild,
  explainPcBuilds,
  getOwnedPcDiagnosis,
  listSavedPcBuilds,
  postOwnedPcDiagnosis,
  recommendPcBuilds,
  savePcBuild,
  swapPcBuildPart
} from '../api/pc'

const themeStore = useHomeTheme()
const vuexStore = useStore()

const activeTab = ref('build')
const showManualWizard = ref(false)
const step = ref(1)
const nlText = ref('')
const nlExamples = [
  '250만원 몬헌 와일즈 QHD 조용한 게이밍',
  '300만원 배그+사이버펑크 고사양',
  '300만원 로컬 AI·코딩용 32GB'
]
const loading = ref(false)
const aiReportLoading = ref(false)
let explainAbortCtrl = null
const swapLoading = ref(false)
const diagLoading = ref(false)
const errorMsg = ref('')

const saveLoading = ref(false)
const saveNotice = ref('')
const saveNoticeError = ref(false)
const saveNeedsLogin = ref(false)
const copiedNotice = ref(false)

const savedBuilds = ref([])
const savedLoading = ref(false)
const savedError = ref('')
const savedAuthRequired = ref(false)
const selectedSavedCompareIds = ref([])
const showSavedCompareModal = ref(false)

const result = ref(null)
const pcResultEl = ref(null)
const recommendPopup = ref(null)
let recommendPopupTimer = null
const builds = ref([])
const selectedBuildIdx = ref(0)
const pcResultViewMode = ref('simple')
const pcCompareOnlyDiff = ref(false)
const compareModal = ref(null)
const showBuildDetails = ref(false)
const showAllCompat = ref(false)
const showHelpModal = ref(false)
const diagnosisResult = ref(null)
const keepOwnedPartIds = ref({})
const useKeepOwned = ref(false)

const form = reactive({
  usage: 'gaming',
  displayKey: '1440p_144',
  targetGames: ['pubg-battlegrounds', 'cyberpunk-2077'],
  gameTier: 'recommended',
  budgetKrw: 2100000,
  cpuBrand: 'any',
  spendingIntent: 'balanced',
  priorities: ['performance', 'upgradeability'],
  priorityMode: 'auto'
})
const pcInitialPriorityOrder = ref(['performance', 'upgradeability'])
const pcActivePriorities = computed(() => {
  const applied = result.value?.applied_constraints?.soft?.priorities
  if (Array.isArray(applied) && applied.length) return applied
  return form.priorities
})

function onPcPriorityDraftChange({ priorities, priority_mode }) {
  form.priorities = [...priorities]
  form.priorityMode = priority_mode || 'auto'
}

async function applyPcPriorityReorder({ priorities, priority_mode }) {
  form.priorities = [...priorities]
  form.priorityMode = priority_mode || 'ranked'
  await runRecommend(false)
}

const ownedFormSlots = reactive([
  { category: 'cpu', label: 'CPU', modelName: 'AMD Ryzen 5 5600', placeholder: '예: Ryzen 5 5600 / i5-12400F' },
  { category: 'gpu', label: '그래픽카드', modelName: 'GeForce RTX 4070 SUPER', placeholder: '예: RTX 4070 SUPER / RTX 3060' },
  { category: 'ram', label: '메모리', modelName: 'DDR4 16GB', placeholder: '예: DDR4 16GB / DDR5 32GB' },
  { category: 'psu', label: '파워', modelName: '마이크로닉스 Classic II 700W', placeholder: '예: 마이크로닉스 700W' },
  { category: 'storage', label: 'SSD', modelName: '삼성전자 990 EVO Plus M.2 NVMe(1TB)', placeholder: '예: 삼성 990 EVO Plus 1TB' }
])

const usageOptions = [
  { id: 'gaming', label: '게이밍', desc: 'FHD/QHD/4K 고주사율 게임 및 프레임 방어' },
  { id: 'work', label: '영상편집 · 3D 렌더링', desc: '프리미어 · 다빈치 · 블렌더 멀티코어 작업' },
  { id: 'coding_ai', label: '개발 · 로컬 AI', desc: '도커 · 대규모 빌드 · CUDA/VRAM 연산' },
  { id: 'stream', label: '원컴 방송', desc: '게임 플레이 + 하드웨어 인코더 동시 송출' },
  { id: 'office', label: '사무 · 가정용', desc: '내장그래픽 기반 저소음 · 문서 · 미디어' }
]

const displayOptions = [
  { id: '1080p_144', label: 'FHD 1080p · 144Hz+', resolution: '1080p', refresh_hz: 144 },
  { id: '1440p_144', label: 'QHD 1440p · 144Hz', resolution: '1440p', refresh_hz: 144 },
  { id: '2160p_60', label: '4K UHD · 60Hz+', resolution: '2160p', refresh_hz: 60 }
]

const gameOptions = [
  { slug: 'pubg-battlegrounds', title: 'PUBG: 배틀그라운드' },
  { slug: 'cyberpunk-2077', title: '사이버펑크 2077' },
  { slug: 'monster-hunter-wilds', title: '몬스터 헌터 와일즈' },
  { slug: 'valorant', title: '발로란트' },
  { slug: 'league-of-legends', title: '리그 오브 레전드' },
  { slug: 'overwatch', title: '오버워치 2' },
  { slug: 'fc-online', title: 'FC 온라인' },
  { slug: 'crimson-desert', title: '붉은사막' },
  { slug: 'call-of-duty-modern-warfare-4', title: '콜 오브 듀티: 모던 워페어' }
]

const tierOptions = [
  { id: 'minimum', label: '최소 사양' },
  { id: 'recommended', label: '권장 사양 (표준)' },
  { id: 'high', label: '고사양 (High 144Hz/QHD)' },
  { id: 'ultra', label: '울트라 (Ultra 4K/RT)' }
]

const brandOptions = [
  { id: 'any', label: '상관없음' },
  { id: 'amd', label: 'AMD 라이젠' },
  { id: 'intel', label: 'Intel 코어' }
]

const intentOptions = [
  { id: 'budget_saver', label: '예산 절약' },
  { id: 'value', label: '가성비 중심' },
  { id: 'balanced', label: '균형 추천' },
  { id: 'premium', label: '성능 집중' }
]

const priorityOptions = [
  { id: 'performance', label: '최대 성능' },
  { id: 'quiet', label: '저소음 · 발열 여유' },
  { id: 'upgradeability', label: '향후 업그레이드성' },
  { id: 'budget_efficiency', label: '가성비 효율' }
]

const categoryOrder = [
  { key: 'cpu', label: 'CPU', role: '컴퓨터의 두뇌' },
  { key: 'gpu', label: '그래픽카드', role: '게임·영상 화질' },
  { key: 'motherboard', label: '메인보드', role: '부품 연결 기판' },
  { key: 'ram', label: '메모리', role: '작업 공간(RAM)' },
  { key: 'storage', label: 'SSD', role: '윈도우·게임 저장' },
  { key: 'psu', label: '파워', role: '안정적 전기 공급' },
  { key: 'cooler', label: 'CPU 쿨러', role: '열 식히는 장치' },
  { key: 'case', label: '케이스', role: '본체 외함' }
]

const activeBuild = computed(() => builds.value[selectedBuildIdx.value] || null)

const pcRecognizedChips = computed(() => {
  const app = result.value?.applied_constraints || result.value?.interpreted_input?.applied_constraints
  if (!app || !app.hard) return []
  const h = app.hard || {}
  const s = app.soft || {}
  const list = []

  const usageObj = usageOptions.find(u => u.id === h.usage)
  if (usageObj) list.push({ id: 'usage', group: '용도', label: usageObj.label })

  if (h.budget_unlimited) {
    list.push({ id: 'budget', group: '예산', label: '예산 무제한' })
  } else if (Number(h.budget_max_krw) > 0) {
    list.push({ id: 'budget', group: '예산 상한', label: `${formatManWon(h.budget_max_krw)} 이하` })
  }

  if (h.display_target?.resolution) {
    const resMap = { '1080p': 'FHD', '1440p': 'QHD', '2160p': '4K UHD' }
    const hz = h.display_target.refresh_hz ? ` · ${h.display_target.refresh_hz}Hz` : ''
    list.push({ id: 'display', group: '해상도', label: `${resMap[h.display_target.resolution] || h.display_target.resolution}${hz}` })
  }

  if (h.cpu_brand && h.cpu_brand !== 'any') {
    list.push({ id: 'cpu', group: 'CPU 브랜드', label: h.cpu_brand === 'amd' ? 'AMD 라이젠' : 'Intel 코어' })
  }

  if (h.require_x3d) {
    list.push({ id: 'x3d', group: 'CPU 아키텍처', label: '3D V-Cache(X3D) 필수' })
  }

  if (h.gpu_brand && h.gpu_brand !== 'any') {
    list.push({ id: 'gpu_brand', group: 'GPU 제조사', label: h.gpu_brand === 'nvidia' ? 'NVIDIA GeForce RTX' : 'AMD Radeon RX' })
  }

  if (Number(h.min_vram_gb) > 0) {
    list.push({ id: 'vram', group: '최소 VRAM', label: `${h.min_vram_gb}GB 이상` })
  }

  if (Number(h.min_ram_gb) > 0) {
    list.push({ id: 'ram_gb', group: '최소 RAM', label: `${h.min_ram_gb}GB 이상` })
  }

  if (h.memory_type) {
    list.push({ id: 'mem_type', group: '메모리 규격', label: h.memory_type })
  }

  if (Number(h.min_storage_gb) > 0) {
    list.push({ id: 'storage_gb', group: '최소 SSD', label: h.min_storage_gb >= 1000 ? `${Math.round(h.min_storage_gb / 1000)}TB 이상` : `${h.min_storage_gb}GB 이상` })
  }

  if (h.cooler_type) {
    list.push({ id: 'cooler_type', group: '쿨러 방식', label: h.cooler_type === 'AIO' ? '수랭 쿨러' : '공랭 쿨러' })
  }

  if (Number(h.min_psu_wattage_w) > 0) {
    list.push({ id: 'psu_w', group: '최소 파워', label: `${h.min_psu_wattage_w}W 이상` })
  }

  if (h.require_wifi) {
    list.push({ id: 'wifi', group: '네트워크', label: 'Wi-Fi 보드 필수' })
  }

  if (Array.isArray(h.target_games) && h.target_games.length) {
    const titles = h.target_games.map(slug => gameOptions.find(g => g.slug === slug)?.title || slug)
    list.push({ id: 'games', group: '타겟 게임', label: titles.join(', ') })
  }

  if (h.game_tier) {
    const tierObj = tierOptions.find(t => t.id === h.game_tier)
    if (tierObj) list.push({ id: 'tier', group: '목표 사양', label: tierObj.label })
  }

  if (h.form_factor_limit) {
    list.push({ id: 'ff', group: '폼팩터', label: h.form_factor_limit })
  }

  if (s.spending_intent) {
    const intObj = intentOptions.find(i => i.id === s.spending_intent)
    if (intObj) list.push({ id: 'intent', group: '성향', label: intObj.label })
  }

  if (Array.isArray(s.priorities) && s.priorities.length) {
    const pMap = { performance: '성능', quiet: '저소음·발열', upgradeability: '업그레이드성', budget_efficiency: '가성비', compact_size: '소형 크기' }
    list.push({ id: 'prio', group: '우선순위', label: s.priorities.map((p, i) => `${i + 1}.${pMap[p] || p}`).join(' > ') })
  }

  if (s.color_theme) {
    list.push({ id: 'color', group: '색상 테마', label: s.color_theme === 'WHITE' ? '화이트' : '블랙' })
  }

  return list
})

const budgetBreakdown = computed(() => {
  const b = activeBuild.value
  if (!b || !b.parts) return { total: 0, segments: [], verdict: '', ariaLabel: '' }
  const priceOf = key => {
    const p = b.parts[key]
    if (!p || p.is_owned || p.specs_json?.is_igpu) return 0
    return Number(p.reference_price?.amount_krw) || 0
  }
  const gpuAmt = priceOf('gpu')
  const cpuAmt = priceOf('cpu')
  const coreAmt = priceOf('motherboard') + priceOf('ram') + priceOf('storage')
  const supportAmt = priceOf('psu') + priceOf('cooler') + priceOf('case')
  const total = gpuAmt + cpuAmt + coreAmt + supportAmt
  if (total <= 0) return { total: 0, segments: [], verdict: '', ariaLabel: '' }

  const raw = [
    { key: 'gpu', label: '그래픽카드', amount: gpuAmt },
    { key: 'cpu', label: 'CPU', amount: cpuAmt },
    { key: 'core', label: '보드·RAM·SSD', amount: coreAmt },
    { key: 'support', label: '파워·쿨러·케이스', amount: supportAmt }
  ].filter(s => s.amount > 0)

  let sumPct = 0
  const segments = raw.map((s, idx) => {
    const pct = idx === raw.length - 1 ? Math.max(0, 100 - sumPct) : Math.round((s.amount / total) * 100)
    sumPct += pct
    return { ...s, pct }
  })

  const gpuPct = segments.find(s => s.key === 'gpu')?.pct || 0
  const computePct = gpuPct + (segments.find(s => s.key === 'cpu')?.pct || 0)
  let verdict = '균형 잡힌 부품 배분'
  if (form.usage === 'office' || gpuAmt === 0) {
    verdict = '사무·저소음 내장그래픽 균형 배분'
  } else if (form.usage === 'gaming') {
    verdict = gpuPct >= 36 && gpuPct <= 58 ? `게이밍 정석 GPU 투자 비율 (${gpuPct}%)` : `게이밍 핵심 연산 ${computePct}% 집중`
  } else if (form.usage === 'coding_ai' || form.usage === 'work') {
    verdict = `작업·AI 핵심 연산(CPU+GPU+메모리) 집중 배분`
  }

  return {
    total,
    segments,
    verdict,
    ariaLabel: segments.map(s => `${s.label} ${s.pct}%`).join(', ')
  }
})

const comparedSavedPair = computed(() => {
  if (selectedSavedCompareIds.value.length !== 2) return []
  return selectedSavedCompareIds.value
    .map(id => savedBuilds.value.find(item => item.id === id))
    .filter(Boolean)
})

function toggleSavedCompare(id) {
  const idx = selectedSavedCompareIds.value.indexOf(id)
  if (idx >= 0) {
    selectedSavedCompareIds.value.splice(idx, 1)
  } else if (selectedSavedCompareIds.value.length < 2) {
    selectedSavedCompareIds.value.push(id)
  }
}

const buildShortSummary = computed(() => {
  const b = activeBuild.value
  if (!b) return ''
  const cpu = b.parts?.cpu?.model_name || 'CPU'
  const gpu = b.parts?.gpu?.specs_json?.is_igpu ? '내장그래픽' : (b.parts?.gpu?.model_name || '그래픽카드')
  const pct = form.budgetKrw ? Math.round((b.total_reference_krw / form.budgetKrw) * 100) : 100
  const compatText = b.compatibility?.is_compatible ? '호환성 이상 없음' : '호환성 확인 필요'
  return `${cpu} + ${gpu} 중심 구성 · 목표 예산의 ${pct}% 활용 · ${compatText}`
})

const visibleCompatPasses = computed(() => {
  const list = activeBuild.value?.compatibility?.rules_passed || []
  return showAllCompat.value ? list : list.slice(0, 3)
})

const partRoleGuide = [
  { key: 'cpu', name: 'CPU (컴퓨터의 두뇌)', desc: '프로그램 실행, 계산, 게임 처리 속도를 담당합니다. 성능이 좋을수록 작업과 게임이 빨라집니다.' },
  { key: 'gpu', name: '그래픽카드 (화면·화질)', desc: '게임 화면과 3D 그래픽을 그려줍니다. 고사양 게임이나 영상 작업에서는 가장 중요한 부품입니다.' },
  { key: 'motherboard', name: '메인보드 (연결 기판)', desc: 'CPU, 메모리, 그래픽카드가 모두 꽂히는 중심 판입니다. CPU와 메모리 규격이 꼭 일치해야 합니다.' },
  { key: 'ram', name: '메모리 RAM (책상 넓이)', desc: '동시에 여러 창이나 게임을 띄울 때 쓰이는 작업 공간입니다. 요즘 게임은 보통 16GB 이상이 필요합니다.' },
  { key: 'storage', name: 'SSD (저장 공간)', desc: '윈도우, 게임, 사진·영상이 저장되는 고속 창고입니다. 용량이 클수록 많은 게임을 설치할 수 있습니다.' },
  { key: 'psu', name: '파워 (전기 공급)', desc: '모든 부품에 안정적으로 전기를 보내줍니다. 부품 전력 합계보다 여유 있게 큰 용량을 써야 안전합니다.' },
  { key: 'cooler', name: 'CPU 쿨러 (열 식히는 장치)', desc: '열이 많이 나는 CPU를 식혀 성능 저하(버벅임)와 소음을 막아줍니다.' },
  { key: 'case', name: '케이스 (본체 외함)', desc: '모든 부품을 안전하게 담는 함입니다. 그래픽카드 길이와 쿨러 높이가 케이스 안에 들어가야 합니다.' }
]

function formatWon(n) {
  return `${Number(n || 0).toLocaleString('ko-KR')}원`
}

const kstDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })

function formatPriceDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return kstDateFmt.format(d)
}

function isPriceExpired(refPrice) {
  if (!refPrice?.expires_at) return false
  const exp = new Date(refPrice.expires_at).getTime()
  return Number.isFinite(exp) && exp < Date.now()
}

function formatPriceRefLabel(refPrice) {
  const dateStr = formatPriceDate(refPrice?.observed_at)
  if (!dateStr) return refPrice?.price_label || '다나와 참고가'
  return `참고가 · ${dateStr}`
}

function buildPriceMetaLabel(build) {
  const parts = Object.values(build?.parts || {})
  const dates = parts
    .map(p => p?.reference_price?.observed_at)
    .filter(Boolean)
    .map(v => new Date(v).getTime())
    .filter(Number.isFinite)
  const hasExpired = parts.some(p => isPriceExpired(p?.reference_price))
  if (!dates.length) return '다나와 참고가 합계 · 배송비 및 판매처 조건 별도'
  const latest = kstDateFmt.format(new Date(Math.max(...dates)))
  return hasExpired
    ? `다나와 참고가 합계 (${latest} 직전 관측 기준) · 배송비 및 판매처 조건 별도`
    : `다나와 참고가 합계 (${latest} 기준) · 배송비 및 판매처 조건 별도`
}

function formatManWon(n) {
  return `${Math.round(Number(n || 0) / 10000).toLocaleString('ko-KR')}만 원`
}

function getPartDanawaUrl(part) {
  return getDanawaProductUrl(part.reference_price) || buildDanawaSearchUrl({ name: part.model_name, brand: part.brand })
}

function getPartImageSrc(catKey, part) {
  if (part?.image_url) return part.image_url
  return getPcPartFallbackSvg(catKey, part)
}

function onPartImgError(event, catKey, part) {
  const fallback = getPcPartFallbackSvg(catKey, part)
  if (event?.target && event.target.src !== fallback) {
    event.target.src = fallback
  }
}

function selectUsage(usageId) {
  form.usage = usageId
  if (usageId === 'office') {
    form.targetGames = []
  } else if (!form.targetGames.length) {
    form.targetGames = ['pubg-battlegrounds', 'cyberpunk-2077']
  }
}

function toggleGame(slug) {
  const idx = form.targetGames.indexOf(slug)
  if (idx >= 0) form.targetGames.splice(idx, 1)
  else if (form.targetGames.length < 5) form.targetGames.push(slug)
}

function togglePriority(id) {
  const idx = form.priorities.indexOf(id)
  if (idx >= 0) form.priorities.splice(idx, 1)
  else if (form.priorities.length < 4) form.priorities.push(id)
}

function selectBuild(idx) {
  selectedBuildIdx.value = idx
  saveNotice.value = ''
  saveNeedsLogin.value = false
}

function cycleNextBuild() {
  if (builds.value.length <= 1) return
  const nextIdx = (selectedBuildIdx.value + 1) % builds.value.length
  selectBuild(nextIdx)
}

function selectBuildFromCompare(idx) {
  selectBuild(idx)
  pcResultViewMode.value = 'simple'
}

function isPartDifferentAcrossBuilds(catKey) {
  if (builds.value.length <= 1) return false
  const names = builds.value.map(b => b.parts?.[catKey]?.model_name || '')
  return new Set(names).size > 1
}

function getBuildCompareReason(b, idx) {
  const app = result.value?.applied_constraints || {}
  const intent = app.soft?.spending_intent || form.spendingIntent || 'balanced'
  const intentLabel = intentOptions.find(i => i.id === intent)?.label || '균형형'
  if (idx === 0) return `${intentLabel} · 종합 1순위`

  const base = builds.value[0]
  const diffCats = categoryOrder
    .filter(c => (b.parts?.[c.key]?.model_name || '') !== (base?.parts?.[c.key]?.model_name || ''))
    .map(c => c.label)

  const diffWon = b.total_reference_krw - (base?.total_reference_krw || 0)
  const changedTxt = diffCats.length ? `${diffCats.slice(0, 2).join('·')} 변경` : '세부 구성 대안'
  if (diffWon < 0) return `${changedTxt} · 예산 절약형`
  if (diffWon > 0) return `${changedTxt} · 상위 스펙 대안`
  return changedTxt
}

const pcCompareVerdictHeadline = computed(() => {
  const b0 = builds.value[0]
  if (!b0) return ''
  const app = result.value?.applied_constraints || {}
  const usageLabel = usageOptions.find(u => u.id === (app.hard?.usage || form.usage))?.label || '맞춤 PC'
  const intentLabel = intentOptions.find(i => i.id === (app.soft?.spending_intent || form.spendingIntent))?.label || '균형형'
  const cpu = b0.parts?.cpu?.model_name || 'CPU'
  const gpu = b0.parts?.gpu?.specs_json?.is_igpu ? '내장그래픽' : (b0.parts?.gpu?.model_name || 'GPU')
  return `${usageLabel} · ${intentLabel} 성향 기준 '${cpu} + ${gpu}' 1순위 추천`
})

const pcCompareVerdictSub = computed(() => {
  const chips = pcRecognizedChips.value.map(c => `${c.group}: ${c.label}`).slice(0, 4)
  if (!chips.length) return '선택하신 조건과 12대 호환성 점수를 기준으로 1~3순위를 산출했습니다.'
  return `적용 조건 (${chips.join(' · ')})을 가장 잘 충족하는 조합이 초록색 강조 카드로 표시됩니다.`
})

function getComparePartHighlight(catKey, b, bIdx) {
  if (!isPartDifferentAcrossBuilds(catKey)) return { isWinner: false, badge: '' }
  const app = result.value?.applied_constraints || {}
  const priorities = Array.isArray(app.soft?.priorities) && app.soft.priorities.length
    ? app.soft.priorities
    : form.priorities
  const intent = app.soft?.spending_intent || form.spendingIntent || 'balanced'
  const wantsValue = intent === 'value' || intent === 'budget_saver' || priorities[0] === 'budget_efficiency'

  const getAmt = (build) => Number(build?.parts?.[catKey]?.reference_price?.amount_krw) || 0
  const myAmt = getAmt(b)
  const amounts = builds.value.map(getAmt).filter(v => v > 0)

  if (wantsValue && amounts.length >= 2) {
    const minAmt = Math.min(...amounts)
    if (myAmt === minAmt) {
      return { isWinner: true, badge: '★ 가성비·예산 우세' }
    }
    return { isWinner: false, badge: '' }
  }

  // 실제 부품 스펙 지표(relative_perf_index, seq_read_mb_s, capacity_gb, rated_power_w, tdp_w)를 비교해 근거 있는 항목만 강조
  const metricOf = (build) => {
    const p = build?.parts?.[catKey]
    const s = p?.specs_json || {}
    if (catKey === 'cpu' || catKey === 'gpu') return Number(s.relative_perf_index) || 0
    if (catKey === 'storage') return (Number(s.capacity_gb) || 0) * 10000 + (Number(s.seq_read_mb_s) || 0)
    if (catKey === 'ram') return (Number(s.capacity_gb) || 0) * 10000 + (Number(s.speed_mt_s) || 0)
    if (catKey === 'psu') return Number(s.rated_power_w) || 0
    if (catKey === 'cooler') return Number(s.tdp_w) || 0
    return 0
  }

  const metrics = builds.value.map(metricOf)
  const maxMetric = Math.max(...metrics)
  const minMetric = Math.min(...metrics)
  const myMetric = metrics[bIdx] || 0

  if (maxMetric > 0 && maxMetric !== minMetric) {
    if (myMetric === maxMetric) {
      const label = catKey === 'storage' ? '★ 속도·용량 우세'
        : (catKey === 'psu' ? '★ 전력 여유 우세'
        : (catKey === 'cooler' ? '★ 쿨링 여유 우세' : '★ 성능 스펙 우세'))
      return { isWinner: true, badge: label }
    }
    if (amounts.length >= 2 && myAmt === Math.min(...amounts)) {
      return { isWinner: false, badge: '실속 가격' }
    }
    return { isWinner: false, badge: '' }
  }

  if (bIdx === 0) {
    return { isWinner: true, badge: '★ 1순위 균형 채택' }
  }
  return { isWinner: false, badge: '' }
}

function applyNlExample(ex) {
  nlText.value = ex
  runRecommend(true)
}

function applyLowerTierAndRetry(nextTier) {
  form.gameTier = nextTier
  runRecommend(false)
}

function applyBudgetBoostAndRetry(deltaKrw) {
  form.budgetKrw = Math.min(4500000, form.budgetKrw + deltaKrw)
  runRecommend(false)
}

function applyBudgetAlternative(alt) {
  if (!alt?.total_reference_krw) return
  const nextBudget = Math.min(4500000, Math.ceil(alt.total_reference_krw / 50000) * 50000)
  form.budgetKrw = Math.max(form.budgetKrw, nextBudget)
  runRecommend(false)
}

function getGameExperienceMeter(g) {
  const gpuReq = Number(g?.checks?.gpu?.required_index || 0)
  const gpuAct = Number(g?.checks?.gpu?.actual_index || 0)
  const ratio = gpuReq > 0 ? gpuAct / gpuReq : (g?.passed ? 1.2 : 0.7)
  if (g?.highest_met_tier === 'ultra' || (g?.passed && ratio >= 1.35)) {
    return { pct: 96, level: 'ultra', label: '매우 쾌적 · 고주사율 여유' }
  }
  if (g?.highest_met_tier === 'high' || (g?.passed && ratio >= 1.1)) {
    return { pct: 80, level: 'high', label: '쾌적 · QHD/144Hz 안정' }
  }
  if (g?.highest_met_tier === 'recommended' || g?.passed) {
    return { pct: 64, level: 'mid', label: '표준 쾌적 · 권장 사양 충족' }
  }
  if (g?.highest_met_tier === 'minimum') {
    return { pct: 40, level: 'low', label: '최소 구동 · 옵션 타협 권장' }
  }
  return { pct: 20, level: 'err', label: '사양 부족 · GPU/RAM 상향 필요' }
}

function formatSavedDate(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' })
  } catch {
    return ''
  }
}

async function handleSaveBuild() {
  const b = activeBuild.value
  if (!b || saveLoading.value) return
  saveLoading.value = true
  saveNotice.value = ''
  saveNoticeError.value = false
  saveNeedsLogin.value = false
  try {
    const disp = displayOptions.find(d => d.id === form.displayKey) || displayOptions[1]
    const usageName = usageOptions.find(u => u.id === form.usage)?.label || '맞춤 PC'
    const gpuShort = b.parts?.gpu?.specs_json?.is_igpu ? '내장그래픽' : (b.parts?.gpu?.specs_json?.chipset || 'GPU')
    const defaultTitle = `${usageName} · ${gpuShort} (${formatManWon(b.total_reference_krw)})`
    await savePcBuild({
      title: defaultTitle,
      part_ids: currentPartIds(),
      keep_owned_part_ids: useKeepOwned.value ? keepOwnedPartIds.value : {},
      input_snapshot: {
        usage: form.usage,
        display_target: { resolution: disp.resolution, refresh_hz: disp.refresh_hz },
        target_games: [...form.targetGames],
        game_tier: form.gameTier,
        budget_max_krw: form.budgetKrw,
        cpu_brand: form.cpuBrand,
        spending_intent: form.spendingIntent,
        priorities: [...form.priorities],
        nl_text: nlText.value.trim() || null
      },
      ai_report: {
        grade: b.grade,
        headline: b.headline || null,
        explanation: b.explanation || null,
        pros: b.pros || [],
        cons: b.cons || [],
        upgrade_tip: b.upgrade_tip || null
      },
      model_name: result.value?.ai_report_meta?.model || null
    })
    saveNotice.value = '내 견적함에 저장되었습니다! 상단 "내 저장 견적함" 탭에서 언제든 다시 불러올 수 있습니다.'
    fetchSavedBuilds().catch(() => {})
  } catch (err) {
    saveNoticeError.value = true
    if (err?.status === 401 || err?.code === 'AUTH_REQUIRED') {
      saveNeedsLogin.value = true
      saveNotice.value = '견적을 계정에 저장하려면 로그인이 필요합니다.'
    } else {
      saveNotice.value = err?.message || '견적 저장 중 오류가 발생했습니다.'
    }
  } finally {
    saveLoading.value = false
  }
}

async function copyBuildSummary() {
  const b = activeBuild.value
  if (!b) return
  const lines = [
    `[기기로움 PC-FIT 맞춤 견적] ${b.headline || `${b.rank}순위 구성`} (등급 ${b.grade})`
  ]
  for (const cat of categoryOrder) {
    const p = b.parts?.[cat.key]
    if (!p) continue
    const priceTxt = p.is_owned
      ? '0원(보유)'
      : (p.reference_price?.amount_krw > 0 ? formatWon(p.reference_price.amount_krw) : '추가 비용 없음')
    lines.push(`- ${cat.label}: ${p.model_name} (${priceTxt})`)
  }
  lines.push(`총 합계: ${formatWon(b.total_reference_krw)} (다나와 참고가 기준 · 12대 호환성 ${b.compatibility?.is_compatible ? '통과' : '확인 필요'})`)
  const text = lines.join('\n')
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    }
    copiedNotice.value = true
    setTimeout(() => { copiedNotice.value = false }, 2000)
  } catch {
    copiedNotice.value = true
    setTimeout(() => { copiedNotice.value = false }, 2000)
  }
}

async function fetchSavedBuilds() {
  savedLoading.value = true
  savedError.value = ''
  savedAuthRequired.value = false
  try {
    const res = await listSavedPcBuilds()
    savedBuilds.value = res.data?.items || []
  } catch (err) {
    if (err?.status === 401 || err?.code === 'AUTH_REQUIRED') {
      savedAuthRequired.value = true
      savedBuilds.value = []
    } else {
      savedError.value = err?.message || '저장된 견적을 불러오지 못했습니다.'
    }
  } finally {
    savedLoading.value = false
  }
}

function switchToSavedTab() {
  activeTab.value = 'saved'
  fetchSavedBuilds()
}

function restoreSavedBuild(item) {
  if (!item?.parts_snapshot) return
  const restoredParts = {}
  for (const [k, p] of Object.entries(item.parts_snapshot)) {
    if (!p) continue
    restoredParts[k] = {
      ...p,
      specs_json: p.specs_json || {},
      reference_price: p.amount_krw > 0
        ? {
            price_source: 'danawa_reference',
            price_label: '다나와 참고가',
            is_reference_price: true,
            amount_krw: p.amount_krw,
            product_url: p.product_url || null
          }
        : null,
      alternatives: { cheaper: null, better: null }
    }
  }
  const rep = item.result_json || {}
  const restoredBuild = {
    rank: 1,
    grade: item.grade || rep.grade || 'A',
    total_reference_krw: item.current_total_krw || item.saved_total_krw || 0,
    price_label: '다나와 참고가 합계 · 저장 견적 복원',
    parts: restoredParts,
    compatibility: item.compatibility_report?.compatibility || { is_compatible: true, issues: [], rules_passed: [] },
    bottleneck: item.compatibility_report?.bottleneck || { status: 'balanced', percentage: 0, message: '' },
    game_compatibility: item.compatibility_report?.game_compatibility || [],
    headline: rep.headline || item.title,
    explanation: rep.explanation || `${item.title} — 저장한 견적을 불러왔습니다.`,
    pros: rep.pros || [],
    cons: rep.cons || [],
    upgrade_tip: rep.upgrade_tip || null,
    reasons: []
  }
  builds.value = [restoredBuild]
  selectedBuildIdx.value = 0
  result.value = { status: 'recommend', builds: [restoredBuild], ai_report_meta: { provider: item.model_name ? 'gemini' : 'deterministic', model: item.model_name || null } }
  if (item.input_snapshot?.budget_max_krw) form.budgetKrw = item.input_snapshot.budget_max_krw
  if (item.input_snapshot?.usage) form.usage = item.input_snapshot.usage
  activeTab.value = 'build'
  saveNotice.value = `"${item.title}" 저장 견적을 불러왔습니다.`
  saveNoticeError.value = false
  saveNeedsLogin.value = false
}

async function handleDeleteSaved(id) {
  try {
    await deleteSavedPcBuild(id)
    savedBuilds.value = savedBuilds.value.filter(it => it.id !== id)
    selectedSavedCompareIds.value = selectedSavedCompareIds.value.filter(cid => cid !== id)
  } catch (err) {
    savedError.value = err?.message || '견적 삭제 중 오류가 발생했습니다.'
  }
}

async function fetchAsyncAiReports(recData) {
  if (!recData || recData.status !== 'recommend' || !Array.isArray(recData.builds) || !recData.builds.length) return
  if (typeof explainPcBuilds !== 'function') return
  if (explainAbortCtrl) {
    try { explainAbortCtrl.abort() } catch {}
  }
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  explainAbortCtrl = ctrl
  aiReportLoading.value = true
  try {
    const compactBuilds = recData.builds.map(b => ({
      rank: b.rank,
      grade: b.grade,
      part_ids: Object.fromEntries(Object.entries(b.parts || {}).map(([k, p]) => [k, p?.id])),
      keep_owned_part_ids: useKeepOwned.value ? keepOwnedPartIds.value : {},
      reason_codes: (b.reasons || []).map(r => r.code)
    }))
    const res = await explainPcBuilds(
      { constraints: recData.applied_constraints, builds: compactBuilds },
      ctrl?.signal
    )
    if (explainAbortCtrl !== ctrl) return
    const reports = res?.data?.reports
    if (Array.isArray(reports) && reports.length === builds.value.length) {
      builds.value = builds.value.map((b, idx) => ({
        ...b,
        headline: reports[idx].headline || b.headline,
        explanation: reports[idx].explanation || b.explanation,
        pros: reports[idx].pros || b.pros,
        cons: reports[idx].cons || b.cons,
        upgrade_tip: reports[idx].upgrade_tip || b.upgrade_tip
      }))
      if (result.value && res.data.ai_report_meta) {
        result.value = { ...result.value, ai_report_meta: res.data.ai_report_meta }
      }
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      // Keep server deterministic report cleanly on transient AI error
    }
  } finally {
    if (explainAbortCtrl === ctrl) {
      aiReportLoading.value = false
    }
  }
}

function dismissRecommendPopup() {
  if (recommendPopupTimer) {
    clearTimeout(recommendPopupTimer)
    recommendPopupTimer = null
  }
  recommendPopup.value = null
}

function showRecommendPopup(info) {
  dismissRecommendPopup()
  recommendPopup.value = info
  recommendPopupTimer = setTimeout(() => {
    recommendPopup.value = null
    recommendPopupTimer = null
  }, 4500)
}

onBeforeUnmount(() => {
  dismissRecommendPopup()
  if (explainAbortCtrl) {
    try { explainAbortCtrl.abort() } catch {}
    explainAbortCtrl = null
  }
})

async function runRecommend(useNaturalLanguage = false) {
  loading.value = true
  errorMsg.value = ''
  try {
    const disp = displayOptions.find(d => d.id === form.displayKey) || displayOptions[1]
    const useNl = useNaturalLanguage === true && Boolean(nlText.value.trim())
    const ownedMap = (useKeepOwned.value && Object.keys(keepOwnedPartIds.value).length)
      ? keepOwnedPartIds.value
      : null
    const payload = useNl
      ? {
          text: nlText.value.trim(),
          defer_ai_report: true,
          ...(ownedMap ? { hard: { keep_owned_part_ids: ownedMap } } : {})
        }
      : {
          defer_ai_report: true,
          hard: {
            usage: form.usage,
            budget_max_krw: form.budgetKrw,
            cpu_brand: form.cpuBrand,
            target_games: form.targetGames,
            game_tier: form.gameTier,
            display_target: { resolution: disp.resolution, refresh_hz: disp.refresh_hz },
            ...(ownedMap ? { keep_owned_part_ids: ownedMap } : {})
          },
          soft: {
            spending_intent: form.spendingIntent,
            priorities: form.priorities,
            ...(form.priorityMode && form.priorityMode !== 'auto' ? { priority_mode: form.priorityMode } : {})
          }
        }
    const res = await recommendPcBuilds(payload)
    result.value = res.data
    builds.value = res.data.builds || []
    selectedBuildIdx.value = 0
    pcResultViewMode.value = 'simple'

    // Stage 2: Fetch Gemini AI feedback report asynchronously without blocking 8-part render
    if (res.data?.ai_report_meta?.status === 'pending' && builds.value.length > 0) {
      fetchAsyncAiReports(res.data)
    }

    if (builds.value.length > 0) {
      const topBuild = builds.value[0]
      showRecommendPopup({
        count: builds.value.length,
        grade: topBuild.grade || 'A',
        totalKrw: topBuild.total_reference_krw || 0
      })
      await nextTick()
      pcResultEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

    // Sync wizard UI controls when natural language text overrode constraints
    const applied = res.data.applied_constraints
    if (useNl && applied?.hard) {
      if (applied.hard.budget_unlimited) {
        form.budgetKrw = 4500000
      } else if (applied.hard.budget_max_krw) {
        form.budgetKrw = applied.hard.budget_max_krw
      }
      if (applied.hard.usage) form.usage = applied.hard.usage
      form.cpuBrand = applied.hard.cpu_brand || 'any'
      if (Array.isArray(applied.hard.target_games)) {
        form.targetGames = [...applied.hard.target_games]
      }
      if (applied.hard.game_tier) form.gameTier = applied.hard.game_tier
      if (applied.hard.display_target?.resolution) {
        const matchedDisp = displayOptions.find(d => d.resolution === applied.hard.display_target.resolution)
        if (matchedDisp) form.displayKey = matchedDisp.id
      }
      if (applied.soft?.spending_intent) {
        form.spendingIntent = applied.soft.spending_intent
      }
      if (Array.isArray(applied.soft?.priorities) && applied.soft.priorities.length) {
        form.priorities = [...applied.soft.priorities]
        pcInitialPriorityOrder.value = [...applied.soft.priorities]
      }
      form.priorityMode = applied.soft?.priority_mode || 'auto'
    }
  } catch (err) {
    errorMsg.value = err.message || '견적 추천 중 오류가 발생했습니다.'
  } finally {
    loading.value = false
  }
}

function currentPartIds() {
  if (!activeBuild.value) return {}
  return Object.fromEntries(Object.entries(activeBuild.value.parts).map(([k, p]) => [k, p.id]))
}

async function refreshSwappedBuildReport(buildIdx, swappedBuild) {
  if (!swappedBuild) return
  if (explainAbortCtrl) explainAbortCtrl.abort()
  explainAbortCtrl = new AbortController()
  aiReportLoading.value = true
  try {
    const compactBuild = {
      rank: swappedBuild.rank,
      grade: swappedBuild.grade,
      total_reference_krw: swappedBuild.total_reference_krw,
      part_ids: Object.fromEntries(Object.entries(swappedBuild.parts || {}).map(([k, p]) => [k, p?.id])),
      keep_owned_part_ids: useKeepOwned.value ? keepOwnedPartIds.value : {},
      reason_codes: (swappedBuild.reasons || []).map(r => r.code)
    }
    const disp = displayOptions.find(d => d.id === form.displayKey) || displayOptions[1]
    const constraints = result.value?.applied_constraints || {
      hard: {
        usage: form.usage,
        budget_max_krw: form.budgetKrw,
        cpu_brand: form.cpuBrand,
        target_games: form.targetGames,
        game_tier: form.gameTier,
        display_target: { resolution: disp.resolution, refresh_hz: disp.refresh_hz }
      },
      soft: {
        spending_intent: form.spendingIntent,
        priorities: form.priorities
      }
    }
    const res = await explainPcBuilds({ constraints, builds: [compactBuild] }, explainAbortCtrl.signal)
    const report = res?.data?.reports?.[0]
    if (report && builds.value[buildIdx]) {
      builds.value[buildIdx] = {
        ...builds.value[buildIdx],
        headline: report.headline || builds.value[buildIdx].headline,
        explanation: report.explanation || builds.value[buildIdx].explanation,
        pros: report.pros || [],
        cons: report.cons || [],
        upgrade_tip: report.upgrade_tip || ''
      }
      if (result.value && res.data.ai_report_meta) {
        result.value = { ...result.value, ai_report_meta: res.data.ai_report_meta }
      }
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      // Keep recalculated explanation on transient AI error
    }
  } finally {
    aiReportLoading.value = false
  }
}

async function handleSwap(catKey, direction, targetPartId = null, autoFixAll = false) {
  if (!activeBuild.value) return
  swapLoading.value = true
  errorMsg.value = ''
  try {
    const ownedInBuild = Object.fromEntries(
      Object.entries(activeBuild.value.parts)
        .filter(([k, p]) => k !== catKey && p?.is_owned)
        .map(([k, p]) => [k, p.id])
    )
    const res = await swapPcBuildPart({
      part_ids: currentPartIds(),
      swap_category: catKey,
      ...(targetPartId !== null ? { target_part_id: targetPartId } : { direction }),
      auto_fix_all: autoFixAll,
      target_games: form.targetGames,
      game_tier: form.gameTier,
      ...(Object.keys(ownedInBuild).length ? { keep_owned_part_ids: ownedInBuild } : {})
    })
    const targetIdx = selectedBuildIdx.value
    const updated = res.data
    const swappedBuild = {
      ...activeBuild.value,
      total_reference_krw: updated.total_reference_krw,
      parts: updated.parts,
      compatibility: updated.compatibility,
      bottleneck: updated.bottleneck,
      ...(Array.isArray(updated.game_compatibility) && updated.game_compatibility.length
        ? { game_compatibility: updated.game_compatibility }
        : {}),
      suggested_fixes: updated.suggested_fixes || [],
      headline: `${updated.swapped_category.toUpperCase()} 교체 반영 · 총액 ${formatWon(updated.total_reference_krw)}`,
      explanation: `${updated.swapped_category.toUpperCase()} 부품을 변경하여 12대 호환성 및 다나와 참고가 합계(${formatWon(updated.total_reference_krw)})를 재계산했습니다.`,
      pros: [],
      cons: [],
      upgrade_tip: ''
    }
    builds.value[targetIdx] = swappedBuild
    refreshSwappedBuildReport(targetIdx, swappedBuild)
  } catch (err) {
    errorMsg.value = err.message || '부품 교체 중 오류가 발생했습니다.'
  } finally {
    swapLoading.value = false
  }
}

async function applyAutoFixAll() {
  const firstFix = activeBuild.value?.suggested_fixes?.[0]
  if (!firstFix) return
  await handleSwap(firstFix.category, null, firstFix.recommended_part_id, true)
}

async function openCompareModal(catKey) {
  const cur = activeBuild.value?.parts?.[catKey]
  const alt = cur?.alternatives?.better
  if (!cur || !alt) return
  try {
    const res = await comparePcParts(cur.id, alt.id)
    compareModal.value = res.data
  } catch (err) {
    errorMsg.value = err.message || '벤치마크 비교를 불러오지 못했습니다.'
  }
}

async function applyComparedPart(catKey, targetId) {
  compareModal.value = null
  await handleSwap(catKey, null, targetId, false)
}

const lastDiagnosedKey = ref('')

async function switchToOwnedTab() {
  activeTab.value = 'owned'
  const sig = `${[...form.targetGames].sort().join(',')}|${form.gameTier}`
  if (!diagnosisResult.value || lastDiagnosedKey.value !== sig) {
    try {
      const res = await getOwnedPcDiagnosis({ games: form.targetGames, tier: form.gameTier })
      if (res?.data?.part_verdicts?.length) {
        diagnosisResult.value = res.data
        keepOwnedPartIds.value = res.data.keep_owned_part_ids || {}
        lastDiagnosedKey.value = sig
        return
      }
    } catch (_) {
      // Guest or no stored owned PC parts -> use form diagnosis
    }
    await runOwnedDiagnosis()
    lastDiagnosedKey.value = sig
  }
}

async function runOwnedDiagnosis() {
  diagLoading.value = true
  errorMsg.value = ''
  try {
    const ownedDevices = ownedFormSlots
      .filter(s => s.modelName.trim())
      .map((s, idx) => ({
        id: idx + 1,
        category: s.category,
        manual_brand: '',
        manual_model_name: s.modelName.trim()
      }))
    const res = await postOwnedPcDiagnosis({
      owned_devices: ownedDevices,
      target_games: form.targetGames,
      game_tier: form.gameTier
    })
    diagnosisResult.value = res.data
    keepOwnedPartIds.value = res.data.keep_owned_part_ids || {}
  } catch (err) {
    errorMsg.value = err.message || '내 PC 진단에 실패했습니다.'
  } finally {
    diagLoading.value = false
  }
}

function applyKeepOwnedAndRecommend() {
  useKeepOwned.value = true
  activeTab.value = 'build'
  step.value = 3
  runRecommend()
}

function verdictClass(decision) {
  if (decision === 'KEEP') return 'pc-tag--ok'
  if (decision === 'REPLACE') return 'pc-tag--err'
  return 'pc-tag--warn'
}

function verdictLabel(decision) {
  if (decision === 'KEEP') return 'KEEP · 유지 가능'
  if (decision === 'REPLACE') return 'REPLACE · 교체 권장'
  return 'CLARIFY · 모델 확인'
}

function categoryLabel(catKey) {
  const found = categoryOrder.find(c => c.key === catKey)
  return found ? found.label : String(catKey || '').toUpperCase()
}

function formatGameVerdict(g) {
  if (!g?.passed) return '사양 부족 (옵션 타협 필요)'
  const tier = g.highest_met_tier || g.evaluated_tier
  if (tier === 'ultra') return '최고 사양 충족 (풀옵션)'
  if (tier === 'high') return '고사양 충족 (매우 쾌적)'
  if (tier === 'recommended') return '권장 사양 충족 (쾌적)'
  return '최소 사양 충족 (실행 가능)'
}

function formatGameEvidence(g) {
  if (!g?.checks) return ''
  const parts = []
  const ramReq = g.checks.ram?.required_mb ? Math.round(g.checks.ram.required_mb / 1024) : null
  const ramAct = g.checks.ram?.actual_mb ? Math.round(g.checks.ram.actual_mb / 1024) : null
  if (ramReq && ramAct) parts.push(`메모리 권장 ${ramReq}GB → 현재 ${ramAct}GB`)
  const vramReq = g.checks.vram?.required_mb ? Math.round(g.checks.vram.required_mb / 1024) : null
  const vramAct = g.checks.vram?.actual_mb ? Math.round(g.checks.vram.actual_mb / 1024) : null
  if (vramReq && vramAct) parts.push(`그래픽 메모리 ${vramReq}GB → 현재 ${vramAct}GB`)
  return parts.join(' · ')
}

// 초기 진입 시 자동 산출하지 않고, 사용자가 직접 버튼을 눌러 산출하도록 유지합니다.
// 단, 로그인 사용자의 마이페이지 소비 성향(spending_style)이 있으면 초기 폼 기본값에 반영합니다.
onMounted(async () => {
  if (!vuexStore?.state?.user) return
  try {
    const res = await request('/api/profile')
    const style = res?.data?.common?.spending_style
    if (style && ['value', 'balanced', 'premium'].includes(style)) {
      form.spendingIntent = style
    }
  } catch (_) {}
})
</script>

<style scoped>
.pc-page {
  min-height: calc(100vh - 72px);
  padding: 36px 0 96px;
  color: var(--text, #0b1324);
}
.pc-wrap {
  max-width: 1280px;
  margin: 0 auto;
  padding: 0 clamp(16px, 4vw, 40px);
}
.num {
  font-variant-numeric: tabular-nums;
  font-family: var(--font-mono, monospace);
}
.pc-eyebrow {
  font-size: 13px;
  font-weight: 700;
  color: var(--acc, #0077ff);
  letter-spacing: 0.06em;
}
.pc-title {
  font-size: clamp(26px, 3.2vw, 40px);
  letter-spacing: -0.03em;
  margin: 8px 0;
}
.pc-lead {
  color: var(--mute, #64748b);
  font-size: 15px;
  margin: 0;
}
.pc-inline-ref {
  font-size: 12px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.24));
  white-space: nowrap;
}
.pc-tabs {
  display: flex;
  gap: 8px;
  margin: 22px 0;
  flex-wrap: wrap;
}
.pc-tab {
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.28));
  background: transparent;
  color: var(--text2, #475569);
  border-radius: 999px;
  padding: 10px 18px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.pc-tab.is-active {
  background: var(--acc, #0077ff);
  border-color: var(--acc, #0077ff);
  color: #ffffff;
}
.pc-card {
  background: var(--card, #ffffff);
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.2));
  border-radius: 20px;
  padding: 22px;
}
.pc-nl-box {
  margin-bottom: 18px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--card-border, rgba(148, 163, 184, 0.18));
}
.pc-label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: var(--mute, #64748b);
  margin-bottom: 8px;
}
.pc-nl-box--locked {
  opacity: 0.82;
}
.pc-nl-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.pc-nl-head .pc-label {
  margin-bottom: 0;
}
.pc-dev-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #f59e0b;
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.35);
}
.pc-nl-note {
  margin: 8px 0 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--mute, #64748b);
}
.pc-nl-row {
  display: flex;
  gap: 10px;
  align-items: stretch;
}
.pc-nl-textarea {
  resize: vertical;
  min-height: 54px;
  line-height: 1.5;
  border: 1.5px solid var(--line2, rgba(37, 99, 235, 0.38));
  background: var(--frag, rgba(15, 23, 42, 0.72));
  color: var(--text, #f8fafc);
}
.pc-page[data-home-theme='white'] .pc-nl-textarea {
  background: linear-gradient(180deg, rgba(248, 251, 255, 0.96), #ffffff);
  color: #0f172a;
}
.pc-nl-textarea:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}
.pc-nl-examples {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
.pc-ex-chip {
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.28));
  background: var(--card-inner, rgba(15, 25, 48, 0.05));
  color: var(--text2, #475569);
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.pc-ex-chip:hover:not(:disabled) {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
.pc-nl-understood {
  margin-top: 12px;
  padding: 11px 14px;
  border-radius: 12px;
  background: rgba(56, 189, 248, 0.08);
  border: 1px solid rgba(56, 189, 248, 0.28);
}
.pc-nl-understood__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
  margin-bottom: 4px;
}
.pc-nl-understood__text {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text, #0b1324);
}
.pc-nl-assumptions {
  margin: 6px 0 0;
  padding-left: 16px;
  font-size: 12px;
  color: var(--mute, #64748b);
}
.pc-head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pc-save-notice {
  margin: 6px 0 2px;
  font-size: 12.5px;
  font-weight: 600;
  color: #10b981;
}
.pc-save-notice.is-err {
  color: #f59e0b;
}
.pc-inline-link {
  margin-left: 8px;
  color: var(--acc, #38bdf8);
  text-decoration: underline;
}
.pc-empty-box {
  text-align: center;
  padding: 36px 20px;
  color: var(--mute, #64748b);
}
.pc-saved-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px;
}
.pc-saved-card {
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.25));
  background: var(--card-inner, rgba(15, 25, 48, 0.04));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pc-saved-title {
  font-size: 14.5px;
}
.pc-saved-parts {
  margin: 0;
  font-size: 12.5px;
  color: var(--text2, #475569);
}
.pc-saved-prices {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 12.5px;
}
.pc-saved-prices > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pc-diff-tag {
  font-size: 11px;
  font-weight: 700;
}
.pc-diff-tag.is-up { color: #f87171; }
.pc-diff-tag.is-down { color: #10b981; }
.pc-saved-actions {
  display: flex;
  gap: 8px;
  margin-top: auto;
}
.pc-saved-card.is-selected {
  border-color: var(--acc, #38bdf8);
  box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35);
}
.pc-compare-chk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text2, #475569);
  cursor: pointer;
}
.pc-report-card.is-loading {
  border-color: rgba(56, 189, 248, 0.45);
}
.pc-report-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--acc, #38bdf8);
}
.pc-spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(56, 189, 248, 0.25);
  border-top-color: var(--acc, #38bdf8);
  animation: pc-spin 0.8s linear infinite;
}
@keyframes pc-spin {
  to { transform: rotate(360deg); }
}
.pc-alloc-card {
  margin-bottom: 16px;
  padding: 13px 16px;
  border-radius: 14px;
  background: var(--card-inner, rgba(15, 25, 48, 0.04));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.22));
}
.pc-alloc-title {
  font-size: 13px;
}
.pc-alloc-badge {
  font-size: 11.5px;
  font-weight: 700;
  color: #10b981;
  background: rgba(16, 185, 129, 0.12);
  border: 1px solid rgba(16, 185, 129, 0.3);
  border-radius: 999px;
  padding: 2px 9px;
}
.pc-alloc-bar {
  display: flex;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(148, 163, 184, 0.18);
  gap: 2px;
}
.pc-alloc-seg { height: 100%; transition: width 0.25s ease; }
.pc-alloc-seg--gpu, .pc-alloc-dot--gpu { background: #38bdf8; }
.pc-alloc-seg--cpu, .pc-alloc-dot--cpu { background: #818cf8; }
.pc-alloc-seg--core, .pc-alloc-dot--core { background: #34d399; }
.pc-alloc-seg--support, .pc-alloc-dot--support { background: #fbbf24; }
.pc-alloc-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-top: 9px;
  font-size: 12px;
}
.pc-alloc-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.pc-alloc-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.pc-modal--wide {
  max-width: 780px;
  width: 94vw;
}
.pc-cmp-summary {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 12px;
  align-items: center;
  margin-bottom: 14px;
  padding: 12px;
  border-radius: 12px;
  background: var(--card-inner, rgba(15, 25, 48, 0.05));
}
.pc-cmp-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pc-cmp-price {
  font-size: 17px;
  font-weight: 800;
  color: var(--acc, #38bdf8);
}
.pc-cmp-vs {
  text-align: center;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pc-table tr.is-diff td {
  background: rgba(56, 189, 248, 0.08);
}
.pc-nomatch-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}
.pc-alt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 8px;
}
.pc-game-gauge-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 0 4px;
}
.pc-game-gauge {
  flex: 1;
  height: 7px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.2);
  overflow: hidden;
}
.pc-game-gauge__fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}
.pc-game-gauge__fill.is-ultra { background: #10b981; }
.pc-game-gauge__fill.is-high { background: #38bdf8; }
.pc-game-gauge__fill.is-mid { background: #818cf8; }
.pc-game-gauge__fill.is-low { background: #f59e0b; }
.pc-game-gauge__fill.is-err { background: #ef4444; }
.pc-game-gauge__label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text2, #475569);
  white-space: nowrap;
}
.pc-input:disabled {
  cursor: not-allowed;
  opacity: 0.65;
}
.pc-input {
  flex: 1;
  height: 44px;
  border-radius: 12px;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.3));
  background: var(--card-inner, rgba(15, 25, 48, 0.06));
  color: var(--text, #0b1324);
  padding: 0 14px;
  font-size: 14px;
}
.pc-stepbar {
  display: flex;
  gap: 8px;
  margin-bottom: 18px;
}
.pc-stepbar__item {
  flex: 1;
  text-align: left;
  background: transparent;
  border: 0;
  border-top: 3px solid var(--card-border, rgba(148, 163, 184, 0.25));
  padding: 8px 4px 0;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--mute, #64748b);
  cursor: pointer;
}
.pc-stepbar__item.is-on {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
.pc-q {
  font-size: 16.5px;
  font-weight: 700;
  margin: 0 0 12px;
}
.pc-q--sm {
  font-size: 14.5px;
}
.pc-opt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 10px;
}
.pc-opt {
  text-align: left;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.26));
  background: var(--card-inner, rgba(15, 25, 48, 0.05));
  color: var(--text, #0b1324);
  border-radius: 14px;
  padding: 13px 15px;
  cursor: pointer;
  word-break: keep-all;
}
.pc-opt strong {
  display: block;
  font-size: 14.5px;
  margin-bottom: 4px;
  word-break: keep-all;
}
.pc-opt span {
  font-size: 12px;
  color: var(--mute, #64748b);
  word-break: keep-all;
}
.pc-opt.is-on {
  border-color: var(--acc, #0077ff);
  box-shadow: 0 0 0 1px var(--acc, #0077ff) inset;
}
.pc-subrow,
.pc-subgrid {
  margin-top: 16px;
}
.pc-subgrid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.pc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pc-chip {
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.3));
  background: transparent;
  color: var(--text2, #475569);
  border-radius: 999px;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.pc-chip.is-on {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
  background: rgba(0, 150, 255, 0.12);
}
.pc-prio-idx {
  display: inline-block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--acc, #0077ff);
  color: #fff;
  font-size: 11px;
  line-height: 18px;
  text-align: center;
  margin-right: 4px;
}
.pc-range {
  width: 100%;
  accent-color: var(--acc, #0077ff);
  margin: 10px 0 4px;
}
.pc-budget-num {
  font-size: 20px;
  color: var(--acc, #0077ff);
}
.pc-row-between {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.pc-wizard__foot {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--card-border, rgba(148, 163, 184, 0.18));
  flex-wrap: wrap;
  gap: 10px;
}
.pc-wizard__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pc-btn {
  height: 44px;
  border-radius: 999px;
  padding: 0 20px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  border: 1px solid transparent;
}
.pc-btn--sm {
  height: 36px;
  padding: 0 14px;
  font-size: 12.5px;
}
.pc-btn--primary {
  background: var(--acc, #0077ff);
  color: #ffffff;
}
.pc-btn--ghost {
  background: transparent;
  border-color: var(--card-border, rgba(148, 163, 184, 0.32));
  color: var(--text2, #475569);
}
.pc-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.pc-result {
  margin-top: 20px;
}
.pc-rank-tabs {
  display: flex;
  gap: 10px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.pc-rank-tab {
  flex: 1 1 260px;
  min-width: 260px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  white-space: nowrap;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.28));
  background: var(--card, #fff);
  color: var(--text, #0b1324);
  cursor: pointer;
}
.pc-rank-tab.is-on {
  border-color: var(--acc, #0077ff);
  box-shadow: 0 0 0 1px var(--acc, #0077ff) inset;
}
.pc-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 370px;
  gap: 20px;
  align-items: start;
}
@media (max-width: 960px) {
  .pc-grid,
  .pc-subgrid {
    grid-template-columns: 1fr;
  }
  .pc-nl-row {
    flex-direction: column;
  }
}
.pc-grade-head {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  margin-bottom: 18px;
}
.pc-grade-badge {
  flex: none;
  width: 52px;
  height: 52px;
  border-radius: 15px;
  background: var(--acc, #0077ff);
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 24px;
  font-weight: 800;
}
.pc-build-title {
  font-size: 18px;
  margin: 0 0 6px;
}
.pc-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.pc-ai-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: var(--acc, #38bdf8);
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.34);
}
.pc-headline {
  margin: 4px 0 4px;
  font-size: 14.5px;
  font-weight: 700;
  color: var(--text, #0b1324);
}
.pc-report-card {
  margin-bottom: 16px;
  padding: 14px 16px;
  border-radius: 14px;
  background: var(--card-inner, rgba(15, 25, 48, 0.05));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.24));
}
.pc-report-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 14px;
}
.pc-report-sub {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 700;
}
.pc-report-sub--pro {
  color: #10b981;
}
.pc-report-sub--con {
  color: #f59e0b;
}
.pc-report-list {
  margin: 0;
  padding-left: 16px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text2, #475569);
}
.pc-report-list li + li {
  margin-top: 4px;
}
.pc-upgrade-tip {
  margin: 12px 0 0;
  padding-top: 10px;
  border-top: 1px dashed var(--card-border, rgba(148, 163, 184, 0.25));
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text, #0b1324);
}
.pc-explanation {
  font-size: 13.5px;
  color: var(--text2, #475569);
  margin: 0 0 8px;
  line-height: 1.5;
}
.pc-reasons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pc-reason-chip {
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--card-inner, rgba(15, 25, 48, 0.06));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.2));
}
.pc-parts-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 760px) {
  .pc-parts-grid {
    grid-template-columns: 1fr;
  }
}
.pc-part-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-radius: 16px;
  background: var(--card-inner, rgba(15, 25, 48, 0.04));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.2));
  transition: border-color 0.2s, transform 0.2s;
}
.pc-part-card:hover {
  border-color: var(--acc, #0077ff);
}
.pc-part-card.is-owned {
  border-color: rgba(22, 163, 74, 0.45);
  background: rgba(34, 197, 94, 0.05);
}
.pc-part-card__top {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.pc-part-thumb {
  flex: none;
  width: 78px;
  height: 78px;
  border-radius: 12px;
  overflow: hidden;
  background: var(--fill, rgba(148, 163, 184, 0.12));
  border: 1px solid rgba(148, 163, 184, 0.22);
}
.pc-part-thumb.is-photo {
  background: #ffffff;
  padding: 6px;
}
.pc-part-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
.pc-part-head {
  flex: 1;
  min-width: 0;
}
.pc-part-head__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 4px;
}
.pc-part-cat {
  font-size: 11px;
  font-weight: 800;
  color: var(--acc, #0077ff);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.pc-part-brand {
  font-size: 11px;
  font-weight: 600;
  color: var(--mute, #64748b);
}
.pc-part-role {
  font-size: 11px;
  font-weight: 500;
  color: var(--mute, #64748b);
}
.pc-part-name {
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.35;
  margin: 0;
  word-break: keep-all;
}
.pc-part-price-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  margin-top: 5px;
}
.pc-part-price-inline strong {
  font-size: 16px;
  white-space: nowrap;
  flex-shrink: 0;
  color: var(--text, #0b1324);
}
.pc-ref-inline {
  font-size: 10.5px;
  white-space: nowrap;
  color: var(--mute, #64748b);
}
.pc-report-details {
  padding: 12px 16px;
}
.pc-report-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
  list-style: none;
  font-size: 13.5px;
  color: var(--text, #0f172a);
}
.pc-report-summary::-webkit-details-marker {
  display: none;
}
.pc-report-hint {
  font-size: 12px;
  font-weight: 500;
  color: var(--mute, #64748b);
  margin-left: 4px;
}
.pc-report-toggle {
  font-size: 12px;
  font-weight: 700;
  color: var(--acc2, #0284c7);
  white-space: nowrap;
}
.pc-report-details[open] .pc-report-toggle {
  opacity: 0.7;
}
.pc-spec-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pc-spec-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text2, #334155);
  background: var(--fill, rgba(148, 163, 184, 0.12));
  border: 1px solid var(--line, rgba(148, 163, 184, 0.22));
}
.pc-part-specs-line {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--mute, #64748b);
}
.pc-part-why {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text2, #334155);
}
.pc-part-thumb--sm {
  width: 56px;
  height: 56px;
  border-radius: 12px;
}
.pc-verdict-list {
  display: grid;
  gap: 10px;
  margin-top: 16px;
}
.pc-owned-card {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding: 14px;
  border-radius: 14px;
  background: var(--card-inner, rgba(15, 25, 48, 0.04));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.2));
}
.pc-owned-card__body {
  flex: 1;
  min-width: 0;
}
.pc-owned-reason {
  font-size: 13px;
  line-height: 1.5;
  color: var(--text2, #475569);
  margin-top: 4px;
}
.pc-part-footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px dashed var(--card-border, rgba(148, 163, 184, 0.2));
}
.pc-part-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.pc-mall-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pc-mini-btn,
.pc-mall-link {
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.3));
  background: transparent;
  color: var(--text2, #475569);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 11.5px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.pc-mini-btn--acc {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
.pc-mini-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.pc-part-price {
  text-align: right;
  min-width: 115px;
}
.pc-ref-label {
  display: block;
  font-size: 10.5px;
  color: var(--mute, #64748b);
  margin-top: 2px;
}
.pc-side {
  position: sticky;
  top: 88px;
}
@media (max-width: 960px) {
  .pc-side {
    position: static;
  }
}
.pc-side .pc-card {
  margin-bottom: 16px;
}
.pc-side-title {
  font-size: 15px;
  margin: 0 0 10px;
}
.pc-total-num {
  font-size: 26px;
}
.pc-meter {
  height: 8px;
  border-radius: 999px;
  background: var(--card-inner, rgba(15, 25, 48, 0.08));
  overflow: hidden;
  margin: 10px 0 6px;
}
.pc-meter div {
  height: 100%;
  background: var(--acc, #0077ff);
}
.pc-meter.is-over div {
  background: #ef4444;
}
.pc-muted {
  font-size: 12.5px;
  color: var(--mute, #64748b);
}
.pc-tag {
  font-size: 11.5px;
  font-weight: 700;
  border-radius: 999px;
  padding: 3px 9px;
  white-space: nowrap;
  flex-shrink: 0;
}
.pc-tag--ok {
  background: rgba(34, 197, 94, 0.14);
  color: var(--sem-ok-ink, #16a34a);
}
.pc-tag--warn {
  background: rgba(245, 158, 11, 0.16);
  color: var(--sem-warn-ink, #d97706);
}
.pc-tag--err {
  background: rgba(239, 68, 68, 0.14);
  color: var(--sem-err-ink, #dc2626);
}
.pc-check-list {
  list-style: none;
  padding: 0;
  margin: 12px 0 0;
}
.pc-check-item {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 7px 0;
  font-size: 13px;
  border-top: 1px solid var(--card-border, rgba(148, 163, 184, 0.14));
}
.pc-dot {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 800;
}
.pc-dot.is-ok {
  background: rgba(34, 197, 94, 0.15);
  color: #16a34a;
}
.pc-dot.is-warn {
  background: rgba(245, 158, 11, 0.15);
  color: #d97706;
}
.pc-dot.is-err {
  background: rgba(239, 68, 68, 0.15);
  color: #dc2626;
}
.pc-help-pill {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.35));
  background: transparent;
  color: var(--text2, #475569);
  border-radius: 999px;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.pc-help-pill:hover {
  border-color: var(--acc, #0077ff);
  color: var(--acc, #0077ff);
}
.pc-qmark,
.pc-qmark-btn {
  display: inline-grid;
  place-items: center;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: rgba(0, 119, 255, 0.14);
  color: var(--acc, #0077ff);
  font-size: 11.5px;
  font-weight: 800;
  border: 0;
  padding: 0;
  cursor: pointer;
}
.pc-detail-box {
  margin-top: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--card-inner, rgba(15, 25, 48, 0.05));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.2));
}
.pc-detail-text {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.5;
}
.pc-detail-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text2, #475569);
}
.pc-text-toggle {
  margin-top: 10px;
  background: transparent;
  border: 0;
  padding: 0;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--acc, #0077ff);
  cursor: pointer;
}
.pc-game-item {
  padding: 9px 0;
  border-top: 1px solid var(--card-border, rgba(148, 163, 184, 0.14));
}
.pc-game-evidence {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--mute, #64748b);
}
.pc-guide-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}
@media (max-width: 600px) {
  .pc-guide-grid {
    grid-template-columns: 1fr;
  }
}
.pc-guide-item {
  padding: 11px 12px;
  border-radius: 12px;
  background: var(--card-inner, rgba(15, 25, 48, 0.05));
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.2));
}
.pc-guide-item strong {
  display: block;
  font-size: 13px;
  color: var(--acc, #0077ff);
  margin-bottom: 4px;
}
.pc-guide-item p {
  margin: 0;
  font-size: 12px;
  line-height: 1.48;
  color: var(--text2, #475569);
}
.pc-game-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px 0;
  font-size: 13px;
  border-top: 1px solid var(--card-border, rgba(148, 163, 184, 0.14));
}
.pc-owned-form {
  display: grid;
  gap: 10px;
  margin: 16px 0;
}
.pc-owned-input-row {
  display: grid;
  grid-template-columns: 90px 1fr;
  align-items: center;
  gap: 10px;
}
.pc-autofix-box,
.pc-overrun-box,
.pc-keep-banner,
.pc-verdict-box {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(0, 150, 255, 0.08);
  border: 1px solid rgba(0, 150, 255, 0.24);
  font-size: 13px;
}
.pc-alert--err {
  margin-top: 14px;
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(239, 68, 68, 0.12);
  color: #dc2626;
  font-size: 13.5px;
  font-weight: 600;
}
.pc-modal-bg {
  position: fixed;
  inset: 0;
  background: rgba(2, 5, 11, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 90;
  padding: 16px;
}
.pc-modal {
  max-width: 600px;
  width: 100%;
  background: #0d1629;
  color: #f8fafc;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
}
.pc-page[data-home-theme='white'] .pc-modal {
  background: #ffffff;
  color: #0b1324;
}
.pc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-top: 12px;
}
.pc-table th,
.pc-table td {
  padding: 9px 8px;
  border-top: 1px solid var(--card-border, rgba(148, 163, 184, 0.18));
  text-align: right;
}
.pc-table th:first-child,
.pc-table td:first-child {
  text-align: left;
}
.pc-nl-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 8px 0 4px;
}
.pc-nl-cond-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(0, 119, 255, 0.1);
  border: 1px solid rgba(0, 119, 255, 0.25);
  font-size: 12px;
}
.pc-nl-cond-chip small {
  color: var(--mute, #64748b);
  font-size: 11px;
}
.pc-nl-cond-chip strong {
  color: var(--acc, #0077ff);
  font-weight: 700;
}
.pc-manual-toggle-row {
  display: flex;
  justify-content: flex-start;
  margin-top: 14px;
}
.pc-manual-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-radius: 999px;
  border: 1px solid var(--card-border, rgba(148, 163, 184, 0.28));
  background: rgba(148, 163, 184, 0.08);
  color: inherit;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.pc-manual-toggle-btn:hover {
  border-color: var(--acc, #0077ff);
  background: rgba(0, 119, 255, 0.1);
}
.pc-manual-toggle-caret {
  font-size: 12px;
  opacity: 0.8;
}
.pc-manual-wizard {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--card-border, rgba(148, 163, 184, 0.18));
}
.pc-complete-toast {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 95;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(380px, calc(100vw - 32px));
  padding: 13px 16px;
  border-radius: 16px;
  background: rgba(13, 22, 41, 0.96);
  border: 1px solid rgba(59, 130, 246, 0.42);
  color: #f8fafc;
  box-shadow: 0 18px 42px rgba(2, 6, 23, 0.42);
  backdrop-filter: blur(10px);
}
.pc-page[data-home-theme='white'] .pc-complete-toast {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 119, 255, 0.28);
  color: #0b1324;
  box-shadow: 0 16px 36px rgba(15, 23, 42, 0.14);
}
.pc-complete-toast__badge {
  width: 36px;
  height: 36px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  font-size: 15px;
  font-weight: 800;
  color: #ffffff;
  background: linear-gradient(135deg, #0077ff, #3b82f6);
}
.pc-complete-toast__body {
  min-width: 0;
  flex: 1;
}
.pc-complete-toast__body strong {
  display: block;
  font-size: 14px;
  font-weight: 750;
  line-height: 1.3;
}
.pc-complete-toast__body p {
  margin: 2px 0 0;
  font-size: 12.5px;
  color: rgba(226, 232, 240, 0.85);
}
.pc-page[data-home-theme='white'] .pc-complete-toast__body p {
  color: #475569;
}
.pc-complete-toast__body b {
  color: #60a5fa;
  font-weight: 700;
}
.pc-page[data-home-theme='white'] .pc-complete-toast__body b {
  color: #0077ff;
}
.pc-complete-toast__close {
  border: 0;
  background: transparent;
  color: inherit;
  opacity: 0.65;
  font-size: 15px;
  cursor: pointer;
  padding: 4px 6px;
}
.pc-complete-toast__close:hover {
  opacity: 1;
}
.pc-toast-fade-enter-active,
.pc-toast-fade-leave-active {
  transition: opacity 0.24s ease, transform 0.24s ease;
}
.pc-toast-fade-enter-from,
.pc-toast-fade-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
@media (max-width: 560px) {
  .pc-complete-toast {
    right: 16px;
    left: 16px;
    bottom: 16px;
    max-width: none;
  }
}

/* 3-Mode Result UX: Context Banner, Simple Grid, 1·2·3 Rank Compare Matrix */
.pc-result-context {
  background: var(--pc-card-bg, rgba(15, 23, 42, 0.72));
  border: 1px solid var(--pc-line, rgba(148, 163, 184, 0.22));
  border-radius: 16px;
  padding: 14px 18px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pc-page[data-home-theme='white'] .pc-result-context {
  background: #ffffff;
  border-color: rgba(15, 23, 42, 0.12);
}
.pc-result-context__nl {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.pc-nl-pill {
  font-size: 11.5px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(59, 130, 246, 0.16);
  color: #60a5fa;
}
.pc-page[data-home-theme='white'] .pc-nl-pill {
  background: rgba(0, 119, 255, 0.1);
  color: #0077ff;
}
.pc-nl-quote {
  font-size: 15px;
  font-weight: 650;
}
.pc-view-controls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.pc-view-tabs {
  display: inline-flex;
  padding: 4px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.22);
  gap: 4px;
  flex-wrap: wrap;
}
.pc-page[data-home-theme='white'] .pc-view-tabs {
  background: #e2e8f0;
  border-color: rgba(15, 23, 42, 0.14);
}
.pc-page[data-home-theme='white'] .pc-view-tab {
  color: #1e293b;
}
.pc-page[data-home-theme='white'] .pc-view-tab.is-on {
  color: #ffffff;
}
.pc-view-tab {
  border: 0;
  background: transparent;
  color: #ffffff;
  padding: 9px 15px;
  border-radius: 9px;
  font-size: 13.5px;
  font-weight: 650;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.pc-page[data-home-theme='white'] .pc-view-tab {
  color: #ffffff;
}
.pc-view-tab.is-on,
.pc-page[data-home-theme='white'] .pc-view-tab.is-on {
  background: #0077ff;
  color: #ffffff;
}
.pc-rank-tabs--inline {
  margin-bottom: 0;
}
.pc-simple-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
@media (max-width: 680px) {
  .pc-simple-grid {
    grid-template-columns: 1fr;
  }
}
.pc-simple-card {
  background: rgba(15, 23, 42, 0.56);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 14px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color 0.16s ease, transform 0.16s ease;
}
.pc-simple-card:hover {
  border-color: #3b82f6;
  transform: translateY(-1px);
}
.pc-page[data-home-theme='white'] .pc-simple-card {
  background: #f8fafc;
  border-color: rgba(15, 23, 42, 0.1);
}
.pc-simple-card__row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.pc-simple-card__body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.pc-simple-card__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.pc-simple-card__name {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  line-height: 1.32;
  letter-spacing: -0.02em;
}
.pc-simple-card__price {
  font-size: 14.5px;
  font-weight: 650;
  color: rgba(226, 232, 240, 0.84);
}
.pc-page[data-home-theme='white'] .pc-simple-card__price {
  color: #475569;
}
.pc-part-thumb--xs {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  flex-shrink: 0;
}
.pc-cmp-verdict-banner {
  background: rgba(16, 185, 129, 0.12);
  border: 1px solid rgba(16, 185, 129, 0.35);
  border-radius: 14px;
  padding: 14px 18px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.pc-page[data-home-theme='white'] .pc-cmp-verdict-banner {
  background: rgba(5, 150, 105, 0.08);
  border-color: rgba(5, 150, 105, 0.28);
}
.pc-cmp-verdict-eyebrow {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #34d399;
}
.pc-page[data-home-theme='white'] .pc-cmp-verdict-eyebrow {
  color: #059669;
}
.pc-cmp-verdict-banner strong {
  font-size: 16px;
  font-weight: 750;
}
.pc-cmp-verdict-banner p {
  margin: 0;
  font-size: 13px;
  color: rgba(226, 232, 240, 0.85);
}
.pc-page[data-home-theme='white'] .pc-cmp-verdict-banner p {
  color: #475569;
}
.pc-cmp-head-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.pc-cmp-green-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  background: rgba(16, 185, 129, 0.18);
  color: #34d399;
  width: fit-content;
}
.pc-cmp-green-pill--sm {
  font-size: 11px;
  padding: 2px 8px;
}
.pc-page[data-home-theme='white'] .pc-cmp-green-pill {
  background: rgba(5, 150, 105, 0.12);
  color: #047857;
}
.pc-cmp-reason-chip {
  display: inline-block;
  padding: 4px 9px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  background: rgba(148, 163, 184, 0.14);
  width: fit-content;
}
.pc-cmp-reason-chip.is-green {
  background: rgba(16, 185, 129, 0.16);
  color: #34d399;
}
.pc-page[data-home-theme='white'] .pc-cmp-reason-chip.is-green {
  background: rgba(5, 150, 105, 0.1);
  color: #047857;
}
.pc-cmp-head-cell.is-pref-win,
.pc-cmp-part-cell.is-pref-win {
  background: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.52);
}
.pc-page[data-home-theme='white'] .pc-cmp-head-cell.is-pref-win,
.pc-page[data-home-theme='white'] .pc-cmp-part-cell.is-pref-win {
  background: rgba(5, 150, 105, 0.06);
  border-color: rgba(5, 150, 105, 0.42);
}
.pc-cmp-part-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.pc-cmp-part-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.pc-simple-game-note {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(59, 130, 246, 0.1);
  font-size: 13px;
  line-height: 1.45;
}
.pc-simple-side-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
}
.pc-simple-side-actions .pc-btn {
  width: 100%;
  justify-content: center;
}
.pc-compare-diff-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
}
.pc-cmp-matrix {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pc-cmp-matrix-row {
  display: grid;
  grid-template-columns: 120px repeat(var(--cmp-cols, 3), minmax(0, 1fr));
  gap: 10px;
  align-items: stretch;
}
@media (max-width: 860px) {
  .pc-cmp-matrix-row {
    grid-template-columns: 1fr;
  }
}
.pc-cmp-row-label {
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 12px;
  padding: 12px;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
}
.pc-page[data-home-theme='white'] .pc-cmp-row-label {
  background: #f1f5f9;
  border-color: rgba(15, 23, 42, 0.1);
}
.pc-cmp-diff-pill {
  display: inline-block;
  margin-top: 4px;
  font-size: 11px;
  font-weight: 700;
  color: #60a5fa;
}
.pc-page[data-home-theme='white'] .pc-cmp-diff-pill {
  color: #0077ff;
}
.pc-cmp-head-cell,
.pc-cmp-part-cell {
  background: rgba(15, 23, 42, 0.52);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 12px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pc-page[data-home-theme='white'] .pc-cmp-head-cell,
.pc-page[data-home-theme='white'] .pc-cmp-part-cell {
  background: #ffffff;
  border-color: rgba(15, 23, 42, 0.12);
}
.pc-cmp-head-cell.is-selected {
  border-color: #3b82f6;
  box-shadow: 0 0 0 1px #3b82f6;
}
.pc-cmp-part-cell.is-diff {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.45);
}
.pc-page[data-home-theme='white'] .pc-cmp-part-cell.is-diff {
  background: rgba(0, 119, 255, 0.06);
  border-color: rgba(0, 119, 255, 0.35);
}
.pc-cmp-rank-tag {
  font-size: 12px;
  font-weight: 700;
  color: #60a5fa;
}
.pc-page[data-home-theme='white'] .pc-cmp-rank-tag {
  color: #0077ff;
}
.pc-cmp-head-price {
  font-size: 20px;
  font-weight: 800;
}
.pc-cmp-part-name {
  font-size: 14.5px;
  line-height: 1.35;
}
.pc-guide-item__row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.pc-guide-thumb-wrap {
  width: 52px;
  height: 52px;
  border-radius: 12px;
  background: rgba(59, 130, 246, 0.08);
  border: 1px solid rgba(148, 163, 184, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 6px;
}
.pc-page[data-home-theme='white'] .pc-guide-thumb-wrap {
  background: #f1f5f9;
  border-color: rgba(15, 23, 42, 0.1);
}
.pc-guide-thumb {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.pc-guide-item__body {
  min-width: 0;
  flex: 1;
}
.pc-guide-item__body strong {
  display: block;
  margin-bottom: 4px;
}
.pc-guide-item__body p {
  margin: 0;
}
.pc-next-rec-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.pc-current-rank-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 8px 13px;
  border-radius: 10px;
  font-size: 13.5px;
  font-weight: 600;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.24);
  color: #e2e8f0;
}
.pc-page[data-home-theme='white'] .pc-current-rank-pill {
  background: #f1f5f9;
  border-color: rgba(15, 23, 42, 0.14);
  color: #0f172a;
}
.pc-next-rec-btn {
  border: 0;
  border-radius: 10px;
  padding: 10px 18px;
  font-size: 14px;
  font-weight: 750;
  color: #ffffff;
  background: linear-gradient(135deg, #059669, #10b981);
  box-shadow: 0 6px 18px rgba(16, 185, 129, 0.28);
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
}
.pc-next-rec-btn:hover {
  transform: translateY(-1px);
  filter: brightness(1.06);
  box-shadow: 0 10px 22px rgba(16, 185, 129, 0.36);
}
.pc-next-rec-btn:active {
  transform: translateY(0);
}
</style>
