import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { service, config } from './custom-cake-persistence.test.mjs'
import { createCustomCakeRepository, customCakeDocumentId } from '../appwrite-functions/reservation-api/src/custom-cake-persistence.js'
import { createCustomCakeWorkflow, persistCakeEvent } from '../appwrite-functions/reservation-api/src/custom-cake-workflow.js'
import { buildCakeOrderV2Data } from '../appwrite-functions/reservation-api/src/cake-order-data.js'
import { buildCustomCakeEmailPayload, createCustomCakeNotificationDispatcher } from '../appwrite-functions/reservation-notification/src/custom-cake-notification.js'
import { createResendTransport } from '../appwrite-functions/shared/resend-transport.js'
import { resendIdempotencyKeyForEvent } from '../appwrite-functions/shared/email-delivery.js'
import { customerEmailContactHtml, customerEmailContactText } from '../appwrite-functions/shared/customer-email-contact.js'

const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/custom-cake-contract/${name}.json`, import.meta.url)))
const opens = '2026-11-30T13:00:00.000Z', closes = '2027-01-31T13:00:00.000Z'
const mail = { from: 'Shop <shop@example.invalid>', replyTo: 'shop@example.invalid', operatorRecipients: ['ops@example.invalid'] }
const invalid = /INVALID_CUSTOM_CAKE_EMAIL_EVENT/
const eventId = (requestId, type, version) => customCakeDocumentId('custom-cake-event-v1', `${requestId}/custom-cake.${type}/${version}`)

async function lifecycle({ family = true, submitted = opens, firstDesign = 200001 } = {}) {
  const repository = createCustomCakeRepository(service(), config)
  let at = new Date(submitted)
  const workflow = createCustomCakeWorkflow({ repository, now: () => at, market: 'AU', fingerprintKey: Buffer.alloc(32, 7),
    assertLegacyAbsent: async () => {}, photos: { attach: async () => {} }, smoreWritesEnabled: true, manualDiscountWritesEnabled: true })
  const request = fixture('custom-v1').request
  request.pickup.pickupDate = '2027-02-03'
  if (family) Object.assign(request, { familyPromoVersion: 1, promoCode: '1sFamily' })
  const created = await workflow.create(request, {})
  const ref = { contractVersion: request.contractVersion, requestNumber: created.requestNumber }
  at = new Date(closes) // Neither a re-quote nor its delivery re-evaluates today's eligibility.
  const update = (expectedQuoteVersion, designExtraCents, figurineExtraCents, explanation) => workflow.mutate('quote', {
    ...ref, expectedQuoteVersion, designExtraCents, figurineExtraCents, explanation,
    ...(family ? {} : { manualDiscount: { type: 'fixed', value: 1234, reason: 'Agreed price' } }),
  }, { adminId: 'tester' })
  await update(1, firstDesign, 3004, 'Design & figure')
  await update(2, 1099, 206, 'Updated extras')
  await workflow.mutate('accept', { ...ref, quoteVersion: 3, customerConsent: true }, { adminId: 'tester' })
  await workflow.mutate('confirm', { ...ref, expectedQuoteVersion: 3 }, { adminId: 'tester' })
  const original = await repository.get('snapshots', request.requestId)
  const id = (type, version) => eventId(request.requestId, type, version)
  return { repository, original, id, created }
}

// The real transport serializes its provider body and headers; post only records them in memory.
function capture() {
  const posts = []
  const transport = createResendTransport({ apiKey: 'offline-placeholder', post: async (_url, body, headers) => {
    posts.push({ body, key: headers['Idempotency-Key'] }); return { id: `fixture-${posts.length}` }
  } })
  return { posts, transport, now: new Date(closes) }
}

function expectedBody(original, type, version, operator) {
  const { request, creationResponse } = original
  const title = { received: 'Request received', quoted: `Custom Cake quote ${version}`, confirmed: 'Custom Cake confirmed' }[type]
  const amounts = {
    1: ['Not agreed', 'Not agreed', '165.30', '16.53', '148.77'],
    2: ['AUD 2000.01', 'AUD 30.04', '2195.35', '216.53', '1978.82'],
    3: ['AUD 10.99', 'AUD 2.06', '178.35', '17.63', '160.72'],
  }
  const [design, figurine, subtotal, discount, total] = amounts[version]
  const c = request.customer, p = request.pickup
  const details = [title, `Reference: ${creationResponse.requestNumber}`, `Customer: ${c.customerName}`, `Pickup: ${p.pickupDate} ${p.pickupTime} (Sydney)`]
  const map = 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064'
  details.push('Pickup location: 14/108 Reserve Road, Artarmon NSW 2064')
  if (operator) details.push(`Contact phone: ${c.customerPhone}`, `Contact email: ${c.customerEmail}`,
    'Custom Cake cake_A: single 6in × 1; design: Blue flowers; figurine: shop', 'Paid S’more smore_A: × 2; add-on to cake_A; AUD 6.30', 'Gift S’more: × 0')
  details.push(`Quote version: ${version}`, 'Base: AUD 159.00', `Design extra: ${design}`, `Figurine extra: ${figurine}`, 'Paid S’more: 2 — AUD 6.30', 'Gift S’more: 0',
    `Subtotal before discount: AUD ${subtotal}`, `Family discount (10%): −AUD ${discount}`, `${version === 1 ? 'Known amount (extras not yet agreed)' : 'Final quote'}: AUD ${total}`)
  if (type === 'quoted') details.push(`Quote explanation: ${version === 2 ? 'Design & figure' : 'Updated extras'}`)
  if (type !== 'confirmed') details.push('This request is not a confirmed booking. Receipt or a quote does not guarantee production or pickup, and does not authorize payment.')
  return { from: mail.from, to: operator ? mail.operatorRecipients : [c.customerEmail], reply_to: mail.replyTo,
    subject: `[Very Good Chocolate] ${title} · ${creationResponse.requestNumber}`, text: [...details, map, ...(operator ? [] : [customerEmailContactText('en')])].join('\n'),
    html: `<div>${details.map(l => `<p>${l.replaceAll('&', '&amp;')}</p>`).join('')}<p><a href="${map.replace('&', '&amp;')}">Open in Google Maps</a></p>${operator ? '' : customerEmailContactHtml('en')}</div>` }
}

for (const [type, version] of [['received', 1], ['quoted', 2], ['confirmed', 3]]) {
  test(`family email: exact ${type} provider payload from the original request and event revision`, async () => {
    const { repository, id, original } = await lifecycle()
    const dispatch = createCustomCakeNotificationDispatcher({ repository, ...mail }), offline = capture()
    const event = id(type, version), roles = type === 'received' ? ['customer', 'operator'] : ['customer']
    assert.equal((await dispatch.deliver(event, offline)).status, 'sent')
    assert.equal((await dispatch.deliver(event, offline)).status, 'already_sent')
    assert.deepEqual(offline.posts, roles.map(role => ({ body: expectedBody(original, type, version, role === 'operator'),
      key: resendIdempotencyKeyForEvent(`custom-cake.${type}:${event}:${role}`) })))
    assert.deepEqual(await repository.get('snapshots', original.request.requestId), original)
  })
}

// Store the altered event separately from the source of truth, as the dispatcher sees it.
// A matched pair of incorrect outbox prices/lines must not reserve a delivery.
async function assertRejected(id, event, original) {
  const repository = createCustomCakeRepository(service(), config)
  await repository.atomic('seed', async tx => {
    if (original) await tx.create('snapshots', event.requestId, original)
    await tx.create('outbox', id, event)
    return null
  })
  const offline = capture(), dispatch = createCustomCakeNotificationDispatcher({ repository, ...mail })
  await assert.rejects(dispatch.deliver(id, { ...offline, role: 'customer' }), invalid)
  assert.equal(offline.posts.length, 0)
  assert.deepEqual(await repository.get('outbox', id), event)
}

test('family email: outbox alone is not authority, even with the right arithmetic', async () => {
  const h = await lifecycle(), id = h.id('received', 1), event = await h.repository.get('outbox', id)
  assert.throws(() => buildCustomCakeEmailPayload({ id, event, ...mail }), invalid)
  await assertRejected(id, event, null)
})

test('family email: invalid cents and stacked discounts never reach the provider boundary', async () => {
  const h = await lifecycle(), id = h.id('quoted', 2), good = await h.repository.get('outbox', id)
  for (const amount of [-1, -0, 21954, 21652, 21653.1, '21653', null, Number.MAX_SAFE_INTEGER + 1]) {
    const event = structuredClone(good), q = event.snapshot.quote
    q.familyDiscountCents = amount
    q.finalTotalCents = q.knownTotalCents = 219535 - amount
    assert.throws(() => buildCustomCakeEmailPayload({ id, event, original: h.original, ...mail }), invalid)
  }
  for (const changes of [{ manualDiscount: null }, { cakeDiscountCents: 1 }, { reviewCouponId: 'another-coupon' }]) {
    const event = structuredClone(good)
    Object.assign(event.snapshot.quote, changes)
    await assertRejected(id, event, h.original)
  }
})

test('family email: the stored submission must be eligible even when the event and receipt agree', async () => {
  const h = await lifecycle(), id = h.id('received', 1)
  for (const at of ['2026-11-30T12:59:59.999Z', closes]) {
    const event = await h.repository.get('outbox', id), original = structuredClone(h.original)
    event.occurredAt = event.snapshot.quote.promotionEligibilityAt = at
    for (const q of [original.creationResponse.quote, original.lookupResponse.quote, ...original.quoteHistory.map(e => e.quote)]) q.promotionEligibilityAt = at
    await assertRejected(id, event, original)
  }
})

test('family email: a family quote requires original intent and cannot be stripped from an eligible request', async () => {
  const h = await lifecycle(), id = h.id('received', 1), event = await h.repository.get('outbox', id)
  const ordinary = (await lifecycle({ family: false })).original
  ordinary.creationResponse.requestNumber = ordinary.lookupResponse.requestNumber = event.requestNumber
  await assertRejected(id, event, ordinary)
  event.snapshot.quote.knownTotalCents += event.snapshot.quote.familyDiscountCents
  delete event.snapshot.quote.familyDiscountCents
  await assertRejected(id, event, h.original)
})

test('family email: matching outbox lines and prices cannot replace the original request or quote revision', async () => {
  const h = await lifecycle(), id = h.id('quoted', 2), good = await h.repository.get('outbox', id)
  for (const change of [
    e => { e.snapshot.lines[1].lineId = e.snapshot.paidSmoreLines[0].lineId = 'other' },
    e => { e.snapshot.lines[0].quantity = 2 },
    e => { e.snapshot.paidSmoreLines[0].totalCents++ },
    e => { e.snapshot.customer.customerEmail = 'other@example.invalid' },
    e => { e.snapshot.quote = { ...h.original.lookupResponse.quote, quoteVersion: 2 } },
    e => { e.explanation = 'Different agreement' },
    e => { e.snapshot.quote.promotionEligibilityAt = '2026-12-01T13:00:00.000Z' },
  ]) {
    const event = structuredClone(good); change(event)
    await assertRejected(id, event, h.original)
  }
  const confirmed = h.id('confirmed', 3), event = await h.repository.get('outbox', confirmed)
  event.snapshot.acceptance.acceptedAt = opens
  await assertRejected(confirmed, event, h.original)
})

test('family email: last eligible submission retains every cent on a large later quote', async () => {
  const h = await lifecycle({ submitted: '2027-01-31T12:59:59.999Z', firstDesign: 9007199254724369 - 3004 })
  const offline = capture(), dispatch = createCustomCakeNotificationDispatcher({ repository: h.repository, ...mail })
  assert.equal((await dispatch.deliver(h.id('quoted', 2), offline)).status, 'sent')
  for (const part of ['text', 'html']) {
    const content = offline.posts[0].body[part]
    assert.ok(content.includes('Subtotal before discount: AUD 90071992547408.99'))
    assert.ok(content.includes('Family discount (10%): −AUD 9007199254737.90'))
    assert.ok(content.includes('Final quote: AUD 81064793292671.09'))
  }
})

test('family email: archived manual quote keeps the original replacement discount and reason', async () => {
  const h = await lifecycle({ family: false, submitted: '2026-10-01T00:00:00.000Z' })
  const offline = capture(), dispatch = createCustomCakeNotificationDispatcher({ repository: h.repository, ...mail })
  assert.equal((await dispatch.deliver(h.id('quoted', 2), offline)).status, 'sent')
  for (const part of ['text', 'html']) {
    const content = offline.posts[0].body[part]
    for (const line of ['Paid S’more: 2 — AUD 9.00', 'Subtotal before discount: AUD 2198.05', 'Special discount: −AUD 12.34', 'Discount reason: Agreed price', 'Final quote: AUD 2185.71']) assert.ok(content.includes(line))
    assert.doesNotMatch(content, /family discount|review coupon/i)
  }
})

test('family email: archived v2 review receipt retains the paid packaging fee and is not relabelled', async () => {
  const repository = createCustomCakeRepository(service(), config), request = fixture('cake-order-v2').request
  const line = request.lines[0]
  request.lines = [{ ...line, productId: 'fresh-lemon-cupcakes-6', options: { ...line.options, cakeSize: '15cm', chocolateIcingCount: 1, individualPackaging: true } }]
  const now = new Date('2026-10-01T00:00:00.000Z')
  const original = buildCakeOrderV2Data(request, { now, reservationNumber: 'ARCHIVED-REVIEW', reviewCoupon: { id: 'review', codeLast4: 'ABCD', rewardPercent: 5 } })
  const p = original.creationResponse.pricing
  assert.deepEqual([p.subtotalCents, p.discountCents, p.individualPackagingFeeCents, p.totalCents], [3650, 183, 300, 3767])
  await repository.atomic('archive-review', async tx => { await persistCakeEvent(tx, original, 'cake-order-v2.received', now.toISOString()); return null })
  const [{ id }] = await repository.list('outbox'), offline = capture(), dispatch = createCustomCakeNotificationDispatcher({ repository, ...mail })
  assert.equal((await dispatch.deliver(id, offline)).status, 'sent')
  assert.equal((await dispatch.deliver(id, offline)).status, 'already_sent')
  assert.equal(offline.posts.length, 2)
  for (const { body } of offline.posts) for (const part of ['text', 'html']) {
    assert.ok(body[part].includes('Total: AUD 37.67'))
    assert.doesNotMatch(body[part], /family discount|special discount/i)
  }
  assert.match(offline.posts[1].body.text, /Individual packaging=yes/)
})
