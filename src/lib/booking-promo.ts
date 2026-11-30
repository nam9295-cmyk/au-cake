// Recognition selects the AU write contract only. It never establishes eligibility,
// calculates a price, or changes the identity of a booking request.
export function bookingPromoFields(value: string, market: 'AU' | 'KR') {
  // Only fold ASCII letters; Unicode lookalikes must not become redeemable.
  const promoCode = value.trim().replace(/[a-z]/g, letter => letter.toUpperCase())
  if (promoCode === '1SFAMILY') {
    if (market !== 'AU') throw new Error('PROMO_CODE_INVALID')
    return { promoCode, familyPromoVersion: 1 as const }
  }
  return { promoCode: market === 'AU' ? promoCode : value }
}
