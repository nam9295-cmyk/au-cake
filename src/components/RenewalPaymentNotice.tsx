import type { CardState, StoreSettings } from '../lib/types'
import { BankAccountBox } from './BankAccountBox'

type Props = {
  settings: StoreSettings
  language: 'en' | 'ko'
  checkoutMethod?: 'stripe'
  customerName?: string
  payableCents?: number
  // Kept for existing receipt callers; payment references use the customer's name.
  reservationNumber?: string
}

export function CardStatus({ state, booking, language }: { state: CardState; booking: string; language: 'ko' | 'en' }) {
  const ko = language === 'ko'
  if (state === 'needs_reconciliation') return ko
    ? '결제 확인이 필요합니다. 다시 결제하지 말고 매장에 문의해 주세요.'
    : 'Please contact the store so we can check your payment. Do not pay again.'
  if (state === 'partially_refunded') return ko ? '카드 결제 금액이 부분 환불됐어요.' : 'Your card payment was partially refunded.'
  if (state === 'refunded') return ko ? '카드 결제 금액이 전액 환불됐어요.' : 'Your card payment was fully refunded.'
  if (state === 'paid') {
    if (booking === '예약확정') return ko ? '결제가 완료되고 예약이 확정됐어요.' : 'Payment received. Your booking is confirmed.'
    if (booking !== '예약신청') return ko ? '결제 완료' : 'Payment received'
    return ko ? '결제가 완료됐어요. 매장에서 예약을 확인하고 있어요.' : "Payment received. We're reviewing your booking."
  }
  if (state === 'expired') return ko ? '카드 결제 시간이 만료됐어요.' : 'Your card payment session has expired.'
  return ko ? '카드 결제 대기' : 'Card payment pending'
}

export function RenewalPaymentNotice({ settings, language, customerName, checkoutMethod, payableCents }: Props) {
  const korean = language === 'ko'
  if (checkoutMethod === 'stripe') return <section className="renewal-payment-notice" aria-live="polite">
    <p>{korean ? '최종 금액을 확인한 뒤 Stripe에서 카드로 결제합니다. 예약은 매장에서 확인한 후 확정됩니다.'
      : 'Review your total and pay by card on Stripe. The store will confirm your booking separately.'}</p>
  </section>
  const hasBankAccount = [settings.bankName, settings.bankAccount, settings.accountHolder]
    .every(value => typeof value === 'string' && value.trim().length > 0)
  const reference = customerName?.trim() || (korean ? '예약자 이름' : 'name on the booking')

  return (
    <section className="renewal-payment-notice" aria-label={korean ? '결제 및 예약 확정 안내' : 'Payment and booking confirmation'}>
      <p>
        <strong>{korean ? '지금은 결제되지 않습니다.' : 'No payment is taken now.'}</strong>{' '}
        {korean
          ? '주문 접수 이메일에서 결제 안내를 확인해 주세요.'
          : 'Check your order-received email for payment instructions.'}
      </p>
      <p>
        {korean
          ? '이메일 안내에 따라 PayID 또는 계좌이체 중 한 가지 방법으로 한 번만 입금해 주세요. 이미 입금하셨다면 다시 보내지 않으셔도 됩니다.'
          : 'Pay once using either PayID or bank transfer, following the email instructions. If you have already paid, please do not pay again.'}
      </p>
      <p>
        {korean
          ? '담당자가 입금을 직접 확인한 뒤 최종 결제·예약 확정 이메일을 보내드립니다.'
          : 'We will manually check your payment, then send your final payment and booking confirmation email.'}
      </p>
      <p><strong>PayID: 0421 567 776</strong></p>
      {hasBankAccount && <BankAccountBox settings={settings} language={language} totalPrice={payableCents === undefined ? undefined : payableCents / 100} />}
      <p className="renewal-transfer-reference">
        <strong>{korean ? '입금자명' : 'Transfer reference'}: {reference}</strong>
        <span>{korean
          ? '입금 시 예약자 이름을 적어 주세요.'
          : 'Use the name on the booking as your transfer reference.'}</span>
      </p>
    </section>
  )
}
