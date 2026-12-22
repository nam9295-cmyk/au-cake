import type { DeliveryDemoPolicy } from '../../features/au-checkout/model'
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

export const mochi: RenewalSelection = {
  lineId: 'demo-mochi', offerId: 'mochi', mode: 'singles', quantity: 1,
  flavourCounts: { strawberry: 1, green_grape: 0, mango: 0, yakgwa: 0, banana: 0, butter_redbean: 0, nama_chocolate: 0 },
}

export const deliveryDemo: DeliveryDemoPolicy = ({ suburb, postcode }) =>
  suburb.trim().toLowerCase() === 'chatswood' && postcode.trim() === '2067'
    ? { feeCents: 800, windows: ['8 Jan · 14:00–16:00', '9 Jan · 10:00–12:00'] }
    : null

export function scenarioTime(scenario: Scenario, afterCutOff: boolean) {
  if (scenario === 'Closed') return new Date('2026-12-22T10:00:00+11:00')
  if (scenario === 'Lead time') return new Date('2027-01-07T14:00:00+11:00')
  if (scenario === 'Cut-off') return new Date(afterCutOff ? '2027-01-07T20:00:00+11:00' : '2027-01-07T19:59:00+11:00')
  return new Date('2027-01-07T10:00:00+11:00')
}
