import { CHRISTMAS_GIFT_SET_SINGLE, RENEWAL_OFFERS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'

export function giftSetLabel(id: string, ko: boolean) {
  const count = RENEWAL_OFFERS[id].pieces
  return ko ? `${count}세트` : count === 1 ? '1 Set' : `${count} Sets`
}

export function giftSetPhoto(id: string) {
  return '/products/christmas-gift-set/' + (id === CHRISTMAS_GIFT_SET_SINGLE ? 'studio-1' : 'studio-bulk')
}
