import { auPickupLocation, ARTARMON_FROM } from '../../lib/au-pickup-location'
import { useEffect, useMemo, useState } from 'react'
import { RENEWAL_NAV } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import type { RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { PaymentResult } from './PaymentResult'
import {
  blankDraft, paymentCases, previewPayment, previewPromo, toggleMember,
  type PaymentCase, type PaymentState,
} from './payment'
import { AuLanguageContext } from '../../lib/au-language'
import { PreviewHeader } from './PreviewHeader'
import { Menu } from './Menu'
import { ProductView } from '../../features/au-checkout/ProductView'
import { cardFor, cards, defaultItem, orderTotal, productPath, removeGroup, replaceGroup } from '../../features/au-checkout/products'
import { BagView } from '../../features/au-checkout/BagView'
import { PreviewCheckout as CheckoutView } from './PreviewCheckout'
import { PreviewFulfilment as FulfilmentBar } from './PreviewFulfilment'
import { fulfilmentReady, pendingDelivery, pickupAvailability, switchMode } from '../../features/au-checkout/availability'
import { amount, dateLabel, timeLabel, type Fulfilment, type OrderAvailability } from '../../features/au-checkout/model'
import type { Language } from '../../lib/i18n'
import {
  deliveryDemo, initialBag, mochi, previewQuote, scenarios, scenarioTime, type Scenario,
} from './fixtures'

const readPath = () => window.location.hash.slice(1) || '/cakes'

function photoLabel(value: Fulfilment, availability: OrderAvailability, language: Language) {
  const ko = language === 'ko'
  if (availability.kind === 'closed') return ko ? '임시 휴무' : 'Temporarily closed'
  if (availability.kind !== 'open') return ko ? '수령 시간 확인 필요' : 'Check availability'
  if (value.mode === 'delivery') {
    const area = [value.delivery.suburb, value.delivery.postcode].filter(Boolean).join(' ')
    return [ko ? '배송' : 'Delivery', area].filter(Boolean).join(' · ')
  }
  if (!value.pickup || availability.slot.kind === 'invalid') return ko ? '픽업 시간 확인' : 'Check pickup times'
  return dateLabel(value.pickup.date, language) + ' · ' + timeLabel(value.pickup.time, language)
}

export function PreviewApp() {
  const [route, setPath] = useState(readPath)
  const [path, editId] = route.split(/(?:&|[?])edit=/)
  const [editingTime, setEditingTime] = useState(false)
  const [needsReview, setNeedsReview] = useState(false)
  const [limit, setLimit] = useState(false)
  const [revision, setRevision] = useState(0)
  const [lines, setLines] = useState(() => initialBag(path))
  const [draft, setDraft] = useState(blankDraft)
  const [result, setResult] = useState<PaymentState>('form')
  const [priceChanged, setPriceChanged] = useState(false)
  const [language, setLanguage] = useState<Language>('en')
  const [scenario, setScenario] = useState<Scenario>('Open')
  const [fulfilment, setFulfilment] = useState<Fulfilment>({ mode: 'pickup' })
  const [afterCutOff, setAfterCutOff] = useState(false)
  const [offline, setOffline] = useState(false)

  function changePayment(name: PaymentCase) {
    setPriceChanged(name === 'Price changed')
    setDraft({ ...draft, method: name === 'Transfer' ? 'transfer' : 'card', acceptedPrice: false })
    setResult(name === 'Checking' ? 'checking' : name === 'Cancelled' ? 'cancelled' : name === 'Expired' ? 'expired' : 'form')
  }

  function showResult(state: PaymentState) {
    setResult(state)
    window.scrollTo(0, 0)
  }

  function recheck() {
    setResult('form')
    setDraft(prev => ({ ...prev, acceptedPrice: false }))
  }

  useEffect(() => {
    function navigate() {
      setPath(readPath())
      setEditingTime(false)
      setLimit(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    if (path !== '/cakes') document.getElementById(path.slice(1))?.scrollIntoView()
  }, [path])

  function changeScenario(next: Scenario) {
    recheck()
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
    setDraft(blankDraft)
    setPriceChanged(false)
    setScenario('Open')
    setFulfilment({ mode: 'pickup' })
    setAfterCutOff(false)
    setOffline(false)
    setResult('form')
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
  const promo = useMemo(() => previewPromo(lines, now, draft.promo, draft.checkPromo),
    [lines, now, draft.promo, draft.checkPromo])
  const quote = useMemo(() => promo.quote ?? previewQuote(lines, now), [lines, now, promo.quote])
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
    recheck()
    return true
  }
  const actions = {
    onQuantity: (item: RenewalSelection) => update(lines.map(line => line.lineId === item.lineId ? item : line)),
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
  const adjustment = priceChanged && checkout && quote ? Math.min(200, totalCents) : 0
  const paymentCase = ['handoff', 'paid', 'transfer'].includes(result) ? '' : result === 'checking' ? 'Checking' : result === 'cancelled' ? 'Cancelled' : result === 'expired' ? 'Expired'
    : priceChanged ? 'Price changed' : draft.method === 'transfer' ? 'Transfer' : 'Card'
  const heading = bag ? (ko ? '장바구니' : 'Your bag') : checkout ? (ko ? '주문서' : 'Checkout')
    : card?.[language] ?? RENEWAL_NAV.find(item => item.href === '/cakes')![language]

  const pickupDate = fulfilment.pickup?.date ?? ARTARMON_FROM
  const summary = <FulfilmentBar compact={!!card || bag || checkout} editing={editingTime} setEditing={setEditingTime}
    language={language} availability={availability} deliveryDemo={deliveryDemo}
    value={fulfilment} onChange={value => { setFulfilment(value); recheck() }} onRetry={() => setOffline(false)} />
  const bagView = <BagView {...order} error={error} actions={actions} menuHref="#/cakes"
    extraRow={fee !== null && fee > 0 && <p className="au-between">{ko ? '배송비' : 'Delivery'}<span>{amount(fee)}</span></p>} needsReview={needsReview} action={action} />

  return (
    <AuLanguageContext.Provider value={{ language, setLanguage }}>
      <div className="au-checkout">
        <details className="au-scenarios" lang="en">
          <summary>Preview only · No orders or payments</summary>
          <div>
            <label>Scenario
              <select value={offline ? 'Offline' : scenario} onChange={event => changeScenario(event.target.value as Scenario)}>
                {scenarios.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label>Payment preview
              <select value={paymentCase} onChange={e => changePayment(e.target.value as PaymentCase)}>
                <option value="" disabled>Choose another preview</option>
                {paymentCases.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            {scenario === 'Cut-off' && <button onClick={() => {
              setAfterCutOff(!afterCutOff)
              recheck()
            }}>{afterCutOff ? '20:00 → 19:59' : '19:59 → 20:00'}</button>}
            <button onClick={() => {
              update(hasMochi ? lines.filter(line => line.lineId !== mochi.lineId) : [...lines, mochi])
            }}>{hasMochi ? 'Remove mochi' : 'Add mochi'}</button>
            <button aria-pressed={needsReview} onClick={() => { setNeedsReview(!needsReview); recheck() }}>Changed item</button>
            <button onClick={reset}>Reset</button>
            <p>{now.toLocaleString('en-AU', { timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short' })} Sydney · Try Chatswood 2067 for delivery.</p>
            <p>Reload resets demo data. Use fictional details only.</p>
          </div>
        </details>
      </div>
      <div className="app-shell au-redesign-shell" lang={language}>
        <PreviewHeader count={quote?.orderItemCount ?? 0} />
        <main className={card ? 'renewal-page renewal-detail au-product-detail' : 'au-checkout' + (bag ? ' au-cart-page' : '')}>
          {!card && <h1>{heading}</h1>}
          {!card && (!checkout || closed || !quote || needsReview) && summary}
          {bag || checkout ? (
            bag || !quote || closed || needsReview ? bagView : result !== 'form' ? (
              <PaymentResult pickupAddress={fulfilment.mode === 'pickup' ? auPickupLocation(pickupDate).address : undefined} state={result} language={language} totalCents={totalCents - adjustment} onChange={showResult} />
            ) : (
              <CheckoutView {...order} totalCents={totalCents - adjustment} feeCents={fee} adjustment={adjustment}
                draft={draft} onDraft={setDraft} onMember={() => setDraft(toggleMember(draft))}
                fulfilment={summary} canSubmit={ready && !editingTime} promoStatus={promo.status}
                choose={!ready && availability.kind === 'open' ? choose : undefined}
                onChoose={() => setEditingTime(true)} onPayment={() => showResult(previewPayment(draft.method))} />
            )
          ) : card ? (
            <ProductView pickupDate={pickupDate} key={route + revision} language={language} card={card} editing={editing}
              fulfilment={summary} fulfilmentLabel={photoLabel(fulfilment, availability, language)}
              linked={editing ? lines.filter(l => l.parentLineId === editing.lineId) : []}
              totalCents={totalCents} error={error} now={now} onSave={items => {
                const next = editing ? replaceGroup(lines, items) : [...lines, ...items]
                if (!update(next)) return false
                if (editing) {
                  if (editId === 'changed') { setNeedsReview(false); setRevision(n => n + 1) }
                  window.location.hash = '/cart'
                }
                return true
              }} />
          ) : <Menu language={language} />}
        </main>
      </div>
    </AuLanguageContext.Provider>
  )
}
