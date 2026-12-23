import { auPickupLocation } from './au-pickup-location'
import strawberryImages from './strawberry-cake-images.json'
import miniImages from './mini-cake-images.json'
import type { RenewalCard } from '../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { getAuDetailPresentation } from './au-detail-presentation'

// Presentation only: leave the historical catalog and its order contracts intact.
export function renewalDetailPresentation(card: RenewalCard, size?: string, finish?: string, pickupDate?: string) {
  if (!['lemon', 'gateau-loaf', 'brownie-whole', 'gateau-cupcakes', 'almond', 'smore'].includes(card.id)) return null
  const original = getAuDetailPresentation(card.href.split('?')[0].split('/').at(-1)!)
  if (!original) return null
  const location = auPickupLocation(pickupDate)
  const collection = location.closure ? 'in Sydney' : `at ${location.address}`
  if (card.id === 'brownie-whole') return {
    ...original,
    title: card.en,
    ...(size === '4in' ? {
      gallery: [...(finish === 'vanilla-fresh-cream' ? ['mini-cream', 'mini-basic'] : ['mini-basic', 'mini-cream']), ...original.gallery],
      imageOverrides: { 'mini-basic': miniImages['basque-mini'], 'mini-cream': miniImages['basque-on-cream-mini'] },
    } : {}),
    ...(finish === 'vanilla-fresh-cream-strawberries' ? {
      gallery: ['cream-strawberry', 'strawberry', ...original.gallery],
      imageOverrides: { 'cream-strawberry': strawberryImages['basque-cream-strawberry'], strawberry: strawberryImages['basque-strawberry'] },
    } : {}),
    editionTitle: 'Basic, Vanilla Fresh Cream Or Cream + Strawberries',
    editions: original.editions?.slice(0, 2).map((edition, index) => index === 1
      ? { ...edition, title: 'Vanilla Fresh Cream', body: 'Choose vanilla fresh cream or cream + strawberries using the options above. The surcharge depends on cake size.' }
      : edition),
    packagingNote: `Your cake is prepared for pre-arranged collection ${collection}.`,
  }
  return {
    ...original,
    title: card.en,
    packagingNote: card.id === 'gateau-loaf'
      ? `Your loaf is prepared for pre-arranged collection ${collection}.`
      : original.packagingNote || `Collection ${collection}.`,
  }
}
