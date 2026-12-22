import { priceRenewalOrder, type RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { CheckoutDraft, Method, PromoStatus } from '../../features/au-checkout/checkout'

export const blankDraft: CheckoutDraft = {
  name: '', email: '', phone: '', touched: {}, member: false, recipient: '', mobile: '',
  note: '', promo: '', checkPromo: false, method: 'card', privacy: false, acceptedPrice: false, attempted: false,
}

export function toggleMember(draft: CheckoutDraft) {
  const next = { ...draft, member: !draft.member }
  const profile = next.member ? { name: 'Preview Member', email: 'member@example.invalid', phone: '0491 570 006' } : blankDraft
  for (const field of ['email', 'name', 'phone'] as const) {
    if (!draft.touched[field]) next[field] = profile[field]
  }
  return next
}

export function previewPromo(lines: RenewalSelection[], now: Date, code: string, check: boolean) {
  const normalized = code.trim().toUpperCase()
  let status: PromoStatus = normalized ? (check ? 'invalid' : 'pending') : 'none'
  if (lines.length && check && normalized === 'DEMO10') {
    try {
      const quote = priceRenewalOrder(lines, { now, localPreview: true, reviewCoupon: { rewardPercent: 10 } })
      status = 'verified'
      return { status, quote }
    } catch (error) {
      if (!(error instanceof Error && error.message === 'PROMO_CODE_INVALID')) throw error
    }
  }
  return { status, quote: null }
}

export const paymentCases = ['Card', 'Price changed', 'Checking', 'Cancelled', 'Expired', 'Transfer'] as const
export type PaymentCase = typeof paymentCases[number]
export type PaymentState = 'form' | 'handoff' | 'checking' | 'cancelled' | 'expired' | 'paid' | 'transfer'

export function previewPayment(method: Method) {
  return method === 'card' ? 'handoff' : 'transfer'
}
