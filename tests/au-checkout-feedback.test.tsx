import { PickupLocationCard } from '../src/components/SiteChrome'
import { auPickupLocation } from '../src/lib/au-pickup-location'
import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuRenewalShop } from '../src/pages/AuRenewalShop'
import { FulfilmentBar } from '../src/features/au-checkout/FulfilmentBar'
import { pickupAvailability } from '../src/features/au-checkout/availability'
import { PreviewFulfilment } from '../src/dev/au-checkout/PreviewFulfilment'
import { CartProvider } from '../src/CartProvider'
import { AuLanguageContext } from '../src/lib/au-language'
import { DEFAULT_SETTINGS } from '../src/lib/constants'
import { createCustomerCartStore } from '../src/lib/customer-cart-storage'
import { RENEWAL_CART_KEY } from '../src/lib/renewal-cart'
import { receiveReviewCoupon } from '../src/lib/review-coupon-client'

function checkoutSession(t: import('node:test').TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
  return values
}

test('review coupon passes in memory or waits in this tab until a promo field exists, then applies once', t => {
  const values = checkoutSession(t)
  const code = 'FOXKIWI7Q2MK'
  assert.deepEqual(receiveReviewCoupon('guest', code, true), { consumed: true, code })
  assert.equal(values.size, 0)
  assert.equal(receiveReviewCoupon('guest', code, false).code, '')
  assert.equal(values.size, 1)
  assert.equal(receiveReviewCoupon('guest', '', false).code, '')
  assert.equal(receiveReviewCoupon('guest', '', true).code, code)
  assert.equal(values.size, 0)
  assert.equal(receiveReviewCoupon('guest', '', true).code, '')
})

test('review handoffs cannot cross account owners or outlive a checkout, and invalid entries are discarded', t => {
  const values = checkoutSession(t)
  for (const owner of ['user:b', 'guest', 'user:a'] as const) {
    receiveReviewCoupon('user:a', 'FOXKIWI7Q2MK', false, 0)
    assert.equal(receiveReviewCoupon(owner, '', true, owner === 'user:a' ? 31 * 60000 : 1).code, '')
    assert.equal(values.size, 0)
  }
  receiveReviewCoupon('guest', 'FOXKIWI7Q2MK', false)
  values.set([...values.keys()][0], '{malformed')
  assert.equal(receiveReviewCoupon('guest', '', true).code, '')
  assert.equal(values.size, 0)
  assert.equal(receiveReviewCoupon('guest', 'bad code', true).code, '')
})

test('blocked tab storage preserves the direct handoff and leaves an undelivered coupon in App memory', t => {
  checkoutSession(t)
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw Error('storage blocked') } })
  const code = 'FOXKIWI7Q2MK'
  assert.deepEqual(receiveReviewCoupon('user:a', code, false), { consumed: false, code: '' })
  assert.deepEqual(receiveReviewCoupon('user:a', code, true), { consumed: true, code })
})

function memoryStorage(values = new Map<string,string>()) {
  return { get length() { return values.size }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => { values.set(k, v) }, removeItem: (k: string) => { values.delete(k) } }
}

function renderCheckout(language: 'en' | 'ko', path = '/reserve', origin = 'http://localhost:4173', empty = false, store?: ReturnType<typeof memoryStorage>) {
  const previous = { window: globalThis.window, localStorage: globalThis.localStorage }
  const values = new Map([[RENEWAL_CART_KEY, JSON.stringify({ version: 1, lines: [{ lineId: 'test-cake', offerId: 'pave-cake', size: '6in', quantity: 1 }] })]])
  if (empty) values.clear()
  const storage = store ?? memoryStorage(values)
  Object.assign(globalThis, { window: { location: new URL(path, origin), localStorage: storage }, localStorage: storage })
  try {
    return renderToStaticMarkup(<AuLanguageContext.Provider value={{ language, setLanguage() {} }}><CartProvider>
      <AuRenewalShop path={new URL(path, origin).pathname} settings={{ ...DEFAULT_SETTINGS, bankName: 'BSB 000111', bankAccount: 'Account 222333', accountHolder: 'TEST STORE' }} />
    </CartProvider></AuLanguageContext.Provider>)
  } finally { Object.assign(globalThis, previous) }
}

function outsideClosure(t: import('node:test').TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-07T00:00:00Z') })
}

test('normalized AU order routes split bag controls from the single contact form', t => {
  outsideClosure(t)
  for (const suffix of ['', '/', '.html']) {
    const bag = renderCheckout('en', '/cart' + suffix)
    assert.match(bag, /Your bag/)
    assert.match(bag, /au-line/)
    assert.match(bag, /Choose pickup time/)
    assert.doesNotMatch(bag, /<form|name="email"|Send request|BSB 000111|PayID|Sign in/)
    const form = renderCheckout('en', '/reserve' + suffix)
    assert.match(form, /<h1>Checkout/)
    assert.match(form, /Order summary/)
    assert.match(form, /href="\/cart"/)
    assert.equal(form.match(/name="email"/g)?.length, 1)
    for (const page of [bag, form]) assert.doesNotMatch(page, /Delivery|Recipient|DEMO10|simulated|#\/cart/i)
  }
})

test('both empty routes lead back to the menu without checkout controls', t => {
  outsideClosure(t)
  for (const path of ['/cart', '/reserve']) {
    const html = renderCheckout('en', path, undefined, true)
    assert.match(html, /Your bag is empty/)
    assert.match(html, /href="\/cakes"/)
    assert.doesNotMatch(html, /<form|Send request/)
  }
})

test('one dated closure blocks new requests but never covers a payment return, even with no bag', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T00:00:00Z') })
  for (const path of ['/cart', '/reserve']) {
    const html = renderCheckout('en', path)
    assert.equal(html.match(/Temporary closure/g)?.length, 1)
    assert.match(html, /Artarmon.*1 Jan 2027/)
    assert.doesNotMatch(html, /<form|Check pickup times|Send request/)
    for (const status of ['success', 'cancel']) {
      const panel = renderCheckout('en', path + '?checkout=' + status, undefined, true)
      assert.match(panel, /Checking your payment/)
      assert.match(panel, /Order lookup/)
      assert.doesNotMatch(panel, /Temporary closure|Your bag is empty|Send request|Payment received/)
    }
  }
})

test('checkout estimates discounts without exposing payment coordinates until a successful transfer request', async t => {
  outsideClosure(t)
  for (const path of ['/reserve', '/reserve/']) {
    const html = renderCheckout('en', path)
    assert.doesNotMatch(html, /BSB 000111|Account 222333|TEST STORE|PayID|0421 567 776|copy-button|Transfer reference/)
    assert.match(html, /Bank transfer/)
    assert.match(html, /Estimated total/)
    assert.match(html, /Discounts are confirmed on submission/)
  }
  const { TransferReceipt } = await import('../src/features/au-checkout/TransferReceipt')
  const { priceRenewalOrder } = await import('../appwrite-functions/reservation-api/src/au-renewal.js')
  const quote = priceRenewalOrder([{lineId:'a', offerId:'almond-triangle-6pack',quantity:1}], {localPreview:true})
  const receipt = {orderLines:quote.lines,reservationNumber:'VG-TEST-42',pickupDate:'2027-01-09',pickupTime:'10:00',subtotalCents:6000,
    discountCents:300,individualPackagingFeeCents:0,totalPriceCents:5700}
  for (const language of ['en','ko'] as const) {
    const html = renderToStaticMarkup(<TransferReceipt language={language}
      settings={{...DEFAULT_SETTINGS,bankName:'BSB 000111',bankAccount:'Account 222333',accountHolder:'TEST STORE'}}
      result={{receipt,today:'2027-01-07',customerName:'Fixture Guest',cartSaved:false}} />)
    for (const word of ['14/108 Reserve Road, Artarmon NSW 2064','VG-TEST-42','Fixture Guest','AUD 57.00','BSB 000111','Account 222333','TEST STORE','copy-button','PayID','0421 567 776']) assert.ok(html.includes(word), word)
    assert.match(html,language==='en' ? /Payment awaiting check/ : /입금 확인 대기/)
    assert.match(html,language==='en' ? /bag could not be updated/ : /장바구니를 업데이트하지 못/)
    assert.doesNotMatch(html,/Send request|Estimated total|Temporary closure|임시 휴무|<form/)
    const history = renderToStaticMarkup(<TransferReceipt language={language} settings={DEFAULT_SETTINGS}
      result={{receipt:{...receipt,pickupDate:'2026-12-20'},today:'2027-01-07',customerName:'Fixture Guest',cartSaved:true}} />)
    assert.ok(history.includes('Melrose Park, NSW'))
    assert.doesNotMatch(history, /Bundil|Pulse|maps\.app|google\.com\/maps/i)
    assert.doesNotMatch(history, /Artarmon|Reserve Road/)
  }
})

test('active Renewal checkout has a blank-safe visual pickup calendar in both languages', t => {
  outsideClosure(t)
  for (const language of ['en', 'ko'] as const) {
    const html = renderCheckout(language)
    assert.doesNotMatch(html, /type="date"/)
    assert.match(html, /aria-haspopup="dialog"/)
    assert.match(html, /au-compact/)
    assert.match(html, language === 'ko' ? /지금은 결제되지 않습니다/ : /No payment is taken now/)
  }
})

test('an unconfigured loopback preview allows inspecting pickup choices but cannot submit reservations', t => {
  outsideClosure(t)
  for (const origin of ['http://localhost:4173', 'http://127.0.0.1:4173', 'http://[::1]:4173']) {
    const html = renderCheckout('en', '/reserve', origin)
    assert.match(html, /Local preview: you can select a pickup date and time\. Reservations cannot be sent\./)
    assert.match(html, /<button[^>]*disabled=""[^>]*>Send request/)
    assert.doesNotMatch(html, /Online requests for this selection are not open yet/)
  }
  assert.match(renderCheckout('ko', '/cart', 'http://127.0.0.1:4173'), /미리보기에서는 날짜와 시간만 선택할 수 있으며, 예약은 전송되지 않습니다/)
})

test('an unconfigured public site cannot opt into the local pickup preview', t => {
  outsideClosure(t)
  const html = renderCheckout('en', '/reserve', 'https://au.verygood-chocolate.com')
  assert.doesNotMatch(html, /Local preview:/)
  assert.match(html, /ordering is paused/)
  assert.doesNotMatch(html, /<form|Send request/)
})

test("keepsake-only checkout explains exclusions and offers a coupon field only with an eligible food item", t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-07T00:00:00Z') })
  const storage = memoryStorage()
  const cart = createCustomerCartStore({ storage, owner: "guest", authFence: false })
  const add = (offerId: string) => cart.mutate(cart.ticket(), { type: "renewal-add", lines: [{ lineId: offerId, offerId, quantity: 1 }] })
  add("cotton-pouch")
  add("hogirl-keyring")
  const only = renderCheckout("en", "/reserve", undefined, false, storage)
  assert.match(only, /Keepsakes are excluded/)
  assert.doesNotMatch(only, /name="promo"|· Basic/)
  assert.ok(only.includes("A$8.00"))
  add("dot-cake-1")
  const mixed = renderCheckout("ko", "/reserve", undefined, false, storage)
  assert.match(mixed, /name="promo"/)
  assert.match(mixed, /aria-describedby="keepsake-coupon-note"/)
  assert.ok(mixed.includes("A$14.50"))
})

test('only the three AU menu collections offer a delivery teaser, with pickup selected even during closure', t => {
  outsideClosure(t)
  for (const closed of [false, true]) {
    if (closed) t.mock.timers.setTime(Date.parse('2026-12-24T00:00:00Z'))
    for (const language of ['en', 'ko'] as const) {
      const ko = language === 'ko'
      for (const path of ['/cakes', '/chocolates', '/keepsakes']) {
        const html = renderCheckout(language, path)
        const bar = html.match(/<section[^>]*class="au-fulfilment\b[^"]*"[^>]*>(.*?)<\/section>/s)?.[1] ?? ''
        assert.match(bar, /role="group"/, path)
        const choices = [...bar.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>(.*?)<\/button>/gs)]
        assert.deepEqual(choices.map(([, pressed]) => pressed), ['true', 'false'])
        assert.match(choices[0][2], ko ? /픽업/ : /Pickup/)
        assert.match(choices[1][2], ko ? /배달.*Coming soon/ : /Delivery.*Coming soon/)
        if (closed) assert.match(bar, ko ? /임시 휴무/ : /Temporary closure/)
        else assert.match(bar, ko ? /픽업 시간 확인/ : /Check pickup times/)
        assert.doesNotMatch(bar, /Switch to pickup|픽업으로 보기|Postcode|우편번호/)
      }
      for (const path of ['/celebrate', '/cakes/pave-chocolate-cake', '/cart', '/reserve']) {
        assert.doesNotMatch(renderCheckout(language, path), /Coming soon/, path)
      }
    }
  }
})

test('compact and preview fulfilment controls take precedence over the menu teaser', () => {
  const props = {
    language: 'en' as const, value: { mode: 'pickup' as const },
    availability: pickupAvailability([], new Date('2027-01-07T00:00:00Z'), { enabled: true }),
    editing: false, setEditing() {}, onChange() {}, onRetry() {}, showDeliveryComingSoon: true,
  }
  const compact = renderToStaticMarkup(<FulfilmentBar {...props} compact />)
  const preview = renderToStaticMarkup(<PreviewFulfilment {...props} deliveryDemo={() => null} />)
  assert.match(compact, /Check pickup times/)
  assert.equal(preview.match(/type="radio"/g)?.length, 2)
  assert.doesNotMatch(compact + preview, /Coming soon/)
})

test('AU collection and detail share the approved date-aware pickup location', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-07T00:00:00Z') })
  for (const path of ['/cakes', '/chocolates', '/celebrate', '/keepsakes']) {
    const html = renderCheckout('en',path)
    assert.ok(html.indexOf('au-fulfilment') > html.indexOf('</h1>'))
    assert.ok(html.indexOf('au-fulfilment') < html.indexOf(path === '/cakes' ? 'cake-families' : 'renewal-grid'))
    assert.match(html, /Artarmon, NSW/)
    assert.ok(html.includes('14/108 Reserve Road, Artarmon NSW 2064'))
    assert.ok(html.replaceAll('&amp;', '&').includes(auPickupLocation().mapUrl))
    assert.match(html, /Sending your own driver/)
    assert.doesNotMatch(html, /Melrose Park|Recipient|Postcode/)
  }
  for (const path of ['/cakes/pave-chocolate-cake', '/chocolates/chocolate-mochi', '/cakes/brownie-cheesecake?form=whole']) {
    const html = renderCheckout('en',path)
    assert.match(html, /au-compact/)
    assert.match(html, /Check pickup times/)
    assert.ok(html.includes('14/108 Reserve Road, Artarmon NSW 2064'))
    assert.doesNotMatch(html, /Melrose Park|Delivery|Recipient/)
  }
  const pave = renderCheckout('en','/cakes/pave-chocolate-cake')
  assert.match(pave, /<details[^>]+au-fold[^>]*>\s*<summary>Extras · 5% off/)
  assert.match(pave, /<summary>Packaging/)
  t.mock.timers.setTime(Date.parse('2026-12-19T00:00:00Z'))
  assert.match(renderCheckout('en','/cakes'), /Melrose Park, NSW/)
  t.mock.timers.setTime(Date.parse('2026-12-24T00:00:00Z'))
  for (const path of ['/cakes', '/cakes/pave-chocolate-cake', '/chocolates/chocolate-mochi']) {
    const html = renderCheckout('en',path)
    assert.equal(html.match(/Temporary closure/g)?.length, 1)
    assert.doesNotMatch(html, /aria-haspopup="dialog"[^>]*>Check pickup times/)
  }
})

test('real checkout keeps each optional field mounted exactly once and excludes unsupported data', t => {
  outsideClosure(t)
  const html = renderCheckout('en', '/reserve')
  for (const field of ['email','phone','name','note','promo','privacy','website']) {
    assert.equal(html.split('name="' + field + '"').length - 1, 1, field)
  }
  assert.match(html, /<details class="au-fold"><summary>Order note[\s\S]*?name="note"/)
  assert.match(html, /<details class="au-fold"><summary>Promo code[\s\S]*?name="promo"/)
  assert.doesNotMatch(html, /name="recipient"|name="address"|name="mobile"/)
})

test('missing, expired or mismatched resume requires review and never leaks contact or coupon', async t => {
  outsideClosure(t)
  const { saveCheckoutDraft } = await import('../src/lib/customer-checkout-draft')
  const { CustomerAccountContext, disabledCustomerAccount } = await import('../src/lib/customer-account-context')
  const store = memoryStorage()
  const original = {window: globalThis.window, localStorage: globalThis.localStorage}
  t.after(() => Object.assign(globalThis, original))
  checkoutSession(t)
  const flowId = crypto.randomUUID()
  const cart = JSON.stringify({version:1,lines:[{lineId:'cake',offerId:'pave-cake',size:'6in',quantity:1}]})
  store.setItem(RENEWAL_CART_KEY, cart)
  store.setItem(RENEWAL_CART_KEY + ':user:b',cart)
  const draft = {version:1 as const,kind:'renewal' as const,cartOwner:'guest' as const,flowId,savedAt:Date.now(),requestId:crypto.randomUUID(),
    returnTo:'/reserve' as const,form:{email:'private@example.invalid',promo:'SAVED123',privacy:true},dirtyFields:['email'],cartSignature:cart,cartSnapshot:JSON.parse(cart).lines,checkoutContext:{}}
  const path = '/reserve?customerResume=' + flowId
  const guest = () => renderCheckout('en',path,undefined,false,store)
  const safe = (html:string) => {
    assert.doesNotMatch(html, /private@example.invalid|SAVED123|<form/)
    assert.match(html, /review|Review|another account/)
  }
  safe(guest())
  saveCheckoutDraft(sessionStorage,{...draft,savedAt:Date.now()-1800001})
  safe(guest())
  saveCheckoutDraft(sessionStorage,{...draft,cartSignature:'different'})
  safe(guest())
  saveCheckoutDraft(sessionStorage,draft)
  assert.match(guest(), /private@example.invalid/)
  Object.assign(globalThis,{localStorage:store,window:{location:new URL(path,'http://localhost'),localStorage:store}})
  const member = () => renderToStaticMarkup(<CustomerAccountContext.Provider value={{...disabledCustomerAccount,enabled:true,
    state:{status:'authenticated',identity:{userId:'b',loginEmail:'b@example.invalid',profile:{version:1,name:'Member',phone:'',contactEmail:'',language:'en'}}}}}>
    <CartProvider><AuRenewalShop path="/reserve"/></CartProvider></CustomerAccountContext.Provider>)
  for (const empty of [false,true]) {
    if (empty) store.removeItem(RENEWAL_CART_KEY + ':user:b')
    safe(member())
    assert.match(member(),/Import guest bag/)
  }
  saveCheckoutDraft(sessionStorage,{...draft,cartOwner:'user:a'})
  safe(member())
})

test('guest can enter contact without a gate, with one sign-in option only on Checkout', async t => {
  outsideClosure(t)
  const { CustomerAccountContext, disabledCustomerAccount } = await import('../src/lib/customer-account-context')
  const store = memoryStorage()
  const original = {window:globalThis.window, localStorage:globalThis.localStorage}
  t.after(() => Object.assign(globalThis,original))
  store.setItem(RENEWAL_CART_KEY,JSON.stringify({version:1,lines:[{lineId:'one',offerId:'smore-6',quantity:1}]}))
  for (const path of ['/cart','/reserve']) {
    Object.assign(globalThis,{localStorage:store,window:{location:new URL(path,'http://localhost'),localStorage:store}})
    const html = renderToStaticMarkup(<CustomerAccountContext.Provider value={{...disabledCustomerAccount,enabled:true}}>
      <CartProvider><AuRenewalShop path={path}/></CartProvider></CustomerAccountContext.Provider>)
    assert.equal(html.match(/>Sign in</g)?.length ?? 0, path === '/cart' ? 0 : 1)
    assert.doesNotMatch(html,/Continue as Guest/)
    assert.equal(html.includes('name="email"'),path === '/reserve')
  }
})

test('Sydney rollover and explicit pickup dates select the correct address, iframe and maps link', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T12:59:59Z') })
  const legacy = auPickupLocation()
  assert.equal(legacy.address, 'Melrose Park, NSW')
  assert.equal(legacy.mapUrl, '')
  assert.equal(legacy.mapEmbedUrl, '')
  t.mock.timers.setTime(Date.parse('2026-12-31T13:00:00Z'))
  const current = auPickupLocation()
  assert.equal(current.address, '14/108 Reserve Road, Artarmon NSW 2064')
  assert.equal(current.mapUrl, 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064')
  assert.equal(current.mapEmbedUrl, 'https://www.google.com/maps?q=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064&output=embed')
  assert.deepEqual(auPickupLocation('2026-12-31'), legacy)
  for (const language of ['en', 'ko'] as const) {
    const html = renderToStaticMarkup(<PickupLocationCard language={language} />).replaceAll('&amp;', '&')
    assert.ok(html.includes(current.address) && html.includes(current.mapUrl) && html.includes(current.mapEmbedUrl))
    assert.doesNotMatch(html, /Pulse|Melrose/)
    const history = renderToStaticMarkup(<PickupLocationCard language={language} pickupDate="2026-12-20" />).replaceAll('&amp;', '&')
    assert.ok(history.includes(legacy.address))
    assert.doesNotMatch(history, /Bundil|Pulse|<iframe|pickup-map-link/i)
    assert.doesNotMatch(history, /Artarmon|Reserve Road/)
  }
})
