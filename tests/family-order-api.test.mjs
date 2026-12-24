import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { harness } from './custom-cake-actions.test.mjs'
import { AppwriteException } from './reservation-sdk.mjs'
import { createReservationHandler } from '../appwrite-functions/reservation-api/src/main.js'
import { RENEWAL_CONTRACT, priceRenewalOrder } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { familyDiscountCents } from '../appwrite-functions/reservation-api/src/family-campaign.js'
import { buildBookingConfirmationPayload, buildBookingDeliveryPayload } from '../appwrite-functions/reservation-notification/src/main.js'
import { buildCakeReminderPayload } from '../appwrite-functions/booking-reminder/src/reminder-templates.js'
import { hashReviewCouponCode, publicCakeReservation } from '../appwrite-functions/reservation-api/src/business.js'
import { parseCustomCakeCreateResponse, parseCustomCakeLookupResponse } from '../src/lib/custom-cake-client.ts'
import { parseRenewalProjection } from '../appwrite-functions/reservation-api/src/au-renewal-reader.js'

const during = '2026-11-30T13:00:00.000Z', ended = '2027-01-31T13:00:00.000Z'
const customAction = 'create-custom-cake-request'
const admin = { 'x-appwrite-user-id': 'admin-1', 'x-appwrite-user-jwt': 'valid-admin-jwt' }
const orders = 'reservations', uses = 'family_promo_claims'
const family = { promoCode: ' 1sFaMiLy ', familyPromoVersion: 1 }
const ordinary = () => ({ ...family, almondGiftCouponVersion: 1, contractVersion: RENEWAL_CONTRACT, requestId: '22222222-2222-4222-8222-222222222222', customerName: 'Family Test', customerEmail: 'Contract@Example.Invalid', customerPhone: '0412345678', requestNote: '', privacyConsent: true, pickupDate: '2027-02-03', pickupTime: '12:00', expectedAlmondGiftBoxPriceCents: 4000,
  orderLines: [{ lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1 }, { lineId: 'addon', offerId: 'addon-cream', quantity: 1, parentLineId: 'cake' }, { lineId: 'gift', offerId: 'almond-triangle-gift-4x60g', quantity: 1 }, { lineId: 'pack', offerId: 'cupcake-half-dozen', quantity: 1, individualPackaging: true }] })
function custom() {
  const r = JSON.parse(readFileSync(new URL('./fixtures/custom-cake-contract/custom-v1.json', import.meta.url))).request
  r.lines[0].photoRefs = []; r.pickup.pickupDate = '2027-02-03'; return { ...r, ...family }
}
async function shop() {
  const h = await harness(); h.clock(during)
  Object.assign(h.env, { MARKET: 'AU', APPWRITE_CAKE_DATABASE_ID: 'verygood_cake_au', AU_RENEWAL_WRITES_ENABLED: 'true', AU_RENEWAL_PREORDERS_ENABLED: 'true' })
  const create = h.sdk.createDocument
  h.sdk.createDocument = async p => { try { return await create(p) } catch (e) { if (e.code === 409) throw new AppwriteException('duplicate', 409, 'document_already_exists'); throw e } }
  const get = h.sdk.getDocument
  h.sdk.getDocument = async p => { try { return await get(p) } catch (e) { if (e.code === 404) throw new AppwriteException('missing', 404); throw e } }
  return h
}
const count = (h, collection) => [...h.sdk.docs.keys()].filter(k => k.startsWith(collection + '/')).length
const ok = r => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.result }
process.env.MARKET = 'AU'

test('family order: renewal checkout, lookup projection and replay agree after automatic prices and packaging', async () => {
  const h = await shop(), r = ordinary(); const receipt = ok(await h.call('create-cake', r))
  assert.deepEqual([receipt.subtotalCents, receipt.discountBasisCents, receipt.discountPercent, receipt.discountCents, receipt.individualPackagingFeeCents, receipt.totalPriceCents], [15300, 11265, 10, 1162, 300, 14438]); assert.equal(receipt.reviewCouponId, undefined); assert.equal(receipt.appliedPromoCodeLast4, 'MILY')
  assert.deepEqual(parseRenewalProjection(receipt), receipt)
  const row = h.sdk.docs.get(`${orders}/${r.requestId}`).data
  const publicReceipt = parseRenewalProjection(publicCakeReservation(row))
  assert.equal(publicReceipt.totalPriceCents, receipt.totalPriceCents); assert.equal(publicReceipt.customerEmail, undefined)
  assert.throws(() => parseRenewalProjection({ ...receipt, totalPriceCents: 14439 }))
  h.clock(ended); assert.deepEqual(ok(await h.call('create-cake', { ...r, promoCode: '1SFAMILY' })), receipt)
  assert.equal((await h.call('create-cake', { ...r, customerEmail: 'other@example.invalid' })).body.code, 'REQUEST_ID_CONFLICT')
  assert.equal(count(h, orders), 1); assert.equal(count(h, uses), 0)
})

test('family order: custom price and quote revision preserve original request and net add-ons after close', async () => {
  const h = await shop(), r = custom(), receipt = ok(await h.call(customAction, r))
  assert.deepEqual(parseCustomCakeCreateResponse(receipt), receipt)
  assert.equal(receipt.quote.knownTotalCents, 14877); assert.equal(receipt.quote.familyDiscountCents, 1653); assert.equal(receipt.quote.manualDiscount, undefined)
  const args = { contractVersion: r.contractVersion, requestNumber: receipt.requestNumber, designExtraCents: 200001, figurineExtraCents: 3004, expectedQuoteVersion: 1, explanation: 'Agreed extras' }
  h.clock(ended)
  assert.equal((await h.call('admin-update-custom-cake-quote', args, admin)).body.code, 'CAPABILITY_UNAVAILABLE') // Already-open legacy admin cannot reprice a family quote.
  const updated = ok(await h.call('admin-update-custom-cake-quote', { ...args, adminQuoteView: 2 }, admin))
  assert.deepEqual(parseCustomCakeLookupResponse(updated), updated)
  assert.equal(updated.quote.finalTotalCents, 197882); assert.equal(updated.quote.familyDiscountCents, 21653); assert.equal(updated.quote.baseCents, 15900); assert.equal(updated.quote.promotionEligibilityAt, during)
  assert.deepEqual(ok(await h.call(customAction, r)), receipt)
  const snap = await h.repository.get('snapshots', r.requestId); assert.equal(snap.request.familyPromoVersion, 1); assert.deepEqual(snap.creationResponse, receipt); assert.equal(count(h, uses), 0)
})

for (const [action, make] of [['create-cake', ordinary], [customAction, custom]]) {
  test(`family order: ${action} rejects expired, unmarked, forged and stacked requests without writes`, async () => {
    for (const [changes, at] of [[{}, ended], [{}, '2026-11-30T12:59:59.999Z'], [{ familyPromoVersion: undefined }, during], [{ familyPromoVersion: '1' }, during], [{ promoCode: 'JENNIETEST7' }, during], [{ promoCode: '1SFAMILY,JENNIETEST7' }, during], [{ promoCode: '1ſFAMILY' }, during]]) {
      const h = await shop(), r = { ...make(), ...changes }; if (r.familyPromoVersion === undefined) delete r.familyPromoVersion
      h.clock(at); const result = await h.call(action, r); assert.equal(result.body.ok, false); assert.equal(h.sdk.docs.size, 0); assert.equal(h.sdk.calls.filter(([op]) => op === 'create').length, 0)
    }
  })
}

test('family order: distinct ordinary and custom requests from the same or a different email all succeed, without coupon I/O', async () => {
  const h = await shop()
  for (const [index, email] of ['contract@example.invalid', 'contract@example.invalid', 'other@example.invalid'].entries()) {
    const r = ordinary(), c = custom()
    r.requestId = r.requestId.slice(0, -1) + index; c.requestId = c.requestId.slice(0, -1) + index
    r.customerEmail = email; c.customer.customerEmail = email
    const [a,b] = await Promise.all([h.call('create-cake', r), h.call(customAction, c)])
    assert.equal(ok(a).totalPriceCents, 14438); assert.equal(ok(b).quote.knownTotalCents, 14877)
  }
  assert.equal(count(h, orders), 3); assert.equal((await h.repository.list('snapshots')).length, 3)
  assert.equal(h.sdk.calls.some(([, p]) => [uses, 'review_coupons', 'manual_coupons'].includes(p.collectionId)), false)
})

for (const [action, make] of [['create-cake', ordinary], [customAction, custom]]) {
  test(`family order: ${action} refuses a non-AU runtime before staging any data`, async () => {
    const h = await shop(); h.env.MARKET = 'KR'
    assert.equal((await h.call(action, make())).body.code, 'PROMO_CODE_INVALID')
    assert.equal(h.sdk.docs.size, 0); assert.equal(h.sdk.calls.filter(([op]) => op === 'create').length, 0)
  })
  test(`family order: ${action} rolls back a failure after staging and recovers a lost commit reply`, async () => {
    const h = await shop(), create = h.sdk.createDocument, r = make()
    h.sdk.createDocument = async args => {
      if (args.collectionId === (action === 'create-cake' ? orders : h.env.APPWRITE_CUSTOM_CAKE_OUTBOX_TABLE_ID)) throw new AppwriteException('offline', 503)
      return create(args)
    }
    assert.equal((await h.call(action, r)).body.ok, false); assert.equal(h.sdk.docs.size, 0)
    assert.equal(h.sdk.calls.some(([, p]) => p.collectionId === uses), false)
    h.sdk.createDocument = create; h.sdk.uncertain = true
    const receipt = ok(await h.call(action, r)); assert.deepEqual(ok(await h.call(action, r)), receipt); assert.equal(count(h, uses), 0)
  })
}

for (const [action, make] of [['create-cake', ordinary], [customAction, custom]]) {
  test(`family order: two concurrent deliveries of one ${action} request return one receipt`, async () => {
    const h = await shop(), r = make(), update = h.sdk.updateTransaction
    const staged = Promise.withResolvers(); let waiting = 0
    h.sdk.updateTransaction = async args => {
      if (args.commit && waiting < 2) { if (++waiting === 2) staged.resolve(); await staged.promise }
      return update(args)
    }
    const results = await Promise.all([h.call(action, r), h.call(action, r)])
    assert.deepEqual(ok(results[0]), ok(results[1])); assert.equal(waiting, 2)
    assert.equal((await h.repository.list('claims')).length, 1); assert.equal(count(h, uses), 0)
  })
}

for (const [action, make] of [['create-cake', ordinary], [customAction, custom]]) {
  test(`family order: ${action} takes submission time before service setup crosses Sydney midnight`, async () => {
    const h = await shop(); let t = new Date('2027-01-31T12:59:59.999Z')
    const handler = createReservationHandler({ env: h.env, now: () => t, smoreWritesEnabled: true, chocolateWritesEnabled: true,
      servicesForRequest: () => { t = new Date(ended); return h.services } })
    const data = make(); if (action === 'create-cake') data.expectedAlmondGiftBoxPriceCents = 5000
    const reply = await handler({ req: { headers: {}, bodyJson: { action, data } }, res: { json: (body, status) => ({ body, status }) }, log() {}, error() {} })
    assert.equal(reply.status, 200, JSON.stringify(reply.body)); assert.equal(count(h, uses), 0)
  })
}

test('family order: standalone custom pricing helpers never turn a wrong or unmarked request into a family quote', async () => {
  const { normalizeFamilyCustomRequest, buildFamilyCustomData } = await import('../appwrite-functions/reservation-api/src/custom-cake-family.js')
  const r = custom(); const unmarked = { ...r }; delete unmarked.familyPromoVersion
  for (const value of [unmarked, { ...r, promoCode: 'OTHER' }]) assert.throws(() => normalizeFamilyCustomRequest(value), { code: 'PROMO_CODE_INVALID' })
  const normalized = normalizeFamilyCustomRequest(r)
  assert.throws(() => buildFamilyCustomData(normalized, { now: new Date(ended), requestNumber: 'test' }), { code: 'PROMO_CODE_INVALID' })
  assert.throws(() => buildFamilyCustomData({ ...normalized, promoCode: '' }, { now: new Date(during), requestNumber: 'test' }), { code: 'PROMO_CODE_INVALID' })
})

test('family order: one packaged mochi qualifies without a minimum; bundle and S’more prices qualify too', async () => {
  const h = await shop(); const r = ordinary(); delete r.expectedAlmondGiftBoxPriceCents; delete r.almondGiftCouponVersion
  const mochi = { lineId: 'mochi', offerId: 'mochi', quantity: 1, mode: 'singles', individualPackaging: true,
    flavourCounts: { strawberry: 0, green_grape: 0, mango: 0, yakgwa: 0, banana: 0, butter_redbean: 0, nama_chocolate: 1 } }
  r.orderLines = [mochi]; const first = ok(await h.call('create-cake', r)); assert.equal(first.totalPriceCents, 770)
  r.requestId = '33333333-3333-4333-8333-333333333333'; r.orderLines.push({ lineId: 'bundle', offerId: 'pave-six-plus-one', quantity: 1 }, { lineId: 'smore', offerId: 'smore-6', quantity: 1 })
  const second = ok(await h.call('create-cake', r)); assert.equal(second.discountBasisCents, 9300); assert.equal(second.totalPriceCents, 8420)
})
const gift = { lineId: 'gift', offerId: 'almond-triangle-gift-4x60g', quantity: 1 }
const single = { lineId: 'single', offerId: 'almond-triangle-60g', quantity: 1 }
const saleRequest = (orderLines = [gift, single]) => ({ ...ordinary(), orderLines })
const lookup = (h, r, receipt) => h.call('lookup-cake', { reservationNumber: receipt.reservationNumber, phone: r.customerPhone })
// Synthetic rows captured from the base createCake writer (including its actual request fingerprints).
const historical = JSON.parse(readFileSync(new URL('./fixtures/family-almond-gift-before-exclusion.json', import.meta.url)))
const amounts = r => [r.subtotalCents, r.discountBasisCents, r.discountCents, r.totalPriceCents]

test('sale gift: exclude every gift unit, then round the aggregate once and allocate eligible cents only', () => {
  const cake = { lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1 }
  const cream = { lineId: 'a', offerId: 'addon-cream', parentLineId: 'cake', quantity: 1 }
  const quote = priceRenewalOrder([{ ...gift, quantity: 2 }, cake, cream, { ...cream, lineId: 'b' }], { now: new Date(during), familyDiscount: familyDiscountCents })
  assert.deepEqual(amounts(quote), [16900, 8830, 953, 15947])
  assert.deepEqual(quote.lines.map(l => l.discountCents), [0, 750, 102, 101])
})

test('sale gift: the other five almond SKUs retain their family discount, including bundles', () => {
  const offers = ['almond-chocoball-80g', 'almond-triangle-60g', 'almond-chocoball-6pack', 'almond-triangle-6pack', 'almond-chocoball-black-tub-2x80g']
  const quote = priceRenewalOrder([gift, ...offers.map(offerId => ({ lineId: offerId, offerId, quantity: 1 }))], { now: new Date(during), familyDiscount: familyDiscountCents })
  assert.deepEqual(quote.lines.map(l => l.discountCents), [0, 120, 120, 600, 600, 250])
})

for (const [collection, code, percent] of [['manual_coupons', 'JENNIETEST7', 5], ['review_coupons', 'FOXKIWITEST7', 10]]) {
  test(`sale gift: ${collection} stays active on gift-only refusal, and redeems against only the $12 triangle`, async () => {
    const h = await shop(), r = saleRequest([gift]); delete r.familyPromoVersion; delete r.almondGiftCouponVersion; r.promoCode = code
    const row = { $id: 'test', codeLast4: code.slice(-4), codeHash: hashReviewCouponCode(code, h.env.REVIEW_COUPON_HMAC_SECRET), status: 'active', scope: 'cake', rewardPercent: percent, expiresAt: ended }
    const key = `${collection}/test`; h.sdk.docs.set(key, { revision: 1, data: row })
    assert.equal((await h.call('create-cake', r)).body.code, 'PROMO_CODE_INVALID'); assert.equal(h.sdk.docs.size, 1)
    assert.deepEqual(h.sdk.docs.get(key), { revision: 1, data: row })
    r.orderLines.push(single); const receipt = parseRenewalProjection(ok(await h.call('create-cake', r)))
    const discount = percent === 5 ? 60 : 120
    assert.deepEqual(amounts(receipt), [5200, 1200, discount, 5200 - discount]); assert.equal(Object.hasOwn(receipt, 'almondGiftCouponVersion'), false)
    assert.equal(h.sdk.docs.get(key).data.redeemedReservationId, r.requestId)
    const regular = await shop(); regular.clock('2026-12-06T13:00:00.000Z')
    regular.sdk.docs.set(key, { revision: 1, data: row })
    const giftReceipt = parseRenewalProjection(ok(await regular.call('create-cake', { ...r, orderLines: [gift], expectedAlmondGiftBoxPriceCents: 5000 })))
    assert.deepEqual(amounts(giftReceipt), percent === 5 ? [5000, 5000, 250, 4750] : [5000, 5000, 500, 4500])
  })
}

const invalidStored = { code: 'INVALID_STORED_ORDER' }

test('sale gift: customer receipt, paid confirmation and reminder keep the excluded gift at $40; it is not add-on savings', async () => {
  const h = await shop(), r = saleRequest(); ok(await h.call('create-cake', r))
  const saved = h.sdk.docs.get(`${orders}/${r.requestId}`).data
  const options = { from: 'shop@example.invalid', env: { MARKET: 'AU' } }
  for (const [row, giftNet, familySaving, total] of [[saved, '40.00', '1.20', '50.80'], [historical[1], '36.00', '5.20', '46.80']]) {
    const receipt = buildBookingDeliveryPayload({ ...options, role: 'customer', reservation: row })
    const confirmation = buildBookingConfirmationPayload({ ...options, sourceType: 'cake', reservation: { ...row, status: '예약확정', paymentStatus: '입금확인' } })
    const reminder = buildCakeReminderPayload({ ...options, reservation: row })
    for (const text of [reminder.text, reminder.html]) assert.ok(text.includes(`AUD ${giftNet}`))
    for (const mail of [receipt, confirmation]) {
      assert.ok(mail.text.includes(`Family discount: 10% (-AUD ${familySaving})`)); assert.ok(mail.text.includes(`패밀리 할인: 10% (-AUD ${familySaving})`))
      for (const text of [mail.text, mail.html]) {
        assert.ok(text.includes(`AUD ${total}`)); assert.ok(text.includes(`10% (-AUD ${familySaving})`)); assert.doesNotMatch(text, /Add-on savings|추가 상품 할인/)
      }
    }
  }
})

test('sale gift: sale ends at Sydney midnight, not after it; server price and acknowledgement must agree', async () => {
  const last = '2026-12-06T12:59:59.999Z', end = '2026-12-06T13:00:00.000Z'
  const h = await shop(), r = saleRequest([gift]); h.clock(last)
  for (const marker of [true, false]) {
    if (!marker) delete r.almondGiftCouponVersion
    const denied = await h.call('create-cake', r)
    assert.equal(denied.body.code, 'PROMO_CODE_INVALID'); assert.equal(h.sdk.docs.size, 0)
  }
  const plain = { ...r }; delete plain.promoCode; delete plain.familyPromoVersion
  assert.deepEqual(amounts(ok(await h.call('create-cake', plain))), [4000, 0, 0, 4000])
  const next = await shop(); next.clock(end)
  assert.equal((await next.call('create-cake', r)).body.code, 'ALMOND_PRICE_CHANGED'); assert.equal(next.sdk.docs.size, 0)
  const regular = ok(await next.call('create-cake', { ...r, expectedAlmondGiftBoxPriceCents: 5000 }))
  assert.deepEqual(amounts(parseRenewalProjection(regular)), [5000, 5000, 500, 4500]); assert.equal(Object.hasOwn(regular, 'almondGiftCouponVersion'), false)
})

test('sale gift: a client cannot select historical pricing or pass a malformed line list to the reader-version guard', async () => {
  const h = await shop(), r = saleRequest()
  for (const patch of [{ legacyStoredFamilyGift: true }, { storedOnly: true }, { storedGiftBoxPriceCents: 5000 }, { now: ended }]) {
    assert.equal((await h.call('create-cake', { ...r, ...patch })).body.code, 'INVALID_REQUEST')
  }
  assert.equal((await h.call('create-cake', { ...r, orderLines: { some: 1 } })).body.code, 'INVALID_ORDER_LINE')
  assert.equal(h.sdk.docs.size, 0)
})

test('sale gift: stale mixed checkout cannot save a receipt its old reader would reject', async () => {
  const h = await shop(), r = saleRequest(); delete r.almondGiftCouponVersion
  for (const marker of [{}, { almondGiftCouponVersion: 0 }, { almondGiftCouponVersion: '1' }]) {
    const result = await h.call('create-cake', { ...r, ...marker })
    assert.equal(result.status, 409); assert.equal(result.body.code, 'UNSUPPORTED_CONTRACT')
    assert.equal(h.sdk.docs.size, 0); assert.equal(h.sdk.calls.filter(([op]) => ['create','update'].includes(op)).length, 0)
  }
})

test('sale gift: marked mixed receipt, guest lookup and replay validate the same saved $50.80', async () => {
  const h = await shop(), r = saleRequest(); const receipt = ok(await h.call('create-cake', r))
  assert.deepEqual(amounts(parseRenewalProjection(receipt)), [5200, 1200, 120, 5080])
  assert.deepEqual(receipt.orderLines.map(l => [l.discountPercent, l.discountCents, l.totalPriceCents]), [[0, 0, 4000], [10, 120, 1080]])
  assert.equal(receipt.almondGiftCouponVersion, 1)
  h.clock(ended)
  const found = ok(await lookup(h, r, receipt)); assert.deepEqual(amounts(parseRenewalProjection(found)), amounts(receipt)); assert.equal(found.customerEmail, undefined)
  assert.deepEqual(ok(await h.call('create-cake', r)), receipt); assert.equal(count(h, orders), 1)
  const stale = { ...r }; delete stale.almondGiftCouponVersion
  assert.equal((await h.call('create-cake', stale)).body.code, 'UNSUPPORTED_CONTRACT'); assert.equal(count(h, orders), 1)
  for (const marker of [null, '1', 0, 2]) assert.throws(() => parseRenewalProjection({ ...found, almondGiftCouponVersion: marker }), invalidStored)
  const unmarked = { ...found }; delete unmarked.almondGiftCouponVersion
  assert.throws(() => parseRenewalProjection(unmarked), invalidStored)
  assert.throws(() => parseRenewalProjection({ ...found, reviewCouponId: 'manual:test' }), invalidStored)
  assert.throws(() => parseRenewalProjection({ ...found, totalPrice: 46.80 }), invalidStored)
  // Even a fully balanced legacy price must fail under the new stored policy.
  const doc = structuredClone(historical[1]); const payload = JSON.parse(doc.orderLinesJson)
  doc.orderLinesJson = JSON.stringify({ ...payload, almondGiftCouponVersion: 1 }); assert.throws(() => publicCakeReservation(doc), invalidStored)
})

test('sale gift: historical $36 and $46.80 receipts stay exact on lookup and idempotent retry, even by a refreshed client', async () => {
  for (const [i, original] of historical.entries()) {
    const h = await shop(), r = saleRequest(i ? [gift, single] : [gift]); h.clock(ended)
    r.contractVersion = 'au-renewal.2026-11.v3'
    const key = `${orders}/${r.requestId}`; h.sdk.docs.set(key, { data: structuredClone(original), revision: 1 })
    const found = parseRenewalProjection(ok(await lookup(h, r, original)))
    assert.deepEqual(amounts(found), i ? [5200, 5200, 520, 4680] : [4000, 4000, 400, 3600])
    for (const marker of [true, false]) {
      if (!marker) delete r.almondGiftCouponVersion
      const replay = parseRenewalProjection(ok(await h.call('create-cake', r)))
      assert.deepEqual(replay.orderLines, found.orderLines); assert.deepEqual(amounts(replay), amounts(found))
    }
    assert.equal((await h.call('create-cake', { ...r, orderLines: [{ ...gift, quantity: 2 }] })).body.code, 'REQUEST_ID_CONFLICT')
    assert.deepEqual(h.sdk.docs.get(key), { data: original, revision: 1 })
    assert.equal(h.sdk.calls.some(([op]) => ['create', 'update'].includes(op)), false)
    assert.throws(() => parseRenewalProjection({ ...found, almondGiftCouponVersion: 1 }), invalidStored)
    assert.throws(() => parseRenewalProjection({ ...found, appliedPromoCodeLast4: 'XXXX' }), invalidStored)
    assert.throws(() => parseRenewalProjection({ ...found, almondGiftCouponVersion: undefined }), invalidStored)
  }
})
