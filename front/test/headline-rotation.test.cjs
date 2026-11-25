const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {transformSync}=require('@babel/core')
const moduleCode=transformSync(fs.readFileSync(path.join(__dirname,'../src/utils/headlineRotation.js'),'utf8'),{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
const loaded={exports:{}};new Function('module','exports',moduleCode)(loaded,loaded.exports)
const {createHeadlineRotation}=loaded.exports
test('article links pause for reading, but next/play controls and surrounding copy do not',()=>{
 const reading={closest:selector=>selector.includes('.headline-card')?{}:null}
 const control={closest:()=>null}
 assert(loaded.exports.isHeadlineReadingTarget(reading))
 assert(!loaded.exports.isHeadlineReadingTarget(control))
 assert(!loaded.exports.isHeadlineReadingTarget(null))
 const {r,pending}=setup(stories);r.setFlag('running',true)
 r.setFlag('focused',loaded.exports.isHeadlineReadingTarget(reading));assert(!pending())
 r.setFlag('focused',loaded.exports.isHeadlineReadingTarget(control));r.move(1);assert(pending())
 r.setFlag('paused',true);r.setFlag('paused',false);assert(pending())
})
test('headline selection varies product categories while preserving real article IDs',()=>{
 const rows=[{id:'p1',source_published_on:'2026-11-24',product_category:'smartphone'}, {id:'p2',source_published_on:'2026-11-23',product_category:'smartphone'}, {id:'l1',source_published_on:'2026-11-22',product_category:'laptop'}, {id:'t1',source_published_on:'2026-11-21',product_category:'tablet'}]
 assert.deepEqual(loaded.exports.selectHeadlineStories(rows,3).map(r=>r.id),['p1','l1','t1'])
 assert.deepEqual(loaded.exports.selectHeadlineStories(rows,5).map(r=>r.id),['p1','l1','t1','p2'])
 assert.deepEqual(loaded.exports.selectHeadlineStories([]),[])
})
function setup(items){let callback=null;const r=createHeadlineRotation({schedule:fn=>{callback=fn;return fn},cancel:fn=>{if(callback===fn)callback=null}});r.setItems(items);return {r,tick(){const next=callback;callback=null;next?.()},pending:()=>Boolean(callback)}}
const stories=[{id:'first',title:'매우 긴 한국어 기사 제목 '.repeat(10)},{id:'second',title:'짧은 제목'},{id:'third',title:'셋째 기사'}]
test('zero and one article never schedule auto rotation',()=>{const {r,pending}=setup([]);r.setFlag('running',true);r.move(1);assert.equal(r.snapshot().active,null);assert(!pending());r.setItems(stories.slice(0,1));r.move(-1);assert.equal(r.snapshot().active.id,'first');assert(!pending())})
test('next, previous and automatic transitions share one article identity and wrap correctly',()=>{const {r,tick,pending}=setup(stories);r.setFlag('running',true);assert(pending());tick();assert.equal(r.snapshot().active.id,'second');r.move(-1);assert.equal(r.snapshot().active.id,'first');r.move(-1);assert.equal(r.snapshot().active.id,'third');r.move(1);assert.equal(r.snapshot().active.id,'first')})
test('hover, keyboard focus, manual pause, reduced motion and hidden page each stop autoplay',()=>{for(const flag of ['hovered','focused','pressed','paused','reduced','hidden']){const {r,tick,pending}=setup(stories);r.setFlag('running',true);r.setFlag(flag,true);assert(!pending(),flag);tick();assert.equal(r.snapshot().active.id,'first');r.setFlag(flag,false);assert(pending(),flag);r.dispose();assert(!pending())}})
test('manual next remains usable when motion is reduced and updates linked article',()=>{const {r,pending}=setup(stories);r.setFlag('running',true);r.setFlag('reduced',true);r.move(1);assert.equal('/news/'+r.snapshot().active.id,'/news/second');assert(!pending())})
test('data refresh preserves active ID, resets removed article and dispose clears timers',()=>{const {r,pending}=setup(stories);r.select(1);r.setItems([stories[2],stories[1]]);assert.equal(r.snapshot().active.id,'second');assert.equal(r.snapshot().index,1);r.setItems([stories[0]]);assert.equal(r.snapshot().active.id,'first');r.setItems(stories);r.setFlag('running',true);assert(pending());r.dispose();assert(!pending())})
