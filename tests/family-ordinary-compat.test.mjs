import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { harness } from './custom-cake-actions.test.mjs'
import { AppwriteException } from './reservation-sdk.mjs'
import { createReservationHandler } from '../appwrite-functions/reservation-api/src/main.js'
import { parseCakeOrderV2LookupResponse } from '../src/lib/custom-cake-client.ts'
import { createCustomCakeNotificationDispatcher, buildCustomCakeEmailPayload } from '../appwrite-functions/reservation-notification/src/custom-cake-notification.js'

const start = '2026-11-30T13:00:00.000Z', end = '2027-01-31T13:00:00.000Z'
const create = 'create-cake-order-v2', lookup = 'get-cake-order-v2'
const family = { promoCode: '1SFAMILY', familyPromoVersion: 1 }
const mail = { from: 'Shop <shop@example.invalid>', operatorRecipients: ['operator@example.invalid'] }
const fixture = JSON.parse(readFileSync(new URL('./fixtures/custom-cake-contract/cake-order-v2.json', import.meta.url)))
const ok = r => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.result }
function order() {
  const r = structuredClone(fixture.request)
  r.pickup.pickupDate = '2027-02-03'
  const [cake, smore] = r.lines
  cake.productId = 'fresh-lemon-cupcakes-6'
  Object.assign(cake.options, { cakeSize: '15cm', chocolateIcingCount: 1, individualPackaging: true })
  smore.quantity = 1
  return r
}
async function auWireRepository() {
  const prior = process.env.VITE_MARKET
  try {
    process.env.VITE_MARKET = 'AU'
    return await import('../src/lib/custom-cake-repository.ts')
  } finally {
    if (prior === undefined) delete process.env.VITE_MARKET
    else process.env.VITE_MARKET = prior
  }
}
async function shop() {
  const h = await harness(); h.clock(start)
  Object.assign(h.env, { MARKET: 'AU', AU_RENEWAL_WRITES_ENABLED: 'true', AU_RENEWAL_PREORDERS_ENABLED: 'true', CAKE_WIRE_LEGACY_NEW_SUBMISSIONS: 'compat' })
  const get = h.sdk.getDocument
  h.sdk.getDocument = async p => { try { return await get(p) } catch (e) { if (e.code === 404) throw new AppwriteException('missing', 404, 'document_not_found'); throw e } }
  const caps = ok(await h.call('get-cake-wire-capabilities'))
  const health = ok(await h.call('renewal-health'))
  assert.deepEqual([caps.cakeOrderV2, caps.customCakeV1, caps.legacyNewSubmissions, health.enabled], [true, true, 'compat', true])
  assert.deepEqual([health.familyPromoReaderVersion, health.familyPromoWritesEnabled], [1, true])
  return h
}
const writes = h => h.sdk.calls.filter(([op]) => ['create', 'update'].includes(op)).length
const assertNoCouponIO = h => assert.ok(h.sdk.calls.every(([, p]) => !/coupon|family/i.test(p.collectionId)))

test('ordinary compat: live renewal policy closes new legacy create-cake, with and without the code', async () => {
  const h = await shop(), r = order()
  const base = { requestId: r.requestId, ...r.customer, ...r.pickup, productId: 'pave-cake', cakeSize: '6in', chocolateType: 'dark', quantity: 1, requestNote: '', privacyConsent: true, website: '' }
  for (const [extra, status, code] of [[{}, 409, 'RENEWAL_CONTRACT_REQUIRED'], [{ promoCode: family.promoCode }, 400, 'PROMO_CODE_INVALID'], [family, 409, 'UNSUPPORTED_CONTRACT']]) {
    const result = await h.call('create-cake', { ...base, ...extra })
    assert.equal(result.status, status); assert.equal(result.body.code, code)
    assert.equal(h.sdk.docs.size, 0); assert.equal(writes(h), 0)
  }
})

test('ordinary compat: under the very same policy unmarked no-code V2 still creates and looks up the old price', async () => {
  const h = await shop(), r = order(); const receipt = ok(await h.call(create, r))
  assert.deepEqual([receipt.pricing.subtotalCents, receipt.pricing.discountCents, receipt.pricing.individualPackagingFeeCents, receipt.pricing.totalCents], [4100, 135, 300, 4265])
  assert.equal(Object.hasOwn(receipt.pricing, 'familyDiscountCents'), false)
  const found = ok(await h.call(lookup, { contractVersion: r.contractVersion, reservationNumber: receipt.reservationNumber, customerPhone: r.customer.customerPhone }))
  assert.deepEqual(parseCakeOrderV2LookupResponse(found).pricing, receipt.pricing)
})

test('ordinary compat: V2 gives a guest 10% after automatic savings, not off packaging; original receipt replays after close', async () => {
  const h = await shop(), r = { ...order(), ...family }
  const receipt = ok(await h.call(create, r)), p = receipt.pricing
  assert.deepEqual([p.subtotalCents, p.familyDiscountCents, p.discountCents, p.individualPackagingFeeCents, p.totalCents], [4100, 397, 532, 300, 3868])
  assert.deepEqual(p.lines.map(l => l.discountCents), [0, 135]) // Immutable automatic line pricing; family savings at order level.
  const original = await h.repository.get('snapshots', r.requestId)
  assert.equal(original.request.familyPromoVersion, 1); assert.equal(original.request.promoCode, ''); assert.equal(original.couponAudit, undefined)
  const second = ok(await h.call(create, { ...r, requestId: '22222222-2222-4222-8222-222222222222' }))
  assert.deepEqual(second.pricing, p); assert.notEqual(second.reservationNumber, receipt.reservationNumber)
  const n = writes(h); h.clock(end)
  assert.deepEqual(ok(await h.call(create, { ...r, promoCode: ' 1sFaMiLy ' })), receipt)
  assert.equal((await h.call(create, order())).body.code, 'REQUEST_ID_CONFLICT')
  assert.equal(writes(h), n)
  for (const kind of ['claims', 'snapshots', 'outbox']) assert.equal((await h.repository.list(kind)).length, 2)
  assertNoCouponIO(h)
})

test('ordinary compat: actual V2 checkout serializes the marker and reads both responses from the dispatcher', async () => {
  const { createCakeWireRepository, createAppwriteCakeWireTransport } = await auWireRepository()
  const h = await shop(), wire = []
  const client = createCakeWireRepository(createAppwriteCakeWireTransport({ functionId: 'offline', functions: { createExecution: async ({ body }) => {
    const request = JSON.parse(body); wire.push(request)
    const r = await h.call(request.action, request.data, {}, body)
    return { responseStatusCode: r.status, responseBody: JSON.stringify(r.body) }
  } } }))
  const r = order(); const receipt = await client.createCakeOrderV2({ ...r, promoCode: '  1sFamily ' })
  assert.deepEqual(wire[0], { action: create, data: { ...r, ...family } })
  const params = { contractVersion: r.contractVersion, reservationNumber: receipt.reservationNumber, customerPhone: r.customer.customerPhone }
  const found = await client.getCakeOrderV2(params)
  assert.deepEqual(found.pricing, receipt.pricing); assert.equal(found.pricing.totalCents, 3868)
  assert.deepEqual(wire[1], { action: lookup, data: params })
  for (const patch of [{ totalCents: 3869 }, { familyDiscountCents: 396 }, { familyDiscountCents: undefined }]) {
    assert.throws(() => parseCakeOrderV2LookupResponse({ ...found, pricing: { ...found.pricing, ...patch } }))
  }
})

test('ordinary compat: submission instant precedes readiness crossing the Sydney closing midnight', async () => {
  const h = await shop(); let time = new Date('2027-01-31T12:59:59.999Z')
  const handler = createReservationHandler({ env: h.env, now: () => time, servicesForRequest: () => { time = new Date(end); return h.services } })
  const req = { headers: {}, bodyJson: { action: create, data: { ...order(), ...family } } }
  const r = await handler({ req, res: { json: (body, status) => ({ body, status }) }, log() {}, error() {} })
  assert.equal(ok(r).pricing.pricedAt, '2027-01-31T12:59:59.999Z')
})

test('ordinary compat: out-of-window, non-AU, unmarked, stacked and forged V2 requests cannot write', async () => {
  for (const [extra, at, market] of [[family, end], [family, '2026-11-30T12:59:59.999Z'], [family, start, 'KR'], [{ promoCode: family.promoCode }], [{ ...family, familyPromoVersion: '1' }], [{ ...family, promoCode: 'JENNIETEST7' }], [{ ...family, promoCode: '1SFAMILY,JENNIETEST7' }], [{ ...family, promoCode: '1ſFAMILY' }], [{ ...family, familyDiscountCents: 1 }]]) {
    const h = await shop(); h.clock(at ?? start); h.env.MARKET = market ?? 'AU'
    const result = await h.call(create, { ...order(), ...extra })
    assert.equal(result.status, 400); assert.equal(result.body.code, 'familyDiscountCents' in extra ? 'INVALID_REQUEST' : 'PROMO_CODE_INVALID')
    assert.equal(writes(h), 0); assert.equal(h.sdk.docs.size, 0); assertNoCouponIO(h)
  }
})

test('ordinary compat: the V2 capability gate still blocks new submissions with and without family', async () => {
  const h = await shop(); h.env.CUSTOM_CAKE_RECOVERY_ENABLED = 'false'
  assert.equal(ok(await h.call('get-cake-wire-capabilities')).cakeOrderV2, false)
  for (const promo of [{}, family]) {
    const result = await h.call(create, { ...order(), ...promo })
    assert.equal(result.status, 503); assert.equal(result.body.code, 'CAPABILITY_UNAVAILABLE')
  }
  assert.equal(writes(h), 0); assert.equal(h.sdk.docs.size, 0)
})

test('ordinary compat: a V2 cake-only order keeps its old price when V2 capability is not advertised', async () => {
  const h = await harness({ smoreWritesEnabled: false }); h.clock(start)
  Object.assign(h.env, { MARKET: 'AU', AU_RENEWAL_WRITES_ENABLED: 'true' })
  assert.equal(ok(await h.call('get-cake-wire-capabilities')).cakeOrderV2, false)
  const r = order(); r.lines = [r.lines[0]]
  assert.equal(ok(await h.call(create, r)).pricing.totalCents, 3950)
  const n = writes(h), result = await h.call(create, { ...r, ...family, requestId: '22222222-2222-4222-8222-222222222222' })
  assert.equal(result.body.code, 'CAPABILITY_UNAVAILABLE'); assert.equal(writes(h), n)
})

test('ordinary compat: simultaneous guest V2 retries and lost commit reply leave one receipt and event', async () => {
  const h = await shop(), r = { ...order(), ...family }, commit = h.sdk.updateTransaction
  const barrier = Promise.withResolvers(); let staged = 0
  h.sdk.updateTransaction = async args => {
    if (args.commit && staged < 2) { if (++staged === 2) barrier.resolve(); await barrier.promise }
    return commit(args)
  }
  h.sdk.uncertain = true
  const [a, b] = await Promise.all([h.call(create, r), h.call(create, r)])
  assert.deepEqual(ok(a), ok(b)); assert.equal(staged, 2)
  for (const kind of ['claims', 'snapshots', 'outbox', 'commits']) assert.equal((await h.repository.list(kind)).length, 1)
  assertNoCouponIO(h)
})

test('ordinary compat: genuine saved V2 outbox renders both roles, binds the price to the receipt, and sends each once offline', async () => {
  const h = await shop(), r = { ...order(), ...family }; ok(await h.call(create, r))
  const [{ id, value: event }] = await h.repository.list('outbox'), original = await h.repository.get('snapshots', r.requestId)
  const dispatch = createCustomCakeNotificationDispatcher({ repository: h.repository, ...mail }), sent = []
  const options = { now: new Date(end), transport: { send: async payload => { sent.push(payload); return { kind: 'accepted', providerMessageId: `fixture-${sent.length}` } } } }
  assert.equal((await dispatch.deliver(id, options)).status, 'sent')
  const n = writes(h); assert.equal((await dispatch.deliver(id, options)).status, 'already_sent'); assert.equal(writes(h), n)
  assert.deepEqual(sent.map(x => x.occurrence), ['customer', 'operator'])
  for (const message of sent) for (const content of [message.text, message.html]) {
    for (const label of ['Family discount (10%): −AUD 3.97', 'Total: AUD 38.68']) assert.ok(content.includes(label), label)
    assert.doesNotMatch(content, /1sfamily/i)
  }
  const wrong = structuredClone(event); wrong.snapshot.customer.customerEmail = 'wrong@example.invalid'
  assert.throws(() => buildCustomCakeEmailPayload({ id, event: wrong, original, ...mail }), /INVALID_CUSTOM_CAKE_EMAIL_EVENT/)
})
