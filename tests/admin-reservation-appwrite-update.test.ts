import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { test } from 'node:test'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import * as assert from 'node:assert/strict'
import { buildCakeReservation } from '../appwrite-functions/reservation-api/src/business.js'
import { buildAdminReservationUpdate } from '../src/lib/admin-reservation-edit.js'
import { databases } from '../src/lib/appwrite.js'
import { listClassReservations, listReservations, toReservation, toReservationList, updateReservation } from '../src/lib/repository.js'

import { buildManualOrderData } from '../appwrite-functions/reservation-api/src/manual-order.js'

const optionalCounts = ['chocolateIcingCount', 'vanillaCreamCount', 'partyDecorationCount'] as const

test('manual hydration → operational builder → real repository preserves amount and blocks repricing before SDK write', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('NETWORK_FORBIDDEN') })
  const stored = { $id: 'synthetic-manual', reservationNumber: 'SYNTHETIC-MANUAL',
    customerName: 'Synthetic Buyer', customerPhone: '0412345678', pickupDate: '2099-07-11', pickupTime: '10:00',
    status: '예약확정', paymentStatus: '입금대기', requestNote: '', adminMemo: '',
    createdAt: '2099-07-01T00:00:00.000Z', updatedAt: '2099-07-01T00:00:00.000Z',
    ...buildManualOrderData({ version: 'manual-order.v1', source: 'admin', currency: 'AUD', reason: 'owner-approved-off-menu',
      audit: { operatorId: 'synthetic-admin', reference: 'synthetic-approval', createdAt: '2099-07-01T00:00:00.000Z' },
      lines: [{ item: 'gateau-cupcake-basic', quantity: 5 }, { item: 'smore-stick', quantity: 5 }], totalPriceCents: 5000 }),
  }
  let writes = 0
  let payload: Record<string, unknown> = {}
  t.mock.method(databases, 'getDocument', async () => structuredClone(stored))
  t.mock.method(databases, 'updateDocument', async (_db: unknown, _collection: unknown, _id: unknown, data: unknown) => {
    writes++; payload = data as Record<string, unknown>; return { ...stored, ...payload }
  })
  const hydrated = toReservation(stored as never)
  const change = { pickupDate: '2099-07-12', pickupTime: '11:00', status: '픽업완료' as const,
    paymentStatus: '입금확인' as const, adminMemo: 'Synthetic operational edit' }
  const updated = await updateReservation(stored.$id, buildAdminReservationUpdate(hydrated, change))
  assert.deepEqual(Object.keys(payload).sort(), [...Object.keys(change), 'updatedAt'].sort())
  assert.equal(updated.totalPriceCents, 5000)
  assert.deepEqual(updated.manualOrder, hydrated.manualOrder)
  assert.equal(updated.customerEmail, '')
  for (const invalid of [{ quantity: 1 }, { totalPrice: 0 }, { totalPriceCents: 0 }, { chocolateIcingCount: 0 }]) {
    await assert.rejects(updateReservation(stored.$id, invalid), /MANUAL_ORDER_EDIT_UNAVAILABLE/)
  }
  assert.equal(writes, 1)

  const exception = { pickupDate: '2026-12-24', pickupTime: '21:05' }
  const approval = { id: stored.$id, ...exception }
  for (const invalid of [undefined, { ...approval, id: 'another-id' }, { ...approval, pickupTime: '21:00' }, { ...approval, pickupDate: '2026-12-25' }]) {
    assert.throws(() => buildAdminReservationUpdate(hydrated, exception, invalid), /PICKUP_TIME_UNAVAILABLE/)
    await assert.rejects(updateReservation(stored.$id, exception, invalid), /PICKUP_TIME_UNAVAILABLE/)
  }
  for (const invalid of [{ ...exception, pickupTime: '25:00' }, { ...exception, pickupDate: '2026-02-29' }]) {
    await assert.rejects(updateReservation(stored.$id, invalid, { id: stored.$id, ...invalid }), /PICKUP_TIME_UNAVAILABLE/)
  }
  assert.equal(writes, 1)
  const result = await updateReservation(stored.$id, buildAdminReservationUpdate(hydrated, exception, approval), approval)
  assert.equal(writes, 2)
  assert.deepEqual(Object.keys(payload).sort(), ['pickupDate', 'pickupTime', 'updatedAt'])
  assert.equal(result.pickupTime, '21:05')
  assert.equal(result.totalPriceCents, 5000)
  assert.deepEqual(result.manualOrder, hydrated.manualOrder)
})

test('admin cake and class lists retain valid rows while reporting count-only warnings, cleared on refresh', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('NETWORK_FORBIDDEN') })
  const cake = {
    $id: 'ok', reservationNumber: 'OK', customerName: 'Synthetic', customerPhone: '', productId: 'pound-cake',
    pickupDate: '2026-12-24', pickupTime: '11:35', quantity: 1,
  }
  const lesson = {
    $id: 'class', reservationNumber: 'CLASS', parentName: 'Synthetic', parentPhone: '', childName: 'Synthetic',
    classDate: '2026-12-23', classTime: '11:00', coursePlan: 'basic-advanced-package',
    advancedClassDate: '2026-12-24', advancedClassTime: '11:00',
  }
  const reports: number[] = []
  const report = (count: number) => { reports.push(count) }
  let includeInvalid = true
  t.mock.method(databases, 'listDocuments', async ({ collectionId, queries }) => {
    assert.ok(queries.some((query: string) => JSON.parse(query).attribute === '$id'))
    if (!includeInvalid) return { documents: [cake] }
    if (collectionId === 'reservations') return { documents: [
      { ...cake, $id: 'invalid', orderLinesJson: '{private' }, cake, { ...cake, $id: 'bad-time', pickupTime: 'PRIVATE' },
    ] }
    return { documents: [
      lesson, { ...lesson, $id: 'bad', advancedClassTime: null },
      { ...lesson, $id: 'bad-plan', coursePlan: 'private' }, { ...lesson, $id: 'bad-status', status: 'private' },
    ] }
  })
  assert.deepEqual((await listReservations(undefined, report)).map(row => row.id), ['ok'])
  assert.deepEqual((await listClassReservations({ classDate: lesson.classDate, status: '', paymentStatus: '', search: '' }, report)).map(row => row.id), ['class'])
  includeInvalid = false
  await listReservations(undefined, report)
  assert.deepEqual(reports, [2, 3, 0])
})

for (const lineCount of [1, 2]) {
  for (const coupon of [false, true]) {
    test(`Renewal ${lineCount}-line coupon=${coupon}: operational drawer updates survive repository rehydration`, async (t) => {
      t.mock.method(globalThis, 'fetch', async () => { throw new Error('NETWORK_FORBIDDEN') })
      const stored = {
        $id: 'synthetic-renewal',
        ...buildRenewalOrderData({
          contractVersion: RENEWAL_CONTRACT,
          customerName: 'Synthetic Buyer', customerPhone: '0412345678', customerEmail: 'test@example.com',
          pickupDate: '2026-10-24', pickupTime: '12:00', privacyConsent: true,
          orderLines: [
            { lineId: 'a', offerId: 'pave-cake', size: '6in', quantity: 1 },
            ...(lineCount === 2 ? [{ lineId: 'b', offerId: 'brownie-whole', size: '6in', quantity: 1 }] : []),
          ],
        }, {
          now: new Date('2026-10-20T00:00:00Z'), reservationNumber: 'SYNTHETIC-RENEWAL',
          ...(coupon ? { reviewCoupon: { id: 'synthetic-coupon', rewardPercent: 10, codeLast4: 'TEST' } } : {}),
        }),
      }
      const original = structuredClone(stored)
      const reservation = toReservation(stored as never)
      for (const key of optionalCounts) assert.equal(reservation[key], undefined)
      let writes = 0
      let payload: Record<string, unknown> = {}
      t.mock.method(databases, 'getDocument', async () => structuredClone(stored))
      t.mock.method(databases, 'updateDocument', async (_db, _collection, _id, data) => {
        writes += 1
        payload = data as Record<string, unknown>
        return { ...stored, ...payload }
      })
      const invalid = { pickupDate: '2026-12-24', pickupTime: '21:00' }
      await assert.rejects(updateReservation(stored.$id, invalid, { id: stored.$id, ...invalid }), /PICKUP_TIME_UNAVAILABLE/)
      // An old approved time from a stale drawer is invalid against the fresh SDK read.
      const stale = { ...reservation, ...invalid }
      await assert.rejects(updateReservation(stored.$id, buildAdminReservationUpdate(stale, { adminMemo: 'stale' })), /PICKUP_TIME_UNAVAILABLE/)
      assert.equal(writes, 0)
      const changes = [
        { pickupDate: '2026-10-25' }, { pickupTime: '13:00' },
        { status: '예약확정' as const }, { paymentStatus: '입금확인' as const },
        { adminMemo: 'Synthetic operational edit' },
        { pickupDate: '2026-10-25', pickupTime: '13:00', status: '예약확정' as const,
          paymentStatus: '입금확인' as const, adminMemo: '' },
      ]
      for (const change of changes) {
        const update = buildAdminReservationUpdate(reservation, change)
        const result = await updateReservation(stored.$id, update)
        for (const key of optionalCounts) {
          assert.equal(Object.hasOwn(update, key), false, key)
          assert.equal(Object.hasOwn(payload, key), false, key)
        }
        for (const [key, value] of Object.entries(change)) {
          assert.equal(payload[key], value)
          assert.equal(result[key as keyof typeof result], value)
        }
        for (const key of ['totalPrice', 'totalPriceCents', 'orderLinesJson', 'subtotalCents',
          'discountBasisCents', 'discountPercent', 'discountCents', 'appliedPromoCodeLast4', 'reviewCouponId']) {
          assert.equal(Object.hasOwn(payload, key), false, key)
        }
        assert.deepEqual(result.orderLines, reservation.orderLines)
        for (const key of ['totalPrice', 'totalPriceCents', 'subtotalCents', 'discountBasisCents',
          'discountPercent', 'discountCents', 'reviewCouponId', 'appliedPromoCodeLast4'] as const) {
          assert.equal(result[key], reservation[key], key)
        }
      }
      assert.equal(writes, changes.length)
      const rejected = [{ quantity: 2 }, { totalPrice: 1 }, { totalPriceCents: 1 },
        ...optionalCounts.map(key => ({ [key]: 0 }))]
      const guardError = coupon ? /일회용 쿠폰/ : /MULTI_LINE_EDIT_UNAVAILABLE/
      for (const change of rejected) {
        assert.throws(() => buildAdminReservationUpdate(reservation, change), guardError)
        await assert.rejects(updateReservation(stored.$id, change), guardError)
      }
      assert.equal(writes, changes.length)
      assert.deepEqual(stored, original)
    })
  }
}

test('versioned operational builder preserves explicit zero and nonzero optional counts', () => {
  const stored = { $id: 'synthetic-present-counts', ...buildCakeReservation({
    ...baseInput, orderLines: [{ productId: 'pave-cake', cakeSize: '6in', quantity: 1 }],
  }, { now, reservationNumber: 'SYNTHETIC-COUNTS' }) }
  const reservation = toReservation(stored as never)
  for (const value of [0, 2]) {
    const withCounts = { ...reservation, chocolateIcingCount: value, vanillaCreamCount: value, partyDecorationCount: value }
    const update = buildAdminReservationUpdate(withCounts, { pickupDate: '2099-07-12' })
    for (const key of optionalCounts) {
      assert.equal(Object.hasOwn(update, key), true)
      assert.equal(update[key], value)
    }
  }
})

const now = new Date('2099-07-01T00:00:00.000Z')
const baseInput = {
  customerName: 'Test Customer', customerPhone: '0412345678', customerEmail: 'test@example.com',
  pickupDate: '2099-07-11', pickupTime: '10:00', privacyConsent: true, promoCode: '', requestNote: '',
}

for (const [name, orderLines] of [
  ['Smore six', [{ productId: 'smore-stick', quantity: 6 }]],
  ['ordinary cake', [{ productId: 'pave-cake', cakeSize: '6in', quantity: 1 }]],
] as const) {
  test(`${name} status-only admin update omits unchanged prices from the actual Appwrite SDK payload`, async () => {
    const stored = {
      $id: `reservation-${name}`,
      ...buildCakeReservation({ ...baseInput, orderLines }, { now, reservationNumber: `VG-${name}` }),
    }
    const reservation = toReservation(stored as never)
    const update = buildAdminReservationUpdate(reservation, { status: '예약확정' })
    let payload: Record<string, unknown> | undefined
    const sdk = databases as unknown as {
      getDocument: (...args: unknown[]) => Promise<unknown>
      updateDocument: (...args: unknown[]) => Promise<unknown>
    }
    sdk.getDocument = async () => stored
    sdk.updateDocument = async (_databaseId, _collectionId, _id, data) => {
      payload = data as Record<string, unknown>
      return { ...stored, ...payload }
    }

    const result = await updateReservation(stored.$id, update)

    assert.ok(payload)
    assert.equal(payload.status, '예약확정')
    assert.equal(payload.quantity, stored.quantity)
    assert.equal(Object.hasOwn(payload, 'totalPrice'), false)
    assert.equal(Object.hasOwn(payload, 'totalPriceCents'), false)
    assert.equal(Object.hasOwn(payload, 'orderLinesJson'), false)
    assert.equal(result.totalPriceCents, stored.totalPriceCents)
    assert.equal(result.discountCents, stored.discountCents)
    assert.deepEqual(result.orderLines, reservation.orderLines)
  })
}

test('status, payment and memo-only Admin writes preserve every versioned pricing field', async () => {
  const stored = {
    $id: 'reservation-partial-update-integrity',
    ...buildCakeReservation({ ...baseInput, orderLines: [
      { productId: 'cupcake-half-dozen', cupcakeFinish: 'basic', quantity: 1 },
      { productId: 'smore-stick', quantity: 6 },
    ] }, {
      now,
      reservationNumber: 'VG-PARTIAL-INTEGRITY',
      reviewCoupon: { id: 'review-test', rewardPercent: 10, codeLast4: 'ABCD' },
    } as never),
  }
  const reservation = toReservation(stored as never)
  const changes = [
    { status: '예약확정' as const },
    { paymentStatus: '입금확인' as const },
    { adminMemo: 'verified without repricing' },
  ]
  for (const change of changes) {
    let payload: Record<string, unknown> | undefined
    const sdk = databases as unknown as {
      getDocument: (...args: unknown[]) => Promise<unknown>
      updateDocument: (...args: unknown[]) => Promise<unknown>
    }
    sdk.getDocument = async () => stored
    sdk.updateDocument = async (_databaseId, _collectionId, _id, data) => {
      payload = data as Record<string, unknown>
      return { ...stored, ...payload }
    }
    const result = await updateReservation(stored.$id, buildAdminReservationUpdate(reservation, change))
    assert.ok(payload)
    assert.equal(payload.quantity, stored.quantity)
    for (const key of ['totalPrice', 'totalPriceCents', 'orderLinesJson', 'subtotalCents', 'discountBasisCents', 'discountPercent', 'discountCents', 'appliedPromoCodeLast4', 'reviewCouponId']) {
      assert.equal(Object.hasOwn(payload, key), false, key)
    }
    assert.equal(result.quantity, stored.quantity)
    assert.equal(result.totalPriceCents, stored.totalPriceCents)
    assert.equal(result.discountCents, stored.discountCents)
    assert.equal(result.discountBasisCents, stored.discountBasisCents)
    assert.equal(result.promotionKind, 'review-reward')
    assert.deepEqual(result.orderLines, reservation.orderLines)
  }
})

test('partial versioned stored envelopes fail before the Admin SDK write boundary', async () => {
  const stored = {
    $id: 'reservation-corrupted-smores',
    ...buildCakeReservation({ ...baseInput, orderLines: [{ productId: 'smore-stick', quantity: 50 }] }, {
      now,
      reservationNumber: 'VG-CORRUPTED-SMORES',
    }),
  }
  const validReservation = toReservation(stored as never)
  const update = buildAdminReservationUpdate(validReservation, { status: '예약확정' })
  const validEnvelope = JSON.parse(stored.orderLinesJson)
  const corruptions: Array<[string, (row: Record<string, unknown>) => void]> = [
    ['null JSON', row => { row.orderLinesJson = null }],
    ['missing JSON', row => { delete row.orderLinesJson }],
    ['undefined JSON', row => { row.orderLinesJson = undefined }],
    ['malformed JSON', row => { row.orderLinesJson = '{' }],
    ['object JSON', row => { row.orderLinesJson = {} }],
    ['array JSON', row => { row.orderLinesJson = [] }],
    ['wrong version', row => { row.orderLinesJson = JSON.stringify({ ...validEnvelope, version: 2 }) }],
    ['truncated JSON', row => { row.orderLinesJson = stored.orderLinesJson.slice(0, -1) }],
    ['line count mismatch', row => { row.orderLineCount = 2 }],
    ['item count mismatch', row => { row.orderItemCount = 49 }],
    ['internally consistent duplicate lines', row => {
      const duplicateEnvelope = { ...validEnvelope, lines: [validEnvelope.lines[0], validEnvelope.lines[0]] }
      row.orderLinesJson = JSON.stringify(duplicateEnvelope)
      row.orderLineCount = 2
      row.orderItemCount = 100
      row.subtotalCents = 45000
      row.discountCents = 9000
      row.totalPriceCents = 36000
      row.totalPrice = 360
    }],
  ]
  for (const [name, mutate] of corruptions) {
    const corrupted = structuredClone(stored) as Record<string, unknown>
    mutate(corrupted)
    assert.throws(() => toReservation(corrupted as never), /INVALID_STORED_ORDER/, name)
    let updateCalls = 0
    const sdk = databases as unknown as {
      getDocument: (...args: unknown[]) => Promise<unknown>
      updateDocument: (...args: unknown[]) => Promise<unknown>
    }
    sdk.getDocument = async () => corrupted
    sdk.updateDocument = async () => { updateCalls += 1; return corrupted }
    await assert.rejects(updateReservation(stored.$id, update), /INVALID_STORED_ORDER/, name)
    assert.equal(updateCalls, 0, name)
  }
})

test('partial mixed stored envelope cannot downgrade while genuine nullable legacy remains readable', async () => {
  const mixed = {
    $id: 'reservation-corrupted-mixed',
    ...buildCakeReservation({ ...baseInput, orderLines: [
      { productId: 'pave-cake', cakeSize: '6in', quantity: 1 },
      { productId: 'smore-stick', quantity: 6 },
    ] }, { now, reservationNumber: 'VG-CORRUPTED-MIXED' }),
  }
  const mixedReservation = toReservation(mixed as never)
  const update = buildAdminReservationUpdate(mixedReservation, { paymentStatus: '입금확인', adminMemo: 'verified' })
  for (const mode of ['null', 'missing', 'reordered'] as const) {
    const corrupted: Record<string, unknown> = structuredClone(mixed)
    if (mode === 'null') corrupted.orderLinesJson = null
    else if (mode === 'missing') delete corrupted.orderLinesJson
    else {
      const envelope = JSON.parse(String(corrupted.orderLinesJson))
      envelope.lines.reverse()
      corrupted.orderLinesJson = JSON.stringify(envelope)
    }
    assert.throws(() => toReservation(corrupted as never), /INVALID_STORED_ORDER/)
    let updateCalls = 0
    const sdk = databases as unknown as {
      getDocument: (...args: unknown[]) => Promise<unknown>
      updateDocument: (...args: unknown[]) => Promise<unknown>
    }
    sdk.getDocument = async () => corrupted
    sdk.updateDocument = async () => { updateCalls += 1; return corrupted }
    await assert.rejects(updateReservation(mixed.$id, update), /INVALID_STORED_ORDER/)
    assert.equal(updateCalls, 0)
  }

  const legacy: Record<string, unknown> = {
    ...mixed,
    $id: 'reservation-genuine-legacy',
    productId: 'pave-cake',
    quantity: 5,
    totalPrice: 79,
    totalPriceCents: 7900,
    subtotalCents: 7900,
    discountPercent: 0,
    discountCents: 0,
    orderLinesJson: null,
    orderLineCount: null,
    orderItemCount: null,
    discountBasisCents: null,
  }
  const hydrated = toReservation(legacy as never)
  assert.equal(hydrated.orderLines, undefined)
  assert.equal(hydrated.quantity, 5)
})

test('card hydration, builder and stale repository saves protect all settlement and quote fields', async t => {
  const stored = { $id: crypto.randomUUID(), reservationNumber: 'CARD', customerName: 'Synthetic', customerPhone: '0412345678',
    pickupDate: '2026-12-24', pickupTime: '11:35', productId: 'pound-cake', quantity: 1, totalPriceCents: 6000, totalPrice: 60,
    checkoutMethod: 'stripe', checkoutState: 'partially_refunded', refundedCents: 3500,
    paymentStatus: '입금확인', status: '예약확정', adminMemo: '' }
  t.mock.method(databases, 'getDocument', async () => structuredClone(stored))
  const writes = t.mock.method(databases, 'updateDocument', async () => { throw Error('DIRECT_DB_WRITE') })
  const [row] = toReservationList([stored as never])
  assert.equal(row.checkoutMethod, 'stripe')
  assert.equal(row.checkoutState, 'partially_refunded')
  assert.equal(row.refundedCents, 3500)
  assert.deepEqual(buildAdminReservationUpdate(row, { adminMemo: 'edit' }), { adminMemo: 'edit' })
  for (const patch of [{ paymentStatus: '입금대기' }, { checkoutState: 'paid' }, { quantity: 2 }, { productId: 'another' },
    { totalPriceCents: 6001 }, { refundedCents: 0 }, { pickupTime: '13:00' }, { checkoutMethod: null }]) {
    assert.throws(() => buildAdminReservationUpdate(row, patch as never))
    await assert.rejects(updateReservation(row.id, patch as never))
  }
  assert.equal(writes.mock.callCount(), 0)
})
