import { useEffect, useMemo, useState } from 'react'
import { RENEWAL_CARDS, RENEWAL_NAV, type RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { RENEWAL_OFFERS } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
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

function Cake({ card, language }: { card: RenewalCard, language: Language }) {
  const offer = RENEWAL_OFFERS[card.offers[0]]
  return (
    <article>
      <img src={card.image} alt="" width="480" height="480" />
      <strong>{card[language]}</strong>
      {offer.price !== null && <span>
        {offer.sizes && (language === 'ko' ? '기본가 ' : 'From ')}{amount(offer.price)}
      </span>}
    </article>
  )
}

export function PreviewApp() {
  const [path, setPath] = useState(readPath)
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
  const card = RENEWAL_CARDS.cakes.find(item => item.href === path)
  const hasMochi = lines.some(line => line.offerId === mochi.offerId)
  const now = useMemo(() => scenarioTime(scenario, afterCutOff), [scenario, afterCutOff])
  const quote = useMemo(() => previewQuote(lines, now), [lines, now])
  const pickup = fulfilment.mode === 'pickup' ? fulfilment.pickup : undefined
  const availability = useMemo(() => {
    // Include the viewed offer for timing only. No product is added by navigation.
    const items = card ? [...lines, { lineId: 'detail', offerId: card.offers[0], quantity: 1 }] : lines
    return pickupAvailability(items, now, offline ? 'failed' : {
      enabled: true, preordersEnabled: true,
    }, pickup)
  }, [lines, card, now, offline, pickup])
  const fee = fulfilment.mode === 'delivery' ? fulfilment.delivery.feeCents : 0
  const order = { language, quote, totalCents: (quote?.totalPriceCents ?? 0) + (fee ?? 0), feePending: fee === null }
  const closed = availability.kind === 'closed'
  const heading = bag ? (ko ? '장바구니' : 'Your bag') : checkout ? (ko ? '주문서' : 'Checkout')
    : card?.[language] ?? RENEWAL_NAV.find(item => item.href === '/cakes')![language]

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
            setLines(hasMochi ? lines.filter(line => line.offerId !== mochi.offerId) : [...lines, mochi])
            setCompleted(false)
          }}>{hasMochi ? 'Remove mochi' : 'Add mochi'}</button>
          <button onClick={() => setLanguage(ko ? 'en' : 'ko')}>{ko ? 'EN' : 'KO'}</button>
          <button onClick={reset}>Reset</button>
          <p>{now.toLocaleString('en-AU', { timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short' })} Sydney · Try Chatswood 2067 for delivery.</p>
          <p>Reload resets demo data. Use fictional details only.</p>
        </div>
      </details>
      <nav>
        <a href="#/cakes" className="au-brand">verygood</a>
        <a href="#/cart" className="au-primary">{ko ? '장바구니' : 'Bag'} ({quote?.orderItemCount ?? 0})</a>
      </nav>
      <main>
        <h1>{heading}</h1>
        <FulfilmentBar language={language} availability={availability} deliveryDemo={deliveryDemo}
          value={fulfilment} onChange={value => { setFulfilment(value); setCompleted(false) }}
          onRetry={() => setOffline(false)} />
        {bag || checkout ? (
          <div className="au-order">
            {bag || !quote || closed ? <BagView {...order} /> : (
              <CheckoutView {...order} contact={contact} onContact={setContact}
                canSubmit={!completed && fulfilmentReady(fulfilment, availability)} onPayment={previewPayment(setCompleted)} />
            )}
            {completed && <p role="status">{ko ? '미리보기 완료' : 'Preview complete'}</p>}
            {bag && quote && <>
              {!closed && <a className="au-primary" href="#/reserve">{ko ? '주문서' : 'Checkout'}</a>}
              <button onClick={() => setLines([])}>{ko ? '장바구니 비우기' : 'Empty bag'}</button>
            </>}
            <a href="#/cakes">{ko ? '메뉴 보기' : 'Browse menu'}</a>
          </div>
        ) : card ? (
          <div className="au-order">
            <Cake card={card} language={language} />
            <a href="#/cakes">{ko ? '메뉴 보기' : 'Browse menu'}</a>
          </div>
        ) : (
          <div className="au-cakes">
            {RENEWAL_CARDS.cakes.map(item => (
              <a href={'#' + item.href} key={item.id}><Cake card={item} language={language} /></a>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
