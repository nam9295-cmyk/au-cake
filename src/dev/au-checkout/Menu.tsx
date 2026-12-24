import { CAKE_FAMILIES, DISPLAY_GROUPS, MENU_NAV, SMORE_STYLES } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { RENEWAL_OFFERS } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { amount } from '../../features/au-checkout/model'
import { productPath } from '../../features/au-checkout/products'
import type { Language } from '../../lib/i18n'
import { mochiStartingPrice } from '../../lib/mochi-price'

export function Menu({ language }: { language: Language }) {
  return MENU_NAV.map(link => {
    const key = link.href.slice(1) as keyof typeof DISPLAY_GROUPS
    const cards = key === 'cakes' ? CAKE_FAMILIES.flatMap(f => f.styles.map(style => style.card))
      : DISPLAY_GROUPS[key].flatMap(card => card.id === 'smore' ? [...SMORE_STYLES] : [card])
    return (
    <section id={key} key={key} className="au-collection">
      {key !== 'cakes' && <h2>{link[language]}</h2>}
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
    )
  })
}
