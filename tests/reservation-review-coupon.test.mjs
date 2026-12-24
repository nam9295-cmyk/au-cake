import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { test } from 'node:test'
import * as assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { AppwriteException, Query } from './reservation-sdk.mjs'
import {
  ReservationApiError,
  buildCakeReservation,
  buildClassReservation as productionBuildClassReservation,
  isSpringClassBookingDateAllowed,
  SPRING_CLASS_CAMPAIGN_2026,
  hashReviewCouponCode,
  normalizeReviewCouponCode,
  publicCakeReservation,
  validateReviewCoupon,
} from '../appwrite-functions/reservation-api/src/business.js'
import reservationHandler, {
  createCake,
  cakeReservationResponse,
  checkReservationReadiness,
  publicReservationErrorCode,
  reservationFailureResponse,
  resolveReservationConfig,
  safeReservationLogAction,
} from '../appwrite-functions/reservation-api/src/main.js'
const now = new Date('2026-07-10T00:00:00.000Z')
// Isolate existing Class promo-field rejection from the production campaign closure.
const bookingDateAllowed = (value, at) => isSpringClassBookingDateAllowed(value, at, { ...SPRING_CLASS_CAMPAIGN_2026, enabled: true })
const buildClassReservation = (input, options) => productionBuildClassReservation(input, { ...options, bookingDateAllowed })
const requestId = 'f65f7e08-20f7-4b4a-b12a-6b42c043b268'
const rawCode = 'FOXKIWI7Q2MK'
const manualCode = 'JENNIETEST7'
const TEST_SECRET = 'A'.repeat(43)
const TEST_SECRET_BYTES = Buffer.from(TEST_SECRET, 'base64url')
const codeHash = hashReviewCouponCode(rawCode, TEST_SECRET_BYTES)
const manualCodeHash = createHmac('sha256', TEST_SECRET_BYTES).update(manualCode, 'utf8').digest('hex')

test('request cap measures UTF-8 bytes before configuration or database access', async () => {
  let response
  await reservationHandler({
    req: {
      bodyText: JSON.stringify({ action: 'health', padding: '🍰'.repeat(5_000) }),
      bodyJson: { action: 'health' },
      headers: {},
    },
    res: { json(body, status) { response = { body, status } } },
    log() {},
    error() {},
  })
  assert.deepEqual(response, { body: { ok: false, code: 'REQUEST_TOO_LARGE' }, status: 413 })
})

test('multi-line cake creation requires a valid request ID before database access', async () => {
  const calls = []
  const databases = new Proxy({}, {
    get(_target, property) {
      return async () => { calls.push(property); throw new Error('database must not be reached') }
    },
  })
  const input = {
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: cakeInput.requestNote,
    promoCode: '',
    privacyConsent: true,
    orderLines: [{
      productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'milk', poundAddon: 'none', quantity: 1,
    }],
  }
  await assert.rejects(() => createCake(databases, input, { now, runtimeConfig }), assertApiCode('INVALID_REQUEST_ID'))
  assert.deepEqual(calls, [])
})

test('cake create response omits internal ids and exposes only authoritative promotion kind', () => {
  const base = {
    $id: 'internal-reservation-id', reservationNumber: 'VG-C-AU-1', customerName: 'Customer', customerPhone: '0412345678', customerEmail: 'customer@example.com',
    productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'dark', poundAddon: 'none', quantity: 1,
    pickupDate: '2099-07-11', pickupTime: '10:00', cacaoPercent: '기본', requestNote: '', status: '예약신청',
    paymentStatus: '입금대기', totalPriceCents: 7125, subtotalCents: 7500, discountPercent: 5, discountCents: 375,
    appliedPromoCodeLast4: 'Q2MK', reviewCouponId: 'internal-coupon-id', adminMemo: '', createdAt: now.toISOString(), updatedAt: now.toISOString(),
    rawCouponCode: manualCode,
  }
  const response = cakeReservationResponse(base)
  assert.equal(response.promotionKind, 'review-reward')
  assert.equal('id' in response, false)
  assert.equal('reviewCouponId' in response, false)
  assert.equal(JSON.stringify(response).includes('internal-'), false)
  assert.equal(JSON.stringify(response).includes(manualCode), false)
  assert.equal(cakeReservationResponse({ ...base, reviewCouponId: 'manual:private-coupon-id' }).promotionKind, 'manual-coupon')
  assert.equal(cakeReservationResponse({ ...base, reviewCouponId: undefined, discountPercent: 10, discountCents: 750, totalPriceCents: 6750 }).promotionKind, 'static')
  assert.equal(cakeReservationResponse({ ...base, reviewCouponId: undefined, appliedPromoCodeLast4: undefined, discountPercent: 0, discountCents: 0, totalPriceCents: 7500 }).promotionKind, 'none')
})

test('cake create response retains customerEmail while public lookup omits it', () => {
  const document = {
    reservationNumber: 'VG-C-AU-EMAIL', customerName: 'Customer', customerPhone: '0412345678', customerEmail: 'customer@example.com',
    productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'dark', poundAddon: 'none', quantity: 1,
    pickupDate: '2099-07-11', pickupTime: '10:00', cacaoPercent: '기본', requestNote: '', status: '예약신청', paymentStatus: '입금대기',
    totalPrice: 75, totalPriceCents: 7500, subtotalCents: 7500, discountPercent: 0, discountCents: 0, adminMemo: '',
    createdAt: now.toISOString(), updatedAt: now.toISOString(),
  }
  assert.equal(cakeReservationResponse(document).customerEmail, 'customer@example.com')
  assert.equal('customerEmail' in publicCakeReservation(document), false)
})
test('multi-line create responses expose only authoritative stored line pricing and aggregates', () => {
  const document = buildCakeReservation({
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: cakeInput.requestNote,
    promoCode: '',
    privacyConsent: true,
    orderLines: [
      { productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'milk', poundAddon: 'none', quantity: 2 },
      { productId: 'brownie-cheesecake', brownieCreamOption: 'none', quantity: 1 },
    ],
  }, { now, reservationNumber: 'VG-C-AU-MULTI' })
  const response = cakeReservationResponse({ $id: 'private', ...document, requestFingerprint: 'f'.repeat(64) })
  assert.equal(response.orderLineCount, 2)
  assert.equal(response.orderItemCount, 3)
  assert.equal(response.discountBasisCents, 0)
  assert.deepEqual(response.orderLines.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
    unitPriceCents: line.unitPriceCents,
    subtotalCents: line.subtotalCents,
    totalPriceCents: line.totalPriceCents,
  })), [
    { productId: 'pave-cake', quantity: 2, unitPriceCents: 7900, subtotalCents: 15800, totalPriceCents: 15800 },
    { productId: 'brownie-cheesecake', quantity: 1, unitPriceCents: 8500, subtotalCents: 8500, totalPriceCents: 8500 },
  ])
  assert.equal('requestFingerprint' in response, false)
  assert.equal(JSON.stringify(response).includes('private'), false)
})

test('create response rejects any present malformed or inconsistent stored order JSON', () => {
  const document = buildCakeReservation({
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: '',
    promoCode: '',
    privacyConsent: true,
    orderLines: [
      { productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'milk', poundAddon: 'none', quantity: 1 },
      { productId: 'brownie-cheesecake', brownieCreamOption: 'none', quantity: 1 },
    ],
  }, { now, reservationNumber: 'VG-C-AU-CORRUPT' })
  for (const corrupted of [
    { ...document, orderLineCount: 1 },
    { ...document, orderLineCount: 1, orderLinesJson: '{malformed' },
  ]) {
    assert.throws(
      () => cakeReservationResponse(corrupted),
      (error) => error instanceof ReservationApiError && error.code === 'INVALID_STORED_ORDER' && error.status === 500,
    )
  }
})

const runtimeConfig = {
  cakeDatabaseId: 'verygood_cake_au',
  kidsDatabaseId: 'verygood_cake_au',
  cakeReservationsId: 'reservations',
  settingsId: 'settings',
  classReservationsId: 'class_reservations',
  classBookedDatesId: 'class_booked_dates',
  cakePickupOpeningsId: 'cake_pickup_openings',
  reviewCouponsId: 'review_coupons',
  manualCouponsId: 'manual_coupons',
  reviewCouponHmacSecret: TEST_SECRET_BYTES,
}

const cakeInput = {
  requestId,
  customerName: 'Jenny Cake',
  customerPhone: '+61 412 345 678',
  customerEmail: ' Jenny.Cake@Example.COM ',
  productId: 'pave-cake',
  cakeSize: '15cm',
  chocolateType: 'milk',
  poundAddon: 'none',
  quantity: 1,
  pickupDate: '2099-07-11',
  pickupTime: '10:00',
  requestNote: 'Happy birthday',
  promoCode: rawCode,
  privacyConsent: true,
}

const classInput = {
  classType: 'school-holiday-private-cake-class',
  classDate: '2026-10-03',
  classTime: '13:00',
  bookingType: 'year-1-2',
  parentName: 'Jenny Parent',
  parentPhone: '0412 345 678',
  parentEmail: 'jenny@example.com',
  childName: 'Mina',
  childAge: 8,
  schoolYear: 'Year 2',
  allergyNote: 'None',
  emergencyContact: 'John 0400 000 000',
  pickupPerson: 'Jenny Parent',
  parentConsent: true,
  cancellationAgreement: true,
  privacyConsent: true,
  photoConsent: false,
}

function coupon(overrides = {}) {
  return {
    $id: 'coupon-1',
    codeHash,
    codeLast4: 'Q2MK',
    rewardPercent: 5,
    scope: 'cake',
    status: 'active',
    expiresAt: '2099-09-01T00:00:00.000Z',
    codeCiphertext: 'encryptedCouponBytes',
    codeIv: 'AQIDBAUGBwgJCgsM',
    codeAuthTag: 'AQIDBAUGBwgJCgsMDQ4PEA',
    codeEncryptionVersion: 1,
    ...overrides,
  }
}

function manualCoupon(overrides = {}) {
  return {
    $id: 'coupon-1',
    codeHash: manualCodeHash,
    codeLast4: 'EST7',
    rewardPercent: 5,
    scope: 'cake',
    status: 'active',
    expiresAt: '2099-09-01T00:00:00.000Z',
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  }
}

function recoveryEnvelope(value) {
  return {
    codeCiphertext: value.codeCiphertext,
    codeIv: value.codeIv,
    codeAuthTag: value.codeAuthTag,
    codeEncryptionVersion: value.codeEncryptionVersion,
  }
}

function assertApiCode(code) {
  return (error) => error instanceof ReservationApiError && error.code === code
}

function createDatabaseDouble({ couponDocument = coupon(), failAt, commitApplies = false } = {}) {
  const calls = []
  const documents = new Map()
  let storedCoupon = { ...couponDocument }
  const db = {
    calls,
    documents,
    get coupon() { return storedCoupon },
    async getDocument(args) {
      calls.push(['getDocument', args])
      if (args.collectionId === 'reservations') {
        const document = documents.get(args.documentId)
        if (!document) throw new AppwriteException('Not found', 404, 'document_not_found')
        return document
      }
      if (args.collectionId === 'review_coupons' || args.collectionId === 'manual_coupons') {
        if (!storedCoupon || storedCoupon.$id !== args.documentId) throw new AppwriteException('Not found', 404, 'document_not_found')
        return storedCoupon
      }
      throw new AppwriteException('Not found', 404, 'document_not_found')
    },
    async listDocuments(args) {
      calls.push(['listDocuments', args])
      if (args.collectionId === 'review_coupons' || args.collectionId === 'manual_coupons') return { documents: storedCoupon ? [storedCoupon] : [] }
      return { documents: [] }
    },
    async createTransaction() {
      calls.push(['createTransaction'])
      return { $id: 'tx-1' }
    },
    async createDocument(args) {
      calls.push(['createDocument', args])
      if (failAt === 'create') throw new Error('create failed')
      const document = { $id: args.documentId, ...args.data }
      documents.set(args.documentId, document)
      return document
    },
    async updateDocument(args) {
      calls.push(['updateDocument', args])
      if (failAt === 'update') throw new Error('update failed')
      storedCoupon = { ...storedCoupon, ...args.data }
      return storedCoupon
    },
    async updateTransaction(args) {
      calls.push(['updateTransaction', args])
      if (args.commit && failAt === 'commit') {
        if (!commitApplies) {
          documents.delete(requestId)
          storedCoupon = { ...couponDocument }
        }
        throw new Error('commit response lost')
      }
      if (args.rollback && !commitApplies) {
        documents.delete(requestId)
        storedCoupon = { ...couponDocument }
      }
      return { $id: 'tx-1' }
    },
  }
  return db
}

test('persistence boundary rejects quantity beyond signed-32-bit storage without writes, not as product validation', async () => {
  const db = createDatabaseDouble()
  const request = { ...cakeInput, productId: 'smore-stick', quantity: 2147483648, promoCode: '' }
  // The product policy and integer-cents calculator accept this safe quantity.
  assert.equal(buildCakeReservation(request, { now }).quantity, 2147483648)
  await assert.rejects(() => createCake(db, request, { now, runtimeConfig }), assertApiCode('QUANTITY_STORAGE_OVERFLOW'))
  assert.equal(db.calls.some(([name]) => name === 'createDocument' || name === 'updateDocument' || name === 'createTransaction'), false)
})

test('mixed-order storage ceiling is enforced for every line before reservation or coupon side effects', async () => {
  const order = (orderLines, requestId) => ({
    requestId,
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: cakeInput.requestNote,
    promoCode: rawCode,
    privacyConsent: true,
    orderLines,
  })
  const oversizedOrders = [
    order([
      { productId: 'smore-stick', quantity: 2147483648 },
      { productId: 'pave-cake', cakeSize: '6in', quantity: 1 },
    ], '10000000-0000-4000-8000-000000000001'),
    order([
      { productId: 'pave-cake', cakeSize: '6in', quantity: 1 },
      { productId: 'smore-stick', quantity: 2147483648 },
    ], '10000000-0000-4000-8000-000000000002'),
  ]
  for (const request of oversizedOrders) {
    const db = createDatabaseDouble()
    await assert.rejects(() => createCake(db, request, { now, runtimeConfig }), assertApiCode('QUANTITY_STORAGE_OVERFLOW'))
    assert.equal(db.calls.some(([name]) => name === 'listDocuments' || name === 'createDocument' || name === 'updateDocument' || name === 'createTransaction' || name === 'updateTransaction'), false)
  }

  const boundaryDb = createDatabaseDouble()
  const boundary = await createCake(boundaryDb, order([
    { productId: 'pave-cake', cakeSize: '6in', quantity: 1 },
    { productId: 'smore-stick', quantity: 2147483647 },
  ], '10000000-0000-4000-8000-000000000003'), { now, runtimeConfig })
  assert.equal(boundary.orderItemCount, 2147483648)
  assert.equal(boundaryDb.calls.filter(([name]) => name === 'createDocument').length, 1)

  assert.throws(() => buildCakeReservation(order([
    { productId: 'pave-cake', cakeSize: '6in', quantity: 6 },
  ], '10000000-0000-4000-8000-000000000004'), { now }), assertApiCode('INVALID_QUANTITY'))
})

for (const quantity of [6, 12, 50, 100, 2147483647]) {
  test(`createCake sends actual ${quantity} sticks to persistence and retains it on retry`, async () => {
    const db = createDatabaseDouble()
    const request = { ...cakeInput, productId: 'smore-stick', quantity, promoCode: '' }
    const response = await createCake(db, request, { now, runtimeConfig })
    const writes = db.calls.filter(([name]) => name === 'createDocument')
    assert.equal(writes.length, 1)
    const stored = writes[0][1].data
    assert.equal(stored.quantity, quantity)
    assert.equal(stored.orderItemCount, quantity)
    assert.equal(JSON.parse(stored.orderLinesJson).lines[0].quantity, quantity)
    assert.equal(response.quantity, quantity)
    assert.equal(publicCakeReservation(db.documents.get(requestId)).quantity, quantity)
    assert.deepEqual(await createCake(db, request, { now, runtimeConfig }), response)
    assert.equal(db.calls.filter(([name]) => name === 'createDocument').length, 1)
  })
}

for (const manual of [false, true]) for (const quantity of [1, 5, 6, 11, 12, 24]) {
  test(`smore-only ${quantity} rejects valid ${manual ? 'manual' : 'review'} coupon without consumption`, async () => {
    const db = createDatabaseDouble({ couponDocument: manual ? manualCoupon() : coupon() })
    await assert.rejects(() => createCake(db, {
      ...cakeInput, productId: 'smore-stick', quantity,
      promoCode: manual ? manualCode : rawCode,
    }, { now, runtimeConfig }), assertApiCode('PROMO_CODE_INVALID'))
    assert.equal(db.coupon.status, 'active')
    assert.equal(db.documents.size, 0)
    assert.equal(db.calls.some(([name]) => name === 'createDocument' || name === 'updateDocument'), false)
  })
}

for (const manual of [false, true]) {
  test(`mixed smore order redeems ${manual ? 'manual' : 'review'} coupon once for cake only`, async () => {
    const db = createDatabaseDouble({ couponDocument: manual ? manualCoupon() : coupon() })
    const { productId, cakeSize, chocolateType, poundAddon, quantity, ...customer } = cakeInput
    const request = {
      ...customer, promoCode: manual ? manualCode : rawCode,
      orderLines: [{ productId: 'smore-stick', quantity: 12 }, { productId, cakeSize, chocolateType, poundAddon, quantity }],
    }
    const response = await createCake(db, request, { now, runtimeConfig })
    assert.equal(db.documents.get(requestId).quantity, 12)
    assert.equal(db.documents.get(requestId).orderItemCount, 13)
    assert.equal(response.discountBasisCents, 7900)
    assert.equal(response.discountCents, 1475)
    assert.equal(response.totalPriceCents, 11825)
    assert.equal(response.promotionKind, manual ? 'manual-coupon' : 'review-reward')
    assert.equal(db.coupon.status, 'redeemed')
    const retry = await createCake(db, request, { now, runtimeConfig })
    assert.deepEqual(retry, response)
    assert.equal(db.calls.filter(([name]) => name === 'updateDocument').length, 1)
    assert.equal(publicCakeReservation(db.documents.get(requestId)).totalPriceCents, response.totalPriceCents)
  })
}

test('review coupon format normalizes trim/case and requires curated tokens plus five unambiguous suffix characters', () => {
  assert.equal(normalizeReviewCouponCode('  foxkiwi7q2mk  '), rawCode)
  assert.equal(normalizeReviewCouponCode('CATMANGO2A3BC'), 'CATMANGO2A3BC')
  assert.equal(hashReviewCouponCode('  foxkiwi7q2mk  ', TEST_SECRET_BYTES), codeHash)
  for (const invalid of ['FOXKIWI7Q2MI', 'FOXKIWI7Q20K', 'FOXKIWI7Q2M', 'FOXKIWI7Q2MKA', 'RATKIWI7Q2MK', 'FOXORANGE7Q2MK', 'VG5-ABCD-2345', 'CHOCOLATE', 'LEMONI']) {
    assert.throws(() => normalizeReviewCouponCode(invalid), assertApiCode('PROMO_CODE_INVALID'))
  }
})

test('manual JENNIE-family syntax is narrow and normalizes trim and case', () => {
  assert.equal(normalizeReviewCouponCode('  jennietest7  '), manualCode)
  assert.equal(hashReviewCouponCode('  jennietest7  ', TEST_SECRET_BYTES), manualCodeHash)
  for (const invalid of ['JENNIETEST', 'JENNIETEST77', 'JENNIE-TEST', 'JENNIETES!7', 'JENNYTEST7']) {
    assert.throws(() => normalizeReviewCouponCode(invalid), assertApiCode('PROMO_CODE_INVALID'))
  }
})


test('malformed animal-prefixed promo input fails closed and arbitrary actions cannot enter logs', async () => {
  const db = createDatabaseDouble({ couponDocument: null })
  await assert.rejects(
    () => createCake(db, { ...cakeInput, promoCode: 'FOXKIWI7Q2MI' }, { now, runtimeConfig }),
    assertApiCode('PROMO_CODE_INVALID'),
  )
  assert.equal(db.calls.some(([name]) => name === 'createTransaction' || name === 'createDocument'), false)
  assert.equal(safeReservationLogAction(`create-cake ${rawCode}`), 'unknown')
  assert.equal(safeReservationLogAction('create-cake'), 'create-cake')
  for (const code of ['PROMO_CODE_ALREADY_USED', 'PROMO_CODE_RETRY_REQUIRED', 'PROMO_CODE_INVALID']) {
    assert.equal(publicReservationErrorCode(code), 'PROMO_CODE_INVALID')
  }
})

test('malformed JENNIE lookalikes fail closed while unrelated promo text stays on the full-price path', async () => {
  for (const promoCode of ['JENNIETEST', 'JENNIETEST77', 'JENNIE-TEST', 'JENNIETES!7']) {
    const db = createDatabaseDouble({ couponDocument: null })
    await assert.rejects(
      () => createCake(db, { ...cakeInput, requestId: randomUUID(), promoCode }, { now, runtimeConfig }),
      assertApiCode('PROMO_CODE_INVALID'),
    )
    assert.equal(db.calls.some(([name]) => name === 'createTransaction' || name === 'createDocument'), false, promoCode)
  }

  const unrelated = createDatabaseDouble({ couponDocument: null })
  const result = await createCake(
    unrelated,
    { ...cakeInput, requestId: randomUUID(), promoCode: 'summer-special' },
    { now, runtimeConfig },
  )
  assert.equal(result.totalPriceCents, 7900)
  assert.equal(unrelated.calls.some(([, args]) => args?.collectionId === 'review_coupons'), false)
  assert.equal(unrelated.calls.some(([, args]) => args?.collectionId === 'manual_coupons'), false)
})

test('non-string promoCode values fail closed before any reservation write', async () => {
  for (const promoCode of [null, 0, false, { toString: () => manualCode }]) {
    const db = createDatabaseDouble({ couponDocument: null })
    await assert.rejects(
      () => createCake(db, { ...cakeInput, requestId: randomUUID(), promoCode }, { now, runtimeConfig }),
      assertApiCode('PROMO_CODE_INVALID'),
    )
    assert.equal(db.calls.some(([name]) => name === 'createTransaction' || name === 'createDocument'), false)
  }
})

test('review coupon runtime validation trusts the stored reward and fails closed without exposing record existence', () => {
  assert.equal(validateReviewCoupon(coupon(), rawCode, now, TEST_SECRET_BYTES).rewardPercent, 5)
  assert.equal(validateReviewCoupon(coupon({ rewardPercent: 10 }), rawCode, now, TEST_SECRET_BYTES).rewardPercent, 10)
  assert.throws(() => validateReviewCoupon(null, rawCode, now, TEST_SECRET_BYTES), assertApiCode('PROMO_CODE_INVALID'))
  assert.throws(() => validateReviewCoupon(coupon({ status: 'redeemed' }), rawCode, now, TEST_SECRET_BYTES), assertApiCode('PROMO_CODE_INVALID'))
  for (const invalid of [
    coupon({ status: 'revoked' }),
    coupon({ status: 'expired' }),
    coupon({ scope: 'class' }),
    coupon({ rewardPercent: 7 }),
    coupon({ expiresAt: now.toISOString() }),
    coupon({ expiresAt: 'not-an-iso-date' }),
  ]) assert.throws(() => validateReviewCoupon(invalid, rawCode, now, TEST_SECRET_BYTES), assertApiCode('PROMO_CODE_INVALID'))
})

test('manual coupon validation accepts only an active matching 5 percent record with its exact derived last4', () => {
  const active = coupon({ codeHash: manualCodeHash, codeLast4: 'EST7', rewardPercent: 5 })
  assert.deepEqual(validateReviewCoupon(active, manualCode, now, TEST_SECRET_BYTES), {
    id: 'coupon-1', rewardPercent: 5, codeLast4: 'EST7',
  })
  for (const unavailable of [
    null,
    { ...active, status: 'expired' },
    { ...active, status: 'revoked' },
    { ...active, status: 'redeemed' },
    { ...active, expiresAt: now.toISOString() },
    { ...active, codeHash },
    { ...active, codeLast4: 'FAIL' },
    { ...active, rewardPercent: 10 },
  ]) {
    assert.throws(
      () => validateReviewCoupon(unavailable, manualCode, now, TEST_SECRET_BYTES),
      assertApiCode('PROMO_CODE_INVALID'),
    )
  }
})

test('review coupon pricing rounds discount cents and persists only safe audit fields', () => {
  const five = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, promoCode: '' },
    { now, reservationNumber: 'VG-C-AU-5', reviewCoupon: { id: 'coupon-1', rewardPercent: 5, codeLast4: 'Q2MK' } },
  )
  const ten = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, promoCode: '' },
    { now, reservationNumber: 'VG-C-AU-10', reviewCoupon: { id: 'coupon-2', rewardPercent: 10, codeLast4: 'AB89' } },
  )
  assert.deepEqual(
    [five.subtotalCents, five.discountPercent, five.discountCents, five.totalPriceCents],
    [3650, 5, 183, 3467],
  )
  assert.deepEqual(
    [ten.subtotalCents, ten.discountPercent, ten.discountCents, ten.totalPriceCents],
    [3650, 10, 365, 3285],
  )
  assert.equal(five.appliedPromoCodeLast4, 'Q2MK')
  assert.equal(five.reviewCouponId, 'coupon-1')
  assert.equal(JSON.stringify(five).includes(rawCode), false)
  assert.equal(five.requestNote, 'Happy birthday')
})

test('static Lemoni pricing and audit remain local without review lookup', async () => {
  for (const [productId, promoCode, expected] of [
    ['fresh-lemon-cupcakes-8', 'Lemoni', 4050],
  ]) {
    const db = createDatabaseDouble({ couponDocument: null })
    const result = await createCake(db, { ...cakeInput, requestId: randomUUID(), productId, promoCode }, { now, runtimeConfig })
    assert.equal(result.totalPriceCents, expected)
    assert.equal(db.calls.some(([, args]) => args?.collectionId === 'review_coupons'), false)
  }
})

test('review coupon creation uses one transaction, exact audit, and never persists raw code', async () => {
  const db = createDatabaseDouble()
  const result = await createCake(db, { ...cakeInput, promoCode: '  foxkiwi7q2mk  ' }, { now, runtimeConfig })
  assert.equal('id' in result, false)
  assert.equal(result.reservationNumber.startsWith('VG-C-AU-'), true)
  assert.equal(result.totalPriceCents, 7505)
  assert.equal('reviewCouponId' in result, false)
  assert.equal(JSON.stringify(result).includes(rawCode), false)
  const couponRead = db.calls.find(([name, args]) => name === 'listDocuments' && args.collectionId === 'review_coupons')
  const reservationCreate = db.calls.find(([name, args]) => name === 'createDocument' && args.collectionId === 'reservations')
  const couponUpdate = db.calls.find(([name]) => name === 'updateDocument')
  assert.equal(couponRead[1].transactionId, 'tx-1')
  assert.equal(reservationCreate[1].transactionId, 'tx-1')
  assert.equal(couponUpdate[1].transactionId, 'tx-1')
  assert.deepEqual(
    {
      subtotalCents: reservationCreate[1].data.subtotalCents,
      discountPercent: reservationCreate[1].data.discountPercent,
      discountCents: reservationCreate[1].data.discountCents,
      appliedPromoCodeLast4: reservationCreate[1].data.appliedPromoCodeLast4,
      reviewCouponId: reservationCreate[1].data.reviewCouponId,
    },
    { subtotalCents: 7900, discountPercent: 5, discountCents: 395, appliedPromoCodeLast4: 'Q2MK', reviewCouponId: 'coupon-1' },
  )
  assert.deepEqual(couponUpdate[1].data, {
    status: 'redeemed',
    redeemedAt: now.toISOString(),
    redeemedReservationId: requestId,
    codeCiphertext: null,
    codeIv: null,
    codeAuthTag: null,
    codeEncryptionVersion: null,
  })
  assert.equal(JSON.stringify(db.calls).includes(rawCode), false)
  assert.equal(db.calls.some(([name, args]) => name === 'updateTransaction' && args.commit === true), true)
})

test('manual JENNIE-family coupon is redeemed atomically with a safe alphanumeric derived last4', async () => {
  const db = createDatabaseDouble({ couponDocument: manualCoupon() })
  const manualRequestId = randomUUID()
  const result = await createCake(
    db,
    { ...cakeInput, requestId: manualRequestId, promoCode: '  jennietest7  ' },
    { now, runtimeConfig },
  )
  assert.equal(result.totalPriceCents, 7505)
  assert.equal(result.discountPercent, 5)
  assert.equal(result.appliedPromoCodeLast4, 'EST7')
  assert.equal(result.promotionKind, 'manual-coupon')
  assert.equal(JSON.stringify(db.calls).includes(manualCode), false)
  const couponRead = db.calls.find(([name, args]) => name === 'listDocuments' && args.collectionId === 'manual_coupons')
  const couponUpdate = db.calls.find(([name, args]) => name === 'updateDocument' && args.collectionId === 'manual_coupons')
  assert.equal(couponRead[1].transactionId, 'tx-1')
  assert.equal(db.calls.some(([name, args]) => name === 'listDocuments' && args.collectionId === 'review_coupons'), false)
  assert.deepEqual(couponUpdate[1].data, {
    status: 'redeemed',
    redeemedAt: now.toISOString(),
    redeemedReservationId: manualRequestId,
  })
  assert.equal(couponUpdate[1].transactionId, 'tx-1')
  assert.equal(db.calls.some(([name, args]) => name === 'createDocument' && args.transactionId === 'tx-1'), true)
  assert.equal(db.calls.some(([name, args]) => name === 'updateTransaction' && args.commit === true), true)
})

test('create/update failures roll back and leave coupon active with its recovery envelope intact', async () => {
  const originalEnvelope = recoveryEnvelope(coupon())
  for (const failAt of ['create', 'update']) {
    const db = createDatabaseDouble({ failAt })
    await assert.rejects(() => createCake(db, cakeInput, { now, runtimeConfig }))
    assert.equal(db.calls.some(([name, args]) => name === 'updateTransaction' && args.rollback === true), true)
    assert.equal(db.coupon.status, 'active')
    assert.deepEqual(recoveryEnvelope(db.coupon), originalEnvelope)
    assert.equal(db.documents.has(requestId), false)
  }
})

test('commit uncertainty returns committed reservation only when both records prove linkage', async () => {
  const committed = createDatabaseDouble({ failAt: 'commit', commitApplies: true })
  const result = await createCake(committed, cakeInput, { now, runtimeConfig })
  assert.equal('id' in result, false)
  assert.equal(result.promotionKind, 'review-reward')
  assert.equal(committed.coupon.redeemedReservationId, requestId)

  const rolledBack = createDatabaseDouble({ failAt: 'commit', commitApplies: false })
  await assert.rejects(() => createCake(rolledBack, cakeInput, { now, runtimeConfig }), assertApiCode('PROMO_CODE_INVALID'))
  assert.equal(rolledBack.coupon.status, 'active')
  assert.deepEqual(recoveryEnvelope(rolledBack.coupon), recoveryEnvelope(coupon()))
})

test('commit uncertainty rejects a reservation with a mismatched request fingerprint', async () => {
  const db = createDatabaseDouble({ failAt: 'commit', commitApplies: true })
  const originalGetDocument = db.getDocument.bind(db)
  let commitAttempted = false
  const originalUpdateTransaction = db.updateTransaction.bind(db)
  db.updateTransaction = async (args) => {
    if (args.commit) commitAttempted = true
    return originalUpdateTransaction(args)
  }
  db.getDocument = async (args) => {
    const document = await originalGetDocument(args)
    return commitAttempted && args.collectionId === 'reservations'
      ? { ...document, requestFingerprint: '0'.repeat(64) }
      : document
  }
  await assert.rejects(
    () => createCake(db, cakeInput, { now, runtimeConfig }),
    assertApiCode('PROMO_CODE_INVALID'),
  )
})

test('commit uncertainty rejects a reservation linked to a different coupon', async () => {
  const db = createDatabaseDouble({ failAt: 'commit', commitApplies: true })
  const originalGetDocument = db.getDocument.bind(db)
  let commitAttempted = false
  const originalUpdateTransaction = db.updateTransaction.bind(db)
  db.updateTransaction = async (args) => {
    if (args.commit) commitAttempted = true
    return originalUpdateTransaction(args)
  }
  db.getDocument = async (args) => {
    const document = await originalGetDocument(args)
    return commitAttempted && args.collectionId === 'reservations'
      ? { ...document, reviewCouponId: 'coupon-from-another-request' }
      : document
  }
  await assert.rejects(
    () => createCake(db, cakeInput, { now, runtimeConfig }),
    assertApiCode('PROMO_CODE_INVALID'),
  )
})

test('manual coupon commit uncertainty reconciles only against the dedicated manual ledger', async () => {
  const manualInput = { ...cakeInput, requestId: randomUUID(), promoCode: manualCode }
  const committed = createDatabaseDouble({ couponDocument: manualCoupon(), failAt: 'commit', commitApplies: true })
  const result = await createCake(committed, manualInput, { now, runtimeConfig })
  assert.equal(result.promotionKind, 'manual-coupon')
  assert.equal(committed.coupon.redeemedReservationId, manualInput.requestId)
  assert.equal(committed.calls.some(([name, args]) => name === 'getDocument' && args.collectionId === 'manual_coupons'), true)
  assert.equal(committed.calls.some(([, args]) => args?.collectionId === 'review_coupons'), false)

  const rolledBack = createDatabaseDouble({ couponDocument: manualCoupon(), failAt: 'commit', commitApplies: false })
  await assert.rejects(
    () => createCake(rolledBack, manualInput, { now, runtimeConfig }),
    assertApiCode('PROMO_CODE_INVALID'),
  )
  assert.equal(rolledBack.coupon.status, 'active')
  assert.equal(rolledBack.calls.some(([name, args]) => name === 'getDocument' && args.collectionId === 'manual_coupons'), true)
  assert.equal(rolledBack.calls.some(([, args]) => args?.collectionId === 'review_coupons'), false)
})

test('new multi-line request IDs normalize matching emails but reject a different canonical email', async () => {
  const db = createDatabaseDouble({ couponDocument: null })
  const multiRequestId = randomUUID()
  const input = {
    requestId: multiRequestId,
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: cakeInput.requestNote,
    promoCode: '',
    privacyConsent: true,
    orderLines: [
      { productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'milk', poundAddon: 'none', quantity: 1 },
      { productId: 'brownie-cheesecake', brownieCreamOption: 'none', quantity: 1 },
    ],
  }
  const first = await createCake(db, input, { now, runtimeConfig })
  const stored = db.documents.get(multiRequestId)
  assert.match(stored.requestFingerprint, /^[a-f0-9]{64}$/)
  const normalizedRetry = await createCake(db, { ...input, customerEmail: 'jenny.cake@example.com' }, { now, runtimeConfig })
  assert.equal(normalizedRetry.reservationNumber, first.reservationNumber)
  await assert.rejects(
    () => createCake(db, { ...input, customerEmail: 'other@example.com' }, { now, runtimeConfig }),
    (error) => error instanceof ReservationApiError && error.code === 'REQUEST_ID_CONFLICT' && error.status === 409,
  )
})

test('multi-line retries canonicalize line order before fingerprint comparison', async () => {
  const db = createDatabaseDouble({ couponDocument: null })
  const multiRequestId = randomUUID()
  const input = {
    requestId: multiRequestId,
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: cakeInput.requestNote,
    promoCode: '',
    privacyConsent: true,
    orderLines: [
      { productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'milk', poundAddon: 'none', quantity: 1 },
      { productId: 'brownie-cheesecake', brownieCreamOption: 'none', quantity: 1 },
    ],
  }
  const first = await createCake(db, input, { now, runtimeConfig })
  const retry = await createCake(db, { ...input, orderLines: [...input.orderLines].reverse() }, { now, runtimeConfig })
  assert.equal(retry.reservationNumber, first.reservationNumber)
  assert.equal(db.calls.filter(([name]) => name === 'createDocument').length, 1)
})

test('fingerprinted retry rejects pickup whitespace that fresh persistence would reject', async () => {
  const db = createDatabaseDouble({ couponDocument: null })
  const input = {
    requestId: randomUUID(),
    customerName: cakeInput.customerName,
    customerPhone: cakeInput.customerPhone,
    customerEmail: cakeInput.customerEmail,
    pickupDate: cakeInput.pickupDate,
    pickupTime: cakeInput.pickupTime,
    requestNote: '',
    promoCode: '',
    privacyConsent: true,
    orderLines: [{
      productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'milk', poundAddon: 'none', quantity: 1,
    }],
  }
  await createCake(db, input, { now, runtimeConfig })
  for (const changed of [
    { pickupDate: ` ${input.pickupDate}` },
    { pickupTime: `${input.pickupTime} ` },
  ]) {
    await assert.rejects(
      () => createCake(db, { ...input, ...changed }, { now, runtimeConfig }),
      (error) => error instanceof ReservationApiError && error.code === 'REQUEST_ID_CONFLICT' && error.status === 409,
    )
  }
})

test('create-conflict reconciliation rejects a stored document without a request fingerprint', async () => {
  const conflictRequestId = randomUUID()
  const db = createDatabaseDouble({ couponDocument: null })
  const stored = buildCakeReservation({ ...cakeInput, requestId: conflictRequestId, promoCode: '' }, {
    now,
    reservationNumber: 'VG-C-AU-LEGACY-RACE',
  })
  db.documents.set(conflictRequestId, stored)
  const originalGetDocument = db.getDocument.bind(db)
  let staleInitialRead = true
  db.getDocument = async (args) => {
    if (staleInitialRead && args.collectionId === 'reservations') {
      staleInitialRead = false
      throw new AppwriteException('Not found', 404, 'document_not_found')
    }
    return originalGetDocument(args)
  }
  db.createDocument = async (args) => {
    db.calls.push(['createDocument', args])
    throw new AppwriteException('Document already exists', 409, 'document_already_exists')
  }

  await assert.rejects(
    () => createCake(db, { ...cakeInput, requestId: conflictRequestId, promoCode: '' }, { now, runtimeConfig }),
    (error) => error instanceof ReservationApiError && error.code === 'REQUEST_ID_CONFLICT' && error.status === 409,
  )
})

test('idempotent retry returns existing reservation before coupon lookup or validation', async () => {
  const db = createDatabaseDouble({ couponDocument: coupon({ status: 'redeemed', redeemedReservationId: requestId }) })
  db.documents.set(requestId, {
    $id: requestId,
    ...buildCakeReservation({ ...cakeInput, promoCode: '' }, {
      now,
      reservationNumber: 'VG-C-AU-ORIGINAL',
      reviewCoupon: { id: 'coupon-1', rewardPercent: 5, codeLast4: 'Q2MK' },
    }),
  })
  const result = await createCake(db, { ...cakeInput, pickupDate: 'bad-date' }, { now, runtimeConfig })
  assert.equal(result.reservationNumber, 'VG-C-AU-ORIGINAL')
  assert.equal(db.calls.some(([, args]) => args?.collectionId === 'review_coupons'), false)
})

test('exact coupon retry reconciles when its initial reservation read is stale', async () => {
  const db = createDatabaseDouble()
  const first = await createCake(db, cakeInput, { now, runtimeConfig })
  const originalGetDocument = db.getDocument.bind(db)
  let staleReservationRead = true
  db.getDocument = async (args) => {
    if (staleReservationRead && args.collectionId === 'reservations') {
      staleReservationRead = false
      throw new AppwriteException('Not found', 404, 'document_not_found')
    }
    return originalGetDocument(args)
  }
  const originalUpdateTransaction = db.updateTransaction.bind(db)
  db.updateTransaction = async (args) => args.rollback ? { $id: 'tx-stale-retry' } : originalUpdateTransaction(args)

  const retry = await createCake(db, cakeInput, { now, runtimeConfig })
  assert.equal(retry.reservationNumber, first.reservationNumber)
  assert.equal(db.documents.size, 1)
  assert.equal(db.coupon.status, 'redeemed')
})

test('coupon reconciliation rejects a stored document without a request fingerprint', async () => {
  const db = createDatabaseDouble()
  await createCake(db, cakeInput, { now, runtimeConfig })
  delete db.documents.get(requestId).requestFingerprint
  const originalGetDocument = db.getDocument.bind(db)
  let staleReservationRead = true
  db.getDocument = async (args) => {
    if (staleReservationRead && args.collectionId === 'reservations') {
      staleReservationRead = false
      throw new AppwriteException('Not found', 404, 'document_not_found')
    }
    return originalGetDocument(args)
  }
  const originalUpdateTransaction = db.updateTransaction.bind(db)
  db.updateTransaction = async (args) => args.rollback ? { $id: 'tx-stale-legacy' } : originalUpdateTransaction(args)

  await assert.rejects(
    () => createCake(db, cakeInput, { now, runtimeConfig }),
    assertApiCode('PROMO_CODE_INVALID'),
  )
})

test('interleaved concurrent coupon submissions have one winner and a generic invalid-code loser', async () => {
  const committedDocuments = new Map()
  const transactions = new Map()
  let storedCoupon = coupon()
  let transactionSequence = 0
  let couponReads = 0
  let releaseCouponReads
  const bothCouponReads = new Promise((resolve) => { releaseCouponReads = resolve })
  const db = {
    async getDocument({ collectionId, documentId }) {
      if (collectionId === 'reservations') {
        const document = committedDocuments.get(documentId)
        if (document) return document
      } else if (collectionId === 'review_coupons' && documentId === storedCoupon.$id) {
        return storedCoupon
      }
      throw new AppwriteException('Not found', 404, 'document_not_found')
    },
    async listDocuments(args) {
      if (args.collectionId === 'review_coupons') {
        couponReads += 1
        if (couponReads === 2) releaseCouponReads()
        await bothCouponReads
        return { documents: [{ ...storedCoupon }] }
      }
      if (args.collectionId === 'reservations') return { documents: [] }
      return { documents: [] }
    },
    async createTransaction() {
      const id = `tx-${++transactionSequence}`
      transactions.set(id, {})
      return { $id: id }
    },
    async createDocument(args) {
      transactions.get(args.transactionId).reservation = { $id: args.documentId, ...args.data }
    },
    async updateDocument(args) {
      transactions.get(args.transactionId).couponUpdate = args.data
    },
    async updateTransaction({ transactionId, commit, rollback }) {
      const transaction = transactions.get(transactionId)
      if (rollback) return
      if (!commit) return
      if (storedCoupon.status !== 'active') {
        throw new AppwriteException('transaction conflict', 409, 'transaction_conflict')
      }
      committedDocuments.set(transaction.reservation.$id, transaction.reservation)
      storedCoupon = { ...storedCoupon, ...transaction.couponUpdate }
    },
  }
  const inputs = [
    { ...cakeInput, requestId: '11111111-1111-4111-8111-111111111111' },
    { ...cakeInput, requestId: '22222222-2222-4222-8222-222222222222' },
  ]
  const results = await Promise.allSettled(inputs.map((input) => createCake(db, input, { now, runtimeConfig })))
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1)
  const loser = results.find(({ status }) => status === 'rejected')
  assert.equal(loser.reason instanceof ReservationApiError, true)
  assert.equal(loser.reason.code, 'PROMO_CODE_INVALID')
  assert.equal(publicReservationErrorCode(loser.reason.code), 'PROMO_CODE_INVALID')
  assert.equal(committedDocuments.size, 1)
  assert.equal(storedCoupon.redeemedReservationId, [...committedDocuments.keys()][0])
})

test('class reservations enforce the exact absent-only policy for both promo fields', () => {
  for (const field of ['promoCode', 'reviewCouponCode']) {
    for (const value of [rawCode, {}, 1, [], true, false]) {
      assert.throws(() => buildClassReservation({ ...classInput, [field]: value }, { now, runtimeConfig }), assertApiCode('PROMO_CODE_INVALID'))
    }
    for (const value of [undefined, null, '', '   ']) {
      assert.doesNotThrow(() => buildClassReservation({ ...classInput, [field]: value }, { now, runtimeConfig }))
    }
  }
})


test('reservation config requires and maps the server-only shared HMAC secret', () => {
  assert.throws(() => resolveReservationConfig({ APPWRITE_CAKE_DATABASE_ID: 'cake-db' }), /FUNCTION_CONFIGURATION_ERROR/)
  const defaults = resolveReservationConfig({
    APPWRITE_CAKE_DATABASE_ID: 'cake-db',
    REVIEW_COUPON_HMAC_SECRET: TEST_SECRET,
  })
  assert.equal(defaults.reviewCouponsId, 'review_coupons')
  assert.equal(defaults.manualCouponsId, 'manual_coupons')
  assert.equal(defaults.reviewCouponHmacSecret.length, 32)
  const configured = resolveReservationConfig({
    APPWRITE_CAKE_DATABASE_ID: 'cake-db',
    APPWRITE_REVIEW_COUPONS_TABLE_ID: 'private-coupons',
    APPWRITE_MANUAL_COUPONS_TABLE_ID: 'private-manual-coupons',
    REVIEW_COUPON_HMAC_SECRET: TEST_SECRET,
    VITE_APPWRITE_REVIEW_COUPONS_TABLE_ID: 'public-ignored',
    VITE_APPWRITE_MANUAL_COUPONS_TABLE_ID: 'public-manual-ignored',
  })
  assert.equal(configured.reviewCouponsId, 'private-coupons')
  assert.equal(configured.manualCouponsId, 'private-manual-coupons')
})

const auditAttributes = [
  { key: 'subtotalCents', type: 'integer', required: false, min: 0, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'discountPercent', type: 'integer', required: false, min: 0, max: 100, status: 'available' },
  { key: 'discountCents', type: 'integer', required: false, min: 0, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'appliedPromoCodeLast4', type: 'string', size: 4, required: false, status: 'available' },
  { key: 'reviewCouponId', type: 'string', size: 64, required: false, status: 'available' },
  { key: 'vanillaCakeSheet', type: 'string', size: 20, required: false, status: 'available' },
  { key: 'vanillaCakeFlavor', type: 'string', size: 40, required: false, status: 'available' },
  { key: 'cupcakeFinish', type: 'string', size: 40, required: false, status: 'available' },
]

const multiLineAttributes = [
  { key: 'orderLinesJson', type: 'string', size: 65535, required: false, status: 'available' },
  { key: 'orderLineCount', type: 'integer', required: false, min: 1, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'orderItemCount', type: 'integer', required: false, min: 1, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'discountBasisCents', type: 'integer', required: false, min: 0, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'individualPackagingPieces', type: 'integer', required: false, min: 0, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'individualPackagingFeeCents', type: 'integer', required: false, min: 0, max: 9_223_372_036_854_775_807n, status: 'available' },
  { key: 'requestFingerprint', type: 'string', size: 64, required: false, status: 'available' },
]

const reservationAttributes = [...auditAttributes, ...multiLineAttributes]

const couponAttributes = [
  { key: 'codeHash', type: 'string', size: 64, required: true, status: 'available' },
  { key: 'codeCiphertext', type: 'string', size: 64, required: false, status: 'available' },
  { key: 'codeIv', type: 'string', size: 16, required: false, status: 'available' },
  { key: 'codeAuthTag', type: 'string', size: 22, required: false, status: 'available' },
  { key: 'codeEncryptionVersion', type: 'integer', required: false, min: 1, max: 1, status: 'available' },
]

const manualCouponAttributes = [
  { key: 'codeHash', type: 'string', size: 64, required: true, status: 'available' },
  { key: 'codeLast4', type: 'string', size: 4, required: true, status: 'available' },
  { key: 'rewardPercent', type: 'integer', required: true, min: 5, max: 5, status: 'available' },
  { key: 'scope', type: 'string', required: true, elements: ['cake'], status: 'available' },
  { key: 'status', type: 'string', required: true, elements: ['active', 'redeemed', 'expired', 'revoked'], status: 'available' },
  { key: 'expiresAt', type: 'string', size: 40, required: true, status: 'available' },
  { key: 'redeemedAt', type: 'string', size: 40, required: false, status: 'available' },
  { key: 'redeemedReservationId', type: 'string', size: 64, required: false, status: 'available' },
  { key: 'createdAt', type: 'string', size: 40, required: true, status: 'available' },
]

const manualCouponIndexes = [
  { key: 'codeHash_unique', type: 'unique', attributes: ['codeHash'], status: 'available' },
  { key: 'status_idx', type: 'key', attributes: ['status'], status: 'available' },
  { key: 'expiresAt_idx', type: 'key', attributes: ['expiresAt'], status: 'available' },
]

function readinessDatabase(overrides = {}) {
  const calls = []
  const responses = {
    reviewCollection: { $permissions: ['read("user:admin_1")', 'update("user:admin_1")', 'delete("user:admin_1")'] },
    manualCollection: {
      $id: 'manual_coupons',
      name: 'manual_coupons',
      enabled: true,
      documentSecurity: false,
      $permissions: ['read("user:admin_1")', 'update("user:admin_1")', 'delete("user:admin_1")'],
    },
    couponAttributes: { total: couponAttributes.length, attributes: couponAttributes },
    indexes: { total: 1, indexes: [{ key: 'code_hash_unique', type: 'unique', attributes: ['codeHash'], status: 'available' }] },
    manualCouponAttributes: { total: manualCouponAttributes.length, attributes: manualCouponAttributes },
    manualCouponIndexes: { total: manualCouponIndexes.length, indexes: manualCouponIndexes },
    reservationAttributes: { total: reservationAttributes.length, attributes: reservationAttributes },
    ...overrides,
  }
  return {
    calls,
    async listDocuments(args) { calls.push(['listDocuments', args]); return { documents: [] } },
    async getCollection(args) {
      calls.push(['getCollection', args])
      return args.collectionId === runtimeConfig.manualCouponsId ? responses.manualCollection : responses.reviewCollection
    },
    async listAttributes(args) {
      calls.push(['listAttributes', args])
      if (args.collectionId === runtimeConfig.reviewCouponsId) return responses.couponAttributes
      if (args.collectionId === runtimeConfig.manualCouponsId) return responses.manualCouponAttributes
      return responses.reservationAttributes
    },
    async listIndexes(args) {
      calls.push(['listIndexes', args])
      return args.collectionId === runtimeConfig.manualCouponsId ? responses.manualCouponIndexes : responses.indexes
    },
  }
}

test('reservation readiness returns only generic ready after complete private compatible schema checks', async () => {
  const databases = readinessDatabase()
  assert.deepEqual(await checkReservationReadiness(databases, runtimeConfig), {
    status: 'ready',
    capabilities: {
      cakeOrderLines: 1,
      chocolateOrderLines: 1,
      smoreStoredOrders: 1,
      smoreWrites: 1,
    },
  })
  assert.deepEqual(databases.calls.map(([name]) => name), [
    'listDocuments',
    'getCollection', 'listAttributes', 'listIndexes',
    'getCollection', 'listAttributes', 'listIndexes',
    'listAttributes',
  ])
  for (const [name, args] of databases.calls) {
    if (name === 'listDocuments') assert.deepEqual(args.queries, [Query.limit(1)])
    if (name === 'listAttributes' || name === 'listIndexes') {
      assert.deepEqual(args.queries, [Query.limit(100)])
      assert.equal(args.total, true)
    }
  }
})

test('checkpoint readiness keeps Cake and S’more ready without advertising Chocolate ordering', async () => {
  assert.deepEqual(await checkReservationReadiness(readinessDatabase(), runtimeConfig, { chocolateWritesEnabled: false }), {
    status: 'ready',
    capabilities: { cakeOrderLines: 1, smoreStoredOrders: 1, smoreWrites: 1 },
  })
})

test('reservation readiness fails closed for every coupon privacy or digest drift', async () => {
  const cases = [
    { reviewCollection: { $permissions: [] } },
    { reviewCollection: { $permissions: ['read("any")'] } },
    { reviewCollection: { $permissions: ['read("users")'] } },
    { reviewCollection: { $permissions: ['read("guests")'] } },
    { reviewCollection: { $permissions: ['read("team:staff")'] } },
    { reviewCollection: { $permissions: ['create("user:admin_1")'] } },
    { reviewCollection: { $permissions: ['read("user:admin_1")', 'update("user:admin_1")'] } },
    { reviewCollection: { $permissions: ['read("user:admin_1")', 'update("user:admin_1")', 'delete("user:admin_2")'] } },
    { couponAttributes: { total: 0, attributes: [] } },
    { couponAttributes: { total: 1, attributes: [{ key: 'codeHash', type: 'string', size: 63, required: true, status: 'available' }] } },
    { couponAttributes: { total: 1, attributes: [{ key: 'codeHash', type: 'string', size: 64, required: true, status: 'processing' }] } },
    { indexes: { total: 0, indexes: [] } },
    { indexes: { total: 1, indexes: [{ key: 'code_hash_unique', type: 'key', attributes: ['codeHash'], status: 'available' }] } },
    { indexes: { total: 1, indexes: [{ key: 'code_hash_unique', type: 'unique', attributes: ['codeHash'], status: 'processing' }] } },
  ]
  for (const drift of cases) {
    await assert.rejects(() => checkReservationReadiness(readinessDatabase(drift), runtimeConfig), assertApiCode('FUNCTION_CONFIGURATION_ERROR'))
  }
})

test('reservation readiness requires the exact complete available private manual 5 percent schema', async () => {
  const validPermissions = ['read("user:admin_1")', 'update("user:admin_1")', 'delete("user:admin_1")']
  const cases = [
    { manualCollection: { name: 'wrong', enabled: true, documentSecurity: false, $permissions: validPermissions } },
    { manualCollection: { name: 'manual_coupons', enabled: false, documentSecurity: false, $permissions: validPermissions } },
    { manualCollection: { name: 'manual_coupons', enabled: true, documentSecurity: true, $permissions: validPermissions } },
    { manualCollection: { $permissions: [] } },
    { manualCollection: { $permissions: ['read("any")'] } },
    { manualCollection: { $permissions: validPermissions.slice(0, 2) } },
    { manualCouponAttributes: { total: manualCouponAttributes.length - 1, attributes: manualCouponAttributes.slice(1) } },
    { manualCouponAttributes: { total: manualCouponAttributes.length + 1, attributes: [...manualCouponAttributes, { key: 'sourceReviewId', type: 'string', size: 64, required: true, status: 'available' }] } },
    { manualCouponAttributes: { total: manualCouponAttributes.length, attributes: manualCouponAttributes.map((attribute) => attribute.key === 'rewardPercent' ? { ...attribute, max: 10 } : attribute) } },
    { manualCouponAttributes: { total: manualCouponAttributes.length, attributes: manualCouponAttributes.map((attribute) => attribute.key === 'rewardPercent' ? { ...attribute, min: 0 } : attribute) } },
    { manualCouponAttributes: { total: manualCouponAttributes.length, attributes: manualCouponAttributes.map((attribute) => attribute.key === 'status' ? { ...attribute, elements: ['active', 'redeemed'] } : attribute) } },
    { manualCouponAttributes: { total: manualCouponAttributes.length, attributes: manualCouponAttributes.map((attribute) => attribute.key === 'redeemedAt' ? { ...attribute, required: true } : attribute) } },
    { manualCouponAttributes: { total: manualCouponAttributes.length, attributes: manualCouponAttributes.map((attribute) => attribute.key === 'createdAt' ? { ...attribute, status: 'processing' } : attribute) } },
    { manualCouponAttributes: { total: 101, attributes: manualCouponAttributes } },
    { manualCouponIndexes: { total: manualCouponIndexes.length - 1, indexes: manualCouponIndexes.slice(1) } },
    { manualCouponIndexes: { total: manualCouponIndexes.length + 1, indexes: [...manualCouponIndexes, { key: 'source_idx', type: 'key', attributes: ['createdAt'], status: 'available' }] } },
    { manualCouponIndexes: { total: manualCouponIndexes.length, indexes: manualCouponIndexes.map((index) => index.key === 'codeHash_unique' ? { ...index, type: 'key' } : index) } },
    { manualCouponIndexes: { total: manualCouponIndexes.length, indexes: manualCouponIndexes.map((index) => index.key === 'status_idx' ? { ...index, status: 'processing' } : index) } },
    { manualCouponIndexes: { total: 101, indexes: manualCouponIndexes } },
  ]
  for (const drift of cases) {
    await assert.rejects(
      () => checkReservationReadiness(readinessDatabase(drift), runtimeConfig),
      assertApiCode('FUNCTION_CONFIGURATION_ERROR'),
    )
  }
})

test('reservation readiness fails closed for missing, incompatible, or unavailable reservation audit attributes', async () => {
  const cases = [
    reservationAttributes.filter((attribute) => attribute.key !== 'vanillaCakeSheet'),
    reservationAttributes.filter((attribute) => attribute.key !== 'vanillaCakeFlavor'),
    reservationAttributes.map((attribute) => attribute.key === 'vanillaCakeSheet' ? { ...attribute, size: 19 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'vanillaCakeFlavor' ? { ...attribute, required: true } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'vanillaCakeFlavor' ? { ...attribute, status: 'processing' } : attribute),
    reservationAttributes.filter((attribute) => attribute.key !== 'subtotalCents'),
    reservationAttributes.map((attribute) => attribute.key === 'discountPercent' ? { ...attribute, max: 99 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'appliedPromoCodeLast4' ? { ...attribute, required: true } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'reviewCouponId' ? { ...attribute, status: 'processing' } : attribute),
  ]
  for (const attributes of cases) {
    await assert.rejects(
      () => checkReservationReadiness(readinessDatabase({ reservationAttributes: { total: attributes.length, attributes } }), runtimeConfig),
      assertApiCode('FUNCTION_CONFIGURATION_ERROR'),
    )
  }
})

test('reservation readiness requires every exact available multi-line attribute', async () => {
  const cases = [
    reservationAttributes.filter((attribute) => attribute.key !== 'orderLinesJson'),
    reservationAttributes.filter((attribute) => attribute.key !== 'requestFingerprint'),
    reservationAttributes.map((attribute) => attribute.key === 'orderLinesJson' ? { ...attribute, size: 65534 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'orderLineCount' ? { ...attribute, min: 0 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'orderLineCount' ? { ...attribute, max: 1 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'orderItemCount' ? { ...attribute, required: true } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'orderItemCount' ? { ...attribute, array: true } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'discountBasisCents' ? { ...attribute, status: 'processing' } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'discountBasisCents' ? { ...attribute, default: 0 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'requestFingerprint' ? { ...attribute, size: 63 } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'requestFingerprint' ? { ...attribute, format: 'url' } : attribute),
    reservationAttributes.map((attribute) => attribute.key === 'requestFingerprint' ? { ...attribute, encrypt: true } : attribute),
  ]
  for (const attributes of cases) {
    await assert.rejects(
      () => checkReservationReadiness(readinessDatabase({ reservationAttributes: { total: attributes.length, attributes } }), runtimeConfig),
      assertApiCode('FUNCTION_CONFIGURATION_ERROR'),
    )
  }
})

test('reservation readiness rejects incomplete bounded schema pagination', async () => {
  for (const drift of [
    { couponAttributes: { total: 0, attributes: couponAttributes } },
    { couponAttributes: { total: 101, attributes: Array(100).fill({ key: 'other', status: 'available' }) } },
    { indexes: { total: 101, indexes: Array(100).fill({ key: 'other', status: 'available' }) } },
    { manualCouponAttributes: { total: 101, attributes: manualCouponAttributes } },
    { manualCouponIndexes: { total: 101, indexes: manualCouponIndexes } },
    { reservationAttributes: { total: 101, attributes: reservationAttributes } },
    { reservationAttributes: { total: 0, attributes: reservationAttributes } },
  ]) {
    await assert.rejects(() => checkReservationReadiness(readinessDatabase(drift), runtimeConfig), assertApiCode('FUNCTION_CONFIGURATION_ERROR'))
  }
})

test('health exceptions map to one generic 503 while non-health failures retain their contract', () => {
  assert.deepEqual(reservationFailureResponse(new Error('schema details'), 'health'), {
    code: 'SERVICE_UNAVAILABLE', status: 503,
  })
  assert.deepEqual(reservationFailureResponse(new ReservationApiError('INVALID_PHONE', 400), 'create-cake'), {
    code: 'INVALID_PHONE', status: 400,
  })
})

for (const manual of [false, true]) {
  test(`almond sale excludes the gift box from ${manual ? 'manual' : 'review'} coupons and preserves its receipt after expiry`, async () => {
    const db = createDatabaseDouble({ couponDocument: manual ? manualCoupon() : coupon() })
    const options = { now: new Date('2026-12-06T12:59:59Z'), runtimeConfig, chocolateWritesEnabled: true, renewalPolicy: { enabled: true } }
    const request = {
      requestId, contractVersion: RENEWAL_CONTRACT, privacyConsent: true, expectedAlmondGiftBoxPriceCents: 4000,
      customerName: cakeInput.customerName, customerPhone: cakeInput.customerPhone, customerEmail: cakeInput.customerEmail,
      pickupDate: '2026-12-09', pickupTime: '10:00', promoCode: manual ? manualCode : rawCode,
      orderLines: [{ lineId: 'gift', offerId: 'almond-triangle-gift-4x60g', quantity: 1 }],
    }
    await assert.rejects(createCake(db, request, options), assertApiCode('PROMO_CODE_INVALID'))
    assert.equal(db.documents.size, 0)
    assert.equal(db.coupon.status, 'active')
    request.orderLines.push({ lineId: 'pouch', offerId: 'almond-chocoball-80g', quantity: 1 })
    const receipt = await createCake(db, request, options)
    assert.equal(receipt.discountBasisCents, 1200)
    assert.equal(receipt.totalPriceCents, 5140)
    const stored = db.documents.get(requestId)
    stored.$createdAt = '2026-12-06T13:00:01Z'
    assert.equal(publicCakeReservation(stored).totalPriceCents, receipt.totalPriceCents)
    const replay = await createCake(db, { ...request, expectedAlmondGiftBoxPriceCents: 5000 },
      { ...options, now: new Date(stored.$createdAt) })
    assert.deepEqual(replay, receipt)
    assert.equal(db.calls.filter(([name]) => name === 'updateDocument').length, 1)
  })
}

for (const [label, couponDocument, code] of [
  ['5% review', coupon(), rawCode],
  ['10% review', coupon({ rewardPercent: 10 }), rawCode],
  ['manual', manualCoupon(), manualCode],
]) {
  test(`Dot Cake packs and bouquets redeem ${label} coupons while ordinary sticks and keepsakes stay excluded`, async () => {
    const db = createDatabaseDouble({ couponDocument })
    const options = { now: new Date('2026-12-03T00:00:00Z'), runtimeConfig, renewalPolicy: { enabled: true } }
    const sticks = [6, 12].map(n => ({ lineId: `stick-${n}`, offerId: `smore-${n}`, quantity: 1 }))
    const request = {
      requestId, contractVersion: RENEWAL_CONTRACT, privacyConsent: true,
      customerName: cakeInput.customerName, customerPhone: cakeInput.customerPhone, customerEmail: cakeInput.customerEmail,
      pickupDate: '2026-12-09', pickupTime: '10:00', promoCode: code, orderLines: sticks,
    }
    await assert.rejects(createCake(db, request, options), assertApiCode('PROMO_CODE_INVALID'))
    assert.equal(db.coupon.status, 'active')

    const bouquets = [1, 3, 5, 10].map(n => ({ lineId: `bouquet-${n}`, offerId: `smore-bouquet-${n}`, quantity: 6 }))
    const cups = [1, 6, 12].map(n => ({ lineId: `dot-${n}`, offerId: `dot-cake-${n}`, quantity: 6 }))
    const keepsakes = ['hogirl-keyring', 'cotton-pouch'].map(offerId => ({ lineId: offerId, offerId, quantity: 2 }))
    await assert.rejects(createCake(db, { ...request, orderLines: keepsakes }, options), assertApiCode('PROMO_CODE_INVALID'))
    assert.equal(db.coupon.status, 'active')
    const mixed = { ...request, orderLines: [...sticks, ...bouquets, ...cups, ...keepsakes] }
    const receipt = await createCake(db, mixed, options)
    assert.equal(receipt.discountBasisCents, (550 + 1500 + 2200 + 4000 + 650 + 3600 + 6900) * 6)
    assert.equal(receipt.discountCents, receipt.discountBasisCents * couponDocument.rewardPercent / 100)
    for (const line of receipt.orderLines) {
      assert.equal(line.discountPercent, /^(smore-bouquet|dot-cake)-/.test(line.productId) ? couponDocument.rewardPercent : 0)
    }
    assert.deepEqual(await createCake(db, mixed, options), receipt)
  })
}
