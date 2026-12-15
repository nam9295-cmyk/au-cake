import { useLayoutEffect, useState, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/styles/au-renewal.css'
import '../../src/styles/renewal-payment-notice.css'
import { CartProvider, useCart } from '../../src/CartProvider'
import { AuLanguageContext } from '../../src/lib/au-language'
import { CustomerAccountContext, disabledCustomerAccount } from '../../src/lib/customer-account-context'
import { DEFAULT_SETTINGS } from '../../src/lib/constants'
import { AdminReservationsPage } from '../../src/AdminReservationsPage'
import { account, databases, functions } from '../../src/lib/appwrite'
import { RENEWAL_CART_KEY } from '../../src/lib/renewal-cart'
import { scopedCartKey } from '../../src/lib/customer-cart-storage'
import AuRenewalBag from '../../src/pages/AuRenewalBag'
import { LookupPage } from '../../src/pages/LookupPage'
import { RENEWAL_CONTRACT } from '../../appwrite-functions/reservation-api/src/au-renewal'
import { RENEWAL_PICKUP_POLICY_VERSION } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy'

const query = new URLSearchParams(location.search)
const params = { user: query.get('user') || '', language: query.get('lang') || 'en' }
const initial = [{ lineId: 'one', offerId: 'almond-triangle-6pack', quantity: 1 }]
for (const owner of ['guest','user:a','user:b','user:c']) {
  const key = scopedCartKey(RENEWAL_CART_KEY, owner)
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, lines: initial }))
}
const mock = window.mock = {
  calls: [], status: query.get('state') || 'pending', price: query.has('change') ? 5700 : 6000,
  redirects: 0, invalidAuth: false,
}
window.mockRedirect = url => {
  if (!url.startsWith('https://checkout.stripe.com/c/pay/cs_test_')) throw Error('unsafe redirect')
  mock.redirects++
}
const adminRows = ['pending','paid','expired','partially_refunded','refunded','needs_reconciliation'].map((state, i) => ({
  ...window.mockCardRow, $id: crypto.randomUUID(), reservationNumber: 'FIXTURE-' + i, checkoutState: state,
  paymentStatus: ['pending','expired'].includes(state) ? '입금대기' : '입금확인',
  refundedCents: state === 'partially_refunded' ? 3500 : state === 'refunded' ? 6000 : 0,
}))
account.get = async () => ({ email: 'admin@example.invalid', status: true })
databases.listDocuments = async args => ({ documents: args.collectionId === 'reservations' ? adminRows : [] })
databases.getDocument = async (_, __, id) => ({ ...adminRows.find(row => row.$id === id) })
functions.createExecution = async ({ body }) => {
  const { action, data, customerAccount, checkoutGuestToken } = JSON.parse(body)
  mock.calls.push(action)
  let result
  if (action === 'admin-checkout-reconcile') {
    const row = adminRows.find(row => row.$id === data.requestId)
    Object.assign(row, { checkoutState: 'refunded', refundedCents: 6000 })
    result = { creation: 'bound', checkoutState: 'refunded', payableCents: 6000, refundedCents: 6000, balanceCents: 0 }
  } else if (action === 'admin-checkout-update') {
    if (Object.keys(data.changes).some(key => !['adminMemo','status'].includes(key))) throw Error('unexpected write')
    Object.assign(adminRows.find(row => row.$id === data.requestId), data.changes)
    result = { updated: true }
  } else if (action === 'renewal-health') result = { enabled: true, stripeCheckoutEnabled: !query.has('disabled'),
    contractVersion: RENEWAL_CONTRACT, pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
    preordersEnabled: true, weekendApproved: true, serverNow: '2026-12-15T00:00:00Z' }
  else if (action === 'lookup-cake') result = { ...window.mockLookup, checkoutMethod: 'stripe', checkoutState: mock.status,
    paymentStatus: ['paid','partially_refunded','refunded'].includes(mock.status) ? '입금확인' : '입금대기' }
  else if (action === 'checkout-guest-access') result = { requestId: crypto.randomUUID(), checkoutGuestToken: 'G'.repeat(43) }
  else if (action === 'create-cake' && !data.checkout && query.has('transfer')) {
    const { checkoutMethod, checkoutState, ...receipt } = window.mockLookup
    if (checkoutMethod !== 'stripe' || checkoutState !== 'pending') throw Error('Unexpected fixture')
    result = receipt
  } else {
    if (params.user ? customerAccount !== 'link' || checkoutGuestToken : customerAccount || checkoutGuestToken !== 'G'.repeat(43)) mock.invalidAuth = true
    const id = 'a'.repeat(32)
    if (action === 'create-cake') {
      if (data.checkout?.method !== 'stripe') throw Error('Expected card')
      result = { id: data.requestId, reservationNumber: 'MOCK-' + (params.user || 'guest'), status: '예약신청',
        paymentStatus: '입금대기', totalPriceCents: mock.price,
        checkout: { ...data.checkout, status: 'pending', attemptId: id, attemptNumber: 1, currency: 'AUD', deliveryFeeCents: 0, payableCents: mock.price } }
    }
    if (action === 'checkout-status') {
      if (mock.status === 'unknown') throw Error('unavailable')
      if (mock.wait) await new Promise(resolve => { mock.release = resolve })
      result = mock.status === 'uncertain' ? { status: 'pending', checkoutState: 'checking' } : { status: mock.status }
    }
    if (action === 'checkout-retry') {
      mock.status = 'pending'
      result = { status: 'pending', attemptId: 'b'.repeat(32), attemptNumber: 2 }
    }
    if (action === 'checkout-start') {
      mock.secondAttempt = data.attemptId === 'b'.repeat(32)
      result = { status: 'pending', sessionId: 'cs_test_local', url: 'https://checkout.stripe.com/c/pay/cs_test_local' }
    }
  }
  if (!result) throw Error('Unexpected action')
  return { responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result }) }
}

export function Contents({ language, setLanguage }) {
  const cart = useCart()
  useLayoutEffect(() => {
    mock.quantities = cart.renewalLines.map(line => line.quantity)
    mock.add = async () => {
      await cart.addRenewal(initial)
      await cart.addRenewal([{ lineId: 'two', offerId: 'cupcake-half-dozen', quantity: 1 }])
    }
  }, [cart])
  return location.pathname === '/lookup'
    ? <LookupPage language={language} setLanguage={setLanguage} navigate={() => {}} cartItemCount={0} />
    : <AuRenewalBag settings={{ ...DEFAULT_SETTINGS, bankName: 'BSB 000000', bankAccount: 'Account 000001', accountHolder: 'Example' }} />
}
export function TestApp() {
  const [user, setUser] = useState(params.user)
  const [language, setLanguage] = useState(params.language)
  useLayoutEffect(() => {
    mock.switchUser = value => { params.user = value; setUser(value) }
    mock.language = setLanguage
  }, [])
  if (location.pathname === '/admin-fixture') return <AdminReservationsPage navigate={() => {}} />
  const state = user ? { status: 'authenticated', identity: { userId: user, loginEmail: user + '@example.invalid',
    profile: { name: 'Test Name', phone: '0491570006', contactEmail: 'test@example.invalid' } } } : { status: 'guest' }
  return <CustomerAccountContext.Provider value={{ ...disabledCustomerAccount, enabled: true, state }}>
    <AuLanguageContext.Provider value={{ language, setLanguage }}>
      <CartProvider><div className="au-redesign-shell"><Contents language={language} setLanguage={setLanguage} /></div></CartProvider>
    </AuLanguageContext.Provider>
  </CustomerAccountContext.Provider>
}
createRoot(document.getElementById('root')!).render(<StrictMode><TestApp /></StrictMode>)
