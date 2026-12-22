import type { ReactNode, ComponentProps } from 'react'
import { ActionBar } from './Controls'
import { amount, type Contact } from './model'
import { OrderSummary, type SummaryProps } from './OrderSummary'
import { PaymentPanel } from './PaymentPanel'
import type { Method, PromoStatus } from './checkout'

type Fields = Contact & { note: string, promo: string, privacy: boolean }
type Props = SummaryProps & {
  values: Fields
  onUpdate: (patch: Partial<Fields>) => void
  onBag?: () => void
  formRef?: React.Ref<HTMLFormElement>
  onSubmit: React.SubmitEventHandler<HTMLFormElement>
  onChange?: React.ChangeEventHandler<HTMLFormElement>
  method: Method
  onMethod: (method: Method) => void
  offerCard?: boolean
  canSubmit: boolean
  busy?: boolean
  choose?: string
  onChoose: () => void
  fulfilment: ReactNode
  account: ReactNode
  contactHint?: ReactNode
  otherFields?: ReactNode
  promoHint?: ReactNode
  promoStatus?: PromoStatus
  hidePromo?: boolean
  promoProps?: ComponentProps<'input'>
  cardHint?: string
  transferLabel?: string
  paymentNotice?: ReactNode
  adjustmentNotice?: ReactNode
  terms?: ReactNode
  attributes?: (key: keyof Fields) => ComponentProps<'input'>
  error?: (key: keyof Fields) => ReactNode
}

export function CheckoutView({formRef, ...props}: Props) {
  const { language, values: draft, onUpdate: update, totalCents, canSubmit, choose, promoStatus,
    error = () => null, attributes = name => ({ name }) } = props
  const ko = language === 'ko'
  const contact = (key: keyof Contact, label: string, type: string, autoComplete: string) =>
    <label>{label}
      <input {...attributes(key)} type={type} required autoComplete={autoComplete} value={draft[key]}
        minLength={key === 'name' ? 2 : undefined} maxLength={key === 'name' ? 80 : 120} onChange={event => update({
          [key]: event.target.value,
        })} />
      {error(key)}
    </label>
  const action = props.busy ? (ko ? '접수 중…' : 'Submitting…') : props.method === 'card' ? (ko ? 'Stripe 결제 계속' : 'Continue to Stripe') : (ko ? '요청 보내기' : 'Send request')

  return (
    <form className="au-checkout-form" ref={formRef} noValidate={!!props.error} onSubmit={props.onSubmit} onChange={props.onChange}>
      <OrderSummary {...props} />
      <fieldset className="au-fields" disabled={props.busy}>
        <section className="au-contact">
          <div className="au-between"><h2>{ko ? '연락처' : 'Contact'}</h2>{props.account}</div>
          {props.contactHint}
          {contact('email', ko ? '이메일' : 'Email', 'email', 'email')}
          {contact('name', ko ? '이름' : 'Full name', 'text', 'name')}
          {contact('phone', ko ? '호주 휴대전화' : 'Australian mobile', 'tel', 'tel')}
        </section>
        {props.fulfilment}
        <section>
          {props.otherFields}
          <details className="au-fold">
            <summary>{ko ? '주문 메모' : 'Order note'}{draft.note && <small>{draft.note.slice(0, 48)}{draft.note.length > 48 && '…'}</small>}</summary>
            <label>{ko ? '요청 사항' : 'Note for the store'}
              <textarea name="note" aria-invalid={!!error('note')} maxLength={1000} rows={3} value={draft.note} onChange={e => update({ note: e.target.value })} />
              {error('note')}
            </label>
          </details>
          {!props.hidePromo && <details className="au-fold">
            <summary>{ko ? '프로모션 코드' : 'Promo code'}
              {draft.promo && <small>{draft.promo} · {promoStatus === 'verified' ? (ko ? '할인 적용' : 'Verified')
                : promoStatus === 'invalid' ? (ko ? '사용 불가' : 'Unavailable') : (ko ? '확인 전' : 'Pending')}</small>}
            </summary>
            <label>{ko ? '할인 코드' : 'Discount code'}
              <input {...attributes('promo')} {...props.promoProps} autoComplete="off" value={draft.promo} maxLength={80}
                onChange={e => update({ promo: e.target.value })} />
              {error('promo')}
            </label>
            {props.promoHint}
          </details>}
        </section>
        <PaymentPanel transferLabel={props.transferLabel} language={language} method={props.method} onMethod={props.onMethod} offerCard={props.offerCard} cardHint={props.cardHint} />
        {props.paymentNotice}
        {props.adjustmentNotice}
        <section className="au-consent">
          <label className="au-check">
            <input {...attributes('privacy')} type="checkbox" required checked={draft.privacy} onChange={e => update({ privacy: e.target.checked })} />
            {ko ? '이 요청을 처리하기 위한 개인정보 사용에 동의합니다.' : 'I agree to the use of my details to process this request.'}
          </label>
          {error('privacy')}
          {props.terms}
          <small>{ko ? '매장 예약 확정은 별도로 안내됩니다.' : 'Your booking will be confirmed separately.'}</small>
        </section>
        <a href={props.bagHref} onClick={props.onBag ? event => { event.preventDefault(); props.onBag?.() } : undefined}>{ko ? '장바구니로 돌아가기' : 'Back to bag'}</a>
      </fieldset>
      <ActionBar>
        {choose ? <button key="choose" type="button" className="au-primary" onClick={props.onChoose}>{choose}</button>
          : <button key="submit" type="submit" className="au-primary" disabled={!canSubmit}>
            {action} · {amount(totalCents)}
          </button>}
      </ActionBar>
    </form>
  )
}
