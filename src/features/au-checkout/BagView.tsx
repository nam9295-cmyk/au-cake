import { renewalProductName } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { amount, type OrderView } from './model'

export function BagView({ language, quote, totalCents, feePending }: OrderView) {
  const ko = language === 'ko'
  if (!quote) return <p>{ko ? '장바구니가 비어 있습니다.' : 'Your bag is empty.'}</p>
  return (
    <section className="au-bag">
      <ul>
        {quote.lines.map(line => (
          <li key={line.selection.lineId}>
            <span>{renewalProductName(line, language)} × {line.quantity}</span>
            <span>{amount(line.totalPriceCents)}</span>
          </li>
        ))}
      </ul>
      <strong aria-live="polite">{feePending ? (ko ? '상품 소계' : 'Subtotal') : (ko ? '합계' : 'Total')} · {amount(totalCents)}</strong>
    </section>
  )
}
