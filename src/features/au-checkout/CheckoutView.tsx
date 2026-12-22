import type { ReactNode } from 'react'
import { ActionBar } from './Controls'
import { amount, type Contact } from './model'
import { checkoutErrors, type CheckoutDraft, type PromoStatus } from './checkout'
import { OrderSummary, type SummaryProps } from './OrderSummary'
import { PaymentPanel } from './PaymentPanel'

type CheckoutProps = SummaryProps & {
  draft: CheckoutDraft
  onDraft: (draft: CheckoutDraft) => void
  onMember: () => void
  fulfilment: ReactNode
  canSubmit: boolean
  choose?: string
  onChoose: () => void
  onPayment: () => void
  promoStatus: PromoStatus
}

export function CheckoutView(props: CheckoutProps) {
  const { language, draft, onDraft, totalCents, adjustment, canSubmit, choose, onPayment, promoStatus } = props
  const ko = language === 'ko'
  const errors = checkoutErrors(draft, promoStatus, !!adjustment, language)
  const update = (patch: Partial<CheckoutDraft>) => onDraft({ ...draft, ...patch })
  const error = (key: keyof CheckoutDraft) => (draft.attempted || (key === 'promo' && promoStatus === 'invalid')) &&
    errors[key] ? <small className="au-error" id={'error-' + key} role="alert">{errors[key]}</small> : null
  const attributes = (key: keyof CheckoutDraft) => ({
    name: key, 'aria-invalid': !!error(key), 'aria-describedby': error(key) ? 'error-' + key : undefined,
  })
  const contact = (key: keyof Contact, label: string, type: string, autoComplete: string) =>
    <label>{label}
      <input {...attributes(key)} type={type} required autoComplete={autoComplete} value={draft[key]}
        maxLength={key === 'name' ? 80 : 120} onChange={event => update({
          [key]: event.target.value, touched: { ...draft.touched, [key]: true },
        })} />
      {error(key)}
    </label>
  const action = draft.method === 'card' ? (ko ? 'Stripe 결제 계속' : 'Continue to Stripe') : (ko ? '요청 보내기' : 'Send request')
  return (
    <form className="au-checkout-form" noValidate onSubmit={event => {
      event.preventDefault()
      if (!canSubmit || !props.quote) return
      const invalid = Object.keys(errors)
      if (invalid.length) {
        update({ attempted: true })
        const form = event.currentTarget
        for (const key of invalid) {
          const fold = form.querySelector('[name="' + key + '"]')?.closest('details')
          if (fold) fold.open = true
        }
        const first = form.elements.namedItem(invalid[0])
        if (first instanceof HTMLElement) first.focus()
        return
      }
      onPayment()
    }}>
      <OrderSummary {...props} />
      <div className="au-fields">
        <section className="au-contact">
          <div className="au-between"><h2>{ko ? '연락처' : 'Contact'}</h2>
            <button className="au-text" type="button" onClick={props.onMember}>
              {draft.member ? (ko ? '비회원으로 전환' : 'Switch to guest') : (ko ? '로그인으로 자동 입력' : 'Sign in to fill your details')}
            </button>
          </div>
          <small>{ko ? '시연용 정보만 입력해 주세요.' : 'Please use fictional details only.'}</small>
          {contact('email', ko ? '이메일' : 'Email', 'email', 'email')}
          {contact('name', ko ? '이름' : 'Full name', 'text', 'name')}
          {contact('phone', ko ? '호주 휴대전화' : 'Australian mobile', 'tel', 'tel')}
        </section>
        {props.fulfilment}
        <section>
          <details className="au-fold">
            <summary>{ko ? '다른 분이 수령합니다' : 'Someone else will receive it'}{draft.recipient && <small>{draft.recipient}</small>}</summary>
            <small>{ko ? '미리보기 전용' : 'Preview only'}</small>
            <label>{ko ? '받는 분 성함' : 'Recipient name'}
              <input {...attributes('recipient')} autoComplete="off" value={draft.recipient} onChange={e => update({ recipient: e.target.value })} />
              {error('recipient')}
            </label>
            <label>{ko ? '받는 분 휴대전화' : 'Recipient mobile'}
              <input {...attributes('mobile')} type="tel" autoComplete="off" value={draft.mobile} onChange={e => update({ mobile: e.target.value })} />
              {error('mobile')}
            </label>
          </details>
          <details className="au-fold">
            <summary>{ko ? '주문 메모' : 'Order note'}{draft.note && <small>{draft.note.slice(0, 48)}{draft.note.length > 48 && '…'}</small>}</summary>
            <label>{ko ? '요청 사항' : 'Note for the store'}
              <textarea {...attributes('note')} rows={3} value={draft.note} onChange={e => update({ note: e.target.value })} />
              {error('note')}
            </label>
          </details>
          <details className="au-fold">
            <summary>{ko ? '프로모션 코드' : 'Promo code'}
              {draft.promo && <small>{draft.promo} · {promoStatus === 'verified' ? (ko ? '할인 적용' : 'Verified')
                : promoStatus === 'invalid' ? (ko ? '사용 불가' : 'Unavailable') : (ko ? '확인 전' : 'Pending')}</small>}
            </summary>
            <label>{ko ? '할인 코드' : 'Discount code'}
              <input {...attributes('promo')} autoComplete="off" value={draft.promo} maxLength={80}
                onChange={e => update({ promo: e.target.value, checkPromo: false, acceptedPrice: false })} />
              {error('promo')}
            </label>
            <button type="button" disabled={!draft.promo.trim()} onClick={() => update({ checkPromo: true, acceptedPrice: false })}>
              {ko ? '코드 확인' : 'Check code'}
            </button>
            <small role="status">{promoStatus === 'verified' ? (ko ? '대상 상품 10% 할인 적용' : 'Verified · 10% off eligible items')
              : (ko ? '예시 코드 DEMO10 · 확인 전까지 할인되지 않습니다.' : 'Try DEMO10. No discount until verified.')}</small>
          </details>
        </section>
        <PaymentPanel language={language} method={draft.method} onMethod={method => update({ method })} />
        {!!adjustment && <div className="au-change" role="alert" aria-live="assertive">
          <h2>{ko ? '결제 금액 변경' : 'Price changed'}</h2>
          <strong>{amount(totalCents + adjustment)} → {amount(totalCents)}</strong>
          <p>{ko ? '매장 할인 적용' : 'Store discount applied'} · −{amount(adjustment)}</p>
          <label className="au-check">
            <input type="checkbox" {...attributes('acceptedPrice')} checked={draft.acceptedPrice}
              onChange={event => update({ acceptedPrice: event.target.checked })} />
            {ko ? '변경 금액에 동의합니다.' : 'I accept the revised total.'}
          </label>
          {error('acceptedPrice')}
        </div>}
        <section className="au-consent">
          <label className="au-check">
            <input {...attributes('privacy')} type="checkbox" required checked={draft.privacy} onChange={e => update({ privacy: e.target.checked })} />
            {ko ? '이 요청을 처리하기 위한 개인정보 사용에 동의합니다.' : 'I agree to the use of my details to process this request.'}
          </label>
          {error('privacy')}
          <details className="au-fold"><summary>{ko ? '이용 약관 및 개인정보 안내' : 'Terms & privacy'}</summary>
            <p>{ko ? '시연용이며 실제 주문은 접수되지 않습니다. 새로고침하면 입력한 정보가 지워집니다.'
              : 'This preview creates no order or payment. Reloading clears your entries.'}</p>
          </details>
          <small>{ko ? '매장 예약 확정은 별도로 안내됩니다.' : 'Your booking will be confirmed separately.'}</small>
        </section>
        <a href="#/cart">{ko ? '장바구니로 돌아가기' : 'Back to bag'}</a>
      </div>
      <ActionBar>
        {choose ? <button key="choose" type="button" className="au-primary" onClick={props.onChoose}>{choose}</button>
          : <button key="submit" type="submit" className="au-primary" disabled={!canSubmit}>
            {action} · {amount(totalCents)}
          </button>}
      </ActionBar>
    </form>
  )
}
