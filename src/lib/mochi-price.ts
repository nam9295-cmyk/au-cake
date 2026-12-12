import { MOCHI_FLAVOURS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { Language } from './i18n'

const minimum = Math.min(...MOCHI_FLAVOURS.map(flavour => flavour.priceCents))
const amount = (minimum / 100).toFixed(2)

export function mochiStartingPrice(language: Language) {
  return language === 'ko' ? `개당 AUD ${amount}부터` : `From AUD ${amount} each`
}
