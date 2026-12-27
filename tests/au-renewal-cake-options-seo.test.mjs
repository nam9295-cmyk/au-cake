import test from 'node:test'
import assert from 'node:assert/strict'
import {renewalSeoPages,renderRenewalLlms} from '../appwrite-functions/reservation-api/src/au-renewal-seo.js'
const pages=renewalSeoPages('https://example.test')
test('structured offers and fallback HTML reflect current whole cake prices and omit retired size offers',()=>{
 for(const [path,prices] of [['/cakes/pave-chocolate-cake',['75.00','93.00','107.00','137.00']],['/cakes/brownie-cheesecake',['82.00','92.00','107.00','117.00','132.00','157.00']]]) {
  const page=pages[path],offers=page.structuredData.find(s=>s['@type']==='Product').offers
  for(const price of prices) assert.ok(offers.some(o=>o.price===price),path+' '+price)
  for (const offer of offers) assert.doesNotMatch(offer.url, /size=(?:4|10)in/)
  assert.match(page.fallbackHtml,/6 inch/)
  assert.match(page.fallbackHtml,/8 inch/)
  assert.doesNotMatch(page.description,/dark or milk|three sizes/)
 }
 const llms=renderRenewalLlms('https://example.test')
 assert.match(llms,/Fresh Strawberries.*AUD 93\.00/)
 assert.match(llms,/Fresh Vanilla Cream \+ Fresh Strawberries.*AUD 157\.00/)
 for(const output of [pages['/cakes/brownie-cheesecake'].fallbackHtml,llms]) {
  assert.match(output,/Loaf: Fresh Vanilla Cream \+AUD 10\.00/)
  assert.doesNotMatch(output,/Optional Fresh Vanilla Cream \+AUD 10\.00/)
 }
 for(const tier of ['single','double']) {
  assert.ok(pages['/custom-cakes'].fallbackHtml.includes(`/cakes/custom-cake?tier=${tier}`))
  assert.ok(pages['/custom-cakes'].fallbackHtml.includes(`service=private-class&amp;tier=${tier}`))
 }
})

test('each active style has a precise price and stable link, with discontinued boxes off the menu', () => {
 const urls = new Set()
 for (const [path,count] of [['pave-chocolate-cake',12],['brownie-cheesecake',8],['signature-gateau-au-chocolat',4],['chocolate-cupcakes',6]]) {
  const page=pages['/cakes/'+path]
  const product=page.structuredData.find(entry=>entry['@type']==='Product')
  assert.equal(product.offers.length,count)
  assert.doesNotMatch(page.fallbackHtml,/Chocolate Buttercream|Chocolate Whipped Cream|Vanilla Whipped Cream|Vanilla Fresh Cream/i)
  assert.match(page.description,/Fresh Vanilla Cream/)
  if(path==='pave-chocolate-cake'||path==='chocolate-cupcakes')assert.match(page.description,/Cacao Velvet Cream/)
  for (const offer of product.offers) {
   const url=new URL(offer.url)
   const finish=url.searchParams.get('finish')
   if(finish?.startsWith('chocolate-buttercream'))assert.match(offer.name,/Cacao Velvet Cream/)
   if(finish?.startsWith('chocolate-whipped-cream')||finish?.startsWith('vanilla-fresh-cream'))assert.match(offer.name,/Fresh Vanilla Cream/)
   if(url.searchParams.get('size'))assert.match(url.searchParams.get('size'),/^(6in|8in)$/)
   assert.ok(page.fallbackHtml.includes(url.search.slice(1).replaceAll('&','&amp;')),offer.url)
   urls.add(offer.url)
  }
  assert.doesNotMatch(JSON.stringify(page),/mini 4|4-inch|10-inch|4in\b|10in\b/i)
 }
 assert.equal(urls.size,30)
 assert.equal(pages['/cakes'].structuredData[0].mainEntity.itemListElement.length,2)
 const old=pages['/cakes/brownie-cupcakes']
 assert.equal(old.noindex,true)
 assert.match(old.fallbackHtml,/discontinued/)
 assert.match(old.fallbackHtml,/form=whole/)
 assert.match(old.fallbackHtml,/form=loaf/)
 assert.doesNotMatch(JSON.stringify(old),/"offers"|awaiting price/i)
 assert.doesNotMatch(renderRenewalLlms('https://example.test'),/mini 4|4-inch|10-inch|brownie-cupcakes/i)
})
