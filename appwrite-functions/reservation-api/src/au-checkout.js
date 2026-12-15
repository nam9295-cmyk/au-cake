import { ReservationApiError } from './reservation-error.js'
import { safeAmount } from './au-renewal.js'

export function buildCheckoutTotals(totalPriceCents, deliveryFeeCents = 0) {
  safeAmount(totalPriceCents)
  safeAmount(deliveryFeeCents)
  return {
    totalPriceCents,
    deliveryFeeCents,
    payableCents: safeAmount(totalPriceCents + deliveryFeeCents),
  }
}

const pickup = Object.freeze({ version: 1, method: 'stripe', fulfilment: 'pickup' })

export function canonicalCheckout(value) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== 3 ||
      !Object.keys(pickup).every(key => Object.hasOwn(value, key) && value[key] === pickup[key])) {
    throw new ReservationApiError('INVALID_CHECKOUT')
  }
  return pickup
}

export function pickupCheckoutTotals(totalPriceCents) {
  const totals = buildCheckoutTotals(totalPriceCents)
  if (!totals.payableCents) throw new ReservationApiError('CHECKOUT_AMOUNT_INVALID')
  return totals
}
