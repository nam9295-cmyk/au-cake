import type { ReactNode } from 'react'
import { CheckoutView } from '../../features/au-checkout/CheckoutView'
import { amount } from '../../features/au-checkout/model'
import { checkoutErrors, type CheckoutDraft, type PromoStatus } from '../../features/au-checkout/checkout'
import { type SummaryProps } from '../../features/au-checkout/OrderSummary'

type CheckoutProps = Omit<SummaryProps, 'bagHref'> & {
  feeCents: number | null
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

export function PreviewCheckout(props: CheckoutProps) {
  const { language, draft, onDraft, totalCents, adjustment, canSubmit, onPayment, promoStatus } = props
  const ko = language === 'ko'
  const errors = checkoutErrors(draft, promoStatus, !!adjustment, language)
  const update = (patch: Partial<CheckoutDraft>) => onDraft({ ...draft, ...patch })
  const error = (key: keyof CheckoutDraft) => (draft.attempted || (key === 'promo' && promoStatus === 'invalid')) &&
    errors[key] ? <small className="au-error" id={'error-' + key} role="alert">{errors[key]}</small> : null
  const attributes = (key: keyof CheckoutDraft) => ({
    name: key, 'aria-invalid': !!error(key), 'aria-describedby': error(key) ? 'error-' + key : undefined,
  })
  const fee = props.feeCents
  return CheckoutView({
    ...props, bagHref: '#/cart', values: draft, method: draft.method, onMethod: method => update({ method }),
    onUpdate: patch => update({ ...patch, ...('promo' in patch ? { checkPromo: false, acceptedPrice: false } : {}), touched: { ...draft.touched, ...Object.fromEntries(Object.keys(patch).map(k => [k, true])) } }),
    extraRow: fee === null ? <p>{ko ? '배송비 미정' : 'Delivery fee pending'}</p> :
      fee > 0 && <div className="au-between"><span>{ko ? '예시 배송비' : 'Sample delivery'}</span><span>{amount(fee)}</span></div>,
    estimated: fee === null, cardHint: ko ? 'Stripe 결제 화면을 시연합니다.' : 'Continue to a simulated Stripe checkout.',
    error, attributes,
    onSubmit: event => {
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
    },
    account: (<button className="au-text" type="button" onClick={props.onMember}>
              {draft.member ? (ko ? '비회원으로 전환' : 'Switch to guest') : (ko ? '로그인으로 자동 입력' : 'Sign in to fill your details')}
            </button>),
    contactHint: <small>{ko ? '시연용 정보만 입력해 주세요.' : 'Please use fictional details only.'}</small>,
    otherFields: (<details className="au-fold">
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
          </details>),
    promoHint: <>
            <button type="button" disabled={!draft.promo.trim()} onClick={() => update({ checkPromo: true, acceptedPrice: false })}>
              {ko ? '코드 확인' : 'Check code'}
            </button>
            <small role="status">{promoStatus === 'verified' ? (ko ? '대상 상품 10% 할인 적용' : 'Verified · 10% off eligible items')
              : (ko ? '예시 코드 DEMO10 · 확인 전까지 할인되지 않습니다.' : 'Try DEMO10. No discount until verified.')}</small>
    </>,
    terms: (<details className="au-fold"><summary>{ko ? '이용 약관 및 개인정보 안내' : 'Terms & privacy'}</summary>
            <p>{ko ? '시연용이며 실제 주문은 접수되지 않습니다. 새로고침하면 입력한 정보가 지워집니다.'
              : 'This preview creates no order or payment. Reloading clears your entries.'}</p>
          </details>),
    adjustmentNotice: !!adjustment && (<div className="au-change" role="alert" aria-live="assertive">
          <h2>{ko ? '결제 금액 변경' : 'Price changed'}</h2>
          <strong>{amount(totalCents + adjustment)} → {amount(totalCents)}</strong>
          <p>{ko ? '매장 할인 적용' : 'Store discount applied'} · −{amount(adjustment)}</p>
          <label className="au-check">
            <input type="checkbox" {...attributes('acceptedPrice')} checked={draft.acceptedPrice}
              onChange={event => update({ acceptedPrice: event.target.checked })} />
            {ko ? '변경 금액에 동의합니다.' : 'I accept the revised total.'}
          </label>
          {error('acceptedPrice')}
        </div>),
  })
}
