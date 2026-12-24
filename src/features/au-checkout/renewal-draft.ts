import type { CustomerCheckoutDraft } from '../../lib/customer-account-types'
import { readCustomerCart, type CartOwner } from '../../lib/customer-cart-storage'
import type { RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import {
  checkoutCartSignature, clearCheckoutDraft, readCheckoutResume, restoreCheckoutDraft, saveCheckoutDraft,
  type CheckoutResume,
} from '../../lib/customer-checkout-draft'

const pointer = (owner: CartOwner) => 'verygood-au-order-return-v1:' + owner

// A storage event may still be queued when a sign-in or submission begins.
export function currentBagSignature(owner: CartOwner, lines: readonly RenewalSelection[]) {
  const signature = checkoutCartSignature('renewal', owner)
  const current = readCustomerCart(localStorage, owner)
  if (current.cakeReselectionLines.length || JSON.stringify(current.renewalLines) !== JSON.stringify(lines)) throw Error('AUTH_DRAFT_UNAVAILABLE')
  return signature
}

function checkedReturn(owner: CartOwner, result: CheckoutResume): CheckoutResume {
  if (!('draft' in result)) return result
  if (result.draft.kind !== 'renewal') return { status: 'invalid' }
  // Old v1 drafts with no owner are guest drafts. A matching signature alone
  // never gives a new account permission to use the guest's contact fields.
  if ((result.draft.cartOwner ?? 'guest') !== owner) return { status: 'cart-changed', draft: result.draft }
  return result
}

/** A full OAuth return always takes priority over an earlier same-tab form. */
export function loadOrderDraft(owner: CartOwner): CheckoutResume {
  if (typeof window === 'undefined' || !window.location?.href) return { status: 'missing' }
  if (new URL(window.location.href).searchParams.has('customerResume')) {
    const result = readCheckoutResume('renewal', owner)
    return result.status === 'missing' ? { status: 'invalid' } : checkedReturn(owner, result)
  }
  try {
    const id = sessionStorage.getItem(pointer(owner))
    if (!id) return { status: 'missing' }
    const result = verifyOrderDraft(owner, id)
    if (!('draft' in result) || result.draft.cartOwner !== owner) return { status: 'invalid' }
    return result
  } catch { return { status: 'missing' } }
}

export function verifyOrderDraft(owner: CartOwner, flowId: string): CheckoutResume {
  try {
    const result = restoreCheckoutDraft(sessionStorage, {
      flowId, cartOwner: owner, now: Date.now(), cartSignature: checkoutCartSignature('renewal', owner),
    })
    return checkedReturn(owner, result)
  } catch { return { status: 'invalid' } }
}

// Save only on departure. The pointer carries an opaque flow ID, never form values.
export function rememberOrder(draft: CustomerCheckoutDraft) {
  if (!draft.cartOwner || draft.kind !== 'renewal') return
  try {
    const key = pointer(draft.cartOwner)
    const prior = sessionStorage.getItem(key)
    if (!saveCheckoutDraft(sessionStorage, draft).ok) return
    sessionStorage.setItem(key, draft.flowId)
    if (prior && prior !== draft.flowId) clearCheckoutDraft(sessionStorage, prior)
  } catch { /* Without tab storage the current page still owns its input. */ }
}

export function forgetOrder(owner: CartOwner) {
  try {
    const key = pointer(owner)
    const id = sessionStorage.getItem(key)
    sessionStorage.removeItem(key)
    if (id) clearCheckoutDraft(sessionStorage, id)
  } catch { /* An unavailable pointer cannot authorize restoration. */ }
}

export function clearResumeParameter(toCheckout = false) {
  const url = new URL(window.location.href)
  url.searchParams.delete('customerResume')
  if (toCheckout) url.pathname = '/reserve'
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

export function orderFields(values: FormData) {
  return {
    name: String(values.get('name') ?? ''), phone: String(values.get('phone') ?? ''),
    email: String(values.get('email') ?? ''), note: String(values.get('note') ?? ''),
    promo: String(values.get('promo') ?? ''), privacy: values.get('privacy') === 'on',
  }
}
