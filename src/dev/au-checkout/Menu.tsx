import { RENEWAL_CARDS, RENEWAL_NAV } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { RENEWAL_OFFERS } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { amount } from '../../features/au-checkout/model'
import { productPath } from '../../features/au-checkout/products'
import type { Language } from '../../lib/i18n'
import { mochiStartingPrice } from '../../lib/mochi-price'

export function Menu({ language }: { language: Language }) {
  return Object.entries(RENEWAL_CARDS).map(([key, cards]) => (
    <section id={key} key={key} className="au-collection">
      {key !== 'cakes' && <h2>{RENEWAL_NAV.find(nav => nav.href === '/' + key)?.[language]}</h2>}
      <div className="au-cakes">
        {cards.filter(card => !RENEWAL_OFFERS[card.offers[0]].retired).map(card => {
          const offer = RENEWAL_OFFERS[card.offers[0]]
          return <a key={card.id} href={'#' + productPath(card)}>
            <article>
              <img src={card.image} alt="" width="480" height="480" />
              <strong>{card[language]}</strong>
              <span>{offer.price === null ? mochiStartingPrice(language)
                : ((offer.sizes || card.offers.length > 1) ? (language === 'ko' ? '기본가 ' : 'From ') : '') + amount(offer.price)}</span>
            </article>
          </a>
        })}
      </div>
    </section>
  ))
}
