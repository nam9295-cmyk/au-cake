import { ReservationApiError } from './reservation-error.js'

// Sydney midnights: 1 December 2026 inclusive; 1 February 2027 exclusive.
const opensAt = Date.parse('2026-12-01T00:00:00+11:00')
const closesAt = Date.parse('2027-02-01T00:00:00+11:00')

export function isFamilyCode(value) {
  return typeof value === 'string' && /^1SFAMILY$/i.test(value.trim())
}

/** Pass the net product subtotal after built-in pricing, excluding packaging. Classes are not eligible.
 * The checkout rejects any second coupon before applying this discount. */
export function familyDiscountCents(eligibleCents) {
  if (!Number.isSafeInteger(eligibleCents) || eligibleCents < 0) throw new ReservationApiError('ORDER_AMOUNT_OVERFLOW')
  return Math.round(eligibleCents / 10)
}

/** Unlimited reuse. Only the code and server submission Date determine eligibility. */
export function assertFamilyEligible(code, now) {
  assertFamilyEligibleAt(code, now instanceof Date ? now.getTime() : NaN)
}

export function assertFamilyEligibleAt(code, time) {
  if (!isFamilyCode(code) || !Number.isFinite(time) || !(opensAt <= time && time < closesAt)) throw new ReservationApiError('PROMO_CODE_INVALID')
}
