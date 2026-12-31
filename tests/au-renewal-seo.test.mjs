import test from 'node:test'
import assert from 'node:assert/strict'
import { GIFT_LINKS, RENEWAL_CARDS } from '../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
const retired = ['brownie-cupcakes', 'christmas-gift-set']
const seo=await import('../appwrite-functions/reservation-api/src/au-renewal-seo.js')
test('renewal machine-readable content uses current menu and never historical or provisional prices',()=>{
 assert.equal(typeof seo.renderRenewalLlms,'function')
 const content=seo.renderRenewalLlms('https://example.test',['- HOGIRL preserved'])
 for(const card of Object.values(RENEWAL_CARDS).flat())assert.equal(content.includes(card.href),!retired.includes(card.id),card.id)
 assert.match(content,/75.00/);assert.match(content,/82.00/);assert.match(content,/Wednesday.*Friday.*09:00–20:00.*Saturday.*Sunday.*09:00–13:00/)
 assert.doesNotMatch(content,/79.00|115.00|155.00|4.50 \/ stick|18:00/)
 assert.match(content,/HOGIRL preserved/)
})

import content from '../src/content/au-public-pages.json' with {type:'json'}
import home from '../src/content/au-home-v02.json' with {type:'json'}
import cakeImages from '../src/lib/strawberry-cake-images.json' with {type:'json'}
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
const pages=seo.renewalSeoPages('https://example.test',content,home)
test('SEO-01: all renewal pages explicitly declare indexability',()=>{
 for(const [path,p] of Object.entries(pages)) assert.equal(p.robots,retired.some(id=>path==='/cakes/'+id)?'noindex, nofollow':'index, follow')
})
test('SEO-02: Mochi initial content contains seven current flavours, prices, real image and gift terms',()=>{
 const p=pages['/chocolates/chocolate-mochi'];assert.match(p.fallbackHtml,/<img[^>]+alt=/)
 for(const word of ['Strawberry','Green Grape','Yakgwa','Mango','Banana','Butter','Original Pavé','10.00','9.50','8.50','8.00','0.50'])assert.ok(p.fallbackHtml.includes(word),word)
 assert.match(p.fallbackHtml,/free/i);assert.match(p.fallbackHtml,/refrigerat/i)
 assert.doesNotMatch(p.fallbackHtml,/Amande|Mandarin|signature.*35|Cookie reservations/i)
})
test('SEO-03: confirmed offers use correct units and Celebrate breadcrumbs; blocked products have no offers',()=>{
 for(const id of retired)assert.doesNotMatch(JSON.stringify(pages['/cakes/'+id].structuredData),/"offers"|InStock/)
 const p=pages['/cakes/smore-stick'];const product=p.structuredData.find(x=>x['@type']==='Product');assert.ok(product)
 assert.deepEqual(product.offers.map(o=>o.price),['25.00','45.00'])
 assert.equal(p.structuredData.find(x=>x['@type']==='BreadcrumbList').itemListElement[1].name,'Chocolate & Bites')
 const mochi=pages['/chocolates/chocolate-mochi'].structuredData.find(x=>x['@type']==='Product');assert.ok(mochi)
 assert.equal(mochi.offers.length,7);assert.ok(mochi.offers.every(o=>/single|1 piece/i.test(o.name)))
})
test('SEO-05: descriptions distinguish products and llms uses confirmed catalogue terms',()=>{
 assert.match(pages['/cakes/smore-stick'].description,/6.*25.*12.*45/)
 assert.match(pages['/chocolates/chocolate-mochi'].description,/seven|7/i)
 assert.doesNotMatch(seo.renderRenewalLlms('https://example.test'),/subject to readiness|manual opening|automatic discounts/i)
 const llms=seo.renderRenewalLlms('https://example.test')
 for (const pattern of [/Banana.*9.00/, /Yakgwa Pavé Chocolate.*8.50/, /Mango Pavé Chocolate.*9.00/, /Contains milk, soy and wheat \(Yakgwa\)/]) assert.match(llms,pattern)
 assert.doesNotMatch(llms,/Mandarin Pavé|Amande Chocolat/)
})
test('SEO-06: every renewal share image matches the actual asset dimensions and MIME',async()=>{
 for(const p of Object.values(pages)){
  assert.ok(p.image,p.title)
  const meta=await sharp('public'+p.image.replace('https://example.test','')).metadata()
  assert.equal(p.imageType,'image/'+(meta.format==='jpg'?'jpeg':meta.format),p.title)
  assert.equal(p.imageWidth,meta.width,p.title);assert.equal(p.imageHeight,meta.height,p.title);assert.ok(p.imageAlt)
 }
 assert.match(pages['/cakes/brownie-cheesecake'].image,/details\/brownie-cheesecake\/hero-1080/)
})
test('Fresh Vanilla Cream photos match their responsive WebP dimensions and byte counts', async () => {
 for (const key of ['gateau-whipped-cream','gateau-whipped-cream-strawberry']) {
  const image=cakeImages[key]
  assert.deepEqual([image.width,image.height],[960,900])
  assert.deepEqual(image.variants.map(v=>v.width),[480,960])
  for (const {src,width,bytes} of image.variants) {
   const data=await readFile('public'+src)
   const meta=await sharp(data).metadata()
   assert.equal(data.length,bytes,src)
   assert.deepEqual([meta.format,meta.width,meta.height],['webp',width,width===480?450:900],src)
  }
 }
})
test('SEO-08: shared Brownie canonical describes whole and loaf with their current prices',()=>{
 const p=pages['/cakes/brownie-cheesecake'];assert.match(p.title,/Whole.*Loaf/)
 for(const price of ['82.00','117.00','157.00','58.00'])assert.ok(p.fallbackHtml.includes(price),price)
 assert.match(p.fallbackHtml,/form=loaf/);assert.match(p.fallbackHtml,/form=whole/)
})

test('SEO-02 static product images fit narrow screens without JavaScript',()=>{
 assert.match(pages['/chocolates/chocolate-mochi'].fallbackHtml,/<img[^>]*style="[^"]*max-width:100%;height:auto/)
})

test('restored lemon SEO has exactly the approved September pack prices; cookies are no longer marketed',()=>{
 assert.equal(pages['/cakes/levain-cookies'],undefined);
 assert.doesNotMatch(pages['/cakes'].description, /cookies/i);
 const p=pages['/cakes/lemon-cake'];assert.match(p.description,/0.50/);
 assert.deepEqual(p.structuredData.find(s=>s['@type']==='Product').offers.map(o=>o.price),['36.00','45.00','65.00','85.00']);
});

const origin = 'https://example.test';
const path = '/chocolates/almond-chocoball';
const schedule = /Regular AUD 50\.00.*Early bird AUD 40\.00.*28 Nov 2026 at 8:46\s*pm.*6 Dec 2026/i;
test('before the almond promotion, HTML and llms announce the same schedule and date-bound prices', () => {
  const before = new Date('2026-11-28T00:00:00+11:00');
  const productPage = seo.renewalSeoPages(origin, content, home, before)[path];
  assert.match(productPage.description, /80g pouches.*60g triangle boxes/);
  assert.match(seo.renderRenewalLlms(origin, [], before), schedule);
  assert.match(productPage.fallbackHtml, schedule);
  const offers = productPage.structuredData.find(s => s['@type'] === 'Product').offers;
  assert.equal(new Set(offers.map(o => o.url)).size, 6);
  const gift = offers.filter(o => o.url.endsWith('?offer=almond-triangle-gift-4x60g'));
  for (const [time, expected] of [
    ['2026-11-28T20:46:42.999+11:00', '50.00'], ['2026-11-28T20:46:43+11:00', '40.00'],
    ['2026-12-06T23:59:59.999+11:00', '40.00'], ['2026-12-07T00:00:00+11:00', '50.00'],
  ]) {
    const at = Date.parse(time);
    const active = gift.filter(o => (!o.validFrom || Date.parse(o.validFrom) <= at) && (!o.validThrough || at <= Date.parse(o.validThrough)));
    assert.deepEqual(active.map(o => o.price), [expected], time);
  }
});

test('during the almond promotion, both formats retain the regular price and the closing date', () => {
  for (const at of ['2026-11-28T20:46:43+11:00', '2026-12-06T23:59:59.999+11:00']) {
    assert.match(seo.renewalSeoPages(origin, content, home, at)[path].fallbackHtml, schedule);
    assert.match(seo.renderRenewalLlms(origin, [], at), schedule);
  }
});

test('after the promotion the only four-box price in HTML, schema and llms is AUD 50', () => {
  const after = new Date('2026-12-07T00:00:00+11:00');
  const latest = seo.renewalSeoPages(origin, content, home, after)[path];
  const offers = latest.structuredData.find(s => s['@type'] === 'Product').offers;
  assert.deepEqual(offers.filter(o => o.url.endsWith('?offer=almond-triangle-gift-4x60g')).map(o => o.price), ['50.00']);
  for (const text of [latest.fallbackHtml, seo.renderRenewalLlms(origin, [], after)]) {
    assert.doesNotMatch(text, /Early bird|Gift Box of 4[^<\n]*AUD 40\.00/i);
    assert.match(text, /Gift Box of 4[^<\n]*AUD 50\.00/);
  }
});

test('retired Christmas sets never return to collections, prices or machine-readable menus', () => {
  const path = '/cakes/christmas-gift-set'
  for (const at of ['2026-12-14', '2026-12-21', '2027-01-01']) {
    const all = seo.renewalSeoPages(origin, content, home, at)
    const page = all[path]
    assert.equal(page.canonical, origin + path)
    assert.equal(page.noindex, true)
    assert.equal(page.ogType, 'website')
    assert.deepEqual(page.structuredData.map(s => s['@type']), ['WebPage', 'BreadcrumbList'])
    assert.equal(page.structuredData[1].itemListElement[1].item, origin + '/keepsakes')
    assert.match(page.fallbackHtml, /season.*ended/i)
    assert.match(page.fallbackHtml, /href="\/keepsakes"/)
    assert.match(page.fallbackHtml, /href="\/cakes"/)
    assert.doesNotMatch(JSON.stringify(page), /AUD |InStock|\/products\/christmas-gift-set|"offers"|Add to bag|year-round/i)
    for (const route of ['/', '/keepsakes', '/celebrate']) {
      assert.doesNotMatch(JSON.stringify(all[route]), /christmas/i)
    }
    const menu = seo.renderRenewalLlms(origin, [], at)
    assert.doesNotMatch(menu, /christmas/i)
    for (const {href} of GIFT_LINKS) assert.ok(menu.includes(origin + href))
  }
})

test('holiday pickup and temporary closure notices roll off at Sydney midnight', () => {
  for (const [at, showHoliday, showClosure] of [
    ['2026-12-12T09:00:00+11:00', true, true],
    ['2026-12-20T12:59:59.999Z', true, true],
    ['2026-12-20T13:00:00Z', false, true],
    ['2026-12-31T12:59:59.999Z', false, true],
    ['2026-12-31T13:00:00Z', false, false],
  ]) {
    const rendered = seo.renewalSeoPages(origin, content, home, at);
    for (const text of [rendered['/'].fallbackHtml, rendered[path].fallbackHtml, seo.renderRenewalLlms(origin, [], at)]) {
      assert.equal(text.includes('13–20 December 2026, daily 9am–9pm (Sydney time).'), showHoliday, at);
      assert.equal(text.includes('Holiday Extended Pickup Hours'), showHoliday, at);
      assert.equal(text.includes('Temporary closure (21–31 Dec 2026): Online ordering and pickup are paused while we prepare to reopen in Artarmon, Sydney from 1 Jan 2027.'), showClosure, at);
      assert.match(text, /Friday 09:00–20:00/);
    }
  }
});

test('cupcake and lemon packaging describes the combined pre-discount threshold', () => {
  for (const text of [pages['/cakes/chocolate-cupcakes'].fallbackHtml, pages['/cakes/lemon-cake'].fallbackHtml, seo.renderRenewalLlms(origin)]) {
    assert.ok(text.includes(seo.INDIVIDUAL_PACKAGING_COPY.en));
    assert.doesNotMatch(text, /eligible cupcake subtotal/);
  }
});

test('S’more Bouquet has four year-round offers and belongs to Chocolate & Bites', () => {
  const origin = 'https://example.test'
  const path = '/cakes/smore-bouquet'
  const page = pages[path]
  assert.equal(page.canonical, origin + path)
  assert.equal(page.ogType, 'product')
  assert.match(page.description, /year-round/i)
  assert.equal(page.image, origin + '/products/smore-bouquet/studio-3-960.webp')
  const product = page.structuredData.find(s => s['@type'] === 'Product')
  const llms = seo.renderRenewalLlms(origin)
  const packs = [[1, '5.50'], [3, '15.00'], [5, '22.00'], [10, '40.00']]
  assert.equal(product.offers.length, packs.length)
  for (const [index, [count, price]] of packs.entries()) {
    const name = `S’more Bouquet · ${count} ${count === 1 ? 'stick' : 'sticks'}`
    assert.deepEqual(product.offers[index], {
      '@type': 'Offer', name, price, priceCurrency: 'AUD',
      url: `${origin}${path}?offer=smore-bouquet-${count}`,
    })
    assert.ok(page.fallbackHtml.includes(`${name} — AUD ${price}`))
    assert.ok(llms.includes(`${name}: AUD ${price}.`))
  }
  const crumbs = page.structuredData.find(s => s['@type'] === 'BreadcrumbList').itemListElement
  assert.equal(crumbs[1].name, 'Chocolate & Bites')
  assert.equal(crumbs[1].item, origin + '/chocolates')
  for (const [path,count] of [['/chocolates',7],['/celebrate',3],['/keepsakes',2]]) {
    const page = pages[path]
    const items = page.structuredData.find(s=>s['@type']==='CollectionPage').mainEntity.itemListElement
    assert.equal(items.length,count)
    if(path !== '/keepsakes'){
      assert.ok(items.some(item=>item.name==='S’mores'))
      assert.ok(page.fallbackHtml.includes('/cakes/smore-bouquet'))
    }
  }
})

test('Dot Cake has year-round AUD deep links and Chocolate & Bites breadcrumbs', () => {
  const origin = 'https://example.test'
  const path = '/cakes/dot-cake'
  for (const date of ['2026-12-14', '2027-07-01']) {
    const pages = seo.renewalSeoPages(origin, undefined, undefined, date)
    const page = pages[path]
    assert.equal(page.canonical, origin + path)
    assert.equal(page.image, origin + '/products/dot-cake/studio-1-960.webp')
    assert.match(page.description, /cacao velvet cream.*strawberry jam/)
    assert.match(page.fallbackHtml, /Keep refrigerated/)
    assert.doesNotMatch(page.fallbackHtml, /Individual packaging/)
    assert.ok(pages['/celebrate'].fallbackHtml.includes(path))
    assert.ok(!pages['/cakes'].fallbackHtml.includes(path))
    const [product, crumbs] = page.structuredData
    assert.equal(crumbs.itemListElement[1].item, origin + '/chocolates')
    const llms = seo.renderRenewalLlms(origin, [], date)
    assert.equal(product.offers.length, 3)
    for (const [i, [n, price]] of [[1, '6.50'], [6, '36.00'], [12, '69.00']].entries()) {
      const name = 'Dot Cake · ' + (n === 1 ? 'Single' : 'Box of ' + n)
      assert.deepEqual(product.offers[i], {
        '@type': 'Offer', name, price, priceCurrency: 'AUD', url: origin + path + '?offer=dot-cake-' + n,
      })
      assert.ok(llms.includes(name + ': AUD ' + price + '.'))
    }
  }
})

test('AU product HTML, maps and machine-readable menu publish only the Artarmon commercial studio address', () => {
  const artarmonAddress = '14/108 Reserve Road, Artarmon NSW 2064'
  for (const at of ['2026-12-20T12:00:00Z', '2026-12-27T12:00:00Z', '2026-12-31T13:00:00Z']) {
    const pages = seo.renewalSeoPages('https://example.test', content, home, at)
    const llms = seo.renderRenewalLlms('https://example.test', [], at)
    const directions = JSON.parse(llms.split('```json')[1].split('```')[0])
    const organization = pages['/'].structuredData.find(entry => entry['@type'] === 'Organization')
    assert.deepEqual(directions.address, organization.address)
    assert.equal(directions.hasMap, organization.hasMap)
    for (const text of [pages['/'].fallbackHtml, pages['/cakes'].fallbackHtml, llms]) {
      assert.ok(text.includes(artarmonAddress))
      assert.doesNotMatch(text, /1 Bundil Blvd/i)
    }
  }
})

test('the homepage links the Artarmon bakery and its regular pickup hours across reopening', () => {
  const map = 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064'
  for (const [at, announcingReopening] of [
    ['2026-12-31T12:59:59.999Z', true],
    ['2026-12-31T13:00:00.000Z', false],
  ]) {
    const page = seo.renewalSeoPages(origin, content, home, at)['/']
    const organization = page.structuredData.find(entry => entry['@type'] === 'Organization')
    assert.deepEqual(organization.address, {
      '@type': 'PostalAddress', streetAddress: '14/108 Reserve Road', addressLocality: 'Artarmon', addressRegion: 'NSW', postalCode: '2064', addressCountry: 'AU',
    })
    assert.equal(organization.hasMap, map)
    assert.ok(organization.description.includes('14/108 Reserve Road, Artarmon NSW 2064'))
    const bakery = page.structuredData.find(entry => entry['@type'] === 'Bakery')
    assert.deepEqual(bakery, {
      '@type': 'Bakery', '@id': origin + '/#bakery', name: content.site.brand, url: origin,
      image: origin + home.poster.src,
      description: 'Made-to-order chocolate cakes and treats crafted with chocolatier-grade couverture chocolate for pre-arranged pickup at 14/108 Reserve Road, Artarmon NSW 2064. Pre-order only; not a walk-in shop.',
      parentOrganization: { '@id': organization['@id'] },
      sameAs: content.site.socialProfiles, areaServed: { '@type': 'City', name: 'Sydney' },
      address: organization.address, hasMap: map,
      openingHoursSpecification: [
        { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Wednesday', 'Friday'], opens: '09:00', closes: '20:00' },
        { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Saturday', 'Sunday'], opens: '09:00', closes: '13:00' },
      ],
    })
    assert.doesNotMatch(JSON.stringify(page.structuredData), /Bundil|Melrose Park|telephone|aggregateRating|"geo"/i)
    assert.ok(page.fallbackHtml.includes('<p>verygood chocolate · Sydney</p>'))
    assert.equal(page.fallbackHtml.includes('Pickup from 1 January 2027'), announcingReopening)
  }
})
