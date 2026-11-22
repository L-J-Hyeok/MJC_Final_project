<template>
  <section class="pc-page" :data-home-theme="themeStore.current">
    <div class="pc-wrap">
      <header class="pc-head">
        <div class="pc-eyebrow">PC-FIT · 조립 PC 맞춤 견적 · 12대 호환성 검증</div>
        <h1 class="pc-title">예산과 용도에 맞는 정밀 8부품 조립 PC 추천</h1>
        <p class="pc-lead">
          원하는 용도와 예산만 선택하면 크기·전력·부품 호환성까지 자동으로 검사해 8개 부품을 골라드립니다.
          모든 가격은 <span class="pc-inline-ref">다나와 참고가</span> 기준으로 표시됩니다.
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
          <!-- 자연어 빠른 입력 -->
          <div class="pc-nl-box">
            <label for="pc-nl-input" class="pc-label">자연어 한 줄 요청 (선택)</label>
            <div class="pc-nl-row">
              <input
                id="pc-nl-input"
                v-model="nlText"
                type="text"
                class="pc-input"
                placeholder="예: 180만원으로 배그랑 사이버펑크 QHD 144Hz 돌릴 조용한 라이젠 게이밍 PC 맞춰줘"
                @keyup.enter="runRecommend(true)"
              />
              <button type="button" class="pc-btn pc-btn--primary" :disabled="loading" @click="runRecommend(true)">
                {{ loading ? '계산 중...' : '바로 견적 산출' }}
              </button>
            </div>
          </div>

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

        <p v-if="errorMsg" class="pc-alert pc-alert--err" role="alert">{{ errorMsg }}</p>

        <!-- no_match 안내 -->
        <div v-if="result && result.status === 'no_match'" class="pc-card pc-nomatch" role="status">
          <h3>조건을 모두 만족하는 호환 견적을 찾지 못했습니다</h3>
          <p v-for="(q, idx) in result.questions || []" :key="idx" class="pc-muted">{{ q }}</p>
          <div v-if="result.budget_alternatives?.length" class="pc-alt-box">
            <strong>예산 소폭 초과 대안</strong>
            <p v-for="(alt, i) in result.budget_alternatives" :key="i">{{ alt.summary }}</p>
          </div>
        </div>

        <!-- 추천 결과 Top 1~3 -->
        <div v-if="activeBuild" class="pc-result">
          <div v-if="builds.length > 1" class="pc-rank-tabs" role="tablist" aria-label="추천 순위별 견적">
            <button
              v-for="(b, idx) in builds"
              :key="b.rank"
              type="button"
              class="pc-rank-tab"
              :class="{ 'is-on': selectedBuildIdx === idx }"
              @click="selectBuild(idx)"
            >
              <strong>{{ b.rank }}순위 견적 (등급 {{ b.grade }})</strong>
              <span class="num">{{ formatWon(b.total_reference_krw) }}</span>
            </button>
          </div>

          <div class="pc-grid">
            <!-- 좌측: 8대 부품 상세 & 교체 -->
            <div class="pc-card">
              <div class="pc-grade-head">
                <div class="pc-grade-badge">{{ activeBuild.grade }}</div>
                <div style="flex: 1; min-width: 0">
                  <div class="pc-row-between">
                    <h2 class="pc-build-title">{{ activeBuild.rank }}순위 맞춤 조립 구성</h2>
                    <button
                      type="button"
                      class="pc-mini-btn"
                      @click="showBuildDetails = !showBuildDetails"
                    >
                      {{ showBuildDetails ? '간략히 보기' : '상세 이유 보기' }}
                    </button>
                  </div>
                  <p class="pc-explanation">{{ buildShortSummary }}</p>
                  <div v-if="showBuildDetails" class="pc-detail-box">
                    <p class="pc-detail-text">{{ activeBuild.explanation }}</p>
                    <ul class="pc-detail-list">
                      <li v-for="(r, i) in activeBuild.reasons || []" :key="i">{{ r.description }}</li>
                    </ul>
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
                          <span class="pc-ref-inline">다나와 참고가</span>
                        </template>
                        <template v-else>
                          <strong>—</strong>
                          <span class="pc-ref-inline">추가 비용 없음</span>
                        </template>
                      </div>
                    </div>
                  </div>

                  <p class="pc-part-specs-line">
                    {{ getPcPartSpecChips(cat.key, activeBuild.parts[cat.key]).join(' · ') }}
                  </p>

                  <p v-if="activeBuild.parts[cat.key]" class="pc-part-why">
                    {{ getPcPartInsight(cat.key, activeBuild.parts[cat.key], activeBuild) }}
                  </p>

                  <div
                    v-if="activeBuild.parts[cat.key] && !activeBuild.parts[cat.key].is_owned"
                    class="pc-part-footer"
                  >
                    <div class="pc-part-actions">
                      <button
                        type="button"
                        class="pc-mini-btn"
                        :disabled="swapLoading || !activeBuild.parts[cat.key]?.alternatives?.cheaper"
                        @click="handleSwap(cat.key, 'cheaper')"
                      >
                        ↓ 더 싸게
                      </button>
                      <button
                        type="button"
                        class="pc-mini-btn"
                        :disabled="swapLoading || !activeBuild.parts[cat.key]?.alternatives?.better"
                        @click="handleSwap(cat.key, 'better')"
                      >
                        ↑ 더 좋게
                      </button>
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
                        v-for="mall in getPartMallLinks(activeBuild.parts[cat.key])"
                        :key="mall.id"
                        :href="mall.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="pc-mall-link"
                      >
                        {{ mall.shortLabel }}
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
                <small class="pc-ref-label">다나와 참고가 합계 · 배송비 및 판매처 조건 별도</small>

                <div class="pc-meter" :class="{ 'is-over': activeBuild.total_reference_krw > form.budgetKrw }">
                  <div :style="{ width: Math.min(100, Math.round((activeBuild.total_reference_krw / form.budgetKrw) * 100)) + '%' }"></div>
                </div>
                <p class="pc-muted">
                  목표 예산({{ formatManWon(form.budgetKrw) }}) 대비
                  <strong class="num">{{ Math.round((activeBuild.total_reference_krw / form.budgetKrw) * 100) }}%</strong> 사용
                </p>

                <div v-if="result?.budget_alternatives?.length" class="pc-overrun-box">
                  <strong>예산 소폭 초과 대안</strong>
                  <p v-for="(alt, idx) in result.budget_alternatives" :key="idx" class="pc-muted">
                    {{ alt.summary }}
                  </p>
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
                  {{ showAllCompat ? '핵심 3가지만 보기' : `전체 ${(activeBuild.compatibility?.rules_passed || []).length}개 검사 모두 보기` }}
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
                  <p v-if="formatGameEvidence(g)" class="pc-game-evidence">{{ formatGameEvidence(g) }}</p>
                </div>
                <small class="pc-ref-label" style="margin-top: 8px">공식 게임 요구사양(메모리·그래픽·CPU) 실제 대조 결과</small>
              </div>
            </aside>
          </div>
        </div>
      </div>

      <!-- TAB 2: 내 PC 진단 -->
      <div v-if="activeTab === 'owned'" class="pc-section">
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
    </div>

    <!-- 초보자용 컴퓨터 부품 역할 가이드 팝업 -->
    <div v-if="showHelpModal" class="pc-modal-bg" role="dialog" aria-modal="true" @click.self="showHelpModal = false">
      <div class="pc-card pc-modal">
        <div class="pc-row-between" style="margin-bottom: 10px">
          <h3 style="margin: 0">컴퓨터 부품, 각각 무슨 역할을 하나요?</h3>
          <button type="button" class="pc-mini-btn" @click="showHelpModal = false">닫기</button>
        </div>
        <p class="pc-muted" style="margin-top: 0">
          조립 PC는 아래 8가지 핵심 부품이 서로 규격이 맞을 때 정상 작동합니다. 어려운 용어 없이 핵심 역할만 정리했습니다.
        </p>
        <div class="pc-guide-grid">
          <div v-for="item in partRoleGuide" :key="item.name" class="pc-guide-item">
            <strong>{{ item.name }}</strong>
            <p>{{ item.desc }}</p>
          </div>
        </div>
      </div>
    </div>

    <!-- 동일 protocol_key 2부품 벤치마크 비교 모달 -->
    <div v-if="compareModal" class="pc-modal-bg" role="dialog" aria-modal="true" @click.self="compareModal = null">
      <div class="pc-card pc-modal">
        <div class="pc-row-between">
          <h3 style="margin: 0">{{ compareModal.part_a.model_name }} vs {{ compareModal.part_b.model_name }}</h3>
          <button type="button" class="pc-mini-btn" @click="compareModal = null">닫기</button>
        </div>
        <p class="pc-muted">동일 벤치마크 규격(protocol_key) 실측 점수 및 다나와 참고가 차액 비교</p>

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
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useHomeTheme } from '../composables/useHomeTheme'
import { buildShoppingMallLinks } from '../utils/shopping'
import { getPcPartFallbackSvg, getPcPartInsight, getPcPartSpecChips } from '../utils/pcPartVisuals'
import {
  comparePcParts,
  getOwnedPcDiagnosis,
  postOwnedPcDiagnosis,
  recommendPcBuilds,
  swapPcBuildPart
} from '../api/pc'

const themeStore = useHomeTheme()

const activeTab = ref('build')
const step = ref(1)
const nlText = ref('')
const loading = ref(false)
const swapLoading = ref(false)
const diagLoading = ref(false)
const errorMsg = ref('')

const result = ref(null)
const builds = ref([])
const selectedBuildIdx = ref(0)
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
  priorities: ['performance', 'upgradeability']
})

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
  { name: 'CPU (컴퓨터의 두뇌)', desc: '프로그램 실행, 계산, 게임 처리 속도를 담당합니다. 성능이 좋을수록 작업과 게임이 빨라집니다.' },
  { name: '그래픽카드 (화면·화질)', desc: '게임 화면과 3D 그래픽을 그려줍니다. 고사양 게임이나 영상 작업에서는 가장 중요한 부품입니다.' },
  { name: '메인보드 (연결 기판)', desc: 'CPU, 메모리, 그래픽카드가 모두 꽂히는 중심 판입니다. CPU와 메모리 규격이 꼭 일치해야 합니다.' },
  { name: '메모리 RAM (책상 넓이)', desc: '동시에 여러 창이나 게임을 띄울 때 쓰이는 작업 공간입니다. 요즘 게임은 보통 16GB 이상이 필요합니다.' },
  { name: 'SSD (저장 공간)', desc: '윈도우, 게임, 사진·영상이 저장되는 고속 창고입니다. 용량이 클수록 많은 게임을 설치할 수 있습니다.' },
  { name: '파워 (전기 공급)', desc: '모든 부품에 안정적으로 전기를 보내줍니다. 부품 전력 합계보다 여유 있게 큰 용량을 써야 안전합니다.' },
  { name: 'CPU 쿨러 (열 식히는 장치)', desc: '열이 많이 나는 CPU를 식혀 성능 저하(버벅임)와 소음을 막아줍니다.' },
  { name: '케이스 (본체 외함)', desc: '모든 부품을 안전하게 담는 함입니다. 그래픽카드 길이와 쿨러 높이가 케이스 안에 들어가야 합니다.' }
]

function formatWon(n) {
  return `${Number(n || 0).toLocaleString('ko-KR')}원`
}

function formatManWon(n) {
  return `${Math.round(Number(n || 0) / 10000).toLocaleString('ko-KR')}만 원`
}

function getPartMallLinks(part) {
  if (!part || part.specs_json?.is_igpu) return []
  const links = buildShoppingMallLinks({ brandName: part.brand, name: part.model_name }).slice(0, 3)
  const directUrl = part.reference_price?.product_url
  if (directUrl && links[0]?.id === 'danawa') {
    links[0] = { ...links[0], url: directUrl, shortLabel: '다나와 상품 보기' }
  }
  return links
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
}

async function runRecommend(useNaturalLanguage = false) {
  loading.value = true
  errorMsg.value = ''
  try {
    const disp = displayOptions.find(d => d.id === form.displayKey) || displayOptions[1]
    const useNl = useNaturalLanguage === true && Boolean(nlText.value.trim())
    const payload = {
      ...(useNl ? { text: nlText.value.trim() } : {}),
      hard: {
        usage: form.usage,
        budget_max_krw: form.budgetKrw,
        cpu_brand: form.cpuBrand,
        target_games: form.targetGames,
        game_tier: form.gameTier,
        display_target: { resolution: disp.resolution, refresh_hz: disp.refresh_hz },
        ...(useKeepOwned.value && Object.keys(keepOwnedPartIds.value).length
          ? { keep_owned_part_ids: keepOwnedPartIds.value }
          : {})
      },
      soft: {
        spending_intent: form.spendingIntent,
        priorities: form.priorities
      }
    }
    const res = await recommendPcBuilds(payload)
    result.value = res.data
    builds.value = res.data.builds || []
    selectedBuildIdx.value = 0

    // Sync wizard UI controls when natural language text overrode constraints
    const applied = res.data.applied_constraints
    if (useNl && applied?.hard) {
      if (applied.hard.budget_max_krw) form.budgetKrw = applied.hard.budget_max_krw
      if (applied.hard.usage) form.usage = applied.hard.usage
      form.cpuBrand = applied.hard.cpu_brand || 'any'
      if (Array.isArray(applied.hard.target_games) && applied.hard.target_games.length) {
        form.targetGames = [...applied.hard.target_games]
      }
      if (applied.hard.game_tier) form.gameTier = applied.hard.game_tier
      if (applied.hard.display_target?.resolution) {
        const matchedDisp = displayOptions.find(d => d.resolution === applied.hard.display_target.resolution)
        if (matchedDisp) form.displayKey = matchedDisp.id
      }
      if (Array.isArray(applied.soft?.priorities) && applied.soft.priorities.length) {
        form.priorities = [...applied.soft.priorities]
      }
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
    const updated = res.data
    builds.value[selectedBuildIdx.value] = {
      ...activeBuild.value,
      total_reference_krw: updated.total_reference_krw,
      parts: updated.parts,
      compatibility: updated.compatibility,
      bottleneck: updated.bottleneck,
      ...(Array.isArray(updated.game_compatibility) && updated.game_compatibility.length
        ? { game_compatibility: updated.game_compatibility }
        : {}),
      suggested_fixes: updated.suggested_fixes || [],
      explanation: `${updated.swapped_category.toUpperCase()} 부품을 변경하여 12대 호환성 및 다나와 참고가 합계(${formatWon(updated.total_reference_krw)})를 재계산했습니다.`
    }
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

onMounted(() => {
  runRecommend()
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
.pc-nl-row {
  display: flex;
  gap: 10px;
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
}
.pc-opt strong {
  display: block;
  font-size: 14.5px;
  margin-bottom: 4px;
}
.pc-opt span {
  font-size: 12px;
  color: var(--mute, #64748b);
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
}
.pc-wizard__actions {
  display: flex;
  gap: 8px;
}
.pc-btn {
  height: 44px;
  border-radius: 999px;
  padding: 0 20px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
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
  background: #0b1324;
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
  align-items: baseline;
  gap: 6px;
  margin-top: 5px;
}
.pc-part-price-inline strong {
  font-size: 16px;
  color: var(--text, #0b1324);
}
.pc-ref-inline {
  font-size: 10.5px;
  color: var(--mute, #64748b);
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
  color: #16a34a;
}
.pc-tag--warn {
  background: rgba(245, 158, 11, 0.16);
  color: #d97706;
}
.pc-tag--err {
  background: rgba(239, 68, 68, 0.14);
  color: #dc2626;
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
</style>
