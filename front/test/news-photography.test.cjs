const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {transformSync}=require('@babel/core')
const credits=require('../src/data/news-photo-credits.json')
const code=transformSync(fs.readFileSync(path.join(__dirname,'../src/utils/newsPhotography.js'),'utf8'),{configFile:false,babelrc:false,plugins:[require.resolve('@babel/plugin-transform-modules-commonjs')]}).code
const loaded={exports:{}};new Function('require','module','exports',code)(require,loaded,loaded.exports)
const {newsPhoto,indexEditorialPhotos,withEditorialPhoto}=loaded.exports
test('verified related model image takes priority over a category photograph',()=>{
 const photo=newsPhoto({product_category:'tablet',related_devices:[{name:'Verified model',image_url:'/images/products/verified.png'}]})
 assert.equal(photo.kind,'product');assert.equal(photo.title,'Verified model');assert.equal(photo.url,'/images/products/verified.png')
})
test('only explicit same-series or verified related product photography is used',()=>{
 assert.equal(newsPhoto({product_category:'smartphone',related_devices:[{image_url:'https://example.com/unknown.jpg'}]}),null)
 assert.equal(newsPhoto({product_category:'tablet'}),null)
 const series=newsPhoto({photo:{kind:'series',title:'Series',url:'/images/products/series.png'}})
 assert.equal(series.kind,'series')
 assert.match(series.caption,/같은 시리즈 이미지/)
})

test('editorial photographs require the original article ID and source and complete HTTPS attribution',()=>{
 const story={id:'feature-news',source_url:'https://example.com/story'}
 const photo={
  article_id:story.id,article_source_url:story.source_url,url:'https://example.com/photo.jpg',
  alt:'직접 제품을 체험하는 모습',caption:'공개 행사',credit:'공식 뉴스룸',
  source_url:'https://example.com/photos',rights_url:'https://example.com/rights',
 }
 const photos=indexEditorialPhotos([photo,null,{...photo,article_id:'bad',url:'javascript:alert(1)'},{...photo,article_id:'bad-link',source_url:'https://name@example.com/photo'},{...photo,article_id:'uncredited',credit:' '}])
 assert.deepEqual([...photos.keys()],[story.id])
 assert.equal(withEditorialPhoto(story,photos).editorial_photo,photo)
 assert.equal(withEditorialPhoto({...story,source_url:'https://example.com/reused'},photos).editorial_photo,null)
 assert.equal(withEditorialPhoto({...story,id:'other'},photos).editorial_photo,null)
 const bundled={...story,editorial_photo:{...photo,url:'https://example.com/bundled.jpg'}}
 assert.equal(withEditorialPhoto(bundled,new Map()).editorial_photo,bundled.editorial_photo)
 assert.equal(withEditorialPhoto(bundled,photos).editorial_photo,photo)
 assert.equal(withEditorialPhoto({...bundled,id:'other'},new Map()).editorial_photo,null)
 assert.equal(withEditorialPhoto({...bundled,source_url:'https://example.com/reused'},new Map()).editorial_photo,null)
 const invalidBundled={...bundled,editorial_photo:{...photo,rights_url:'http://example.com/rights'}}
 assert.equal(withEditorialPhoto(invalidBundled,new Map()).editorial_photo,null)
})
