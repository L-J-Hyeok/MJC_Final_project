<template>
  <section class="mypage-wrap">
    <!-- 1. Member Header -->
    <header class="page-head">
      <div>
        <h1>마이페이지</h1>
        <div class="account-meta">
          <span>{{ store.state.user?.email }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ confirmed ? '공통 성향 저장됨' : '공통 성향 미설정' }}</span>
        </div>
      </div>

      <div class="head-actions">
        <AppButton secondary type="button" @click="myDevicesRef?.openCreate?.()">+ 기기 등록</AppButton>
        <AppButton to="/recommend">AI 제품 추천 받기</AppButton>
      </div>
    </header>

    <!-- 2. Sliding Underline Tabs (anchorMotion-style, flat 1px hairline) -->
    <nav class="tabs-bar" role="tablist" aria-label="마이페이지 영역">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        :ref="el => { if (el) tabRefs[tab.key] = el }"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.key ? 'true' : 'false'"
        :class="['tab-btn', { 'is-active': activeTab === tab.key }]"
        @click="switchTab(tab.key)"
      >
        <span>{{ tab.label }}</span>
        <span v-if="tab.count != null" class="tab-count">{{ tab.count }}</span>
      </button>
      <div class="tab-indicator" :style="indicatorStyle" aria-hidden="true" />
    </nav>

    <!-- TAB 1: Overview Dashboard (1:1 Symmetrical, Flat Surfaces) -->
    <div v-show="activeTab === 'overview'" role="tabpanel">
      <section class="kpi-strip" aria-label="내 계정 요약">
        <div class="kpi-cell">
          <span>대표 스마트폰</span>
          <strong>{{ currentPhoneLabel }}</strong>
        </div>
        <div class="kpi-cell">
          <span>등록된 보유 기기</span>
          <strong>{{ ownedDevicesList.length }}대</strong>
        </div>
        <div class="kpi-cell">
          <span>최근 추천 이력</span>
          <strong>{{ historyItems.length }}건</strong>
        </div>
        <div class="kpi-cell">
          <span>비교함 · 찜목록</span>
          <strong>비교 {{ compareStore.count }}/3 · 찜 {{ savedStore.count }}</strong>
        </div>
      </section>

      <div class="overview-grid">
        <!-- Left Panel: Spotlight Owned Device + Compact Preference & History Rows -->
        <section class="panel">
          <div class="panel-head">
            <h2>현재 사용 중인 기기</h2>
            <button type="button" class="link-btn" @click="switchTab('devices')">
              전체 {{ ownedDevicesList.length }}대 관리 →
            </button>
          </div>

          <div v-if="spotlightDevice" class="hero-device">
            <div class="device-visual">
              <img
                v-if="spotlightThumb"
                :src="spotlightThumb"
                :alt="spotlightTitle"
                loading="lazy"
                decoding="async"
              />
              <v-icon v-else size="48" aria-hidden="true">{{ categoryIcon(spotlightDevice.category) }}</v-icon>
            </div>

            <div class="device-meta">
              <span class="device-tag">
                {{ isSpotlightCurrent ? '대표 스마트폰' : (categoryLabels[spotlightDevice.category] || spotlightDevice.category) }}
                · {{ spotlightDevice.product?.brand || spotlightDevice.manual_brand || '브랜드 미정' }}
              </span>
              <h3>{{ spotlightTitle }}</h3>
              <p class="spec-line">{{ spotlightSpecLine }}</p>

              <div class="device-actions">
                <AppButton :to="'/upgrade?device=' + spotlightDevice.id">유지·교체 판단</AppButton>
                <AppButton v-if="spotlightCompareRoute" secondary :to="spotlightCompareRoute">스펙 비교</AppButton>
                <div class="more-wrap" @click.stop>
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label="기기 추가 메뉴"
                    :aria-expanded="spotMenuOpen ? 'true' : 'false'"
                    @click="spotMenuOpen = !spotMenuOpen"
                  >
                    ⋯
                  </button>
                  <div v-if="spotMenuOpen" class="dropdown-menu" role="menu">
                    <button type="button" role="menuitem" @click="spotMenuOpen = false; myDevicesRef?.openEdit?.(spotlightDevice)">
                      기기 정보 수정
                    </button>
                    <button
                      v-if="spotlightDevice.category === 'smartphone' && !isSpotlightCurrent"
                      type="button"
                      role="menuitem"
                      @click="spotMenuOpen = false; myDevicesRef?.changeState?.('set_current', spotlightDevice.id)"
                    >
                      대표 기기로 지정
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="danger"
                      @click="spotMenuOpen = false; myDevicesRef?.removeDevice?.(spotlightDevice)"
                    >
                      기기 삭제
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-else class="panel-empty">
            <p>아직 등록된 기기가 없어요. 보유 중인 기기를 추가해 교체 판단과 비교에 활용해 보세요.</p>
            <AppButton secondary type="button" @click="myDevicesRef?.openCreate?.()">+ 첫 기기 등록</AppButton>
          </div>

          <div class="hair-list">
            <div class="hair-row">
              <div>
                <strong>저장된 성향</strong>
                <small v-if="form && confirmed">
                  {{ formatUsagesSummary }} · {{ spendingLabels[form.common.spending_style] || '미지정' }} · {{ formatBrandsSummary }}
                </small>
                <small v-else>아직 성향이 저장되지 않았습니다.</small>
              </div>
              <button type="button" class="link-btn" @click="openPrefsEditor">
                {{ confirmed ? '수정' : '설정 →' }}
              </button>
            </div>

            <div class="hair-row">
              <div>
                <strong>최근 추천 이력</strong>
                <small v-if="latestRec">
                  [{{ categoryLabels[latestRec.category || latestRec.input_snapshot?.category || 'smartphone'] || '스마트폰' }}]
                  {{ formatBudget(latestRec.input_snapshot?.hard) }} · {{ latestRecPicks }}
                </small>
                <small v-else>저장된 AI 추천 이력이 없습니다.</small>
              </div>
              <router-link v-if="latestRec" :to="`/recommendations/${latestRec.id}`" class="link-btn">
                {{ statusLabel(latestRec.status) }} →
              </router-link>
              <router-link v-else to="/recommend" class="link-btn">추천 받기 →</router-link>
            </div>
          </div>
        </section>

        <!-- Right Panel: Wishlist & Compare Preview + Secondary Summary -->
        <section class="panel">
          <div class="panel-head">
            <h2>비교함 · 찜목록</h2>
            <button type="button" class="link-btn" @click="switchTab('saved')">전체 보기 →</button>
          </div>

          <div class="compare-strip">
            <div class="compare-strip-text">
              <strong>비교함 {{ compareStore.count }} / 3</strong>
              <span>{{ compareStore.count ? compareStore.items.map(i => i.name).join(' · ') : '담긴 기기가 없습니다' }}</span>
            </div>
            <router-link :to="compareStore.toCompareRoute()" class="mini-btn mini-btn--primary">
              비교하기
            </router-link>
          </div>

          <p v-if="overviewCompareMsg" class="overview-msg" role="status">{{ overviewCompareMsg }}</p>

          <div v-if="savedStore.items.length" class="wish-list">
            <div v-for="item in savedStore.items.slice(0, 3)" :key="item.slug" class="wish-row">
              <div class="wish-thumb">
                <img v-if="item.thumbnailUrl" :src="item.thumbnailUrl" :alt="item.name" loading="lazy" />
                <span v-else>{{ item.categoryName || '기기' }}</span>
              </div>
              <div class="wish-meta">
                <strong>{{ item.name }}</strong>
                <small>
                  {{ item.brandName || '공식 모델' }}
                  <template v-if="item.categoryName"> · {{ item.categoryName }}</template>
                  · {{ formatKrw(item.priceKrw) }}
                </small>
              </div>
              <button
                type="button"
                :class="['mini-btn', { 'mini-btn--active': compareStore.has(item.slug) }]"
                @click="toggleOverviewCompare(item)"
              >
                {{ compareStore.has(item.slug) ? '담김' : '비교 담기' }}
              </button>
            </div>
          </div>

          <div v-else class="panel-empty">
            <p>아직 찜한 기기가 없어요. 카탈로그에서 하트를 눌러 관심 기기를 모아보세요.</p>
            <router-link to="/products" class="mini-btn">기기 둘러보기</router-link>
          </div>

          <div class="hair-list hair-list--bottom">
            <div v-if="ownedDevicesList.length > 1" class="hair-row">
              <div>
                <strong>추가 보유 기기</strong>
                <small>{{ extraDevicesSummary }}</small>
              </div>
              <button type="button" class="link-btn" @click="switchTab('devices')">보기</button>
            </div>
            <div v-else class="hair-row">
              <div>
                <strong>추천 이력 보관함</strong>
                <small>{{ historyItems.length ? `총 ${historyItems.length}건의 추천 기록 확인` : '6대 제품군 스펙·가격 비교 바로가기' }}</small>
              </div>
              <router-link :to="historyItems.length ? '/history' : '/products'" class="link-btn">
                {{ historyItems.length ? '전체 이력' : '카탈로그' }} →
              </router-link>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- TAB 2: Owned Devices Full Management (Always mounted so dialog & data sync with Overview) -->
    <div v-show="activeTab === 'devices'" role="tabpanel">
      <MyDevicesSection ref="myDevicesRef" @mutated="onDevicesMutated" />
    </div>

    <!-- TAB 3: Preferences View & Editor -->
    <div v-show="activeTab === 'prefs'" role="tabpanel">
      <section class="section-card">
        <div class="section-head">
          <h2>저장된 성향 · 스마트폰 선호</h2>
          <button
            v-if="form && confirmed && !editingProfile"
            type="button"
            class="link-btn"
            @click="editingProfile = true"
          >
            수정하기
          </button>
          <button
            v-else-if="form && confirmed && editingProfile"
            type="button"
            class="link-btn link-btn--mute"
            @click="cancelEdit"
          >
            요약으로 돌아가기
          </button>
        </div>

        <p v-if="loading" role="status">프로필을 불러오는 중입니다.</p>
        <p v-if="error" role="alert" class="auth-error">{{ error }}</p>
        <p v-if="success" role="status" class="auth-success">{{ success }}</p>
        <AppButton v-if="error" secondary :disabled="busy || loading" @click="reload">최신 정보 다시 불러오기</AppButton>

        <div v-if="form && confirmed && !editingProfile" class="pref-grid">
          <div class="pref-cell">
            <small>주요 사용 목적</small>
            <strong>{{ formatUsagesSummary }}</strong>
          </div>
          <div class="pref-cell">
            <small>구매 성향 · 이동 빈도</small>
            <strong>{{ spendingLabels[form.common.spending_style] || '미지정' }} · {{ mobilityLabels[form.common.mobility] || '선택 안 함' }}</strong>
          </div>
          <div class="pref-cell">
            <small>선호 브랜드 · 운영체제</small>
            <strong>{{ formatBrandsSummary }} · {{ osLabels[form.smartphone.preferred_os] || '선호 없음' }}</strong>
          </div>
          <div class="pref-cell">
            <small>최소 저장 용량 · 생태계</small>
            <strong>{{ form.smartphone.min_storage_gb ? (form.smartphone.min_storage_gb >= 1024 ? '1TB 이상' : `${form.smartphone.min_storage_gb}GB 이상`) : '정하지 않음' }} · {{ ecosystemLabels[form.common.ecosystem] || '선택 안 함' }}</strong>
          </div>
          <div class="pref-cell full">
            <small>중요한 항목 우선순위</small>
            <strong v-if="form.smartphone.priorities.length">
              <span class="prio-accent">1. {{ priorities[form.smartphone.priorities[0]] }}</span>
              <template v-for="(key, idx) in form.smartphone.priorities.slice(1)" :key="key">
                → {{ idx + 2 }}. {{ priorities[key] }}
              </template>
            </strong>
            <strong v-else>선호 없음</strong>
          </div>
          <div v-if="form.common.lifestyle_note" class="pref-cell full">
            <small>추가 메모</small>
            <strong class="pref-note">{{ form.common.lifestyle_note }}</strong>
          </div>
        </div>

        <form v-else-if="form" class="member-form" @submit.prevent="save">
          <fieldset :disabled="busy || loading">
            <div class="form-subblock">
              <h3>공통 성향</h3>
              <p v-if="!confirmed" class="form-guide">아직 저장한 성향이 없어요. 필수 항목부터 선택해 주세요.</p>
              <fieldset class="choice-group">
                <legend>주요 사용 목적 · 필수, 1개 이상</legend>
                <label v-for="(label,key) in usages" :key="key"><input type="checkbox" v-model="form.common.usages" :value="key">{{ label }}</label>
              </fieldset>
              <label for="spending">구매 성향 · 필수</label>
              <select id="spending" v-model="form.common.spending_style" required>
                <option value="" disabled>선택해 주세요</option>
                <option value="value">가성비 중심</option>
                <option value="balanced">균형 중심</option>
                <option value="premium">프리미엄 중심</option>
              </select>
              <div class="member-grid">
                <div>
                  <label for="mobility">이동 빈도</label>
                  <select id="mobility" v-model="form.common.mobility">
                    <option :value="null">선택 안 함</option>
                    <option value="low">낮음</option>
                    <option value="medium">보통</option>
                    <option value="high">높음</option>
                  </select>
                </div>
                <div>
                  <label for="ecosystem">사용 중인 모바일 생태계</label>
                  <select id="ecosystem" v-model="form.common.ecosystem">
                    <option :value="null">선택 안 함</option>
                    <option value="none">없음</option>
                    <option value="android">Android</option>
                    <option value="apple">Apple</option>
                    <option value="mixed">함께 사용</option>
                  </select>
                </div>
              </div>
              <label for="lifestyle">생활스타일과 추가 요구사항 · 선택</label>
              <textarea id="lifestyle" v-model="form.common.lifestyle_note" maxlength="300" rows="3" aria-describedby="note-help"></textarea>
              <small id="note-help">최대 300자. 입력한 내용을 그대로 저장하며 AI로 분석하지 않습니다.</small>
            </div>

            <div class="form-subblock">
              <h3>스마트폰 선호</h3>
              <fieldset class="choice-group">
                <legend>선호 브랜드 · 선택</legend>
                <label><input v-model="form.smartphone.preferred_brands" type="checkbox" value="samsung">삼성</label>
                <label><input v-model="form.smartphone.preferred_brands" type="checkbox" value="apple">애플</label>
              </fieldset>
              <div class="member-grid">
                <div>
                  <label for="profile-min-storage">평소 필요한 최소 저장 용량</label>
                  <select id="profile-min-storage" v-model="form.smartphone.min_storage_gb">
                    <option :value="null">정하지 않음</option>
                    <option :value="128">128GB 이상</option>
                    <option :value="256">256GB 이상</option>
                    <option :value="512">512GB 이상</option>
                    <option :value="1024">1TB 이상</option>
                  </select>
                </div>
                <div>
                  <label for="os">선호 운영체제</label>
                  <select id="os" v-model="form.smartphone.preferred_os">
                    <option :value="null">선호 없음</option>
                    <option value="android">Android</option>
                    <option value="ios">iOS</option>
                  </select>
                </div>
              </div>
              <fieldset class="choice-group">
                <legend>중요한 항목 · 선택 순서대로 최대 3개</legend>
                <label v-for="(label,key) in priorities" :key="key">
                  <input v-model="form.smartphone.priorities" type="checkbox" :value="key" :disabled="form.smartphone.priorities.length>=3 && !form.smartphone.priorities.includes(key)">{{ label }}
                </label>
              </fieldset>
              <p class="prio-preview">우선순위: {{ form.smartphone.priorities.map(k=>priorities[k]).join(' → ') || '선호 없음' }}</p>
              <small>순서를 바꾸려면 선택을 해제한 뒤 원하는 순서로 다시 선택하세요.</small>
            </div>

            <p class="form-foot-note">이번 구매의 예산과 필수 조건은 추천 요청 단계에서 별도로 입력합니다.</p>
            <div class="member-actions">
              <AppButton type="submit" :loading="busy" :disabled="busy || conflict">확인하고 저장</AppButton>
              <AppButton secondary type="button" @click="reload">저장된 정보 다시 불러오기</AppButton>
            </div>
          </fieldset>
        </form>
      </section>
    </div>

    <!-- TAB 4: Saved Wishlist + Price Trends + Recommendation History -->
    <div v-show="activeTab === 'saved'" role="tabpanel" class="saved-layout">
      <SavedDevicesSection />

      <section class="section-card">
        <div class="section-head">
          <h2>최근 추천 이력</h2>
          <router-link to="/history" class="link-btn">전체 보기</router-link>
        </div>

        <p v-if="historyLoading" class="feed-empty">추천 이력을 불러오는 중이에요...</p>
        <div v-else-if="!historyItems.length" class="feed-empty">
          <p>아직 저장된 AI 추천 이력이 없어요.</p>
          <router-link to="/recommend" class="link-btn">첫 AI 추천 받기 →</router-link>
        </div>
        <div v-else class="feed-list">
          <router-link
            v-for="rec in historyItems.slice(0, 5)"
            :key="rec.id"
            :to="`/recommendations/${rec.id}`"
            class="feed-item"
          >
            <div class="feed-meta">
              <span :class="rec.status === 'keep' ? 'feed-status-keep' : 'feed-status-ok'">{{ statusLabel(rec.status) }}</span>
              <span>{{ formatDate(rec.created_at) }}</span>
            </div>
            <div class="feed-title">{{ formatBudget(rec.input_snapshot?.hard?.budget_max_krw) }} · {{ formatUsages(rec.input_snapshot?.hard?.usages) }}</div>
            <div class="feed-picks">
              <template v-if="rec.status === 'recommend' && rec.items?.length">
                {{ rec.items.map(i => i.product?.model_name || '스마트폰').join(', ') }}
              </template>
              <template v-else-if="rec.status === 'keep'">현재 기기 유지 권장</template>
              <template v-else>조건에 맞는 후보가 없었습니다</template>
            </div>
          </router-link>
        </div>
      </section>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useStore } from 'vuex'
import AppButton from '../components/AppButton.vue'
import MyDevicesSection from '../components/profile/MyDevicesSection.vue'
import SavedDevicesSection from '../components/profile/SavedDevicesSection.vue'
import { useCompareStore, useSavedStore } from '../composables/useCatalogStore'
import { useMemberApi, memberMessage } from '../composables/useMemberApi'
import { createRecommendationApi } from '../api/recommendations'

const api = useMemberApi()
const recApi = createRecommendationApi(api)
const route = useRoute()
const store = useStore()
const savedStore = useSavedStore()
const compareStore = useCompareStore()

const myDevicesRef = ref(null)
const activeTab = ref('overview')
const tabRefs = reactive({})
const indicatorStyle = ref({ width: '0px', transform: 'translateX(0px)', opacity: 0 })
const spotMenuOpen = ref(false)
const overviewCompareMsg = ref('')

const form = ref(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const success = ref('')
const confirmed = ref(false)
const conflict = ref(false)
const editingProfile = ref(false)

const historyItems = ref([])
const historyLoading = ref(false)

const usages = { communication:'연락·소통',video:'영상 시청',coding:'코딩',gaming:'게임',camera:'사진·영상 촬영',work:'업무' }
const priorities = { battery:'배터리',camera:'카메라',performance:'성능',portability:'휴대성',display:'화면' }
const spendingLabels = { value:'가성비 중심', balanced:'균형 중심', premium:'프리미엄 중심' }
const mobilityLabels = { low:'낮음', medium:'보통', high:'높음' }
const ecosystemLabels = { none:'없음', android:'Android', apple:'Apple', mixed:'함께 사용' }
const osLabels = { android:'Android', ios:'iOS' }
const brandLabels = { samsung:'삼성', apple:'Apple' }
const categoryLabels = { smartphone:'스마트폰', laptop:'노트북', tablet:'태블릿', smartwatch:'스마트워치', watch:'스마트워치', earbuds:'무선이어폰', speaker:'스피커' }
let baseline = ''

const ownedDevicesList = computed(() => myDevicesRef.value?.devices || [])

const tabs = computed(() => [
  { key: 'overview', label: '요약 대시보드', count: null },
  { key: 'devices', label: '보유 기기', count: ownedDevicesList.value.length },
  { key: 'prefs', label: '내 성향 설정', count: null },
  { key: 'saved', label: '비교함 · 찜목록', count: savedStore.count }
])

function syncIndicator() {
  const el = tabRefs[activeTab.value]
  if (!el) return
  indicatorStyle.value = {
    width: `${el.offsetWidth}px`,
    transform: `translateX(${el.offsetLeft}px)`,
    opacity: 1
  }
}

function switchTab(key) {
  if (!['overview', 'devices', 'prefs', 'saved'].includes(key)) return
  activeTab.value = key
  spotMenuOpen.value = false
  nextTick(syncIndicator)
}

function syncTabFromHash(hash) {
  if (hash === '#my-devices') switchTab('devices')
  else if (hash === '#saved-devices') switchTab('saved')
  else if (hash === '#preferences') switchTab('prefs')
}

function openPrefsEditor() {
  if (confirmed.value) editingProfile.value = true
  switchTab('prefs')
}

const currentPhoneLabel = computed(() => {
  const curId = myDevicesRef.value?.offer?.current_device?.owned_device_id
  const cur = ownedDevicesList.value.find(d => String(d.id) === String(curId))
  if (cur) return cur.product?.model_name || cur.manual_model_name || '지정됨'
  const firstPhone = ownedDevicesList.value.find(d => d.category === 'smartphone')
  return firstPhone ? (firstPhone.product?.model_name || firstPhone.manual_model_name || '등록됨') : '미지정'
})

const spotlightDevice = computed(() => myDevicesRef.value?.orderedDevices?.[0] || ownedDevicesList.value[0] || null)
const isSpotlightCurrent = computed(() => {
  const d = spotlightDevice.value
  if (!d) return false
  return String(myDevicesRef.value?.offer?.current_device?.owned_device_id) === String(d.id)
})
const spotlightThumb = computed(() => {
  const d = spotlightDevice.value
  return d ? (myDevicesRef.value?.deviceThumbUrl?.(d) || null) : null
})
const spotlightTitle = computed(() => {
  const d = spotlightDevice.value
  if (!d) return ''
  return d.product?.model_name || d.manual_model_name || '모델명 정보 없음'
})
const spotlightSpecLine = computed(() => {
  const d = spotlightDevice.value
  if (!d) return ''
  const parts = [
    d.product?.domestic_model_number || d.product?.model_number || d.manual_model_number || null,
    (d.product?.storage_gb ?? d.manual_storage_gb) ? `${d.product?.storage_gb ?? d.manual_storage_gb}GB` : null,
    d.product?.ram_gb ? `${d.product.ram_gb}GB RAM` : null,
    d.product?.color || null
  ].filter(Boolean)
  return parts.join(' · ') || (d.source === 'manual' ? '수동 등록 기기' : '카탈로그 등록 기기')
})
const spotlightCompareRoute = computed(() => {
  const d = spotlightDevice.value
  return d ? (myDevicesRef.value?.compareRouteFor?.(d) || null) : null
})
const extraDevicesSummary = computed(() => {
  const extras = (myDevicesRef.value?.orderedDevices || ownedDevicesList.value).slice(1)
  if (!extras.length) return ''
  const names = extras.slice(0, 2).map(d => d.product?.model_name || d.manual_model_name || '기기')
  const tail = extras.length > 2 ? ` 외 ${extras.length - 2}대` : ''
  return `${names.join(', ')}${tail} 등록됨`
})

const latestRec = computed(() => historyItems.value[0] || null)
const latestRecPicks = computed(() => {
  const rec = latestRec.value
  if (!rec) return ''
  if (rec.status === 'recommend' && rec.items?.length) {
    return rec.items.map(i => i.product?.model_name || '스마트폰').slice(0, 2).join(', ')
  }
  return statusLabel(rec.status)
})

const formatUsagesSummary = computed(() => {
  const list = form.value?.common?.usages || []
  return list.length ? list.map(k => usages[k] || k).join(', ') : '미지정'
})

const formatBrandsSummary = computed(() => {
  const list = form.value?.smartphone?.preferred_brands || []
  return list.length ? list.map(k => brandLabels[k] || k).join(', ') : '선호 없음'
})

function categoryIcon(category) {
  return ({ smartphone:'mdi-cellphone',laptop:'mdi-laptop',tablet:'mdi-tablet',watch:'mdi-watch',smartwatch:'mdi-watch',earbuds:'mdi-headphones',speaker:'mdi-speaker' })[category] || 'mdi-devices'
}

function toggleOverviewCompare(item) {
  overviewCompareMsg.value = compareStore.toggleFromSaved(item)
}

function formatKrw(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) <= 0) {
    return '가격 정보 없음'
  }
  return `${Math.round(Number(value)).toLocaleString('ko-KR')}원`
}

function apply(p) {
  form.value = {
    expected_version: p.version,
    common: { usages:[], spending_style:'', mobility:null, ecosystem:null, lifestyle_note:null, ...p.common },
    smartphone: { preferred_brands:[], priorities:[], preferred_os:null, min_storage_gb:null, ...p.smartphone }
  }
  confirmed.value = !!p.confirmed_at
  baseline = JSON.stringify(form.value)
  conflict.value = false
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    apply((await api('/api/profile')).data)
  } catch (e) {
    error.value = memberMessage(e)
  } finally {
    loading.value = false
  }
}

async function loadHistory() {
  historyLoading.value = true
  try {
    const res = await recApi.history()
    historyItems.value = Array.isArray(res?.data) ? res.data : []
  } catch (_) {
    historyItems.value = []
  } finally {
    historyLoading.value = false
  }
}

function reload() {
  if (form.value && JSON.stringify(form.value) !== baseline && !window.confirm('입력 중인 내용을 버리고 저장된 정보를 불러올까요?')) return
  success.value = ''
  load()
}

function cancelEdit() {
  if (baseline) form.value = JSON.parse(baseline)
  error.value = ''
  editingProfile.value = false
}

async function onDevicesMutated() {
  try {
    const latest = (await api('/api/profile')).data
    if (!form.value || JSON.stringify(form.value) === baseline) {
      apply(latest)
    } else {
      form.value.expected_version = latest.version
    }
  } catch (_) {}
}

async function save() {
  if (busy.value || conflict.value) return
  error.value = ''
  success.value = ''
  if (!form.value.common.usages.length) {
    error.value = '주요 사용 목적을 1개 이상 선택해 주세요.'
    return
  }
  busy.value = true
  try {
    const body = JSON.parse(JSON.stringify(form.value))
    body.common.lifestyle_note = body.common.lifestyle_note?.trim() || null
    apply((await api('/api/profile', { method:'PUT', body })).data)
    success.value = '프로필을 저장했어요.'
    editingProfile.value = false
  } catch (e) {
    error.value = memberMessage(e)
    conflict.value = e.code === 'PROFILE_CHANGED'
  } finally {
    busy.value = false
  }
}

function statusLabel(status) {
  return ({ recommend:'추천 완료', keep:'현재 기기 유지 권장', no_match:'조건 불일치', clarify:'추가 확인 필요', defer:'보류' })[status] || status
}

function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(d)
}

function formatBudget(krwOrHard) {
  if (krwOrHard && typeof krwOrHard === 'object') {
    if (krwOrHard.budget_unlimited) return '예산 무제한'
    return formatBudget(krwOrHard.budget_max_krw)
  }
  const n = Number(krwOrHard)
  if (!Number.isFinite(n) || n <= 0) return '예산 미지정'
  return n >= 10000 ? `최대 ${Math.round(n / 10000)}만원` : `${n.toLocaleString('ko-KR')}원`
}

function formatUsages(list) {
  if (!Array.isArray(list) || !list.length) return '일반 사용'
  return list.slice(0, 2).map(k => usages[k] || k).join('·')
}

function onDocClick() {
  spotMenuOpen.value = false
}

watch(() => route.hash, (h) => syncTabFromHash(h))
watch(activeTab, () => nextTick(syncIndicator))
watch(ownedDevicesList, () => nextTick(syncIndicator))

onMounted(() => {
  syncTabFromHash(route.hash)
  load()
  loadHistory()
  nextTick(syncIndicator)
  if (typeof window !== 'undefined') window.addEventListener('resize', syncIndicator)
  if (typeof document !== 'undefined') document.addEventListener('click', onDocClick)
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('resize', syncIndicator)
  if (typeof document !== 'undefined') document.removeEventListener('click', onDocClick)
})
</script>

<style scoped>
.mypage-wrap {
  max-width: 1160px;
  margin: 0 auto;
  padding: 32px 24px 72px;
}

.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}

.page-head h1 {
  font-size: 27px;
  font-weight: 750;
  letter-spacing: -0.03em;
  color: var(--text, #111827);
  margin: 0;
}

.account-meta {
  margin-top: 5px;
  font-size: 13.5px;
  color: var(--mute, #6b7280);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.head-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

/* anchorMotion Sliding Underline Tabs */
.tabs-bar {
  position: relative;
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--line, #e5e7eb);
  margin-bottom: 22px;
  overflow-x: auto;
}

.tab-btn {
  position: relative;
  padding: 11px 16px;
  border: 0;
  background: transparent;
  color: var(--mute, #6b7280);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.18s ease;
}

.tab-btn:hover {
  color: var(--text, #111827);
}

.tab-btn.is-active {
  color: var(--text, #111827);
}

.tab-count {
  margin-left: 4px;
  font-size: 12px;
  font-weight: 700;
  color: var(--acc2, #1d6ef5);
}

.tab-indicator {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--acc, #1d6ef5);
  border-radius: 2px;
  transition:
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

/* Flat 4-Col KPI Strip */
.kpi-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 12px;
  margin-bottom: 20px;
}

.kpi-cell {
  padding: 14px 18px;
  border-right: 1px solid var(--line, #e5e7eb);
}

.kpi-cell:last-child {
  border-right: 0;
}

.kpi-cell span {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
}

.kpi-cell strong {
  display: block;
  margin-top: 3px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text, #111827);
  overflow-wrap: anywhere;
}

/* 1:1 Symmetrical Overview Panels */
.overview-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  align-items: stretch;
}

.panel,
.section-card {
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 12px;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel-head,
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.panel-head h2,
.section-head h2 {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text, #111827);
  margin: 0;
}

.link-btn {
  font-size: 13px;
  font-weight: 600;
  color: var(--acc2, #1d6ef5);
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
}

.link-btn:hover { text-decoration: underline; }
.link-btn--mute { color: var(--mute, #6b7280); }

/* Hero Device Spotlight inside Overview */
.hero-device {
  display: grid;
  grid-template-columns: 124px 1fr;
  gap: 18px;
  align-items: center;
}

.device-visual {
  width: 124px;
  height: 124px;
  border-radius: 11px;
  background: var(--card-inner, #f8fafc);
  border: 1px solid var(--line, #e5e7eb);
  display: grid;
  place-items: center;
  padding: 10px;
}

.device-visual img {
  max-width: 100%;
  max-height: 102px;
  object-fit: contain;
}

.device-tag {
  font-size: 12px;
  font-weight: 600;
  color: var(--acc2, #1d6ef5);
}

.device-meta h3 {
  font-size: 20px;
  font-weight: 750;
  letter-spacing: -0.03em;
  color: var(--text, #111827);
  margin: 2px 0 5px;
}

.spec-line {
  font-size: 13px;
  color: var(--mute, #6b7280);
  margin: 0;
}

.device-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.more-wrap {
  position: relative;
  margin-left: auto;
}

.icon-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid var(--line2, #d1d5db);
  background: var(--card, #ffffff);
  color: var(--text2, #374151);
  font-size: 16px;
  cursor: pointer;
}

.icon-btn:hover {
  border-color: var(--acc, #1d6ef5);
}

.dropdown-menu {
  position: absolute;
  right: 0;
  top: 38px;
  min-width: 146px;
  background: var(--card, #ffffff);
  border: 1px solid var(--line2, #d1d5db);
  border-radius: 10px;
  padding: 4px;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.14);
  z-index: 25;
}

.dropdown-menu button {
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text, #111827);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.dropdown-menu button:hover {
  background: var(--fill, #f1f5f9);
}

.dropdown-menu button.danger {
  color: #dc2626;
}

.hair-list {
  border-top: 1px solid var(--line, #e5e7eb);
}

.hair-list--bottom {
  margin-top: auto;
}

.hair-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.hair-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.hair-row strong {
  display: block;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text, #111827);
}

.hair-row small {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
  margin-top: 2px;
}

.compare-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border-radius: 9px;
  background: var(--fill, #f4f6f9);
  border: 1px solid var(--line, #e5e7eb);
}

.compare-strip-text {
  min-width: 0;
  flex: 1;
}

.compare-strip-text strong {
  display: block;
  font-size: 13px;
  color: var(--text, #111827);
}

.compare-strip-text span {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.overview-msg {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--acc3-ink, #c2410c);
  margin: 0;
}

.wish-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.wish-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.wish-thumb {
  width: 44px;
  height: 44px;
  border-radius: 9px;
  background: var(--card-inner, #f8fafc);
  border: 1px solid var(--line, #e5e7eb);
  display: grid;
  place-items: center;
  flex-shrink: 0;
  overflow: hidden;
}

.wish-thumb img {
  width: 34px;
  height: 34px;
  object-fit: contain;
}

.wish-thumb span {
  font-size: 11px;
  color: var(--mute, #6b7280);
}

.wish-meta {
  min-width: 0;
  flex: 1;
}

.wish-meta strong {
  display: block;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text, #111827);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wish-meta small {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid var(--line2, #d1d5db);
  background: var(--card, #ffffff);
  color: var(--text2, #374151);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
}

.mini-btn--primary,
.mini-btn--active {
  background: var(--acc, #1d6ef5);
  border-color: var(--acc, #1d6ef5);
  color: #ffffff;
}

.panel-empty {
  padding: 18px 16px;
  border-radius: 10px;
  border: 1px dashed var(--line2, #d1d5db);
  background: var(--fill, #f8fafc);
  text-align: center;
  font-size: 13px;
  color: var(--mute, #6b7280);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

/* Tab 3 Preferences */
.pref-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px 28px;
}

.pref-cell {
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line, #e5e7eb);
}

.pref-cell.full {
  grid-column: 1 / -1;
  border-bottom: 0;
  padding-bottom: 0;
}

.pref-cell small {
  display: block;
  font-size: 12px;
  color: var(--mute, #6b7280);
  margin-bottom: 4px;
}

.pref-cell strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--text, #111827);
}

.pref-note {
  font-weight: 450 !important;
  color: var(--text2, #374151) !important;
}

.prio-accent {
  color: var(--acc3-ink, #d9531e);
  font-weight: 700;
}

.form-subblock {
  margin-top: 18px;
  padding-top: 18px;
  border-top: 1px solid var(--line, #e5e7eb);
}

.form-subblock:first-child {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.form-subblock h3 {
  font-size: 16px;
  font-weight: 700;
  color: var(--text, #111827);
  margin-bottom: 8px;
}

.form-guide {
  font-size: 13.5px;
  color: var(--mute, #6b7280);
  margin-bottom: 10px;
}

.choice-group label {
  display: inline-flex !important;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 6px 13px;
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 9px;
  background: var(--frag, #ffffff);
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text, #111111);
  cursor: pointer;
}

.choice-group label:has(input:checked) {
  background: var(--a15, #eef2ff);
  border-color: var(--acc, #1d6ef5);
  font-weight: 650;
}

.prio-preview,
.form-foot-note {
  margin-top: 10px;
  font-size: 13.5px;
  color: var(--text2, #374151);
}

.member-actions {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--line, #e5e7eb);
}

/* Tab 4 Saved + History 2-Column Layout */
.saved-layout {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 20px;
  align-items: start;
}

.feed-list {
  border-top: 1px solid var(--line, #e5e7eb);
}

.feed-item {
  display: block;
  padding: 13px 0;
  border-bottom: 1px solid var(--line, #e5e7eb);
  text-decoration: none;
  color: inherit;
}

.feed-item:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.feed-item:hover .feed-title {
  color: var(--acc2, #1d6ef5);
}

.feed-meta {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--mute, #6b7280);
  margin-bottom: 4px;
}

.feed-status-keep { color: var(--acc3-ink, #d9531e); font-weight: 650; }
.feed-status-ok { color: var(--acc2, #1d6ef5); font-weight: 650; }

.feed-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text, #111827);
}

.feed-picks {
  font-size: 12.5px;
  color: var(--mute, #6b7280);
  margin-top: 3px;
}

.feed-empty {
  font-size: 13.5px;
  color: var(--mute, #6b7280);
  padding: 12px 0 4px;
}

@media (max-width: 960px) {
  .overview-grid,
  .saved-layout {
    grid-template-columns: 1fr;
  }
  .kpi-strip {
    grid-template-columns: repeat(2, 1fr);
  }
  .kpi-cell {
    border-right: 0;
    border-bottom: 1px solid var(--line, #e5e7eb);
  }
  .kpi-cell:nth-last-child(-n+2) {
    border-bottom: 0;
  }
}

@media (max-width: 600px) {
  .mypage-wrap { padding: 24px 16px 64px; }
  .hero-device { grid-template-columns: 96px 1fr; }
  .device-visual { width: 96px; height: 96px; }
  .pref-grid { grid-template-columns: 1fr; }
}
</style>
