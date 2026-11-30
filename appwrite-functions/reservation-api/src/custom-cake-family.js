import { familyOrderInput } from './family-order-input.js'
import { assertFamilyEligible } from './family-campaign.js'
import { customCakeFamilyDiscountCents } from './custom-cake-discount.js'
import { ReservationApiError } from './reservation-error.js'
import { normalizeCustomCakeV1Request } from './cake-order-input.js'
import { buildCustomCakeV1Data } from './cake-order-data.js'

// Keep the historical wire parser and all its other exact-key checks intact.
// The code, not its case or presentation marker, belongs in the fingerprint.
export function normalizeFamilyCustomRequest(value) {
  if (!familyOrderInput(value)) throw new ReservationApiError('PROMO_CODE_INVALID')
  const { familyPromoVersion: _marker, ...wire } = value
  return normalizeCustomCakeV1Request({ ...wire, promoCode: '1SFAMILY' })
}

// Applied only to a fresh automatic quote computed from immutable price facts.
// Never recalculate from yesterday's discounted known/final total.
export function applyCustomFamilyDiscount(quote, lines) {
  if (quote.manualDiscount || quote.cakeDiscountCents || Object.hasOwn(quote, 'familyDiscountCents')) {
    throw new ReservationApiError('PROMO_CODE_INVALID')
  }
  const discount = customCakeFamilyDiscountCents(quote.knownTotalCents, quote.figurineExtraCents, lines)
  if (discount === null) throw new ReservationApiError('INVALID_REQUEST')
  const net = quote.knownTotalCents - discount
  return { ...quote, familyDiscountCents: discount, knownTotalCents: net, finalTotalCents: quote.isFinalQuote ? net : null }
}

export function buildFamilyCustomData(request, options) {
  assertFamilyEligible(request.promoCode, options.now)
  const built = buildCustomCakeV1Data({ ...request, promoCode: '' }, options)
  built.request.familyPromoVersion = 1 // immutable original intent without storing coupon text
  built.creationResponse.quote = applyCustomFamilyDiscount(built.creationResponse.quote, built.request.lines)
  built.lookupResponse.quote = structuredClone(built.creationResponse.quote)
  return built
}
