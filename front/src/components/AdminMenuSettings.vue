<template>
  <section class="menu-settings" aria-label="사용자 메뉴 노출 설정">
    <h2>{{ pcOnly ? '조립 PC 메뉴 노출' : '사용자 메뉴 노출 설정' }}</h2>
    <p>저장하면 모든 사용자의 내비게이션에 반영됩니다. 메뉴를 숨겨도 직접 주소로 기능을 열 수 있으므로 접근 권한 설정과는 다릅니다.</p>
    <p v-if="loading" role="status">저장된 설정을 불러오는 중입니다.</p>
    <p v-if="error" role="alert">{{ error }} <button v-if="!ready" @click="load">다시 불러오기</button></p>
    <fieldset :disabled="!ready || saving"><legend>표시할 메뉴</legend><label v-for="item in options" :key="item.to"><input v-model="draft" type="checkbox" :value="item.to">{{ item.label }}</label></fieldset>
    <p class="draft-state" role="status">{{ dirty ? '저장하지 않은 변경사항이 있습니다.' : ready ? '저장된 설정과 동일합니다.' : '' }}</p>
    <div class="menu-actions"><button :disabled="!ready || !dirty || saving" @click="confirming=true">{{ saving ? '저장 중…' : '변경사항 저장' }}</button><button :disabled="!dirty || saving" @click="reset">변경 취소</button></div>
    <div v-if="confirming" class="save-confirm" role="group" aria-label="메뉴 변경 확인"><p>{{ pcOnly ? '조립 PC' : '추천·비교·업그레이드·PC' }} 메뉴의 노출 설정을 전체 사용자에게 적용합니다.</p><button :disabled="saving" @click="save">적용 확인</button><button :disabled="saving" @click="confirming=false">취소</button></div>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
<script setup>
import {ref,computed,onMounted,watch} from 'vue'
import {fetchMenu,saveMenu,menuOptions} from '../api/admin'
const props=defineProps({pcOnly:{type:Boolean,default:false}})
const emit=defineEmits(['dirty-change','saved'])
const draft=ref([]),saved=ref([]),loading=ref(false),ready=ref(false),saving=ref(false),error=ref(''),message=ref(''),confirming=ref(false)
const options=computed(()=>menuOptions.filter(item=>!props.pcOnly||item.to==='/pc').map(item=>({...item,label:item.to==='/pc'?'조립 PC · PC-FIT':item.label})))
const dirty=computed(()=>JSON.stringify([...draft.value].sort())!==JSON.stringify([...saved.value].sort()))
watch(dirty,value=>{emit('dirty-change',value);confirming.value=false;if(value)message.value=''})
async function load(){loading.value=true;error.value='';ready.value=false;try{const result=await fetchMenu();if(!Array.isArray(result.data))throw Error();saved.value=[...result.data];draft.value=[...result.data];ready.value=true}catch{error.value='메뉴 설정을 불러오지 못했습니다.'}finally{loading.value=false}}
function reset(){draft.value=[...saved.value];confirming.value=false;error.value=''}
async function save(){if(!ready.value||!dirty.value||saving.value)return;saving.value=true;error.value='';message.value='';try{const result=await saveMenu(draft.value);if(!Array.isArray(result.data))throw Error();saved.value=[...result.data];draft.value=[...result.data];confirming.value=false;if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('admin-navigation-saved',{detail:result.data}));message.value='메뉴 설정을 저장했습니다.';emit('saved',result.data)}catch{error.value='저장하지 못했습니다. 변경사항은 유지되어 있으니 다시 시도해 주세요.'}finally{saving.value=false}}
onMounted(load)
</script>
<style scoped>
.menu-settings{padding:24px;border:1px solid var(--line,#d7dfe8);border-radius:16px;background:var(--surface,transparent)}h2{font-size:20px;margin:0 0 12px}p{font-size:13px;line-height:1.85;color:var(--muted,#6b788b)}fieldset{border:0;padding:0;margin-top:20px;display:grid;gap:13px}legend{font-size:12px;margin-bottom:12px}label{display:flex;gap:10px;align-items:center;font-size:14px}.menu-actions,.save-confirm{display:flex;gap:12px;flex-wrap:wrap;margin-top:18px}.save-confirm{padding:16px;border:1px solid var(--line,#ddd);border-radius:12px}.save-confirm p{width:100%;margin:0}button{padding:10px 15px;border:1px solid var(--line,#bbb);border-radius:8px;font-size:12px}button:disabled{opacity:.5;cursor:not-allowed}.draft-state{min-height:24px}button:focus-visible,input:focus-visible{outline:3px solid var(--acc,#689de4);outline-offset:3px}
</style>
