import { test } from 'node:test'
import * as assert from 'node:assert/strict'
import {
  assertReviewCouponRepricingAllowed,
  buildAdminReservationUpdate,
} from '../src/lib/admin-reservation-edit.js'
import type { Reservation } from '../src/lib/types.js'

const baseReservation: Reservation = {
  id: 'reservation-1',
  reservationNumber: 'VG-C-AU-1',
  customerName: 'Jenny',
  customerPhone: '0412345678',
  productId: 'pave-cake',
  cakeSize: '15cm',
  chocolateType: 'dark',
  poundAddon: 'none',
  chocolateIcingCount: 0,
  quantity: 1,
  pickupDate: '2026-07-20',
  pickupTime: '10:00',
  cacaoPercent: '기본',
  requestNote: '',
  status: '예약신청',
  paymentStatus: '입금대기',
  totalPrice: 75,
  totalPriceCents: 7500,
  adminMemo: '',
  createdAt: '2026-07-01T00:00:00.000Z',
  updatedAt: '2026-07-01T00:00:00.000Z',
}

test('admin multi-line edits preserve pricing and reject first-line repricing', () => {
  const multiLine = {
    ...baseReservation,
    orderLineCount: 2,
    orderItemCount: 3,
    totalPrice: 195,
    totalPriceCents: 19500,
  } as Reservation & { orderLineCount: number; orderItemCount: number }

  assert.throws(
    () => buildAdminReservationUpdate(multiLine, { quantity: 2 }),
    /MULTI_LINE_EDIT_UNAVAILABLE/,
  )
  const scheduleOnly = buildAdminReservationUpdate(multiLine, {
    pickupDate: '2026-07-24', status: '예약확정', paymentStatus: '입금확인', adminMemo: 'confirmed',
  })
  assert.equal(Object.hasOwn(scheduleOnly, 'totalPrice'), false)
  assert.equal(Object.hasOwn(scheduleOnly, 'totalPriceCents'), false)
  assert.equal(scheduleOnly.productId, multiLine.productId)
  assert.equal(scheduleOnly.quantity, multiLine.quantity)
  assert.equal(scheduleOnly.pickupDate, '2026-07-24')
  assert.equal(scheduleOnly.status, '예약확정')
})

test('admin versioned single-line orders preserve authoritative pricing and reject every repricing edit', () => {
  const versionedSingle: Reservation = {
    ...baseReservation,
    orderLines: [{
      productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'dark', poundAddon: 'none',
      chocolateIcingCount: 0, vanillaCreamCount: 0, partyDecorationCount: 0,
      vanillaCakeSheet: 'vanilla', vanillaCakeFlavor: 'triple-berry', quantity: 1,
      unitPriceCents: 7500, subtotalCents: 7500, discountPercent: 0, discountCents: 0, totalPriceCents: 7500,
    }],
    orderLineCount: 1,
    orderItemCount: 1,
    subtotalCents: 7500,
    discountBasisCents: 0,
    discountPercent: 0,
    discountCents: 0,
  }
  assert.throws(() => buildAdminReservationUpdate(versionedSingle, { quantity: 2 }), /MULTI_LINE_EDIT_UNAVAILABLE/)
  assert.throws(() => buildAdminReservationUpdate(versionedSingle, { quantity: undefined }), /MULTI_LINE_EDIT_UNAVAILABLE/)
  const scheduleOnly = buildAdminReservationUpdate(versionedSingle, {
    pickupDate: '2026-07-24', status: '예약확정', paymentStatus: '입금확인', adminMemo: 'confirmed',
  })
  assert.equal(scheduleOnly.quantity, 1)
  assert.equal(Object.hasOwn(scheduleOnly, 'totalPrice'), false)
  assert.equal(Object.hasOwn(scheduleOnly, 'totalPriceCents'), false)
  assert.equal(scheduleOnly.pickupDate, '2026-07-24')
})

test('local single-line Brownie Fresh cream edits preserve the per-cake surcharge', () => {
  const freshCreamReservation: Reservation = {
    ...baseReservation,
    productId: 'brownie-cheesecake',
    brownieCreamOption: 'fresh-cream',
    totalPrice: 105,
    totalPriceCents: 10500,
  }

  const update = buildAdminReservationUpdate(freshCreamReservation, { quantity: 2 })

  assert.equal(update.quantity, 2)
  assert.equal(update.totalPrice, 210)
  assert.equal(update.totalPriceCents, 21000)
})

test('admin reservation edits use whole-box Cupcake finish prices and clear retired count options', () => {
  const update = buildAdminReservationUpdate(baseReservation, {
    productId: 'cupcake-dozen',
    poundAddon: 'extra-chocolate',
    chocolateType: 'milk',
    cupcakeFinish: 'chocolate-buttercream',
    vanillaCreamCount: 4,
    partyDecorationCount: 3,
    quantity: 2,
    pickupDate: '2026-07-22',
    pickupTime: '13:30',
    status: '예약확정',
    paymentStatus: '입금대기',
    adminMemo: 'Changed by Jenny request',
  })

  assert.deepEqual(update, {
    productId: 'cupcake-dozen',
    cakeSize: '15cm',
    chocolateType: 'dark',
    poundAddon: 'none',
    cupcakeFinish: 'chocolate-buttercream',
    chocolateIcingCount: 0,
    vanillaCreamCount: 0,
    partyDecorationCount: 0,
    quantity: 2,
    pickupDate: '2026-07-22',
    pickupTime: '13:30',
    cacaoPercent: '기본',
    status: '예약확정',
    paymentStatus: '입금대기',
    totalPrice: 146,
    totalPriceCents: 14600,
    adminMemo: 'Changed by Jenny request',
  })
})

test('admin Cupcake Half Dozen price comes from the selected whole-box finish', () => {
  const update = buildAdminReservationUpdate(baseReservation, {
    productId: 'cupcake-half-dozen',
    cupcakeFinish: 'vanilla-fresh-cream',
  })

  assert.equal(update.cupcakeFinish, 'vanilla-fresh-cream')
  assert.equal(update.vanillaCreamCount, 0)
  assert.equal(update.partyDecorationCount, 0)
  assert.equal(update.totalPrice, 36)
  assert.equal(update.totalPriceCents, 3600)
})

test('admin preserves legacy cupcake count pricing for historical reservations', () => {
  const legacy = {
    ...baseReservation,
    productId: 'cupcake-dozen' as const,
    vanillaCreamCount: 4,
    partyDecorationCount: 3,
    totalPrice: 60,
    totalPriceCents: 6000,
  }
  const update = buildAdminReservationUpdate(legacy, { pickupDate: '2026-07-22', pickupTime: '13:30' })

  assert.equal(update.cupcakeFinish, undefined)
  assert.equal(update.vanillaCreamCount, 4)
  assert.equal(update.partyDecorationCount, 3)
  assert.equal(update.totalPrice, 60)
  assert.equal(update.totalPriceCents, 6000)
})

test('AU admin preserves only the original appointment and checks a complete date/time pair, even on partial updates', () => {
  const original = { ...baseReservation, pickupDate: '2026-12-24', pickupTime: '12:40' }
  for (const edits of [{ adminMemo: 'keep' }, { pickupDate: original.pickupDate, pickupTime: original.pickupTime }]) {
    const result = buildAdminReservationUpdate(original, edits)
    assert.equal(result.pickupDate, original.pickupDate)
    assert.equal(result.pickupTime, original.pickupTime)
  }
  for (const edits of [
    { pickupDate: '2026-12-23' }, { pickupTime: '12:45' }, { pickupDate: '' }, { pickupTime: '' },
    { pickupDate: undefined }, { pickupTime: undefined }, { pickupDate: '2026-12-25', pickupTime: '20:15' },
  ]) {
    assert.throws(() => buildAdminReservationUpdate(original, edits), /PICKUP_TIME_UNAVAILABLE/)
  }
  const override = { pickupDate: '2026-12-24', pickupTime: '12:45' }
  assert.throws(() => buildAdminReservationUpdate(original, override, { id: original.id, ...override }), /PICKUP_TIME_UNAVAILABLE/)
  for (const [pickupDate, pickupTime] of [['2026-12-13', '09:00'], ['2026-12-17', '21:00'], ['2026-12-23', '21:00'], ['2026-12-25', '20:00']]) {
    const result = buildAdminReservationUpdate(original, { pickupDate, pickupTime })
    assert.equal(result.pickupDate, pickupDate)
    assert.equal(result.pickupTime, pickupTime)
  }
})

test('admin reservation edits normalise irrelevant options for selected product', () => {
  const update = buildAdminReservationUpdate(baseReservation, {
    productId: 'pound-cake',
    cakeSize: '22cm',
    chocolateType: 'milk',
    poundAddon: 'vanilla-cream',
    quantity: 1,
  })

  assert.equal(update.cakeSize, '15cm')
  assert.equal(update.chocolateType, 'dark')
  assert.equal(update.poundAddon, 'vanilla-cream')
  assert.equal(update.totalPrice, 55)
      assert.equal(update.totalPriceCents, 5500)
})

test('admin Fresh Lemon Cupcake edits keep one selected pack and ignore irrelevant options', () => {
  const update = buildAdminReservationUpdate(baseReservation, {
    productId: 'fresh-lemon-cupcakes-12',
    cakeSize: '22cm',
    chocolateType: 'milk',
    poundAddon: 'extra-chocolate',
    chocolateIcingCount: 8,
    quantity: 3,
  })

  assert.equal(update.productId, 'fresh-lemon-cupcakes-12')
  assert.equal(update.quantity, 1)
  assert.equal(update.cakeSize, '15cm')
  assert.equal(update.chocolateType, 'dark')
  assert.equal(update.poundAddon, 'none')
  assert.equal(update.chocolateIcingCount, 8)
  assert.equal(update.totalPrice, 69)
  assert.equal(update.totalPriceCents, 6900)
})

test('admin Lemon Cake edits clamp chocolate icing count to the selected pack size', () => {
  const twelvePack: Reservation = {
    ...baseReservation,
    productId: 'fresh-lemon-cupcakes-12',
    chocolateIcingCount: 8,
    totalPrice: 69,
    totalPriceCents: 6900,
  }
  const update = buildAdminReservationUpdate(twelvePack, { productId: 'fresh-lemon-cupcakes-4' })

  assert.equal(update.chocolateIcingCount, 4)
  assert.equal(update.totalPrice, 26)
  assert.equal(update.totalPriceCents, 2600)
})

test('admin edits preserve an audited promo discount and recalculate the discounted cents', () => {
  const promoReservation: Reservation = {
    ...baseReservation,
    requestNote: '[Promo verygoodSYD] 10% discount applied: 75.00 -> 67.50\nBirthday cake',
    totalPrice: 67.5,
    totalPriceCents: 6750,
  }

  const unchanged = buildAdminReservationUpdate(promoReservation, {})
  assert.equal(unchanged.totalPrice, 67.5)
  assert.equal(unchanged.totalPriceCents, 6750)

  const changed = buildAdminReservationUpdate(promoReservation, { cakeSize: '19cm', quantity: 2 })
  assert.equal(changed.totalPrice, 178.2)
  assert.equal(changed.totalPriceCents, 17820)
})

test('admin edits preserve a Lemoni discount across Fresh Lemon pack changes', () => {
  const lemonPromoReservation: Reservation = {
    ...baseReservation,
    productId: 'fresh-lemon-cupcakes-8',
    quantity: 1,
    requestNote: '[Promo lemoni] 10% discount applied: 45.00 -> 40.50',
    totalPrice: 40.5,
    totalPriceCents: 4050,
  }

  const unchanged = buildAdminReservationUpdate(lemonPromoReservation, {})
  assert.equal(unchanged.totalPrice, 40.5)
  assert.equal(unchanged.totalPriceCents, 4050)

  const changed = buildAdminReservationUpdate(lemonPromoReservation, { productId: 'fresh-lemon-cupcakes-12' })
  assert.equal(changed.totalPrice, 58.5)
  assert.equal(changed.totalPriceCents, 5850)
})

test('ordinary request text mentioning a promo does not change admin pricing', () => {
  const reservation = { ...baseReservation, requestNote: 'Can I use Promo verygoodSYD later?' }
  const update = buildAdminReservationUpdate(reservation, {})
  assert.equal(update.totalPrice, 75)
  assert.equal(update.totalPriceCents, 7500)
})

test('a forged promo-looking request note without the matching stored discount is ignored', () => {
  const reservation = {
    ...baseReservation,
    requestNote: '[Promo verygoodSYD] 10% discount applied: 75.00 -> 67.50',
  }
  const update = buildAdminReservationUpdate(reservation, {})
  assert.equal(update.totalPrice, 75)
  assert.equal(update.totalPriceCents, 7500)
})

test('review coupon reservations reject every price-affecting admin edit', () => {
  const couponReservation: Reservation = {
    ...baseReservation,
    subtotalCents: 7500,
    discountPercent: 5,
    discountCents: 375,
    totalPrice: 71.25,
    totalPriceCents: 7125,
    reviewCouponId: 'coupon-1',
  }

  for (const edits of [
    { productId: 'pound-cake' as const },
    { cakeSize: '19cm' as const },
    { chocolateType: 'milk' as const },
    { poundAddon: 'vanilla-cream' as const },
    { chocolateIcingCount: 1 },
    { vanillaCreamCount: 1 },
    { partyDecorationCount: 1 },
    { quantity: 2 },
    { quantity: undefined },
    { cacaoPercent: '70' as const },
    { totalPrice: 70 },
    { totalPriceCents: 7000 },
  ]) {
    assert.throws(
      () => assertReviewCouponRepricingAllowed(couponReservation, edits),
      /일회용 쿠폰 예약은 서버 재가격 계산 기능이 필요합니다/,
    )
  }
})

test('review coupon reservations still allow schedule, status, payment, and memo-only updates', () => {
  const couponReservation: Reservation = { ...baseReservation, reviewCouponId: 'coupon-1' }
  assert.doesNotThrow(() => assertReviewCouponRepricingAllowed(couponReservation, {
    pickupDate: '2026-07-22',
    pickupTime: '13:30',
    status: '예약확정',
    paymentStatus: '입금확인',
    adminMemo: 'schedule confirmed',
  }))
})
