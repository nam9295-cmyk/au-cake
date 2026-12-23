import { getSydneyDateValue as sydneyDateValue } from './class-campaign.js'
import {
  activeAuClosureWindow, ARTARMON_FROM, ARTARMON_MAP_EMBED_URL, auBookingLocation,
} from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'

export {
  ARTARMON_ADDRESS, ARTARMON_FROM, ARTARMON_MAP_URL, ARTARMON_MAP_EMBED_URL,
} from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'

const MELROSE_MAP_URL = 'https://www.google.com/maps/place/Pulse+-+Melrose+Park/@-33.8091415,151.0642826,17z/data=!3m1!4b1!4m6!3m5!1s0x6b12a5a1148ce8e5:0x33e80579f801d234!8m2!3d-33.809146!4d151.0668575!16s%2Fg%2F11kq00n62q?entry=ttu&g_ep=EgoyMDI2MDYyOS4wIKXMDSoASAFQAw%3D%3D'
const MELROSE_MAP_EMBED_URL = 'https://www.google.com/maps?q=Pulse%20-%20Melrose%20Park%2C%201%20Bundil%20Blvd%2C%20Melrose%20Park%20NSW%202114&output=embed'

// Resolve displayed information only. Never migrate a reservation or its saved pickup date.
export function auPickupLocation(date = sydneyDateValue()) {
  const location = auBookingLocation(date)
  const artarmon = location.suburb === 'Artarmon'
  return {
    ...location,
    area: location.suburb + ', NSW',
    mapUrl: artarmon ? location.mapUrl : MELROSE_MAP_URL,
    mapEmbedUrl: artarmon ? ARTARMON_MAP_EMBED_URL : MELROSE_MAP_EMBED_URL,
    closure: activeAuClosureWindow(date),
  }
}

// During the relocation pause, undated marketing pages describe the next pickup site.
// Booking and receipt views must always use auPickupLocation with the actual date.
export function storefrontPickupLocation(today = sydneyDateValue()) {
  const current = auPickupLocation(today)
  return current.closure?.endDate === '2026-12-31' ? auPickupLocation(ARTARMON_FROM) : current
}
