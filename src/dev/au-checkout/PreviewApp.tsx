import { useEffect, useState } from 'react'
import { RENEWAL_CARDS, RENEWAL_NAV, type RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { RENEWAL_OFFERS } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { BagView } from '../../features/au-checkout/BagView'
import { CheckoutView } from '../../features/au-checkout/CheckoutView'
import { amount } from '../../features/au-checkout/model'
import type { Language } from '../../lib/i18n'
import { initialBag, previewPayment, previewQuote, scenarios, type Scenario } from './fixtures'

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

  function reset() {
    setLines(initialBag(path))
    setContact(emptyContact)
    setScenario('Open')
    setCompleted(false)
  }

  const ko = language === 'ko'
  const bag = path === '/cart'
  const checkout = path === '/reserve'
  const card = RENEWAL_CARDS.cakes.find(item => item.href === path)
  const quote = previewQuote(lines)
  const order = { language, quote, totalCents: quote?.totalPriceCents ?? 0 }
  const heading = bag ? (ko ? '장바구니' : 'Your bag') : checkout ? (ko ? '주문서' : 'Checkout')
    : card?.[language] ?? RENEWAL_NAV.find(item => item.href === '/cakes')![language]

  return (
    <div className="au-checkout" lang={language}>
      <details className="au-scenarios" lang="en">
        <summary>Preview only · No orders or payments</summary>
        <div>
          <label>Scenario
            <select value={scenario} onChange={event => setScenario(event.target.value as Scenario)}>
              {scenarios.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <button onClick={() => setLanguage(ko ? 'en' : 'ko')}>{ko ? 'EN' : 'KO'}</button>
          <button onClick={reset}>Reset</button>
          <p>Reload resets demo data. Use fictional details only.</p>
        </div>
      </details>
      <nav>
        <a href="#/cakes" className="au-brand">verygood</a>
        <a href="#/cart" className="au-primary">{ko ? '장바구니' : 'Bag'} ({quote?.orderItemCount ?? 0})</a>
      </nav>
      <main>
        <h1>{heading}</h1>
        {bag || checkout ? (
          <div className="au-order">
            {bag || !quote ? <BagView {...order} /> : (
              <CheckoutView {...order} contact={contact} onContact={setContact}
                canSubmit={!completed} onPayment={previewPayment(setCompleted)} />
            )}
            {completed && <p role="status">{ko ? '미리보기 완료' : 'Preview complete'}</p>}
            {bag && quote && <>
              <a className="au-primary" href="#/reserve">{ko ? '주문서' : 'Checkout'}</a>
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
