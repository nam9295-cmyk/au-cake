import { useEffect, useMemo, useState } from 'react'
import { RENEWAL_NAV } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import type { RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { Menu } from './Menu'
import { ProductView } from '../../features/au-checkout/ProductView'
import { cardFor, cards, defaultItem, orderTotal, productPath, removeGroup, replaceGroup } from '../../features/au-checkout/products'
import { BagView } from '../../features/au-checkout/BagView'
import { CheckoutView } from '../../features/au-checkout/CheckoutView'
import { FulfilmentBar } from '../../features/au-checkout/FulfilmentBar'
import { fulfilmentReady, pendingDelivery, pickupAvailability, switchMode } from '../../features/au-checkout/availability'
import { amount, type Fulfilment } from '../../features/au-checkout/model'
import type { Language } from '../../lib/i18n'
import {
  deliveryDemo, initialBag, mochi, previewPayment, previewQuote, scenarios, scenarioTime, type Scenario,
} from './fixtures'

const readPath = () => window.location.hash.slice(1) || '/cakes'
const emptyContact = { email: '', name: '', phone: '' }

export function PreviewApp() {
  const [route, setPath] = useState(readPath)
  const [path, editId] = route.split(/(?:&|[?])edit=/)
  const [editingTime, setEditingTime] = useState(false)
  const [needsReview, setNeedsReview] = useState(false)
  const [limit, setLimit] = useState(false)
  const [revision, setRevision] = useState(0)
  const [lines, setLines] = useState(() => initialBag(path))
  const [contact, setContact] = useState(emptyContact)
  const [language, setLanguage] = useState<Language>('en')
  const [scenario, setScenario] = useState<Scenario>('Open')
  const [fulfilment, setFulfilment] = useState<Fulfilment>({ mode: 'pickup' })
  const [afterCutOff, setAfterCutOff] = useState(false)
  const [offline, setOffline] = useState(false)
  const [completed, setCompleted] = useState(false)

  useEffect(() => {
    function navigate() {
      setPath(readPath())
      setEditingTime(false)
      setLimit(false)
      setCompleted(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  function changeScenario(next: Scenario) {
    setCompleted(false)
    setOffline(next === 'Offline')
    if (next === 'Offline') return
    setScenario(next)
    setAfterCutOff(false)
    setFulfilment(next === 'Delivery' ? {
      mode: 'delivery', pickup: fulfilment.pickup,
      delivery: pendingDelivery({ suburb: 'Chatswood', postcode: '2067' }),
    } : switchMode(fulfilment, 'pickup'))
  }

  function reset() {
    setLines(initialBag(path))
    setRevision(n => n + 1)
    setNeedsReview(false)
    setEditingTime(false)
    setLimit(false)
    if (editId) window.location.hash = path
    setContact(emptyContact)
    setScenario('Open')
    setFulfilment({ mode: 'pickup' })
    setAfterCutOff(false)
    setOffline(false)
    setCompleted(false)
  }

  const ko = language === 'ko'
  const bag = path === '/cart'
  const checkout = path === '/reserve'
  const card = cards.find(item => item.href === path || productPath(item) === path ||
    (item.id === 'mochi' && path === '/cakes/mochi'))
  const editing = card && (needsReview && editId === 'changed' && card.id === 'pave' ? defaultItem('pave-cake', 'replacement-' + revision)
    : lines.find(line => line.lineId === editId && card.offers.includes(line.offerId)))
  const hasMochi = lines.some(line => line.lineId === mochi.lineId)
  const now = useMemo(() => scenarioTime(scenario, afterCutOff), [scenario, afterCutOff])
  const quote = useMemo(() => previewQuote(lines, now), [lines, now])
  const pickup = fulfilment.pickup
  const availability = useMemo(() => {
    // Include the viewed offer for timing only. No product is added by navigation.
    const items = card ? [...lines, { lineId: 'detail', offerId: card.offers[0], quantity: 1 }] : lines
    return pickupAvailability(items, now, offline ? 'failed' : {
      enabled: true, preordersEnabled: true,
    }, pickup)
  }, [lines, card, now, offline, pickup])
  const fee = fulfilment.mode === 'delivery' ? fulfilment.delivery.feeCents : 0
  const totalCents = orderTotal(quote, fulfilment)
  const order = { language, quote, totalCents, feePending: fee === null }
  const ready = fulfilmentReady(fulfilment, availability)
  const error = limit ? (ko ? '주문 가능한 수량을 초과했습니다.' : 'This exceeds the order limit. Reduce the quantity.') : undefined
  function update(next: RenewalSelection[]) {
    try {
      previewQuote(next, now)
    } catch {
      setLimit(true)
      return false
    }
    setLimit(false)
    setLines(next)
    setCompleted(false)
    return true
  }
  const actions = {
    onQuantity: (id: string, quantity: number) => update(lines.map(line => line.lineId === id ? { ...line, quantity } : line)),
    onRemove: (id: string) => {
      if (id === 'changed' && needsReview) setNeedsReview(false)
      else update(removeGroup(lines, id))
    },
    onEdit: (id: string) => {
      const target = cardFor(id === 'changed' ? 'pave-cake' : lines.find(l => l.lineId === id)!.offerId)!
      const href = productPath(target)
      window.location.hash = href + (href.includes('?') ? '&' : '?') + 'edit=' + id
    },
  }
  const choose = fulfilment.mode === 'pickup' ? (ko ? '픽업 시간 선택' : 'Choose pickup time')
    : (ko ? '배송 지역 확인' : 'Check delivery area')
  const action = quote && !needsReview && availability.kind === 'open' ? {
    label: ready ? (ko ? '주문서' : 'Checkout') + ' · ' + amount(totalCents) : choose,
    run: () => { if (ready) window.location.hash = '/reserve'; else setEditingTime(true) },
  } : undefined
  const closed = availability.kind === 'closed'
  const heading = bag ? (ko ? '장바구니' : 'Your bag') : checkout ? (ko ? '주문서' : 'Checkout')
    : card?.[language] ?? RENEWAL_NAV.find(item => item.href === '/cakes')![language]

  const summary = <FulfilmentBar compact={!!card || bag || checkout} editing={editingTime} setEditing={setEditingTime}
    language={language} availability={availability} deliveryDemo={deliveryDemo}
    value={fulfilment} onChange={value => { setFulfilment(value); setCompleted(false) }} onRetry={() => setOffline(false)} />
  const bagView = <BagView {...order} error={error} actions={actions} feeCents={fee} needsReview={needsReview} action={action} />

  return (
    <div className="au-checkout" lang={language}>
      <details className="au-scenarios" lang="en">
        <summary>Preview only · No orders or payments</summary>
        <div>
          <label>Scenario
            <select value={offline ? 'Offline' : scenario} onChange={event => changeScenario(event.target.value as Scenario)}>
              {scenarios.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          {scenario === 'Cut-off' && <button onClick={() => {
            setAfterCutOff(!afterCutOff)
            setCompleted(false)
          }}>{afterCutOff ? '20:00 → 19:59' : '19:59 → 20:00'}</button>}
          <button onClick={() => {
            setLines(hasMochi ? lines.filter(line => line.lineId !== mochi.lineId) : [...lines, mochi])
            setCompleted(false)
          }}>{hasMochi ? 'Remove mochi' : 'Add mochi'}</button>
          <button aria-pressed={needsReview} onClick={() => setNeedsReview(!needsReview)}>Changed item</button>
          <button onClick={() => setLanguage(ko ? 'en' : 'ko')}>{ko ? 'EN' : 'KO'}</button>
          <button onClick={reset}>Reset</button>
          <p>{now.toLocaleString('en-AU', { timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short' })} Sydney · Try Chatswood 2067 for delivery.</p>
          <p>Reload resets demo data. Use fictional details only.</p>
        </div>
      </details>
      <nav>
        <a href="#/cakes" className="au-brand">verygood</a>
        <a href="#/cart" className="au-bag-link">{ko ? '장바구니' : 'Bag'} ({quote?.orderItemCount ?? 0})</a>
      </nav>
      <main className={bag ? 'au-cart-page' : undefined}>
        {!card && <h1>{heading}</h1>}
        {summary}
        {bag || checkout ? (
          bag || !quote || closed || needsReview ? bagView : (
            <CheckoutView {...order} contact={contact} onContact={setContact}
              canSubmit={!completed && ready} onPayment={previewPayment(setCompleted)} />
          )
        ) : card ? (
          <ProductView key={route + revision} language={language} card={card} editing={editing}
            linked={editing ? lines.filter(l => l.parentLineId === editing.lineId) : []}
            totalCents={totalCents} error={error} now={now} onSave={items => {
              if (!update(replaceGroup(lines, items))) return false
              if (editing) {
                if (editId === 'changed') { setNeedsReview(false); setRevision(n => n + 1) }
                window.location.hash = '/cart'
              }
              return true
            }} />
        ) : <Menu language={language} />}
      </main>
    </div>
  )
}
