import { useRef } from 'react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { RENEWAL_CARDS, RENEWAL_NAV } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { AuLanguageToggle } from '../../components/AuLanguage'
import { useAuLanguage } from '../../lib/au-language'

// The preview only has collections and a local bag. Keep every link in the hash router.
const collections = RENEWAL_NAV.filter(link => Object.hasOwn(RENEWAL_CARDS, link.href.slice(1)))

export function PreviewHeader({ count }: { count: number }) {
  const { language, t } = useAuLanguage()
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current?.close()
  const brand = <a className="au-v02-wordmark" href="#/cakes" onClick={close}>VERYGOOD <span>· SYDNEY</span></a>
  const bag = <a className="au-v02-bag" href="#/cart" onClick={close}
    aria-label={t(`Cart with ${count} items`, `장바구니 ${count}개`)}>BAG ({count})</a>
  const links = (mobile: boolean) => collections.map(link =>
    <a key={link.href} href={'#' + link.href} onClick={close}>
      {mobile ? <><strong>{link[language]}</strong><ArrowUpRight size={16} aria-hidden="true" /></> : link[language]}
    </a>)

  return <header className="au-v02-header au-redesign-header">
    {brand}
    <nav className="au-v02-primary" aria-label={t('Main navigation', '주 메뉴')}>{links(false)}</nav>
    <div className="au-v02-actions">
      <AuLanguageToggle />
      {bag}
      <button type="button" className="au-v02-menu-button" aria-label={t('Open menu', '메뉴 열기')}
        aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}><Menu size={20} /></button>
    </div>
    <dialog className="au-v02-menu" ref={dialog} aria-label={t('Menu', '메뉴')}>
      <div className="au-v02-menu-panel">
        <div className="au-v02-menu-top">
          {brand}{bag}
          <button type="button" aria-label={t('Close menu', '메뉴 닫기')} onClick={close}><X size={20} /></button>
        </div>
        <nav className="au-v02-menu-links">{links(true)}</nav>
        <div className="au-v02-menu-bottom"><AuLanguageToggle /></div>
      </div>
    </dialog>
  </header>
}
