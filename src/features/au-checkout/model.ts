import type { RenewalQuote } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { formatDiscountValue } from '../../lib/custom-cake-ui'
import type { Language } from '../../lib/i18n'

export type Contact = { email: string, name: string, phone: string }
export type OrderView = { language: Language, quote: RenewalQuote | null, totalCents: number, feePending?: boolean }

// Use the storefront's integer-cent formatter with the compact Australian dollar prefix.
export const amount = (cents: number) => 'A$' + formatDiscountValue(cents)

export type PickupChoice = { date: string, time: string }
export type SlotReason = 'lead-time-24h' | 'cut-off' | 'unavailable' | 'preorder' | 'season-ended'
export type SlotState =
  | { kind: 'unset' }
  | { kind: 'provisional', preference: PickupChoice }
  | { kind: 'valid', selection: PickupChoice }
  | { kind: 'invalid', previous: PickupChoice, reason: SlotReason, alternatives: PickupChoice[] }

export type PickupOptions = {
  kind: 'open'
  estimated: boolean
  slot: SlotState
  minDate: string
  dates: string[]
  hasSlots: (date: string) => boolean
  timesFor: (date: string) => string[]
}
export type OrderAvailability =
  | PickupOptions
  | { kind: 'closed', notice: Record<Language, string> }
  | { kind: 'checking' | 'failed' }

export type DeliveryArea = { suburb: string, postcode: string }
type DeliveryQuote = { feeCents: number, windows: string[] }
export type DeliveryDemoPolicy = (area: DeliveryArea) => DeliveryQuote | null
export type DeliveryDemoState = DeliveryArea & (
  | { status: 'pending' | 'ineligible', feeCents: null }
  | { status: 'eligible', address: string, window: string } & DeliveryQuote
)
export type Fulfilment = { pickup?: PickupChoice } & (
  | { mode: 'pickup' }
  | { mode: 'delivery', delivery: DeliveryDemoState }
)
export type FulfilmentMode = Fulfilment['mode']

export function dateLabel(date: string, language: Language) {
  return new Intl.DateTimeFormat(language === 'ko' ? 'ko-KR' : 'en-AU', {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric',
  }).format(new Date(date + 'T00:00:00Z')).replace(',', '')
}

export function timeLabel(time: string, language: Language) {
  if (language === 'ko') return time
  const hour = Number(time.slice(0, 2))
  return (hour % 12 || 12) + time.slice(2) + (hour < 12 ? ' am' : ' pm')
}
