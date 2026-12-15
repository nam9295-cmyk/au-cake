import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCheckoutTotals } from '../appwrite-functions/reservation-api/src/au-checkout.js'
import { priceRenewalOrder } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { familyDiscountCents } from '../appwrite-functions/reservation-api/src/family-campaign.js'

test('AU pickup preserves the final quote in cents with no delivery fee', () => {
  assert.deepEqual(buildCheckoutTotals(6000), {
    totalPriceCents: 6000, deliveryFeeCents: 0, payableCents: 6000,
  })
  assert.equal(buildCheckoutTotals(5999).payableCents, 5999)
  assert.equal(buildCheckoutTotals(0).payableCents, 0)
})

test('the almond six-pack uses the server quote without reapplying the family discount', () => {
  const lines = [{ lineId: 'a', offerId: 'almond-triangle-6pack', quantity: 1 }]
  const regular = priceRenewalOrder(lines)
  const discounted = priceRenewalOrder(lines, { familyDiscount: familyDiscountCents })
  assert.equal(buildCheckoutTotals(regular.totalPriceCents).payableCents, 6000)
  assert.equal(buildCheckoutTotals(discounted.totalPriceCents).payableCents, 5400)
})

test('an explicit example delivery fee is added once and kept separate', () => {
  assert.deepEqual(buildCheckoutTotals(6000, 700), {
    totalPriceCents: 6000, deliveryFeeCents: 700, payableCents: 6700,
  })
})

test('invalid cent amounts are rejected before addition or coercion', () => {
  const invalid = { code: 'ORDER_AMOUNT_OVERFLOW' }
  assert.throws(() => buildCheckoutTotals(), invalid)
  for (const amount of [-1, -0, 1.5, '6000', null, true, NaN, Infinity, 2 ** 53]) {
    assert.throws(() => buildCheckoutTotals(amount, 6000), invalid)
    assert.throws(() => buildCheckoutTotals(6000, amount), invalid)
  }
})

test('the maximum safe sum is valid but one cent more overflows', () => {
  const max = Number.MAX_SAFE_INTEGER
  assert.equal(buildCheckoutTotals(max - 1, 1).payableCents, max)
  assert.throws(() => buildCheckoutTotals(max, 1), { code: 'ORDER_AMOUNT_OVERFLOW' })
})
