// Appwrite only. Resolve the scheduled day, even when mail is sent after the move.
import { auBookingLocation as publicLocation } from './au-renewal-pickup-policy.js'
export { ARTARMON_MAP_URL } from './au-renewal-pickup-policy.js'

export const historicalSite = Object.freeze({
  streetAddress: '1 Bundil Blvd',
  suburb: 'Melrose Park',
  postalCode: '2114',
  mapUrl: 'https://maps.app.goo.gl/bSVbF8M5BCdxJeDRA?g_st=iw',
})
export const historicalShortAddress = historicalSite.streetAddress + ', ' + historicalSite.suburb

export function auBookingLocation(date) {
  const site = publicLocation(date)
  return site.suburb === 'Artarmon' ? site : {
    ...historicalSite, address: historicalShortAddress + ' NSW ' + historicalSite.postalCode,
  }
}
