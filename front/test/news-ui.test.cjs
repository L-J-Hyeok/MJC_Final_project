const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {parse,compileScript}=require('@vue/compiler-sfc'),{transformSync}=require('@babel/core'),vue=require('vue'),{renderToString}=require('@vue/server-renderer')
function loadExtra(file,mocks={}){
 const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8')
 const script=file.endsWith('.vue')?compileScript(parse(source).descriptor,{id:'news-test',inlineTemplate:true}).content:source
 const code=transformSync(script,{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
 const output={exports:{}}
 new Function('require','module','exports',code)(name=>mocks[name]||require(name),output,output.exports)
 return output.exports
}
const rotation=loadExtra('utils/headlineRotation.js')
const photography=loadExtra('utils/newsPhotography.js')
const deviceDetail=loadExtra('utils/deviceDetail.js',{'./storageCapacity.js':require('../src/utils/storageCapacity.js')})
const articleImage=loadExtra('components/NewsArticleImage.vue',{'../utils/newsPhotography':photography})
function headlineComponent(vueModule,carousel=rotation){
 return loadExtra('components/NewsHeadlines.vue',{'vue':vueModule,'../utils/headlineRotation':carousel,'./NewsArticleImage.vue':articleImage}).default
}
async function render(data,id='',failure,edition=[],photos=[],photoFailure){
 const mockedVue={...vue,watch(source,callback,options){
  if(options?.immediate){
   const task=callback(typeof source==='function'?source():undefined,undefined,()=>{})
   vue.onServerPrefetch(()=>task)
  }
  return ()=>{}
 }}
 const editorial=loadExtra('utils/newsEditorial.js',{'../data/news-edition.json':edition})
 const view=loadExtra('views/NewsView.vue',{
  '../utils/deviceDetail':deviceDetail,
  '../utils/newsEditorial':editorial,
  '../utils/headlineRotation':rotation,
  '../utils/newsPhotography':photography,
  '../data/news-photos.json':require('../src/data/news-photos.json'),
  '../components/NewsHeadlines.vue':{default:headlineComponent(mockedVue),__esModule:true},
  '../components/NewsArticleImage.vue':articleImage,
  'vue':mockedVue,
  'vue-router':{useRoute:()=>({params:{id}})},
  '../api/admin':{
   fetchEditorial:async(channel,requested)=>{
    assert.equal(channel,'news')
    assert.equal(requested,id||undefined)
    if(failure)throw failure
    return {data}
   },
   fetchNewsPhotos:async()=>{
    if(photoFailure)throw photoFailure
    return {data:photos}
   }
  },
  '../components/CommunityDeviceCard.vue':{default:{render:()=>vue.h('aside','기기 정보 보기')},__esModule:true}
 }).default
 const app=vue.createSSRApp(view)
 app.component('router-link',{setup:(_,ctx)=>()=>vue.h('a',ctx.attrs,ctx.slots.default?.())})
 return renderToString(app)
}
const article={id:'one',title:'<script>제목</script>',body:'자체 요약 본문',excerpt:'자체 요약',source_url:'https://example.com/news',source_published_on:'2025-03-04',published_at:'2026-11-23',publisher:'공식 뉴스룸',product_category:'tablet',related_devices:[{model_id:'11'}]}
const verifiedPhoto=item=>({
 article_id:item.id,
 article_source_url:item.source_url,
 url:'https://images.example.com/'+item.id+'.jpg',
 alt:'관람객이 기기를 체험하는 모습',
 caption:'발표 현장 체험존',
 credit:'공식 현장 사진',
 source_url:'https://example.com/gallery',
 rights_url:'https://example.com/photo-terms',
})

async function mountFeed(t,data){
 const editorial=loadExtra('utils/newsEditorial.js',{'../data/news-edition.json':[]})
 const view=loadExtra('views/NewsView.vue',{
  'vue':{...vue,vModelText:{},vModelCheckbox:{}},
  'vue-router':{useRoute:()=>({params:{}})},
  '../api/admin':{fetchEditorial:async()=>({data}),fetchNewsPhotos:async()=>({data:[]})},
  '../utils/deviceDetail':deviceDetail,
  '../utils/newsEditorial':editorial,
  '../utils/headlineRotation':rotation,
  '../utils/newsPhotography':photography,
  '../data/news-photos.json':[],
  '../components/NewsHeadlines.vue':{default:{render:()=>null},__esModule:true},
  '../components/NewsArticleImage.vue':articleImage,
  '../components/CommunityDeviceCard.vue':{default:{render:()=>null},__esModule:true},
 }).default
 const node=type=>({type,children:[],props:{}})
 function detach(el){
  if(!el.parent)return
  el.parent.children.splice(el.parent.children.indexOf(el),1)
  el.parent=null
 }
 const renderer=vue.createRenderer({
  createElement:node,createText:text=>({...node('#text'),text}),createComment:node,
  setText:(el,text)=>{el.text=text},setElementText:(el,text)=>{el.text=text;el.children=[]},
  patchProp:(el,key,previous,next)=>{el.props[key]=next},
  insert(el,parent,anchor){detach(el);const at=anchor?parent.children.indexOf(anchor):-1;parent.children.splice(at<0?parent.children.length:at,0,el);el.parent=parent},
  remove:detach,parentNode:el=>el.parent,nextSibling:el=>el.parent?.children[el.parent.children.indexOf(el)+1],
 })
 const root=node('root'),app=renderer.createApp(view)
 app.component('router-link',{props:['to'],setup:(props,{slots})=>()=>vue.h('a',{href:props.to},slots.default?.())})
 t.after(()=>app.unmount())
 app.mount(root)
 const all=(el=root)=>[el,...el.children.flatMap(child=>all(child))]
 const text=el=>el ? el.text??el.children.map(text).join('') : ''
 const hasClass=(el,name)=>String(el.props.class||'').split(' ').includes(name)
 const find=name=>all().find(el=>hasClass(el,name))
 async function flush(){for(let i=0;i<3;i++){await Promise.resolve();await vue.nextTick()}}
 await flush()
 return {
  all,text,find,flush,
  cards:()=>all().filter(el=>hasClass(el,'news-card')),
  async more(){const button=find('more-news');assert(button);assert.equal(text(button),'기사 더 보기');button.props.onClick();await flush()},
  async search(value){all().find(el=>el.props.type==='search').props['onUpdate:modelValue'](value);await flush()},
  async category(label){all().find(el=>el.type==='button'&&text(el)===label).props.onClick();await flush()},
  async related(value){all().find(el=>el.props.type==='checkbox').props['onUpdate:modelValue'](value);await flush()},
 }
}

test('feed displays six at a time, hides more at the end and resets after search/category/related filters',async t=>{
 const rows=Array.from({length:19},(_,index)=>({...article,
  id:'paging-'+index,title:(index<13?'폰':'태블릿')+' 기사 '+index,
  source_url:'https://example.com/paging/'+index,
  source_published_on:'2026-11-'+String(20-index).padStart(2,'0'),
  product_category:index<13?'smartphone':'tablet',related_devices:index<13?[{model_id:'11'}]:[],
 }))
 const feed=await mountFeed(t,rows)
 assert.equal(feed.cards().length,6)
 assert.equal(feed.text(feed.find('more-news')),'기사 더 보기')
 await feed.more();assert.equal(feed.cards().length,12)
 await feed.more();assert.equal(feed.cards().length,18)
 await feed.more();assert.equal(feed.cards().length,19)
 assert.equal(feed.find('more-news'),undefined)
 const links=feed.all().filter(el=>el.type==='a'&&el.props.href?.startsWith('/news/paging-'))
 assert.equal(new Set(links.map(el=>el.props.href)).size,19)

 await feed.search('폰 기사');assert.equal(feed.cards().length,6)
 await feed.more();assert.equal(feed.cards().length,12)
 await feed.more();assert.equal(feed.cards().length,13)
 assert.equal(feed.find('more-news'),undefined)
 await feed.search('없는 검색어');assert.equal(feed.cards().length,0)
 assert.equal(feed.find('more-news'),undefined)
 await feed.search('');assert.equal(feed.cards().length,6)
 await feed.more();assert.equal(feed.cards().length,12)

 await feed.category('태블릿');assert.equal(feed.cards().length,6)
 assert.equal(feed.find('more-news'),undefined)
 await feed.category('전체');assert.equal(feed.cards().length,6)
 await feed.more();assert.equal(feed.cards().length,12)
 await feed.related(true);assert.equal(feed.cards().length,6)
 await feed.more();assert.equal(feed.cards().length,12)
 await feed.related(false);assert.equal(feed.cards().length,6)
})

test('news list renders real API data, device filter, featured layout and escapes titles',async()=>{const html=await render([article],'',null,[],[verifiedPhoto(article)]);assert(html.includes('자체 요약'));assert(html.includes('관련 기기 있는 기사'));assert(html.includes('주요 소식'));assert(!html.includes('wall-track'));assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert(html.includes('헤드라인 카드'))})
test('detail separates source date from registration and renders related devices',async()=>{const html=await render(article,'one');assert(html.includes('원문 발행'));assert(html.includes('서비스 공개일'));assert(html.includes('기기 정보 보기'));assert(html.includes('원문에서 확인하기'))})
test('the S26 article places its three related devices in one row',async()=>{
 const edition=require('../src/data/news-edition.json')
 const s26=edition.find(item=>item.id==='release-galaxy-s26')
 const html=await render(null,s26.id,null,edition)
 assert(html.includes('class="related-devices three-across"'))
 assert.equal((html.match(/기기 정보 보기/g)||[]).length,3)
 assert(!(await render(article,'one')).includes('three-across'))
})
test('empty, unavailable and hidden article states remain distinct',async()=>{assert((await render([])).includes('아직 공개된 IT 뉴스가 없습니다'));assert((await render(null,'hidden',{status:404})).includes('현재 공개되지 않았습니다'));assert((await render(null,'',{status:503})).includes('뉴스를 불러오지 못했습니다'))})
test('article sections are readable headings, source follows devices and markup stays escaped',async()=>{
 const html=await render({...article,body:'짧은 도입\n\n## 주요 변화\n\n<script>alert(1)</script>'},'one')
 assert(/<h2[^>]*>주요 변화<\/h2>/.test(html))
 assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
 assert(!html.includes('<script>'))
 assert(html.indexOf('기사 속 기기')<html.indexOf('출처와 원문'))
})
test('featured stories are not repeated in the unfiltered article feed',async()=>{
 const html=await render([article],'',null,[],[verifiedPhoto(article)])
 assert.equal((html.match(/&lt;script&gt;제목&lt;\/script&gt;/g)||[]).length,2)
})
test('the feed keeps mixed-media cards in date order and reserves a thumbnail only for an article with a photo',async()=>{
 const featured=Array.from({length:6},(_,i)=>({...article,id:`featured-${i}`,source_url:`https://example.com/featured/${i}`}))
 const text={...article,id:'text',title:'사진 없는 기사',source_url:'https://example.com/text',source_published_on:'2025-03-03'}
 const illustrated={...article,id:'illustrated',title:'사진 있는 기사',source_url:'https://example.com/illustrated',source_published_on:'2025-03-02',photo:{url:'/images/product.jpg',title:'제품 사진',kind:'product'}}
 const html=await render([...featured,illustrated,text],'',null,[],[...featured,illustrated].map(verifiedPhoto))
 const cards=Array.from(html.matchAll(/<article[^>]*class="news-card"[^>]*>[\s\S]*?<\/article>/g),match=>match[0])
 assert.equal(cards.length,2)
 assert(cards[0].includes(text.title))
 assert(!cards[0].includes('feed-photo'))
 assert(cards[1].includes(illustrated.title))
 assert.match(cards[1],/사진 있는 기사[\s\S]*feed-photo[\s\S]*https:\/\/images\.example\.com\/illustrated\.jpg/)
 assert(cards[1].includes('관람객이 기기를 체험하는 모습'))
 assert(!cards[1].includes('<figcaption'))
 assert(!cards[1].includes('/images/product.jpg'))
})
test('the first unfiltered page mixes verified photos into the feed without losing or duplicating articles',async()=>{
 const makeStories=(prefix,count,month)=>Array.from({length:count},(_,i)=>{
  const id=prefix+'-'+(i+1)
  return {...article,id,title:id,source_url:'https://example.com/'+id,
    source_published_on:'2025-'+month+'-'+String(28-i).padStart(2,'0')}
 })
 const headline=makeStories('headline',6,'04')
 const text=makeStories('text',10,'03')
 const illustrated=makeStories('illustrated',4,'02')
 const photos=[...headline,...illustrated].map(verifiedPhoto)
 const html=await render([...headline,...text,...illustrated],'',null,[],photos)
 const cards=Array.from(html.matchAll(/<article[^>]*class="news-card"[^>]*>[\s\S]*?<\/article>/g), match=>match[0])
 assert.equal(cards.length,6)
 assert.deepEqual(cards.map(card=>card.match(/to="\/news\/([^"]+)"/)[1]),
  ['text-1','illustrated-1','text-2','text-3','illustrated-2','text-4'])
 const pictureCards=cards.filter(card=>card.includes('feed-photo'))
 assert.equal(pictureCards.length,2)
 assert.match(pictureCards[0],/datetime="2025-02-28"[\s\S]*illustrated-1\.jpg/)
 assert.match(html,/>기사 더 보기<\/button>/)
 assert(!/기사 더 보기\s*\(/.test(html))
 const catalog=loadExtra('utils/newsEditorial.js',{'../data/news-edition.json':[]})
 const indexedPhotos=photography.indexEditorialPhotos(photos)
 const rows=[...text,...illustrated].map(item=>photography.withEditorialPhoto(item,indexedPhotos))
 const mixed=catalog.mixNewsFeedPhotos(rows,6)
 assert.deepEqual(mixed.slice(6).map(item=>item.id),['text-5','text-6','text-7','text-8','text-9','text-10','illustrated-3','illustrated-4'])
 assert.equal(new Set(mixed.map(item=>item.id)).size,rows.length)
 assert.equal(catalog.mixNewsFeedPhotos(text,6),text)
})
test('feed previews use the first two stored body paragraphs without section headings or truncated summaries',async()=>{
 const body='첫 소식입니다. 두 번째 문장입니다. 세 번째 문장입니다.\r\n\r\n## 상세\r\n\r\n두 번째 문단입니다.\r\n\r\n세 번째 문단은 상세에서 확인합니다.'
 const html=await render([{...article,body,excerpt:'첫 소식입니다. ## 잘리던 섹션…'}])
 assert(html.includes('첫 소식입니다. 두 번째 문장입니다. 세 번째 문장입니다. 두 번째 문단입니다.'))
 assert(!html.includes('세 번째 문단은 상세에서 확인합니다.'))
 assert(!html.includes('## 상세'))
 assert(!html.includes('잘리던 섹션'))
})
test('one headline stays static with matching copy and card destinations',async()=>{
 const html=await render([article],'',null,[],[verifiedPhoto(article)])
 assert.equal((html.match(/to="\/news\/one"/g)||[]).length,2)
 assert.match(html,/class="headline-card[^"]*"[^>]*>[\s\S]*?<img[\s\S]*?class="card-header-title"/)
 assert(!html.includes(article.publisher))
 assert(!html.includes('<time'))
 assert(!html.includes('aria-label="다음 기사"'))
 assert(!html.includes('일시정지'))
})
test('the headline wall exposes two rows per column with a buffered incoming card and no visible controls',async()=>{
 const longTitle='긴 한국어 헤드라인을 잘라내지 않고 온전히 보여주는 기사 '.repeat(3)
 const items=[{...article,title:longTitle},...Array.from({length:5},(_,i)=>({...article,id:'other-'+i,title:'기사 '+i,source_url:'https://example.com/news/'+i}))]
 const html=await render(items,'',null,[],items.map(verifiedPhoto))
 assert(html.includes(longTitle))
 assert(!html.includes('headline-controls'))
 assert(!html.includes('rotation-progress'))
 assert(!html.includes('기사 읽기'))
 assert.equal((html.match(/class="headline-track[^\"]*"/g)||[]).length,2)
 const cards=Array.from(html.matchAll(/<a[^>]*class="headline-card[^>]*>/g),match=>match[0])
 assert.equal(cards.length,6)
 assert.deepEqual(cards.filter(card=>!card.includes('aria-hidden="true"')).map(card=>card.match(/to="([^"]+)"/)[1]),['/news/one','/news/other-0','/news/other-3','/news/other-2'])
 assert.equal(cards.filter(card=>card.includes('tabindex="-1"')).length,2)
 assert.match(cards[0],/aria-current="true"/)
 assert.equal((html.match(/to="\/news\/one"/g)||[]).length,2)
})

test('the headline wall only rotates stories with verified photographs',async()=>{
 const text={...article,id:'latest',source_published_on:'2026-11-30'}
 const photo={...article,id:'illustrated',source_url:'https://example.com/with-image'}
 const legacy={...article,id:'legacy',source_url:'https://example.com/legacy',photo:{url:'/images/product.jpg',title:'제품 사진',kind:'product'}}
 const html=await render([text,photo,legacy],'',null,[],[verifiedPhoto(photo)])
 assert.match(html,/<h2[^>]*><a[^>]*to="\/news\/illustrated"/)
 assert.equal((html.match(/class="headline-card[^"]*"/g)||[]).length,1)
 assert.match(html,/class="headline-card[^>]*>[\s\S]*?https:\/\/images\.example\.com\/illustrated\.jpg/)
 assert(!html.includes('<figcaption'))
 assert(html.includes('/news/latest'))
 assert(html.includes('/news/legacy'))
 assert(!html.includes('/images/product.jpg'))
})

test('published news excludes guides and known seed data, and unavailable guides show an article not-found state',async()=>{
 const guide={...article,id:'guide-laptop-2',kind:'device-guide',title:'제거된 구매 가이드'}
 const fixture={...article,id:'dea59b41-31c5-4ece-8458-ec66ecb67158',title:'test1123'}
 const list=await render([article,guide,fixture])
 assert(!list.includes(guide.title))
 assert(!list.includes(fixture.title))
 assert((await render(null,guide.id)).includes('현재 공개되지 않았습니다'))
})
test('bundled editorial opens with its original URL and database photo, with a text fallback on API failure',async()=>{
 const edition=require('../src/data/news-edition.json')
 const list=await render(null,'',{status:503},edition)
 const bundledPhoto=edition.find(item=>item.id==='galaxy-z8-foldables-three-formats').editorial_photo
 assert(list.includes('일부 소식을 불러오지 못했습니다'))
 assert(list.includes('헤드라인 카드'))
 assert(list.includes(bundledPhoto.url))
 const bundledDetail=await render(null,bundledPhoto.article_id,null,edition,[],{status:503})
 assert(bundledDetail.includes(bundledPhoto.caption))
 assert(bundledDetail.includes(bundledPhoto.rights_url))
 assert(!list.includes('구매 가이드'))
 assert.equal(new Set(edition.map(item=>item.id)).size,edition.length)
 assert.equal(new Set(edition.map(item=>item.source_url)).size,edition.length)
 for(const feature of edition){
   assert(feature.body.includes('## '))
   assert(feature.excerpt.length>20)
   assert(Number.isFinite(Date.parse(feature.source_published_on)))
 }
 for(const feature of [edition[0],edition.at(-1)]){
   const photo=verifiedPhoto(feature)
   const html=await render(null,feature.id,null,edition,[photo])
   assert(html.includes(photo.url))
   assert(html.includes(photo.alt))
   assert(html.includes(photo.caption))
   assert(html.includes(photo.source_url))
   assert(html.includes(photo.rights_url))
   assert(html.includes(feature.source_url))
   assert(html.includes('<h2'))
   const fallback=await render(null,feature.id,null,edition,[],{status:503})
   assert(!fallback.includes('detail-photo'))
   assert(fallback.includes(feature.source_url))
 }
})

test('a server without the photo route uses the verified snapshot while a live empty response takes precedence',async()=>{
 const edition=require('../src/data/news-edition.json')
 const photo=require('../src/data/news-photos.json').find(entry=>entry.article_id==='feature-iphone-duo')
 const detail=await render(null,photo.article_id,null,edition,[],{status:404})
 assert(detail.includes('쿠알라룸푸르 애플 TRX'))
 assert(detail.includes(photo.credit))
 assert(!(await render(null,photo.article_id,null,edition)).includes('detail-photo'))
})

test('headline motion preserves the visible rows at the loop seam and ignores mouse focus',async t=>{
 const events=new Map()
 const frames=new Map()
 let frameId=0
 const previousWindow=global.window,previousDocument=global.document
 const add=(key,handler)=>events.set(key,handler)
 const remove=key=>events.delete(key)
 let app
 global.window={
  matchMedia:()=>({matches:false,addEventListener:add,removeEventListener:remove}),
  requestAnimationFrame:callback=>{frames.set(++frameId,callback);return frameId},
  cancelAnimationFrame:id=>frames.delete(id),
 }
 global.document={hidden:false,addEventListener:add,removeEventListener:remove}
 t.after(()=>{try{app?.unmount()}finally{global.window=previousWindow;global.document=previousDocument}})

 const collection=require('../src/data/news-edition.json')
 const items=collection.slice(0,6).map(item=>({...item,editorial_photo:verifiedPhoto(item)}))
 const component=headlineComponent(vue)
 const node=type=>({type,children:[],props:{},style:{setProperty(key,value){this.values[key]=value},values:{}}})
 function detach(el){
  if(!el.parent)return
  const siblings=el.parent.children
  siblings.splice(siblings.indexOf(el),1)
  el.parent=null
 }
 const renderer=vue.createRenderer({
  createElement:node,createText:text=>({...node('#text'),text}),createComment:node,
  setText:(el,text)=>{el.text=text},
  setElementText:(el,text)=>{el.text=text;el.children=[]},
  patchProp:(el,key,previous,next)=>{el.props[key]=next},
  insert(el,parent,anchor){detach(el);const at=anchor?parent.children.indexOf(anchor):-1;parent.children.splice(at<0?parent.children.length:at,0,el);el.parent=parent},
  remove:detach,parentNode:el=>el.parent,nextSibling:el=>el.parent?.children[el.parent.children.indexOf(el)+1]
 })
 const root=node('root')
 const visited=[]
 const unavailable=[]
 app=renderer.createApp(component,{items,onPhotoUnavailable:url=>unavailable.push(url)})
 app.component('router-link',{
  props:['to'],
  setup(props,{slots}){return ()=>vue.h('a',{href:props.to,onClick:()=>visited.push(props.to)},slots.default?.())}
 })
 app.mount(root)
 const descendants=(el,predicate)=>[...(predicate(el)?[el]:[]),...el.children.flatMap(child=>descendants(child,predicate))]
 const get=(predicate,el=root)=>descendants(el,predicate)[0]
 const hasClass=(el,cls)=>String(el.props.class).split(' ').includes(cls)
 const active=()=>get(el=>hasClass(el,'is-front'))
 const stage=()=>get(el=>hasClass(el,'card-stage'))
 const visibleCards=()=>descendants(stage(),el=>hasClass(el,'headline-card')&&el.props['aria-hidden']!=='true')
 const progress=()=>stage().style.values['--headline-flow-progress']
 const textOf=el=>el.text??el.children.map(textOf).join('')
 async function paint(time){
  const pending=[...frames.values()]
  frames.clear()
  for(const callback of pending)callback(time)
  await vue.nextTick()
 }
 function assertActive(item,photo){
  assert.equal(textOf(get(el=>hasClass(el,'headline-cta'))),item.title)
  assert.equal(active().props.href,'/news/'+item.id)
  assert.equal(get(el=>hasClass(el,'headline-cta')).props.href,active().props.href)
  const img=get(el=>el.type==='img',active())
  assert.equal(img?.props.src,photo)
 }

 assertActive(items[0],items[0].editorial_photo.url)
 assert.equal(frames.size,1)
 assert.equal(stage().props.onMouseenter,undefined)
 const header=get(el=>hasClass(el,'headline'))
 header.props.onFocusin({target:{matches:()=>false,closest:()=>visibleCards()[1]}})
 assert.equal(frames.size,1)
 await paint(0)
 await paint(2250)
 assert.equal(progress(),.5)
 header.props.onFocusin({target:{matches:()=>true,closest:()=>visibleCards()[1]}})
 assert.equal(frames.size,0)
 header.props.onFocusout({currentTarget:{contains:()=>false},relatedTarget:null})
 await paint(3000)
 assert.equal(progress(),.5)
 await paint(5249)
 const before=visibleCards().map(el=>el.props.href)
 await paint(5251)
 assert.equal(progress(),0)
 assert.deepEqual(visibleCards().map(el=>el.props.href),before)
 assertActive(items[1],items[1].editorial_photo.url)
 await paint(5267)
 await paint(9767)
 assertActive(items[2],items[2].editorial_photo.url)
 get(el=>el.type==='img',active()).props.onError()
 await vue.nextTick()
 assertActive(items[2],undefined)
 assert.deepEqual(unavailable,[items[2].editorial_photo.url])
 active().props.onClick()
 visibleCards()[2].props.onClick()
 assert.deepEqual(visited,['/news/'+items[2].id,'/news/'+items[0].id])
 assert.equal(frames.size,1)
 events.get('change')({matches:true})
 await vue.nextTick()
 assert(hasClass(stage(),'reduced-motion'))
 assert.equal(frames.size,0)
 assert.equal(progress(),0)
 assertActive(items[2],undefined)
})
