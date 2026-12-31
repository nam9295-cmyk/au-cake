import { RENEWAL_CARDS } from '../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { test } from 'node:test'
import * as assert from 'node:assert/strict'
import { getAuPublicContent, getPublicRoutePage } from '../src/lib/public-content.js'
import { getSeoConfig } from '../src/lib/seo.js'
import homeCopy from '../src/content/au-home-v02.json' with { type: 'json' }
import { getPageFromPath } from '../src/lib/app-routes.js'

const SITE_URL = 'https://au.verygood-chocolate.com'
const publicContent = getAuPublicContent()

test('service landing runtime metadata matches paused classes and enquiry-only wholesale', () => {
  for (const suffix of ['', '/', '.html']) {
    const custom = getSeoConfig(`/custom-cakes${suffix}`)
    assert.equal(custom.title, 'Custom Cake Enquiries Sydney | verygood chocolate')
    assert.match(custom.description, /classes are currently paused/i)
    assert.equal(custom.canonical, `${SITE_URL}/custom-cakes`)
    assert.notEqual(custom.noindex, true)
    const business = getSeoConfig(`/business${suffix}`)
    assert.equal(business.title, 'Corporate Cakes & Chocolate Gifts Sydney | verygood chocolate')
    assert.match(business.description, /wholesale is coming soon/i)
    assert.equal(business.canonical, `${SITE_URL}/business`)
    assert.notEqual(business.noindex, true)
  }
})

test('Custom Cake runtime SEO stays indexable without becoming a catalogue product', () => {
  const config = getSeoConfig('/cakes/custom-cake')
  assert.equal(config.title, 'Custom Cake Sydney | Bespoke Celebration Cakes | verygood chocolate')
  assert.equal(config.description, 'Bespoke custom cakes made to order in Sydney. Choose your size, share your design references and request a personalised cake for pre-arranged pickup at 14/108 Reserve Road, Artarmon NSW 2064.')
  assert.equal(config.canonical, `${SITE_URL}/cakes/custom-cake`)
  assert.notEqual(config.noindex, true)
  assert.equal(config.structuredData?.some(item => item['@type'] === 'Product') ?? false, false)
  assert.equal(getSeoConfig('/cakes/not-a-real-cake').noindex, true)
  assert.equal(getSeoConfig('/cakes/not-a-real-cake').title, 'Page Not Found | verygood chocolate')
})

test('Custom Cake directory URLs resolve to the order UI and canonical SEO after direct load or refresh', () => {
  for (const path of ['/cakes/custom-cake', '/cakes/custom-cake/']) {
    assert.equal(getPageFromPath(path), 'custom-cake', path)
    assert.equal(getSeoConfig(path).title, 'Custom Cake Sydney | Bespoke Celebration Cakes | verygood chocolate', path)
    assert.equal(getSeoConfig(path).canonical, `${SITE_URL}/cakes/custom-cake`, path)
    assert.notEqual(getSeoConfig(path).noindex, true, path)
  }
  assert.equal(getPageFromPath('/cakes/not-a-real-cake/'), 'not-found')
})

function structuredTypes(path: string) {
  return getSeoConfig(path).structuredData?.map((entry) => entry['@type']) || []
}


test('renewal menu and current detail routes use AU self canonicals', () => {
 for(const path of ['/', '/cakes','/chocolates','/celebrate',...Object.values(RENEWAL_CARDS).flat().map(c=>c.href.split('?')[0])]) {
  const config = getSeoConfig(path)
  assert.equal(config.noindex === true, ['/cakes/brownie-cupcakes', '/cakes/christmas-gift-set'].includes(path))
  assert.equal(config.canonical, SITE_URL + (path === '/' ? '' : path))
 }
 for(const path of ['/cakes/buttercream-cake','/cakes/fresh-strawberry-vanilla-cream-cake'])assert.equal(getSeoConfig(path).noindex,true)
})

test('homepage owns the approved Sydney chocolate cake metadata', () => {
  const config = getSeoConfig('/')
  assert.equal(config.title, 'Chocolate Cakes Sydney | Pre-order for Pickup | verygood chocolate')
  assert.equal(config.description, homeCopy.description)
  assert.match(config.description, /Signature Chocolate Gâteau.*Brownie Basque.*pickup in Artarmon, Sydney/)
  assert.deepEqual(structuredTypes('/'), ['Organization', 'Bakery', 'WebSite', 'ItemList'])
  const organization = config.structuredData?.find((entry) => entry['@type'] === 'Organization')
  const faq = config.structuredData?.find((entry) => entry['@type'] === 'FAQPage')
  assert.deepEqual(organization?.sameAs, ['https://www.instagram.com/verygood_syd/'])
  assert.equal(faq, undefined)
})

test('all indexable runtime SEO uses the canonical lowercase brand', () => {
  for (const path of [
    '/',
    '/cakes',
    '/classes',
    '/reviews',
    ...Object.keys(publicContent.cakePages).map((slug) => '/cakes/' + slug),
  ]) {
    const serialized = JSON.stringify(getSeoConfig(path))
    assert.match(getSeoConfig(path).title, /verygood chocolate/)
    assert.doesNotMatch(serialized, /Very Good Chocolate|Verygood Chocolate/)
  }
})

test('all noindex runtime SEO uses the canonical lowercase brand', () => {
  for (const path of [
    '/cart',
    '/reserve',
    '/complete',
    '/lookup',
    '/class-reserve',
    '/class-complete',
    '/calendar',
    '/review',
    '/review.html',
    '/admin',
    '/admin/login',
    '/admin/reservations',
    '/admin/classes',
    '/admin/reviews',
    '/not-found',
  ]) {
    const config = getSeoConfig(path)
    assert.equal(config.noindex, true, path)
    assert.match(config.title, /verygood chocolate/, path)
    assert.doesNotMatch(JSON.stringify(config), /Very Good Chocolate|Verygood Chocolate/, path)
  }
})

test('runtime route metadata comes from the typed public-content adapter', () => {
  for (const path of ['/', '/reviews'] as const) {
    const page = getPublicRoutePage(path)
    assert.ok(page)
    assert.equal(getSeoConfig(path).title, page.title)
    assert.equal(getSeoConfig(path).description, path === '/' ? homeCopy.description : page.description)
  }
})

test('closed classes publish archive metadata without a recruitment Offer', () => {
  const config = getSeoConfig('/classes')
  assert.match(config.title, /Archive/)
  assert.doesNotMatch(JSON.stringify(config.structuredData), /AggregateOffer|"offers"/)
})

test('renewal metadata preserves supplied product images and does not invent missing photos',()=>{
 for(const card of Object.values(RENEWAL_CARDS).flat()) {
  const config=getSeoConfig(card.href.split('?')[0]);assert.ok(config.description);assert.ok(config.title)
  if(card.image)assert.ok(config.image?.startsWith(SITE_URL))
 }
})

test('old Christmas Gift Set links keep noindex metadata after hydration', () => {
  for (const suffix of ['', '/', '.html', '?offer=christmas-gift-set-30']) {
    const config = getSeoConfig('/cakes/christmas-gift-set' + suffix)
    assert.equal(config.noindex, true)
    assert.equal(config.canonical, SITE_URL + '/cakes/christmas-gift-set')
    assert.equal(config.ogType, 'website')
    assert.doesNotMatch(JSON.stringify(config), /"offers"|"Product"|InStock|\/products\/christmas-gift-set/)
  }
})

test('discontinued Brownie Cupcakes metadata keeps its route without an offer',()=>{
 const card=RENEWAL_CARDS.celebrate.find(card=>card.id==='brownie-cupcakes')
 if (!card) throw new Error('the price-pending product remains in Small Bites')
 assert.doesNotMatch(JSON.stringify(getSeoConfig(card.href.split('?')[0])), /"offers"|InStock|115.00|155.00/)
})

test('legacy grouped and Basque pages are noindex WebPage compatibility views', () => {
  const paths = [
    '/cakes/chocolate-pound-cake-and-cupcakes',
    '/cakes/chocolatiers-basque-cheesecake',
    '/cakes/buttercream-cake',
    '/cakes/fresh-strawberry-chocolate-cream-cake',
  ]
  for (const path of paths) {
    const config = getSeoConfig(path)
    assert.equal(config.noindex, true, path)
    assert.deepEqual(structuredTypes(path), ['WebPage', 'BreadcrumbList'], path)
    assert.equal(config.ogType, 'website', path)
  }
})

test('renewal catalogue lists two cake families with round landing links',()=>{
 const page=getSeoConfig('/cakes').structuredData?.[0]
 const items=(page?.mainEntity as {itemListElement:Array<{url:string}>}).itemListElement
 assert.deepEqual(items.map(i=>i.url),[SITE_URL+'/cakes/pave-chocolate-cake', SITE_URL+'/cakes/brownie-cheesecake?form=whole'])
})

test('legacy Vanilla page remains a noindex compatibility view without Product Offer JSON-LD', () => {
  const config = getSeoConfig('/cakes/vanilla-fresh-cream-cake')
  assert.equal(config.noindex, true)
  assert.equal(config.canonical, `${SITE_URL}/cakes/vanilla-fresh-cream-cake`)
  assert.deepEqual(structuredTypes('/cakes/vanilla-fresh-cream-cake'), ['WebPage', 'BreadcrumbList'])
  assert.equal(config.structuredData?.some((entry) => entry['@type'] === 'Product'), false)
  assert.equal(JSON.stringify(config.structuredData).includes('offers'), false)
  assert.equal(config.ogType, 'website')
})

test('Brownie Product publishes the supplied Brownie image with its actual dimensions', () => {
  const config = getSeoConfig('/cakes/brownie-cheesecake')
  const image = `${SITE_URL}/products/details/brownie-cheesecake/hero-1080.webp`
  assert.equal(config.image, image)
  assert.equal(config.imageWidth, 1080)
  assert.equal(config.imageHeight, 1012)
})

test('Signature Product publishes its descriptive canonical product image', () => {
  const config = getSeoConfig('/cakes/signature-gateau-au-chocolat')
  const image = `${SITE_URL}/products/signature-gateau-au-chocolat-sydney.webp`
  assert.equal(config.image, image)
})

test('all noindex operational routes remain directly loadable metadata pages', () => {
  for (const path of [
    '/cart',
    '/reserve',
    '/complete',
    '/lookup',
    '/class-reserve',
    '/class-complete',
    '/calendar',
    '/review',
    '/admin',
    '/admin/login',
    '/admin/reservations',
    '/admin/classes',
    '/admin/reviews',
  ]) {
    const config = getSeoConfig(path)
    assert.equal(config.noindex, true, path)
    assert.equal(config.structuredData, undefined, path)
  }
})

test('SEO-04 retired slash and html aliases preserve the retirement page and canonical',()=>{
 for(const suffix of ['', '/', '.html']){
  const path='/cakes/fresh-strawberry-vanilla-cream-cake'+suffix
  assert.equal(getPageFromPath(path),'cake-detail')
  assert.equal(getSeoConfig(path).canonical,SITE_URL+'/cakes/fresh-strawberry-vanilla-cream-cake')
  assert.equal(getSeoConfig(path).noindex,true)
  const restored='/cakes/lemon-cake'+suffix
  assert.equal(getPageFromPath(restored),'cake-detail')
  assert.equal(getSeoConfig(restored).canonical,SITE_URL+'/cakes/lemon-cake')
  assert.equal(getSeoConfig(restored).noindex,false)
 }
})

test('SEO-07 class archive aliases keep the same visible page and canonical',()=>{
 for(const path of ['/classes','/classes/','/classes.html']){
  assert.equal(getPageFromPath(path),'classes')
  assert.equal(getSeoConfig(path).canonical,SITE_URL+'/classes')
 }
})


test('AU runtime links the pickup bakery to the organization on the homepage only', () => {
  const data = getSeoConfig('/').structuredData ?? []
  const bakery = data.find(entry => entry['@type'] === 'Bakery')
  assert.ok(bakery)
  assert.equal(bakery['@id'], SITE_URL + '/#bakery')
  assert.deepEqual(bakery.parentOrganization, { '@id': SITE_URL + '/#organization' })
  assert.equal(bakery.image, SITE_URL + homeCopy.poster.src)
  assert.deepEqual(bakery.address, data[0].address)
  assert.equal(bakery.hasMap, data[0].hasMap)
  assert.deepEqual(bakery.openingHoursSpecification, [
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Wednesday', 'Friday'], opens: '09:00', closes: '20:00' },
    { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Saturday', 'Sunday'], opens: '09:00', closes: '13:00' },
  ])
  assert.doesNotMatch(JSON.stringify(data), /Bundil|telephone|aggregateRating|"geo"/i)
  for (const path of ['/reviews', '/portfolio', '/cakes']) assert.ok(!structuredTypes(path).includes('Bakery'))
})

test('AU navigation always publishes the Artarmon Organization address and omits 1 Bundil Blvd', t => {
  const map = 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064'
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T12:59:59.999Z') })
  for (let step = 0; step < 2; step += 1) {
    for (const path of ['/', '/reviews', '/portfolio/']) {
      const organization = getSeoConfig(path).structuredData?.find(entry => entry['@type'] === 'Organization')
      assert.equal(organization?.['@id'], SITE_URL + '/#organization')
      assert.deepEqual(organization?.address, {
        '@type': 'PostalAddress', streetAddress: '14/108 Reserve Road', addressLocality: 'Artarmon', addressRegion: 'NSW', postalCode: '2064', addressCountry: 'AU',
      }, path)
      assert.equal(organization?.hasMap, map, path)
    }
    t.mock.timers.tick(1)
  }
})

test('Basque loaf shares the correct style image while keeping one canonical product', () => {
  const round = getSeoConfig('/cakes/brownie-cheesecake?form=whole')
  const loaf = getSeoConfig('/cakes/brownie-cheesecake?form=loaf')
  assert.equal(loaf.canonical, round.canonical)
  assert.match(loaf.title, /Loaf/)
  assert.ok(loaf.image?.endsWith('/cheese-pound-hero.webp'))
  assert.ok(round.image?.endsWith('/brownie-cheesecake/hero-1080.webp'))
})
