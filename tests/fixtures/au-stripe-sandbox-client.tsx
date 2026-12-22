import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/styles/au-renewal.css'
import '../../src/styles/au-checkout.css'
import { renewalOrderMode } from '../../src/lib/app-routes'
import '../../src/styles/renewal-payment-notice.css'
import { CartProvider, useCart } from '../../src/CartProvider'
import { AuLanguageContext } from '../../src/lib/au-language'
import { CustomerAccountContext, disabledCustomerAccount } from '../../src/lib/customer-account-context'
import type { CustomerAuthState } from '../../src/lib/customer-account-types'
import type { Language } from '../../src/lib/i18n'
import { DEFAULT_SETTINGS } from '../../src/lib/constants'
import { AdminReservationsPage } from '../../src/AdminReservationsPage'
import { account, databases, functions } from '../../src/lib/appwrite'
import { RENEWAL_CART_KEY } from '../../src/lib/renewal-cart'
import { scopedCartKey } from '../../src/lib/customer-cart-storage'
import AuRenewalBag from '../../src/pages/AuRenewalBag'
import { LookupPage } from '../../src/pages/LookupPage'

const root = document.getElementById('root')!
const run = root.dataset.run
// A stopped process has no orders. Never attach its saved guest grant to a new server.
Object.assign(window, { sandboxOpen: (name: string, version: number) =>
  window.indexedDB.open(name + '-' + run, version) })
const admin = location.pathname === '/admin'
const selected = sessionStorage.getItem('sandbox-user')
const customer = selected === 'member-a' || selected === 'member-b' ? selected : 'guest'
const user = admin ? 'admin-a' : customer
const initial = [{ lineId: 'one', offerId: 'almond-triangle-6pack', quantity: 1 }]
const key = scopedCartKey(RENEWAL_CART_KEY, customer === 'guest' ? 'guest' : `user:${customer}`)
if (!admin && location.pathname === '/cart' && !localStorage.getItem(key) && !localStorage.getItem('sandbox-seed:' + key)) {
  localStorage.setItem(key, JSON.stringify({ version: 1, lines: initial }))
  localStorage.setItem('sandbox-seed:' + key, '1')
}

function api(path: string, body?: string) {
  return fetch(path, { method: body ? 'POST' : 'GET', body, credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-AU-Sandbox-User': user, 'X-AU-Market': 'AU' } })
}
Object.assign(functions, {
  async createExecution({ functionId, body }: { functionId: string; body: string }) {
    if (!['reservation-notification', 'reservation-api'].includes(functionId)) throw Error('Unsupported function')
    const response = await api(functionId === 'reservation-notification' ? '/api/mail' : '/api/reservation', body)
    return { status: 'completed', responseStatusCode: response.status, responseBody: await response.text() }
  },
})
async function reservations() {
  const response = await api('/api/admin')
  if (!admin || !response.ok) throw Error('Local admin only')
  return (await response.json()).documents as Record<string, unknown>[]
}
Object.assign(account, { async get() {
  if (!admin) throw Error('Local admin only')
  return { email: 'admin@example.invalid', status: true }
} })
Object.assign(databases, {
  async listDocuments({ collectionId, queries = [] }: { collectionId: string; queries?: string[] }) {
    let documents = collectionId === 'reservations' ? await reservations() : []
    for (const raw of queries) {
      const { method, attribute, values } = JSON.parse(raw)
      if (method === 'equal') documents = documents.filter(row => values.includes(row[attribute]))
      if (method === 'cursorAfter') documents = documents.slice(documents.findIndex(row => row.$id === values[0]) + 1)
      if (method === 'limit') documents = documents.slice(0, values[0])
    }
    return { documents, total: documents.length }
  },
  async getDocument(_: string, collection: string, id: string) {
    if (collection !== 'reservations') throw Error('Local reservations only')
    return (await reservations()).find(row => row.$id === id)
  },
  async updateDocument(_: string, collection: string, id: string, changes: unknown) {
    if (collection !== 'reservations') throw Error('Local reservations only')
    const response = await api('/api/admin', JSON.stringify({ id, changes }))
    if (!response.ok) throw Error('Update denied')
    return response.json()
  },
})

export function Bar() {
  const cart = useCart()
  return <nav style={{ display: 'flex', flexWrap: 'wrap', padding: 12, gap: 14, alignItems: 'center',
    background: '#fff2bb', color: '#312518', position: 'relative', zIndex: 1000, font: '14px system-ui' }}>
    <strong>AU Sandbox · Test data only</strong>
    <a href="/cart">Cart</a><a href="/lookup">Lookup</a><a href="/admin">Admin</a>
    <a href="/kr">KR</a><a href="/api/sandbox-inspector" target="_blank" rel="noreferrer">Inspector</a>
    {admin ? 'admin-a' : <>
      {['guest', 'member-a', 'member-b'].map(id => <button key={id} disabled={id === customer} onClick={() => {
        sessionStorage.setItem('sandbox-user', id)
        location.assign(location.pathname)
      }}>{id}</button>)}
      {location.pathname === '/cart' && <button disabled={!cart.ready}
        onClick={() => cart.addRenewal([{ ...initial[0], lineId: crypto.randomUUID() }])}>+ A$60 pack</button>}
    </>}
  </nav>
}

export function Sandbox() {
  const [language, choose] = useState<Language>(sessionStorage.getItem('sandbox-language') === 'ko' ? 'ko' : 'en')
  function setLanguage(next: Language) {
    sessionStorage.setItem('sandbox-language', next)
    choose(next)
  }
  const state: CustomerAuthState = customer === 'guest' ? { status: 'guest' } : {
    status: 'authenticated', identity: { userId: customer, loginEmail: customer + '@example.invalid',
      profile: { version: 1, language, name: 'Test Name', phone: '0491570006', contactEmail: customer + '@example.invalid' } },
  }
  return <CustomerAccountContext.Provider value={{ ...disabledCustomerAccount, enabled: true, state }}>
    <AuLanguageContext.Provider value={{ language, setLanguage }}>
      <CartProvider>
        <Bar />
        {admin ? <AdminReservationsPage navigate={() => {}} /> : <div className="au-redesign-shell">
          <button style={{ position: 'relative', zIndex: 1000 }} onClick={() => setLanguage(language === 'ko' ? 'en' : 'ko')}>
            {language === 'ko' ? 'English' : '한국어'}
          </button>
          {location.pathname === '/lookup'
            ? <LookupPage language={language} setLanguage={setLanguage} navigate={() => {}} cartItemCount={0} />
            : <AuRenewalBag mode={renewalOrderMode(location.pathname)} settings={{ ...DEFAULT_SETTINGS, bankName: 'BSB 000000', bankAccount: 'Account 000001', accountHolder: 'Example' }} />}
        </div>}
      </CartProvider>
    </AuLanguageContext.Provider>
  </CustomerAccountContext.Provider>
}
createRoot(root).render(<Sandbox />)
