<template>
  <section class="admin-review-page admin-v2" :class="test2 ? 'admin-workspace' : 'member-page section-wrap'" :data-admin-theme="test2 ? (themeStore.isWhite ? 'white' : 'dark') : undefined">
    <p v-if="loading && !initialized && !overview" role="status" class="loading-status">
      관리자 권한과 대시보드 데이터를 불러오는 중입니다...
    </p>

    <StatusPanel
      v-else-if="accessDenied"
      error
      title="관리자 권한이 필요합니다"
      :description="accessDeniedMessage"
      primary-to="/"
      primary-label="홈으로 돌아가기"
    />

    <template v-else-if="adminSession">
      <div :class="{ 'workspace-grid': test2 }">
      <aside v-if="test2" class="workspace-side">
        <div class="workspace-brand"><span class="workspace-mark" aria-hidden="true">g.</span><strong>기기로움</strong></div>
        <button type="button" class="mobile-toggle" :aria-expanded="mobileOpen" aria-controls="admin-side-nav" @click="mobileOpen = !mobileOpen">관리 메뉴 {{ mobileOpen ? '접기' : '열기' }} <v-icon aria-hidden="true">{{ mobileOpen ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon></button>
        <nav id="admin-side-nav" aria-label="관리 메뉴" :class="{ expanded: mobileOpen }">
          <button v-for="item in sideItems" :key="item.id" type="button" :aria-current="activeAdminTab === item.id ? 'page' : undefined"
            @click="selectWorkspaceSection(item.id)"><v-icon aria-hidden="true" size="20">{{ item.icon }}</v-icon><span>{{ item.label }}</span></button>
        </nav>
        <div class="workspace-account" :class="{ expanded: mobileOpen }">
          <div class="workspace-account-name"><small>관리자 계정</small><strong>{{ adminDisplayName }}</strong></div>
          <router-link class="workspace-home" to="/">사용자 화면으로 <span aria-hidden="true">↗</span></router-link>
          <button type="button" :disabled="loggingOut" @click="logoutAdmin">로그아웃</button>
        </div>
      </aside>
      <div class="workspace-content">
    <!-- Top Greeting Header + Pill Tab Navigation (Admin V2) -->
    <header v-if="!test2" class="admin-v2-hero">
      <div class="admin-v2-hero__left">
        <span class="eyebrow">KIKIROWUM · ADMIN WORKSPACE</span>
        <h1>기기로움 통합 관리자 대시보드</h1>
        <p class="admin-v2-hero__sub">
          안녕하세요, <strong>{{ adminDisplayName }}</strong> 관리자님. 회원·카탈로그·AI 추천·최저가 수집·공지 및 후보 DB 검수를 한눈에 관리하세요.
        </p>
      </div>
      <div v-if="adminSession && !accessDenied" class="admin-v2-hero__right">
        <span class="admin-live-pill">
          <span class="admin-live-dot" aria-hidden="true"></span>
          관리자 인증 · {{ adminDisplayName }}
        </span>
        <button type="button" class="v2-outline-btn" :disabled="refreshingAll" @click="refreshAll">
          {{ refreshingAll ? '갱신 중...' : '전체 새로고침' }}
        </button>
      </div>
    </header>

      <div v-if="test2" class="workspace-toolbar">
        <span class="workspace-toolbar-label">기기로움 운영 센터</span>
        <div class="workspace-toolbar-actions">
          <v-btn variant="tonal" size="small" :aria-current="activeAdminTab === 'settings' ? 'page' : undefined" @click="selectWorkspaceSection('settings')">관리 설정</v-btn>
          <v-btn variant="text" size="small" @click="themeStore.toggleTheme()">{{ themeStore.isWhite ? '다크 모드' : '라이트 모드' }}</v-btn>
          <v-btn variant="outlined" size="small" :loading="refreshingAll" @click="refreshAll">새로고침</v-btn>
        </div>
      </div>

      <header v-if="test2" class="workspace-heading">
        <div><h1 ref="workspaceTitle" tabindex="-1">{{ currentSection.label }}</h1><p>{{ currentSection.description }}</p></div>
        <small v-if="lastUpdated && ['overview', 'analytics', 'price-health'].includes(activeAdminTab)">불러온 시각 {{ lastUpdated }}</small>
      </header>
      <p v-if="test2 && isOfflinePreview && ['overview', 'analytics', 'operations', 'price-health', 'control', 'editorial', 'pages'].includes(activeAdminTab)" class="workspace-demo-note">
        {{ ['editorial', 'pages'].includes(activeAdminTab) ? '격리 시연에 저장합니다. 실제 서비스의 게시물과 메뉴에는 반영되지 않습니다.' : '시연용 운영 집계입니다. 회원·추천·가격 지표는 예시이며, 기기 목록의 공개 자료 사본과 집계 범위가 다릅니다.' }}
      </p>
      <!-- Centered Pill Tab Bar (Overview | Analytics | Moderation | Control) -->
      <nav v-if="!test2" class="admin-v2-pillbar-wrap" aria-label="관리자 대시보드 섹션 전환">
        <div class="admin-v2-pillbar" role="tablist">
          <button
            v-for="tab in adminTabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="admin-v2-pill"
            :class="{ active: activeAdminTab === tab.id }"
            :aria-selected="activeAdminTab === tab.id"
            @click="switchAdminTab(tab.id)"
          >
            <span>{{ tab.label }}</span>
            <small v-if="tab.badge !== null && tab.badge !== undefined" class="admin-v2-pill__badge">
              {{ tab.badge }}
            </small>
          </button>
        </div>
      </nav>

      <v-alert v-if="error" type="error" variant="tonal" role="alert" class="mb-4">
        {{ error }}
      </v-alert>
      <v-alert v-if="actionMessage" type="success" variant="tonal" role="status" class="mb-4">
        {{ actionMessage }}
      </v-alert>
      <v-alert v-if="overviewError" type="warning" variant="tonal" role="status" class="mb-4">{{ overviewError }} <button type="button" @click="loadOverview">다시 불러오기</button></v-alert>
      <AdminManagementSettings v-if="test2 && activeAdminTab === 'settings' && !isOfflinePreview" @open="selectWorkspaceSection" @dirty-change="settingsDirty=$event" @announcements-updated="refreshAnnouncementViews" />
      <p v-if="test2 && activeAdminTab === 'settings' && isOfflinePreview" role="status">관리 설정은 실제 관리자 세션에서 사용할 수 있습니다.</p>
      <AdminPriceHealth
        v-if="test2 && activeAdminTab === 'price-health'"
        :categories="overview?.catalog?.by_category"
        :generated-at="overview?.generated_at"
      />
      <CommunityModeration v-if="test2 && activeAdminTab === 'editorial' && !isOfflinePreview" />
      <AdminEditorial v-if="test2 && activeAdminTab === 'editorial'" @dirty-change="editorialDirty=$event" @announcements-updated="refreshAnnouncementViews" />
      <AdminWorkspaceSignals
        v-if="test2 && ['overview', 'analytics'].includes(activeAdminTab)"
        :key="activeAdminTab"
        :section="activeAdminTab"
        :overview="overview"
        :summary="summary"
        :initial-outcome="workspaceOutcome"
        @open="openWorkspaceTask"
      />
      <AdminReviewDesk
        v-if="test2 && activeAdminTab === 'moderation'"
        v-model:reason="reviewReason"
        :summary="summary"
        :checked-at="reportCheckedAt"
        :items="candidates"
        :total="filteredTotal"
        :filters="filters"
        :selected="selectedCandidate"
        :loading="loading"
        :saving="submitting || registering"
        :offline="isOfflinePreview"
        :can-mutate="canMutate"
        :can-approve="canApproveSelected"
        :can-register="canRegisterSelected"
        @filter="filterWorkspaceCandidates"
        @page="changePage"
        @select="selectCandidate"
        @decide="submitAction"
        @register="executeRegistration"
      />

      <!-- =========================================================
           TAB 1: OVERVIEW (한눈에 보는 서비스 통합 현황)
           ========================================================= -->
      <div v-if="!test2" v-show="activeAdminTab === 'overview'" class="admin-v2-panel">
        <div class="admin-kpi-grid" aria-label="서비스 핵심 지표">
          <v-card class="member-card admin-kpi-card admin-v2-kpi">
            <div class="kpi-head">
              <small>총 회원 · 프로필</small>
              <span class="kpi-tag kpi-tag--blue">+{{ overview?.users?.new_7d ?? 0 }} (7일)</span>
            </div>
            <strong>{{ formatNum(overview?.users?.total) }}명</strong>
            <span>
              프로필 완료 {{ formatNum(overview?.users?.profiles_confirmed) }}명 · 보유기기 {{ formatNum(overview?.users?.total_owned_devices) }}대
            </span>
          </v-card>

          <v-card class="member-card admin-kpi-card admin-v2-kpi">
            <div class="kpi-head">
              <small>6대 카탈로그</small>
              <span class="kpi-tag kpi-tag--green">6개 분류</span>
            </div>
            <strong>{{ formatNum(overview?.catalog?.total_models) }}모델</strong>
            <span>총 {{ formatNum(overview?.catalog?.total_skus) }}개 공개 SKU 등록</span>
          </v-card>

          <v-card class="member-card admin-kpi-card admin-v2-kpi">
            <div class="kpi-head">
              <small>AI 추천 · 유지</small>
              <span class="kpi-tag kpi-tag--indigo">7일 {{ overview?.recommendations?.recent_7d ?? 0 }}건</span>
            </div>
            <strong>{{ formatNum(overview?.recommendations?.total) }}회</strong>
            <span>
              추천 {{ overview?.recommendations?.by_status?.recommend ?? 0 }} · 유지 {{ overview?.recommendations?.by_status?.keep ?? 0 }} · 불일치 {{ overview?.recommendations?.by_status?.no_match ?? 0 }}
            </span>
          </v-card>

          <v-card class="member-card admin-kpi-card admin-v2-kpi">
            <div class="kpi-head">
              <small>최저가 스냅샷</small>
              <span class="kpi-tag kpi-tag--amber">실시간 DB</span>
            </div>
            <strong>{{ formatNum(overview?.price_monitoring?.total_observations) }}건</strong>
            <span>
              검수 후보 {{ formatNum(summary?.total ?? overview?.candidates?.total) }}건 · 활성 공지 {{ activeAnnouncementsCount }}건
            </span>
          </v-card>
        </div>

        <!-- Middle Analytical Row: 7D Daily Bar Chart + 6-Category Catalog Breakdown -->
        <div class="admin-v2-grid-2">
          <v-card class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>최근 7일 일별 AI 추천 추이</h2>
                <p>KST 기준 일자별 추천 실행 건수입니다.</p>
              </div>
              <span class="v2-meta-pill">7일 합계 {{ overview?.recommendations?.recent_7d ?? 0 }}회</span>
            </div>

            <div class="v2-bar-chart" role="img" aria-label="최근 7일 AI 추천 건수 차트">
              <div
                v-for="day in overview?.recommendations?.daily_7d || []"
                :key="day.date"
                class="v2-bar-col"
              >
                <span class="v2-bar-val">{{ day.recommendations }}</span>
                <div class="v2-bar-track">
                  <div
                    class="v2-bar-fill"
                    :style="{ height: `${Math.max(8, Math.round((day.recommendations / maxDailyRecs) * 100))}%` }"
                  ></div>
                </div>
                <small class="v2-bar-label">{{ String(day.date).slice(5) }}</small>
              </div>
              <p v-if="!overview?.recommendations?.daily_7d?.length" class="muted-note">
                아직 최근 7일 추천 집계 데이터가 없습니다.
              </p>
            </div>
          </v-card>

          <v-card class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>6대 제품군별 카탈로그 현황</h2>
                <p>카테고리별 모델 · SKU · 가격 스냅샷 비율</p>
              </div>
            </div>
            <div class="v2-cat-bars">
              <div
                v-for="cat in overview?.catalog?.by_category || []"
                :key="cat.code"
                class="v2-cat-row"
              >
                <div class="v2-cat-row__top">
                  <strong>{{ cat.label }}</strong>
                  <span>{{ cat.models }}모델 · {{ cat.skus }} SKU · 가격 {{ formatNum(cat.price_points) }}건</span>
                </div>
                <div class="v2-progress-track">
                  <div
                    class="v2-progress-fill"
                    :style="{ width: `${Math.max(6, Math.round((cat.models / maxCategoryModels) * 100))}%` }"
                  ></div>
                </div>
              </div>
            </div>
          </v-card>
        </div>

        <!-- Bottom 3-Column Feed: Top Owned + Recent AI Runs + Quick Admin Actions & Announcements -->
        <div class="admin-v2-grid-3">
          <v-card class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>회원 보유 기기 TOP 5</h2>
                <p>마이페이지에 가장 많이 등록된 기기</p>
              </div>
            </div>
            <ul v-if="overview?.catalog?.popular_owned_devices?.length" class="v2-rank-list">
              <li
                v-for="(dev, idx) in overview.catalog.popular_owned_devices"
                :key="`${dev.model_name}-${idx}`"
              >
                <span class="v2-rank-num">{{ idx + 1 }}</span>
                <div class="v2-rank-info">
                  <strong>{{ dev.model_name }}</strong>
                  <small>{{ brandLabel(dev.brand) }} · {{ categoryKrLabel(dev.category) }}</small>
                </div>
                <span class="v2-rank-count">{{ dev.count }}대</span>
              </li>
            </ul>
            <p v-else class="muted-note">아직 등록된 보유 기기가 없습니다.</p>
          </v-card>

          <v-card class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>최근 AI 추천 활동</h2>
                <p>가장 최근 실행된 8건</p>
              </div>
            </div>
            <ul v-if="overview?.recommendations?.recent?.length" class="v2-activity-list">
              <li v-for="rec in overview.recommendations.recent" :key="rec.id">
                <div class="v2-activity-top">
                  <strong>{{ rec.user_email }}</strong>
                  <span class="status-badge" :class="`rec-status-${rec.status}`">{{ recStatusLabel(rec.status) }}</span>
                </div>
                <div class="v2-activity-sub">
                  <span>{{ rec.model_name }}</span>
                  <span v-if="rec.budget_krw">예산 {{ Math.round(rec.budget_krw / 10000) }}만원</span>
                  <time>{{ formatDateTime(rec.created_at) }}</time>
                </div>
              </li>
            </ul>
            <p v-else class="muted-note">아직 실행된 AI 추천 기록이 없습니다.</p>
          </v-card>

        <v-card v-if="!test2" class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>관리자 빠른 실행 & 공지</h2>
                <p>관리자 전용 운영 도구 바로가기</p>
              </div>
            </div>
            <div class="v2-quick-actions">
              <button type="button" class="v2-quick-btn" @click="jumpToControl('announcement')">
                <strong>공지 배너 등록</strong>
                <small>사이트 상단 공지 즉시 게시 / 중지</small>
              </button>
              <button type="button" class="v2-quick-btn" @click="jumpToControl('price')">
                <strong>최저가 스냅샷 수동 기록</strong>
                <small>원하는 모델의 실시간 가격 추이 추가</small>
              </button>
              <button type="button" class="v2-quick-btn" @click="jumpToControl('users')">
                <strong>회원 · 테스트 계정 정리</strong>
                <small>일반 계정 조회 및 안전한 삭제</small>
              </button>
              <button type="button" class="v2-quick-btn" @click="switchAdminTab('moderation')">
                <strong>후보 DB 검수 이동</strong>
                <small>{{ formatNum(summary?.total ?? overview?.candidates?.total) }}건 검수 / 비공개 DB 적재</small>
              </button>
            </div>
          </v-card>
        </div>
      </div>

      <!-- =========================================================
           TAB 2: ANALYTICS (추천 알고리즘 · 예산 · 가격 수집 통계)
           ========================================================= -->
      <div v-show="activeAdminTab === 'analytics' || activeAdminTab === 'operations'" class="admin-v2-panel">
        <v-card v-if="test2 && activeAdminTab === 'operations'" class="member-card admin-v2-card operations-card">
          <h2>기간별 운영 추이</h2>
          <label>조회 기간 <select v-model.number="days" :disabled="loadingActivity" @change="loadActivity"><option v-for="n in [7,14,30]" :key="n" :value="n">최근 {{ n }}일</option></select></label>
          <p v-if="activityStatus" role="status">{{ activityStatus }}</p>
          <button v-if="activityFailed" type="button" class="workspace-retry" @click="loadActivity">다시 불러오기</button>
          <table v-if="!activityStatus" class="activity-table"><caption>일별 신규 가입 및 추천 생성 · 한국 시간</caption>
            <thead><tr><th>날짜</th><th>신규 가입</th><th>추천 생성</th></tr></thead>
            <tbody><tr v-if="!activity.length"><td colspan="3">조회 기간에 표시할 운영 데이터가 없습니다.</td></tr><tr v-for="row in activity" :key="row.date"><th>{{ row.date }}</th>
              <td v-for="key in ['signups','recommendations']" :key="key"><meter :aria-label="`${row.date} ${key === 'signups' ? '신규 가입' : '추천 생성'}`" :value="row[key]" :max="activityMax"></meter> {{ row[key] }}</td>
            </tr></tbody></table>
        </v-card>
        <div v-if="!test2" v-show="activeAdminTab === 'analytics'">
        <div class="admin-v2-grid-2">
          <v-card class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>AI 추천 결과 상태 분포</h2>
                <p>누적 {{ formatNum(overview?.recommendations?.total) }}건 판정 내역</p>
              </div>
            </div>
            <div class="v2-cat-bars">
              <div v-for="row in statusBreakdownRows" :key="row.key" class="v2-cat-row">
                <div class="v2-cat-row__top">
                  <strong>{{ row.label }}</strong>
                  <span>{{ row.count }}건 ({{ row.pct }}%)</span>
                </div>
                <div class="v2-progress-track">
                  <div class="v2-progress-fill" :style="{ width: `${Math.max(row.count ? 5 : 0, row.pct)}%` }"></div>
                </div>
              </div>
            </div>
          </v-card>

          <v-card class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>AI 엔진 · 예산 · 주요 용도</h2>
                <p>사용자 입력 성향 집계</p>
              </div>
            </div>

            <dl class="v2-stat-pills">
              <div>
                <dt>평균 희망 예산</dt>
                <dd>{{ overview?.recommendations?.avg_budget_krw ? formatPrice(overview.recommendations.avg_budget_krw) : '-' }}</dd>
              </div>
              <div>
                <dt>최대 희망 예산</dt>
                <dd>{{ overview?.recommendations?.max_budget_krw ? formatPrice(overview.recommendations.max_budget_krw) : '-' }}</dd>
              </div>
              <div>
                <dt>Gemini 엔진</dt>
                <dd>{{ overview?.recommendations?.by_model?.gemini ?? 0 }}회</dd>
              </div>
              <div>
                <dt>Mock / 기본</dt>
                <dd>{{ (overview?.recommendations?.by_model?.mock ?? 0) + (overview?.recommendations?.by_model?.other ?? 0) }}회</dd>
              </div>
            </dl>

            <div class="detail-block">
              <h3>인기 사용 목적 Top 6</h3>
              <div v-if="overview?.recommendations?.top_usages?.length" class="v2-usage-chips">
                <span
                  v-for="u in overview.recommendations.top_usages"
                  :key="u.key"
                  class="v2-usage-chip"
                >
                  {{ usageLabel(u.key) }} <strong>{{ u.count }}</strong>
                </span>
              </div>
              <p v-else class="muted-note">집계된 사용 목적 데이터가 없습니다.</p>
            </div>
          </v-card>
        </div>

        <v-card class="member-card admin-v2-card mt-4">
          <div class="v2-card-head">
            <div>
              <h2>6대 카테고리별 가격 스냅샷 커버리지</h2>
              <p>최저가 추이 차트 데이터 수집 현황 · 버튼 클릭 시 해당 카테고리로 바로 스냅샷을 추가할 수 있습니다.</p>
            </div>
            <span class="v2-meta-pill">
              최근 수집 {{ overview?.price_monitoring?.latest_observed_at ? formatDateTime(overview.price_monitoring.latest_observed_at) : '없음' }}
            </span>
          </div>

          <div class="v2-table-wrap">
            <table class="v2-table">
              <thead>
                <tr>
                  <th>카테고리</th>
                  <th>공개 모델</th>
                  <th>공개 SKU</th>
                  <th>{{ test2 ? '가격 관측 건수' : '가격 스냅샷 수' }}</th>
                  <th v-if="!test2">빠른 기록</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="cat in overview?.catalog?.by_category || []" :key="cat.code">
                  <td><strong>{{ cat.label }}</strong> (<code>{{ cat.code }}</code>)</td>
                  <td>{{ formatNum(cat.models) }}개</td>
                  <td>{{ formatNum(cat.skus) }}개</td>
                  <td><strong>{{ formatNum(cat.price_points) }}건</strong></td>
                  <td v-if="!test2">
                    <button type="button" class="v2-inline-btn" @click="openPriceSnapshotForCategory(cat.code)">
                      가격 추가
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </v-card>
      </div>

      </div>
      <!-- =========================================================
           TAB 3: MODERATION (기존 스마트폰 후보 검수 · DB 등록)
           Note: v-show preserves DOM & existing SSR contract tests
           ========================================================= -->
      <div v-if="!test2" v-show="activeAdminTab === 'moderation'" class="admin-v2-panel">
        <div class="moderation-subhead mb-4">
          <div>
            <span class="eyebrow">ADMIN CANDIDATE REVIEW · PHASE 3</span>
            <h2>스마트폰 후보 검수 대시보드</h2>
            <p class="moderation-subhead__desc">
              2단계 탐색 후보와 기존 DB 승인 대기 제품을 공식 출처 기준으로 검수합니다.
              실제 운영 제품 테이블(<code>smartphones</code>, <code>smartphone_variants</code>) 반영은 4단계에서 별도 승인 후 수행됩니다.
            </p>
          </div>
        </div>

        <v-alert
          type="info"
          variant="tonal"
          role="status"
          class="mb-4 admin-policy-banner"
        >
          <strong>검수와 제품 등록 구분:</strong>
          검수 상태와 이력은 Supabase에 저장됩니다. 검수 승인과 공식 제품 등록은 별도 단계입니다.
          <span v-if="adminSession && !adminSession.review_persistence_enabled" class="banner-subnote">
            (현재 환경에서는 읽기 전용 모드로 검수 저장이 잠겨 있습니다.)
          </span>
        </v-alert>

        <!-- Summary Cards -->
        <div v-if="summary" class="admin-kpi-grid" aria-label="후보 검증 요약">
          <v-card class="member-card admin-kpi-card">
            <small>전체 검수 대상</small>
            <strong>{{ summary.total }}건</strong>
            <span>신규 모델 {{ summary.by_candidate_kind?.new_model || 0 }} · 추가 옵션 {{ summary.by_candidate_kind?.new_variant || 0 }}</span>
          </v-card>
          <v-card class="member-card admin-kpi-card">
            <small>공식 검증 완료 (VERIFIED)</small>
            <strong>{{ summary.by_verification_status?.VERIFIED || 0 }}건</strong>
            <span>승인 가능 후보</span>
          </v-card>
          <v-card class="member-card admin-kpi-card">
            <small>추가 검수 보류 (REVIEW_REQUIRED)</small>
            <strong>{{ summary.by_verification_status?.REVIEW_REQUIRED || 0 }}건</strong>
            <span>추가 검토 {{ summary.by_candidate_kind?.review_model || 0 }} · DB 대기 {{ (summary.by_candidate_kind?.db_pending_model || 0) + (summary.by_candidate_kind?.db_pending_variant || 0) }}</span>
          </v-card>
          <v-card class="member-card admin-kpi-card">
            <small>관리자 검수 현황</small>
            <strong>승인 {{ summary.by_admin_status?.approved || 0 }}건</strong>
            <span>대기 {{ summary.by_admin_status?.pending || 0 }} · 보류 {{ summary.by_admin_status?.held || 0 }} · 거절 {{ summary.by_admin_status?.rejected || 0 }}</span>
          </v-card>
        </div>

        <!-- Category Tabs: New Model vs Existing Model Additional Variants -->
        <div class="admin-kind-tabs" role="tablist" aria-label="후보 유형 구분">
          <button
            v-for="tab in kindTabs"
            :key="tab.value"
            type="button"
            role="tab"
            class="admin-tab-btn"
            :class="{ active: filters.kind === tab.value }"
            :aria-selected="filters.kind === tab.value"
            @click="selectKind(tab.value)"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- Filter Bar -->
        <v-card class="member-card admin-filter-card">
          <form class="admin-filter-grid member-form" @submit.prevent="applyFilters">
            <div>
              <label for="admin-filter-brand">제조사</label>
              <select id="admin-filter-brand" v-model="filters.brand" @change="applyFilters">
                <option value="all">전체 제조사</option>
                <option value="samsung">삼성전자 (Samsung)</option>
                <option value="apple">Apple</option>
              </select>
            </div>
            <div>
              <label for="admin-filter-vstatus">공식 검증 상태</label>
              <select id="admin-filter-vstatus" v-model="filters.verification_status" @change="applyFilters">
                <option value="all">전체 검증 상태</option>
                <option value="VERIFIED">VERIFIED (검증 완료)</option>
                <option value="REVIEW_REQUIRED">REVIEW_REQUIRED (검수 보류)</option>
                <option value="REJECTED">REJECTED (미출시/거절)</option>
              </select>
            </div>
            <div>
              <label for="admin-filter-astatus">관리자 승인 상태</label>
              <select id="admin-filter-astatus" v-model="filters.admin_status" @change="applyFilters">
                <option value="all">전체 관리자 상태</option>
                <option value="pending">승인 대기 (pending)</option>
                <option value="approved">후보 승인 (approved)</option>
                <option value="held">보류 (held)</option>
                <option value="rejected">거절 (rejected)</option>
              </select>
            </div>
            <div>
              <label for="admin-filter-query">모델명·모델번호·색상 검색</label>
              <div class="search-row">
                <input
                  id="admin-filter-query"
                  v-model="filters.q"
                  type="search"
                  placeholder="예: SM-F958N, Fold7, 핑크"
                />
                <AppButton type="submit" :disabled="loading">조회</AppButton>
              </div>
            </div>
          </form>
        </v-card>

        <!-- Workspace Layout: Candidate List + Detail Review Panel -->
        <div class="admin-workspace-grid">
          <div class="admin-list-col">
            <div class="admin-list-meta">
              <span>검색 결과 <strong>{{ filteredTotal }}</strong>건 (표시 {{ candidates.length }}건)</span>
            </div>

            <div v-if="!candidates.length && !loading" class="member-card admin-empty">
              <p>조건에 일치하는 후보가 없습니다.</p>
            </div>

            <div v-else class="admin-candidate-list">
              <button
                v-for="item in candidates"
                :key="item.candidate_id"
                type="button"
                class="admin-candidate-row"
                :class="{ selected: selectedCandidate?.candidate_id === item.candidate_id }"
                @click="selectCandidate(item)"
              >
                <div class="row-top">
                  <span class="kind-pill" :class="`kind-${item.candidate_kind}`">
                    {{ kindLabel(item.candidate_kind) }}
                  </span>
                  <span class="status-badge" :class="`vstatus-${item.verification_status}`">
                    {{ item.verification_status }}
                  </span>
                  <span class="status-badge" :class="`astatus-${item.admin_review?.admin_status || 'pending'}`">
                    {{ adminStatusLabel(item.admin_review?.admin_status) }}
                  </span>
                </div>

                <div class="row-title">
                  <strong>{{ item.model_name }}</strong>
                  <span class="dom-code">{{ item.domestic_model_number || '모델번호 미확정' }}</span>
                </div>

                <div class="row-specs">
                  <span>{{ brandLabel(item.brand) }}</span>
                  <span v-if="item.released_on_kr">출시 {{ item.released_on_kr }}</span>
                  <span v-if="item.storage_gb">{{ item.storage_gb }}GB</span>
                  <span v-if="item.ram_gb">RAM {{ item.ram_gb }}GB</span>
                  <span v-if="item.color">{{ item.color }}</span>
                </div>

                <div class="row-dup">
                  <span :class="item.duplicate_check?.is_duplicate ? 'dup-warn' : 'dup-ok'">
                    {{ item.duplicate_check?.is_duplicate ? '기존 DB 중복 감지' : 'DB 중복 없음' }}
                  </span>
                  <span v-if="item.registration?.status === 'registered'" class="reg-pill reg-done">
                    DB 등록 완료 (#{{ item.registration.inserted_id }})
                  </span>
                  <span v-else-if="item.registration_readiness?.status === 'ready_to_register'" class="reg-pill reg-ready">
                    DB 등록 가능
                  </span>
                  <span v-else class="reg-pill reg-not-ready">
                    DB 미등록
                  </span>
                  <span v-if="item.candidate_kind === 'new_variant'" class="parent-ref">
                    기존 모델 ID #{{ item.target_smartphone_id }} ({{ item.target_parent_review_status }})
                  </span>
                </div>
              </button>
            </div>

            <div v-if="filteredTotal > candidates.length" class="admin-pagination">
              <AppButton variant="outlined" :disabled="filters.offset === 0 || loading" @click="changePage(-1)">
                이전
              </AppButton>
              <AppButton
                variant="outlined"
                :disabled="filters.offset + candidates.length >= filteredTotal || loading"
                @click="changePage(1)"
              >
                다음
              </AppButton>
            </div>
          </div>

          <!-- Detail & Review Panel -->
          <aside class="admin-detail-col" aria-label="후보 상세 검수 패널">
            <v-card v-if="selectedCandidate" class="member-card admin-detail-card">
              <div class="detail-header">
                <span class="kind-pill" :class="`kind-${selectedCandidate.candidate_kind}`">
                  {{ kindLabel(selectedCandidate.candidate_kind) }}
                </span>
                <h2>{{ selectedCandidate.model_name }}</h2>
                <p class="detail-subtitle">
                  {{ brandLabel(selectedCandidate.brand) }} · {{ selectedCandidate.domestic_model_number || '모델번호 미확정' }}
                </p>
              </div>

              <dl class="detail-spec-grid">
                <div><dt>국내 출시일</dt><dd>{{ selectedCandidate.released_on_kr || '미확인 (NULL)' }}</dd></div>
                <div><dt>저장 용량</dt><dd>{{ selectedCandidate.storage_gb ? `${selectedCandidate.storage_gb}GB` : '모델 행' }}</dd></div>
                <div><dt>RAM</dt><dd>{{ selectedCandidate.ram_gb ? `${selectedCandidate.ram_gb}GB` : '미확인 / 모델 행' }}</dd></div>
                <div><dt>색상</dt><dd>{{ selectedCandidate.color || '모델 전체' }}</dd></div>
                <div><dt>SKU / 채널</dt><dd>{{ selectedCandidate.sku_example || '-' }} ({{ selectedCandidate.channel || 'standard' }})</dd></div>
                <div><dt>공식 출고가</dt><dd>{{ formatPrice(selectedCandidate.launch_price_krw) }}</dd></div>
              </dl>

              <div class="detail-block">
                <h3>기존 DB 중복 검사 결과</h3>
                <p :class="selectedCandidate.duplicate_check?.is_duplicate ? 'dup-warn' : 'dup-ok'">
                  {{ selectedCandidate.duplicate_check?.detail || '중복 확인 정보 없음' }}
                </p>
              </div>

              <div class="detail-block">
                <h3>공식 검증 결과 ({{ selectedCandidate.verification_status }})</h3>
                <p>{{ selectedCandidate.verification_reason }}</p>
              </div>

              <div class="detail-block">
                <h3>공식 출처 URL</h3>
                <ul v-if="selectedCandidate.official_sources?.length" class="source-list">
                  <li v-for="url in selectedCandidate.official_sources" :key="url">
                    <a v-if="safeDeviceLink(url)" :href="safeDeviceLink(url)" target="_blank" rel="noopener noreferrer">{{ url }}</a>
                    <span v-else>{{ url }}</span>
                  </li>
                </ul>
                <p v-else class="muted-note">공식 출처 URL 미등록</p>
              </div>

              <!-- Review Action Form -->
              <form class="detail-block member-form" @submit.prevent>
                <h3>관리자 검수 결정</h3>
                <p class="policy-hint" v-if="!selectedCandidate.approval_eligible">
                  승인 정책 제한: 공식 검증 완료(VERIFIED) 및 비중복 후보만 승인할 수 있습니다. 보류 또는 거절 처리는 가능합니다.
                </p>
                <label for="admin-review-reason">검수 사유 (필수, 2~500자)</label>
                <textarea
                  id="admin-review-reason"
                  v-model="reviewReason"
                  rows="3"
                  maxlength="500"
                  placeholder="공식 출처 확인 결과, 중복 여부, 보류/거절 사유를 기록하세요."
                />
                <div class="member-actions">
                  <AppButton
                    type="button"
                    :disabled="!canApproveSelected || submitting"
                    @click="submitAction('approve')"
                  >
                    승인 (후보 승인)
                  </AppButton>
                  <AppButton
                    type="button"
                    variant="outlined"
                    :disabled="!canMutate || submitting"
                    @click="submitAction('hold')"
                  >
                    보류
                  </AppButton>
                  <AppButton
                    type="button"
                    variant="outlined"
                    :disabled="!canMutate || submitting"
                    @click="submitAction('reject')"
                  >
                    거절
                  </AppButton>
                </div>
              </form>

              <!-- DB Registration (Phase 4) -->
              <div class="detail-block db-registration-block">
                <h3>MySQL 카탈로그 DB 등록 (Phase 4)</h3>
                <div v-if="selectedCandidate.registration?.status === 'registered'" class="reg-status-box reg-status-done">
                  <span class="reg-status-icon">✓</span>
                  <div>
                    <strong>DB 등록 완료 (비공개 draft)</strong>
                    <p>
                      대상 테이블: <code>{{ selectedCandidate.registration.target_table }}</code> ·
                      등록 ID: <strong>#{{ selectedCandidate.registration.inserted_id }}</strong>
                    </p>
                    <small>등록 시각: {{ formatDateTime(selectedCandidate.registration.registered_at) }}</small>
                  </div>
                </div>
                <div v-else class="reg-status-box" :class="canRegisterSelected ? 'reg-status-ready' : 'reg-status-locked'">
                  <div>
                    <strong>{{ canRegisterSelected ? 'DB 등록 가능 (비공개 draft 적재 준비)' : 'DB 등록 대기 / 차단' }}</strong>
                    <p>{{ registrationReadinessText }}</p>
                    <small v-if="!canRegisterSelected" class="policy-hint">
                      등록 정책: 공식 검증(VERIFIED)과 관리자 승인(approved)이 모두 완료되어야 하며, 부모 모델 pending 및 삼성닷컴 SKU 미확인 시 차단됩니다.
                    </small>
                  </div>
                  <div v-if="canRegisterSelected" class="member-actions mt-3">
                    <AppButton
                      type="button"
                      class="db-reg-btn"
                      :disabled="registering || submitting"
                      @click="executeRegistration"
                    >
                      {{ registering ? 'DB 등록 중...' : 'DB 등록 실행 (비공개 등록)' }}
                    </AppButton>
                  </div>
                </div>
                <p class="catalog-safety-note">
                  * 등록 시 <code>review_status: 'pending'</code> 및 <code>verified: false</code>로 비공개 적재되어, 별도 공개 승인 전까지 일반 사용자 화면(/compare, /upgrade)에 노출되지 않습니다.
                </p>
              </div>

              <!-- Audit History -->
              <div class="detail-block">
                <h3>관리자 검수 이력</h3>
                <ul v-if="selectedCandidate.admin_review?.history?.length" class="review-history-list">
                  <li v-for="entry in selectedCandidate.admin_review.history" :key="entry.history_id">
                    <div class="history-entry-top">
                      <strong>{{ entry.to_admin_status }}</strong>
                      <span>{{ entry.actor_email }}</span>
                      <time>{{ formatDateTime(entry.reviewed_at) }}</time>
                    </div>
                    <p>{{ entry.reason }}</p>
                    <small>{{ entry.duplicate_detail }}</small>
                  </li>
                </ul>
                <p v-else class="muted-note">아직 관리자 검수 이력이 없습니다.</p>
              </div>
            </v-card>

            <v-card v-else class="member-card admin-detail-empty">
              <p>좌측 목록에서 후보 항목을 선택하면 공식 출처, DB 중복 검사, 승인 정책 및 검수 이력을 확인할 수 있습니다.</p>
            </v-card>
          </aside>
        </div>
      </div>

      <!-- =========================================================
           TAB 4: CONTROL (관리자 전용 기능: 공지 · 수동 가격 스냅샷 · 회원 정리)
           ========================================================= -->
      <v-card v-if="adminSession && (activeAdminTab === 'pages' || (!test2 && activeAdminTab === 'control'))" class="member-card admin-v2-card">
        <h2>사용자 메뉴 설정</h2>
        <p v-if="test2">추천·비교·업그레이드·조립 PC 링크의 표시 여부를 설정합니다. 숨긴 링크의 주소로는 계속 접속할 수 있습니다.</p>
        <p v-else>저장한 메뉴는 두 관리자 버전과 사용자 상단 메뉴에 함께 적용됩니다. 메뉴 숨김은 접근 권한을 변경하지 않습니다.</p>
        <label v-for="item in menuOptions" :key="item.to" class="menu-choice"><input type="checkbox" v-model="menuDraft" :value="item.to" :disabled="!menuReady || savingMenu"> {{ item.label }}<small v-if="test2 && item.badge">({{ item.badge }})</small></label>
        <v-btn :class="{'workspace-primary-action':test2}" :loading="savingMenu" :disabled="!menuReady || savingMenu || !menuDirty" @click="persistMenu">{{ savingMenu ? '저장 중…' : '메뉴 저장' }}</v-btn>
        <button v-if="test2 && menuLoadFailed" type="button" class="workspace-retry" @click="loadMenu">설정 다시 불러오기</button>
        <small role="status">{{ menuLoadFailed ? '설정을 불러오지 못했습니다.' : !menuReady ? '설정을 불러오는 중입니다.' : menuDirty ? '저장하지 않은 변경 사항이 있습니다.' : '저장된 설정과 같습니다.' }}</small>
      </v-card>
      <div v-show="activeAdminTab === 'control'" class="admin-v2-panel">
        <div v-if="!test2" class="admin-v2-grid-2">
          <!-- 4A. Site Announcements Manager -->
          <v-card id="admin-control-announcement" class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>사이트 공지사항 관리 (Announcements)</h2>
                <p>활성화된 최상단 공지는 모든 사용자 페이지 상단 배너에 즉시 표시됩니다.</p>
                <router-link class="editorial-admin-link" to="/admin/test2?tab=editorial">콘텐츠 발행 도구 열기 →</router-link>
              </div>
              <span class="v2-meta-pill">활성 {{ activeAnnouncementsCount }}건</span>
            </div>

            <form class="member-form v2-control-form" @submit.prevent="submitAnnouncement">
              <div class="v2-form-row-2">
                <div>
                  <label for="ann-title">공지 제목 (최대 100자)</label>
                  <input
                    id="ann-title"
                    v-model="announcementForm.title"
                    type="text"
                    maxlength="100"
                    placeholder="예: 2026년 11월 최저가 데이터 갱신 안내"
                  />
                </div>
                <div>
                  <label for="ann-level">공지 유형</label>
                  <select id="ann-level" v-model="announcementForm.level">
                    <option value="info">안내 (Info)</option>
                    <option value="notice">중요 (Notice)</option>
                    <option value="maintenance">점검 (Maintenance)</option>
                  </select>
                </div>
              </div>

              <div>
                <label for="ann-body">공지 내용 (최대 400자)</label>
                <textarea
                  id="ann-body"
                  v-model="announcementForm.body"
                  rows="2"
                  maxlength="400"
                  placeholder="사용자에게 안내할 핵심 메시지를 입력하세요."
                />
              </div>

              <div class="v2-form-footer">
                <label class="v2-checkbox-label">
                  <input v-model="announcementForm.active" type="checkbox" />
                  등록과 동시에 즉시 게시
                </label>
                <AppButton type="submit" :disabled="savingAnnouncement">
                  {{ savingAnnouncement ? '등록 중...' : '공지 등록하기' }}
                </AppButton>
              </div>
            </form>

            <div class="detail-block">
              <h3>등록된 공지 목록 ({{ announcements.length }}건)</h3>
              <ul v-if="announcements.length" class="v2-announcement-list">
                <li v-for="ann in announcements" :key="ann.id" :class="{ 'is-inactive': !ann.active }">
                  <div class="v2-ann-top">
                    <span class="status-badge" :class="`ann-level-${ann.level}`">{{ announcementLevelKr(ann.level) }}</span>
                    <strong>{{ ann.title }}</strong>
                    <span class="status-badge" :class="ann.active ? 'ann-active-on' : 'ann-active-off'">
                      {{ ann.active ? '게시 중' : '숨김' }}
                    </span>
                  </div>
                  <p class="v2-ann-body">{{ ann.body }}</p>
                  <div class="v2-ann-actions">
                    <small>{{ ann.created_by }} · {{ formatDateTime(ann.created_at) }}</small>
                    <div class="v2-btn-pair">
                      <button type="button" class="v2-inline-btn" @click="handleToggleAnnouncement(ann)">
                        {{ ann.active ? '게시 숨기기' : '다시 게시' }}
                      </button>
                      <button type="button" class="v2-inline-btn v2-inline-btn--danger" @click="handleDeleteAnnouncement(ann.id)">
                        삭제
                      </button>
                    </div>
                  </div>
                </li>
              </ul>
              <p v-else class="muted-note">등록된 공지사항이 없습니다.</p>
            </div>
          </v-card>

          <!-- 4B. Manual Price Snapshot Recorder -->
          <v-card id="admin-control-price" class="member-card admin-v2-card">
            <div class="v2-card-head">
              <div>
                <h2>수동 최저가 스냅샷 기록</h2>
                <p>제품 상세 화면의 '최저가 추이' 그래프에 관리자 검증 가격을 즉시 추가합니다.</p>
              </div>
              <span class="v2-meta-pill">관리자 전용</span>
            </div>

            <form class="member-form v2-control-form" @submit.prevent="submitPriceSnapshot">
              <div class="v2-form-row-2">
                <div>
                  <label for="snap-category">카테고리</label>
                  <select id="snap-category" v-model="snapshotForm.category" @change="loadSnapshotTargets">
                    <option value="smartphone">스마트폰 (Variant 단위)</option>
                    <option value="tablet">태블릿</option>
                    <option value="laptop">노트북</option>
                    <option value="smartwatch">스마트워치</option>
                    <option value="earbuds">무선이어폰</option>
                    <option value="speaker">스피커</option>
                  </select>
                </div>
                <div>
                  <label for="snap-target-select">제품 빠른 선택 ({{ snapshotTargets.length }}개)</label>
                  <select id="snap-target-select" v-model="snapshotForm.targetId" @change="onSelectSnapshotTarget">
                    <option value="">-- 목록에서 선택하거나 아래에 ID 직접 입력 --</option>
                    <option v-for="t in snapshotTargets" :key="t.id" :value="t.id">
                      #{{ t.id }} · {{ t.label }}
                    </option>
                  </select>
                </div>
              </div>

              <div class="v2-form-row-2">
                <div>
                  <label for="snap-id-input">
                    {{ snapshotForm.category === 'smartphone' ? 'Variant ID (필수)' : 'Model ID (필수)' }}
                  </label>
                  <input
                    id="snap-id-input"
                    v-model="snapshotForm.targetId"
                    type="text"
                    placeholder="예: 12"
                  />
                </div>
                <div>
                  <label for="snap-amount">가격 (KRW 원)</label>
                  <input
                    id="snap-amount"
                    v-model.number="snapshotForm.amountKrw"
                    type="number"
                    min="1000"
                    max="50000000"
                    step="1000"
                    placeholder="예: 1190000"
                  />
                </div>
              </div>

              <div class="v2-form-row-2">
                <div>
                  <label for="snap-seller">판매처 / 출처명</label>
                  <input
                    id="snap-seller"
                    v-model="snapshotForm.sellerName"
                    type="text"
                    maxlength="100"
                    placeholder="예: 쿠팡 로켓배송, 삼성닷컴, Apple 공식"
                  />
                </div>
                <div>
                  <label for="snap-url">상품 출처 URL (선택, https://)</label>
                  <input
                    id="snap-url"
                    v-model="snapshotForm.productUrl"
                    type="url"
                    placeholder="https://prod.danawa.com/..."
                  />
                </div>
              </div>

              <div class="v2-form-footer">
                <small class="muted-note">입력한 가격은 즉시 price_observations / catalog_price_observations에 기록됩니다.</small>
                <AppButton type="submit" :disabled="savingSnapshot">
                  {{ savingSnapshot ? '기록 중...' : '가격 스냅샷 기록' }}
                </AppButton>
              </div>
            </form>
          </v-card>
        </div>

        <!-- 4C. Member Management Table -->
        <v-card id="admin-control-users" class="member-card admin-v2-card mt-4">
          <div class="v2-card-head">
            <div>
              <h2>{{ test2 ? '회원 디렉터리' : '회원 · 테스트 계정 관리' }}</h2>
              <p>가입 회원 목록과 추천·보유기기 활동을 확인하고, 불필요한 일반/테스트 계정을 안전하게 정리합니다. 관리자 계정은 삭제할 수 없습니다.</p>
            </div>
            <form class="v2-user-search" @submit.prevent="loadAdminUsers">
              <input
                v-model="userSearchQuery"
                type="search"
                aria-label="회원 이메일 또는 아이디 검색"
                placeholder="이메일 / 아이디 검색"
              />
              <button type="submit" class="v2-outline-btn" :disabled="loadingUsers">검색</button>
            </form>
          </div>

          <div class="v2-table-wrap">
            <table class="v2-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>이메일 / 아이디</th>
                  <th>권한</th>
                  <th>성향 프로필</th>
                  <th>보유 기기</th>
                  <th>AI 추천</th>
                  <th>가입일</th>
                  <th>관리</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="u in adminUsers" :key="u.id">
                  <td>#{{ u.id }}</td>
                  <td><strong>{{ u.email }}</strong></td>
                  <td>
                    <span class="status-badge" :class="u.is_admin ? 'astatus-approved' : 'v2-role-user'">
                      {{ u.is_admin ? '관리자' : '일반회원' }}
                    </span>
                  </td>
                  <td>{{ u.profile_confirmed ? '설정 완료' : '미설정' }}</td>
                  <td>{{ u.owned_count }}대</td>
                  <td>{{ u.recommendation_count }}회</td>
                  <td>{{ formatDateTime(u.created_at) }}</td>
                  <td>
                    <span v-if="u.is_admin" class="muted-note">보호됨</span>
                    <template v-else>
                      <button
                        v-if="confirmDeleteUserId !== u.id"
                        type="button"
                        class="v2-inline-btn v2-inline-btn--danger"
                        @click="confirmDeleteUserId = u.id"
                      >
                        계정 삭제
                      </button>
                      <span v-else class="v2-btn-pair">
                        <button
                          type="button"
                          class="v2-inline-btn v2-inline-btn--danger"
                          :disabled="deletingUserId === u.id"
                          @click="handleDeleteUser(u)"
                        >
                          {{ deletingUserId === u.id ? '삭제 중...' : '확인 삭제' }}
                        </button>
                        <button type="button" class="v2-inline-btn" @click="confirmDeleteUserId = ''">취소</button>
                      </span>
                    </template>
                  </td>
                </tr>
                <tr v-if="test2 && loadingUsers"><td colspan="8" class="muted-note" role="status">회원 목록을 불러오는 중입니다.</td></tr>
                <tr v-else-if="!adminUsers.length">
                  <td colspan="8" class="muted-note">조회된 회원이 없습니다.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </v-card>
      </div>
      </div>
      </div>
    </template>
    <StatusPanel v-else-if="error" error title="관리자 화면을 불러오지 못했습니다" :description="error" />
  </section>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { useStore } from 'vuex';
import { useHomeTheme } from '../composables/useHomeTheme';
import { authMessage } from '../api/messages';
import { safeDeviceLink } from '../utils/deviceDetail';
import AppButton from '../components/AppButton.vue';
import StatusPanel from '../components/StatusPanel.vue';
import AdminPriceHealth from '../components/AdminPriceHealth.vue';
import AdminEditorial from '../components/AdminEditorial.vue';
import AdminManagementSettings from '../components/AdminManagementSettings.vue';
import CommunityModeration from '../components/CommunityModeration.vue';
import AdminWorkspaceSignals from '../components/AdminWorkspaceSignals.vue';
import AdminReviewDesk from '../components/AdminReviewDesk.vue';
import {
  fetchAdminSession,
  fetchMenu, saveMenu, fetchActivity, menuOptions,
  fetchAdminCandidates,
  fetchAdminCandidateDetail,
  submitCandidateReview,
  registerAdminCandidate,
  fetchAdminOverview,
  fetchAdminUsers,
  deleteAdminUser,
  fetchAdminAnnouncements,
  createAdminAnnouncement,
  toggleAdminAnnouncement,
  deleteAdminAnnouncement,
  recordAdminPriceSnapshot,
  fetchSnapshotTargets,
} from '../api/admin';

const props = defineProps({
  test2: { type: Boolean, default: false },
  initialSession: { type: Object, default: null },
  initialData: { type: Object, default: null },
  initialSelected: { type: Object, default: null },
  initialAccessDenied: { type: Boolean, default: false },
});

const activeAdminTab = ref('overview');
const route = useRoute();
const router = useRouter();
const store = useStore();
const themeStore = useHomeTheme();
const loggingOut = ref(false);
const loading = ref(false);
const refreshingAll = ref(false);
const initialized = ref(Boolean(props.initialData || props.initialAccessDenied));
const accessDenied = ref(Boolean(props.initialAccessDenied));
const accessDeniedMessage = ref('이 페이지는 등록된 관리자 계정으로 로그인한 경우에만 이용할 수 있습니다.');
const error = ref('');
const actionMessage = ref('');
const submitting = ref(false);
const registering = ref(false);
const reviewReason = ref('');

const adminSession = ref(props.initialSession);
const overview = ref(null);
const overviewError = ref('');
const lastUpdated = ref('');
const workspaceOutcome = ref('');
const isOfflinePreview = typeof document !== 'undefined' && Boolean(document.querySelector('meta[name="offline-admin-preview"]'));
const mobileOpen = ref(false);
const workspaceTitle = ref(null);
const settingsDirty = ref(false);
const editorialDirty = ref(false);
const sideItems = [
  { id: 'settings', label: '관리 설정', icon: 'mdi-tune-variant', description: '휴대폰·IT 기기, 조립 PC, 공통 서비스 설정을 관리합니다.' },
  { id: 'overview', label: '운영 홈', icon: 'mdi-view-dashboard-outline', description: '검수 대기와 추천 결과에서 먼저 볼 항목을 확인하세요.' },
  { id: 'editorial', label: '콘텐츠 발행', icon: 'mdi-file-document-edit-outline', description: '기기 이야기, IT 뉴스, 공지사항을 작성하고 공개 상태를 관리하세요.' },
  { id: 'operations', label: '이용 추이', icon: 'mdi-chart-timeline-variant', description: '기간별 가입과 추천 요청 수를 확인하세요.' },
  { id: 'analytics', label: '추천 결과 점검', icon: 'mdi-chart-bar', description: '기기를 추천한 경우와 조건에 맞는 기기를 찾지 못한 경우를 구분해 보세요.' },
  { id: 'price-health', label: '가격 수집 상태', icon: 'mdi-database-search-outline', description: '제품군별 마지막 수집 시각과 확인이 필요한 항목을 봅니다.' },
  { id: 'moderation', label: '기기목록 검수 작업함', icon: 'mdi-clipboard-check-outline', description: '보고서에서 후보를 찾고 근거와 검수 결정을 확인하세요.' },
  { id: 'control', label: '회원 운영', icon: 'mdi-account-cog-outline', description: '계정과 회원 활동을 확인하세요.' },
  { id: 'pages', label: '메뉴 편집', icon: 'mdi-menu', description: '사용자 상단 메뉴의 서비스 링크를 편집하세요.' }
];
const currentSection = computed(() => sideItems.find(item => item.id === activeAdminTab.value) || sideItems.find(item => item.id === 'overview'));
function normalizedTab(tab, isTest2 = props.test2) {
  if (!sideItems.some(item => item.id === tab)) return 'overview';
  if (isTest2) return tab;
  if (tab === 'settings') return 'overview';
  if (tab === 'pages' || tab === 'editorial') return 'control';
  if (tab === 'operations' || tab === 'price-health') return 'analytics';
  return tab;
}
async function logoutAdmin() {
  if (loggingOut.value) return;
  loggingOut.value = true;
  error.value = '';
  try {
    await store.dispatch('logout');
    const navResult = await router.replace('/login');
    if (!navResult) adminSession.value = null;
  } catch (err) {
    error.value = authMessage(err);
  } finally {
    loggingOut.value = false;
  }
}
function handleAccessLost(event) {
  if (event.detail === 401) {
    router.replace({ path: '/login', query: { next: route.fullPath, expired: '1' } });
  } else {
    accessDenied.value = true;
  }
  adminSession.value = null;
}
const days = ref(7);
const activity = ref([]);
const activityStatus = ref('');
const loadingActivity = ref(false);
const activityFailed = ref(false);
const activityMax = computed(() => Math.max(1, ...activity.value.flatMap(row => [row.signups, row.recommendations])));
let activityRequest = 0;
async function loadActivity() {
  const current = ++activityRequest;
  loadingActivity.value = true;
  activityFailed.value = false;
  activityStatus.value = '추이를 불러오는 중입니다.';
  try {
    const result = await fetchActivity(days.value);
    if (current === activityRequest) {
      activity.value = result.data;
      activityStatus.value = '';
    }
  } catch {
    if (current === activityRequest) { activityStatus.value = '운영 추이를 불러오지 못했습니다.'; activityFailed.value = true; }
  } finally {
    if (current === activityRequest) loadingActivity.value = false;
  }
}
const menuDraft = ref([]);
const menuReady = ref(false);
const menuLoadFailed = ref(false);
const savedMenu = ref([]);
const menuDirty = computed(() => JSON.stringify([...menuDraft.value].sort()) !== JSON.stringify([...savedMenu.value].sort()));
const savingMenu = ref(false);
async function loadMenu() {
  menuReady.value=false;
  menuLoadFailed.value=false;
  if (error.value==='사용자 메뉴 설정을 불러오지 못했습니다.') error.value='';
  try {
    const result=await fetchMenu();
    if (!Array.isArray(result.data)) throw new Error('INVALID_MENU');
    menuDraft.value=[...result.data];savedMenu.value=[...result.data];menuReady.value=true;
  } catch { menuLoadFailed.value=true;error.value='사용자 메뉴 설정을 불러오지 못했습니다.'; }
}
async function persistMenu() {
  if (!menuReady.value || savingMenu.value || !menuDirty.value) return;
  if (props.test2 && !window.confirm('메뉴 표시 변경을 모든 사용자에게 적용할까요? 숨긴 메뉴의 주소로는 계속 접속할 수 있습니다.')) return;
  savingMenu.value = true;
  error.value = '';
  actionMessage.value = '';
  try {
    const result = await saveMenu(menuDraft.value);
    menuDraft.value = [...result.data];
    savedMenu.value = [...result.data];
    window.dispatchEvent(new CustomEvent('admin-navigation-saved', {detail: result.data}));
    actionMessage.value = '사용자 메뉴를 저장했습니다.';
  } catch { error.value = '사용자 메뉴 저장에 실패했습니다.'; }
  finally { savingMenu.value = false; }
}
const adminUsers = ref([]);
const userSearchQuery = ref('');
const loadingUsers = ref(false);
const confirmDeleteUserId = ref('');
const deletingUserId = ref('');

const announcements = ref([]);
const savingAnnouncement = ref(false);
const announcementForm = ref({
  title: '',
  level: 'info',
  body: '',
  active: true,
});

const snapshotTargets = ref([]);
const savingSnapshot = ref(false);
const snapshotForm = ref({
  category: 'smartphone',
  targetId: '',
  amountKrw: 1090000,
  sellerName: '쿠팡',
  productUrl: '',
});

const summary = ref(props.initialData?.overall_summary || null);
const reportCheckedAt = ref(props.initialData?.checked_at || '');
const filteredTotal = ref(props.initialData?.filtered_total || 0);
const candidates = ref(props.initialData?.items || []);
const selectedCandidate = ref(props.initialSelected || props.initialData?.items?.[0] || null);
let candidateRequest = 0;

const filters = ref({
  kind: 'all',
  brand: 'all',
  verification_status: 'all',
  admin_status: 'all',
  q: '',
  limit: 30,
  offset: 0,
});

const kindTabs = [
  { value: 'all', label: '전체 후보' },
  { value: 'new_model', label: '신규 모델 후보' },
  { value: 'new_variant', label: '기존 모델 추가 옵션' },
  { value: 'review_model', label: '추가 검토 모델' },
  { value: 'db_pending', label: 'DB 승인 대기 제품' },
];

const adminDisplayName = computed(() => adminSession.value?.user?.email || adminSession.value?.admin_user?.email || '관리자');
const activeAnnouncementsCount = computed(() => announcements.value.filter((a) => a.active).length);

const adminTabs = computed(() => [
  { id: 'overview', label: '통합 현황 (Overview)', badge: overview.value ? `${overview.value.users?.total ?? 0}명` : null },
  { id: 'analytics', label: '추천·가격 통계 (Analytics)', badge: overview.value ? `${overview.value.recommendations?.total ?? 0}회` : null },
  { id: 'moderation', label: '후보 검수 (Moderation)', badge: summary.value?.total != null ? `${summary.value.total}건` : null },
  { id: 'control', label: '운영·공지·가격 관리 (Control)', badge: activeAnnouncementsCount.value ? `공지 ${activeAnnouncementsCount.value}` : null },
]);

const maxDailyRecs = computed(() => {
  const days = overview.value?.recommendations?.daily_7d || [];
  return Math.max(1, ...days.map((d) => Number(d.recommendations || 0)));
});

const maxCategoryModels = computed(() => {
  const cats = overview.value?.catalog?.by_category || [];
  return Math.max(1, ...cats.map((c) => Number(c.models || 0)));
});

const statusBreakdownRows = computed(() => {
  const byStatus = overview.value?.recommendations?.by_status || {};
  const total = Math.max(1, Number(overview.value?.recommendations?.total || 0));
  const labels = [
    { key: 'recommend', label: 'AI 추천 완료 (recommend)' },
    { key: 'keep', label: '현재 기기 유지 (keep)' },
    { key: 'no_match', label: '조건 불일치 (no_match)' },
    { key: 'clarify', label: '추가 질문 (clarify)' },
    { key: 'failed', label: '실패 (failed)' },
  ];
  return labels.map((item) => {
    const count = Number(byStatus[item.key] || 0);
    return { ...item, count, pct: Math.round((count / total) * 100) };
  });
});

const canMutate = computed(() => Boolean(adminSession.value?.review_persistence_enabled));
const canApproveSelected = computed(
  () =>
    canMutate.value &&
    Boolean(selectedCandidate.value?.approval_eligible) &&
    !selectedCandidate.value?.duplicate_check?.is_duplicate
);

const canRegisterSelected = computed(() => {
  if (!selectedCandidate.value) return false;
  if (selectedCandidate.value.registration?.status === 'registered') return false;
  const readiness = selectedCandidate.value.registration_readiness;
  if (readiness) return Boolean(readiness.ready);
  return (
    canMutate.value &&
    selectedCandidate.value.admin_review?.admin_status === 'approved' &&
    selectedCandidate.value.verification_status === 'VERIFIED' &&
    !selectedCandidate.value.duplicate_check?.is_duplicate
  );
});

const registrationReadinessText = computed(() => {
  if (!selectedCandidate.value) return '';
  if (selectedCandidate.value.registration?.status === 'registered') {
    return `이미 ${selectedCandidate.value.registration.target_table} 테이블에 등록되었습니다 (ID: #${selectedCandidate.value.registration.inserted_id}).`;
  }
  const readiness = selectedCandidate.value.registration_readiness;
  if (readiness) return readiness.reason;
  if (selectedCandidate.value.admin_review?.admin_status !== 'approved') {
    return '관리자 승인(approved) 상태가 필요합니다.';
  }
  if (selectedCandidate.value.verification_status !== 'VERIFIED') {
    return `공식 검증 미완료 상태입니다 (${selectedCandidate.value.verification_status}).`;
  }
  return 'DB 비공개 등록이 준비되었습니다.';
});

function formatNum(val) {
  const n = Number(val || 0);
  return Number.isFinite(n) ? n.toLocaleString('ko-KR') : '0';
}

function brandLabel(brand) {
  if (brand === 'samsung') return '삼성전자';
  if (brand === 'apple') return 'Apple';
  return brand || '기타';
}

function categoryKrLabel(code) {
  return (
    {
      smartphone: '스마트폰',
      tablet: '태블릿',
      laptop: '노트북',
      smartwatch: '스마트워치',
      earbuds: '무선이어폰',
      speaker: '스피커',
    }[code] || code
  );
}

function recStatusLabel(status) {
  return (
    {
      recommend: '추천 완료',
      keep: '유지 권장',
      no_match: '조건 불일치',
      clarify: '추가 질문',
      defer: '보류',
      failed: '실패',
    }[status] || status
  );
}

function usageLabel(key) {
  return (
    {
      camera: '카메라/촬영',
      gaming: '고성능 게임',
      video: '영상/OTT',
      productivity: '문서/업무',
      communication: '일상·메신저',
      daily: '일상/SNS',
      battery: '배터리/외출',
    }[key] || key
  );
}

function announcementLevelKr(level) {
  if (level === 'maintenance') return '점검';
  if (level === 'notice') return '중요';
  return '안내';
}

function kindLabel(kind) {
  return (
    {
      new_model: '신규 모델',
      new_variant: '기존 모델 옵션 추가',
      review_model: '추가 검토 모델',
      db_pending_model: 'DB 대기 모델',
      db_pending_variant: 'DB 대기 옵션',
    }[kind] || kind
  );
}

function adminStatusLabel(status) {
  return (
    {
      pending: '승인 대기',
      approved: '후보 승인',
      held: '보류',
      rejected: '거절',
    }[status || 'pending'] || status
  );
}

function formatPrice(price) {
  if (!price) return '미확인';
  return `${Number(price).toLocaleString('ko-KR')}원`;
}

function formatDateTime(iso) {
  if (!iso) return '';
  return String(iso).slice(0, 19).replace('T', ' ');
}

function notifyAnnouncementChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('admin-announcements-updated'));
  }
}

function refreshAnnouncementViews() {
  loadAnnouncements();
  notifyAnnouncementChange();
}

async function loadOverview() {
  if (typeof fetchAdminOverview !== 'function') return;
  try {
    const res = await fetchAdminOverview();
    overview.value = res?.data || null;
    overviewError.value = '';
    lastUpdated.value = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }).format(new Date());
  } catch {
    overviewError.value = '통합 지표를 갱신하지 못했습니다. 표시된 값은 마지막 조회 결과일 수 있습니다.';
  }
}

async function loadAdminUsers() {
  if (typeof fetchAdminUsers !== 'function') return;
  loadingUsers.value = true;
  try {
    const res = await fetchAdminUsers({ q: userSearchQuery.value.trim() });
    adminUsers.value = Array.isArray(res?.data) ? res.data : [];
  } catch (e) {
    error.value = e.message || '회원 목록을 불러오지 못했습니다.';
  } finally {
    loadingUsers.value = false;
  }
}

async function loadAnnouncements() {
  if (typeof fetchAdminAnnouncements !== 'function') return;
  try {
    const res = await fetchAdminAnnouncements();
    announcements.value = Array.isArray(res?.data) ? res.data : [];
  } catch {
    // Ignore non-critical load error
  }
}

async function loadSnapshotTargets() {
  if (props.test2 || typeof fetchSnapshotTargets !== 'function') return;
  try {
    snapshotTargets.value = await fetchSnapshotTargets(snapshotForm.value.category);
    if (snapshotTargets.value.length && !snapshotTargets.value.some((t) => t.id === snapshotForm.value.targetId)) {
      snapshotForm.value.targetId = snapshotTargets.value[0].id;
      if (snapshotTargets.value[0].price) {
        snapshotForm.value.amountKrw = snapshotTargets.value[0].price;
      }
    }
  } catch {
    snapshotTargets.value = [];
  }
}

function onSelectSnapshotTarget() {
  const found = snapshotTargets.value.find((t) => t.id === snapshotForm.value.targetId);
  if (found?.price) {
    snapshotForm.value.amountKrw = found.price;
  }
}

function allowSettingsLeave() {
  const menuChanged=props.test2 && activeAdminTab.value==='pages' && menuDirty.value;
  if (!settingsDirty.value && !editorialDirty.value && !menuChanged) return true;
  if (typeof window !== 'undefined' && window.confirm('저장하지 않은 변경사항이 있습니다. 변경사항을 버리고 이동할까요?')) {
    settingsDirty.value=false;editorialDirty.value=false;
    if (menuChanged) menuDraft.value=[...savedMenu.value];
    return true;
  }
  return false;
}
function warnSettingsUnload(event) { if (settingsDirty.value || editorialDirty.value || (props.test2 && activeAdminTab.value==='pages' && menuDirty.value)) { event.preventDefault(); event.returnValue=''; } }
onBeforeRouteLeave?.(() => allowSettingsLeave());
onBeforeRouteUpdate?.((to,from) => to.fullPath === from.fullPath || allowSettingsLeave());
onMounted(() => window.addEventListener('beforeunload',warnSettingsUnload));
onBeforeUnmount(() => window.removeEventListener('beforeunload',warnSettingsUnload));
async function switchAdminTab(tabId) {
  if (normalizedTab(tabId) !== activeAdminTab.value && !allowSettingsLeave()) return;
  const previousTab=activeAdminTab.value;
  activeAdminTab.value = normalizedTab(tabId);
  const queryTab = activeAdminTab.value === 'overview' ? undefined : activeAdminTab.value;
  if (route && route.query.tab !== queryTab) {
    router.replace({ query: { ...route.query, tab: queryTab } });
  }
  if (props.test2 && tabId === 'operations') loadActivity();
  error.value = '';
  actionMessage.value = '';
  if (props.test2 && activeAdminTab.value==='pages' && previousTab!=='pages') await loadMenu();
  if (tabId === 'control') {
    await Promise.all([
      adminUsers.value.length ? null : loadAdminUsers(),
      !props.test2 && !announcements.value.length ? loadAnnouncements() : null,
      !props.test2 && !snapshotTargets.value.length ? loadSnapshotTargets() : null,
    ]);
  }
}

async function selectWorkspaceSection(tabId) {
  const collapsed = mobileOpen.value;
  mobileOpen.value = false;
  workspaceOutcome.value = '';
  switchAdminTab(tabId);
  if (collapsed) {
    await nextTick();
    workspaceTitle.value?.focus({ preventScroll: true });
  }
}

async function openWorkspaceTask(destination, task = {}) {
  workspaceOutcome.value = task.outcome || '';
  switchAdminTab(destination);
  if (destination === 'moderation' && task.filter) {
    filterWorkspaceCandidates({ kind: 'all', brand: 'all', verification_status: 'all', admin_status: 'all', q: '', ...task.filter });
  }
  await nextTick();
  workspaceTitle.value?.focus();
}

async function jumpToControl(section) {
  await switchAdminTab('control');
  await nextTick();
  if (typeof document !== 'undefined') {
    const idMap = {
      announcement: 'admin-control-announcement',
      price: 'admin-control-price',
      users: 'admin-control-users',
    };
    document.getElementById(idMap[section])?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function openPriceSnapshotForCategory(catCode) {
  if (props.test2) return;
  snapshotForm.value.category = catCode;
  snapshotForm.value.targetId = '';
  await switchAdminTab('control');
  await loadSnapshotTargets();
  await jumpToControl('price');
}

async function submitAnnouncement() {
  if (typeof createAdminAnnouncement !== 'function') return;
  const title = announcementForm.value.title.trim();
  const body = announcementForm.value.body.trim();
  if (!title || !body) {
    error.value = '공지 제목과 내용을 모두 입력해 주세요.';
    return;
  }
  savingAnnouncement.value = true;
  error.value = '';
  actionMessage.value = '';
  try {
    await createAdminAnnouncement({
      title,
      body,
      level: announcementForm.value.level,
      active: announcementForm.value.active,
    });
    announcementForm.value.title = '';
    announcementForm.value.body = '';
    await loadAnnouncements();
    notifyAnnouncementChange();
    actionMessage.value = '새 공지사항이 등록되었습니다.';
  } catch (e) {
    error.value = e.message || '공지사항 등록에 실패했습니다.';
  } finally {
    savingAnnouncement.value = false;
  }
}

async function handleToggleAnnouncement(ann) {
  if (typeof toggleAdminAnnouncement !== 'function') return;
  error.value = '';
  try {
    await toggleAdminAnnouncement(ann.id, !ann.active);
    await loadAnnouncements();
    notifyAnnouncementChange();
    actionMessage.value = `공지사항 상태를 '${!ann.active ? '게시 중' : '숨김'}'(으)로 변경했습니다.`;
  } catch (e) {
    error.value = e.message || '공지 상태 변경에 실패했습니다.';
  }
}

async function handleDeleteAnnouncement(id) {
  if (typeof deleteAdminAnnouncement !== 'function') return;
  error.value = '';
  try {
    await deleteAdminAnnouncement(id);
    await loadAnnouncements();
    notifyAnnouncementChange();
    actionMessage.value = '공지사항을 삭제했습니다.';
  } catch (e) {
    error.value = e.message || '공지 삭제에 실패했습니다.';
  }
}

async function submitPriceSnapshot() {
  if (typeof recordAdminPriceSnapshot !== 'function') return;
  const targetId = String(snapshotForm.value.targetId || '').trim();
  const amountKrw = Number(snapshotForm.value.amountKrw);
  const sellerName = snapshotForm.value.sellerName.trim();
  if (!targetId || !Number.isInteger(amountKrw) || amountKrw < 1000 || !sellerName) {
    error.value = '대상 ID, 올바른 가격(1,000원 이상), 판매처명을 모두 입력해 주세요.';
    return;
  }
  savingSnapshot.value = true;
  error.value = '';
  actionMessage.value = '';
  try {
    const payload = {
      category: snapshotForm.value.category,
      amount_krw: amountKrw,
      seller_name: sellerName,
      product_url: snapshotForm.value.productUrl.trim() || undefined,
    };
    if (snapshotForm.value.category === 'smartphone') {
      payload.variant_id = targetId;
    } else {
      payload.model_id = targetId;
    }
    const res = await recordAdminPriceSnapshot(payload);
    actionMessage.value = `${categoryKrLabel(snapshotForm.value.category)} #${targetId} 가격 스냅샷(${formatPrice(amountKrw)}, ${sellerName})이 기록되었습니다.`;
    if (res?.data) {
      await loadOverview();
    }
  } catch (e) {
    error.value = e.message || '가격 스냅샷 기록에 실패했습니다.';
  } finally {
    savingSnapshot.value = false;
  }
}

async function handleDeleteUser(user) {
  if (typeof deleteAdminUser !== 'function' || !user?.id) return;
  deletingUserId.value = user.id;
  error.value = '';
  actionMessage.value = '';
  try {
    await deleteAdminUser(user.id);
    confirmDeleteUserId.value = '';
    actionMessage.value = `일반 회원 '${user.email}' 계정이 안전하게 삭제되었습니다.`;
    await Promise.all([loadAdminUsers(), loadOverview()]);
  } catch (e) {
    error.value = e.message || '회원 삭제에 실패했습니다.';
  } finally {
    deletingUserId.value = '';
  }
}

async function loadCandidates() {
  const current = props.test2 ? ++candidateRequest : candidateRequest;
  loading.value = true;
  error.value = '';
  try {
    const res = await fetchAdminCandidates(filters.value);
    if (current !== candidateRequest) return;
    const data = res?.data || {};
    summary.value = data.overall_summary || null;
    if (props.test2) reportCheckedAt.value = data.checked_at || '';
    filteredTotal.value = data.filtered_total || 0;
    candidates.value = data.items || [];
    if (selectedCandidate.value) {
      const refreshed = candidates.value.find((c) => c.candidate_id === selectedCandidate.value.candidate_id);
      if (refreshed) selectedCandidate.value = refreshed;
    } else if (candidates.value.length > 0) {
      selectedCandidate.value = candidates.value[0];
    }
  } catch (e) {
    if (current === candidateRequest) error.value = e.message || '후보 목록을 불러오지 못했습니다.';
  } finally {
    if (current === candidateRequest) {
      loading.value = false;
      initialized.value = true;
    }
  }
}

async function selectKind(kind) {
  filters.value.kind = kind;
  filters.value.offset = 0;
  await loadCandidates();
}

async function applyFilters() {
  filters.value.offset = 0;
  await loadCandidates();
}

async function filterWorkspaceCandidates(fields) {
  Object.assign(filters.value, fields, { offset: 0 });
  selectedCandidate.value = null;
  reviewReason.value = '';
  await loadCandidates();
}

async function changePage(direction) {
  const nextOffset = Math.max(0, filters.value.offset + direction * filters.value.limit);
  filters.value.offset = nextOffset;
  await loadCandidates();
}

async function selectCandidate(item) {
  selectedCandidate.value = item;
  if (props.test2) reviewReason.value = '';
  actionMessage.value = '';
  error.value = '';
  try {
    const res = await fetchAdminCandidateDetail(item.candidate_id);
    if (props.test2 && selectedCandidate.value?.candidate_id !== item.candidate_id) return;
    if (res?.data?.candidate) {
      selectedCandidate.value = res.data.candidate;
    }
  } catch {
    // Keep already-loaded list item if detail refresh fails silently
  }
}

async function submitAction(action) {
  if (!selectedCandidate.value) return;
  const reason = reviewReason.value.trim();
  if (reason.length < 2) {
    error.value = '검수 사유를 2자 이상 입력해 주세요.';
    return;
  }
  submitting.value = true;
  error.value = '';
  actionMessage.value = '';
  try {
    const res = await submitCandidateReview(selectedCandidate.value.candidate_id, { action, reason });
    if (res?.data?.candidate) {
      selectedCandidate.value = res.data.candidate;
    }
    reviewReason.value = '';
    actionMessage.value = props.test2
      ? '검수 결정을 기록했습니다.'
      : `후보 검수 상태가 '${adminStatusLabel(res?.data?.candidate?.admin_review?.admin_status)}'(으)로 기록되었습니다. (운영 DB 미반영)`;
    await Promise.all([loadCandidates(), loadOverview()]);
  } catch (e) {
    error.value = e.message || '검수 상태 저장에 실패했습니다.';
  } finally {
    submitting.value = false;
  }
}

async function executeRegistration() {
  if (!selectedCandidate.value || !canRegisterSelected.value) return;
  if (props.test2 && (isOfflinePreview || !canMutate.value)) return;
  registering.value = true;
  error.value = '';
  actionMessage.value = '';
  try {
    const res = await registerAdminCandidate(selectedCandidate.value.candidate_id);
    const data = res?.data || {};
    actionMessage.value = props.test2
      ? '후보를 비공개로 등록했습니다.'
      : `후보가 DB(${data.target_table || 'smartphones'})에 성공적으로 비공개 등록되었습니다 (ID: #${data.inserted_id}).`;
    await Promise.all([loadCandidates(), loadOverview()]);
    if (data.candidate) {
      selectedCandidate.value = data.candidate;
    }
  } catch (e) {
    error.value = e.message || 'DB 등록 처리에 실패했습니다.';
  } finally {
    registering.value = false;
  }
}

async function refreshAll() {
  refreshingAll.value = true;
  try {
    await Promise.all([
      loadOverview(),
      loadCandidates(),
      loadAnnouncements(),
      activeAdminTab.value === 'control' ? loadAdminUsers() : null,
      props.test2 && activeAdminTab.value === 'operations' ? loadActivity() : null,
      props.test2 && activeAdminTab.value === 'pages' && !menuDirty.value ? loadMenu() : null,
    ]);
  } finally {
    refreshingAll.value = false;
  }
}

onMounted(async () => {
  window.addEventListener('admin-access-lost', handleAccessLost);
  if (props.initialData || props.initialAccessDenied) return;
  loading.value = true;
  try {
    const sessionRes = await fetchAdminSession();
    adminSession.value = sessionRes?.data || null;
    loadMenu();
    await Promise.all([
      loadOverview(),
      loadCandidates(),
      loadAnnouncements(),
    ]);
    await switchAdminTab(normalizedTab(route?.query.tab));
  } catch (e) {
    initialized.value = true;
    loading.value = false;
    if (e.status === 401) {
      handleAccessLost({ detail: 401 });
    } else if (e.status === 403 || e.code === 'ADMIN_REQUIRED') {
      accessDenied.value = true;
      accessDeniedMessage.value = e.message || accessDeniedMessage.value;
    } else {
      error.value = e.message || '관리자 대시보드를 초기화하지 못했습니다.';
    }
  }
});
watch(() => [props.test2, route?.query.tab], () => {
  const tab = normalizedTab(route?.query.tab);
  if (adminSession.value && tab !== activeAdminTab.value) switchAdminTab(tab);
});
onBeforeUnmount(() => window.removeEventListener('admin-access-lost', handleAccessLost));
</script>

<style scoped>
.admin-workspace { min-height:100dvh; --panel:var(--bg-surface,#0a1224); --panel-solid:var(--bg-surface,#0a1224); }
.admin-workspace[data-admin-theme="dark"] { color-scheme:dark; }
.admin-workspace[data-admin-theme="white"] { color-scheme:light; }
.admin-workspace :deep(.v-btn:not(.text-error)) { color:var(--text,#f8fafc); }
.admin-workspace :deep(.v-btn--variant-elevated),.admin-workspace :deep(.v-btn--variant-flat),.admin-workspace :deep(.v-btn--variant-tonal) { background:var(--bg-surface,#0a1224); border:1px solid var(--line2,#334155); }
.admin-workspace :deep(.v-btn.workspace-primary-action),.admin-workspace :deep(.v-btn[aria-current="page"]) { background:var(--btn-primary-bg,#0077ff); border-color:var(--btn-primary-bg,#0077ff); color:var(--btn-primary-ink,#fff); }
.admin-workspace :deep(.v-btn:not(:disabled):hover) { border-color:var(--acc,#0077ff); }
.admin-workspace :deep(.v-btn.workspace-primary-action:not(:disabled):hover) { background:var(--btn-primary-hover,#38bdf8); }
.admin-workspace :deep(.v-btn:disabled) { opacity:.45; cursor:not-allowed; }
.admin-workspace :deep(.v-btn:focus-visible),.admin-workspace select:focus-visible,.workspace-retry:focus-visible { outline:3px solid var(--acc,#0077ff); outline-offset:3px; }
.admin-workspace :deep(input[type="checkbox"]) { accent-color:var(--acc,#0077ff); }
.workspace-retry { padding:8px 12px; border:1px solid var(--line2,#334155); border-radius:8px; color:var(--text,#f8fafc); background:var(--bg-surface,#0a1224); }
.admin-workspace > .loading-status { padding:32px; }
.workspace-grid { display:grid; grid-template-columns:clamp(208px, 20%, 320px) minmax(0, 1fr); min-height:100dvh; align-items:start; }
.workspace-content { min-width:0; }
.workspace-grid > .workspace-content { padding:0 clamp(22px,3vw,56px) 48px; }
.workspace-side {
  display:flex; flex-direction:column; position:sticky; top:0; height:100dvh; overflow-y:auto;
  padding:0 clamp(16px,2vw,30px) 24px; border-right:1px solid var(--divider,var(--line)); background:var(--panel-solid,var(--panel));
}
.workspace-brand { display:flex; align-items:center; gap:12px; min-height:77px; margin-bottom:20px; border-bottom:1px solid var(--divider,var(--line)); }
.workspace-brand strong { display:block; font-size:17px; letter-spacing:-.035em; }
.workspace-mark { display:grid; place-items:center; width:38px; height:38px; border-radius:10px; background:var(--acc,#0077ff); color:white; font-size:21px; font-weight:800; }
.workspace-account { margin-top:auto; padding-top:20px; }
.workspace-account-name { border-top:1px solid var(--divider,var(--line)); padding:16px 8px 8px; overflow-wrap:anywhere; }
.workspace-account-name small,.workspace-account-name strong { display:block; }
.workspace-account-name small { color:var(--mute,var(--muted)); font-size:11px; }
.workspace-account-name strong { font-size:13px; margin-top:4px; }
.workspace-home { display:flex; justify-content:space-between; padding:10px 8px; font-size:13px; }
.workspace-toolbar { min-height:77px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; border-bottom:1px solid var(--divider,var(--line)); }
.workspace-toolbar-label { color:var(--mute,var(--muted)); font-size:13px; font-weight:650; }
.workspace-toolbar-actions { display:flex; align-items:center; gap:8px; }
.workspace-heading { display:flex; justify-content:space-between; align-items:end; flex-wrap:wrap; gap:12px; margin:28px 0 22px; }
.workspace-heading h1 { font-size:clamp(28px,3vw,40px); margin:5px 0; letter-spacing:-.05em; }
.workspace-heading p,.workspace-heading>small { font-size:13px; color:var(--mute,var(--muted)); }
.workspace-demo-note { margin:0 0 14px; padding:8px 12px; border-inline-start:3px solid #e5ad32; background:color-mix(in srgb,#e5ad32 11%,transparent); color:var(--text,var(--ink)); font-size:13px; }
.editorial-admin-link { color:var(--acc,#0077ff); display:inline-block; margin-top:8px; font-size:13px; }
.workspace-side nav { display:grid; gap:4px; }
.workspace-side button { display:flex; align-items:center; gap:12px; text-align:left; padding:10px 12px; border-radius:9px; font-size:14px; min-height:44px; }
.workspace-side button:hover { background:color-mix(in srgb,var(--acc) 10%,transparent); }
.workspace-side button[aria-current] { background:color-mix(in srgb,var(--acc) 17%,transparent); box-shadow:inset 3px 0 var(--acc); font-weight:700; }
.workspace-side .mobile-toggle { display:none; }
.menu-choice { display:inline-flex; align-items:center; gap:6px; margin:12px; }
.activity-table { width:100%; border-spacing:0 5px; font-variant-numeric:tabular-nums; }
.activity-table meter { width:min(9vw,110px); }
.operations-card select { color:var(--text,#f8fafc); background:var(--bg-surface,#0a1224); border:1px solid var(--line2,#334155); border-radius:8px; padding:8px 12px; margin:0 0 18px 8px; max-width:100%; }
.operations-card select:hover:not(:disabled) { border-color:var(--acc,#0077ff); }
.operations-card select:disabled { opacity:.55; cursor:wait; }
.operations-card option { color:var(--text,#f8fafc); background:var(--bg-surface,#0a1224); }
.operations-card option:checked { color:var(--btn-primary-ink,#fff); background:var(--btn-primary-bg,#0077ff); }
.activity-table caption { font-size:12px; color:var(--mute,var(--muted)); margin-bottom:12px; }
.activity-table th,.activity-table td { padding:8px 4px; text-align:left; font-size:12px; }
@media(max-width:760px) {
  .workspace-grid { grid-template-columns:1fr; }
  .workspace-grid > .workspace-content { padding:0 18px 36px; }
  .workspace-side { position:static; height:auto; padding:8px 16px; border-right:0; border-bottom:1px solid var(--divider,var(--line)); }
  .workspace-side .mobile-toggle { display:flex; justify-content:space-between; width:100%; }
  .workspace-brand,.workspace-account:not(.expanded),.workspace-side nav:not(.expanded) { display:none; }
  .workspace-toolbar { min-height:60px; }
  .workspace-toolbar-actions { gap:4px; }
  .workspace-heading { margin-top:20px; }
}
.admin-v2-hero {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 20px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.admin-v2-hero h1 {
  margin: 6px 0;
  font-size: clamp(24px, 3vw, 34px);
  letter-spacing: -0.04em;
}
.admin-v2-hero__sub {
  margin: 0;
  color: var(--mute, var(--muted));
  font-size: 14px;
}
.admin-v2-hero__right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.admin-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  background: var(--fill, #eef4ff);
  border: 1px solid var(--line);
  color: var(--text);
}
.admin-live-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
}

/* Centered Pill Tab Bar (Admin V2) */
.admin-v2-pillbar-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 24px;
}
.admin-v2-pillbar {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  padding: 6px;
  border-radius: 999px;
  background: var(--fill, #f1f5f9);
  border: 1px solid var(--line);
}
.admin-v2-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 16px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--text2, #475569);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
.admin-v2-pill:hover {
  color: var(--text);
}
.admin-v2-pill.active {
  background: var(--acc, #2563eb);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(37, 99, 235, 0.22);
}
.admin-v2-pill__badge {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.22);
  color: inherit;
  font-weight: 700;
}
.admin-v2-pill.active .admin-v2-pill__badge {
  background: rgba(255, 255, 255, 0.22);
}

/* KPI Grid & Cards */
.admin-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}
.admin-kpi-card {
  margin: 0 !important;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.kpi-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.kpi-head small {
  white-space: nowrap;
}
.kpi-tag {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  white-space: nowrap;
  flex-shrink: 0;
}
.v2-outline-btn {
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid var(--line2, var(--line));
  background: var(--card-inner, var(--surface));
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.v2-outline-btn:hover:not(:disabled) {
  border-color: var(--acc, #2563eb);
}
.v2-outline-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.kpi-tag--blue { background: rgba(37, 99, 235, 0.14); color: var(--acc, #2563eb); }
.kpi-tag--green { background: rgba(16, 185, 129, 0.14); color: #059669; }
.kpi-tag--indigo { background: rgba(99, 102, 241, 0.14); color: #4f46e5; }
.kpi-tag--amber { background: rgba(245, 158, 11, 0.16); color: #d97706; }

.admin-kpi-card strong {
  font-size: 26px;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.04em;
}
.admin-kpi-card span {
  font-size: 12px;
  color: var(--mute, var(--muted));
}

/* Overview & Analytics Grids */
.admin-v2-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}
.admin-v2-grid-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}
.admin-v2-card {
  margin: 0 !important;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.v2-card-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}
.v2-card-head h2 {
  margin: 0;
  font-size: 16px;
  letter-spacing: -0.02em;
}
.v2-card-head p {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--mute, var(--muted));
}
.v2-meta-pill {
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--fill2, #f4f4f5);
  border: 1px solid var(--line);
  color: var(--text2);
}

/* 7-day Vertical Bar Chart */
.v2-bar-chart {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 10px;
  align-items: end;
  min-height: 170px;
  padding-top: 10px;
}
.v2-bar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.v2-bar-val {
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.v2-bar-track {
  width: 100%;
  max-width: 34px;
  height: 110px;
  border-radius: 10px;
  background: var(--fill2, rgba(148, 163, 184, 0.14));
  display: flex;
  align-items: flex-end;
  overflow: hidden;
  padding: 3px;
}
.v2-bar-fill {
  width: 100%;
  border-radius: 7px;
  background: var(--acc, #2563eb);
  transition: height 0.25s ease;
}
.v2-bar-label {
  font-size: 11px;
  color: var(--mute, var(--muted));
  font-variant-numeric: tabular-nums;
}

/* Horizontal Progress Bars */
.v2-cat-bars {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.v2-cat-row__top {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  margin-bottom: 4px;
}
.v2-cat-row__top span {
  color: var(--mute, var(--muted));
  font-variant-numeric: tabular-nums;
}
.v2-progress-track {
  height: 8px;
  border-radius: 999px;
  background: var(--fill2, rgba(148, 163, 184, 0.16));
  overflow: hidden;
}
.v2-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--acc, #2563eb);
}

/* Rank & Activity Feeds */
.v2-rank-list,
.v2-activity-list,
.v2-announcement-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.v2-rank-list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
}
.v2-rank-num {
  width: 24px;
  height: 24px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 800;
  background: var(--acc, #2563eb);
  color: #ffffff;
  flex: none;
}
.v2-rank-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.v2-rank-info strong {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.v2-rank-info small {
  font-size: 11px;
  color: var(--mute, var(--muted));
}
.v2-rank-count {
  font-weight: 700;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.v2-activity-list li {
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
}
.v2-activity-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.v2-activity-sub {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--mute, var(--muted));
}
.rec-status-recommend { background: rgba(16, 185, 129, 0.16); color: #059669; }
.rec-status-keep { background: rgba(59, 130, 246, 0.16); color: #2563eb; }
.rec-status-no_match, .rec-status-failed { background: rgba(239, 68, 68, 0.16); color: #dc2626; }

/* Quick Actions */
.v2-quick-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.v2-quick-btn {
  text-align: left;
  padding: 11px 13px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--card-inner, var(--fill));
  color: var(--text);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.v2-quick-btn:hover {
  border-color: var(--acc, #2563eb);
  transform: translateY(-1px);
}
.v2-quick-btn strong {
  font-size: 13px;
}
.v2-quick-btn small {
  font-size: 11px;
  color: var(--mute, var(--muted));
}

/* Analytics Extras */
.v2-stat-pills {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
}
.v2-stat-pills > div {
  padding: 12px;
  border-radius: 12px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
}
.v2-stat-pills dt {
  font-size: 11px;
  color: var(--mute, var(--muted));
}
.v2-stat-pills dd {
  margin: 4px 0 0;
  font-size: 18px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.v2-usage-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.v2-usage-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--fill2);
  border: 1px solid var(--line);
  font-size: 12px;
}

/* Tables & Control Forms */
.v2-table-wrap {
  overflow-x: auto;
}
.v2-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.v2-table th,
.v2-table td {
  text-align: left;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
.v2-table th {
  font-size: 11px;
  color: var(--mute, var(--muted));
  font-weight: 700;
}
.v2-control-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.v2-control-form label {
  margin-top: 0 !important;
}
.v2-form-row-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.v2-form-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.v2-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  cursor: pointer;
}
.v2-checkbox-label input {
  width: auto !important;
  margin: 0 !important;
}
.v2-user-search {
  display: flex;
  gap: 8px;
  align-items: center;
}
.v2-user-search input {
  min-width: 190px;
}
.v2-announcement-list li {
  padding: 11px 12px;
  border-radius: 12px;
  background: var(--card-inner, var(--fill));
  border: 1px solid var(--line);
}
.v2-announcement-list li.is-inactive {
  opacity: 0.72;
}
.v2-ann-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.v2-ann-body {
  margin: 6px 0;
  font-size: 13px;
  color: var(--text2);
}
.v2-ann-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.v2-btn-pair {
  display: inline-flex;
  gap: 6px;
}
.v2-inline-btn {
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface, var(--card));
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.v2-inline-btn:hover {
  border-color: var(--acc, #2563eb);
}
.v2-inline-btn--danger {
  color: #dc2626;
  border-color: rgba(220, 38, 38, 0.35);
}
.ann-level-info { background: rgba(37, 99, 235, 0.14); color: #2563eb; }
.ann-level-notice { background: rgba(99, 102, 241, 0.16); color: #4f46e5; }
.ann-level-maintenance { background: rgba(245, 158, 11, 0.18); color: #d97706; }
.ann-active-on { background: rgba(16, 185, 129, 0.16); color: #059669; }
.ann-active-off { background: var(--fill2); color: var(--mute); }
.v2-role-user { background: var(--fill2); color: var(--text2); }

/* Existing Moderation Styles Preserved */
.moderation-subhead h2 {
  margin: 4px 0;
  font-size: 20px;
}
.moderation-subhead__desc {
  margin: 0;
  font-size: 13px;
  color: var(--mute, var(--muted));
}
.admin-kind-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}
.admin-tab-btn {
  border: 1px solid var(--border-strong, var(--line));
  background: var(--card-inner, #ffffff);
  color: var(--ink, var(--text));
  border-radius: 999px;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.admin-tab-btn.active {
  background: var(--acc, #111111);
  color: #ffffff;
  border-color: var(--acc, #111111);
}
.admin-filter-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.admin-filter-grid label {
  margin-top: 0 !important;
}
.admin-workspace-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.95fr);
  gap: 20px;
  align-items: start;
}
.admin-list-meta {
  font-size: 13px;
  color: var(--muted, var(--mute));
  margin-bottom: 12px;
}
.admin-candidate-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.admin-candidate-row {
  text-align: left;
  width: 100%;
  background: var(--card-inner, #ffffff);
  color: var(--text, #111111);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 16px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.admin-candidate-row.selected {
  border-color: var(--acc, #111111);
  background: var(--a08, #f5f5f7);
}
.row-top, .row-specs, .row-dup {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: 12px;
}
.row-title {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: baseline;
}
.dom-code {
  font-size: 12px;
  color: var(--muted, var(--mute));
}
.kind-pill, .status-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
  background: var(--fill2, #f4f4f5);
  color: var(--text, #111111);
}
.vstatus-VERIFIED { background: #e8f5e9; color: #1b5e20; }
.vstatus-REVIEW_REQUIRED { background: #fff8e1; color: #8d6e00; }
.vstatus-REJECTED { background: #fdecea; color: #b42318; }
.astatus-approved { background: var(--acc, #111111); color: #ffffff; }
.astatus-held { background: #fef3c7; color: #92400e; }
.astatus-rejected { background: #fee2e2; color: #991b1b; }
.dup-ok { color: var(--sem-ok-ink, #176b50); font-weight: 600; }
.dup-warn { color: var(--sem-err-ink, #b42318); font-weight: 700; }
.detail-spec-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
  margin: 16px 0;
  font-size: 13px;
}
.detail-spec-grid dt { color: var(--muted, var(--mute)); font-size: 11px; }
.detail-spec-grid dd { margin: 2px 0 0; font-weight: 600; }
.detail-block {
  border-top: 1px solid var(--line);
  padding-top: 14px;
  margin-top: 14px;
}
.source-list {
  padding-left: 18px;
  font-size: 12px;
  word-break: break-all;
}
.source-list a { color: var(--blue); text-decoration: underline; }
.review-history-list {
  list-style: none;
  padding: 0;
  margin: 8px 0 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.review-history-list li {
  background: var(--fill, #fafafa);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 12px;
}
.history-entry-top {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.policy-hint {
  font-size: 12px;
  color: var(--sem-warn-ink, #92400e);
  margin-bottom: 8px;
}
.reg-pill {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}
.reg-done {
  background: #ecfdf5;
  color: #065f46;
  border: 1px solid #a7f3d0;
}
.reg-ready {
  background: #eff6ff;
  color: #1e40af;
  border: 1px solid #bfdbfe;
}
.reg-not-ready {
  background: var(--fill2, #f3f4f6);
  color: var(--mute, #6b7280);
  border: 1px solid var(--line, #e5e7eb);
}
.db-registration-block {
  border: 1px solid var(--line, #e2e8f0);
  background: var(--fill, #f8fafc);
  border-radius: 12px;
  padding: 16px;
  margin-top: 16px;
}
.reg-status-box {
  border-radius: 8px;
  padding: 12px;
  margin-top: 8px;
  font-size: 13px;
}
.reg-status-done {
  background: var(--sem-ok-bg, #ecfdf5);
  border: 1px solid #10b981;
  display: flex;
  gap: 12px;
  align-items: center;
}
.reg-status-icon {
  font-size: 20px;
  color: var(--sem-ok-ink, #059669);
  font-weight: bold;
}
.reg-status-ready {
  background: var(--a08, #eff6ff);
  border: 1px solid #3b82f6;
}
.reg-status-locked {
  background: var(--card-inner, #f8fafc);
  border: 1px solid var(--line2, #cbd5e1);
}
.db-reg-btn {
  background: #0284c7 !important;
  color: #ffffff !important;
  font-weight: 600;
}
.catalog-safety-note {
  font-size: 11px;
  color: #64748b;
  margin-top: 10px;
  line-height: 1.4;
}
.admin-pagination {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}
@media (max-width: 1080px) {
  .admin-kpi-grid,
  .admin-v2-grid-3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 960px) {
  .admin-kpi-grid,
  .admin-filter-grid,
  .admin-workspace-grid,
  .admin-v2-grid-2,
  .admin-v2-grid-3,
  .v2-form-row-2 {
    grid-template-columns: 1fr;
  }
  .admin-v2-pillbar {
    border-radius: 18px;
  }
}
</style>
