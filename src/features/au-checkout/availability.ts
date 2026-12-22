import type { RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import {
  hasRenewalPickupSlot, renewalPickupSlots, sydneyDateValue, validateRenewalPickup,
  type RenewalPickupPolicy,
} from '../../../appwrite-functions/reservation-api/src/au-renewal-pickup.js'
import { activeAuClosureWindow } from '../../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import type {
  DeliveryArea, DeliveryDemoPolicy, DeliveryDemoState, Fulfilment, FulfilmentMode,
  OrderAvailability, PickupChoice, SlotReason, SlotState,
} from './model'

type Settings = 'checking' | 'failed' | (RenewalPickupPolicy & { enabled: boolean })

// An empty array bypasses general-item timing rules in the shared validator.
const general: RenewalSelection[] = [{ lineId: 'estimate', offerId: 'smore-6', quantity: 1 }]

// Advance a Sydney calendar label without applying the browser's local UTC offset.
function calendarDay(today: string, offset: number) {
  const date = new Date(today + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function reasonFor(error: unknown, lines: RenewalSelection[], date: string, today: string): SlotReason {
  if (!(error instanceof Error)) return 'unavailable'
  switch (error.message) {
    case 'PREORDER_NOT_OPEN': return 'preorder'
    case 'SEASONAL_PRODUCT_ENDED': return 'season-ended'
    case 'PICKUP_TIME_TOO_SOON':
      if (lines.some(line => line.offerId === 'mochi' || line.offerId === 'cookie-six')) return 'lead-time-24h'
      if (date === calendarDay(today, 1)) return 'cut-off'
  }
  return 'unavailable'
}

export function pickupAvailability(
  lines: RenewalSelection[], now: Date, settings: Settings, choice?: PickupChoice,
): OrderAvailability {
  if (typeof settings === 'string') return { kind: settings }
  const closure = activeAuClosureWindow(now)
  if (closure || !settings.enabled) {
    return { kind: 'closed', notice: closure?.notice ?? {
      en: 'Online ordering is paused.', ko: '온라인 주문이 일시 중단되었습니다.',
    } }
  }

  const estimated = !lines.length
  const items = estimated ? general : lines
  const today = sydneyDateValue(now)
  const timesFor = (date: string) => renewalPickupSlots(items, date, now, settings)
  const dates: string[] = []
  // A bounded list for the picker, independent of the validator's booking horizon.
  for (let day = 0; day < 60 && dates.length < 12; day++) {
    const date = calendarDay(today, day)
    if (hasRenewalPickupSlot(items, date, now, settings)) dates.push(date)
  }

  let slot: SlotState = { kind: 'unset' }
  if (choice) {
    try {
      validateRenewalPickup(items, choice.date, choice.time, now, settings)
      slot = estimated ? { kind: 'provisional', preference: choice } : { kind: 'valid', selection: choice }
      if (!dates.includes(choice.date)) dates.push(choice.date)
    } catch (error) {
      const reason = reasonFor(error, items, choice.date, today)
      const alternatives: PickupChoice[] = []
      for (const date of dates) {
        if (date < choice.date) continue
        const times = timesFor(date).filter(time => date > choice.date || time > choice.time)
        alternatives.push(...times.slice(0, 2).map(time => ({ date, time })))
        if (alternatives.length) break
      }
      if (!alternatives.length && dates.length) {
        const date = dates.at(-1)!
        alternatives.push({ date, time: timesFor(date).at(-1)! })
      }
      slot = { kind: 'invalid', previous: choice, reason, alternatives }
    }
  }
  return { kind: 'open', estimated, slot, dates, timesFor }
}

// Preview only. No area, price or delivery schedule is enabled without an injected demo policy.
export function pendingDelivery({ suburb, postcode }: DeliveryArea): DeliveryDemoState {
  return { suburb, postcode, status: 'pending', feeCents: null }
}

export function checkDelivery({ suburb, postcode }: DeliveryArea, policy: DeliveryDemoPolicy): DeliveryDemoState {
  const quote = policy({ suburb, postcode })
  return quote
    ? { suburb, postcode, ...quote, status: 'eligible', address: '', window: '' }
    : { suburb, postcode, status: 'ineligible', feeCents: null }
}

export function switchMode(state: Fulfilment, mode: FulfilmentMode): Fulfilment {
  if (state.mode === mode) return state
  const pickup = state.pickup
  return mode === 'pickup' ? { mode, pickup }
    : { mode, pickup, delivery: pendingDelivery({ suburb: '', postcode: '' }) }
}

export function fulfilmentReady(state: Fulfilment, availability: OrderAvailability) {
  if (availability.kind !== 'open' || availability.estimated) return false
  if (state.mode === 'pickup') return availability.slot.kind === 'valid'
  const { delivery } = state
  return delivery.status === 'eligible' && !!delivery.address.trim() && delivery.windows.includes(delivery.window)
}
