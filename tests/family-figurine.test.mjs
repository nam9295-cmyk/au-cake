import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { config, service } from './custom-cake-persistence.test.mjs'
import { createCustomCakeRepository, encodeCustomCakeRecord } from '../appwrite-functions/reservation-api/src/custom-cake-persistence.js'
import { createCustomCakeWorkflow } from '../appwrite-functions/reservation-api/src/custom-cake-workflow.js'
import { applyCustomFamilyDiscount } from '../appwrite-functions/reservation-api/src/custom-cake-family.js'
import { buildCustomCakeEmailPayload, createCustomCakeNotificationDispatcher } from '../appwrite-functions/reservation-notification/src/custom-cake-notification.js'
import { createResendTransport } from '../appwrite-functions/shared/resend-transport.js'
import { parseCustomCakeCreateResponse, parseCustomCakeLookupResponse, parseCustomCakeMutationResponse } from '../src/lib/custom-cake-client.ts'
import { formatExtraCents, formatQuoteCents } from '../src/lib/custom-cake-ui.ts'

const mail = { from: 'Shop <shop@example.invalid>', operatorRecipients: ['ops@example.invalid'] }
async function order(sources = ['shop']) {
  const repository = createCustomCakeRepository(service(), config)
  const request = JSON.parse(readFileSync(new URL('./fixtures/custom-cake-contract/custom-v1.json', import.meta.url))).request
  Object.assign(request, { promoCode: '1SFAMILY', familyPromoVersion: 1, lines: sources.map((figurineSource, i) =>
    ({ ...request.lines[0], lineId: `cake_${i}`, figurineSource, photoRefs: [] })) })
  request.pickup.pickupDate = '2027-02-03'
  let now = new Date('2026-12-01T01:00:00Z')
  const workflow = createCustomCakeWorkflow({ repository, market: 'AU', fingerprintKey: Buffer.alloc(32, 7),
    now: () => now, assertLegacyAbsent: async () => {}, photos: { attach: async () => {} }, manualDiscountWritesEnabled: true })
  const create = () => workflow.create(request, {})
  const receipt = parseCustomCakeCreateResponse(await create())
  now = new Date('2027-02-01T01:00:00Z')
  const mutate = (action, data) => workflow.mutate(action, { contractVersion: request.contractVersion, requestNumber: receipt.requestNumber, ...data }, { adminId: 'admin-test' })
  const quote = (expectedQuoteVersion, designExtraCents, figurineExtraCents, extra = {}) => mutate('quote', { expectedQuoteVersion, designExtraCents, figurineExtraCents, explanation: 'Agreed', ...extra })
  return { receipt, repository, create, mutate, quote, snapshot: () => repository.get('snapshots', request.requestId) }
}

const amounts = q => [q.familyDiscountCents, q.knownTotalCents, q.finalTotalCents]
test('figurine: shop purchase stays payable from provisional quote through confirmation and provider payload', async () => {
  const h = await order()
  assert.deepEqual(amounts(h.receipt.quote), [1590, 14310, null])
  const pending = await h.quote(1, null, 3000)
  assert.deepEqual(amounts(parseCustomCakeLookupResponse(pending).quote), [1590, 17310, null])
  const revised = parseCustomCakeMutationResponse(await h.quote(2, 0, 3000))
  assert.deepEqual(amounts(revised.quote), [1590, 17310, 17310])
  await h.mutate('accept', { quoteVersion: 3, customerConsent: true })
  const confirmed = parseCustomCakeLookupResponse(await h.mutate('confirm', { expectedQuoteVersion: 3 }))
  const saved = await h.snapshot()
  assert.equal(saved.request.lines[0].figurineSource, 'shop')
  assert.deepEqual(saved.lookupResponse, confirmed)
  assert.equal(confirmed.acceptance.acceptedQuoteVersion, 3)
  assert.deepEqual(confirmed.quote, revised.quote)
  assert.deepEqual(saved.quoteHistory.map(e => e.quote), [pending.quote, revised.quote])
  assert.deepEqual(saved.creationResponse, h.receipt)
  assert.deepEqual(await h.create(), h.receipt) // replay the receipt, not the revised price

  const posts = [], transport = createResendTransport({ apiKey: 'offline', post: async (_, body) => { posts.push(body); return { id: 'offline' } } })
  const dispatcher = createCustomCakeNotificationDispatcher({ repository: h.repository, ...mail })
  const [{ id }] = (await h.repository.list('outbox')).filter(e => e.value.eventType === 'custom-cake.confirmed')
  assert.equal((await dispatcher.deliver(id, { transport, now: new Date('2027-02-02') })).status, 'sent')
  assert.equal(posts.length, 1)
  const lines = ['Quote version: 3', 'Figurine extra: AUD 30.00', 'Subtotal before discount: AUD 189.00', 'Family discount (10%): −AUD 15.90', 'Final quote: AUD 173.10']
  for (const line of lines) { assert.ok(posts[0].text.split('\n').includes(line)); assert.ok(posts[0].html.includes(`<p>${line}</p>`)) }
})

test('figurine: placement and design remain eligible; the quote-level purchase is excluded only once', async () => {
  for (const [sources, discount, payable] of [[['customer'], 1891, 17014], [['none'], 1891, 17014], [['customer', 'shop'], 3181, 31624]]) {
    const h = await order(sources)
    // A$0.05 design -> half a coupon cent, rounded up once.
    const updated = parseCustomCakeMutationResponse(await h.quote(1, 5, 3000))
    assert.deepEqual(amounts(updated.quote), [discount, payable, payable])
    await assert.rejects(h.quote(2, 5, 3000, { manualDiscount: { type: 'fixed', value: 100, reason: 'Other' } }), { code: 'INVALID_REQUEST' }) // Family quote edits prohibit the manualDiscount field itself.
    assert.equal((await h.snapshot()).quoteHistory.length, 1)
    assert.throws(() => applyCustomFamilyDiscount(updated.quote, updated.lines), { code: 'PROMO_CODE_INVALID' })
  }
})

test('figurine: parsed family quote renders the exact payable even at the safe cent limit', async () => {
  const h = await order()
  const { quote } = parseCustomCakeMutationResponse(await h.quote(1, 9007199254722071, 3000))
  assert.equal(quote.finalTotalCents, 8106479329267174)
  assert.equal(formatQuoteCents(quote, quote.finalTotalCents), 'AUD $81064793292671.74')
  assert.equal(formatExtraCents(quote.designExtraCents), '+AUD $90071992547220.71')
})

test('figurine: no source-free positive charge; reject internally balanced gross-basis revision at every reader', async () => {
  const h = await order(), revised = await h.quote(1, 0, 3000), saved = await h.snapshot()
  const grossQuote = { ...revised.quote, knownTotalCents: 18900, finalTotalCents: 18900 }; delete grossQuote.familyDiscountCents
  assert.throws(() => applyCustomFamilyDiscount(grossQuote))
  const bad = { ...revised.quote, familyDiscountCents: 1890, knownTotalCents: 17010, finalTotalCents: 17010 }
  assert.throws(() => parseCustomCakeLookupResponse({ ...revised, quote: bad }), /CAKE_WIRE_INVALID_RESPONSE/)
  saved.quoteHistory[0].quote = bad
  assert.throws(() => encodeCustomCakeRecord('snapshots', saved), { code: 'PERSISTENCE_INVALID_RECORD' })
  saved.lookupResponse.quote = bad
  saved.lookupResponse.lines[0].figurineSource = 'customer' // mutable projection must not override the original
  assert.throws(() => encodeCustomCakeRecord('snapshots', saved), { code: 'PERSISTENCE_INVALID_RECORD' })
  const [{ id, value: event }] = (await h.repository.list('outbox')).filter(e => e.value.eventType === 'custom-cake.quoted')
  event.snapshot.quote = bad // even a matching forged history and outbox must not authorize the wrong basis
  assert.throws(() => buildCustomCakeEmailPayload({ id, event, original: saved, ...mail }), /INVALID_CUSTOM_CAKE_EMAIL_EVENT/)
})
