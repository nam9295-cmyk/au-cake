import { useSyncExternalStore } from 'react'
import { amount, type OrderView } from './model'
import { options, photo, productLabel } from './products'

export type SummaryProps = OrderView & { bagHref: string, onBag?: () => void, extraRow?: React.ReactNode, estimated?: boolean, adjustment?: number }

const wide = () => window.matchMedia('(min-width: 960px)')
function subscribe(update: () => void) {
  const media = wide()
  media.addEventListener('change', update)
  return () => media.removeEventListener('change', update)
}

export function OrderSummary({ language, quote, totalCents, extraRow, estimated, adjustment, bagHref, onBag }: SummaryProps) {
  const desktop = useSyncExternalStore(subscribe, () => wide().matches, () => false)
  if (!quote) return null
  const ko = language === 'ko'
  const title = ko ? '주문 내역' : 'Order summary'
  const count = quote.orderItemCount
  const row = (label: string, cents: number) =>
    <div className="au-between"><span>{label}</span><span>{cents < 0 && '−'}{amount(Math.abs(cents))}</span></div>
  return <aside className="au-summary">
    <details open={desktop}>
      <summary>{title} · {count}{ko ? '개' : count === 1 ? ' item' : ' items'} · {estimated && (ko ? '예상 금액 ' : 'Estimated total ')}{amount(totalCents)}</summary>
      <div className="au-breakdown">
        <h2>{title}</h2>
        {quote.lines.map(line => <div className="au-between" key={line.selection.lineId}>
          <img alt="" width="52" height="52" src={photo(line.selection)} />
          <div>{productLabel(line.productId, language)} × {line.quantity}<small>{options(line, language)}</small></div>
          <span>{amount(line.subtotalCents)}</span>
        </div>)}
        {row(ko ? '상품 소계' : 'Subtotal', quote.subtotalCents)}
        {!!quote.individualPackagingPieces && row(ko ? '포장비' : 'Packaging', quote.individualPackagingFeeCents)}
        {!!quote.discountCents && row(ko ? '적용된 할인' : estimated ? 'Item discount' : 'Verified discount', -quote.discountCents)}
        {!!adjustment && row(ko ? '가격 조정' : 'Price adjustment', -adjustment)}
        {extraRow}
        <div className="au-total" aria-live="polite">{row(estimated ? (ko ? '예상 금액' : 'Estimated total') : (ko ? '합계' : 'Total'), totalCents)}</div>
        <small>{ko ? '해당하는 경우 GST 포함' : 'Includes GST where applicable.'}</small>
        <a href={bagHref} onClick={onBag ? event => { event.preventDefault(); onBag() } : undefined}>{ko ? '장바구니 수정' : 'Edit bag'}</a>
      </div>
    </details>
  </aside>
}
