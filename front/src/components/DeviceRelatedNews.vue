<template>
  <section class="related-news" aria-labelledby="related-news-title">
    <header><span>함께 읽기</span><h2 id="related-news-title">관련 최신 뉴스</h2></header>
    <p v-if="loading" role="status">관련 뉴스를 불러오고 있습니다.</p>
    <template v-else>
      <div v-if="error" role="alert"><p>관련 뉴스를 불러오지 못했습니다.</p><button type="button" @click="retry++">다시 불러오기</button></div>
      <div v-if="article" class="news-card">
        <component :is="internalArticle ? 'router-link' : 'a'" :to="internalArticle ? '/news/'+encodeURIComponent(article.id) : undefined" :href="internalArticle ? undefined : safeDeviceLink(article.source_url)" :target="internalArticle ? undefined : '_blank'" :rel="internalArticle ? undefined : 'noopener noreferrer'">
          <h3>{{ article.title }}</h3><p>{{ article.publisher || sourceHost(article.source_url) }}<span aria-hidden="true"> · </span><time v-if="article.source_published_on" :datetime="article.source_published_on">{{ sourceDate(article.source_published_on) }}</time><span v-else>원문 날짜 정보 없음</span></p>
          <span v-if="!internalArticle" class="external-label">외부 기사 · 새 탭에서 원문 보기 ↗</span>
        </component>
        <p v-if="!internalArticle" class="news-note">{{ sourceDate(article.checked_on) }} 확인한 기사입니다. 자동 갱신되지 않습니다.</p>
      </div>
      <p v-else-if="!error">이 기기와 연결된 뉴스가 아직 없습니다.</p>
    </template>
  </section>
</template>
<script setup>
import {computed,ref,watch} from 'vue'
import {fetchEditorial} from '../api/admin'
import {relatedDeviceNews,safeDeviceLink} from '../utils/deviceDetail'
import externalNews from '../data/device-news-links.json'
const props=defineProps({category:{type:String,required:true},modelId:{type:[String,Number],required:true},modelName:{type:String,default:''}})
const rows=ref([]),loading=ref(true),error=ref(false),retry=ref(0)
const internalArticle=computed(()=>relatedDeviceNews(rows.value,props.category,props.modelId)[0])
const externalArticle=computed(()=>externalNews.find(item=>item.category===props.category && item.model_id===String(props.modelId) && item.model_name===props.modelName && safeDeviceLink(item.source_url)))
const article=computed(()=>internalArticle.value || externalArticle.value)
const sourceHost=value=>{try{return new URL(value).hostname}catch{return '출처 정보 없음'}}
const sourceDate=value=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium'}).format(date):'원문 날짜 정보 없음'}
watch(()=>[props.category,props.modelId,retry.value],async(_,previous,onCleanup)=>{
  const controller=new AbortController()
  onCleanup(()=>controller.abort())
  loading.value=true;error.value=false;rows.value=[]
  try {
    const result=await fetchEditorial('news',undefined,controller.signal)
    if(!controller.signal.aborted){if(!Array.isArray(result.data))throw new Error('Invalid news response');rows.value=result.data}
  } catch(err){if(!controller.signal.aborted)error.value=true}
  finally{if(!controller.signal.aborted)loading.value=false}
},{immediate:true})
</script>
<style scoped>
.related-news{padding-top:18px;border-top:1px solid var(--line);min-width:0}.related-news header>span{font-size:11px;color:var(--text-sub)}.related-news h2{font-size:18px;color:var(--text);margin:5px 0 12px}.related-news p{font-size:12px;line-height:1.8;color:var(--text-sub);overflow-wrap:anywhere}.related-news a{display:block;padding:4px 0;color:var(--text);text-decoration:none}.related-news h3{font-size:16px;line-height:1.6;letter-spacing:-.025em;overflow-wrap:anywhere;word-break:keep-all}.news-card a p{margin-top:7px}.external-label{display:block;margin-top:8px;font-size:12px;color:var(--text2)}.related-news .news-note{margin-top:10px;font-size:11px}.related-news a:hover h3{text-decoration:underline;text-underline-offset:4px}.related-news button{min-height:44px;padding:8px 14px;margin:8px 0 12px;border:1px solid var(--line2);border-radius:8px;color:var(--text);background:var(--surface-white);cursor:pointer}.related-news :focus-visible{outline:2px solid var(--text);outline-offset:3px}
</style>
