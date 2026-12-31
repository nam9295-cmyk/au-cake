// Appwrite only. Resolve the scheduled day, even when mail is sent after the move.
import { ARTARMON_FROM, auBookingLocation as publicLocation } from './au-renewal-pickup-policy.js'

const streetAddress = '14/108 Reserve Road'
const address = streetAddress + ', Artarmon NSW 2064'
export const ARTARMON_MAP_URL = 'https://www.google.com/maps/search/?api=1&query=' +
  encodeURIComponent(address).replaceAll('%20', '+')
export const artarmonBookingSite = Object.freeze({
  streetAddress, suburb: 'Artarmon', postalCode: '2064', address, mapUrl: ARTARMON_MAP_URL,
})

export const historicalSite = Object.freeze({
  streetAddress: '1 Bundil Blvd',
  suburb: 'Melrose Park',
  postalCode: '2114',
  mapUrl: 'https://maps.app.goo.gl/bSVbF8M5BCdxJeDRA?g_st=iw',
})
export const historicalShortAddress = historicalSite.streetAddress + ', ' + historicalSite.suburb

export function auBookingLocation(date) {
  const site = publicLocation(date)
  return site.suburb === 'Artarmon' ? artarmonBookingSite : {
    ...historicalSite, address: historicalShortAddress + ' NSW ' + historicalSite.postalCode,
  }
}

// Call only after matching the booking phone or checking account ownership.
export function confirmedPickupDirections(row) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.pickupDate) || row.pickupDate < ARTARMON_FROM ||
      !['예약확정', '픽업완료'].includes(row.status) || row.paymentStatus !== '입금확인' ||
      (row.checkoutMethod === 'stripe' && row.checkoutState !== 'paid')) return {}
  const site = auBookingLocation(row.pickupDate)
  return { pickupAddress: site.address, pickupMapUrl: site.mapUrl }
}
