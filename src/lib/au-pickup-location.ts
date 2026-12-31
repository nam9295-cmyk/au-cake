import type { PickupDirections } from './types.js'
import { getSydneyDateValue as sydneyDateValue } from './class-campaign.js'
import {
  activeAuClosureWindow, ARTARMON_FROM, ARTARMON_MAP_EMBED_URL, auBookingLocation,
} from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'

export {
  ARTARMON_ADDRESS, ARTARMON_FROM, ARTARMON_MAP_URL, ARTARMON_MAP_EMBED_URL,
} from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'

// Resolve displayed information only. Never migrate a reservation or its saved pickup date.
export function auPickupLocation(date = sydneyDateValue()) {
  const location = auBookingLocation(date)
  const artarmon = location.suburb === 'Artarmon'
  return {
    ...location,
    area: location.suburb + ', NSW',
    mapEmbedUrl: artarmon ? ARTARMON_MAP_EMBED_URL : '',
    closure: activeAuClosureWindow(date),
  }
}

// During the relocation pause, undated marketing pages describe the next pickup site.
// Booking and receipt views must always use auPickupLocation with the actual date.
export function storefrontPickupLocation(today = sydneyDateValue()) {
  const current = auPickupLocation(today)
  return current.closure?.endDate === '2026-12-31' ? auPickupLocation(ARTARMON_FROM) : current
}

// Accept only a Google Maps search for the same server-provided address.
// Older verified lookups may supply an address without a link.
export function readPickupDirections({ pickupAddress, pickupMapUrl }: Record<string, unknown>): PickupDirections {
  if (pickupAddress === undefined && pickupMapUrl === undefined) return {}
  if (typeof pickupAddress !== 'string' || !pickupAddress.trim() || pickupAddress.length > 256)
    throw Error('INVALID_CUSTOMER_RESPONSE')
  const address = pickupAddress.trim()
  if (pickupMapUrl === undefined) return { pickupAddress: address }
  const expected = 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query: address })
  if (pickupMapUrl !== expected) throw Error('INVALID_CUSTOMER_RESPONSE')
  return { pickupAddress: address, pickupMapUrl: expected }
}
