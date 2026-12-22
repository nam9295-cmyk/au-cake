import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuRenewalShop } from '../src/pages/AuRenewalShop'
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

test('checkout retains configured pre-submission transfer guidance until the payment step', t => {
  outsideClosure(t)
  for (const path of ['/reserve', '/reserve/']) {
    const html = renderCheckout('en', path)
    assert.match(html, /BSB 000111/)
    assert.match(html, /Account 222333/)
    assert.match(html, /TEST STORE/)
    assert.match(html, /No payment is taken now/)
    assert.ok(html.indexOf('BSB 000111') < html.indexOf('Send request'))
    assert.match(html, /order-received email.*payment instructions/)
    assert.match(html, /PayID.*0421 567 776/)
    assert.match(html, /[Pp]ay once/)
    assert.match(html, /name on the booking/)
    assert.doesNotMatch(html, /Payment amount|입금 금액|check availability|wait for our instructions/)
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

test('AU collection and detail share pickup only and the approved date-aware storefront', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-07T00:00:00Z') })
  for (const path of ['/cakes', '/chocolates', '/celebrate', '/keepsakes']) {
    const html = renderCheckout('en',path)
    assert.ok(html.indexOf('au-fulfilment') > html.indexOf('</h1>'))
    assert.ok(html.indexOf('au-fulfilment') < html.indexOf('renewal-grid'))
    assert.match(html, /Artarmon, NSW/)
    assert.match(html, /Sending your own driver/)
    assert.doesNotMatch(html, /Melrose Park|Delivery|Postcode/)
  }
  for (const path of ['/cakes/pave-chocolate-cake', '/chocolates/chocolate-mochi', '/cakes/brownie-cheesecake?form=whole']) {
    const html = renderCheckout('en',path)
    assert.match(html, /au-compact/)
    assert.match(html, /Check pickup times/)
    assert.match(html, /Artarmon/)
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
