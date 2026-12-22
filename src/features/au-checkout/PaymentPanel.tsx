import type { Language } from '../../lib/i18n'
import type { Method } from './checkout'

export function PaymentPanel({ language, method, onMethod, offerCard = true, cardHint, transferLabel }: {
  language: Language, method: Method, transferLabel?: string, offerCard?: boolean, cardHint?: string, onMethod: (method: Method) => void
}) {
  const ko = language === 'ko'
  return <fieldset className="au-payment">
    <legend>{ko ? '결제 방법' : 'Payment'}</legend>
    <div className="au-options">
      {offerCard && <label>
        <input type="radio" name="payment" value="stripe" checked={method === 'card'} onChange={() => onMethod('card')} />
        <span>{ko ? '카드 결제 (Stripe)' : 'Card via Stripe'}
          {cardHint && <small>{cardHint}</small>}
        </span>
      </label>}
      <label>
        <input type="radio" name="payment" value="transfer" checked={method === 'transfer'} onChange={() => onMethod('transfer')} />
        <span>{transferLabel ?? (ko ? 'PayID / 계좌 이체' : 'PayID / Bank transfer')}
          <small>{ko ? '요청을 보낸 후 송금 방법이 표시됩니다.' : 'Get instructions after sending your request.'}</small>
        </span>
      </label>
    </div>
  </fieldset>
}
