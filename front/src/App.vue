<template>
  <v-app :data-home-theme="themeStore.current">
    <a href="#main-content" class="skip-link">본문으로 건너뛰기</a>

    <header
      v-if="!isAdminWorkspace"
      class="site-header is-home-shell"
      :class="{ 'is-full-bleed-header': isFullBleed }"
      :data-home-theme="themeStore.current"
    >
      <div class="header-inner">
        <router-link to="/" class="brand" aria-label="기기로운 홈">
          <span class="brand-mark">g.</span>기기로운
        </router-link>

        <nav class="desktop-nav" aria-label="주 메뉴">
          <!-- 1. 전체 ▾ (클릭 시 /products 전체 카탈로그 + 마우스 오버/포커스 시 5대 제품군 드롭다운) -->
          <div
            class="nav-dropdown"
            :class="{ 'is-open': catalogMenuOpen }"
            @mouseenter="openNavDropdown('catalog')"
            @mouseleave="catalogMenuOpen = false"
            @focusin="openNavDropdown('catalog')"
            @focusout="onNavDropdownFocusOut($event, 'catalog')"
          >
            <router-link
              to="/products"
              class="nav-dropdown__trigger"
              :class="{ 'is-nav-active': route.path === '/products' }"
              :aria-expanded="catalogMenuOpen ? 'true' : 'false'"
            >
              <span>전체</span>
              <svg
                class="nav-dropdown__caret"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </router-link>

            <div class="nav-dropdown__menu" role="menu" aria-label="카테고리별 전체 모델 바로가기">
              <router-link
                v-for="cat in catalogCategories"
                :key="cat.label"
                :to="cat.to"
                class="nav-dropdown__item"
                :class="{ 'is-cat-active': isCatalogCatActive(cat.key) }"
                role="menuitem"
                @click="catalogMenuOpen = false"
              >
                <span class="nav-dropdown__item-label">{{ cat.label }}</span>
                <small class="nav-dropdown__item-sub">{{ cat.sub }}</small>
              </router-link>
            </div>
          </div>

          <!-- 2. AI 추천 ▾ (AI 제품 추천 · 업그레이드 통합 드롭다운) -->
          <div
            v-if="aiNavigation.length"
            class="nav-dropdown"
            :class="{ 'is-open': aiMenuOpen }"
            @mouseenter="openNavDropdown('ai')"
            @mouseleave="aiMenuOpen = false"
            @focusin="openNavDropdown('ai')"
            @focusout="onNavDropdownFocusOut($event, 'ai')"
          >
            <router-link
              :to="aiNavigation[0].to"
              class="nav-dropdown__trigger"
              :class="{ 'is-nav-active': isAiNavActive }"
              :aria-expanded="aiMenuOpen ? 'true' : 'false'"
            >
              <span>AI 추천</span>
              <svg
                class="nav-dropdown__caret"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </router-link>

            <div class="nav-dropdown__menu" role="menu" aria-label="AI 추천 및 업그레이드 바로가기">
              <router-link
                v-for="item in aiNavigation"
                :key="item.to"
                :to="item.to"
                class="nav-dropdown__item"
                :class="{ 'is-cat-active': isAiItemActive(item.to) }"
                role="menuitem"
                @click="aiMenuOpen = false"
              >
                <span class="nav-dropdown__item-label">{{ item.label }}</span>
                <small class="nav-dropdown__item-sub">{{ item.sub }}</small>
              </router-link>
            </div>
          </div>

          <!-- 3. 단독 서비스 메뉴 (제품 스펙 비교 · PC-FIT) -->
          <router-link
            v-for="n in standaloneNavigation"
            :key="n.to"
            :to="n.to"
            class="desktop-nav__link"
          >
            <span>{{ n.label }}</span>
            <span v-if="n.badge" class="nav-badge">{{ n.badge }}</span>
          </router-link>

          <!-- 4. 소식 ▾ (휴대폰 이야기 · IT 뉴스 · 공지사항 통합 드롭다운) -->
          <div
            class="nav-dropdown"
            :class="{ 'is-open': communityMenuOpen }"
            @mouseenter="openNavDropdown('community')"
            @mouseleave="communityMenuOpen = false"
            @focusin="openNavDropdown('community')"
            @focusout="onNavDropdownFocusOut($event, 'community')"
          >
            <router-link
              :to="boards.community.path"
              class="nav-dropdown__trigger"
              :class="{ 'is-nav-active': isCommunityNavActive }"
              :aria-expanded="communityMenuOpen ? 'true' : 'false'"
            >
              <span>소식</span>
              <svg
                class="nav-dropdown__caret"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </router-link>

            <div class="nav-dropdown__menu" role="menu" aria-label="휴대폰 이야기, IT 뉴스, 공지사항 바로가기">
              <router-link
                v-for="board in communityNavItems"
                :key="board.path"
                :to="board.path"
                class="nav-dropdown__item"
                :class="{ 'is-cat-active': isBoardActive(board.path) }"
                role="menuitem"
                @click="communityMenuOpen = false"
              >
                <span class="nav-dropdown__item-label">{{ board.title }}</span>
                <small class="nav-dropdown__item-sub">{{ board.sub }}</small>
              </router-link>
            </div>
          </div>
        </nav>

        <div class="header-actions">
          <!-- 로그인 / 회원가입 / 추천 시작하기 통합 드롭다운 -->
          <div
            ref="accountDropdownRef"
            class="nav-dropdown account-dropdown"
            :class="{ 'is-open': accountMenuOpen }"
            @mouseenter="onAccountEnter"
            @mouseleave="onAccountLeave"
            @focusin="accountMenuOpen = true"
            @focusout="onAccountFocusOut"
          >
            <button
              type="button"
              class="account-dropdown__trigger"
              :aria-expanded="accountMenuOpen ? 'true' : 'false'"
              aria-haspopup="menu"
              @click="toggleAccountMenu"
            >
              <span class="account-dropdown__dot" :class="{ 'is-auth': !!store.state.user }" aria-hidden="true"></span>
              <span>{{ store.state.user ? `${store.state.user.name || store.state.user.email}님` : '시작하기 · 로그인' }}</span>
              <svg
                class="nav-dropdown__caret"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            <div class="nav-dropdown__menu account-dropdown__menu" role="menu" aria-label="추천 및 계정 메뉴">
              <router-link
                to="/recommend"
                class="nav-dropdown__item account-dropdown__cta"
                role="menuitem"
                @click="closeAccountMenu"
              >
                <span class="nav-dropdown__item-label">AI 추천 시작하기</span>
                <small class="nav-dropdown__item-sub">맞춤 제품 추천</small>
              </router-link>

              <template v-if="!store.state.user">
                <router-link
                  to="/login"
                  class="nav-dropdown__item"
                  role="menuitem"
                  @click="closeAccountMenu"
                >
                  <span class="nav-dropdown__item-label">로그인</span>
                  <small class="nav-dropdown__item-sub">내 계정 접속</small>
                </router-link>
                <router-link
                  to="/register"
                  class="nav-dropdown__item"
                  role="menuitem"
                  @click="closeAccountMenu"
                >
                  <span class="nav-dropdown__item-label">회원가입</span>
                  <small class="nav-dropdown__item-sub">프로필·보유기기 저장</small>
                </router-link>
              </template>

              <template v-else>
                <router-link
                  v-if="store.state.isAdmin"
                  to="/admin"
                  class="nav-dropdown__item account-dropdown__admin"
                  role="menuitem"
                  @click="closeAccountMenu"
                >
                  <span class="nav-dropdown__item-label">관리자 대시보드</span>
                  <small class="nav-dropdown__item-sub">통합 통계 · 공지 · 검수 관리</small>
                </router-link>
                <router-link
                  to="/profile"
                  class="nav-dropdown__item"
                  role="menuitem"
                  @click="closeAccountMenu"
                >
                  <span class="nav-dropdown__item-label">마이페이지 · 보유 기기</span>
                  <small class="nav-dropdown__item-sub">성향 · 등록 기기 관리</small>
                </router-link>
                <router-link
                  to="/history"
                  class="nav-dropdown__item"
                  role="menuitem"
                  @click="closeAccountMenu"
                >
                  <span class="nav-dropdown__item-label">추천 이력</span>
                  <small class="nav-dropdown__item-sub">지난 추천 결과</small>
                </router-link>
                <button
                  type="button"
                  class="nav-dropdown__item account-dropdown__logout"
                  role="menuitem"
                  :disabled="loggingOut"
                  @click="logout"
                >
                  <span class="nav-dropdown__item-label">{{ loggingOut ? '로그아웃 중…' : '로그아웃' }}</span>
                </button>
              </template>
            </div>
          </div>

          <!-- Uiverse DARK / WHITE 테마 스위치 (네비바 맨 오른쪽 고정) -->
          <div
            class="theme-control"
            role="group"
            aria-label="Spotlight 테마 전환"
          >
            <span class="theme-control__label">
              {{ themeStore.isWhite ? 'WHITE' : 'DARK' }}
            </span>
            <label
              class="uiverse-switch"
              :title="themeStore.isWhite ? 'Spotlight Blue 다크 모드로 전환' : 'Spotlight White 라이트 모드로 전환'"
            >
              <input
                type="checkbox"
                class="uiverse-switch__input"
                :checked="themeStore.isWhite"
                aria-label="다크/화이트 테마 토글"
                @change="themeStore.toggleTheme()"
              />
              <span class="uiverse-switch__slider">
                <span class="uiverse-switch__stars" aria-hidden="true">
                  <span class="star star--1"></span>
                  <span class="star star--2"></span>
                  <span class="star star--3"></span>
                </span>
                <span class="uiverse-switch__clouds" aria-hidden="true"></span>
                <span class="uiverse-switch__knob" aria-hidden="true">
                  <span class="crater crater--1"></span>
                  <span class="crater crater--2"></span>
                </span>
              </span>
            </label>
          </div>

          <v-btn
            class="menu-toggle"
            variant="text"
            :aria-expanded="menu"
            aria-controls="mobile-menu"
            :aria-label="menu ? '메뉴 닫기' : '메뉴 열기'"
            @click="menu = !menu"
          >
            <v-icon :icon="menu ? 'mdi-close' : 'mdi-menu'" />
          </v-btn>
        </div>
      </div>

      <!-- 메인페이지 네비바 하단 공지사항 티커 (오른쪽 → 왼쪽 순차 흐름) -->
      <div
        v-if="showHomeNoticeTicker"
        class="home-notice-ticker"
        role="region"
        aria-label="공지사항 안내"
      >
        <div class="home-notice-ticker__inner">
          <router-link to="/notices" class="home-notice-ticker__label">
            <v-icon icon="mdi-bullhorn-outline" size="15" aria-hidden="true" />
            <span>공지사항</span>
          </router-link>
          <div class="home-notice-ticker__viewport">
            <div
              class="home-notice-ticker__track"
              :style="{ '--marquee-duration': `${noticeTickerDuration}s` }"
            >
              <router-link
                v-for="(notice, idx) in publicAnnouncements"
                :key="notice.id || idx"
                to="/notices"
                class="home-notice-ticker__item"
              >
                <span
                  class="home-notice-ticker__badge"
                  :class="`is-${notice.level || 'info'}`"
                >
                  {{ announcementLevelLabel(notice.level) }}
                </span>
                <span class="home-notice-ticker__title">{{ notice.title }}</span>
                <span
                  v-if="idx < publicAnnouncements.length - 1"
                  class="home-notice-ticker__sep"
                  aria-hidden="true"
                >·</span>
              </router-link>
            </div>
          </div>
        </div>
      </div>

      <!-- 모바일 드로어 메뉴 -->
      <nav
        v-if="menu"
        id="mobile-menu"
        class="mobile-nav"
        aria-label="모바일 메뉴"
        @keydown.esc="closeMenu"
      >
        <div class="mobile-nav__group">
          <small class="mobile-nav__heading">카테고리별 전체 모델</small>
          <router-link
            v-for="cat in catalogCategories"
            :key="cat.label"
            :to="cat.to"
          >
            {{ cat.label }} ({{ cat.sub }})
          </router-link>
        </div>
        <div v-if="aiNavigation.length" class="mobile-nav__group">
          <small class="mobile-nav__heading">AI 추천</small>
          <router-link
            v-for="item in aiNavigation"
            :key="item.to"
            :to="item.to"
            @click="closeMenu"
          >
            {{ item.label }}
          </router-link>
        </div>
        <div v-if="standaloneNavigation.length" class="mobile-nav__group">
          <small class="mobile-nav__heading">비교 · 확장</small>
          <router-link
            v-for="n in standaloneNavigation"
            :key="n.to"
            :to="n.to"
            @click="closeMenu"
          >
            {{ n.label }} <template v-if="n.badge">· {{ n.badge }}</template>
          </router-link>
        </div>
        <div class="mobile-nav__group">
          <small class="mobile-nav__heading">소식</small>
          <router-link
            v-for="board in communityNavItems"
            :key="board.path"
            :to="board.path"
            @click="closeMenu"
          >
            {{ board.title }}
          </router-link>
        </div>
        <div class="mobile-nav__group">
          <small class="mobile-nav__heading">계정 · 시작</small>
          <router-link to="/recommend">AI 추천 시작하기</router-link>
          <template v-if="!store.state.user">
            <router-link to="/login">로그인</router-link>
            <router-link to="/register">회원가입</router-link>
          </template>
          <template v-else>
            <router-link v-if="store.state.isAdmin" to="/admin">관리자 대시보드</router-link>
            <router-link to="/profile">마이페이지 · 보유 기기 ({{ store.state.user.name || store.state.user.email }})</router-link>
            <router-link to="/history">추천 이력</router-link>
            <button type="button" class="mobile-logout-btn" @click="logout">로그아웃</button>
          </template>
        </div>
      </nav>
    </header>

    <v-main>
      <div
        v-if="!isFullBleed && !isAdminWorkspace && route.path !== boards.notices.path && activeAnnouncement && !announcementDismissed"
        class="site-announcement-bar"
        :class="`is-${activeAnnouncement.level || 'info'}`"
        role="status"
      >
        <div class="site-announcement-bar__inner section-wrap">
          <span class="site-announcement-bar__badge">{{ announcementLevelLabel(activeAnnouncement.level) }}</span>
          <strong class="site-announcement-bar__title">{{ activeAnnouncement.title }}</strong>
          <span class="site-announcement-bar__body">{{ activeAnnouncement.body }}</span>
          <router-link to="/notices" class="announcement-link">공지사항</router-link>
          <button
            type="button"
            class="site-announcement-bar__close"
            aria-label="공지 닫기"
            @click="announcementDismissed = true"
          >
            ✕
          </button>
        </div>
      </div>
      <p v-if="logoutError" class="auth-error section-wrap" role="alert">{{ logoutError }}</p>
      <div id="main-content" tabindex="-1">
        <StatusPanel
          v-if="renderError"
          error
          title="화면을 표시하지 못했어요"
          description="홈으로 이동하거나 페이지를 새로고침해 주세요."
        />
        <router-view v-else />
      </div>
    </v-main>

    <footer v-if="!isFullBleed && !isAdminWorkspace" class="site-footer">
      <div class="site-footer__inner">
        <div class="site-footer__brand">
          <router-link to="/" class="brand">기기로운</router-link>
          <p>더 많은 선택보다, 나에게 맞는 선택.</p>
        </div>
        <nav class="site-footer__nav" aria-label="하단 메뉴">
          <div>
            <h2>서비스</h2>
            <ul>
              <li><router-link to="/products">전체 기기 탐색</router-link></li>
              <li><router-link to="/compare">제품 스펙 비교</router-link></li>
              <li><router-link to="/profile">마이페이지 · 보유 기기</router-link></li>
              <li><router-link to="/history">추천 이력</router-link></li>
              <li><router-link to="/pc">조립 PC · 예정</router-link></li>
            </ul>
          </div>
          <div>
            <h2>소식</h2>
            <ul>
              <li v-for="board in boards" :key="board.path"><router-link :to="board.path">{{ board.title }}</router-link></li>
            </ul>
          </div>
        </nav>
        <small class="site-footer__caption">스마트폰 AI 추천 · 6대 제품군 스펙 비교 플랫폼</small>
      </div>
    </footer>

    <CompareTray v-if="!isAdminWorkspace" />
  </v-app>
</template>

<script setup>
import { computed, ref, watch, onErrorCaptured, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useStore } from 'vuex'
import { useRouter, useRoute } from 'vue-router'
import { authMessage } from './api/messages'
import { fetchPublicAnnouncements, fetchMenu, menuOptions } from './api/admin'
import { boards } from './data/editorial'
import { useHomeTheme } from './composables/useHomeTheme.js'
import StatusPanel from './components/StatusPanel.vue'
import CompareTray from './components/layout/CompareTray.vue'
import './styles/home-theme.css'

const store = useStore()
const router = useRouter()
const route = useRoute()
const themeStore = useHomeTheme()

const loggingOut = ref(false)
const logoutError = ref('')
const menu = ref(false)
const catalogMenuOpen = ref(false)
const aiMenuOpen = ref(false)
const communityMenuOpen = ref(false)
const accountMenuOpen = ref(false)
const accountPinned = ref(false)
const accountDropdownRef = ref(null)
const renderError = ref(false)
const publicAnnouncements = ref([])
const activeAnnouncement = ref(null)
const announcementDismissed = ref(false)

function announcementLevelLabel(level) {
  if (level === 'maintenance') return '점검'
  if (level === 'notice') return '중요'
  return '안내'
}

async function loadPublicAnnouncement() {
  try {
    const res = await fetchPublicAnnouncements()
    const items = Array.isArray(res?.data) ? res.data.filter((item) => item && item.title) : []
    publicAnnouncements.value = items
    const next = items[0] || null
    if (!next || next.id !== activeAnnouncement.value?.id) {
      announcementDismissed.value = false
    }
    activeAnnouncement.value = next
  } catch {
    // Non-critical public announcement banner
  }
}

const isFullBleed = computed(() => Boolean(route.meta?.fullBleed))
const isAdminWorkspace = computed(() => Boolean(route.meta?.adminWorkspace))
const showHomeNoticeTicker = computed(
  () => route.path === '/' && publicAnnouncements.value.length > 0,
)
const noticeTickerDuration = computed(() => {
  const totalChars = publicAnnouncements.value.reduce(
    (sum, item) => sum + String(item.title || '').length + 8,
    0,
  )
  return Math.max(18, Math.min(54, Math.round(totalChars * 0.42)))
})

const communityNavItems = [
  { ...boards.community, sub: '구매 가이드 · 사용 팁' },
  { ...boards.news, sub: '신제품 · 업계 소식' },
  { ...boards.notices, sub: '서비스 안내 · 점검' },
]

function isBoardActive(path) {
  return route.path === path || route.path.startsWith(path + '/')
}

const isCommunityNavActive = computed(() =>
  communityNavItems.some((board) => isBoardActive(board.path)),
)

const catalogCategories = [
  { key: '', to: '/products', label: '전체 기기 보기', sub: '6개 제품군 통합' },
  { key: 'smartphone', to: { path: '/products', query: { category: 'smartphone' } }, label: '스마트폰', sub: 'AI 추천 · 비교' },
  { key: 'tablet', to: { path: '/products', query: { category: 'tablet' } }, label: '태블릿', sub: '스펙 비교' },
  { key: 'laptop', to: { path: '/products', query: { category: 'laptop' } }, label: '노트북', sub: '스펙 비교' },
  { key: 'smartwatch', to: { path: '/products', query: { category: 'smartwatch' } }, label: '스마트워치', sub: '스펙 비교' },
  { key: 'audio', to: { path: '/products', query: { category: 'audio' } }, label: '오디오', sub: '이어버드 · 스피커' },
]

function isCatalogCatActive(catKey) {
  if (route.path !== '/products') return false
  const qCat = String(route.query?.category || '')
  if (catKey === 'audio') {
    return qCat === 'audio' || qCat === 'earbuds' || qCat === 'speaker'
  }
  return qCat === catKey
}

const AI_NAV_SUBS = {
  '/recommend': '맞춤 제품 추천',
  '/upgrade': '교체 · 유지 판단',
}
const AI_NAV_PATHS = Object.keys(AI_NAV_SUBS)

const visibleMenu = ref(menuOptions.map(item => item.to))
const navigation = computed(() => menuOptions.filter(item => visibleMenu.value.includes(item.to)))
const aiNavigation = computed(() =>
  navigation.value
    .filter((item) => AI_NAV_PATHS.includes(item.to))
    .map((item) => ({ ...item, sub: AI_NAV_SUBS[item.to] || '' })),
)
const standaloneNavigation = computed(() =>
  navigation.value.filter((item) => !AI_NAV_PATHS.includes(item.to)),
)

function isAiItemActive(path) {
  if (path === '/recommend') {
    return route.path === '/recommend' || route.path.startsWith('/recommendations/')
  }
  return route.path === path
}

const isAiNavActive = computed(() => aiNavigation.value.some((item) => isAiItemActive(item.to)))
function updateMenu(event) { visibleMenu.value = event.detail }
async function refreshMenu() {
  if (document.visibilityState === 'hidden') return
  try { visibleMenu.value = (await fetchMenu()).data } catch { /* Preserve last known menu on transient failure. */ }
}
onMounted(async () => {
  window.addEventListener('admin-navigation-saved', updateMenu)
  window.addEventListener('focus', refreshMenu)
  document.addEventListener('visibilitychange', refreshMenu)
  try { visibleMenu.value = (await fetchMenu()).data } catch { /* Keep default links while offline. */ }
})
onBeforeUnmount(() => {
  window.removeEventListener('admin-navigation-saved', updateMenu)
  window.removeEventListener('focus', refreshMenu)
  document.removeEventListener('visibilitychange', refreshMenu)
})

async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  logoutError.value = ''
  accountMenuOpen.value = false
  try {
    await store.dispatch('logout')
    await router.replace('/login')
  } catch (e) {
    logoutError.value = authMessage(e)
  } finally {
    loggingOut.value = false
  }
}

function closeAllNavDropdowns() {
  catalogMenuOpen.value = false
  aiMenuOpen.value = false
  communityMenuOpen.value = false
}

function openNavDropdown(name) {
  catalogMenuOpen.value = name === 'catalog'
  aiMenuOpen.value = name === 'ai'
  communityMenuOpen.value = name === 'community'
}

function onNavDropdownFocusOut(e, name) {
  const currentTarget = e.currentTarget
  const related = e.relatedTarget
  if (currentTarget && related && typeof currentTarget.contains === 'function' && currentTarget.contains(related)) {
    return
  }
  if (name === 'catalog') catalogMenuOpen.value = false
  else if (name === 'ai') aiMenuOpen.value = false
  else if (name === 'community') communityMenuOpen.value = false
}

function onAccountEnter() {
  accountMenuOpen.value = true
}

function onAccountLeave() {
  if (!accountPinned.value) {
    accountMenuOpen.value = false
  }
}

function toggleAccountMenu() {
  if (!accountPinned.value) {
    accountPinned.value = true
    accountMenuOpen.value = true
    return
  }
  closeAccountMenu()
}

function closeAccountMenu() {
  accountMenuOpen.value = false
  accountPinned.value = false
  if (
    typeof document !== 'undefined' &&
    accountDropdownRef.value &&
    document.activeElement &&
    accountDropdownRef.value.contains(document.activeElement)
  ) {
    document.activeElement.blur?.()
  }
}

function onAccountFocusOut(e) {
  const currentTarget = e.currentTarget
  const related = e.relatedTarget
  if (currentTarget && related && typeof currentTarget.contains === 'function' && currentTarget.contains(related)) {
    return
  }
  closeAccountMenu()
}

function onDocumentClick(e) {
  if (!accountMenuOpen.value) return
  if (accountDropdownRef.value && !accountDropdownRef.value.contains(e.target)) {
    closeAccountMenu()
  }
}

function onDocumentKeyDown(e) {
  if (e.key === 'Escape') {
    closeAllNavDropdowns()
    closeAccountMenu()
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('click', onDocumentClick)
    document.addEventListener('keydown', onDocumentKeyDown)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('admin-announcements-updated', loadPublicAnnouncement)
  }
  loadPublicAnnouncement()
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', onDocumentClick)
    document.removeEventListener('keydown', onDocumentKeyDown)
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('admin-announcements-updated', loadPublicAnnouncement)
  }
})

function closeMenu() {
  menu.value = false
  nextTick(() => {
    if (typeof document !== 'undefined') {
      document.querySelector('.menu-toggle')?.focus()
    }
  })
}

watch(
  () => route.query?.theme,
  (q) => {
    if (q === 'white' || q === 'dark') {
      themeStore.setTheme(q)
    }
  },
  { immediate: true },
)

watch(
  () => route.path,
  async () => {
    menu.value = false
    closeAllNavDropdowns()
    closeAccountMenu()
    renderError.value = false
    if (!route.meta?.fullBleed && typeof document !== 'undefined') {
      document.documentElement.classList.remove('snap-lock')
    }
    await nextTick()
    if (typeof document !== 'undefined') {
      const tag = document.activeElement?.tagName
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        document.getElementById('main-content')?.focus()
      }
    }
  },
)

onErrorCaptured(() => {
  renderError.value = true
  return false
})
</script>

<style scoped>
/* Full-bleed header on HomeView (/) so WebGL Aura Ribbon shines through */
.site-header.is-full-bleed-header {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 70;
}

/* Scoped Dark/White Header adaptation across all pages */
.site-header.is-home-shell {
  z-index: 70;
  background: var(--header-bg);
  border-bottom-color: var(--divider);
  color: var(--text);
}

.site-header.is-home-shell .brand {
  color: var(--text);
}

.site-header.is-home-shell .brand-mark {
  background: var(--acc);
  color: #ffffff;
}

.site-header.is-home-shell .desktop-nav,
.site-header.is-home-shell .desktop-nav a {
  color: var(--text2);
  font-weight: 600;
}

.site-header.is-home-shell .desktop-nav a:hover,
.site-header.is-home-shell .desktop-nav .router-link-active,
.site-header.is-home-shell .desktop-nav .is-board-active,
.site-header.is-home-shell .nav-dropdown__trigger.is-nav-active {
  color: var(--text);
  font-weight: 600;
}

.site-header.is-home-shell .desktop-nav .router-link-active,
.site-header.is-home-shell .desktop-nav .is-board-active,
.site-header.is-home-shell .nav-dropdown__trigger.is-nav-active {
  box-shadow: inset 0 -2px 0 var(--acc);
}

.header-inner {
  max-width: 1400px;
  padding: 10px 24px;
  gap: 16px;
}

.desktop-nav {
  display: flex;
  align-items: center;
  gap: clamp(12px, 1.35vw, 20px);
  font-size: 14px;
  white-space: nowrap;
}
.announcement-link { white-space:nowrap; text-decoration:underline; font-size:12px; }

.desktop-nav__link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 38px;
  white-space: nowrap;
}

.desktop-nav__link--notices {
  position: relative;
  padding-inline-start: 12px;
}

.desktop-nav__link--notices::before {
  content: '';
  position: absolute;
  inset-inline-start: 0;
  height: 16px;
  border-inline-start: 1px solid var(--divider, var(--line));
}

.nav-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(36, 89, 219, 0.12);
  color: #2459db;
  line-height: 1.2;
}

.site-header.is-home-shell .nav-badge {
  background: var(--acc3-soft, var(--a15));
  color: var(--acc3-ink, var(--acc2));
  border: 1px solid var(--acc3-border, var(--a25));
}

/* 전체 ▾ Hover Dropdown */
.nav-dropdown {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.nav-dropdown__trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 38px;
  font-weight: 700;
  padding: 6px 4px;
  white-space: nowrap;
}

.nav-dropdown__caret {
  transition: transform 0.2s ease;
}

.nav-dropdown.is-open .nav-dropdown__caret {
  transform: rotate(180deg);
}

.nav-dropdown__menu {
  position: absolute;
  top: calc(100% + 6px);
  left: -8px;
  min-width: 228px;
  padding: 8px;
  border-radius: 14px;
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.12);
  box-shadow: 0 18px 40px -12px rgba(15, 23, 42, 0.22);
  display: flex;
  flex-direction: column;
  gap: 2px;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateY(4px);
  transition:
    opacity 0.12s ease,
    transform 0.12s ease,
    visibility 0.12s ease;
  z-index: 120;
}

.nav-dropdown__menu::before {
  content: '';
  position: absolute;
  top: -10px;
  left: 0;
  right: 0;
  height: 10px;
}

.site-header.is-home-shell .nav-dropdown__menu {
  background: var(--dropdown-bg, rgba(10, 20, 38, 0.97));
  border-color: var(--line2);
  box-shadow: var(--shadow);
}

.nav-dropdown.is-open .nav-dropdown__menu {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transform: translateY(0);
}

#main-content:focus {
  outline: none;
}

.nav-dropdown__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 13px !important;
  border-radius: 9px;
  font-size: 14.5px;
  font-weight: 600;
  color: #111111;
  text-decoration: none;
  background: transparent;
  border: 0;
  width: 100%;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.site-header.is-home-shell .nav-dropdown__item {
  color: var(--text);
  box-shadow: none !important;
}

.nav-dropdown__item:hover,
.site-header.is-home-shell .nav-dropdown__item.is-cat-active {
  background: var(--a15);
  color: var(--acc2) !important;
}

.nav-dropdown__item-sub {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--mute);
}

/* Header Actions */
.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  white-space: nowrap;
  flex-shrink: 0;
}

/* Account & Start Consolidated Dropdown */
.account-dropdown__trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 38px;
  max-width: 220px;
  padding: 0 15px;
  border-radius: 999px;
  border: 1px solid var(--line2);
  background: var(--card-inner);
  color: var(--text);
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.18s ease, background 0.18s ease;
}

.account-dropdown__trigger > span:not(.account-dropdown__dot) {
  overflow: hidden;
  text-overflow: ellipsis;
}

.account-dropdown__trigger:hover,
.account-dropdown.is-open .account-dropdown__trigger {
  border-color: var(--acc);
  background: var(--a08);
}

.account-dropdown__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--acc3, var(--acc));
  flex-shrink: 0;
}

.account-dropdown__dot.is-auth {
  background: #10b981;
}

.account-dropdown__menu {
  left: auto;
  right: 0;
  min-width: 244px;
}

.site-header.is-home-shell .account-dropdown__cta {
  background: var(--acc);
  color: #ffffff !important;
  margin-bottom: 4px;
}

.site-header.is-home-shell .account-dropdown__cta .nav-dropdown__item-sub {
  color: rgba(255, 255, 255, 0.84);
}

.site-header.is-home-shell .account-dropdown__cta:hover {
  background: var(--acc2);
  color: #ffffff !important;
}

.site-header.is-home-shell .account-dropdown__logout {
  border-top: 1px solid var(--line);
  margin-top: 4px;
  padding-top: 10px !important;
  color: var(--sem-err-ink, #dc2626);
}

/* Uiverse Theme Switch */
.theme-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 5px 3px 9px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.05);
  border: 1px solid rgba(15, 23, 42, 0.1);
}

.site-header.is-home-shell .theme-control {
  background: var(--card-inner);
  border-color: var(--card-border);
}

.theme-control__label {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  min-width: 38px;
  text-align: center;
}

.uiverse-switch {
  position: relative;
  display: inline-block;
  width: 52px;
  height: 26px;
  cursor: pointer;
  user-select: none;
}

.uiverse-switch__input {
  opacity: 0;
  width: 0;
  height: 0;
  position: absolute;
}

.uiverse-switch__slider {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #05070a 0%, #0d1b36 55%, #004e98 100%);
  border: 1px solid rgba(0, 150, 255, 0.45);
  overflow: hidden;
  transition:
    background 0.4s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.4s ease;
  box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.55);
}

.uiverse-switch__knob {
  position: absolute;
  top: 2px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #e2e8f0;
  box-shadow:
    inset -3px -2px 0 0 #94a3b8,
    0 0 8px rgba(0, 150, 255, 0.55);
  transition:
    transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1),
    background-color 0.35s ease,
    box-shadow 0.35s ease;
}

.crater {
  position: absolute;
  background: #94a3b8;
  border-radius: 50%;
  transition: opacity 0.25s ease;
}

.crater--1 {
  width: 4px;
  height: 4px;
  top: 4px;
  left: 9px;
}

.crater--2 {
  width: 3px;
  height: 3px;
  top: 11px;
  left: 5px;
}

.uiverse-switch__stars {
  position: absolute;
  inset: 0;
  transition:
    transform 0.35s ease,
    opacity 0.35s ease;
}

.star {
  position: absolute;
  background: #ffffff;
  border-radius: 50%;
  box-shadow: 0 0 4px #60bfff;
}

.star--1 {
  width: 2.5px;
  height: 2.5px;
  top: 6px;
  right: 11px;
}

.star--2 {
  width: 2px;
  height: 2px;
  top: 14px;
  right: 18px;
}

.star--3 {
  width: 2px;
  height: 2px;
  top: 10px;
  right: 6px;
}

.uiverse-switch__clouds {
  position: absolute;
  bottom: -10px;
  left: 8px;
  width: 20px;
  height: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 8px -2px 0 2px rgba(255, 255, 255, 0.75);
  opacity: 0;
  transform: translateY(6px);
  transition:
    opacity 0.35s ease,
    transform 0.35s ease;
}

.uiverse-switch__input:checked + .uiverse-switch__slider {
  background: linear-gradient(135deg, #0077ff 0%, #38bdf8 60%, #bae6fd 100%);
  border-color: rgba(0, 119, 255, 0.45);
}

.uiverse-switch__input:checked + .uiverse-switch__slider .uiverse-switch__knob {
  transform: translateX(24px);
  background: #fde047;
  box-shadow:
    0 0 10px 2px rgba(250, 204, 21, 0.85),
    inset 0 0 0 2px #fef08a;
}

.uiverse-switch__input:checked + .uiverse-switch__slider .crater,
.uiverse-switch__input:checked + .uiverse-switch__slider .uiverse-switch__stars {
  opacity: 0;
}

.uiverse-switch__input:checked + .uiverse-switch__slider .uiverse-switch__clouds {
  opacity: 1;
  transform: translateY(-9px);
}

/* Mobile Nav */
.mobile-nav {
  gap: 12px;
}

.site-header.is-home-shell .mobile-nav {
  background: var(--bg);
  border-top-color: var(--line);
  color: var(--text);
  max-height: calc(100dvh - 72px);
  overflow-y: auto;
}

.mobile-nav__notices {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  border-radius: 8px;
  background: var(--a10);
  font-weight: 650;
}

.mobile-nav__group {
  display: flex;
  flex-direction: column;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
}

.mobile-nav__heading {
  font-size: 11px;
  font-weight: 700;
  color: #71717a;
  padding: 6px 12px;
  text-transform: uppercase;
}

.mobile-logout-btn {
  text-align: left;
  padding: 12px;
  background: transparent;
  border: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

@media (min-width: 1281px) and (max-width: 1400px) {
  .header-inner {
    gap: 12px;
    padding-inline: 18px;
  }
  .desktop-nav {
    gap: 10px;
    font-size: 13px;
  }
  .account-dropdown__trigger {
    max-width: 154px;
    padding-inline: 11px;
    font-size: 13px;
  }
  .header-actions {
    gap: 8px;
  }
}

@media (max-width: 1280px) {
  .desktop-nav,
  .account-dropdown {
    display: none !important;
  }
  .header-actions {
    margin-inline-start: auto;
  }
  .menu-toggle {
    display: inline-flex !important;
  }
}

.account-dropdown__admin {
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
  margin-bottom: 4px;
  padding-bottom: 10px;
}

.site-announcement-bar {
  background: var(--fill, #eef4ff);
  border-bottom: 1px solid var(--line, rgba(148, 163, 184, 0.28));
  color: var(--text, #0f172a);
  font-size: 13px;
}
.site-announcement-bar.is-notice {
  background: color-mix(in srgb, var(--acc, #2563eb) 10%, var(--bg, #ffffff));
}
.site-announcement-bar.is-maintenance {
  background: rgba(245, 158, 11, 0.14);
}
.site-announcement-bar__inner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 8px;
  padding-bottom: 8px;
  flex-wrap: wrap;
}
.site-announcement-bar__badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: var(--acc, #2563eb);
  color: #ffffff;
}
.site-announcement-bar.is-maintenance .site-announcement-bar__badge {
  background: #d97706;
}
.site-announcement-bar__title {
  font-weight: 700;
}
.site-announcement-bar__body {
  color: var(--text2, #475569);
  flex: 1 1 200px;
}
.site-announcement-bar__close {
  border: 0;
  background: transparent;
  color: var(--mute, #64748b);
  cursor: pointer;
  padding: 2px 6px;
  font-size: 12px;
}

/* 메인페이지 네비바 하단 공지사항 티커 (오른쪽 → 왼쪽 순차 스크롤) */
.home-notice-ticker {
  border-top: 1px solid var(--divider);
  background: color-mix(in srgb, var(--header-bg) 88%, var(--acc) 4%);
  color: var(--text);
}

.home-notice-ticker__inner {
  max-width: 1400px;
  margin: 0 auto;
  padding: 6px 24px;
  display: flex;
  align-items: center;
  gap: 14px;
}

.home-notice-ticker__label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--a15);
  border: 1px solid var(--a25);
  color: var(--acc2);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background 0.16s ease, border-color 0.16s ease;
}

.home-notice-ticker__label:hover {
  background: var(--a25);
  border-color: var(--acc);
}

.home-notice-ticker__viewport {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
}

.home-notice-ticker__track {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  padding-left: 100%;
  will-change: transform;
  animation: homeNoticeMarquee var(--marquee-duration, 24s) linear infinite;
}

.home-notice-ticker__viewport:hover .home-notice-ticker__track,
.home-notice-ticker__viewport:focus-within .home-notice-ticker__track {
  animation-play-state: paused;
}

.home-notice-ticker__item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text2);
  transition: color 0.15s ease;
}

.home-notice-ticker__item:hover {
  color: var(--text);
}

.home-notice-ticker__badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: var(--acc);
  color: #ffffff;
  line-height: 1.4;
}

.home-notice-ticker__badge.is-maintenance {
  background: #d97706;
}

.home-notice-ticker__badge.is-notice {
  background: var(--acc3, #f97316);
}

.home-notice-ticker__title {
  letter-spacing: -0.01em;
}

.home-notice-ticker__sep {
  margin: 0 24px;
  color: var(--mute);
  opacity: 0.7;
}

@keyframes homeNoticeMarquee {
  0% {
    transform: translate3d(0, 0, 0);
  }
  100% {
    transform: translate3d(-100%, 0, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .home-notice-ticker__track {
    padding-left: 0;
    animation: none;
  }
}

@media (max-width: 800px) {
  .home-notice-ticker__inner {
    padding: 6px 16px;
    gap: 10px;
  }
}

.site-footer {
  display: block;
  max-width: none;
  margin: 0;
  padding: 0;
}

.site-footer__inner {
  width: min(100%, 1240px);
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
  align-items: start;
  gap: 28px 32px;
  margin-inline: auto;
  padding: 36px 32px 24px;
}

.site-footer__brand .brand {
  width: fit-content;
  color: var(--text, var(--ink));
}

.site-footer__nav {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 12px 24px;
}

.site-footer__nav h2 {
  color: var(--text, var(--ink));
  font-size: 13px;
  font-weight: 750;
  margin-bottom: 8px;
}

.site-footer__nav ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.site-footer__nav a {
  display: block;
  width: fit-content;
  padding-block: 5px;
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.site-footer__nav a:hover,
.site-footer__nav .router-link-exact-active {
  color: var(--acc, var(--blue));
}

.site-footer .site-footer__caption {
  grid-column: 1 / -1;
  margin: 0;
  padding-top: 14px;
  border-top: 1px solid var(--divider, var(--line));
  font-size: 12px;
}

@media (max-width: 700px) {
  .site-announcement-bar__inner {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    gap: 7px;
  }

  .site-announcement-bar__title {
    overflow-wrap: anywhere;
  }

  .site-announcement-bar__body {
    display: none;
  }

  .site-footer__inner {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
    padding: 24px 22px 20px;
  }

  .site-footer__nav a {
    padding-block: 8px;
  }
}
</style>
