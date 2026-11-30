import type { CustomCakeStatus, CustomCakeQuote } from './custom-cake-contract.js'
import type { Cents } from './cake-wire-types.js'
import type { Language } from './i18n.js'

export const CUSTOM_CAKE_BASE_PRICES = {
  single: {
    '6in': 15900,
    '8in': 21900,
    '10in': 31900,
  },
  double: {
    '4in+6in': 23900,
    '6in+8in': 33900,
    '8in+10in': 45900,
  },
} as const

export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '-'
  const value = Number.isSafeInteger(cents) && cents >= 0 ? formatDiscountValue(cents) : (cents / 100).toFixed(2)
  return `AUD $${value}`
}

export function formatExtraCents(cents: Cents | null, language: Language = 'en'): string {
  if (cents === null) {
    return language === 'ko' ? '협의 예정 (To be confirmed)' : 'To be confirmed'
  }
  if (cents === 0) {
    return language === 'ko' ? '추가금 없음 (No extra charge)' : 'No extra charge (AUD $0.00)'
  }
  return `+${formatCents(cents)}`
}

export function getStatusInfo(status: CustomCakeStatus, language: Language = 'en'): { label: string; description: string; className: string } {
  switch (status) {
    case 'requested':
      return {
        label: language === 'ko' ? '접수 검토 중' : 'Request Received',
        description: language === 'ko'
          ? '접수가 완료되어 제작 가능 여부와 디자인을 검토 중입니다. (예약 확정 전)'
          : 'Your request has been received and is being reviewed. (Not confirmed yet)',
        className: 'status-badge status-requested',
      }
    case 'quoted':
      return {
        label: language === 'ko' ? '견적 안내' : 'Quote Ready',
        description: language === 'ko'
          ? '디자인/피규어 견적이 산출되었습니다. 내용을 확인하시고 동의해 주세요.'
          : 'Your customized quote is ready. Please review the breakdown.',
        className: 'status-badge status-quoted',
      }
    case 'confirmed':
      return {
        label: language === 'ko' ? '예약 확정' : 'Confirmed',
        description: language === 'ko'
          ? '견적 동의 및 예약이 확정되었습니다. 약속된 날짜에 픽업해 주세요.'
          : 'Your custom cake order is confirmed. See you at pickup!',
        className: 'status-badge status-confirmed',
      }
    case 'completed':
      return {
        label: language === 'ko' ? '픽업 완료' : 'Completed',
        description: language === 'ko'
          ? '케이크 픽업이 완료되었습니다. 특별한 날 되시길 바랍니다.'
          : 'Cake picked up. Thank you for celebrating with us!',
        className: 'status-badge status-completed',
      }
    case 'cancelled':
      return {
        label: language === 'ko' ? '주문 취소' : 'Cancelled',
        description: language === 'ko'
          ? '요청이 취소되었습니다.'
          : 'This request has been cancelled.',
        className: 'status-badge status-cancelled',
      }
    default:
      return {
        label: status,
        description: '',
        className: 'status-badge',
      }
  }
}

/** Parse decimal UI text without floating point money or percentage arithmetic. */
export function parseDiscountValue(input: string): number {
  const text = input.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error('INVALID_CENTS')
  const [whole, fraction = ''] = text.split('.')
  const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_CENTS')
  return Number(value)
}
export function formatQuoteCents(quote: CustomCakeQuote, cents: number | null | undefined): string {
  return quote.manualDiscount && cents !== null && cents !== undefined ? `A$${formatDiscountValue(cents)}` : formatCents(cents)
}
export function formatDiscountValue(value: number): string {
  const integer = BigInt(value)
  return `${integer / 100n}.${String(integer % 100n).padStart(2, '0')}`
}
export function manualDiscountLabel(quote: CustomCakeQuote): string {
  const m = quote.manualDiscount
  return `Special discount${m?.type === 'percentage' ? ` (${m.value / 100}%)` : ''}`
}
