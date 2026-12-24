import { GIFT_LINKS, SMORE_STYLES } from '../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { RENEWAL_OFFERS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { useAuLanguage } from '../lib/au-language'
import { formatAudCents } from '../lib/utils'

export function SmoreStyles({ current }: { current?: string }) {
  const { language, t } = useAuLanguage()
  return <nav className="au-menu-links smore-styles" aria-label={t('S’mores styles', '스모어 종류')}>
    {SMORE_STYLES.map(card => {
      const packs = card.offers.map(id => RENEWAL_OFFERS[id])
      return <a key={card.id} href={card.href} aria-current={current === card.id ? 'page' : undefined}>
        <strong>{card[language]}</strong>
        <span>{packs.map(p => p.pieces).join(' / ')}{t(' sticks', '개입')}</span>
        {!current && <span>{t('From ', '기본가 ')}{formatAudCents(packs[0].price!)}</span>}
      </a>
    })}
  </nav>
}

export function GiftLinks() {
  const { language, t } = useAuLanguage()
  return <section className="au-menu-gifts">
    <h2>{t('Chocolate gift packs', '초콜릿 선물 구성')}</h2>
    <div className="au-menu-links">
      {GIFT_LINKS.map(link => <a key={link.id} href={link.href}>{link[language]} ↗</a>)}
    </div>
  </section>
}
