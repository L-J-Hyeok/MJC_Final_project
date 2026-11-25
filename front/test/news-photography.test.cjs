const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {transformSync}=require('@babel/core')
const credits=require('../src/data/news-photo-credits.json')
const code=transformSync(fs.readFileSync(path.join(__dirname,'../src/utils/newsPhotography.js'),'utf8'),{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
const loaded={exports:{}};new Function('require','module','exports',code)(()=>credits,loaded,loaded.exports)
const {newsPhoto}=loaded.exports
test('verified related model image takes priority over a category photograph',()=>{
 const photo=newsPhoto({product_category:'tablet',related_devices:[{name:'Verified model',image_url:'/images/products/verified.png'}]})
 assert.equal(photo.kind,'product');assert.equal(photo.title,'Verified model');assert.equal(photo.url,'/images/products/verified.png')
})
test('unverified remote image is not used as an exact product photograph',()=>{
 const photo=newsPhoto({product_category:'smartphone',related_devices:[{image_url:'https://example.com/unknown.jpg'}]})
 assert.equal(photo.kind,'illustrative');assert(photo.caption.includes('기사 속 모델의 사진이 아닙니다'))
})
test('all downloaded editorial photographs have an existing local file and public license record',()=>{
 assert(Object.keys(credits).length>=5)
 for(const photo of Object.values(credits)){
   assert.equal(photo.license,'CC0');assert(photo.source.startsWith('https://commons.wikimedia.org/'))
   const bytes=fs.readFileSync(path.join(__dirname,'../public',photo.url))
   assert.equal(bytes[0],0xff);assert.equal(bytes[1],0xd8);assert(bytes.length>10000)
 }
 for(const category of ['smartphone','laptop','tablet','smartwatch','earbuds','speaker','pc','industry'])assert(newsPhoto({product_category:category}).url.startsWith('/images/news/'))
})
