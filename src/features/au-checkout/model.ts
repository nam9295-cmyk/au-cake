import type { RenewalQuote } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { formatDiscountValue } from '../../lib/custom-cake-ui'
import type { Language } from '../../lib/i18n'

export type Contact = { email: string, name: string, phone: string }
export type OrderView = { language: Language, quote: RenewalQuote | null, totalCents: number }

// Use the storefront's integer-cent formatter with the compact Australian dollar prefix.
export const amount = (cents: number) => 'A$' + formatDiscountValue(cents)
