import test from 'node:test'
import assert from 'node:assert/strict'
import {access} from 'node:fs/promises'
import {getServiceSeoDefinitions} from '../scripts/services-seo.mjs'
test('static custom cake hub renders four menus with publicly resolvable photos',async()=>{
 const pages=await getServiceSeoDefinitions('https://example.test')
 const html=pages['/custom-cakes'].fallbackHtml
 assert.equal((html.match(/data-menu-id=/g)||[]).length,4)
 for(const [,photo] of html.matchAll(/<img[^>]*src="([^"]+)"/g)) await access('public'+photo)
 assert.match(html,/private-class&amp;tier=double/)
 const enquiry = html.match(/<section id="private-class-enquiry"[^>]*>([\s\S]*?)<\/section>/)?.[1]
 assert.ok(enquiry)
 assert.ok(enquiry.includes('14/108 Reserve Road, Artarmon NSW 2064'))
 assert.match(enquiry, /href="https:\/\/www\.instagram\.com\/verygood_syd\/?"/)
 assert.doesNotMatch(enquiry, /<button/)
 const events = pages['/business/events'].fallbackHtml
 const occasion = events.match(/srcSet="([^"]*occasion-[^"]*)"/i)?.[1]
 assert.ok(occasion)
 assert.equal(occasion.match(/1080w/g)?.length,1)
 assert.match(occasion,/640w/)
})
