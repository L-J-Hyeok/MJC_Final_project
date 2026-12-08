<template>
  <div class="catalog-comparison">
    <div class="compare-toolbar">
      <div class="toolbar-top">
        <div class="toolbar-left">
          <span>{{ label }} 비교</span>
          <small>검증된 정규 DB 연동</small>
        </div>

        <div class="toolbar-right">
          <button
            v-if="personalizedApi"
            type="button"
            :class="['personal-compare-pill', { active: personalizedActive }]"
            :aria-pressed="personalizedActive"
            @click="togglePersonalization"
          >
            {{ personalizedActive ? '내 성향 맞춤 비교 ON' : '내 성향 맞춤 비교' }}
          </button>
          <button
            type="button"
            class="spec-help-pill"
            :aria-label="`${label || '제품'} 스펙 용어 쉽게 보기`"
            @click="specHelpOpen = true"
          >
            <span class="spec-qmark" aria-hidden="true">?</span> 스펙 용어 쉽게 보기
          </button>
          <div role="group" aria-label="비교 열 수" class="count-buttons">
            <v-btn
              v-for="number in [2, 3]"
              :key="number"
              :variant="count === number ? 'flat' : 'outlined'"
              :color="count === number ? 'primary' : 'secondary'"
              size="small"
              rounded="pill"
              :aria-pressed="count === number"
              @click="setCount(number)"
            >
              {{ number }}개 비교
            </v-btn>
          </div>
        </div>
      </div>

      <div v-if="models.length" class="toolbar-pickers">
        <div class="quick-pickers">
          <template v-for="idx in (count === 3 ? [0, 1, 2] : [0, 1])" :key="'qp-' + idx">
            <span v-if="idx > 0" class="quick-vs">VS</span>
            <div class="quick-field">
              <span class="quick-label">기기 {{ idx + 1 }}</span>
              <button
                type="button"
                class="quick-select quick-select-btn"
                :data-brand="brandSlug(modelFor(slots[idx])?.brand)"
                :aria-label="`기기 ${idx + 1} 선택 또는 변경`"
                @click="openPicker(idx)"
              >
                <span class="quick-select-text">
                  <template v-if="modelFor(slots[idx])">
                    [{{ displayBrand(modelFor(slots[idx]).brand) }}] {{ modelFor(slots[idx]).model_name }}
                  </template>
                  <template v-else>선택 안 됨</template>
                </span>
                <span class="quick-select-caret" aria-hidden="true">▾</span>
              </button>
            </div>
          </template>
        </div>
      </div>
      <div v-if="personalizedNotice" class="personal-summary-banner personal-notice-banner" role="status">
        <span>{{ personalizedNotice }}</span>
        <router-link v-if="!isLoggedIn" to="/login?next=/compare" class="personal-login-link">로그인하기 →</router-link>
      </div>
      <div v-else-if="personalizedActive && personalizedInsights" class="personal-summary-banner" role="region" aria-label="내 성향 기준 요약">
        <div class="personal-summary-left">
          <span class="personal-summary-badge">내 성향 적용 중</span>
          <span
            v-for="lbl in (personalizedInsights.profile_summary?.summary_labels || [])"
            :key="lbl"
            class="personal-summary-chip"
          >
            {{ lbl }}
          </span>
          <span v-if="personalizedInsights.profile_summary?.owned_device_name" class="personal-owned-tag">
            보유 기기: {{ personalizedInsights.profile_summary.owned_device_name }}
          </span>
        </div>
        <button type="button" class="personal-off-btn" @click="personalizedActive = false">객관 비교로 돌아가기</button>
      </div>
    </div>

    <section
      v-if="personalizedActive && (personalizedLoading || personalizedReport)"
      class="personal-report-card personal-report-compact"
      role="region"
      aria-label="내 성향·보유 기기 맞춤 비교 리포트"
    >
      <div class="personal-report-head">
        <span class="personal-report-eyebrow">PERSONALIZED VERDICT</span>
        <h3 v-if="personalizedReport">{{ personalizedReport.headline }}</h3>
        <h3 v-else>내 성향·보유 기기 맞춤 요약을 분석하는 중이에요...</h3>
      </div>
      <template v-if="personalizedReport">
        <div class="personal-report-grid">
          <div class="personal-report-col">
            <strong>핵심 근거</strong>
            <ul>
              <li v-for="(reason, rIdx) in (personalizedReport.profile_reasons || []).slice(0, 3)" :key="'pr-' + rIdx">
                {{ reason }}
              </li>
            </ul>
          </div>
          <div class="personal-report-col">
            <strong>보유 기기 대비 요약</strong>
            <p>{{ personalizedReport.owned_device_comparison }}</p>
          </div>
        </div>
        <details
          v-if="(personalizedReport.profile_reasons?.length || 0) > 3 || personalizedReport.tradeoffs?.length"
          class="personal-report-more"
        >
          <summary>아쉬운 점 · 추가 근거 보기</summary>
          <div class="personal-report-more-body">
            <ul v-if="(personalizedReport.profile_reasons?.length || 0) > 3">
              <li v-for="(reason, rIdx) in personalizedReport.profile_reasons.slice(3)" :key="'pr-more-' + rIdx">
                {{ reason }}
              </li>
            </ul>
            <ul v-if="personalizedReport.tradeoffs?.length">
              <li v-for="(tr, tIdx) in personalizedReport.tradeoffs" :key="'tr-' + tIdx">
                {{ tr }}
              </li>
            </ul>
          </div>
        </details>
      </template>
    </section>

    <v-alert v-if="catalogError" type="error" variant="tonal" role="alert">
      {{ catalogError }} <v-btn variant="text" @click="loadModels">다시 시도</v-btn>
    </v-alert>
    <p v-else-if="loading" role="status">제품 목록을 불러오는 중이에요.</p>
    <p v-else-if="!models.length">등록된 공개 제품이 없어요.</p>
    <template v-else>
      <div class="device-grid hero-row" :style="[columnStyle, optionGridStyle]">
        <article
          v-for="(slot, index) in visibleSlots"
          :key="index"
          :class="[
            'device-column',
            {
              'is-personal-mode': personalizedActive && Boolean(slot.modelId),
              'is-personal-preferred': isPreferredSlot(slot)
            }
          ]"
        >
          <div class="col-utility">
            <span>{{ modelFor(slot)?.brand || '기기 ' + (index + 1) }}</span>
            <button v-if="slot.modelId" type="button" @click="selectModel(index, null)">제거</button>
          </div>
          <div v-if="personalizedActive && slot.modelId && (isPreferredSlot(slot) || personalWinHighlights(slot).length)" class="hero-personal-strip">
            <span v-if="isPreferredSlot(slot)" class="hero-personal-rank-badge">★ 내 성향 1순위 추천</span>
            <span v-else class="hero-personal-alt-badge">성향 항목 우세</span>
            <div v-if="personalWinHighlights(slot).length" class="hero-personal-chips">
              <span
                v-for="hl in personalWinHighlights(slot)"
                :key="`cwin-${index}-${hl}`"
                :class="['hero-personal-chip', { 'is-preferred': isPreferredSlot(slot) }]"
              >
                {{ hl }} 우세
              </span>
            </div>
          </div>
          <component
            :is="slotDetailRoute(slot) ? 'router-link' : 'div'"
            :to="slotDetailRoute(slot) || undefined"
            class="pedestal"
            :class="{ 'pedestal-clickable': Boolean(slotDetailRoute(slot)) }"
            :title="slotDetailRoute(slot) ? `${modelFor(slot)?.model_name} 상세 페이지 보기` : undefined"
          >
            <img v-if="imageUrl(slot, index)" :key="imageUrl(slot, index)" :src="imageUrl(slot, index)"
              :alt="modelFor(slot)?.model_name" decoding="async" @error="failedImages.add(index + ':' + imageUrl(slot, index))">
            <template v-else>
              <v-icon :icon="deviceIcons[category]" size="62" aria-hidden="true" />
              <small>{{ slot.modelId ? '제품 이미지 없음' : '선택된 기기 없음' }}</small>
            </template>
          </component>
          <h3 v-if="slot.modelId">
            <router-link v-if="slotDetailRoute(slot)" :to="slotDetailRoute(slot)" class="catalog-model-link">
              {{ modelFor(slot)?.model_name }}
            </router-link>
            <template v-else>{{ modelFor(slot)?.model_name }}</template>
          </h3>
          <p v-if="slot.modelId" class="muted">{{ modelFor(slot)?.model_number }}</p>
          <div v-if="selectedSku(slot) && optionRows.length" class="option-panel">
            <div v-for="row in optionRows" :key="row[0]" class="option-row"
              :class="{ 'option-row--speaker': row.length === 3 && row[1] === 'audio_configuration' }"
              :style="{ '--option-cells': row.length }">
              <div v-for="key in row" :key="key" class="option-field"
                :class="{ 'option-field--audio': key === 'audio_configuration' }">
                <span>{{ fieldLabels[key] }}</span>
                <div v-if="optionGroupsBySlot[index].get(key)?.values.length > 1"
                  class="option-chips" role="group" :aria-label="fieldLabels[key]">
                  <button v-for="value in optionGroupsBySlot[index].get(key).values" :key="value" type="button"
                    :aria-pressed="skuValue(selectedSku(slot), key) === value"
                    :disabled="!optionSku(slot, index, key, value)"
                    @click="changeOption(slot, index, key, value)">
                    <span v-if="key === 'color'" class="color-swatch-dot"
                      :style="{ backgroundColor: getColorSwatchHex(value) }" aria-hidden="true" />
                    <span>{{ displayValue(key, value) }}</span>
                  </button>
                </div>
                <strong v-else class="option-value-chip">
                  <span v-if="key === 'color' && skuValue(selectedSku(slot), key) != null" class="color-swatch-dot"
                    :style="{ backgroundColor: getColorSwatchHex(skuValue(selectedSku(slot), key)) }" aria-hidden="true" />
                  <span>{{ displayValue(key, skuValue(selectedSku(slot), key)) }}</span>
                </strong>
              </div>
            </div>
          </div>
          <small v-if="selectedSku(slot) && slot.notice" class="option-notice" role="status">{{ slot.notice }}</small>

          <div v-if="selectedSku(slot)" class="hero-price">
            <template v-if="selectedSku(slot).reference_price">
              <strong>{{ priceAmount(selectedSku(slot).reference_price) }}</strong>
              <small>{{ selectedSku(slot).reference_price.price_source === 'danawa_reference' ? DANAWA_REFERENCE_LABEL : '수집 당시 참고 가격' }}<template v-if="formatPriceYearMonth(selectedSku(slot).reference_price)"> ({{ formatPriceYearMonth(selectedSku(slot).reference_price) }})</template></small>
              <small class="seller-price-mini">{{ selectedSku(slot).reference_price.seller_name }} · {{ formatPriceCheckedAt(selectedSku(slot).reference_price) }}</small>
            </template>
            <template v-else>
              <strong>{{ selectedSku(slot).price_status ? priceStatusLabel(selectedSku(slot).price_status) : '국내 신품 최저가 미확인' }}</strong>
              <small>단종·품절 또는 해외직구 모델 · 하단 쇼핑몰에서 실시간 확인</small>
              <small v-if="selectedSku(slot).price_status_reviewed_at" class="seller-price-mini">
                확인 기록 · {{ formatPriceCheckedAt({ checked_at: selectedSku(slot).price_status_reviewed_at }) }}
              </small>
            </template>
            <MallLookupBar
              v-if="modelFor(slot)"
              compact
              :name="modelFor(slot)?.model_name || ''"
              :brand="modelFor(slot)?.brand || ''"
              :danawa-url="danawaUrlForSlot(slot)"
            />
            <small class="seller-price-mini">판매처별 조회 가격 · 구매 조건 확인 필요</small>
            <PriceTrendChart
              v-if="slot.modelId"
              :category="category"
              :model-id="slot.modelId"
              :sku-id="selectedSku(slot)?.sku_id || null"
              :danawa-url="danawaUrlForSlot(slot)"
            />
          </div>

          <button v-if="!slot.modelId" type="button" class="device-select" :aria-label="'기기 ' + (index + 1) + ' 선택'"
            @click="openPicker(index)">기기 선택</button>
          <p v-if="slot.loading" role="status">옵션을 불러오는 중이에요.</p>
          <p v-else-if="slot.error" role="alert">
            {{ slot.error }} <v-btn variant="text" @click="selectModel(index, slot.modelId)">다시 시도</v-btn>
          </p>
          <p v-else-if="slot.modelId && !slot.skuId" role="status">비교에 추가할 수 있는 다른 옵션이 없어요.</p>
        </article>
      </div>
      <v-dialog v-model="pickerOpen" max-width="620">
        <v-card class="picker-card" :data-home-theme="themeStore.current" title="비교할 기기 선택">
          <v-card-text>
            <v-select v-model="pickerBrand" :items="brands" label="제조사" variant="outlined" density="compact" />
            <v-text-field v-model="pickerQuery" label="모델명 또는 모델번호 검색" variant="outlined" density="compact" />
            <div class="picker-list">
              <button v-for="model in filteredModels" :key="model.model_id" type="button" class="picker-item-row" @click="pickModel(model)">
                <span class="item-brand-tag" :class="`tag-${brandSlug(model.brand)}`">{{ displayBrand(model.brand) }}</span>
                <span class="picker-item-info">
                  <strong>{{ model.model_name }}</strong>
                  <small>{{ model.brand }} · {{ model.model_number }}</small>
                </span>
              </button>
              <p v-if="!filteredModels.length">검색 조건에 맞는 기기가 없어요.</p>
            </div>
          </v-card-text>
          <v-card-actions><v-btn variant="text" @click="pickerOpen = false">닫기</v-btn></v-card-actions>
        </v-card>
      </v-dialog>
    </template>

    <p v-if="comparing" role="status">비교할 사양을 불러오는 중이에요.</p>
    <v-alert v-else-if="comparisonError" type="error" variant="tonal" role="alert">
      {{ comparisonError }} <v-btn variant="text" @click="refresh">다시 시도</v-btn>
    </v-alert>
    <template v-else-if="result">
      <div class="apple-section-divider" aria-hidden="true"></div>
      <section class="visual-specs-area" :aria-label="label + ' 핵심 사양 비교'">
        <div v-if="!coreFields.length" class="no-diff-notice">표시할 핵심 사양 차이가 없어요.</div>
        <div v-else class="device-grid specs-matrix" :style="columnStyle">
          <template v-for="field in coreFields" :key="field.key">
            <div
              v-for="(itemIndex, column) in resultColumns"
              :key="column"
              :class="[
                'visual-spec-block',
                {
                  'is-personal-win-box': itemIndex !== -1 && isCoreFieldPersonalWinner(field, itemIndex),
                  'is-personal-key-row': personalizedActive && itemIndex !== -1 && isCoreFieldPersonalKey(field) && !isCoreFieldPersonalWinner(field, itemIndex)
                }
              ]"
            >
              <template v-if="itemIndex !== -1">
                <span v-if="isCoreFieldPersonalWinner(field, itemIndex)" class="visual-personal-tag">맞춤 추천</span>
                <div class="spec-icon-holder" aria-hidden="true"><v-icon :icon="specIcon(field.key)" size="26" /></div>
                <strong :class="['spec-headline-val', {
                  'is-unknown': field.values[itemIndex] == null,
                  'spec-leading': isHigher(field, itemIndex)
                }]">{{ formatCoreValue(field, itemIndex) }}</strong>
                <span class="spec-sub-caption">{{ fieldLabels[field.key] }}</span>
              </template>
              <span v-else class="cell-empty" aria-hidden="true">—</span>
            </div>
          </template>
        </div>
      </section>
      <div class="detailed-toggle-wrap">
        <button type="button" class="detail-accordion-btn" :aria-expanded="detailsOpen" aria-controls="catalog-detail"
          @click="detailsOpen = !detailsOpen">
          {{ detailsOpen ? '상세 사양 접기' : '상세 사양 보기' }}
          <span class="btn-meta">({{ detailGroups.length }}개 영역)</span>
          <span class="btn-arrow" aria-hidden="true">{{ detailsOpen ? '⌃' : '⌄' }}</span>
        </button>
      </div>
      <div v-if="detailsOpen" id="catalog-detail" class="comparison-table" tabindex="0" role="region" :aria-label="label + ' 상세 사양 비교'">
        <div class="compare-objective-bar">
          <span class="objective-pill">{{ personalizedActive ? '내 성향 · 보유 기기 맞춤 비교 적용 중' : '객관적 사양 비교 · 개인화 미적용' }}</span>
          <small>{{ personalizedActive ? '사용자 성향 프로필 가중치에 따른 핵심 항목(내 성향 핵심)과 우세 기기(맞춤 추천)를 함께 안내합니다.' : '동일 기준의 정형 수치·기능 지원 여부만 우세를 판정하며, 사용 목적에 따라 선호가 갈리는 항목은 비교 불가로 표시합니다.' }}</small>
        </div>
        <table>
          <thead><tr><th scope="col">비교 항목</th>
            <th v-for="({ model, sku }, idx) in result.items" :key="sku.sku_id" scope="col">
              <span class="th-slot-index">기기 {{ idx + 1 }}</span>
              {{ model.model_name }}<small>{{ sku.color }}</small>
            </th>
          </tr></thead>
          <tbody v-for="group in detailGroups" :key="group.label">
            <tr class="group-heading"><th scope="colgroup" :colspan="result.items.length + 1">{{ group.label }}</th></tr>
            <tr v-for="field in group.fields" :key="field.key">
              <th scope="row">
                <div class="row-label-wrap">
                  <span>{{ fieldLabels[field.key] }}</span>
                  <span
                    v-if="personalizedActive && isPersonalKeyField(field)"
                    class="verdict-badge verdict-personal-key"
                    :title="personalFieldReason(field) || '사용자 성향 핵심 항목'"
                  >
                    내 성향 핵심
                  </span>
                  <span
                    v-else-if="field.verdict"
                    :class="['verdict-badge', `verdict-${verdictTone(field.verdict)}`]"
                    :title="field.verdict.basis"
                  >
                    {{ verdictText(field.verdict) }}
                  </span>
                </div>
              </th>
              <td v-for="(value, index) in field.values" :key="index" :class="{ higher: isHigher(field, index), 'personal-higher': isPersonalWinnerIndex(field, index) }">
                <span class="cell-val-wrap">
                  <span>{{ formatField(field, value, index) }}</span>
                  <span v-if="isPersonalWinnerIndex(field, index)" class="cell-lead-tag cell-personal-tag">맞춤 추천</span>
                  <span v-else-if="isHigher(field, index)" class="cell-lead-tag">우세</span>
                </span>
              </td>
            </tr>
          </tbody>
          <tbody>
            <tr class="group-heading">
              <th scope="colgroup" :colspan="result.items.length + 1">하드웨어 실측 성능 비교 (동일 프로토콜)</th>
            </tr>
            <template v-if="performanceComparisons.length">
              <tr v-for="perf in performanceComparisons" :key="perf.protocol_key">
                <th scope="row">
                  <div class="row-label-wrap">
                    <span>{{ metricLabel(perf.metric) }}</span>
                    <span
                      :class="['verdict-badge', `verdict-${verdictTone(perf.verdict)}`]"
                      :title="perf.verdict.basis"
                    >
                      {{ verdictText(perf.verdict) }}
                    </span>
                  </div>
                  <small class="perf-method-meta">
                    {{ perf.method_name }} {{ perf.method_version }}
                    <template v-if="perf.graphics_api"> · {{ perf.graphics_api.toUpperCase() }}</template>
                    · {{ perf.evidence_kind === 'chipset_reference' ? '칩셋 참고' : '실기기 실측' }}
                  </small>
                </th>
                <td
                  v-for="(val, index) in perf.values"
                  :key="perf.protocol_key + '-' + index"
                  :class="{ higher: isPerfLeader(perf, index) }"
                >
                  <span class="cell-val-wrap">
                    <span>{{ formatPerfValue(val, perf.unit) }}</span>
                    <span v-if="isPerfLeader(perf, index)" class="cell-lead-tag">우세</span>
                  </span>
                  <a
                    v-if="safeLink(perf.sources?.[index]?.source_url)"
                    :href="safeLink(perf.sources[index].source_url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="perf-source-link"
                  >
                    {{ perf.sources[index].source_name }}
                  </a>
                </td>
              </tr>
            </template>
            <tr v-else>
              <td :colspan="result.items.length + 1" class="perf-empty-cell">
                동일 측정 기준의 검증된 하드웨어 실측 성능 데이터가 아직 등록되지 않아 비교 불가 상태입니다. (CPU·GPU 명칭만으로 임의 점수를 생성하지 않습니다.)
              </td>
            </tr>
          </tbody>
          <tbody><tr><th scope="row">사양 출처</th>
            <td v-for="{ model, sku } in result.items" :key="sku.sku_id">
              <a v-if="safeLink(model.source?.url)" :href="safeLink(model.source.url)" target="_blank" rel="noopener noreferrer">모델 사양</a>
              <a v-if="safeLink(sku.source?.url) && sku.source.url !== model.source?.url" :href="safeLink(sku.source.url)"
                target="_blank" rel="noopener noreferrer">옵션 사양</a>
              <span v-if="!safeLink(model.source?.url) && !safeLink(sku.source?.url)">정보 없음</span>
            </td>
          </tr></tbody>
        </table>
      </div>

      <section v-if="activeReviewItem" class="compare-review-section" aria-label="비교 기기 실사용 리뷰">
        <div v-if="(result.items || []).length > 1" class="compare-review-tabs" role="tablist" aria-label="리뷰를 볼 비교 기기 선택">
          <button
            v-for="(entry, idx) in result.items"
            :key="entry.sku?.sku_id || entry.model?.model_id || idx"
            type="button"
            role="tab"
            class="compare-review-tab"
            :class="{ active: reviewItemIdx === idx }"
            :aria-selected="reviewItemIdx === idx"
            @click="reviewItemIdx = idx"
          >
            기기 {{ idx + 1 }} · {{ entry.model?.model_name }}
          </button>
        </div>
        <ReviewMediaShelf
          mode="device"
          :category="category"
          :brand="activeReviewItem.model?.brand || activeReviewItem.model?.brand_name || ''"
          :model-name="activeReviewItem.model?.model_name || ''"
        />
      </section>

      <!-- Floating Diff Toggle Button -->
      <div class="detail-compare-float">
        <button
          type="button"
          class="float-diff-btn"
          :aria-pressed="onlyDifferences"
          @click="onlyDifferences = !onlyDifferences"
        >
          <span class="float-check-box" aria-hidden="true">{{ onlyDifferences ? '✓' : '' }}</span>
          <span>차이 있는 항목만 보기</span>
          <span class="float-diff-badge">{{ onlyDifferences ? 'ON' : 'OFF' }}</span>
        </button>
      </div>
    </template>
    <p v-else-if="!loading && models.length" role="status">서로 다른 옵션 2개를 선택하면 사양을 비교할 수 있어요.</p>

    <v-dialog v-model="specHelpOpen" max-width="640">
      <v-card class="picker-card" :data-home-theme="themeStore.current">
        <div class="spec-guide-head">
          <h2>{{ label || '제품' }} 핵심 스펙 쉽게 보기</h2>
          <button type="button" class="spec-guide-close" aria-label="닫기" @click="specHelpOpen = false">✕</button>
        </div>
        <v-card-text style="padding-top: 0">
          <p class="spec-guide-intro">
            비교표에 나오는 {{ label || '제품' }} 핵심 사양을 어려운 용어 없이 쉽게 정리했습니다.
          </p>
          <div class="spec-guide-grid">
            <div v-for="item in specGuideItems" :key="item.name" class="spec-guide-item">
              <strong>{{ item.name }}</strong>
              <p>{{ item.desc }}</p>
            </div>
          </div>
          <div class="spec-guide-foot">
            <button type="button" class="spec-guide-ok" @click="specHelpOpen = false">닫기</button>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MallLookupBar from './common/MallLookupBar.vue'
import PriceTrendChart from './common/PriceTrendChart.vue'
import { useHomeTheme } from '../composables/useHomeTheme.js'
import { skuDimensions, skuValue, chooseSku, priceStatusLabel } from '../utils/catalogComparison'
import { getColorSwatchHex } from '../utils/colorSwatch'
import {
  verdictTone,
  verdictText as sharedVerdictText,
  normalizePersonalFieldKey,
  isPersonalKeyFieldFor,
  personalFieldReasonFor,
  isPersonalWinnerFor,
  personalWinHighlightsFor
} from '../utils/comparePersonalizationHelpers'
import { memberMessage } from '../composables/useMemberApi'
import { DANAWA_REFERENCE_LABEL, formatPriceCheckedAt, formatPriceYearMonth, getDanawaProductUrl } from '../utils/priceDisplay'
import ReviewMediaShelf from './common/ReviewMediaShelf.vue'

const BRAND_KR_MAP = {
  samsung: '삼성',
  apple: '애플',
  sony: '소니',
  lenovo: '레노버',
  sennheiser: '젠하이저',
  bose: '보스',
  'harman kardon': '하만카돈'
}
function displayBrand(brand) {
  const key = String(brand || '').trim().toLowerCase()
  return BRAND_KR_MAP[key] || brand || ''
}
function brandSlug(brand) {
  return String(brand || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'default'
}

const SPEC_GUIDE_BY_CATEGORY = {
  tablet: [
    { name: '칩셋 (AP · 두뇌)', desc: '앱 실행, 필기 반응 속도, 영상 편집 및 게임 성능을 좌우하는 태블릿의 핵심 프로세서입니다.' },
    { name: '디스플레이 · 주사율', desc: '화면 크기(인치)와 초당 화면 전환 횟수(Hz)입니다. 120Hz는 필기와 스크롤이 훨씬 매끄럽습니다.' },
    { name: 'RAM (메모리)', desc: '여러 창을 띄우는 화면 분할 작업이나 대용량 PDF·드로잉 앱을 동시에 돌릴 때 여유로움을 결정합니다.' },
    { name: '저장용량 (GB)', desc: '강의 자료, PDF, 사진, 영상을 저장하는 공간입니다. 장기 사용 시 256GB 이상이 넉넉합니다.' },
    { name: '전용 펜 지원', desc: '애플 펜슬·S펜 등 필기와 드로잉에 필수인 스타일러스 펜 지원 여부를 나타냅니다.' },
    { name: '배터리 · 무게', desc: 'mAh가 클수록 오래 가며, 500g 이하는 한 손으로 들거나 매일 가방에 넣고 다니기에 부담이 적습니다.' }
  ],
  laptop: [
    { name: 'CPU (프로세서)', desc: '문서 작업, 코딩, 영상 인코딩 등 전체 연산 속도를 담당하는 노트북의 두뇌입니다.' },
    { name: 'GPU (그래픽카드)', desc: '게임, 3D 작업, 영상 편집·AI 연산 성능을 결정합니다. 내장그래픽은 사무·학습용에 적합합니다.' },
    { name: 'RAM (메모리)', desc: '브라우저 탭, 개발 툴, 편집 프로그램을 동시에 여러 개 띄워도 느려지지 않게 하는 작업 공간입니다.' },
    { name: '저장장치 (SSD · GB)', desc: '프로그램과 파일을 저장하는 공간입니다. 512GB가 기본, 게임·영상 작업용은 1TB 이상이 편합니다.' },
    { name: '배터리 용량 (Wh)', desc: '숫자(Wh)가 클수록 충전기 없이 오래 씁니다. 70Wh 이상이면 외출 시 하루 작업에 유리합니다.' },
    { name: '무게 · 디스플레이', desc: '휴대 위주라면 1.3kg 이하가 편하고, 화면 크기는 14인치(휴대) vs 16인치(작업 공간)로 나뉩니다.' }
  ],
  smartwatch: [
    { name: '호환 OS', desc: '아이폰(iOS) 전용인지 갤럭시·안드로이드 전용인지 확인하는 항목입니다. 보유 스마트폰과 꼭 맞춰야 합니다.' },
    { name: '디스플레이 · 케이스 크기', desc: '화면 크기와 손목 착용감(40~46mm 등)을 결정합니다. 손목이 얇으면 작은 mm가 편합니다.' },
    { name: 'GPS (단독 경로 측정)', desc: '스마트폰 없이 시계만 차고 러닝·등산을 해도 이동 거리와 경로를 정확히 기록해 줍니다.' },
    { name: '건강 · 운동 센서', desc: '심박수, 혈중 산소, 수면, 체성분, 심전도 등 측정할 수 있는 건강 지표 종류를 뜻합니다.' },
    { name: '방수 등급 (ATM · IP)', desc: '5ATM 이상이면 수영장·샤워 시에도 안심할 수 있고, IP68은 생활 방수·먼지 차단에 강합니다.' },
    { name: '배터리 (mAh)', desc: '숫자가 클수록 충전 주기가 깁니다. 1~2일 충전형과 수 일 이상 가는 장시간 모델로 나뉩니다.' }
  ],
  earbuds: [
    { name: 'ANC (노이즈 캔슬링)', desc: '지하철·카페 등 주변 소음을 줄여 음악이나 인강에 집중할 수 있게 해주는 기능입니다.' },
    { name: '오디오 코덱', desc: '블루투스로 소리를 전달하는 규격입니다. LDAC·SSC 등 고음질 코덱은 지원 기기와 함께 쓸 때 음질이 좋습니다.' },
    { name: '드라이버', desc: '이어폰 안에서 소리를 만드는 스피커 유닛 크기(mm)로, 저음과 해상력 특성에 영향을 줍니다.' },
    { name: '재생 시간 (배터리)', desc: '이어버드 단독 사용 시간과 충전 케이스 포함 총 사용 시간(시간)을 보여줍니다.' },
    { name: '무선 충전', desc: '충전 케이스를 무선 충전 패드에 올려 간편하게 충전할 수 있는지 여부입니다.' },
    { name: '방수 등급 (IPX)', desc: '비 오는 날이나 운동 중 땀으로부터 보호되는 정도입니다. IPX4 이상이면 운동 시 안심입니다.' }
  ],
  speaker: [
    { name: '출력 (W · 와트)', desc: '소리의 최대 크기와 힘입니다. 실내 책상용은 10~30W, 거실·야외 파티용은 40W 이상이 넉넉합니다.' },
    { name: '연결 방식', desc: '블루투스, Wi-Fi, AUX 등 기기와 연결하는 방법입니다. Wi-Fi 지원 시 끊김 없이 고음질 재생이 가능합니다.' },
    { name: '배터리 시간', desc: '충전 없이 야외에서 연속 재생할 수 있는 시간입니다. 휴대용이라면 12시간 이상이 편합니다.' },
    { name: '방수 · 방진 (IP 등급)', desc: '캠핑·욕실·물가에서 쓸 경우 IP67 등급이면 물과 먼지에 강해 안전하게 사용할 수 있습니다.' },
    { name: '무게 · 휴대성', desc: '가방에 걸고 다니는 초경량(500g 미만)과 묵직한 저음 위주의 거치형(2kg 이상)을 구분하는 기준입니다.' }
  ]
}

const props = defineProps({
  api: { type: Object, required: true },
  personalizedApi: { type: Object, default: null },
  isLoggedIn: { type: Boolean, default: false },
  category: { type: String, required: true },
  label: String,
  initialModelId: [String, Number],
  initialSkuId: [String, Number],
  peerModelId: [String, Number],
  peerSkuId: [String, Number],
  thirdModelId: [String, Number],
  thirdSkuId: [String, Number],
  initialVariants: [String, Array]
})

const specHelpOpen = ref(false)
const specGuideItems = computed(() => SPEC_GUIDE_BY_CATEGORY[props.category] || SPEC_GUIDE_BY_CATEGORY.tablet)
const themeStore = useHomeTheme()
const models = ref([])
const loading = ref(true)
const catalogError = ref('')
const count = ref(2)
const onlyDifferences = ref(false)
const emptySlot = () => ({ modelId: null, skuId: null, skus: [], loading: false, error: '', notice: '' })
const slots = ref(Array.from({ length: 3 }, emptySlot))
const visibleSlots = computed(() => slots.value.slice(0, count.value))
const optionRowKeys = {
  laptop: [['cpu'], ['gpu'], ['ram_gb', 'storage_gb', 'storage_type'], ['display'], ['connectivity', 'color']],
  tablet: [['storage_gb', 'ram_gb'], ['connectivity', 'color']],
  smartwatch: [['case_size_mm', 'connectivity'], ['case_material', 'band'], ['color']],
  earbuds: [['connectivity', 'color']],
  speaker: [['connectivity', 'audio_configuration', 'color']]
}
const optionGroupsBySlot = computed(() => visibleSlots.value.map(slot => new Map(
  (selectedSku(slot) ? skuDimensions(props.category, slot.skus) : []).map(group => [group.key, group])
)))
const optionRows = computed(() => (optionRowKeys[props.category] || [])
  .map(row => row.filter(key => optionGroupsBySlot.value.some(groups => groups.has(key))))
  .filter(row => row.length))
const optionGridStyle = computed(() => ({
  '--option-desktop-rows': optionRows.value.length,
  '--option-mobile-rows': optionRows.value.flat().length
}))
const columnStyle = computed(() => ({ '--columns': count.value, '--tablet-gap': count.value === 3 ? '16px' : '32px', '--tablet-row-gap': count.value === 3 ? '16px' : '42px' }))
const pickerOpen = ref(false)
const pickerSlot = ref(0)
const pickerBrand = ref('전체')
const pickerQuery = ref('')
const brands = computed(() => ['전체', ...new Set(models.value.map(model => model.brand))])
const filteredModels = computed(() => {
  const query = pickerQuery.value.trim().toLowerCase()
  return models.value.filter(model => (pickerBrand.value === '전체' || pickerBrand.value === model.brand) &&
    [model.brand, model.model_name, model.model_number].some(value => value?.toLowerCase().includes(query)))
})
const detailsOpen = ref(false)
const failedImages = ref(new Set())
const deviceIcons = { tablet: 'mdi-tablet', laptop: 'mdi-laptop', smartwatch: 'mdi-watch-variant',
  earbuds: 'mdi-headphones', speaker: 'mdi-speaker' }
const result = ref(null)
const reviewItemIdx = ref(0)
const activeReviewItem = computed(() => {
  const list = result.value?.items || []
  return list[reviewItemIdx.value] || list[0] || null
})
watch(() => result.value?.items, (list) => {
  if (!Array.isArray(list) || reviewItemIdx.value >= list.length) reviewItemIdx.value = 0
})
const comparisonError = ref('')
const comparing = ref(false)
const requests = new AbortController()
const skuRequests = []
let comparisonRequest

const personalizedActive = ref(false)
const personalizedInsights = ref(null)
const personalizedReport = ref(null)
const personalizedLoading = ref(false)
const personalizedNotice = ref('')
const personalizedCache = new Map()
let personalizedRequest = null

function isPersonalKeyField(field) {
  return isPersonalKeyFieldFor(personalizedActive.value, personalizedInsights.value, field.key)
}

function personalFieldReason(field) {
  return personalFieldReasonFor(personalizedActive.value, personalizedInsights.value, field.key)
}

function isPersonalWinnerIndex(field, index) {
  const item = result.value?.items?.[index]
  return isPersonalWinnerFor(personalizedActive.value, personalizedInsights.value, field.key, item?.sku?.sku_id)
}

function isPreferredSlot(slot) {
  if (!personalizedActive.value || !personalizedInsights.value?.preferred_item_id) return false
  const skuId = selectedSku(slot)?.sku_id
  return Boolean(skuId && String(skuId) === String(personalizedInsights.value.preferred_item_id))
}

function personalWinHighlights(slot) {
  return personalWinHighlightsFor(personalizedActive.value, personalizedInsights.value, selectedSku(slot)?.sku_id, fieldLabels)
}

function coreFieldCandidateKeys(field) {
  const keys = [field.key, normalizePersonalFieldKey(field.key)]
  if (field.key === 'display') keys.push('screen_inches', 'refresh_hz')
  if (field.key === 'battery') keys.push('battery_wh', 'battery_mah', 'battery_hours')
  if (Array.isArray(field.valueKeys)) {
    for (const vk of field.valueKeys) {
      if (vk) keys.push(vk, normalizePersonalFieldKey(vk))
    }
  }
  return [...new Set(keys)]
}

function isCoreFieldPersonalKey(field) {
  if (!personalizedActive.value || !personalizedInsights.value) return false
  const important = Array.isArray(personalizedInsights.value.important_fields)
    ? personalizedInsights.value.important_fields
    : []
  const recs = personalizedInsights.value.field_recommendations || {}
  return coreFieldCandidateKeys(field).some(k => important.includes(k) || Boolean(recs[k]))
}

function isCoreFieldPersonalWinner(field, index) {
  if (!personalizedActive.value || !personalizedInsights.value?.field_recommendations) return false
  const item = result.value?.items?.[index]
  if (!item?.sku?.sku_id) return false
  const idStr = String(item.sku.sku_id)
  const recs = personalizedInsights.value.field_recommendations
  return coreFieldCandidateKeys(field).some(k => Array.isArray(recs[k]?.winner_ids) && recs[k].winner_ids.includes(idStr))
}

async function loadPersonalization() {
  if (!personalizedActive.value || !props.personalizedApi) return
  if (selections.value.length < 2) return
  const cacheKey = `${props.category}:${selectionKey.value}`
  if (personalizedCache.has(cacheKey)) {
    const cached = personalizedCache.get(cacheKey)
    personalizedInsights.value = cached.insights
    personalizedReport.value = cached.report
    return
  }
  personalizedRequest?.abort()
  const current = new AbortController()
  personalizedRequest = current
  personalizedLoading.value = true
  personalizedNotice.value = ''
  try {
    const items = visibleSlots.value
      .filter(s => s.modelId && s.skuId)
      .map(s => ({ model_id: s.modelId, sku_id: s.skuId }))
    const body = { category: props.category, items }
    const [insRes, repRes] = await Promise.all([
      props.personalizedApi.insights(body, current.signal),
      props.personalizedApi.report(body, current.signal)
    ])
    if (current.signal.aborted) return
    personalizedInsights.value = insRes?.data || null
    personalizedReport.value = repRes?.data || null
    personalizedCache.set(cacheKey, {
      insights: personalizedInsights.value,
      report: personalizedReport.value
    })
  } catch (err) {
    if (!current.signal.aborted) {
      personalizedActive.value = false
      personalizedNotice.value = memberMessage(err) || '개인화 비교 정보를 불러오지 못했어요.'
    }
  } finally {
    if (!current.signal.aborted) personalizedLoading.value = false
  }
}

function togglePersonalization() {
  personalizedNotice.value = ''
  if (personalizedActive.value) {
    personalizedActive.value = false
    return
  }
  if (!props.isLoggedIn) {
    personalizedNotice.value = '내 성향·보유 기기 맞춤 비교는 로그인 후 이용할 수 있어요.'
    return
  }
  if (selections.value.length < 2) {
    personalizedNotice.value = '비교할 기기 2개 이상을 먼저 선택해 주세요.'
    return
  }
  personalizedActive.value = true
  detailsOpen.value = true
  loadPersonalization()
}

const fieldLabels = {
  battery: '배터리', color: '색상', case_material: '케이스 재질', band: '밴드', released_on: '출시일',
  release_month: '출시월', manufacturer_part_number: '옵션 모델번호', chipset: '칩셋', cpu: 'CPU', gpu: 'GPU', os: '운영체제', compatible_os: '호환 운영체제',
  storage_gb: '저장 용량', ram_gb: 'RAM', display: '디스플레이', screen_inches: '화면 크기', refresh_hz: '주사율',
  pen_supported: '펜 지원', keyboard_supported: '키보드 지원', connectivity: '연결 방식',
  battery_mah: '배터리 용량', battery_wh: '배터리 에너지', battery_hours: '재생 시간', battery_condition: '재생 조건',
  weight_g: '무게', reference_price: '참고 가격', storage_type: '저장 장치', ports: '포트',
  gps: 'GPS', sensors: '센서', case_size_mm: '케이스 크기', water_resistance: '방수·방진',
  anc: '액티브 노이즈 캔슬링', driver: '드라이버', codecs: '코덱', latency_ms: '지연 시간',
  wireless_charging: '무선 충전', bluetooth_version: 'Bluetooth 버전', power_w: '출력',
  audio_configuration: '오디오 구성', audio_formats: '오디오 포맷', power_supply: '전원 방식', dimensions_mm: '기기 크기'
}
const units = { storage_gb: 'GB', ram_gb: 'GB', screen_inches: '인치', refresh_hz: 'Hz',
  battery_mah: 'mAh', battery_wh: 'Wh', battery_hours: '시간', weight_g: 'g', case_size_mm: 'mm',
  latency_ms: 'ms', power_w: 'W', dimensions_mm: 'mm' }
const connections = { wifi: 'Wi-Fi', cellular: '셀룰러', bluetooth: 'Bluetooth', wired: '유선',
  gps: 'GPS', wireless_dongle: '무선 동글', multi: '다중 연결' }

function displayValue(key, value) {
  if (value == null) return '정보 없음'
  if (typeof value === 'boolean') return value ? '지원' : '미지원'
  if (key === 'connectivity') return connections[value] || value
  const formatted = Array.isArray(value) ? value.join(key === 'dimensions_mm' ? ' × ' : ', ') : value
  return units[key] ? formatted + ' ' + units[key] : formatted
}

const preloadedCatalogUrls = new Set()
const safeLink = url => getDanawaProductUrl({ danawa_product_url: url })
const danawaUrlForSlot = slot => {
  const url = safeLink(selectedSku(slot)?.reference_price?.product_url)
  return url && url.includes('danawa.com') ? url : null
}
const modelFor = slot => models.value.find(model => model.model_id === slot.modelId)
const selectedSku = slot => slot.skus.find(sku => sku.sku_id === slot.skuId)

function slotDetailRoute(slot) {
  if (!slot?.modelId || !/^[1-9][0-9]{0,18}$/.test(String(slot.modelId))) return null
  const cat = props.category === 'notebook' ? 'laptop' : props.category
  if (!['smartphone', 'tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'].includes(cat)) return null
  const sku = selectedSku(slot)
  return {
    path: `/products/${cat}/${slot.modelId}`,
    query: sku?.sku_id && /^[1-9][0-9]{0,18}$/.test(String(sku.sku_id)) ? { sku: String(sku.sku_id) } : {}
  }
}

function imageUrl(slot, index) {
  const raw = selectedSku(slot)?.variant_image_url || selectedSku(slot)?.image_url || modelFor(slot)?.image_url
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  const url = trimmed.startsWith('/images/') && !trimmed.includes('..') ? trimmed : safeLink(trimmed)
  return url && !failedImages.value.has(index + ':' + url) ? url : null
}

function openPicker(index) {
  pickerSlot.value = index
  pickerBrand.value = '전체'
  pickerQuery.value = ''
  pickerOpen.value = true
}

function pickModel(model) {
  pickerOpen.value = false
  selectModel(pickerSlot.value, model.model_id)
}

function optionSku(slot, index, key, value) {
  return chooseSku(slot.skus, skuDimensions(props.category, slot.skus), selectedSku(slot), key, value,
    sku => usedInOtherSlot(slot.modelId, sku.sku_id, index))
}

function changeOption(slot, index, key, value) {
  const option = optionSku(slot, index, key, value)
  if (!option) return
  slot.skuId = option.sku.sku_id
  slot.notice = option.changed.map(field => fieldLabels[field] + ' ' + displayValue(field, skuValue(option.sku, field))).join(' · ')
  if (slot.notice) slot.notice = '가능한 구성으로 함께 변경됨 · ' + slot.notice
}

function priceAmount(price) {
  if (!/^\d+$/.test(price.amount_minor)) return '가격 정보 없음'
  if (price.currency === 'KRW') return BigInt(price.amount_minor).toLocaleString('ko-KR') + '원'
  return '가격 정보 없음' // This page requests the API's default KRW observations.
}

function usedInOtherSlot(modelId, skuId, index) {
  return visibleSlots.value.some((slot, pos) => pos !== index && slot.modelId === modelId && slot.skuId === skuId)
}

function setCount(number) {
  if (number === 2) {
    skuRequests[2]?.abort()
    slots.value[2] = emptySlot()
  }
  count.value = number
}

async function applyInitialSelections() {
  if (!models.value.length) return
  if (props.initialModelId && models.value.some(m => String(m.model_id) === String(props.initialModelId))) {
    const hasThird =
      props.thirdModelId && models.value.some(m => String(m.model_id) === String(props.thirdModelId))
    count.value = hasThird ? 3 : 2
    await selectModel(0, props.initialModelId, props.initialSkuId)
    if (props.peerModelId && models.value.some(m => String(m.model_id) === String(props.peerModelId))) {
      await selectModel(1, props.peerModelId, props.peerSkuId)
    } else {
      const other = models.value.find(m => String(m.model_id) !== String(props.initialModelId))
      if (other) await selectModel(1, other.model_id)
    }
    if (hasThird) {
      await selectModel(2, props.thirdModelId, props.thirdSkuId)
    }
  } else if (models.value.length >= 2) {
    await selectModel(0, models.value[0].model_id)
    await selectModel(1, models.value[1].model_id)
  }
}

async function loadModels() {
  loading.value = true
  catalogError.value = ''
  try {
    models.value = await props.api.models(props.category, requests.signal)
    if (!requests.signal.aborted && models.value.length) {
      await applyInitialSelections()
    }
  }
  catch (error) { if (!requests.signal.aborted) catalogError.value = memberMessage(error) }
  finally { loading.value = false }
}

async function selectModel(index, modelId, targetSkuId = null) {
  skuRequests[index]?.abort()
  slots.value[index] = { ...emptySlot(), modelId }
  if (!modelId) return
  const current = new AbortController()
  skuRequests[index] = current
  const slot = slots.value[index]
  slot.loading = true
  try {
    const options = await props.api.skus(props.category, modelId, current.signal)
    if (current.signal.aborted) return
    slot.skus = options
    if (typeof Image !== 'undefined') {
      for (const s of options) {
        const u = s.variant_image_url || s.image_url
        if (u && u.startsWith('/images/') && !preloadedCatalogUrls.has(u)) {
          preloadedCatalogUrls.add(u)
          const img = new Image()
          img.src = u
        }
      }
    }
    if (targetSkuId && options.some(s => String(s.sku_id) === String(targetSkuId))) {
      slot.skuId = options.find(s => String(s.sku_id) === String(targetSkuId)).sku_id
    } else {
      slot.skuId = options.find(sku => !usedInOtherSlot(modelId, sku.sku_id, index))?.sku_id ?? options[0]?.sku_id ?? null
    }
  } catch (error) {
    if (!current.signal.aborted) slot.error = memberMessage(error)
  } finally {
    if (!current.signal.aborted) slot.loading = false
  }
}

const selections = computed(() => visibleSlots.value.flatMap(slot => slot.modelId && slot.skuId ? [slot.modelId + ':' + slot.skuId] : []))
const selectionKey = computed(() => selections.value.join(','))
const coreKeys = {
  tablet: ['display', 'chipset', 'ram_gb', 'storage_gb', 'battery', 'pen_supported', 'weight_g'],
  laptop: ['display', 'cpu', 'gpu', 'ram_gb', 'storage_gb', 'battery_wh', 'weight_g'],
  smartwatch: ['display', 'compatible_os', 'gps', 'sensors', 'battery_mah', 'water_resistance'],
  earbuds: ['anc', 'driver', 'codecs', 'battery_hours', 'wireless_charging', 'water_resistance'],
  speaker: ['power_w', 'connectivity', 'battery_hours', 'water_resistance', 'weight_g']
}
const extraKeys = ['color', 'case_material', 'band', 'released_on', 'release_month', 'manufacturer_part_number']
const extraFields = computed(() => extraKeys.map(key => ({
  key,
  values: (result.value?.items || []).map(({ model, sku }) => skuValue(sku, key) ??
    model[key] ?? model.specifications?.[key] ?? null)
})).filter(field => field.values.some(value => value !== null)))

function specIcon(key) {
  if (key.startsWith('battery')) return 'mdi-battery'
  if (['display', 'screen_inches'].includes(key)) return 'mdi-monitor'
  if (['cpu', 'gpu', 'chipset', 'ram_gb'].includes(key)) return 'mdi-memory'
  if (key === 'storage_gb') return 'mdi-harddisk'
  if (key === 'water_resistance') return 'mdi-water-outline'
  if (key === 'weight_g') return 'mdi-scale'
  if (key === 'gps') return 'mdi-map-marker-outline'
  if (key === 'power_w' || key === 'power_supply') return 'mdi-lightning-bolt-outline'
  return deviceIcons[props.category]
}

function formatField(field, value, index) {
  if (field.key !== 'reference_price') return displayValue(field.key, value)
  return value ? priceAmount(value) : priceStatusLabel(result.value.items[index].sku.price_status)
}

function isHigher(field, index) {
  return field.higher_sku_ids?.includes(result.value.items[index].sku.sku_id)
}

const performanceComparisons = computed(() => Array.isArray(result.value?.performance_comparisons) ? result.value.performance_comparisons : [])

const metricLabels = {
  cpu: 'CPU 종합',
  cpu_single: 'CPU 싱글코어',
  cpu_multi: 'CPU 멀티코어',
  gpu: 'GPU 그래픽',
  sustained: '지속 성능',
  battery_runtime: '실측 배터리 시간',
  anc_attenuation: 'ANC 소음 감쇄',
  camera_photo: '카메라 사진 실측',
  camera_video: '카메라 영상 실측'
}

function metricLabel(metric) {
  return metricLabels[metric] || metric
}

function verdictText(verdict) {
  return sharedVerdictText(verdict, '비교 불가')
}

function isPerfLeader(perf, index) {
  return Array.isArray(perf?.verdict?.leader_indices) && perf.verdict.leader_indices.includes(index)
}

function formatPerfValue(val, unit) {
  if (val == null || !Number.isFinite(Number(val))) return '측정값 없음'
  const num = Number(val)
  const unitLabel = { score: '점', fps: 'FPS', minutes: '분', db: 'dB' }[unit] || unit
  return `${num.toLocaleString('ko-KR')} ${unitLabel}`
}

const resultColumns = computed(() => visibleSlots.value.map(slot =>
  result.value?.items.findIndex(({ model, sku }) => model.model_id === slot.modelId && sku.sku_id === slot.skuId) ?? -1))

function formatCoreValue(field, index) {
  return displayValue(field.valueKeys?.[index] ?? field.key, field.values[index])
}

const displayedFields = computed(() => [...(result.value?.fields || []), ...extraFields.value].filter(field => {
  if (!onlyDifferences.value) return true
  const values = field.key === 'reference_price'
    ? field.values.map((price, index) => price ? [price.currency, price.amount_minor] : result.value.items[index].sku.price_status ?? null)
    : field.values
  return new Set(values.map(value => JSON.stringify(value))).size > 1
}))

const coreFields = computed(() => {
  const fields = new Map(result.value?.fields.map(field => [field.key, field]))
  function combined(key, alternatives) {
    const valueKeys = (result.value?.items || []).map((_, index) =>
      alternatives.find(option => fields.get(option)?.values[index] != null))
    return { key, valueKeys, values: valueKeys.map((option, index) => fields.get(option)?.values[index] ?? null) }
  }
  fields.set('display', combined('display', ['screen_inches', 'display']))
  fields.set('battery', combined('battery', ['battery_wh', 'battery_mah']))
  return coreKeys[props.category].map(key => fields.get(key)).filter(field => field &&
    field.values.some(value => value != null) && (!onlyDifferences.value ||
      new Set(field.values.map((value, i) => JSON.stringify([field.valueKeys?.[i], value]))).size > 1))
})
const detailGroups = computed(() => {
  const groups = [
    ['구성 및 모델 정보', ['connectivity', 'cpu', 'gpu', 'chipset', 'ram_gb', 'storage_gb', 'storage_type',
      'case_size_mm', 'color', 'case_material', 'band', 'os', 'compatible_os', ...extraKeys.slice(3)]],
    ['배터리 및 휴대성', ['battery_mah', 'battery_wh', 'battery_hours', 'battery_condition', 'power_supply',
      'weight_g', 'dimensions_mm', 'wireless_charging']],
    ['가격', ['reference_price']]
  ]
  const assigned = new Set(groups.flatMap(([, keys]) => keys))
  groups.splice(1, 0, ['디스플레이 및 기능', displayedFields.value.map(field => field.key).filter(key => !assigned.has(key))])
  return groups.map(([label, keys]) => ({ label, fields: displayedFields.value.filter(field => keys.includes(field.key)) }))
    .filter(group => group.fields.length)
})

async function refresh() {
  comparisonRequest?.abort()
  result.value = null
  comparing.value = false
  comparisonError.value = ''
  if (selections.value.length < 2) return
  if (new Set(selections.value).size !== selections.value.length) {
    comparisonError.value = '같은 모델의 서로 다른 옵션을 선택해 주세요.'
    return
  }
  const current = new AbortController()
  comparisonRequest = current
  comparing.value = true
  try {
    const response = await props.api.compare(props.category, selections.value, current.signal)
    if (!current.signal.aborted) result.value = response.data
  } catch (error) {
    if (!current.signal.aborted) comparisonError.value = memberMessage(error)
  } finally {
    if (!current.signal.aborted) comparing.value = false
  }
}

watch(selectionKey, () => {
  refresh()
  if (personalizedActive.value) {
    loadPersonalization()
  }
})
watch(
  () => [props.initialModelId, props.initialSkuId, props.peerModelId, props.peerSkuId, props.thirdModelId, props.thirdSkuId],
  () => {
    if (models.value.length && props.initialModelId) {
      applyInitialSelections()
    }
  }
)
onMounted(loadModels)
onBeforeUnmount(() => {
  requests.abort()
  skuRequests.forEach(request => request.abort())
  comparisonRequest?.abort()
  personalizedRequest?.abort()
})
</script>

<style scoped>
.catalog-comparison { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; color: var(--text, #111); }
.col-utility { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.compare-toolbar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 22px;
  border-radius: 16px;
  background: var(--card, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
  margin-bottom: 4px;
}
.toolbar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 18px;
}
.toolbar-left { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; }
.toolbar-left span { font-size: 16px; font-weight: 750; color: var(--text, #111111); }
.compare-toolbar .toolbar-left small { font-size: 12.5px; color: var(--mute, #71717a); }
.toolbar-pickers { padding-top: 14px; border-top: 1px solid var(--line, #e5e5e7); }
.quick-pickers { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 12px 16px; }
.quick-field { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 650; color: var(--text2, #52525b); }
.quick-label { white-space: nowrap; }
.quick-select {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  font-size: 14px;
  font-weight: 600;
  font-family: inherit;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 10px;
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  min-width: 210px;
  max-width: 270px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.quick-select:hover { border-color: var(--acc, #111111); }
.quick-select-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.quick-select-caret { font-size: 11px; color: var(--mute, #71717a); flex-shrink: 0; }
.quick-select[data-brand="samsung"] { border-left: 4px solid #2563eb; }
.quick-select[data-brand="apple"] { border-left: 4px solid #18181b; }
.quick-select[data-brand="lg"] { border-left: 4px solid #a50034; }
.quick-select[data-brand="sony"] { border-left: 4px solid #4338ca; }
.quick-select[data-brand="lenovo"] { border-left: 4px solid #e2231a; }
.quick-select[data-brand="asus"] { border-left: 4px solid #0d9488; }
.quick-select[data-brand="jbl"] { border-left: 4px solid #ff5a00; }
.quick-select[data-brand="bose"] { border-left: 4px solid #6d28d9; }
.quick-select[data-brand="sennheiser"] { border-left: 4px solid #0284c7; }
.quick-select[data-brand="harman-kardon"] { border-left: 4px solid #047857; }
.quick-select[data-brand="hp"] { border-left: 4px solid #0096d6; }
.quick-select[data-brand="dell"] { border-left: 4px solid #007db8; }
.quick-select[data-brand="acer"] { border-left: 4px solid #65a30d; }
.quick-select[data-brand="msi"] { border-left: 4px solid #dc2626; }
.quick-vs { font-size: 13px; font-weight: 800; color: var(--mute, #71717a); }
.toolbar-right { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; max-width: 100%; }
.diff-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 600; color: var(--text, #111111); cursor: pointer; user-select: none; white-space: nowrap; flex-shrink: 0; }
.diff-toggle input { width: 16px; height: 16px; accent-color: var(--acc3, var(--acc, #111111)); cursor: pointer; }
.count-buttons { display: flex; gap: 6px; }
small, .muted { color: var(--mute, #65656b); font-size: .8rem; font-weight: 400; }
.sticky-compare-bar {
  position: sticky;
  top: 64px;
  z-index: 14;
  background: var(--header-bg, rgba(255, 255, 255, 0.94));
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--divider, var(--line, #e5e5e7));
  padding: 12px 0;
  margin-bottom: 28px;
}
.sticky-cols { display: grid; gap: 32px; }
.sticky-cols.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sticky-cols.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.sticky-col-item { display: flex; align-items: center; justify-content: center; gap: 10px; min-width: 0; }
.sticky-model-name {
  font-size: 14px;
  font-weight: 700;
  color: var(--text, #111111);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sticky-empty-label { font-size: 13px; color: var(--mute, #71717a); }
.sticky-change-link {
  background: transparent;
  border: 1px solid var(--line2, #d4d4d8);
  border-radius: 9999px;
  padding: 2px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text2, #3f3f46);
  cursor: pointer;
  flex-shrink: 0;
}
.sticky-change-link:hover { border-color: var(--acc, #111111); color: var(--text, #111111); }
.device-grid { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); column-gap: 32px; }
.device-column { min-width: 0; text-align: center; overflow-wrap: anywhere; transition: background-color 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease; }
.device-column.is-personal-mode {
  border-radius: 20px;
  padding: 16px 14px 18px;
  border: 1.5px solid var(--line2, #d4d4d8);
  background: var(--card, transparent);
}
.device-column.is-personal-preferred {
  border: 2px solid #10b981;
  background: rgba(16, 185, 129, 0.08);
  box-shadow: 0 10px 26px -14px rgba(16, 185, 129, 0.45);
}
.hero-personal-strip {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
}
.hero-personal-rank-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 12px;
  border-radius: 9999px;
  background: #059669;
  color: #ffffff;
  font-size: 12px;
  font-weight: 750;
}
.hero-personal-alt-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 9999px;
  background: var(--fill2, #f1f5f9);
  color: var(--text2, #475569);
  border: 1px solid var(--line2, #cbd5e1);
  font-size: 11.5px;
  font-weight: 700;
}
.hero-personal-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 5px;
}
.hero-personal-chip {
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 700;
  background: var(--fill2, #f1f5f9);
  color: var(--text2, #475569);
}
.hero-personal-chip.is-preferred {
  background: rgba(16, 185, 129, 0.16);
  color: var(--sem-ok-ink, #047857);
}
.col-utility { min-height: 36px; font-size: .82rem; color: var(--text2, #65656b); }
.col-utility button { text-decoration: underline; }
.pedestal { height: 240px; padding: 18px 20px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 6px; color: #475569; background: radial-gradient(circle at 50% 42%, #ffffff 0%, #f1f5f9 100%); border: 1px solid var(--line, #e5e5e7); border-radius: 18px; margin-bottom: 22px; }
.pedestal img { max-width: 90%; max-height: 92%; object-fit: contain; }
.device-column h3 { font-size: clamp(1rem, 2.2vw, 1.65rem); line-height: 1.2; color: var(--text, #111111); }
.hero-row { --option-tracks: var(--option-desktop-rows); }
.device-column {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: subgrid;
  grid-row: 1 / span calc(8 + var(--option-tracks));
  align-items: start;
}
.device-column > .col-utility { grid-row: 1; }
.device-column > .hero-personal-strip { grid-row: 2; }
.device-column > .pedestal { grid-row: 3; }
.device-column > h3 { grid-row: 4; }
.device-column > .muted { grid-row: 5; }
.option-panel {
  display: grid;
  grid-template-rows: subgrid;
  grid-row: 6 / span var(--option-tracks);
  row-gap: 8px;
  margin: 12px 0;
}
.option-row {
  display: grid;
  grid-template-columns: repeat(var(--option-cells), minmax(0, 1fr));
  align-items: start;
  gap: 8px 12px;
}
.option-row--speaker {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr);
}
.option-field--audio :is(.option-value-chip, .option-chips button) > span:last-child {
  word-break: keep-all;
}
.option-field {
  min-inline-size: 0;
  display: grid;
  gap: 5px;
  overflow-wrap: anywhere;
  font-size: 13.5px;
  color: var(--text, #111111);
}
.option-field > span { color: var(--mute, #65656b); }
.option-notice { grid-row: calc(6 + var(--option-tracks)); }
.device-column > .hero-price { grid-row: calc(7 + var(--option-tracks)); }
.device-column > :is(.device-select, p[role]) { grid-row: calc(8 + var(--option-tracks)); }
.device-column > .device-select { justify-self: center; }
@media (max-width: 600px) {
  .hero-row { --option-tracks: var(--option-mobile-rows); }
  .option-row {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: subgrid;
    grid-row: span var(--option-cells);
  }
}
.option-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.option-chips button,
.option-value-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; overflow-wrap: anywhere; border: 1px solid var(--line2, #d4d4d8); background: var(--card-inner, #ffffff); color: var(--text2, #3f3f46); border-radius: 9999px; padding: 5px 11px; font-size: 12.5px; }
.option-chips button { cursor: pointer; }
.option-value-chip { justify-self: center; font-weight: 650; }
.option-chips button > span:last-child,
.option-value-chip > span:last-child { min-inline-size: 0; text-align: center; white-space: normal; }
.color-swatch-dot { width: 10px; height: 10px; border-radius: 9999px; flex-shrink: 0; border: 1px solid rgba(148, 163, 184, 0.4); }
.option-chips button[aria-pressed="true"] { background: var(--acc, #111111); color: #ffffff; border-color: var(--acc, #111111); font-weight: 700; }
.option-chips button:disabled { opacity: .45; }
.device-select { border-radius: 999px; border: 1px solid var(--line2, currentColor); color: var(--text, #111111); padding: 7px 14px; margin: 8px 0; background: transparent; cursor: pointer; }
.hero-price { display: grid; gap: 3px; margin: 14px 0; justify-items: center; color: var(--text, #111111); }
.hero-price strong { font-size: clamp(.9rem, 1.7vw, 1.25rem); color: var(--text, #111111); }
.seller-price-mini { font-size: 10.5px; color: var(--mute, #71717a); line-height: 1.4; }
a { color: inherit; text-decoration: underline; font-size: .83rem; }
.apple-section-divider {
  border-top: 1px solid var(--line, #e5e5e7);
  margin: 24px 0 16px;
}

/* 3. Pure Vertical Visual Specs Grid (No borders, no left label col, no badges) */
.visual-specs-area {
  margin-bottom: 28px;
}

.no-diff-notice {
  padding: 40px 24px;
  text-align: center;
  color: var(--text2, #52525b);
  font-size: 14px;
}

.specs-matrix {
  row-gap: 42px;
}

.visual-spec-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 4px 12px;
  border-radius: 14px;
  transition: background-color 0.18s ease, border-color 0.18s ease;
}

.visual-spec-block.is-personal-key-row {
  padding: 16px 14px;
  border: 1px solid var(--line2, #e5e5e7);
  background: var(--card, transparent);
}

.visual-spec-block.is-personal-win-box {
  padding: 16px 14px;
  background: rgba(16, 185, 129, 0.13);
  border: 1.5px solid rgba(16, 185, 129, 0.52);
  border-left: 4px solid #10b981;
}

.visual-personal-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 9999px;
  background: #059669;
  color: #ffffff;
  font-size: 11px;
  font-weight: 750;
  margin-bottom: 8px;
}

.spec-icon-holder {
  color: var(--acc2, #111111);
  margin-bottom: 12px;
}

.spec-headline-val {
  font-size: 21px;
  font-weight: 750;
  letter-spacing: -0.025em;
  line-height: 1.3;
  color: var(--text, #111111);
  margin-bottom: 4px;
  word-break: keep-all;
}

.spec-headline-val.is-unknown {
  font-size: 14.5px;
  font-weight: 500;
  color: var(--mute, #71717a);
}

.spec-sub-caption {
  font-size: 14px;
  line-height: 1.45;
  color: var(--mute, #71717a);
  word-break: keep-all;
}

.cell-empty {
  color: var(--mute, #d4d4d8);
  font-size: 18px;
}

/* 4. Detailed Table Progressive Disclosure Button */
.detailed-toggle-wrap {
  display: flex;
  justify-content: center;
  padding: 12px 0 32px;
}

.detail-accordion-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 13px 28px;
  border-radius: 9999px;
  border: 1px solid var(--acc, #111111);
  background: var(--card, #ffffff);
  color: var(--text, #111111);
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.detail-accordion-btn:hover {
  background: var(--acc, #111111);
  color: #ffffff;
}

.btn-meta {
  font-size: 12px;
  font-weight: 500;
  opacity: 0.72;
}

.btn-arrow {
  font-size: 16px;
  line-height: 1;
}

.spec-headline-val, .spec-sub-caption { overflow-wrap: anywhere; }
.spec-leading { text-decoration: underline; text-decoration-color: #a1a1aa; text-underline-offset: 4px; }
.higher { font-weight: 700; background: var(--fill2, #f2f2f5); }
.compare-objective-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line, #e5e5e7);
  background: var(--fill, #f8fafc);
}
.objective-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 9999px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text, #111111);
  background: var(--card, #ffffff);
  border: 1px solid var(--line2, #d4d4d8);
}
.th-slot-index {
  display: block;
  font-size: 11px;
  font-weight: 700;
  color: var(--mute, #71717a);
  margin-bottom: 2px;
}
.row-label-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.verdict-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.3;
  white-space: nowrap;
}
.verdict-lead {
  color: var(--sem-ok-ink, #0f766e);
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.12));
}
.verdict-tie {
  color: var(--text2, #52525b);
  background: var(--fill2, #f2f2f5);
}
.verdict-muted {
  color: var(--mute, #71717a);
  border: 1px solid var(--line, #e5e5e7);
  background: transparent;
}
.verdict-personal-key {
  color: var(--sem-ok-ink, #047857);
  background: var(--sem-ok-bg, rgba(16, 185, 129, 0.15));
  border: 1px solid rgba(16, 185, 129, 0.45);
}
.personal-higher {
  font-weight: 700;
  background: rgba(16, 185, 129, 0.14);
  box-shadow: inset 4px 0 0 #10b981, inset 0 0 0 1px rgba(16, 185, 129, 0.36);
}
.cell-personal-tag {
  color: #ffffff;
  background: #059669;
  border-color: #059669;
}
.personal-compare-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  border-radius: 9999px;
  padding: 6px 13px;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}
.personal-compare-pill.active {
  background: #059669;
  border-color: #059669;
  color: #ffffff;
}
.personal-summary-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(16, 185, 129, 0.09);
  border: 1px solid rgba(16, 185, 129, 0.34);
  font-size: 13px;
}
.personal-summary-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}
.personal-summary-badge {
  padding: 2px 9px;
  border-radius: 9999px;
  background: #059669;
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 700;
}
.personal-summary-chip {
  padding: 2px 9px;
  border-radius: 9999px;
  background: var(--card, #ffffff);
  border: 1px solid rgba(16, 185, 129, 0.32);
  font-size: 12px;
  font-weight: 600;
}
.personal-owned-tag {
  font-size: 12px;
  color: var(--text2, #52525b);
  font-weight: 600;
}
.personal-off-btn {
  background: transparent;
  border: none;
  font-size: 12px;
  font-weight: 650;
  color: var(--sem-ok-ink, #047857);
  text-decoration: underline;
  cursor: pointer;
}
.personal-login-link {
  font-weight: 700;
  color: var(--sem-ok-ink, #047857);
  text-decoration: underline;
}
.personal-report-card {
  margin-top: 18px;
  padding: 16px 20px;
  border-radius: 14px;
  border: 1.5px solid rgba(16, 185, 129, 0.42);
  border-left: 4px solid #10b981;
  background: var(--card, #ffffff);
}
.personal-report-eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.06em;
  color: var(--sem-ok-ink, #047857);
  margin-bottom: 3px;
}
.personal-report-head h3 {
  margin: 0 0 10px;
  font-size: 16px;
  font-weight: 750;
  line-height: 1.4;
}
.personal-report-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 720px) {
  .personal-report-grid { grid-template-columns: 1fr; }
}
.personal-report-col strong {
  display: block;
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 4px;
}
.personal-report-col ul {
  margin: 0;
  padding-left: 16px;
  font-size: 12.5px;
  line-height: 1.55;
}
.personal-report-col p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
}
.personal-report-more {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--line, #e5e5e7);
  font-size: 12.5px;
}
.personal-report-more summary {
  cursor: pointer;
  font-weight: 650;
  color: var(--sem-ok-ink, #047857);
}
.personal-report-more-body ul {
  margin: 6px 0 0;
  padding-left: 16px;
  line-height: 1.55;
  color: var(--text2, #52525b);
}
.cell-val-wrap {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.cell-lead-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 9999px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--text2, #475569);
  background: var(--fill2, rgba(100, 116, 139, 0.14));
  border: 1px solid var(--line2, rgba(100, 116, 139, 0.25));
}
.perf-method-meta {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: var(--mute, #71717a);
  font-weight: 400;
}
.perf-source-link {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--mute, #71717a);
}
.perf-empty-cell {
  font-size: 12.5px;
  color: var(--mute, #71717a);
  text-align: center;
  padding: 16px 12px;
}
@media (max-width: 800px) {
  .device-grid { column-gap: var(--tablet-gap); }
  .specs-matrix { row-gap: var(--tablet-row-gap); }
  .spec-headline-val { font-size: 17px; }
}
@media (max-width: 560px) {
  .device-grid { column-gap: 12px; }
  .specs-matrix { row-gap: 12px; }
  .spec-headline-val { font-size: 15px; }
}
.comparison-table { min-width: 0; overflow-x: auto; border-radius: 16px; border: 1px solid var(--line, #e5e5e7); background: var(--card, #ffffff); }
table { border-collapse: collapse; width: 100%; }
th, td { padding: 12px; text-align: start; border-bottom: 1px solid var(--line, #e5e5e7); color: var(--text, #111111); }
th[scope="row"] { min-width: 106px; background: var(--card-inner, #fafafa); color: var(--text, #111111); }
td { min-width: 114px; overflow-wrap: anywhere; }
td a, th small { display: block; }
.group-heading, .group-heading th { background: var(--fill2, #f5f5f7); color: var(--text, #111111); }
.picker-list { display: grid; max-height: 52vh; overflow-y: auto; }
.picker-list button.picker-item-row {
  text-align: start;
  padding: 12px;
  border-bottom: 1px solid var(--line, #e5e5e7);
  color: var(--text, #111);
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
}
.picker-list button.picker-item-row:hover { background: var(--fill, #f5f5f7); }
.picker-item-info { display: grid; min-width: 0; }
.item-brand-tag {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 6px;
  flex-shrink: 0;
  background: #52525b;
  color: #ffffff;
}
.tag-samsung { background: #2563eb; color: #ffffff; }
.tag-apple { background: #18181b; color: #ffffff; border: 1px solid rgba(255, 255, 255, 0.18); }
.tag-lg { background: #a50034; color: #ffffff; }
.tag-sony { background: #4338ca; color: #ffffff; }
.tag-lenovo { background: #e2231a; color: #ffffff; }
.tag-asus { background: #0d9488; color: #ffffff; }
.tag-jbl { background: #ff5a00; color: #ffffff; }
.tag-bose { background: #6d28d9; color: #ffffff; }
.tag-sennheiser { background: #0284c7; color: #ffffff; }
.tag-harman-kardon { background: #047857; color: #ffffff; }
.tag-hp { background: #0096d6; color: #ffffff; }
.tag-dell { background: #007db8; color: #ffffff; }
.tag-acer { background: #65a30d; color: #ffffff; }
.tag-msi { background: #dc2626; color: #ffffff; }
@media (max-width: 600px) {
  .toolbar-right { width: 100%; justify-content: space-between; }
  .toolbar-pickers { width: 100%; min-width: 0; }
  .quick-field { width: 100%; min-width: 0; }
  .quick-select { min-width: 0; flex: 1; max-width: 100%; }
  .device-select { padding-inline: 8px; font-size: .8rem; }
  th, td { padding: 8px; }
  .option-chips button, .option-value-chip { padding-inline: 6px; }
  .spec-guide-grid { grid-template-columns: 1fr; }
}
.spec-help-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  border-radius: 9999px;
  padding: 6px 13px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.spec-help-pill:hover { border-color: var(--acc, #0077ff); color: var(--acc, #0077ff); }
.spec-qmark {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(0, 119, 255, 0.14);
  color: var(--acc, #0077ff);
  font-size: 11px;
  font-weight: 800;
}
.spec-guide-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px 12px;
}
.spec-guide-head h2 { margin: 0; font-size: 18px; font-weight: 750; color: var(--text, #111111); }
.spec-guide-close {
  border: 0;
  background: transparent;
  font-size: 18px;
  color: var(--mute, #71717a);
  cursor: pointer;
  padding: 4px 8px;
}
.spec-guide-intro { margin: 0 0 14px; font-size: 13px; color: var(--mute, #71717a); line-height: 1.5; }
.spec-guide-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.spec-guide-item {
  padding: 12px 13px;
  border-radius: 12px;
  background: var(--fill, #f5f5f7);
  border: 1px solid var(--line, #e5e5e7);
}
.spec-guide-item strong { display: block; font-size: 13px; font-weight: 700; color: var(--acc, #0077ff); margin-bottom: 4px; }
.spec-guide-item p { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--text2, #52525b); }
.spec-guide-foot { display: flex; justify-content: flex-end; margin-top: 16px; }
.spec-guide-ok {
  padding: 8px 18px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  border-radius: 9999px;
  cursor: pointer;
  color: var(--text2, #52525b);
}
.pedestal-clickable {
  cursor: pointer;
  text-decoration: none;
  color: inherit;
  transition: transform 0.2s ease;
}
.pedestal-clickable:hover {
  transform: translateY(-2px);
}
.catalog-model-link {
  color: inherit;
  text-decoration: none;
}
.catalog-model-link:hover {
  color: var(--acc, #0077ff);
}
.compare-review-section {
  margin-top: 26px;
}
.compare-review-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.compare-review-tab {
  padding: 7px 14px;
  border-radius: 9999px;
  border: 1px solid var(--line2, #d4d4d8);
  background: var(--card-inner, #ffffff);
  color: var(--text2, #52525b);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
.compare-review-tab.active {
  border-color: var(--acc, #0077ff);
  background: rgba(0, 119, 255, 0.12);
  color: var(--acc, #0077ff);
  font-weight: 700;
}
.detail-compare-float {
  position: fixed;
  z-index: 55;
  right: max(24px, env(safe-area-inset-right, 0px));
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
}
.detail-compare-float .float-diff-btn {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 10px 18px;
  border-radius: 999px;
  border: 1px solid var(--text, #111111);
  background: var(--text, #111111);
  color: var(--bg, #ffffff);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 650;
  cursor: pointer;
  box-shadow: 0 5px 18px rgba(0, 0, 0, 0.22);
  transition: background-color 0.18s ease, border-color 0.18s ease, transform 0.15s ease, box-shadow 0.18s ease;
}
.detail-compare-float .float-diff-btn:hover {
  transform: translateY(-1px);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.detail-compare-float .float-diff-btn[aria-pressed="true"] {
  background: var(--acc, #0077ff);
  border-color: var(--acc, #0077ff);
  color: #ffffff;
  box-shadow: 0 6px 22px rgba(0, 119, 255, 0.36);
}
.float-check-box {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  border: 1.5px solid currentColor;
  font-size: 12px;
  line-height: 1;
}
.float-diff-btn[aria-pressed="true"] .float-check-box {
  background: #ffffff;
  border-color: #ffffff;
  color: var(--acc, #0077ff);
  font-weight: 900;
}
.float-diff-badge {
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 750;
  background: rgba(128, 128, 128, 0.22);
}
.float-diff-btn[aria-pressed="true"] .float-diff-badge {
  background: rgba(255, 255, 255, 0.22);
  color: #ffffff;
}
@media (max-width: 980px) {
  .detail-compare-float {
    inset-inline: 16px;
    max-width: 440px;
    margin-inline: auto;
  }
  .detail-compare-float .float-diff-btn {
    display: flex;
    justify-content: center;
    width: 100%;
  }
}
</style>
