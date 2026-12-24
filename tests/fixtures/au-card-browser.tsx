import { useCallback, useEffect, useLayoutEffect, useRef, useState, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/styles/au-renewal.css'
import '../../src/styles/au-checkout.css'
import '../../src/styles/au-halloween-meringue.css'
import '../../src/styles/au-service-landing.css'
import '../../src/styles/renewal-payment-notice.css'
import '../../src/styles/au-language.css'
import '../../src/styles/au-related-reading.css'
import { AuRedesignHeader, AuRedesignFooter } from '../../src/components/AuRedesignChrome'
import AuRenewalCatalog from '../../src/pages/AuRenewalCatalog'
import { isRenewalBagPath, renewalOrderMode } from '../../src/lib/app-routes'
import { saveCheckoutForRefresh } from '../../src/lib/customer-checkout-draft'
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
import { priceRenewalOrder, RENEWAL_CONTRACT } from '../../appwrite-functions/reservation-api/src/au-renewal'
import { RENEWAL_PICKUP_POLICY_VERSION } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy'

const query = new URLSearchParams(location.search)
const params = { user: query.get('user') || sessionStorage.getItem('fixture-user') || '',
  language: query.get('lang') || sessionStorage.getItem('fixture-language') || 'en' }
if (query.has('lang') && ['en','ko'].includes(params.language)) sessionStorage.setItem('fixture-language',params.language)
const initial = [{ lineId: 'one', offerId: 'almond-triangle-6pack', quantity: 1 }]
const seed = 'fixture-seeded'
if (location.pathname === '/cart' && query.has('seed') && !localStorage.getItem(seed)) {
  for (const owner of ['guest','user:a','user:b','user:c']) {
    const key = scopedCartKey(RENEWAL_CART_KEY, owner)
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, lines: initial }))
  }
  localStorage.setItem(seed, 'yes')
}
if (query.has('blocked')) Object.defineProperty(window, 'indexedDB', {value:{open() { throw Error('Fixture storage denied') }}})
if (query.has('nolocks')) Object.defineProperty(navigator, 'locks', {value:undefined})
const mock = window.mock = {
  calls: [], status: query.get('state') || 'pending', changed: query.has('change'), coupons: 0, consumed: 0,
  disabled: query.has('disabled'), offline: query.has('offline'), closed: false, closedDates: [],
  redirects: 0, invalidAuth: false, now: '2027-01-07T00:00:00Z',
}
// No external navigation, including from header and footer links.
document.addEventListener('click', event => {
  const a = event.target.closest?.('a')
  if (!a) return
  if (a.origin !== location.origin) event.preventDefault()
  if (a.pathname === '/') { event.preventDefault(); location.assign('/cakes') }
}, true)
window.mockRedirect = url => {
  if (url === '/cart' || url === '/reserve') return location.assign(url)
  if (!url.startsWith('https://checkout.stripe.com/c/pay/cs_test_')) throw Error('unsafe redirect')
  mock.redirects++
  if (mock.testing) return
  const dialog = document.createElement('dialog')
  dialog.style.cssText = 'max-width:90%;padding:24px;color:#1f5a46;border:1px solid;border-radius:12px'
  const ko = document.documentElement.lang === 'ko'
  dialog.textContent = ko ? '테스트 전용 · 실제 결제 없음' : 'Local test only · No real payment'
  for (const paid of [true,false]) {
    const button = document.createElement('button')
    button.style.cssText = 'display:block;padding:14px;margin-top:12px;width:100%'
    button.textContent = paid ? (ko ? '결제 완료 시연' : 'Simulate paid return') : (ko ? '취소 시연' : 'Simulate cancellation')
    button.onclick = () => {
      const back = new URL('/cart', location.origin)
      if (paid) localStorage.setItem('fixture-paid:' + params.user, mock.attempt)
      back.searchParams.set('checkout', paid ? 'success' : 'cancel')
      back.searchParams.set('state', paid ? 'paid' : 'pending')
      if (params.user) back.searchParams.set('user', params.user)
      location.assign(back)
    }
    dialog.append(button)
  }
  document.body.append(dialog)
  dialog.showModal()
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
  if (action === 'renewal-health' && mock.offline) throw Error('Fixture offline')
  if (action === 'create-cake') {
    if (mock.waitCreate) await new Promise(resolve => { mock.releaseCreate = resolve })
    if (mock.lostWrite) throw Error('Response unavailable')
    if (mock.priceError) {
      mock.priceError = false
      return { responseStatusCode:409, responseBody:JSON.stringify({ok:false,code:'ALMOND_PRICE_CHANGED'}) }
    }
    if (data.promoCode && data.promoCode !== 'FOXKIWI7Q2MK') return {responseStatusCode:400,responseBody:JSON.stringify({ok:false,code:'PROMO_CODE_INVALID'})}
    if (data.promoCode) mock.coupons++
    mock.submitted = data.orderLines
    mock.validInput = data.customerName === 'Test Name' && data.customerPhone === '0491570006' &&
      data.customerEmail === 'test@example.invalid' && data.privacyConsent && data.website === ''
  }
  let result
  if (action === 'admin-checkout-reconcile') {
    const row = adminRows.find(row => row.$id === data.requestId)
    Object.assign(row, { checkoutState: 'refunded', refundedCents: 6000 })
    result = { creation: 'bound', checkoutState: 'refunded', payableCents: 6000, refundedCents: 6000, balanceCents: 0 }
  } else if (action === 'admin-checkout-update') {
    if (Object.keys(data.changes).some(key => !['adminMemo','status'].includes(key))) throw Error('unexpected write')
    Object.assign(adminRows.find(row => row.$id === data.requestId), data.changes)
    result = { updated: true }
  } else if (action === 'renewal-health') result = { enabled: !mock.closed, stripeCheckoutEnabled: !mock.disabled, closedDates: mock.closedDates,
    contractVersion: RENEWAL_CONTRACT, pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
    preordersEnabled: true, weekendApproved: true, serverNow: mock.now }
  else if (action === 'lookup-cake') result = { ...window.mockLookup, checkoutMethod: 'stripe', checkoutState: mock.status,
    paymentStatus: ['paid','partially_refunded','refunded'].includes(mock.status) ? '입금확인' : '입금대기' }
  else if (action === 'checkout-guest-access') result = { requestId: crypto.randomUUID(), checkoutGuestToken: 'G'.repeat(43) }
  else if (action === 'create-cake' && !('checkout' in data)) {
    mock.transfer = true
    if (params.user ? customerAccount !== 'link' : !!customerAccount) mock.invalidAuth = true
    const q = priceRenewalOrder(data.orderLines, {
      now: new Date(mock.now), ...(data.promoCode && {reviewCoupon:{rewardPercent:5}}),
    })
    result = { ...q, contractVersion:data.contractVersion, orderLines:q.lines, orderLineCount:q.lines.length,
      productId:q.lines[0].productId, quantity:q.lines[0].quantity, reservationNumber:'MOCK-TRANSFER',
      pickupDate:data.pickupDate, pickupTime:data.pickupTime, totalPrice:q.totalPriceCents/100 }
  } else {
    if (params.user ? customerAccount !== 'link' || checkoutGuestToken : customerAccount || checkoutGuestToken !== 'G'.repeat(43)) mock.invalidAuth = true
    const id = 'a'.repeat(32)
    if (action === 'create-cake') {
      if (data.checkout?.method !== 'stripe' || data.checkout.version !== 1 || data.checkout.fulfilment !== 'pickup') throw Error('Expected card')
      const q = priceRenewalOrder(data.orderLines, {now:new Date(mock.now),
        ...(data.promoCode && {reviewCoupon:{rewardPercent:5}})})
      mock.price = mock.changed ? q.totalPriceCents - 300 : q.totalPriceCents
      result = { id: data.requestId, reservationNumber: 'MOCK-' + (params.user || 'guest'), status: '예약신청',
        paymentStatus: '입금대기', totalPriceCents: mock.price,
        checkout: { ...data.checkout, status: 'pending', attemptId: id, attemptNumber: 1, currency: 'AUD', deliveryFeeCents: 0, payableCents: mock.price } }
    }
    if (action === 'checkout-status') {
      if (!query.has('state') && !mock.testing && localStorage.getItem('fixture-paid:' + params.user) === data.requestId) mock.status = 'paid'
      if (mock.status === 'unknown') throw Error('unavailable')
      if (mock.wait) await new Promise(resolve => { mock.release = resolve })
      result = mock.status === 'uncertain' ? { status: 'pending', checkoutState: 'checking' } : { status: mock.status }
    }
    if (action === 'checkout-retry') {
      mock.status = 'pending'
      result = { status: 'pending', attemptId: 'b'.repeat(32), attemptNumber: 2 }
    }
    if (action === 'checkout-start') {
      mock.attempt = data.requestId
      mock.secondAttempt = data.attemptId === 'b'.repeat(32)
      result = { status: 'pending', sessionId: 'cs_test_local', url: 'https://checkout.stripe.com/c/pay/cs_test_local' }
    }
  }
  if (!result) throw Error('Unexpected action')
  return { responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result }) }
}

export function Contents({ language, setLanguage }) {
  const cart = useCart()
  const [path, setPath] = useState(location.pathname)
  const [promo, setPromo] = useState(query.has('reward') ? 'FOXKIWI7Q2MK' : '')
  useEffect(() => {
    const update = () => setPath(location.pathname)
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  function navigate(page) {
    history.pushState(null, '', '/' + page)
    setPath(location.pathname)
    window.scrollTo(0, 0)
  }
  useLayoutEffect(() => {
    mock.offerCoupon = () => setPromo('FOXKIWI7Q2MK')
    mock.lines = cart.renewalLines
    mock.quantities = cart.renewalLines.map(line => line.quantity)
    mock.add = async () => {
      await cart.addRenewal(initial)
      await cart.addRenewal([{ lineId: 'two', offerId: 'cupcake-half-dozen', quantity: 1 }])
    }
  }, [cart])
  if (path === '/lookup') return <LookupPage language={language} setLanguage={setLanguage} navigate={() => {}} cartItemCount={0} />
  return <>
    <AuRedesignHeader cartItemCount={cart.itemCount}/>
    {isRenewalBagPath(path)
      ? <AuRenewalBag mode={renewalOrderMode(path)} onNavigate={navigate} onResume={() => setPath(location.pathname)}
        initialPromoCode={promo} onInitialPromoConsumed={() => { mock.consumed++; setPromo('') }}
        settings={{ ...DEFAULT_SETTINGS, bankName:'BSB 000000', bankAccount:'Account 000001', accountHolder:'TEST ONLY · DO NOT TRANSFER' }}/>
      : <AuRenewalCatalog path={path}/>}
    <AuRedesignFooter pickupOnPage />
  </>
}
export function TestApp() {
  const [user, setUser] = useState(params.user)
  const [language, choose] = useState(params.language)
  const capture = useRef(null)
  const registerCheckout = useCallback(reader => {
    capture.current = reader
    return () => { if (capture.current === reader) capture.current = null }
  }, [])
  const setLanguage = useCallback(next => {
    sessionStorage.setItem('fixture-language', next)
    choose(next)
  }, [])
  function signIn() {
    const draft = capture.current?.()
    if (draft) {
      const href = saveCheckoutForRefresh(sessionStorage, draft, location.href)
      if (href) history.replaceState(null, '', href)
    }
    sessionStorage.setItem('fixture-user','fixture')
    mock.switchUser('fixture')
  }
  useLayoutEffect(() => { document.documentElement.lang = language }, [language])
  useLayoutEffect(() => {
    mock.switchUser = value => { params.user = value; setUser(value) }
    mock.language = setLanguage
  }, [setLanguage])
  if (location.pathname === '/admin-fixture') return <AdminReservationsPage navigate={() => {}} />
  const state = user ? { status: 'authenticated', identity: { userId: user, loginEmail: user + '@example.invalid',
    profile: { name: 'Test Name', phone: '0491570006', contactEmail: 'test@example.invalid' } } } : { status: 'guest' }
  return <CustomerAccountContext.Provider value={{ ...disabledCustomerAccount, enabled: true, state, registerCheckout, openSignIn: signIn }}>
    <AuLanguageContext.Provider value={{ language, setLanguage }}>
      <CartProvider><div className="app-shell au-redesign-shell"><Contents language={language} setLanguage={setLanguage} /></div></CartProvider>
    </AuLanguageContext.Provider>
  </CustomerAccountContext.Provider>
}
createRoot(document.getElementById('root')!).render(<StrictMode><TestApp /></StrictMode>)
