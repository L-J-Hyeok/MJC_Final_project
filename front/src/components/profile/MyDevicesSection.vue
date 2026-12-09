<template>
  <section id="my-devices" class="section-card my-devices-section">
    <div class="section-head">
      <div>
        <h2>내 보유 기기 <span v-if="devices.length" class="head-count">{{ devices.length }}</span></h2>
        <p class="section-sub">보유 중인 기기를 등록하고 유지·교체 판단과 스펙 비교로 바로 연결하세요.</p>
      </div>
      <div class="head-actions">
        <AppButton :disabled="busy || loading || !loaded" @click="start()">+ 기기 등록</AppButton>
        <AppButton secondary :disabled="busy || loading" @click="load">새로고침</AppButton>
      </div>
    </div>

    <p v-if="loading" role="status" class="status-msg">보유 기기를 불러오는 중입니다.</p>
    <p v-if="error" role="alert" class="auth-error">{{ error }}</p>
    <p v-if="success" role="status" class="auth-success">{{ success }}</p>

    <UpgradeNotice v-if="offer" class="profile-upgrade-notice" :offer="offer" :busy="busy || loading" @action="changeState" />

    <div v-if="loaded && !devices.length && !error" class="devices-empty">
      <v-icon size="40" aria-hidden="true">mdi-devices</v-icon>
      <h3>아직 등록된 기기가 없어요</h3>
      <p>지금 쓰는 스마트폰부터 태블릿·노트북까지 모델을 검색하거나 직접 입력해 보세요.</p>
      <AppButton :disabled="busy || loading" @click="start()">첫 기기 등록</AppButton>
    </div>

    <div v-if="devices.length" class="devices-stack" :aria-busy="loading">
      <!-- Current primary smartphone spotlight (or first registered device) -->
      <article
        v-for="d in orderedDevices"
        :key="d.id"
        :class="['device-entry', { 'is-spotlight': isSpotlight(d) }]"
        :aria-labelledby="'device-title-'+d.id"
      >
        <template v-if="isSpotlight(d)">
          <div class="spotlight">
            <div class="phone-frame">
              <img
                v-if="deviceThumbUrl(d)"
                :src="deviceThumbUrl(d)"
                :alt="title(d)"
                loading="lazy"
                decoding="async"
              />
              <v-icon v-else size="68" aria-hidden="true">{{ deviceIcon(d.category) }}</v-icon>
            </div>

            <div class="spotlight-info">
              <span class="device-tag">
                {{ current(d) ? '현재 사용 중인 대표 스마트폰' : (categories[d.category] || d.category) }}
                · {{ d.product?.brand || d.manual_brand || '제조사 정보 없음' }}
              </span>
              <h3 :id="'device-title-'+d.id">{{ d.product?.model_name || d.manual_model_name || '모델명 정보 없음' }}</h3>
              <p class="spotlight-sub">
                {{ d.source==='manual'?'수동 등록 · 미검증 정보':'카탈로그 연결' }} · {{ registeredDate(d.created_at) }} 등록
              </p>

              <dl class="spec-rows">
                <div class="spec-row">
                  <dt>모델번호</dt>
                  <dd>{{ d.product?.domestic_model_number || d.product?.model_number || d.manual_model_number || '정보 없음' }}</dd>
                </div>
                <div v-if="['smartphone','laptop','tablet','pc','ssd'].includes(d.category)" class="spec-row">
                  <dt>저장 용량</dt>
                  <dd>{{ capacity(d.product?.storage_gb ?? d.manual_storage_gb) }}</dd>
                </div>
                <div v-if="d.product" class="spec-row">
                  <dt>RAM / 색상</dt>
                  <dd>{{ capacity(d.product.ram_gb) }} / {{ d.product.color || '정보 없음' }}</dd>
                </div>
                <div class="spec-row">
                  <dt>등록일</dt>
                  <dd>{{ registeredDate(d.created_at) }}</dd>
                </div>
              </dl>

              <details v-if="Object.keys(d.manual_specs_json || {}).length" class="device-details">
                <summary>직접 입력한 사양</summary>
                <dl class="spec-rows">
                  <div v-for="(value,key) in d.manual_specs_json" :key="key" class="spec-row">
                    <dt>{{ specs[key]?.label || key }}</dt>
                    <dd>{{ value ?? '정보 없음' }}</dd>
                  </div>
                </dl>
              </details>

              <p class="device-source-note">
                {{ d.source==='manual'?'입력한 사양은 성능·호환성 판정에 사용하지 않아요.':d.product?.verified?'호환성은 별도로 확인해 주세요.':'모델 정보 확인이 필요해요.' }}
              </p>

              <div class="spotlight-actions">
                <AppButton :to="'/upgrade?device='+d.id">유지·교체 판단</AppButton>
                <AppButton v-if="compareRouteFor(d)" secondary :to="compareRouteFor(d)">스펙 비교</AppButton>
                <AppButton secondary :disabled="busy || loading" :aria-label="title(d)+' 수정'" @click="start(d)">수정</AppButton>
                <AppButton secondary :disabled="busy || loading" :aria-label="title(d)+' 삭제'" @click="remove(d)">삭제</AppButton>
                <AppButton
                  v-if="d.category==='smartphone' && !current(d)"
                  secondary
                  :disabled="busy || loading"
                  @click="changeState('set_current',d.id)"
                >
                  대표 스마트폰으로 지정
                </AppButton>
              </div>
            </div>
          </div>
        </template>

        <!-- Compact hairline row for additional owned devices -->
        <template v-else>
          <div class="device-row">
            <div class="device-thumb">
              <img
                v-if="deviceThumbUrl(d)"
                :src="deviceThumbUrl(d)"
                :alt="title(d)"
                loading="lazy"
                decoding="async"
              />
              <v-icon v-else size="26" aria-hidden="true">{{ deviceIcon(d.category) }}</v-icon>
            </div>

            <div class="device-row-meta">
              <div class="device-row-kicker">
                <span>{{ categories[d.category] || d.category }}</span>
                <span>· {{ d.product?.brand || d.manual_brand || '제조사 정보 없음' }}</span>
                <span v-if="current(d)" class="current-inline-tag">· 현재 사용 중인 대표 스마트폰</span>
              </div>
              <h4 :id="'device-title-'+d.id">{{ d.product?.model_name || d.manual_model_name || '모델명 정보 없음' }}</h4>
              <p class="device-row-sub">
                {{ d.product?.domestic_model_number || d.product?.model_number || d.manual_model_number || '정보 없음' }}
                <template v-if="['smartphone','laptop','tablet','pc','ssd'].includes(d.category)">
                  · {{ capacity(d.product?.storage_gb ?? d.manual_storage_gb) }}
                </template>
                <template v-if="d.product"> · {{ capacity(d.product.ram_gb) }} / {{ d.product.color || '정보 없음' }}</template>
                · 등록일 {{ registeredDate(d.created_at) }}
                · {{ d.source==='manual'?'수동 등록 · 미검증 정보':'카탈로그 연결' }}
              </p>

              <details v-if="Object.keys(d.manual_specs_json || {}).length" class="device-details">
                <summary>직접 입력한 사양</summary>
                <dl class="spec-rows">
                  <div v-for="(value,key) in d.manual_specs_json" :key="key" class="spec-row">
                    <dt>{{ specs[key]?.label || key }}</dt>
                    <dd>{{ value ?? '정보 없음' }}</dd>
                  </div>
                </dl>
              </details>
            </div>

            <div class="device-row-actions">
              <AppButton secondary :to="'/upgrade?device='+d.id">유지·교체 판단</AppButton>
              <AppButton v-if="compareRouteFor(d)" secondary :to="compareRouteFor(d)">스펙 비교</AppButton>
              <AppButton secondary :disabled="busy || loading" :aria-label="title(d)+' 수정'" @click="start(d)">수정</AppButton>
              <AppButton secondary :disabled="busy || loading" :aria-label="title(d)+' 삭제'" @click="remove(d)">삭제</AppButton>
              <AppButton
                v-if="d.category==='smartphone' && !current(d)"
                secondary
                :disabled="busy || loading"
                @click="changeState('set_current',d.id)"
              >
                대표 스마트폰으로 지정
              </AppButton>
            </div>
          </div>
        </template>
      </article>
    </div>

    <v-dialog v-model="editor" max-width="760" :persistent="busy">
      <v-card class="member-card device-editor" :data-home-theme="themeStore.current">
        <h2 id="device-editor-title">{{ editingId?'기기 정보 수정':'기기 등록' }}</h2>
        <p v-if="editingId">기기 정보를 수정해도 과거 추천 이력은 보존됩니다. 이 기기의 숨김 설정은 초기화됩니다.</p>
        <p v-if="formError" role="alert" class="auth-error">{{ formError }}</p>
        <form class="member-form" aria-labelledby="device-editor-title" @submit.prevent="save">
          <fieldset :disabled="busy">
            <fieldset v-if="!editingId" class="choice-group">
              <legend>등록 방식</legend>
              <label><input v-model="mode" type="radio" value="catalog">기기 검색</label>
              <label><input v-model="mode" type="radio" value="manual">직접 입력</label>
            </fieldset>
            <template v-if="mode==='catalog'">
              <label for="catalog-cat-select">제품 카테고리</label>
              <select id="catalog-cat-select" v-model="catalogCategory" @change="onCatalogCategoryChange">
                <option value="all">전체</option>
                <option value="smartphone">스마트폰</option>
                <option value="tablet">태블릿</option>
                <option value="laptop">노트북</option>
                <option value="smartwatch">스마트워치</option>
                <option value="earbuds">무선이어폰</option>
                <option value="speaker">스피커</option>
              </select>
              <label for="device-query">제조사·모델명·모델번호 검색</label>
              <div class="search-row">
                <input id="device-query" v-model="query" maxlength="100" placeholder="예: samsung, apple, 모델번호 (비워두고 검색 시 전체 조회)" @input="onQueryInput" @keydown.enter.prevent="search(false)">
                <AppButton secondary type="button" @click="search(false)">검색</AppButton>
              </div>
              <p v-if="searchError" role="alert" class="auth-error">{{ searchError }}</p>
              <p v-if="searched && !options.length" role="status">검색 결과가 없어요. 다른 검색어를 사용하거나 직접 입력해 주세요.</p>
              <fieldset class="search-options">
                <legend>정확한 모델과 옵션 선택</legend>
                <label v-for="p in options" :key="`${p.category || 'smartphone'}-${p.id}`">
                  <input v-model="selected" type="radio" :value="`${p.category || 'smartphone'}:${p.id}`">
                  <span>
                    <template v-if="catalogCategory === 'all' && p.category">[{{ categories[p.category] || p.category }}] </template>{{ p.brand }} {{ p.model_name }}
                    <template v-if="p.storage_gb"> · {{ capacity(p.storage_gb) }}</template>
                    <small>
                      {{ p.domestic_model_number || p.model_number || p.sku_code || '' }}
                      <template v-if="p.ram_gb"> · RAM {{ capacity(p.ram_gb) }}</template>
                      <template v-if="p.color"> · {{ p.color }}</template>
                      <template v-if="p.connectivity"> · {{ formatConnectivityLabel(p.connectivity) }}</template>
                      · {{ p.verified ? '검증됨' : '정보 확인 필요' }}
                    </small>
                  </span>
                </label>
              </fieldset>
              <AppButton v-if="cursor" secondary type="button" @click="search(true)">검색 결과 더 보기</AppButton>
              <small>출시 3년 제한 없이 검색합니다. 같은 모델의 여러 기기를 등록할 수 있습니다.</small>
            </template>
            <template v-else>
              <label for="category">제품 유형</label>
              <select id="category" v-model="manual.category" :disabled="!!editingId" @change="resetSpecs">
                <option v-for="[key, label] in manualCategoryEntries" :key="key" :value="key">{{ label }}</option>
              </select>
              <div class="member-grid">
                <div><label for="brand">제조사 · 필수</label><input id="brand" v-model="manual.manual_brand" required maxlength="80"></div>
                <div><label for="model-name">모델명 · 필수</label><input id="model-name" v-model="manual.manual_model_name" required maxlength="120"></div>
              </div>
              <label for="model-number">정확한 모델번호 · 선택</label>
              <input id="model-number" v-model="manual.manual_model_number" maxlength="80">
              <template v-if="hasStorage">
                <label for="storage">저장 용량 (GB) · 선택</label>
                <input id="storage" v-model="manual.manual_storage_gb" type="number" min="1" max="2147483647" step="1">
              </template>
              <div class="member-grid">
                <div v-for="key in specKeys[manual.category]" :key="key">
                  <label :for="'spec-'+key">{{ specs[key].label }} · 선택</label>
                  <input :id="'spec-'+key" v-model="manual.manual_specs_json[key]" :type="specs[key].number?'number':'text'" :min="specs[key].number?1:undefined" :max="specs[key].number?1000000:undefined" :step="specs[key].number?1:undefined" :maxlength="key==='note'?300:120">
                </div>
              </div>
              <p>수동 정보는 미검증으로 저장됩니다. 출시일은 추측하지 않으며 성능이나 PC 부품 호환성 판정에 자동 사용하지 않습니다.</p>
            </template>
            <label v-if="(manual.category==='smartphone' || (mode==='catalog' && (catalogCategory==='smartphone' || selectedOption?.category==='smartphone')))" class="check-line">
              <input v-model="makeCurrent" type="checkbox">저장 후 현재 대표 스마트폰으로 지정
            </label>
          </fieldset>
          <p v-if="searching" role="status">검색 중입니다.</p>
          <div class="member-actions">
            <AppButton type="submit" :loading="busy" :disabled="busy || searching">{{ editingId?'수정 저장':'등록' }}</AppButton>
            <AppButton secondary type="button" :disabled="busy || searching" @click="editor=false">취소</AppButton>
          </div>
        </form>
      </v-card>
    </v-dialog>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import AppButton from '../AppButton.vue'
import UpgradeNotice from '../UpgradeNotice.vue'
import { useMemberApi, memberMessage } from '../../composables/useMemberApi'
import { useHomeTheme } from '../../composables/useHomeTheme.js'
import { resolveDeviceImage } from '../../utils/deviceImages.js'
const CONN_MAP = { wifi: 'Wi-Fi', 'wi-fi': 'Wi-Fi', cellular: '셀룰러', bluetooth: 'Bluetooth', gps: 'GPS', lte: 'LTE', '5g': '5G', wired: '유선', wireless: '무선' }
function formatConnectivityLabel(v) { const raw = String(v || '').trim(); return raw ? raw.split(/[,/|]+/).map(p => CONN_MAP[p.trim().toLowerCase()] || p.trim()).filter(Boolean).join(' · ') : '' }
function formatStorageCapacity(gb) { const n = Number(gb); if (!Number.isFinite(n) || n <= 0) return ''; if (n >= 1024) { const tb = n / 1024; return Number.isInteger(tb) ? `${tb}TB` : `${tb.toFixed(1)}TB` } return `${n}GB` }

const api = useMemberApi()
const themeStore = useHomeTheme()
const emit = defineEmits(['mutated'])

const devices = ref([])
const offer = ref(null)
const loaded = ref(false)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const success = ref('')
const editor = ref(false)
const editingId = ref(null)
const mode = ref('catalog')
const catalogCategory = ref('all')
const query = ref('')
const options = ref([])
const selected = ref(null)
const cursor = ref(null)
const searched = ref(false)
const searching = ref(false)
const searchError = ref('')
const formError = ref('')
const makeCurrent = ref(true)
let searchQuery = ''
let searchDebounceTimer = null
let searchSeq = 0

const categories = { smartphone:'스마트폰',laptop:'노트북',tablet:'태블릿',watch:'스마트워치',smartwatch:'스마트워치',earbuds:'무선이어폰',speaker:'스피커',monitor:'모니터',pc:'데스크톱 PC',cpu:'CPU',gpu:'GPU',ram:'RAM',ssd:'SSD',motherboard:'메인보드',psu:'파워서플라이',case:'케이스',cooler:'쿨러',other:'기타' }
const manualCategoryEntries = Object.entries(categories).filter(([key]) => key !== 'watch')
const specKeys = { smartphone:['ram_gb','processor_model','gpu_model','os_name'],laptop:['ram_gb','processor_model','gpu_model','os_name'],tablet:['ram_gb','processor_model','gpu_model','os_name'],smartwatch:['os_name','note'],earbuds:['note'],speaker:['note'],pc:['ram_gb','processor_model','gpu_model','os_name'],cpu:['socket','cores'],gpu:['vram_gb','power_w'],ram:['capacity_gb','memory_standard','speed_mt_s','module_count'],ssd:['interface','form_factor'],motherboard:['socket','memory_standard','form_factor'],psu:['rated_power_w'],case:['form_factor'],cooler:['form_factor'],watch:['note'],monitor:['note'],other:['note'] }
const specs = { ram_gb:{label:'RAM (GB)',number:true},processor_model:{label:'CPU / 칩셋'},gpu_model:{label:'GPU 모델'},os_name:{label:'운영체제'},socket:{label:'소켓'},cores:{label:'코어 수',number:true},vram_gb:{label:'VRAM (GB)',number:true},power_w:{label:'소비 전력 (W)',number:true},capacity_gb:{label:'RAM 용량 (GB)',number:true},memory_standard:{label:'메모리 규격'},speed_mt_s:{label:'메모리 속도 (MT/s)',number:true},module_count:{label:'모듈 수',number:true},interface:{label:'인터페이스'},form_factor:{label:'폼팩터'},rated_power_w:{label:'정격 출력 (W)',number:true},note:{label:'메모'} }
const blank = () => ({ category:'smartphone',manual_brand:'',manual_model_name:'',manual_model_number:'',manual_storage_gb:'',manual_specs_json:{} })
const manual = ref(blank())
const hasStorage = computed(() => ['smartphone','laptop','tablet','pc','ssd'].includes(manual.value.category))
const selectedOption = computed(() => options.value.find(o => `${o.category || 'smartphone'}:${o.id}` === String(selected.value)) || null)
const current = d => String(offer.value?.current_device?.owned_device_id) === String(d.id)
const title = d => d.product ? `${d.product.brand} ${d.product.model_name}` : `${d.manual_brand} ${d.manual_model_name}`
const deviceIcon = category => ({ smartphone:'mdi-cellphone',laptop:'mdi-laptop',tablet:'mdi-tablet',watch:'mdi-watch',smartwatch:'mdi-watch',earbuds:'mdi-headphones',speaker:'mdi-speaker',monitor:'mdi-monitor',pc:'mdi-desktop-tower',cpu:'mdi-chip',gpu:'mdi-expansion-card',ram:'mdi-memory',ssd:'mdi-harddisk' }[category] || 'mdi-devices')
const registeredDate = value => { if (!value) return '정보 없음'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '정보 없음' : new Intl.DateTimeFormat('ko-KR', { year:'numeric',month:'long',day:'numeric' }).format(date) }
const capacity = v => v === null || v === undefined || v === '' ? '정보 없음' : (formatStorageCapacity(v) || `${v}GB`)

const orderedDevices = computed(() => {
  if (!devices.value.length) return []
  const idx = devices.value.findIndex(d => current(d))
  if (idx <= 0) return devices.value
  const list = [...devices.value]
  const [picked] = list.splice(idx, 1)
  return [picked, ...list]
})

function isSpotlight(d) {
  return orderedDevices.value[0]?.id === d.id
}

function deviceThumbUrl(d) {
  if (!d?.product) return null
  return resolveDeviceImage({
    brand: d.product.brand,
    model_name: d.product.model_name,
    domestic_model_number: d.product.domestic_model_number,
    model_number: d.product.model_number,
    color: d.product.color,
    variant_image_url: d.product.variant_image_url,
    image_url: d.product.image_url
  })
}

function compareRouteFor(d) {
  if (!d) return null
  if (d.category === 'smartphone' && d.variant_id) {
    return { path: '/compare', query: { category: 'smartphone', variants: String(d.variant_id) } }
  }
  const cat = d.category === 'watch' ? 'smartwatch' : d.category
  const modelId = d.product?.catalog_model_id || d.manual_specs_json?._catalog_ref?.model_id
  if (modelId && ['tablet', 'laptop', 'smartwatch', 'earbuds', 'speaker'].includes(cat)) {
    return { path: '/compare', query: { category: cat, model_id: String(modelId) } }
  }
  return null
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [d, o] = await Promise.all([api('/api/owned-devices?limit=50'), api('/api/upgrade-offer')])
    devices.value = d.data
    offer.value = o.data
    loaded.value = true
    return true
  } catch (e) {
    error.value = memberMessage(e)
    return false
  } finally {
    loading.value = false
  }
}

function start(d) {
  editingId.value = d?.id || null
  mode.value = d?.source || 'catalog'
  catalogCategory.value = d ? ((d.category === 'watch' ? 'smartwatch' : d.category) || 'smartphone') : 'all'
  query.value = ''
  searchQuery = ''
  options.value = d?.product ? [d.product] : []
  const rawId = d?.variant_id || d?.product?.sku_id || d?.product?.catalog_sku_id || d?.manual_specs_json?._catalog_ref?.sku_id || null
  const catPrefix = d?.product?.category || (d?.category === 'watch' ? 'smartwatch' : d?.category) || 'smartphone'
  selected.value = rawId ? `${catPrefix}:${rawId}` : null
  cursor.value = null
  searched.value = false
  formError.value = ''
  searchError.value = ''
  manual.value = d?.source === 'manual' ? { category:d.category,manual_brand:d.manual_brand,manual_model_name:d.manual_model_name,manual_model_number:d.manual_model_number||'',manual_storage_gb:d.manual_storage_gb??'',manual_specs_json:{...d.manual_specs_json} } : blank()
  makeCurrent.value = d ? current(d) : true
  editor.value = true
}

function resetSpecs() { manual.value.manual_specs_json = {}; manual.value.manual_storage_gb = '' }
function onCatalogCategoryChange() { options.value = []; selected.value = null; cursor.value = null; searched.value = false; search(false) }
function onQueryInput() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  const trimmed = query.value.trim()
  if (trimmed.length === 1) return
  searchDebounceTimer = setTimeout(() => { search(false) }, 350)
}

async function search(more) {
  if (searching.value && more) return
  const mySeq = ++searchSeq
  const entered = query.value.trim()
  const q = more ? searchQuery : ({ '삼':'samsung','삼성':'samsung','삼성전자':'samsung','애':'apple','애플':'apple','레노버':'lenovo','소니':'sony' }[entered] || entered)
  searching.value = true
  searchError.value = ''
  if (!more) { options.value = []; selected.value = null; cursor.value = null; searched.value = false; searchQuery = q }
  try {
    const catParam = catalogCategory.value ? `&category=${encodeURIComponent(catalogCategory.value)}` : ''
    const r = await api(`/api/owned-device-options?q=${encodeURIComponent(q)}&limit=50${catParam}${more && cursor.value ? '&cursor=' + cursor.value : ''}`)
    if (mySeq !== searchSeq) return
    options.value = more ? [...options.value, ...r.data] : r.data
    cursor.value = r.next_cursor
    searched.value = true
  } catch (e) {
    if (mySeq !== searchSeq) return
    searchError.value = memberMessage(e)
  } finally {
    if (mySeq === searchSeq) searching.value = false
  }
}

function payload() {
  if (mode.value === 'catalog') {
    if (!selected.value) throw new Error('정확한 모델과 옵션을 선택해 주세요.')
    const chosen = options.value.find(o => `${o.category || 'smartphone'}:${o.id}` === String(selected.value))
    const rawId = chosen?.id ?? String(selected.value).replace(/^[^:]+:/, '')
    const cat = (catalogCategory.value && catalogCategory.value !== 'all') ? catalogCategory.value : (chosen?.category || 'smartphone')
    if (cat === 'smartphone') return { variant_id: rawId }
    return { category: cat, catalog_sku_id: chosen?.catalog_sku_id || rawId, catalog_model_id: chosen?.catalog_model_id || null }
  }
  const m = manual.value
  if (!m.manual_brand.trim() || !m.manual_model_name.trim()) throw new Error('제조사와 모델명을 입력해 주세요.')
  const out = { ...m, manual_model_number: m.manual_model_number.trim() || null, manual_specs_json: {} }
  delete out.manual_storage_gb
  if (hasStorage.value) out.manual_storage_gb = m.manual_storage_gb === '' ? null : Number(m.manual_storage_gb)
  for (const [k, v] of Object.entries(m.manual_specs_json)) {
    out.manual_specs_json[k] = v === null || String(v).trim() === '' ? null : specs[k]?.number ? Number(v) : String(v).trim()
  }
  return out
}

async function save() {
  if (busy.value || searching.value) return
  formError.value = ''
  let body
  try { body = payload() } catch (e) { formError.value = e.message; return }
  const duplicate = devices.value.some(d => d.id !== editingId.value && (body.variant_id ? d.variant_id === body.variant_id : body.catalog_sku_id ? d.manual_specs_json?._catalog_ref?.sku_id === String(body.catalog_sku_id) : d.source === 'manual' && d.category === body.category && d.manual_brand === body.manual_brand && d.manual_model_name === body.manual_model_name && d.manual_model_number === (body.manual_model_number || null) && d.manual_storage_gb === (body.manual_storage_gb ?? null)))
  if (duplicate && !window.confirm('같은 모델이 이미 등록되어 있어요. 별도로 보유한 기기로 저장할까요?')) return
  busy.value = true
  success.value = ''
  error.value = ''
  try {
    const r = await api(editingId.value ? `/api/owned-devices/${editingId.value}` : '/api/owned-devices', { method: editingId.value ? 'PUT' : 'POST', body })
    editor.value = false
    success.value = '기기를 저장했어요.'
    if (makeCurrent.value && r.data.device.category === 'smartphone') {
      try { await api('/api/upgrade-offer/state', { method:'PUT', body:{ action:'set_current', owned_device_id: r.data.device.id } }) }
      catch (_) { success.value = '기기는 저장됐지만 대표 기기 지정은 실패했어요. 목록에서 다시 지정해 주세요.' }
    }
    const refreshed = await load()
    emit('mutated')
    if (!refreshed) success.value += ' 최신 목록을 불러오지 못했어요. 다시 등록하지 말고 목록을 새로고침해 주세요.'
  } catch (e) {
    formError.value = memberMessage(e)
  } finally {
    busy.value = false
  }
}

async function changeState(action, id) {
  if (busy.value || loading.value) return
  busy.value = true
  error.value = ''
  success.value = ''
  try {
    offer.value = (await api('/api/upgrade-offer/state', { method:'PUT', body:{ action, owned_device_id: String(id) } })).data
    emit('mutated')
    success.value = action === 'set_current' ? '대표 스마트폰을 변경했어요.' : action === 'snooze' ? '업그레이드 안내를 나중으로 미뤘어요.' : '이 기기의 업그레이드 제안을 숨겼어요.'
  } catch (e) {
    error.value = memberMessage(e)
  } finally {
    busy.value = false
  }
}

async function remove(d) {
  if (busy.value || !window.confirm(`${title(d)} 기기를 삭제할까요? 이 기기의 숨김 설정은 삭제하고 과거 추천 이력은 당시 정보로 보존합니다.`)) return
  busy.value = true
  success.value = ''
  try {
    await api(`/api/owned-devices/${d.id}`, { method: 'DELETE' })
    success.value = '기기를 삭제했어요.'
    await load()
    emit('mutated')
  } catch (e) {
    error.value = memberMessage(e)
  } finally {
    busy.value = false
  }
}

onMounted(load)
defineExpose({
  openCreate: () => start(),
  openEdit: (d) => start(d),
  removeDevice: (d) => remove(d),
  changeState,
  deviceThumbUrl,
  compareRouteFor,
  orderedDevices,
  devices,
  offer,
  loaded
})
</script>

<style scoped>
.section-card.my-devices-section {
  display: block;
  gap: 0;
}

.section-card {
  background: var(--card, #ffffff);
  border: 1px solid var(--line, #e5e7eb);
  border-radius: 14px;
  padding: 24px;
}

.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.section-head h2 {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text, #111827);
  margin: 0;
}

.head-count {
  color: var(--acc2, #0066ff);
  margin-left: 4px;
}

.section-sub {
  margin: 4px 0 0;
  font-size: 13.5px;
  color: var(--mute, #6b7280);
}

.head-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.status-msg {
  color: var(--text2, #52525b);
  margin: 12px 0;
}

.profile-upgrade-notice {
  margin: 0 0 16px;
  padding: 18px !important;
}

.profile-upgrade-notice :deep(h2) {
  font-size: 18px;
  margin: 0 0 8px;
}

.profile-upgrade-notice :deep(h3) {
  font-size: 15px;
  margin: 8px 0;
}

.profile-upgrade-notice :deep(p) {
  margin: 4px 0;
  line-height: 1.6;
}

.profile-upgrade-notice :deep(.member-footnote) {
  margin: 12px 0 6px;
}

.devices-empty {
  text-align: center;
  padding: 36px 20px;
  background: var(--fill, #f5f6f8);
  border: 1px dashed var(--line2, #d4d4d8);
  border-radius: 12px;
  color: var(--text, #111827);
}

.devices-empty h3 {
  margin: 12px 0 8px;
  font-size: 18px;
}

.devices-empty p {
  color: var(--mute, #6b7280);
  margin-bottom: 16px;
  font-size: 14px;
}

.devices-stack {
  display: flex;
  flex-direction: column;
}

.device-entry + .device-entry {
  border-top: 1px solid var(--line, #e5e7eb);
}

/* Primary Spotlight Layout (Matches Reference HTML) */
.device-entry.is-spotlight {
  padding-bottom: 20px;
}

.spotlight {
  display: grid;
  grid-template-columns: 196px 1fr;
  gap: 22px;
  align-items: center;
}

.phone-frame {
  height: 210px;
  border-radius: 12px;
  background: var(--fill, #f4f5f7);
  border: 1px solid var(--line, #e5e7eb);
  display: grid;
  place-items: center;
  padding: 14px;
  color: var(--mute, #6b7280);
}

.phone-frame img {
  max-width: 100%;
  max-height: 180px;
  object-fit: contain;
}

.device-tag {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--acc2, #0066ff);
}

.spotlight-info h3 {
  font-size: 21px;
  font-weight: 750;
  letter-spacing: -0.025em;
  color: var(--text, #111827);
  margin: 4px 0 2px;
  overflow-wrap: anywhere;
}

.spotlight-sub {
  font-size: 13px;
  color: var(--mute, #6b7280);
}

.spec-rows {
  margin: 14px 0 0;
  border-top: 1px solid var(--line, #e5e7eb);
}

.spec-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  border-bottom: 1px solid var(--line, #e5e7eb);
  font-size: 13.5px;
}

.spec-row dt {
  color: var(--mute, #6b7280);
}

.spec-row dd {
  margin: 0;
  font-weight: 600;
  color: var(--text, #111827);
  text-align: right;
  overflow-wrap: anywhere;
}

.device-source-note {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--mute, #6b7280);
}

.spotlight-actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
  flex-wrap: wrap;
}

/* Additional Owned Devices Compact Hairline Rows */
.device-row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto;
  gap: 14px;
  align-items: center;
  padding: 14px 0;
}

.device-thumb {
  width: 52px;
  height: 52px;
  border-radius: 10px;
  background: var(--fill, #f4f5f7);
  border: 1px solid var(--line, #e5e7eb);
  display: grid;
  place-items: center;
  padding: 4px;
  color: var(--mute, #6b7280);
}

.device-thumb img {
  max-width: 100%;
  max-height: 44px;
  object-fit: contain;
}

.device-row-meta {
  min-width: 0;
}

.device-row-kicker {
  font-size: 12px;
  color: var(--mute, #6b7280);
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.current-inline-tag {
  color: var(--acc2, #0066ff);
  font-weight: 650;
}

.device-row-meta h4 {
  font-size: 15.5px;
  font-weight: 700;
  color: var(--text, #111827);
  margin: 2px 0;
  overflow-wrap: anywhere;
}

.device-row-sub {
  font-size: 12.5px;
  color: var(--mute, #6b7280);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.device-row-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.device-details {
  margin-top: 8px;
  font-size: 13px;
  color: var(--text2, #52525b);
}

.device-details summary {
  cursor: pointer;
  padding: 4px 0;
  color: var(--text, #111827);
  font-weight: 600;
}

.search-options label {
  padding: 12px 10px;
  border-radius: 8px;
  transition: background-color 0.12s ease;
  cursor: pointer;
}

.search-options label:hover {
  background: var(--fill, #f5f5f7);
}

.choice-group label {
  display: inline-flex !important;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px 14px;
  border: 1px solid var(--line, #e5e5e7);
  border-radius: 10px;
  background: var(--frag, #ffffff);
  color: var(--text, #111111);
  cursor: pointer;
}

.device-editor {
  background: #ffffff !important;
  color: #111827 !important;
  border: 1px solid #e5e7eb;
  border-radius: 18px !important;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.24) !important;
}

.device-editor[data-home-theme='dark'] {
  background: #0e1729 !important;
  color: #f8fafc !important;
  border-color: rgba(148, 163, 184, 0.24);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55) !important;
}

@media (max-width: 720px) {
  .section-card { padding: 18px; }
  .spotlight { grid-template-columns: 1fr; }
  .device-row { grid-template-columns: 48px minmax(0, 1fr); }
  .device-row-actions { grid-column: 1 / -1; justify-content: flex-start; }
}
</style>
