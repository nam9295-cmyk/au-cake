import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CustomCakePage } from '../src/pages/CustomCakePage'
import { CustomCakeCompletePage } from '../src/pages/CustomCakeCompletePage'
import { CustomCakeLookupResult } from '../src/components/CustomCakeLookupResult'
import { CustomCakePhoto } from '../src/components/CustomCakePhoto'
import { AdminCustomCakesSection } from '../src/components/AdminCustomCakesSection'
import ReadOnlyCalendarPage from '../src/ReadOnlyCalendarPage'
import { AdminDashboardPage } from '../src/AdminDashboardPage'
import { ReservationDrawer } from '../src/ReservationDrawer'
import { DEFAULT_SETTINGS } from '../src/lib/constants'
import { toReservation } from '../src/lib/stored-order-reader'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { row as manualRow } from './fixtures/manual-order.mjs'
import { functions, account, databases } from '../src/lib/appwrite'
import { parseCustomCakeCreateResponse, parseCustomCakeLookupResponse } from '../src/lib/custom-cake-client'

const fixture = JSON.parse(readFileSync('tests/fixtures/custom-cake-contract/custom-v1.json', 'utf8'))
const photoWires = JSON.parse(readFileSync('tests/fixtures/custom-cake-contract/photo.json', 'utf8')).wires
const photoRead = photoWires.find(w => w.type === 'P.PhotoReadResponse').value
const props = { language: 'en', navigate() {}, setLanguage() {}, cartItemCount: 0, onComplete() {} }
const capabilities = { contractVersion: 'cake-capabilities.v1', status: 'ready', customCakeV1: true, cakeOrderV2: true, legacyNewSubmissions: 'compat' }

// Invoke actual handlers with React's hook dispatcher while replacing only the
// external Appwrite execution/JWT boundary. Child elements remain real elements.
function mount(Component, properties = {}) {
  const slots = [], setters = [], effects = [], cleanups = []
  let cursor = 0, tree
  const dispatcher = {
    useCallback(callback, dependencies) {
      const index = cursor++
      const previous = slots[index]
      if (!previous || dependencies.some((dependency, i) => dependency !== previous.dependencies[i])) slots[index] = { callback, dependencies }
      return slots[index].callback
    },
    useMemo(compute) { return compute() },
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      setters[index] ||= next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }
      return [slots[index], setters[index]]
    },
    useRef(initial) { return dispatcher.useState(() => ({ current: initial }))[0] },
    useId() { return dispatcher.useState(() => `test-${cursor}`)[0] },
    useEffect(effect, dependencies) {
      const index = cursor++
      if (!slots[index] || dependencies.some((dependency, i) => dependency !== slots[index][i])) {
        slots[index] = dependencies
        effects.push(() => { const cleanup = effect(); if (cleanup) cleanups.push(cleanup) })
      }
    },
  }
  const render = () => {
    cursor = 0
    const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
    const previous = internals.H
    internals.H = dispatcher
    try { tree = Component(properties) } finally { internals.H = previous }
    return tree
  }
  const flush = async () => { while (effects.length) effects.shift()(); await new Promise(setImmediate); render() }
  const find = predicate => {
    function visit(node) {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) { for (const child of node) { const result = visit(child); if (result) return result } return }
      if (predicate(node)) return node
      return visit(node.props?.children)
    }
    const found = visit(tree)
    assert.ok(found, 'expected rendered control')
    return found
  }
  render()
  return { render, flush, find, unmount() { cleanups.forEach(cleanup => cleanup()) } }
}
function wire(handler) {
  const calls = []
  functions.createExecution = async execution => {
    const body = JSON.parse(execution.body)
    calls.push({ ...body, headers: execution.headers })
    const response = await handler(body.action, body.data, execution.headers)
    return response?.responseStatusCode ? response : { responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result: response }) }
  }
  account.createJWT = async () => { throw new Error('manual browser JWT creation must not run') }
  return calls
}
function flavourButton(page, flavour) {
  return page.find(node => node.type?.name === 'OptionButton' && node.props.children?.props?.children === flavour)
}
function fillRequiredRequest(page) {
  for (const [suffix, value] of [
    ['-name', 'Original Customer'], ['-phone', '+61 412 345 678'],
    ['-email', 'example@example.com'], ['-pickup-date', '2026-12-01'],
  ]) {
    page.find(node => node.type === 'input' && node.props.id?.endsWith(suffix)).props.onChange({ target: { value } })
    page.render()
  }
  page.find(node => node.type === 'input' && node.props.type === 'checkbox').props.onChange({ target: { checked: true } })
  page.render()
}
test('AU flavour options start unselected, retain the specified order, and update one selection in the summary', () => {
  const initial = renderToStaticMarkup(React.createElement(CustomCakePage, props))
  const order = ['Choose your size', 'Choose your flavour', 'Triple Berry', 'Nutella', 'Oreo', 'Biscoff', 'Cake quantity']
  for (let index = 1; index < order.length; index++) {
    assert.ok(initial.indexOf(order[index - 1]) < initial.indexOf(order[index]), `${order[index]} should follow ${order[index - 1]}`)
  }
  assert.doesNotMatch(initial, /Flavour ·/)
  const page = mount(CustomCakePage, props)
  for (const flavour of order.slice(2, 6)) assert.equal(flavourButton(page, flavour).props.active, false)
  for (const selected of order.slice(2, 6)) {
    flavourButton(page, selected).props.onClick()
    page.render()
    for (const flavour of order.slice(2, 6)) assert.equal(flavourButton(page, flavour).props.active, flavour === selected)
    page.find(node => node.type === 'span' && node.props.children === `Flavour · ${selected}`)
  }
  page.unmount()
})

test('the December pause still blocks custom-cake writes when the API is ready', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T00:00:00Z') })
  const calls = wire(action => action === 'get-cake-wire-capabilities' ? capabilities : fixture.created)
  const page = mount(CustomCakePage, props)
  await page.flush()
  fillRequiredRequest(page)
  flavourButton(page, 'Biscoff').props.onClick()
  page.render()
  await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(calls.filter(call => call.action === 'create-custom-cake-request').length, 0)
  page.unmount()
})

test('AU refuses an unselected flavour before sending the Custom Cake wire request', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-15T00:00:00Z') })
  const calls = wire(action => action === 'get-cake-wire-capabilities' ? capabilities : fixture.created)
  const page = mount(CustomCakePage, props)
  await page.flush()
  fillRequiredRequest(page)
  await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  page.render()
  page.find(node => node.props.children === 'Please choose your flavour.')
  assert.equal(calls.filter(call => call.action === 'create-custom-cake-request').length, 0)
  flavourButton(page, 'Biscoff').props.onClick(); page.render()
  assert.throws(() => page.find(node => node.props?.role === 'alert'), /expected rendered control/)
  page.unmount()
})

test('AU submits every flavour through the existing designNote field, including an empty customer note', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-15T00:00:00Z') })
  for (const flavour of ['Triple Berry', 'Nutella', 'Oreo', 'Biscoff']) {
    const calls = wire(action => action === 'get-cake-wire-capabilities' ? capabilities : fixture.created)
    const page = mount(CustomCakePage, props)
    await page.flush()
    fillRequiredRequest(page)
    flavourButton(page, flavour).props.onClick(); page.render()
    const customerNote = flavour === 'Biscoff' ? '' : 'Blue ribbon\nGold piping'
    page.find(node => node.type === 'textarea' && node.props.id?.endsWith('-design-note')).props.onChange({ target: { value: customerNote } })
    page.render()
    await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    const sent = calls.find(call => call.action === 'create-custom-cake-request')?.data
    assert.ok(sent)
    assert.equal(sent.contractVersion, 'custom-cake.v1')
    assert.equal(sent.lines[0].designNote, `[Flavour: ${flavour}]\n\n${customerNote}`)
    assert.equal(Object.hasOwn(sent.lines[0], 'flavour'), false)
    page.unmount()
  }
})

test('AU reserves 25 prefix characters, accepts 975 customer characters, and rejects over-limit input without truncation', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-15T00:00:00Z') })
  const calls = wire(action => action === 'get-cake-wire-capabilities' ? capabilities : fixture.created)
  const page = mount(CustomCakePage, props)
  await page.flush()
  fillRequiredRequest(page)
  flavourButton(page, 'Triple Berry').props.onClick(); page.render()
  const textarea = page.find(node => node.type === 'textarea' && node.props.id?.endsWith('-design-note'))
  assert.equal(textarea.props.maxLength, 975)
  page.find(node => node.type === 'span' && node.props.className === 'custom-cake-char-counter' && node.props.children.join('') === '0 / 975')
  textarea.props.onChange({ target: { value: 'A'.repeat(976) } }); page.render()
  await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); page.render()
  assert.equal(calls.filter(call => call.action === 'create-custom-cake-request').length, 0)
  page.find(node => node.props.children === 'Design notes must be 975 characters or fewer.')
  page.find(node => node.type === 'textarea' && node.props.id?.endsWith('-design-note')).props.onChange({ target: { value: 'A'.repeat(975) } }); page.render()
  await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  const sent = calls.find(call => call.action === 'create-custom-cake-request')?.data.lines[0].designNote
  assert.equal(sent, `[Flavour: Triple Berry]\n\n${'A'.repeat(975)}`)
  assert.equal(sent.length, 1000)
  page.unmount()
})

test('existing customer lookup and admin order views show the persisted flavour note', async () => {
  const lookup = structuredClone(fixture.lookup)
  lookup.lines[0].designNote = '[Flavour: Oreo]\n\nBlue ribbon'
  const customerHtml = renderToStaticMarkup(React.createElement(CustomCakeLookupResult, {
    result: parseCustomCakeLookupResponse(lookup), language: 'en',
  }))
  assert.match(customerHtml, /\[Flavour: Oreo\]/)
  assert.match(customerHtml, /Blue ribbon/)
  wire(action => action === 'admin-list-custom-cake-requests' ? { requests: [lookup] } : lookup)
  const admin = mount(AdminCustomCakesSection)
  await admin.flush()
  admin.find(node => node.type === 'tr' && node.props.onClick).props.onClick(); admin.render()
  admin.find(node => node.type === 'p' && node.props.children === '[Flavour: Oreo]\n\nBlue ribbon')
  admin.unmount()
})
test('actual request UI explains promo code and date rejection in both languages', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-15T00:00:00Z') })
  for (const [language, message] of [
    ['en', 'Please check the promo code and promotion dates.'],
    ['ko', '프로모션 코드 또는 적용 기간을 확인해 주세요.'],
  ]) {
    wire(action => action === 'get-cake-wire-capabilities' ? capabilities : {
      responseStatusCode: 400,
      responseBody: JSON.stringify({ ok: false, contractVersion: 'custom-cake.v1', code: 'PROMO_CODE_INVALID' }),
    })
    let completed = false
    const page = mount(CustomCakePage, { ...props, language, onComplete() { completed = true } })
    await page.flush()
    flavourButton(page, 'Triple Berry').props.onClick(); page.render()
    for (const [suffix, value] of [
      ['-name', 'Original Customer'], ['-phone', '+61 412 345 678'],
      ['-email', 'example@example.com'], ['-pickup-date', '2026-12-01'],
    ]) {
      page.find(node => node.type === 'input' && node.props.id?.endsWith(suffix)).props.onChange({ target: { value } })
      page.render()
    }
    page.find(node => node.type === 'input' && node.props.type === 'checkbox').props.onChange({ target: { checked: true } })
    page.render()
    await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    page.render()
    page.find(node => node.props?.children === message)
    assert.equal(completed, false)
    page.unmount()
  }
})

test('actual lookup and completion render literal parsed server cents, including zero and unknown extras', () => {
  const created = structuredClone(fixture.created)
  Object.assign(created.quote, { baseCents: 22222, cakeDiscountCents: 1111, giftSmoreQuantity: 2, knownTotalCents: 21741 })
  const receipt = renderToStaticMarkup(React.createElement(CustomCakeCompletePage, { ...props, createdResult: parseCustomCakeCreateResponse(created), onGoToLookup() {} }))
  assert.match(receipt, /AUD \$222\.22/)
  assert.match(receipt, /-AUD \$11\.11/)
  assert.match(receipt, /AUD \$217\.41/)
  assert.doesNotMatch(receipt, /Gift S.more|sticks \(Free\)/)
  assert.match(receipt, /To be confirmed/)
  const lookup = structuredClone(fixture.finalLookup)
  lookup.status = 'quoted'
  Object.assign(lookup.quote, { baseCents: 22222, cakeDiscountCents: 1111, designExtraCents: 0, figurineExtraCents: 3729, giftSmoreQuantity: 2, knownTotalCents: 25470, finalTotalCents: 25470 })
  const result = renderToStaticMarkup(React.createElement(CustomCakeLookupResult, { result: parseCustomCakeLookupResponse(lookup), language: 'en' }))
  assert.match(result, /AUD \$254\.70/)
  assert.match(result, /-AUD \$11\.11/)
  assert.match(result, /No extra charge \(AUD \$0\.00\)/)
  assert.match(result, /\+AUD \$37\.29/)
})

test('customer-facing promotion, response-time, and pickup copy stays conditional and appointment-only', () => {
  const english = renderToStaticMarkup(React.createElement(CustomCakePage, props))
  const korean = renderToStaticMarkup(React.createElement(CustomCakePage, { ...props, language: 'ko' }))

  assert.match(english, /AUD \$3\.15 each \(Reg\. AUD \$4\.50\)/)
  assert.doesNotMatch(english, /10-stick set \(10% off\)/)

  assert.doesNotMatch(english, /September Pre-order Offer|promo-code|Check our Instagram|VERYGOOD CUSTOM/)
  assert.doesNotMatch(korean, /9월 선주문|promo-code|VERYGOOD CUSTOM/)
  assert.match(english, /Design &amp; Figurine Details/)
  assert.doesNotMatch(english, /September Opening Offer|2 complimentary S.more|5% off the custom cake/i)
  assert.doesNotMatch(korean, /9월 오픈 프로모션|5% 할인과 케이크 1개당 스모어/)
  assert.match(english, /review your request and get back to you after checking the design and availability/)
  assert.match(korean, /디자인과 제작 가능 여부를 확인한 후 요청 내용을 검토해 연락드리겠습니다/)

  for (const html of [english, korean]) {
    assert.ok(html.includes('14/108 Reserve Road, Artarmon NSW 2064'))
    assert.match(html, /api=1&amp;query=14%2F108/)
    assert.doesNotMatch(html, /Melrose Park|멜로즈 파크/)
  }
  assert.match(english, /Pre-arranged pick-up/)
  assert.match(korean, /사전 예약 픽업/)

  assert.match(english, /You may provide your own figurines or ask Verygood to source them\. Handoff details and timing for customer-provided figurines will be arranged during order confirmation\./)
  assert.match(korean, /직접 피규어를 준비하시거나 Verygood에서 준비하도록 요청하실 수 있습니다\. 고객이 준비한 피규어의 전달 방법과 일정은 주문 확정 과정에서 안내드립니다\./)
  assert.doesNotMatch(english, /2–3 days|safe sanitization|arrive.*before pick-up/i)
  assert.doesNotMatch(korean, /2~3일|매장으로 전달/)
})

test('AU Custom Cake add-on increments individual S’more sticks', () => {
  const page = mount(CustomCakePage, props)
  const increase = page.find(node => node.type === 'button' && node.props['aria-label'] === 'Increase smore sticks')
  increase.props.onClick()
  page.render()
  page.find(node => node.type === 'output' && node.props.children === 1)
  page.unmount()
})

test('receipt and lookup promotion rows reflect only non-zero server quote snapshots', () => {
  const created = structuredClone(fixture.created)
  Object.assign(created.quote, { cakeDiscountCents: 0, giftSmoreQuantity: 0, knownTotalCents: 16530 })
  const receipt = renderToStaticMarkup(React.createElement(CustomCakeCompletePage, { ...props, createdResult: parseCustomCakeCreateResponse(created), onGoToLookup() {} }))
  assert.doesNotMatch(receipt, /September 5% Promotion|Gift S’more Sticks/)

  const lookup = structuredClone(fixture.lookup)
  Object.assign(lookup.quote, { cakeDiscountCents: 0, giftSmoreQuantity: 0, knownTotalCents: 16530 })
  const result = renderToStaticMarkup(React.createElement(CustomCakeLookupResult, { result: parseCustomCakeLookupResponse(lookup), language: 'en' }))
  assert.doesNotMatch(result, /September 5% Custom Promotion|Gift S’more Sticks|Gift: 0 sticks/)
})

test('actual request UI has catalogue copy and disables submit until capability is ready', async () => {
  const calls = wire(() => ({ ...capabilities, customCakeV1: false }))
  const page = mount(CustomCakePage, props)
  assert.equal(page.find(node => node.type === 'button' && node.props.type === 'submit').props.disabled, true)
  await page.flush()
  assert.equal(page.find(node => node.type === 'button' && node.props.type === 'submit').props.disabled, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].action, 'get-cake-wire-capabilities')
  const html = renderToStaticMarkup(React.createElement(CustomCakePage, props))
  assert.match(html, /From AUD \$159/)
  for (const price of ['159', '219', '319']) assert.match(html, new RegExp(`AUD \\$${price}`))
  assert.doesNotMatch(html, /Estimated Known Total|Base subtotal|AUD \$143\.10/)
  page.find(node => node.type?.name === 'OptionButton' && node.props.children?.[0]?.props?.children === 'Double Tier').props.onClick()
  page.render()
  for (const price of ['239', '339', '459']) {
    page.find(node => node.type === 'span' && node.props.children === `From AUD $${price}`)
  }
  page.unmount()
})

test('actual submit handler freezes UUID line IDs, contact and options across timeout retry', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-15T00:00:00Z') })
  let creates = 0, completed
  const calls = wire((action, data) => {
    if (action === 'get-cake-wire-capabilities') return capabilities
    if (++creates === 1) throw new Error('timeout')
    return { ...fixture.created, requestId: data.requestId }
  })
  const page = mount(CustomCakePage, { ...props, onComplete(result) { completed = result } })
  await page.flush()
  flavourButton(page, 'Triple Berry').props.onClick(); page.render()
  const change = (suffix, value) => { page.find(node => node.type === 'input' && node.props.id?.endsWith(suffix)).props.onChange({ target: { value } }); page.render() }
  change('-name', 'Original Customer'); change('-phone', '+61 412 345 678'); change('-email', 'EXAMPLE@EXAMPLE.COM'); change('-pickup-date', '2026-10-05')
  page.find(node => node.type === 'input' && node.props.type === 'checkbox').props.onChange({ target: { checked: true } }); page.render()
  await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); page.render()
  assert.equal(page.find(node => node.type === 'fieldset').props.disabled, true)
  await page.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); page.render()
  const sent = calls.filter(call => call.action === 'create-custom-cake-request')
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1], sent[0])
  assert.equal(sent[0].data.customer.customerPhone, '0412345678')
  assert.equal(sent[0].data.customer.customerEmail, 'example@example.com')
  assert.equal(sent[0].data.promoCode, '')
  assert.deepEqual(sent[0].data.lines[0].photoRefs, [])
  assert.match(sent[0].data.lines[0].lineId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(completed.requestId, sent[0].data.requestId)
  page.unmount()
})

test('actual photo component sends customer possession proof or uses platform-authenticated admin execution', async () => {
  const calls = wire(() => photoRead)
  const customer = mount(CustomCakePhoto, { requestNumber: 'CUSTOM-EXAMPLE-1', photoRef: photoRead.photoRef, customerPhone: '0412345678' })
  await customer.flush()
  assert.deepEqual(calls[0].data.authorization, { kind: 'customer', customerPhone: '0412345678' })
  assert.equal(calls[0].data.requestNumber, 'CUSTOM-EXAMPLE-1')
  assert.equal(calls[0].headers['x-appwrite-user-jwt'], undefined)
  assert.match(customer.find(node => node.type === 'img').props.src, /^data:image\/webp;base64,/)
  const admin = mount(CustomCakePhoto, { requestNumber: 'CUSTOM-EXAMPLE-1', photoRef: photoRead.photoRef })
  await admin.flush()
  assert.deepEqual(calls[1].data.authorization, { kind: 'admin' })
  assert.equal(calls[1].headers['x-appwrite-user-jwt'], undefined)
  customer.unmount(); admin.unmount()
})

test('actual admin auto-loads and filters requests, refreshes, and mutates an adopted snapshot', async () => {
  const request = structuredClone(fixture.lookup)
  Object.assign(request.quote, { cakeDiscountCents: 1590, giftSmoreQuantity: 2, knownTotalCents: 14940 })
  const calls = wire(action => {
    if (action === 'admin-list-custom-cake-requests') return { requests: [request] }
    if (action === 'get-custom-cake-request') return request
    return { responseStatusCode: 409, responseBody: JSON.stringify({ ok: false, contractVersion: 'custom-cake.v1', code: 'QUOTE_VERSION_CONFLICT' }) }
  })
  const page = mount(AdminCustomCakesSection)
  await page.flush()
  assert.equal(calls[0].action, 'admin-list-custom-cake-requests')
  assert.equal(calls[0].headers['x-appwrite-user-jwt'], undefined)
  assert.ok(page.find(node => node.type === 'tr' && node.props.onClick))

  const search = page.find(node => node.type === 'input' && node.props['aria-label'] === 'Search custom cake requests')
  search.props.onChange({ target: { value: 'no-match' } })
  page.render()
  assert.equal(page.find(node => node.type === 'td' && node.props.className === 'empty-cell').props.children, '접수된 커스텀 케이크 주문이 없습니다.')
  assert.equal(calls.length, 1, 'local filtering performs no request')
  search.props.onChange({ target: { value: fixture.lookup.customer.customerPhone } })
  page.render()
  page.find(node => node.type === 'tr' && node.props.onClick).props.onClick(); page.render()
  assert.equal(page.find(node => node.type === 'span' && node.props.children === '커스텀 케이크 프로모션 할인').props.children, '커스텀 케이크 프로모션 할인')
  assert.throws(() => page.find(node => node.type === 'span' && node.props.children === '무료 스모어 증정'))
  await page.find(node => node.type === 'form' && node.props.className !== 'admin-filters-bar').props.onSubmit({ preventDefault() {} }); page.render()
  assert.equal(calls[1].headers['x-appwrite-user-jwt'], undefined)
  assert.deepEqual(calls[2].data, { contractVersion: 'custom-cake.v1', requestNumber: 'CUSTOM-EXAMPLE-1', customerPhone: '0412345678' })
  assert.ok(page.find(node => node.props?.role === 'alert'))
  await page.find(node => node.type === 'button' && node.props['aria-label'] === 'Refresh custom cake requests').props.onClick()
  await page.flush()
  assert.equal(calls[3].action, 'admin-list-custom-cake-requests')
  page.unmount()
})

test('dashboard loads Custom Cake schedules through the authenticated admin list and retains no customer fields in the event', async () => {
  const lookup = structuredClone(fixture.lookup)
  const now = new Date()
  lookup.pickup.pickupDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const previousAccountGet = account.get
  const previousListDocuments = databases.listDocuments
  globalThis.window = {
    setInterval,
    clearInterval,
    addEventListener() {},
    removeEventListener() {},
  }
  globalThis.document = {
    addEventListener() {},
    removeEventListener() {},
  }
  let completeList
  const listed = new Promise(resolve => { completeList = resolve })
  const calls = wire((action) => {
    if (action === 'admin-list-custom-cake-requests') {
      setImmediate(completeList)
      return { requests: [lookup] }
    }
    throw new Error(`unexpected action: ${action}`)
  })
  account.get = async () => ({ email: 'nam9295@gmail.com' })
  databases.listDocuments = async () => ({ documents: [], total: 0 })
  const navigations = []
  const page = mount(AdminDashboardPage, { navigate(pageName) { navigations.push(pageName) } })
  try {
    await page.flush()
    await page.flush()
    await listed
    page.render()

    assert.equal(calls[0].action, 'admin-list-custom-cake-requests')
    const calendar = page.find(node => typeof node.type === 'function' && node.type.name === 'AdminMonthlyCalendar')
    const [customEvent] = calendar.props.customCakeEvents
    assert.equal(customEvent.title, 'Custom Cake · Single 6in ×1')
    assert.equal(customEvent.subtitle, 'Requested')
    for (const privateValue of [lookup.customer.customerName, lookup.customer.customerPhone, lookup.customer.customerEmail, lookup.lines[0].designNote, lookup.lines[0].photoRefs[0]]) {
      assert.equal(JSON.stringify(customEvent).includes(privateValue), false)
    }
    calendar.props.onSelectCustomCake()
    assert.deepEqual(navigations, ['admin-custom-cakes'])
  } finally {
    page.unmount()
    globalThis.window = previousWindow
    globalThis.document = previousDocument
    account.get = previousAccountGet
    databases.listDocuments = previousListDocuments
  }
})

test('customer request UI offers no photo upload and directs reference images to post-receipt sharing', () => {
  const english = renderToStaticMarkup(React.createElement(CustomCakePage, props))
  const korean = renderToStaticMarkup(React.createElement(CustomCakePage, { ...props, language: 'ko' }))
  const source = readFileSync('src/pages/CustomCakePage.tsx', 'utf8')

  assert.match(english, /Reference images can be shared with Verygood after your request is received\./)
  assert.match(korean, /참고 이미지는 접수 후 베리굿과 별도로 공유해 주세요\./)
  assert.doesNotMatch(english, /type="file"|Add Photo|Reference Photos \(Optional/)
  assert.doesNotMatch(korean, /사진 추가하기|참고 사진 첨부/)
  assert.doesNotMatch(source, /\bCamera\b|handlePhotoUpload|custom-cake-upload-box/)
})

test('completion without its in-memory receipt sends the customer to lookup instead of proposing another request', () => {
  const page = mount(CustomCakeCompletePage, { ...props, createdResult: null, onGoToLookup() {} })
  const html = renderToStaticMarkup(React.createElement(CustomCakeCompletePage, { ...props, createdResult: null, onGoToLookup() {} }))
  assert.doesNotMatch(html, /AUD \$/)
  assert.match(html, /request number and mobile phone/)
  assert.equal(page.find(node => node.type === 'button' && node.props.className === 'primary-button').props.children, 'Check Request Status')
})

test('manual discount customer breakdown shows pre-discount total, negative discount and escaped reason', () => {
  const lookup = structuredClone(fixture.finalLookup)
  lookup.quote.manualDiscount = { version: 1, type: 'percentage', value: 4000, basisCents: 20300, discountCents: 8120, replacedAutomaticDiscountCents: 270, reason: '<script>Special customer</script>' }
  lookup.quote.knownTotalCents = 12180; lookup.quote.finalTotalCents = 12180
  const html = renderToStaticMarkup(React.createElement(CustomCakeLookupResult, { result: lookup }))
  assert.match(html, /Subtotal before discount/)
  assert.match(html, /A\$203\.00/)
  assert.match(html, /Special discount \(40%\)/)
  assert.match(html, /−A\$81\.20/)
  assert.match(html, /A\$121\.80/)
  assert.match(html, /&lt;script&gt;Special customer&lt;\/script&gt;/)
  assert.doesNotMatch(html, /<script>/)
})

test('admin submits integer basis points with reason and previews manual total', async () => {
  const calls = wire(action => action === 'admin-list-custom-cake-requests' ? { requests: [fixture.lookup] } : fixture.lookup)
  const admin = mount(AdminCustomCakesSection)
  await admin.flush()
  admin.find(node => node.type === 'tr' && node.props.onClick).props.onClick(); admin.render()
  admin.find(node => node.type === 'select' && node.props['aria-label'] === 'Discount mode').props.onChange({ target: { value: 'percentage' } }); admin.render()
  for (const [label, value] of [['Design extra AUD', '20'], ['Figurine extra AUD', '30'], ['Discount value', '12.5'], ['Discount reason', 'Special customer discount']]) {
    admin.find(node => node.type === 'input' && node.props['aria-label'] === label).props.onChange({ target: { value } }); admin.render()
  }
  const form = admin.find(node => node.type === 'form' && node.props.className === 'admin-quote-form')
  await form.props.onSubmit({ preventDefault() {} }); await admin.flush()
  assert.deepEqual(calls.find(call => call.action === 'admin-update-custom-cake-quote').data.manualDiscount, { type: 'percentage', value: 1250, reason: 'Special customer discount' })
  admin.unmount()
})

test('AU drawer clears the holiday closing time on a closed date and requires approval for a manual exception', async () => {
  const renewal = buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
    customerEmail: 'buyer@example.com', pickupDate: '2026-12-19', pickupTime: '21:00', privacyConsent: true,
    orderLines: [{ lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1 }],
  }, { now: new Date('2026-12-18T00:00:00Z'), reservationNumber: 'TEST' })
  for (const doc of [{ ...renewal, $id: 'regular' }, { ...manualRow(), pickupDate: '2026-12-19', pickupTime: '21:00' }]) {
    const reservation = toReservation(doc)
    const saved = []
    const page = mount(ReservationDrawer, { reservation, settings: DEFAULT_SETTINGS, onSave: async (...args) => saved.push(args) })
    const input = type => page.find(node => node.type === 'input' && node.props.type === type)
    const selector = () => page.find(node => node.type === 'select' && renderToStaticMarkup(node).includes('value=""'))
    const save = () => page.find(node => node.type === 'button' && node.props.children === '예약 수정 저장')
    const change = (node, value) => { node.props.onChange({ target: { value } }); page.render() }
    assert.match(renderToStaticMarkup(selector()), /value="21:00"/)
    assert.doesNotMatch(renderToStaticMarkup(selector()), /value="08:00"/)
    change(input('date'), '2026-12-24')
    assert.equal(selector().props.value, '')
    assert.doesNotMatch(renderToStaticMarkup(selector()), /21:00|기존 승인 시각/)
    assert.equal(save().props.disabled, true)
    await save().props.onClick()
    assert.equal(saved.length, 0)
    if (reservation.manualOrder) {
      change(selector(), 'exception')
      change(input('time'), '21:05')
      assert.equal(save().props.disabled, true)
      input('checkbox').props.onChange({ target: { checked: true } })
      page.render()
      assert.equal(save().props.disabled, false)
      change(input('time'), '21:10')
      assert.equal(input('checkbox').props.checked, false)
      assert.equal(save().props.disabled, true)
      input('checkbox').props.onChange({ target: { checked: true } })
      page.render()
      await save().props.onClick()
      assert.deepEqual(saved[0][2], { id: doc.$id, pickupDate: '2026-12-24', pickupTime: '21:10' })
      assert.deepEqual(Object.keys(saved[0][1]).sort(), ['adminMemo', 'paymentStatus', 'pickupDate', 'pickupTime', 'status'])
    } else {
      assert.doesNotMatch(renderToStaticMarkup(selector()), /exception/)
    }
    change(input('date'), '2027-01-08')
    assert.equal(selector().props.value, '')
    assert.match(renderToStaticMarkup(selector()), /value="20:00"/)
    assert.doesNotMatch(renderToStaticMarkup(selector()), /value="20:15"/)
    change(selector(), '20:00')
    assert.equal(save().props.disabled, false)
    await save().props.onClick()
    assert.equal(saved.at(-1)[1].pickupTime, '20:00')
    assert.equal(saved.at(-1)[2], undefined)
    page.unmount()
  }
})

test('PIN calendar shows an aggregate warning and clears it on a clean refresh', async () => {
  const previous = globalThis.localStorage
  globalThis.localStorage = { getItem: () => 'pin-issued-token', removeItem() {}, setItem() {} }
  try {
    let count = 2
    wire((_action, { month }) => ({ month, events: [], ...(count ? { reviewCount: count } : {}) }))
    const page = mount(ReadOnlyCalendarPage)
    await page.flush()
    const html = renderToStaticMarkup(page.render())
    assert.match(html, /2 records need admin review/)
    assert.doesNotMatch(html, /No bookings on this day|pin-issued-token/)
    count = 0
    page.find(node => node.props?.['aria-label'] === 'Refresh calendar').props.onClick()
    page.render()
    await page.flush()
    assert.doesNotMatch(renderToStaticMarkup(page.render()), /admin review/)
    page.unmount()
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous }
})

test('PIN calendar loads production detail only on selection and displays free inputs as plain text', async () => {
  const previous = globalThis.localStorage
  globalThis.localStorage = { getItem: () => 'pin-issued-token', removeItem() {}, setItem() {} }
  try {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const detail = { id: 'custom-cake:CUSTOM-EXAMPLE-1', pickupDate: date, pickupTime: '12:00', status: 'Requested', lines: [{ tier: 'single', size: '6in', quantity: 1, flavour: null, designRequest: '<script>alert(1)</script>\nBlue ribbon', figurineSource: 'customer' }], additionalRequest: '<b>Additional request</b>' }
    const calls = wire(action => action === 'calendar-events' ? { month: date.slice(0, 7), events: [{ id: detail.id, kind: 'cake', date, time: detail.pickupTime, label: 'Custom Cake · Single 6in ×1', status: 'Requested', isCancelled: false }] } : detail)
    const page = mount(ReadOnlyCalendarPage)
    await page.flush()
    assert.equal(calls.filter(c => c.action === 'calendar-production-detail').length, 0)
    await page.find(node => node.type === 'button' && node.props['aria-label'] === 'View production details for Custom Cake · Single 6in ×1').props.onClick()
    await page.flush()
    assert.deepEqual(calls.find(c => c.action === 'calendar-production-detail').data, { token: 'pin-issued-token', eventId: detail.id })
    const component = page.find(node => node.type?.name === 'CalendarProductionDetails')
    const html = renderToStaticMarkup(component)
    for (const text of ['Not specified', 'Design Request', 'Additional Request', 'Customer Provided', '&lt;script&gt;alert(1)&lt;/script&gt;', '&lt;b&gt;Additional request&lt;/b&gt;']) assert.ok(html.includes(text), text)
    assert.doesNotMatch(html, /<script>|<b>/)
    page.unmount()
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous }
})

test('a production detail response arriving after PIN logout is discarded', async () => {
  const previous = globalThis.localStorage
  globalThis.localStorage = { getItem: () => 'pin-issued-token', removeItem() {}, setItem() {} }
  try {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const result = { id: 'custom-cake:CUSTOM-EXAMPLE-1', pickupDate: date, pickupTime: '12:00', status: 'Requested', lines: [{ tier: 'single', size: '6in', quantity: 1, flavour: 'Oreo', designRequest: 'Private design', figurineSource: 'none' }], additionalRequest: 'Private request' }
    let resolveDetail
    const pending = new Promise(resolve => { resolveDetail = resolve })
    wire(action => action === 'calendar-events' ? { month: date.slice(0, 7), events: [{ id: result.id, kind: 'cake', date, time: '12:00', label: 'Custom Cake', status: 'Requested', isCancelled: false }] } : pending)
    const page = mount(ReadOnlyCalendarPage); await page.flush()
    page.find(node => node.type === 'button' && node.props['aria-label'] === 'View production details for Custom Cake').props.onClick(); await page.flush()
    page.find(node => node.type === 'button' && node.props['aria-label'] === 'Log out').props.onClick(); page.render()
    resolveDetail(result); await page.flush()
    page.find(node => node.type === 'input' && node.props.id === 'calendar-pin')
    assert.throws(() => page.find(node => node.type?.name === 'CalendarProductionDetails'), /expected rendered control/)
    page.unmount()
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous }
})
