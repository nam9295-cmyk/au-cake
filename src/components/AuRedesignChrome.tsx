import { storefrontPickupLocation } from '../lib/au-pickup-location'
import { RENEWAL_PICKUP_SCHEDULE, renewalPickupCopy } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { getSydneyDateValue } from '../lib/class-campaign'
import { AU_PUBLIC_NAV } from '../lib/au-public-navigation'
import { type MouseEvent, type ReactNode } from 'react'
import { AuNavigation } from './AuNavigation'
import { useAuLanguage } from '../lib/au-language'

export function AuRedesignHeader({ cartItemCount, home = false }: { cartItemCount: number; home?: boolean }) {
  return <AuNavigation cartItemCount={cartItemCount} home={home} />
}

export function AuBusinessLine() {
  return <small>verygood chocolate · ABN 84 144 047 411</small>
}

export function AuRedesignFooter({ pickupOnPage = false }: {pickupOnPage?: boolean} = {}) {
  const { t, language } = useAuLanguage()
  const today = getSydneyDateValue()
  const studio = storefrontPickupLocation(today)
  const notices = pickupOnPage ? [] : [
    ...RENEWAL_PICKUP_SCHEDULE.specialWindows,
    ...RENEWAL_PICKUP_SCHEDULE.closureWindows,
  ]
    .filter(({ endDate }) => today <= endDate)
    .map(({ notice }) => notice[language])
  return <footer className="au-redesign-footer">
    <a className="au-redesign-wordmark" href="/">VERYGOOD · SYDNEY</a>
    <nav aria-label="Footer navigation">{AU_PUBLIC_NAV.map(link => <a key={link.href} href={link.href}>{t(link.en,link.ko)}</a>)}<a href="/lookup">{t('ORDER LOOKUP', '주문 조회')}</a><a href="/reviews">{t('REVIEWS', '후기')}</a><a href="/classes">{t('CLASSES', '클래스')}</a></nav>
    {!pickupOnPage && <small>{studio.mapUrl ? <a href={studio.mapUrl} target="_blank" rel="noopener noreferrer">{studio.address} ↗</a> : studio.address}</small>}
    <small className="au-footer-pickup">{[...notices, renewalPickupCopy(language).hours].join(' ')}</small>
    <AuBusinessLine />
    <small>© 2026 VERYGOOD. Sydney, Australia.</small>
  </footer>
}

declare const __AU_JOURNAL_LINKS__: Record<string, { href: string; label: string }[]>

export function RelatedJournal({ path }: { path: string }) {
  const { t } = useAuLanguage()
  const links = typeof __AU_JOURNAL_LINKS__ === 'undefined' ? undefined : __AU_JOURNAL_LINKS__[path]
  if (!links?.length) return null
  return (
    <section className="au-related-reading">
      <h2>{t('Related Journal', '관련 저널')}</h2>
      <ul>{links.map(link => <li key={link.href}><a href={link.href}>{link.label}</a></li>)}</ul>
    </section>
  )
}

export function AuProductCard({ slug, href, name, image, imageAlt, description, price, unavailable, onOpen }: {
  slug: string
  href: string
  name: string
  image: string
  imageAlt?: string
  description: string
  price: string | null
  unavailable?: boolean
  onOpen?: () => void
}) {
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onOpen && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      onOpen()
    }
  }
  return <article className="au-redesign-product-card" data-au-product={slug}>
    <a href={href} onClick={open}>
      <header><h3>{name}</h3><p>{description}</p></header>
      <div className="au-redesign-card-image">
        <img src={image} alt={imageAlt || name} width={1080} height={1012} loading="lazy" decoding="async" />
      </div>
      <div className="au-redesign-card-bottom">
        <span>{unavailable ? price ?? 'PRICE TBD' : price}</span>
        {unavailable && <small>Preview</small>}
        <span aria-hidden="true">→</span>
      </div>
    </a>
  </article>
}

export function AuBreadcrumb({ children }: { children: ReactNode }) {
  return <nav className="au-redesign-breadcrumb" aria-label="Breadcrumb"><a href="/">HOME</a><span aria-hidden="true">/</span>{children}</nav>
}
