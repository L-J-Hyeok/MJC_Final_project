<template>
  <section v-if="items.length" class="headline" aria-label="주요 기사" @pointerdown="rotation.setFlag('pressed',true)" @focusin="focusEntered" @focusout="leaveFocus">
    <div class="headline-copy">
      <span class="section-kicker">기기로움 매거진 · 주요 소식</span>
      <h1>IT 뉴스</h1>
      <p class="headline-intro">기기를 이해하는 새로운 시선.<br>알아두면 좋은 변화를 골라 전합니다.</p>
      <div v-if="state.active" class="current-story" aria-live="off">
        <span class="current-category">{{ labels[state.active.product_category] || 'IT 소식' }}</span>
        <h2>{{ state.active.title }}</h2>
        <p>{{ intro(state.active) }}</p>
        <router-link :to="articlePath(state.active)" class="headline-cta">기사 읽기 <span aria-hidden="true">↗</span></router-link>
      </div>
      <div v-if="items.length>1" class="headline-controls" aria-label="주요 기사 전환">
        <button type="button" aria-label="이전 기사" @click="rotation.move(-1)">←</button>
        <span class="position" aria-live="off" aria-atomic="true">{{ state.index+1 }} <span>/ {{ items.length }}</span></span>
        <button type="button" aria-label="다음 기사" @click="rotation.move(1)">→</button>
        <button v-if="!state.reduced" type="button" class="play-control" :aria-pressed="!state.paused" @click="rotation.setFlag('paused',!state.paused)">{{ state.paused ? '자동 재생' : '일시정지' }}</button>
        <span v-else class="motion-note">움직임 줄이기 적용</span>
      </div>
      <div v-if="items.length>1" class="rotation-status" role="status"><span v-if="state.reduced">자동 전환 꺼짐 · 움직임 줄이기 설정</span><span v-else-if="state.paused">자동 전환 일시정지</span><span v-else-if="state.hovered || state.focused || state.pressed">기사를 선택하는 동안 잠시 정지</span><div class="rotation-progress" :key="state.active?.id + '-' + state.paused + '-' + state.hovered + '-' + state.focused + '-' + state.pressed" :class="{'is-running':state.running && !state.reduced && !state.paused && !state.hovered && !state.focused && !state.pressed && !state.hidden}" aria-hidden="true"><span /></div></div>
    </div>
    <div @mouseenter="rotation.setFlag('hovered',true)" @mouseleave="rotation.setFlag('hovered',false)" class="card-stage" :class="{'reduced-motion':state.reduced,'is-swapping':Boolean(leavingId)}" role="group" aria-label="헤드라인 카드">
      <router-link v-for="(item,index) in items" :key="item.id" :to="articlePath(item)" class="headline-card" :class="{'is-front':rank(index)===0,'is-back':rank(index)>0,'is-leaving':item.id===leavingId}" :style="cardStyle(index)" :aria-hidden="rank(index)>0?'true':undefined" :tabindex="rank(index)>0?-1:0" :inert="rank(index)>0?true:undefined">
        <div class="card-masthead"><span class="card-category-mark">{{ labels[item.product_category] || 'IT 소식' }}</span><span class="card-header-title">{{ item.title }}</span><span class="card-number">{{ String(index+1).padStart(2,'0') }}</span></div>
        <NewsArticleImage :article="item" :eager="rank(index)===0" class="headline-photo" />
        <div class="card-byline"><div><span>{{ item.publisher || sourceHost(item) }}</span><time>{{ formatDate(item.source_published_on) }}</time></div><span class="card-open" aria-hidden="true">↗</span></div>
      </router-link>
    </div>
  </section>
</template>
<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import NewsArticleImage from './NewsArticleImage.vue'
import { createHeadlineRotation, isHeadlineReadingTarget } from '../utils/headlineRotation'
const props=defineProps({items:{type:Array,default:()=>[]},labels:{type:Object,default:()=>({})}})
const state=ref({index:0,active:null,paused:false,reduced:false})
const leavingId=ref(null)
let swapTimer=null
const rotation=createHeadlineRotation({delay:4500,onChange:next=>{
  const previous=state.value.active?.id
  if(previous && next.active?.id && previous!==next.active.id && !next.reduced){
    if(swapTimer!==null)clearTimeout(swapTimer)
    leavingId.value=previous
    swapTimer=setTimeout(()=>{leavingId.value=null;swapTimer=null},650)
  }
  if(next.reduced){leavingId.value=null;if(swapTimer!==null)clearTimeout(swapTimer);swapTimer=null}
  state.value=next
}})
watch(()=>props.items,items=>rotation.setItems(items),{immediate:true})
const articlePath=item=>'/news/'+encodeURIComponent(item.id)
const intro=item=>(item.body||item.excerpt||'').split(/\n\s*\n/)[0].replace(/^##\s+/,'')
const rank=index=>(index-state.value.index+props.items.length)%props.items.length
const cardStyle=index=>{const depth=rank(index);return {'--depth':Math.min(depth,3),zIndex:props.items[index].id===leavingId.value?props.items.length+2:props.items.length-depth,visibility:props.items[index].id===leavingId.value?'visible':depth>3?'hidden':'visible'}}
const sourceHost=item=>{try{return new URL(item.source_url).hostname}catch{return '출처 확인'}}
const formatDate=value=>{if(!value)return '원문 날짜 정보 없음';const d=new Date(value);return Number.isNaN(d.getTime())?'원문 날짜 정보 없음':new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium'}).format(d)}
function focusEntered(event){rotation.setFlag('focused',isHeadlineReadingTarget(event.target))}
function leaveFocus(event){if(!event.currentTarget.contains(event.relatedTarget))rotation.setFlag('focused',false)}
let media
const visibilityChanged=()=>rotation.setFlag('hidden',document.hidden)
const motionChanged=event=>rotation.setFlag('reduced',event.matches)
const releasePointer=()=>rotation.setFlag('pressed',false)
onMounted(()=>{media=window.matchMedia('(prefers-reduced-motion: reduce)');motionChanged(media);media.addEventListener('change',motionChanged);document.addEventListener('visibilitychange',visibilityChanged);visibilityChanged();window.addEventListener('pointerup',releasePointer);window.addEventListener('pointercancel',releasePointer);rotation.setFlag('running',true)})
onBeforeUnmount(()=>{if(swapTimer!==null)clearTimeout(swapTimer);rotation.dispose();window.removeEventListener('pointerup',releasePointer);window.removeEventListener('pointercancel',releasePointer);media?.removeEventListener('change',motionChanged);document.removeEventListener('visibilitychange',visibilityChanged)})
</script>
<style scoped>
.headline{display:grid;grid-template-columns:minmax(0,.82fr) minmax(0,1.18fr);align-items:center;gap:46px;padding:42px 0 40px;margin-bottom:28px;min-width:0}.headline-copy{min-width:0;padding:16px 0}.section-kicker{color:#90a0b6;font-size:11px;letter-spacing:.1em;font-weight:650}.headline h1{font-size:clamp(40px,4.5vw,58px);letter-spacing:-.065em;line-height:1.1;margin:15px 0 21px;font-weight:800;color:#f4f6fb}.headline-intro{font-size:14px;line-height:1.95;color:#a7b2c5;margin:0}.current-story{margin-top:28px;padding-top:25px;border-top:1px solid #2a3444}.current-category{font-size:11px;color:#82b9ee;font-weight:650}.current-story h2{font-size:23px;line-height:1.55;letter-spacing:-.035em;margin:12px 0;color:#ecf0f7;overflow-wrap:anywhere;word-break:keep-all}.current-story p{font-size:13px;line-height:1.95;color:#a4afc0;margin:0;overflow-wrap:anywhere}.headline-cta{display:inline-flex;align-items:center;justify-content:space-between;gap:38px;padding:13px 18px;background:#d9e8fa;color:#14283e;text-decoration:none;border-radius:9px;font-size:12px;font-weight:750;margin-top:22px;transition:background .2s}.headline-cta:hover{background:#fff}.headline-controls{display:flex;align-items:center;gap:11px;margin-top:24px;flex-wrap:wrap}.headline-controls button{min-width:36px;min-height:36px;border:1px solid #3a4558;border-radius:50%;font-size:15px;color:#cfd7e7;background:#192231}.headline-controls button:hover{background:#283549}.headline-controls .play-control{border-radius:7px;font-size:11px;padding:7px 11px;margin-left:4px}.position{font-size:12px;font-variant-numeric:tabular-nums;color:#eef2fa}.position>span{color:#8d9aad}.motion-note{font-size:10px;color:#a4afc0}.card-stage{display:grid;grid-template-columns:minmax(0,1fr);isolation:isolate;min-width:0;padding:88px 76px 30px 6px;perspective:1000px}.headline-card{grid-area:1/1;display:flex;flex-direction:column;min-width:0;padding:6px;border:1px solid #494553;border-radius:19px;color:#f3f2f8;background:#2b2833;text-decoration:none;box-shadow:0 18px 34px rgba(0,0,0,.3);transform-origin:50% 50%;transform:translate(calc(var(--depth)*20px),calc(var(--depth)*-25px)) rotate(calc(3deg - var(--depth)*.6deg));transition:transform .75s cubic-bezier(.22,.75,.25,1),opacity .5s;opacity:calc(1 - var(--depth)*.08);box-sizing:border-box}.headline-card.is-back{pointer-events:none;user-select:none}.headline-card.is-front{border-color:#514b5d}.card-masthead{display:flex;align-items:center;gap:9px;padding:10px 10px 12px;min-width:0;color:#d6d1e0}.card-category-mark{font-size:10px;white-space:nowrap;flex-shrink:0;color:#aeb7ca}.card-header-title{font-size:11px;font-weight:600;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;min-width:0}.card-number{margin-left:auto;font-size:9px;color:#8d889b;flex-shrink:0}.card-stage .headline-photo{min-height:300px;border-radius:12px}.photo-kicker{font-size:10px;letter-spacing:.05em;color:#d0d9e9}.headline-photo h3{font-size:clamp(23px,2.35vw,30px);font-weight:750;line-height:1.5;letter-spacing:-.04em;color:#fff;margin:12px 0 0;word-break:keep-all;overflow-wrap:anywhere;text-shadow:0 2px 14px #000}.card-byline{padding:12px 11px 6px;display:flex;justify-content:space-between;align-items:center;gap:12px}.card-byline>div{display:flex;flex-wrap:wrap;gap:5px 12px;font-size:10px;color:#bdb7c9;line-height:1.7}.card-open{font-size:22px;color:#e3ddeb}a:focus-visible,button:focus-visible{outline:3px solid #8dbcf1;outline-offset:5px}.reduced-motion .headline-card{transition:none;transform:none}.reduced-motion .is-back{visibility:hidden!important}@media(max-width:1000px){.headline{gap:28px}.card-stage{padding-right:62px}.card-stage .headline-photo{min-height:285px}.headline-photo h3{font-size:25px}.current-story h2{font-size:21px}}@media(max-width:800px){.headline{grid-template-columns:minmax(0,1fr);gap:8px;padding:24px 0}.headline-copy{padding:0}.headline-intro br{display:none}.current-story{margin-top:22px;padding-top:20px}.headline-controls{margin-top:18px}.card-stage{max-width:650px;width:100%;margin:0 auto;padding:76px 64px 25px 2px;box-sizing:border-box}.card-stage .headline-photo{min-height:300px}}@media(max-width:480px){.card-stage{padding:58px 38px 20px 0}.headline-card{transform:translate(calc(var(--depth)*10px),calc(var(--depth)*-18px)) rotate(calc(2deg - var(--depth)*.35deg));border-radius:15px;padding:5px}.card-stage .headline-photo{min-height:270px;border-radius:9px}.headline-photo h3{font-size:23px}.card-masthead{padding:8px 7px 10px}.card-category-mark{font-size:9px}.card-header-title{font-size:10px}.card-byline{padding:10px 7px 4px}.current-story h2{font-size:22px}}@media(prefers-reduced-motion:reduce){.headline-card{transition:none;transform:none}.headline-card.is-back{visibility:hidden!important}}

/* Photo-first deck: preserve the reference's large, uninterrupted image planes. */
.headline{grid-template-columns:minmax(0,.68fr) minmax(0,1.32fr);gap:44px;padding:34px 0 42px}.headline-copy{padding-bottom:20px}.headline h1{font-size:48px}.headline-intro{font-size:13px}.current-story{margin-top:26px}.current-story h2{font-size:24px;line-height:1.6}.current-story p{font-size:12px;line-height:1.9}.card-stage{padding:115px 78px 45px 14px;perspective:1300px}.headline-card{border-radius:17px;padding:5px;background:linear-gradient(160deg,#35313e,#25232d);border:1px solid #4c4658;box-shadow:0 24px 46px -15px rgba(0,0,0,.65);transform:translate3d(calc(var(--depth)*25px),calc(var(--depth)*-34px),calc(var(--depth)*-30px)) rotateY(-9deg) skewY(4deg);transition:transform .75s cubic-bezier(.2,.8,.2,1),opacity .55s}.card-masthead{padding:11px 11px 13px;gap:10px}.card-category-mark{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:rgba(255,255,255,.06);font-size:0}.card-category-mark:before{content:'✦';font-size:13px;color:#c0b8d1}.card-header-title{font-size:12px;color:#ddd6e8;font-weight:650}.card-stage .headline-photo{min-height:335px;border-radius:11px}.card-stage .headline-photo :deep(.photo-content){display:none}.card-stage .headline-photo :deep(figcaption){font-size:8px;opacity:.75;padding:9px 12px}.card-stage .headline-photo :deep(.product-photo img){padding:18px}.card-byline{padding:9px 10px 4px}.card-byline>div{font-size:9px;color:#a9a2b8}.card-open{font-size:18px}.card-stage.is-swapping{pointer-events:none}.headline-card.is-leaving{animation:deck-drop .65s cubic-bezier(.3,.01,.7,1) both;pointer-events:none}
@keyframes deck-drop{0%{opacity:1;transform:translate3d(0,0,0) rotateY(-9deg) skewY(4deg)}55%{opacity:.8;transform:translate3d(-10px,60px,30px) rotateY(-7deg) skewY(4deg)}100%{opacity:0;transform:translate3d(-20px,100px,-70px) rotateY(-4deg) skewY(4deg)}}
@media(max-width:1000px){.headline{gap:26px;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr)}.card-stage{padding:96px 65px 35px 4px}.headline-card{transform:translate3d(calc(var(--depth)*20px),calc(var(--depth)*-29px),calc(var(--depth)*-25px)) rotateY(-7deg) skewY(3deg)}.card-stage .headline-photo{min-height:300px}.current-story h2{font-size:21px}}
@media(max-width:800px){.headline{grid-template-columns:minmax(0,1fr);gap:0}.headline-copy{padding-bottom:0}.card-stage{max-width:660px;padding:104px 66px 40px 6px;margin-top:0}.headline h1{font-size:42px}.card-stage .headline-photo{min-height:320px}}
@media(max-width:480px){.card-stage{padding:76px 38px 34px 2px}.headline-card{transform:translate3d(calc(var(--depth)*11px),calc(var(--depth)*-23px),calc(var(--depth)*-15px)) rotateY(-5deg) skewY(3deg)}.card-stage .headline-photo{min-height:270px}.card-header-title{font-size:10px}.card-masthead{padding:8px}.headline h1{font-size:39px}.current-story h2{font-size:22px}}
@media(prefers-reduced-motion:reduce){.headline-card,.headline-card.is-leaving{animation:none;transition:none;transform:none}.headline-card.is-back{visibility:hidden!important}}.reduced-motion .headline-card{animation:none;transition:none;transform:none}

.rotation-status{margin-top:15px;font-size:10px;color:#96a5ba;line-height:1.8}.rotation-progress{height:2px;background:#29364a;margin-top:10px;width:130px;border-radius:2px;overflow:hidden}.rotation-progress>span{display:block;width:100%;height:100%;background:#94bddf;transform:scaleX(0);transform-origin:left}.rotation-progress.is-running>span{animation:headline-progress 4.5s linear forwards}@keyframes headline-progress{to{transform:scaleX(1)}}@media(prefers-reduced-motion:reduce){.rotation-progress.is-running>span{animation:none}}
</style>
