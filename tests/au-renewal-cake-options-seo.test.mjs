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
 assert.match(llms,/Vanilla Fresh Cream \+ Strawberries.*AUD 157\.00/)
 assert.doesNotMatch(pages['/cakes/brownie-cheesecake'].fallbackHtml,/Optional Vanilla Fresh Cream \+AUD 10\.00/)
 for(const tier of ['single','double']) {
  assert.ok(pages['/custom-cakes'].fallbackHtml.includes(`/cakes/custom-cake?tier=${tier}`))
  assert.ok(pages['/custom-cakes'].fallbackHtml.includes(`service=private-class&amp;tier=${tier}`))
 }
})
