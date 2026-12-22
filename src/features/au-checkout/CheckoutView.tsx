import { amount, type Contact, type OrderView } from './model'

type CheckoutProps = OrderView & {
  contact: Contact
  onContact: (contact: Contact) => void
  canSubmit: boolean
  onPayment: () => void
}

export function CheckoutView({ language, contact, onContact, quote, totalCents, feePending, canSubmit, onPayment }: CheckoutProps) {
  const ko = language === 'ko'
  const enabled = canSubmit && !!quote
  return (
    <form className="au-contact" autoComplete="off" onSubmit={event => {
      event.preventDefault()
      if (enabled) onPayment()
    }}>
      <h2>{ko ? '연락처' : 'Contact'}</h2>
      <label>{ko ? '이메일' : 'Email'}
        <input type="email" name="email" value={contact.email}
          onChange={event => onContact({ ...contact, email: event.target.value })} />
      </label>
      <label>{ko ? '이름' : 'Full name'}
        <input name="name" value={contact.name}
          onChange={event => onContact({ ...contact, name: event.target.value })} />
      </label>
      <label>{ko ? '호주 휴대전화' : 'Australian mobile'}
        <input type="tel" name="phone" value={contact.phone}
          onChange={event => onContact({ ...contact, phone: event.target.value })} />
      </label>
      <button className="au-primary" disabled={!enabled} type="submit">
        {ko ? '결제 미리보기' : 'Preview payment'}{!feePending && ' · ' + amount(totalCents)}
      </button>
    </form>
  )
}
