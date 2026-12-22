import { priceRenewalOrder, type RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'

export const scenarios = ['Open', 'Lead time', 'Cut-off', 'Closed', 'Offline', 'Delivery'] as const
export type Scenario = typeof scenarios[number]

export function initialBag(path: string): RenewalSelection[] {
  if (path !== '/cart' && path !== '/reserve') return []
  return ['smore-6', 'pave-chocolate-100g'].map(offerId => ({ lineId: offerId, offerId, quantity: 1 }))
}

export function previewQuote(lines: RenewalSelection[], now = new Date('2027-01-07T10:00:00+11:00')) {
  return lines.length ? priceRenewalOrder(lines, { localPreview: true, now }) : null
}

export function previewPayment(showResult: (completed: boolean) => void) {
  return () => showResult(true)
}
