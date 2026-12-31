import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { CustomerOrderDetail } from '../src/components/CustomerOrderDetail'
import { RenewalPaymentNotice } from '../src/components/RenewalPaymentNotice'
import { DEFAULT_SETTINGS } from '../src/lib/constants'
import { functions } from '../src/lib/appwrite'
import { getCustomerOrder } from '../src/lib/customer-orders'
import BagPage from '../src/pages/AuRenewalBag'
import { mount } from './family-client-mount.jsx'
import { AuLanguageContext } from '../src/lib/au-language'
import { CustomerAccountContext, disabledCustomerAccount } from '../src/lib/customer-account-context'
import { offerCard, saveCheckoutDraft } from '../src/lib/customer-checkout-draft'
import { cardCakeLabels } from '../src/features/au-checkout/products'
import { priceRenewalOrder } from '../appwrite-functions/reservation-api/src/au-renewal'
import * as client from '../src/lib/renewal-client'
import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal'
import { RENEWAL_PICKUP_POLICY_VERSION } from '../appwrite-functions/reservation-api/src/au-renewal-pickup-policy'

const noBank = /PayID|BSB|bank transfer|transfer reference|계좌|입금|이체|0421 567 776/i
const requestId = crypto.randomUUID(), attemptId = 'a'.repeat(32)
const access = { requestId, checkoutGuestToken: 'X'.repeat(43) }
const reference = { ...access, attemptId }
const calls = []
let result
functions.createExecution = async ({ body }) => {
  calls.push(JSON.parse(body))
  return { responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result }) }
}
const checkout = { method: 'stripe', version: 1, fulfilment: 'pickup' }
const quote = { id: requestId, reservationNumber: 'TEST-AU-ORDER', status: '예약신청', paymentStatus: '입금대기',
  totalPriceCents: 6000, checkout: { ...checkout, attemptNumber: 1, status: 'pending', attemptId, currency: 'AUD', deliveryFeeCents: 0, payableCents: 6000 } }

test('card display requires AU, explicit browser enablement, server enablement and a confirmed pickup quote', async () => {
  const health = { contractVersion: RENEWAL_CONTRACT, pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
    enabled: true, preordersEnabled: true, weekendApproved: true }
  for (const flag of [true, false, undefined, 'true']) {
    result = { ...health, stripeCheckoutEnabled: flag }
    assert.equal((await client.renewalCapabilities()).stripeCheckoutEnabled, flag === true)
  }
  for (const market of ['AU', 'KR']) for (const display of ['true', 'false', undefined])
    for (const available of [true, false]) for (const confirmed of [true, false]) {
      assert.equal(offerCard(market, display, available, confirmed),
        market === 'AU' && display === 'true' && available && confirmed)
    }
})

test('guest and member use strict, separate top-level authorization on all card requests', async () => {
  result = access
  assert.deepEqual(await client.requestGuestCheckout(), access)
  assert.deepEqual(calls.at(-1), { action: 'checkout-guest-access' })
  for (const ref of [reference, { requestId, attemptId }]) {
    const auth = ref.checkoutGuestToken ? { checkoutGuestToken: ref.checkoutGuestToken } : { customerAccount: 'link' }
    result = quote
    const input = { requestId, orderLines: [{ offerId: 'almond-triangle-6pack', quantity: 1, lineId: 'test' }] }
    assert.equal((await client.createCardOrder(input, ref.checkoutGuestToken)).payableCents, 6000)
    assert.deepEqual(calls.at(-1), { action: 'create-cake', data: { ...input, checkout }, ...auth })
    for (const action of ['checkout-start', 'checkout-status', 'checkout-retry']) {
      result = action === 'checkout-start' ? { status: 'pending', sessionId: 'cs_test_ok', url: 'https://checkout.stripe.com/c/pay/cs_test_ok#test' }
        : action === 'checkout-retry' ? { status: 'pending', attemptId: 'b'.repeat(32), attemptNumber: 2 } : { status: 'paid' }
      await client.cardAction(action, ref)
      assert.deepEqual(calls.at(-1), { action, data: { requestId, attemptId }, ...auth })
    }
  }
})

test('card start accepts both Stripe paths for the verified session and returns only the original URL and status', async () => {
  const id = 'cs_test_client_42'
  for (const path of ['g', 'c']) {
    for (const suffix of ['', '?lang=en', '#fragment', '?lang=en#fragment']) {
      const url = 'https://checkout.stripe.com/' + path + '/pay/' + id + suffix
      result = { status: 'pending', sessionId: id, url }
      assert.deepEqual(await client.cardAction('checkout-start', reference), { status: 'pending', url })
    }
  }
})

test('only test and live Stripe IDs bound to the supplied URL can open Checkout', async () => {
  for (const path of ['c', 'g']) {
    const sessionId = 'cs_live_client_42'
    const url = 'https://checkout.stripe.com/' + path + '/pay/' + sessionId + '?lang=en#ok'
    result = { status: 'pending', sessionId, url }
    assert.deepEqual(await client.cardAction('checkout-start', reference), { status: 'pending', url })
    for (const bad of ['cs_other_client_42', 'cs_live_', 'cs_test_client_42']) {
      result = { status: 'pending', sessionId: bad, url: bad.startsWith('cs_test_') ? url : url.replace(sessionId, bad) }
      await assert.rejects(client.cardAction('checkout-start', reference), /RESERVATION_API_INVALID_RESPONSE/)
    }
  }
})

test('unsafe redirects and session ID suffixes cannot cross the client boundary', async () => {
  const id = 'cs_test_client_42'
  for (const url of [
    'https://checkout.stripe.com/x/pay/' + id,
    'https://checkout.stripe.com/c/pay/' + id + 'another',
    'https://checkout.stripe.com/g/pay/' + id + 'extra',
    'https://checkout.stripe.com/g/pay/' + id + '/..',
    'https://checkout.stripe.com/g/../g/pay/' + id,
    'https://checkout.stripe.com/g/%2e%2e/g/pay/' + id,
    'https://checkout.stripe.com/g/pay/' + id + '%2Fother',
    'https://checkout.stripe.com/g/pay/' + id + '/other',
    'http://checkout.stripe.com/g/pay/' + id,
    'https://checkout.stripe.com.invalid/g/pay/' + id,
    'https://checkout.stripe.com:443/g/pay/' + id,
    'https://checkout.stripe.com:8443/g/pay/' + id,
    'https://user@checkout.stripe.com/g/pay/' + id,
    'https://checkout.stripe.com@invalid.example/g/pay/' + id,
    'https://checkout.stripe.com/g/pay/' + id + '#bad value',
    'https://checkout.stripe.com.invalid/c/pay/' + id,
    'https://checkout.stripe.com@invalid.example/c/pay/' + id,
    'https://checkout.stripe.com/c/pay/' + id + '/../other',
    'javascript:alert(1)', '',
  ]) {
    result = { status: 'pending', sessionId: id, url }
    await assert.rejects(client.cardAction('checkout-start', reference), /RESERVATION_API_INVALID_RESPONSE/)
  }
  for (const sessionId of [undefined, 'cs_test_other', 'cs_live_fake']) {
    result = { status: 'pending', sessionId, url: 'https://checkout.stripe.com/g/pay/' + id }
    await assert.rejects(client.cardAction('checkout-start', reference), /RESERVATION_API_INVALID_RESPONSE/)
  }
})

test('forged amounts and unknown status cannot cross the client boundary', async () => {
  for (const changes of [{ deliveryFeeCents: 1 }, { fulfilment:'delivery' }, { payableCents: 1 }, { payableCents: '6000' }, { currency: 'USD' }, { attemptId: '' }]) {
    result = { ...quote, checkout: { ...quote.checkout, ...changes } }
    await assert.rejects(client.createCardOrder({ requestId }, access.checkoutGuestToken))
  }
  result = { status: 'success', paid: true }
  await assert.rejects(client.cardAction('checkout-status', reference))
})

test('card method and owner detail hide all transfer copy in both languages, preserving the default notice', async () => {
  for (const language of ['ko', 'en']) {
    const props = { language, settings: DEFAULT_SETTINGS }
    assert.match(renderToStaticMarkup(<RenewalPaymentNotice {...props} />), /PayID/)
    assert.doesNotMatch(renderToStaticMarkup(<RenewalPaymentNotice {...props} checkoutMethod="stripe" />), noBank)
    for (const checkoutState of ['pending','paid','expired','partially_refunded','refunded','needs_reconciliation']) {
      result = { checkoutMethod: 'stripe', checkoutState, id: requestId, reservationNumber: 'TEST-AU-ORDER',
        createdAt: '2026-12-15T00:00:00Z', pickupDate: '2026-12-18', pickupTime: '13:00', status: '예약신청',
        paymentStatus: checkoutState === 'paid' ? '입금확인' : '입금대기', totalPriceCents: 6000,
        contact: { name: 'Test', phone: '', email: '' }, requestNote: '', view: { format: 'renewal', contractVersion: RENEWAL_CONTRACT, orderLines: [] } }
      const detail = await getCustomerOrder(requestId)
      const text = renderToStaticMarkup(<CustomerOrderDetail detail={detail} language={language} onClose={() => {}} />)
      assert.doesNotMatch(text, noBank)
      assert.match(text, { pending: /카드 결제 대기|Card payment pending/, paid: /매장에서 예약을 확인|reviewing your booking/,
        partially_refunded: /부분 환불|partially refunded/i, refunded: /전액 환불|fully refunded/i,
        expired: /만료|expired/, needs_reconciliation: /문의|contact the store/i }[checkoutState])
    }
  }
})

test('only owner details with verified directions link the pickup unit', async () => {
  const pickupAddress = '14/108 Reserve Road, Artarmon NSW 2064'
  const pickupMapUrl = 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064'
  result = { id: requestId, reservationNumber: quote.reservationNumber, totalPriceCents: 6000, checkoutMethod: 'stripe', checkoutState: 'paid', status: '예약확정',
    paymentStatus: '입금확인', createdAt: '2026-12-20T00:00:00Z', pickupDate: '2027-01-02', pickupTime: '13:00',
    pickupAddress, pickupMapUrl, contact: { name: 'Test', phone: '', email: '' }, requestNote: '',
    view: { format: 'renewal', contractVersion: RENEWAL_CONTRACT, orderLines: [] } }
  const detail = await getCustomerOrder(requestId)
  for (const language of ['en', 'ko']) {
    const html = renderToStaticMarkup(<CustomerOrderDetail detail={detail} language={language} onClose={() => {}} />)
    assert.ok(html.includes(pickupAddress))
    assert.ok(html.includes(pickupMapUrl.replace('&', '&amp;')))
  }
  result.pickupMapUrl = pickupMapUrl + '&other=test'
  await assert.rejects(getCustomerOrder(requestId), /INVALID_CUSTOMER_RESPONSE/)
})

test('a pending attempt with an unknown creation outcome must not advertise an open session', async () => {
  result = { status: 'pending', checkoutState: 'checking' }
  assert.equal((await client.cardAction('checkout-status', reference)).status, 'checking')
})

test('changing the payment radio never breaks an account sign-in draft or persists card credentials in it', async t => {
  t.mock.timers.enable({apis:['Date'], now: Date.parse('2027-01-07T00:00:00Z')})
  const handlers = { addEventListener() {}, removeEventListener() {}, setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {} }
  const previous = { document: globalThis.document, window: globalThis.window, HTMLInputElement: globalThis.HTMLInputElement, localStorage: globalThis.localStorage }
  class PaymentInput { name = 'payment' }
  Object.assign(globalThis, { document: handlers, window: { ...handlers, location: new URL('http://localhost/reserve') },
    HTMLInputElement: PaymentInput, localStorage: { getItem: () => null } })
  t.after(() => Object.assign(globalThis, previous))
  t.mock.method(globalThis, 'FormData', function(target) { return target })
  let capture
  const account = { ...disabledCustomerAccount, enabled: true, registerCheckout(read) { capture = read } }
  const cart = { checkoutOwner: 'guest', owner: 'guest', ready: true, isCurrent: () => true,
    renewalLines: [{ lineId: 'one', offerId: 'almond-triangle-6pack', quantity: 1 }],
    lines: [], cakeReselectionLines: [], paveReselectionLines: [], almondReselectionLines: [] }
  const { readCustomerCart } = await import('../src/lib/customer-cart-storage')
  const { RENEWAL_CART_KEY } = await import('../src/lib/renewal-cart')
  const saved = JSON.stringify({version:1,lines:cart.renewalLines})
  localStorage.getItem = key => key === RENEWAL_CART_KEY ? saved : null
  cart.renewalLines = readCustomerCart(localStorage, 'guest').renewalLines
  const context = ctx => ctx === CustomerAccountContext ? account : ctx === AuLanguageContext ? { language: 'en' } : cart
  const bag = mount(BagPage, { mode: 'checkout', settings: DEFAULT_SETTINGS }, context).render()
  const page = mount(bag.type, bag.props, context)
  const checkoutView = page.find(node => node.props.formRef)
  const form = checkoutView.type(checkoutView.props)
  form.props.ref.current = new Map()
  await page.flush()
  form.props.onChange({ target: new PaymentInput() })
  const draft = capture()
  assert.equal(saveCheckoutDraft({ setItem() {} }, draft).ok, true)
  assert.doesNotMatch(JSON.stringify(draft), /checkoutGuestToken|payment|stripe/i)
  localStorage.getItem = () => null
  assert.throws(capture, /AUTH_DRAFT_UNAVAILABLE/)
})

test('dismissal rechecks the same refunded/expired attempt and drops only its pending record, never the cart', async t => {
  const { useCardCheckout } = await import('../src/lib/customer-checkout-draft')
  const old = ['window', 'indexedDB', 'navigator'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)])
  let saved, state, removes = 0
  const store = { get: () => ({ result: structuredClone(saved) }), put: value => { saved = structuredClone(value) }, delete: () => { saved = undefined } }
  const db = { close() {}, transaction() {
    const tx = { objectStore: () => store }
    queueMicrotask(() => tx.oncomplete())
    return tx
  } }
  const indexedDB = { open() {
    const request = { result: db }
    queueMicrotask(() => request.onsuccess())
    return request
  } }
  const navigator = { locks: { request: (_, run) => run() } }
  const window = { indexedDB, navigator, addEventListener() {}, removeEventListener() {}, location: new URL('https://example.invalid/cart') }
  t.after(() => {
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  for (const [key, value] of Object.entries({ window, navigator, indexedDB })) Object.defineProperty(globalThis, key, { configurable: true, value })
  const cart = { checkoutOwner: 'guest', ready: true, isCurrent: () => true, removeRenewalSubmitted() { removes++ } }
  const transport = { cardAction: async () => ({ status: state }) }
  for (const query of ['success', 'cancel']) {
    window.location = new URL('https://example.invalid/cart?checkout=' + query + '&lang=ko#details')
    window.history = { replaceState(_, __, url) { window.location = new URL(url, window.location) } }
    saved = { ...reference, owner: 'guest', payableCents: 6000, approved: true, lines: [] }
    state = 'pending'
    const page = mount(() => useCardCheckout(cart, transport, true), {})
    assert.equal(page.render().panel.state, 'checking')
    await page.flush()
    assert.equal(page.render().panel.state, 'pending')
    assert.equal(page.render().panel.draft.attemptId, attemptId)
    assert.equal(window.location.href, 'https://example.invalid/cart?lang=ko#details')
    assert.equal(removes, 0)
  }
  const actions = []
  const actor = { cardAction: async action => { actions.push(action); return { status: state } } }
  saved = { ...reference, owner:'guest', payableCents:5700, displayedCents:6000, approved:false, lines:[] }
  state = 'pending'
  const review = mount(() => useCardCheckout(cart, actor, true), {})
  await review.flush()
  assert.equal(review.render().panel.state,'review')
  saved.lines = [{lineId:'new', offerId:'smore-6', quantity:2}]
  await review.render().resume()
  assert.equal(actions.includes('checkout-start'),false)
  assert.equal(saved.approved,false)
  saved.approved = true
  const pending = mount(() => useCardCheckout(cart, actor, true), {})
  await pending.flush()
  state = 'expired'
  await pending.render().resume()
  assert.equal(actions.includes('checkout-retry'), false, 'pending turning expired requires a separate retry click')
  assert.equal(pending.render().panel.state,'expired')
  for (const final of ['expired','partially_refunded','refunded']) {
    saved = { ...reference, owner: 'guest', payableCents: 6000, approved: true, lines: [] }
    state = final
    const page = mount(() => useCardCheckout(cart, transport, true), {})
    await page.flush()
    assert.equal(page.render().panel.state, final)
    state = 'needs_reconciliation'
    await page.render().dismiss()
    assert.ok(saved)
    state = final
    await page.render().check()
    await page.render().dismiss()
    assert.equal(page.render().panel, null)
    assert.equal(saved, undefined)
    assert.equal(removes, 0)
  }
})

async function checkoutReturn(t, owner = 'guest') {
  const { useAuOrderFlow } = await import('../src/features/au-checkout/useAuOrderFlow')
  const { RENEWAL_CART_KEY } = await import('../src/lib/renewal-cart')
  const { readCustomerCart } = await import('../src/lib/customer-cart-storage')
  const { CUSTOMER_DRAFT_PREFIX, checkoutCallbackTarget } = await import('../src/lib/customer-checkout-draft')
  const { writePickup } = await import('../src/features/au-checkout/pickup-preference')
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-07T00:00:00Z') })
  t.mock.method(globalThis, 'FormData', function (target) { return target })
  const original = { window: globalThis.window, document: globalThis.document,
    localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage }
  t.after(() => Object.assign(globalThis, original))
  const memory = () => {
    const data = new Map()
    return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) }
  }
  const handlers = { addEventListener() {}, removeEventListener() {}, setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {} }
  const history = { replaceState(_, __, url) { window.location = new URL(url, window.location) } }
  Object.assign(globalThis, { document: handlers, window: { ...handlers, history }, sessionStorage: memory(), localStorage: memory() })
  const raw = JSON.stringify({version:1, lines:[{lineId:'one',offerId:'smore-6',quantity:1}]})
  localStorage.setItem(RENEWAL_CART_KEY, raw)
  if (owner !== 'guest') localStorage.setItem(RENEWAL_CART_KEY + ':' + owner, raw)
  const { renewalLines } = readCustomerCart(localStorage, owner)
  const flowId = crypto.randomUUID()
  const fields = { name:'Guest Name', email:'return@example.invalid', phone:'', note:'Saved note', promo:'TEST', privacy:true }
  const choice = {date:'2027-02-12', time:'10:30'}
  writePickup(owner, {date:'2027-02-13',time:'11:00'})
  const draft = { version:1, kind:'renewal', savedAt:Date.now(), flowId, cartOwner:'guest', returnTo:'/cart', requestId,
    form:{...fields, ...choice}, dirtyFields:Object.keys(fields), cartSignature:raw, cartSnapshot:renewalLines, checkoutContext:{} }
  assert.equal(saveCheckoutDraft(sessionStorage, draft).ok, true)
  window.location = new URL(checkoutCallbackTarget(sessionStorage,flowId) + '&lang=en', 'http://localhost')
  let cart = { checkoutOwner:owner, owner, ready:true, isCurrent:()=>true, renewalLines,
    lines:[], cakeReselectionLines:[], paveReselectionLines:[], almondReselectionLines:[], guestAlreadyImported:false }
  let capture
  const account = { ...disabledCustomerAccount, enabled:true, registerCheckout(read) { capture=read } }
  if (owner !== 'guest') account.state = {status:'authenticated', identity:{profile:{name:'Member',phone:'0400000000',contactEmail:'member@example.invalid'}}}
  const context = ctx => ctx === CustomerAccountContext ? account : ctx === AuLanguageContext ? { language:'en' } : cart
  const page = mount(useAuOrderFlow, {mode:'bag'}, context)
  const controls = new Map(Object.entries({...fields, privacy:'on'}))
  return { page, cart, publish: () => { cart = { ...cart } }, controls, choice, draft, capture:()=>capture(), key:CUSTOMER_DRAFT_PREFIX+flowId }
}

test('cancelled sign-in returns to the legacy guest draft, consuming it only after the form is applied', async t => {
  const { page, choice, controls, key, capture, publish } = await checkoutReturn(t)
  const flow = page.render()
  assert.ok(flow.showForm)
  assert.equal(flow.byCard,false)
  assert.deepEqual(flow.choice,choice)
  flow.formElement.current = new Map()
  await page.flush()
  assert.ok(sessionStorage.getItem(key))
  flow.formElement.current = controls
  // The cart provider publishes again when the identity check settles.
  publish()
  page.render()
  await page.flush()
  assert.equal(page.render().checkout,true)
  assert.equal(capture().requestId,requestId)
  assert.equal(capture().returnTo,'/reserve')
  assert.equal(capture().cartOwner,'guest')
  assert.equal(sessionStorage.getItem(key),null)
  assert.equal(window.location.href,'http://localhost/reserve?lang=en')
})

test('member checkout requires import and explicit review before using guest details, even with an identical bag', async t => {
  const { page, cart, controls, choice, key } = await checkoutReturn(t,'user:member')
  await page.flush()
  assert.ok(page.render().guestReturn)
  assert.equal(page.render().showForm,false)
  page.render().reviewBag(true)
  assert.equal(page.render().showForm,false)
  cart.guestAlreadyImported = true
  assert.equal(page.render().contact.customerName,'Member')
  page.render().reviewBag(true)
  const flow = page.render()
  assert.ok(flow.showForm)
  assert.deepEqual(flow.choice,choice)
  assert.equal(flow.contact.customerName,'Guest Name')
  assert.equal(flow.contact.customerPhone,'')
  assert.equal(flow.extras.note,'Saved note')
  assert.equal(JSON.parse(sessionStorage.getItem(key)).cartOwner,'user:member')
  flow.formElement.current = controls
  await page.flush()
  assert.equal(page.render().contact.customerPhone,'') // Intentionally cleared by the guest.
  assert.equal(page.render().contact.customerName,'Guest Name')
  assert.equal(sessionStorage.getItem(key),null)
  assert.equal(window.location.href,'http://localhost/reserve?lang=en')
})

test('a guest draft cannot authorize a member restore by copying a matching account signature', async t => {
  const { draft } = await checkoutReturn(t,'user:member')
  const { loadOrderDraft } = await import('../src/features/au-checkout/renewal-draft')
  saveCheckoutDraft(sessionStorage, {...draft, cartSignature:'user:member\n'+draft.cartSignature})
  assert.notEqual(loadOrderDraft('user:member').status, 'restored')
})

test('card return labels distinguish the submitted finishes after cart cleanup without storing contact or pricing', () => {
  const lines = ['chocolate-buttercream', 'chocolate-whipped-cream-strawberries'].map((finish,i) =>
    ({ offerId: 'pave-cake', size: '6in', quantity: 1, lineId: 'private-line-' + i, finish }))
  const labels = cardCakeLabels(priceRenewalOrder(lines))
  lines[0].finish = 'basic'
  assert.equal(labels.en.length, 2)
  assert.match(labels.en[0], /Round.*6.*Cacao Velvet Cream.*× 1/)
  assert.match(labels.en[1], /Fresh Vanilla Cream.*Fresh Strawberries/)
  assert.match(labels.ko[0], /카카오 벨벳크림/)
  assert.match(labels.ko[1], /프레쉬 바닐라 크림.*딸기/)
  assert.doesNotMatch(JSON.stringify(labels), /AUD|private-line-|@|checkoutGuestToken/)
  assert.deepEqual(cardCakeLabels(priceRenewalOrder([{lineId: 'b', offerId: 'smore-6',quantity:1}])), {en:[],ko:[]})
})
