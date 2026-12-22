import { normalizeCustomerPhone } from '../../lib/customer-profile'
import type { Language } from '../../lib/i18n'
import type { Contact } from './model'

export type Method = 'card' | 'transfer'
export type PromoStatus = 'none' | 'pending' | 'invalid' | 'verified'
export type CheckoutDraft = Contact & {
  touched: Partial<Record<keyof Contact, boolean>>
  member: boolean
  recipient: string
  mobile: string
  note: string
  promo: string
  checkPromo: boolean
  method: Method
  privacy: boolean
  acceptedPrice: boolean
  attempted: boolean
}

function mobileValid(value: string) {
  return /^04\d{8}$/.test(normalizeCustomerPhone(value))
}

export function checkoutErrors(draft: CheckoutDraft, promo: PromoStatus, changed: boolean, language: Language) {
  const ko = language === 'ko'
  const errors: Partial<Record<keyof CheckoutDraft, string>> = {}
  const phoneError = ko ? '호주 휴대전화 번호를 입력해 주세요.' : 'Enter an Australian mobile number starting with 04 or +61 4.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) errors.email = ko ? '이메일 주소를 확인해 주세요.' : 'Enter a valid email address.'
  if (draft.name.trim().length < 2) errors.name = ko ? '이름을 입력해 주세요.' : 'Enter your full name.'
  if (!mobileValid(draft.phone)) errors.phone = phoneError
  if (draft.recipient || draft.mobile) {
    if (draft.recipient.trim().length < 2) errors.recipient = ko ? '받는 분의 이름을 입력해 주세요.' : 'Enter the recipient’s name.'
    if (!mobileValid(draft.mobile)) errors.mobile = phoneError
  }
  if (draft.note.length > 1000) errors.note = ko ? '1,000자 이내로 입력해 주세요.' : 'Keep your note under 1,001 characters.'
  if (promo === 'invalid') errors.promo = ko ? '사용할 수 없는 코드입니다. 변경하거나 삭제해 주세요.' : 'Code unavailable for these items. Change or remove it.'
  if (promo === 'pending') errors.promo = ko ? '코드를 확인하거나 삭제해 주세요.' : 'Check your code or clear it to continue.'
  if (changed && !draft.acceptedPrice) errors.acceptedPrice = ko ? '변경된 금액을 확인해 주세요.' : 'Accept the revised total to continue.'
  if (!draft.privacy) errors.privacy = ko ? '주문을 진행하려면 동의해 주세요.' : 'Please give consent to continue.'
  return errors
}
