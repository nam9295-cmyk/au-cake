import { isFamilyCode, assertFamilyEligible } from './family-campaign.js'
import { ReservationApiError } from './reservation-error.js'

// The marker is a nominal checkout capability, never proof of eligibility.
// In particular, legacy readers cannot silently submit and then lose the receipt.
export function familyOrderInput(input) {
  const family = isFamilyCode(input?.promoCode)
  const marked = input != null && Object.hasOwn(input, 'familyPromoVersion')
  if (family !== marked || (marked && input.familyPromoVersion !== 1)) {
    throw new ReservationApiError('PROMO_CODE_INVALID')
  }
  return family
}

export function assertFamilyOrderEligible(code, now, market = process.env.MARKET) {
  if (market !== 'AU') throw new ReservationApiError('PROMO_CODE_INVALID')
  assertFamilyEligible(code, now)
}
