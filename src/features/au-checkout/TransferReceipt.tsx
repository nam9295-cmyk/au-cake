import type { RenewalLine } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { createRenewalOrder } from '../../lib/renewal-client'
import type { StoreSettings } from '../../lib/types'
import type { Language } from '../../lib/i18n'
import { formatAudCents } from '../../lib/utils'
import { AuPickupNotice } from '../../components/AuPickupNotice'
import { RenewalPaymentNotice } from '../../components/RenewalPaymentNotice'
import { options, productLabel } from './products'

export type TransferResult = {
  receipt: Awaited<ReturnType<typeof createRenewalOrder>>
  today: string
  customerName: string
  lines: RenewalLine[]
  cartSaved: boolean
}

export function TransferReceipt({ settings, language, result }: {
  settings: StoreSettings, language: Language, result: TransferResult
}) {
  const { receipt, customerName, lines, cartSaved } = result
  const ko = language === 'ko'
  return <main className="au-checkout au-receipt">
    <h1>{ko ? '예약 요청 접수' : 'Request received'}</h1>
    <strong>{ko ? '예약 번호' : 'Booking number'} · {receipt.reservationNumber}</strong>
    <p>{receipt.pickupDate} · {receipt.pickupTime} (Australia/Sydney)</p>
    <p role="status">{ko ? '입금 확인 대기 · 매장에서 입금 확인 후 예약을 확정합니다.'
      : 'Payment awaiting check · The store will confirm your booking after checking the transfer.'}</p>
    {!cartSaved && <p className="au-notice" role="alert">{ko
      ? '요청은 접수되었으나 장바구니를 업데이트하지 못했습니다. 다시 주문하지 마세요.'
      : 'Your request was received, but your bag could not be updated. Please do not reorder.'}</p>}
    <details>
      <summary>{ko ? '주문 내역' : 'Order summary'}</summary>
      {lines.map(line => <p key={line.selection.lineId}>{productLabel(line.productId, language)} × {line.quantity}
        <small>{options(line, language)}</small></p>)}
      <div className="au-between"><span>{ko ? '상품 소계' : 'Subtotal'}</span>{formatAudCents(receipt.subtotalCents)}</div>
      {receipt.discountCents > 0 && <div className="au-between"><span>{ko ? '할인' : 'Discount'}</span>−{formatAudCents(receipt.discountCents)}</div>}
      {receipt.individualPackagingFeeCents > 0 && <div className="au-between"><span>{ko ? '개별 포장' : 'Packaging'}</span>{formatAudCents(receipt.individualPackagingFeeCents)}</div>}
    </details>
    <div className="au-between"><strong>{ko ? '최종 입금액' : 'Amount to transfer'}</strong><strong>{formatAudCents(receipt.totalPriceCents)}</strong></div>
    <RenewalPaymentNotice settings={settings} language={language} customerName={customerName}
      reservationNumber={receipt.reservationNumber} payableCents={receipt.totalPriceCents} />
    <a href="/lookup">{ko ? '주문 조회' : 'Order lookup'}</a>
    <AuPickupNotice language={language} today={result.today} pickupDate={receipt.pickupDate} />
  </main>
}
