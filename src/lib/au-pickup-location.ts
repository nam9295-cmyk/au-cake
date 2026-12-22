import { sydneyDateValue } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup.js'
import { activeAuClosureWindow } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'

// Public suburb only. Never use this to rewrite a saved reservation's handoff details.
export function auPickupLocation(date = sydneyDateValue()) {
  const suburb = date >= '2027-01-01' ? 'Artarmon' : 'Melrose Park'
  return { suburb, area: suburb + ', NSW', closure: activeAuClosureWindow(date) }
}
