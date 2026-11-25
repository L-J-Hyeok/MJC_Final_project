<template>
  <section class="management-settings" aria-label="관리 설정">
    <div class="settings-intro"><span>운영 관리</span><h2>서비스에 필요한 설정을 한곳에서</h2><p>기기 데이터, 조립 PC, 공통 콘텐츠를 구분해 관리합니다.</p></div>
    <nav class="settings-tabs" aria-label="관리 영역"><button v-for="item in areas" :key="item.id" :aria-pressed="area===item.id" @click="changeArea(item.id)">{{ item.label }}</button></nav>
    <template v-if="area==='devices'">
      <div class="settings-heading"><h3>휴대폰·IT 기기 관리</h3><p>실제 공개 제품을 확인하고 기존 데이터 검수·가격 점검 화면을 엽니다.</p></div>
      <div class="category-grid"><router-link v-for="item in categories" :key="item.id" :to="{path:'/products',query:{category:item.id}}"><strong>{{ item.label }}</strong><span>공개 카탈로그 확인 ↗</span></router-link></div>
      <div class="operation-grid"><article><h4>스마트폰 후보 검수</h4><p>수집된 후보와 근거를 확인하고 승인·보류·반려합니다. 실제 등록은 기존 승인 정책을 따릅니다.</p><button @click="open('moderation')">후보 검수 열기</button></article><article><h4>제품 데이터·가격 상태</h4><p>6개 제품군의 검증·가격 관측 상태를 점검합니다. 확인되지 않은 가격을 임의 입력하지 않습니다.</p><button @click="open('price-health')">데이터 상태 확인</button></article></div>
    </template>
    <template v-else-if="area==='pc'">
      <div class="settings-heading"><h3>조립 PC 관리</h3><p>PC-FIT 메뉴 노출을 설정하고, 현재 카탈로그를 확인합니다.</p></div>
      <AdminMenuSettings pc-only @dirty-change="menuDirty=$event" />
      <div class="operation-grid"><article><h4>조립 PC 카탈로그·추천 화면</h4><p>현재 공개된 부품과 견적 기능을 확인합니다. 사용자 화면이며 설정 저장이나 제품 변경을 실행하지 않습니다.</p><router-link to="/pc">PC-FIT 열기 ↗</router-link></article><article><h4>부품·가격 데이터 반영</h4><p>현재 PC 부품 편집용 관리자 API는 없습니다. 데이터 담당자가 기존 카탈로그 수집·검증·Import 절차로 반영해야 합니다. 추천 가중치와 AI 설정은 여기서 변경하지 않습니다.</p><small>검증되지 않은 부품·가격을 저장하는 폼은 제공하지 않습니다.</small></article></div>
    </template>
    <template v-else>
      <div class="settings-heading"><h3>공통 서비스 관리</h3><p>공지·뉴스·이야기는 기존 발행 도구로 작성하고, 공개 상태와 사용자 메뉴를 설정합니다.</p></div>
      <AdminMenuSettings @dirty-change="menuDirty=$event" />
      <div class="settings-publishing"><AdminEditorial @dirty-change="editorialDirty=$event" @announcements-updated="emit('announcements-updated')" /></div>
      <div class="operation-grid"><article><h4>휴대폰 이야기·댓글 관리</h4><p>사용자가 작성한 글과 댓글의 숨김·복구·삭제를 기존 관리 도구에서 처리합니다.</p><button @click="open('editorial')">콘텐츠·댓글 관리 열기</button></article><article><h4>회원 운영</h4><p>기존 회원 관리 화면에서 이용 현황과 허용된 계정 관리 기능을 사용합니다.</p><button @click="open('control')">회원 운영 열기</button></article></div>
    </template>
  </section>
</template>
<script setup>
import {ref,computed,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import AdminMenuSettings from './AdminMenuSettings.vue'
import AdminEditorial from './AdminEditorial.vue'
const emit=defineEmits(['open','dirty-change','announcements-updated'])
const route=useRoute(),router=useRouter()
const area=ref(['devices','pc','common'].includes(route.query.area)?route.query.area:'devices'),menuDirty=ref(false),editorialDirty=ref(false)
const dirty=computed(()=>menuDirty.value||editorialDirty.value)
watch(dirty,value=>emit('dirty-change',value))
const areas=[{id:'devices',label:'휴대폰·IT 기기 관리'},{id:'pc',label:'조립 PC 관리'},{id:'common',label:'공통 서비스 관리'}]
const categories=[{id:'smartphone',label:'스마트폰'},{id:'tablet',label:'태블릿'},{id:'laptop',label:'노트북'},{id:'smartwatch',label:'스마트워치'},{id:'earbuds',label:'이어폰'},{id:'speaker',label:'스피커'}]
function allowLeave(){return !dirty.value||window.confirm('저장하지 않은 변경사항이 있습니다. 변경사항을 버리고 이동할까요?')}
function changeArea(id){if(id===area.value||!allowLeave())return;menuDirty.value=false;editorialDirty.value=false;emit('dirty-change',false);area.value=id;router.replace({query:{...route.query,area:id}})}
function open(tab){if(allowLeave()){menuDirty.value=false;editorialDirty.value=false;emit('dirty-change',false);emit('open',tab)}}
</script>
<style scoped>
.settings-intro{padding:22px 0 25px}.settings-intro>span{font-size:11px;letter-spacing:.08em;color:var(--acc,#3576ca)}.settings-intro h2{font-size:27px;letter-spacing:-.04em;margin:10px 0}.settings-intro p,.settings-heading p{color:var(--muted,#758296);font-size:13px;line-height:1.8}.settings-tabs{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:28px}.settings-tabs button{padding:12px 17px;border:1px solid var(--line,#d8dfe8);border-radius:10px;font-size:13px}.settings-tabs [aria-pressed=true]{background:var(--acc,#356ecb);color:#fff;border-color:transparent}.settings-heading{margin-bottom:22px}.settings-heading h3{font-size:21px;margin:0 0 8px}.category-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.category-grid a,.operation-grid article{padding:23px;border:1px solid var(--line,#dae1ec);background:var(--surface,transparent);border-radius:14px;color:inherit;text-decoration:none;min-width:0}.category-grid strong{display:block;font-size:17px}.category-grid span{display:block;font-size:11px;color:var(--muted,#718098);margin-top:14px}.operation-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:24px}.operation-grid h4{font-size:17px;margin:0 0 12px}.operation-grid p{font-size:13px;line-height:1.9;color:var(--muted,#718098)}.operation-grid button,.operation-grid a{display:inline-block;font-size:12px;padding:10px 14px;border:1px solid var(--line,#ccd6e5);border-radius:8px;color:inherit;text-decoration:none}.operation-grid small{font-size:11px;color:var(--muted,#718098);line-height:1.8}.settings-publishing{margin-top:28px}button:focus-visible,a:focus-visible{outline:3px solid var(--acc,#5f93e0);outline-offset:3px}@media(max-width:750px){.category-grid,.operation-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.settings-intro h2{font-size:24px}}@media(max-width:480px){.category-grid,.operation-grid{grid-template-columns:1fr}}
</style>
