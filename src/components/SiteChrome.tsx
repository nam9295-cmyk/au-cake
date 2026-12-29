import { auPickupLocation, storefrontPickupLocation } from '../lib/au-pickup-location'
import { useEffect, useRef, useState } from 'react'
import { Menu, ShoppingBag, X } from 'lucide-react'
import heartLogoImg from '../assets/heart_logo.png'
import headerLogo from '../assets/header-logo.svg'
import { type Page } from '../lib/app-routes'
import { getAnalyticsConsent, initializeAnalytics, setAnalyticsConsent, trackEvent, trackPageView } from '../lib/analytics'
import { cakeCopy, type Language } from '../lib/i18n'
import { isSpringClassCampaignActive } from '../lib/class-campaign'
import { marketConfig } from '../lib/market'
import { AuRedesignHeader } from './AuRedesignChrome'

export function AnnouncementTicker({ language }: { language: Language }) {
  const copy = cakeCopy(language)
  return (
    <div className="announcement-ticker" aria-label={copy.announcement}>
      <div className="announcement-ticker-track" aria-hidden="true">
        {Array.from({ length: 6 }).map((_, index) => (
          <span key={index}>{copy.announcement}</span>
        ))}
      </div>
    </div>
  )
}

export function PickupLocationCard({ language, pickupDate }: { language: Language, pickupDate?: string }) {
  const location = pickupDate ? auPickupLocation(pickupDate) : storefrontPickupLocation()
  const artarmon = location.suburb === 'Artarmon'
  const name = location.suburb
  const trackingId = artarmon ? 'artarmon' : 'melrose_park'
  const copy = cakeCopy(language)
  return (
    <section className="content-section pickup-location-section" aria-labelledby="pickup-location-title">
      <div className="pickup-location-copy">
        <p className="summary-kicker">{copy.pickupLocationKicker}</p>
        <h2 id="pickup-location-title">{artarmon ? copy.pickupLocationTitle : location.area}</h2>
        <p>{copy.pickupLocationText}</p>
        <p className="pickup-location-hours">{copy.pickupHours[0]}</p>
        <p className="pickup-location-point">
          {language === 'ko' ? '사전 예약 픽업' : 'Pre-arranged pickup'} · {name}<br />
          {location.address}<br />
          <small>{language === 'ko' ? '매장 또는 방문 판매 장소가 아닙니다' : 'Not a storefront or walk-in shop'}</small>
        </p>
      </div>
      <div className="pickup-map-column">
        {location.mapEmbedUrl && <div className="pickup-map-frame" aria-label={`Google Map showing ${name}`}>
          <iframe
            title={`${name} Google Map`}
            src={location.mapEmbedUrl}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
          />
        </div>}
        <div className="pickup-location-actions">
          {location.mapUrl && <a
            className="secondary-button pickup-map-link"
            href={location.mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackEvent('pickup_map_click', { location: trackingId })}
          >
            {copy.openMap}
          </a>}
          <a
            className="secondary-button pickup-instagram-link"
            href="https://www.instagram.com/verygood_syd/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram @verygood_syd"
            onClick={() => trackEvent('contact_instagram_click', { location: trackingId })}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
              <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
            </svg>
            <span>Contact Us</span>
          </a>
        </div>
      </div>
    </section>
  )
}

export function AnalyticsConsentBanner({ language }: { language: Language }) {
  const [choice, setChoice] = useState<boolean | null>(getAnalyticsConsent)
  const banner = useRef<HTMLElement>(null)

  useEffect(() => {
    const notice = banner.current
    if (!notice || marketConfig.market !== 'AU') return
    const root = document.documentElement
    let frame = 0
    // Tab can move to a control already inside the viewport without invoking
    // native scrolling. Check its position after the browser has moved focus.
    const revealFocus = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const target = document.activeElement
        if (!(target instanceof HTMLElement) || target === document.body || notice.contains(target) ||
          target.closest('dialog, .au-action, .au-pave-sticky-order')) return
        const box = target.getBoundingClientRect()
        const cover = notice.getBoundingClientRect()
        if (box.right > cover.left && box.left < cover.right && box.bottom > cover.top - 12 && box.top < cover.bottom) {
          window.scrollBy({ top: Math.ceil(box.bottom - cover.top + 12), behavior: 'instant' })
        }
      })
    }
    const measure = () => {
      root.style.setProperty('--consent-height', notice.offsetHeight + 'px')
      revealFocus()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(notice)
    measure()
    window.addEventListener('resize', revealFocus)
    document.addEventListener('focusin', revealFocus)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', revealFocus)
      document.removeEventListener('focusin', revealFocus)
      root.style.removeProperty('--consent-height')
    }
  }, [choice])

  if (choice !== null) return null

  function choose(granted: boolean) {
    setAnalyticsConsent(granted)
    setChoice(granted)
    if (granted) {
      initializeAnalytics()
      trackPageView(window.location.pathname)
    }
  }

  return (
    <aside ref={banner} className="analytics-consent" data-market={marketConfig.market} aria-label={language === 'ko' ? '분석 쿠키 설정' : 'Analytics preferences'}>
      <div>
        <strong>{language === 'ko' ? '사이트 이용 분석' : 'Help us improve the website'}</strong>
        <p>
          {language === 'ko'
            ? '동의하면 Google Analytics로 페이지 방문과 예약 완료 여부만 측정합니다. 이름, 전화번호, 이메일은 전송하지 않습니다.'
            : 'With your permission, Google Analytics measures page visits and booking completions. We do not send names, phone numbers, or email addresses.'}
        </p>
      </div>
      <div className="analytics-consent-actions">
        <button type="button" className="secondary-button" onClick={() => choose(false)}>
          {language === 'ko' ? '필수 기능만' : 'Essential only'}
        </button>
        <button type="button" className="primary-button" onClick={() => choose(true)}>
          {language === 'ko' ? '분석 허용' : 'Allow analytics'}
        </button>
      </div>
    </aside>
  )
}

export function BookingRecovery({ language, demo = false }: { language: Language; demo?: boolean }) {
  const ko = language === 'ko'
  return (
    <main className="narrow-page booking-recovery">
      <section className="complete-panel">
        <h1>{ko ? '예약 내역 확인' : 'Booking summary'}</h1>
        {demo && <p role="status">{ko ? '데모 주문은 저장되거나 전송되지 않았습니다.' : 'DEMO · This order was not saved or sent.'}</p>}
        <p>{ko ? '이 화면에서 확인할 수 있는 예약 내역이 없습니다.' : 'No booking summary is available on this screen.'}</p>
        <div className="button-row">
          <a className="primary-button" href="/lookup">{ko ? '주문 조회' : 'Check your booking'}</a>
          <a className="secondary-button" href="/cakes">{ko ? '메뉴 보기' : 'Browse menu'}</a>
        </div>
      </section>
    </main>
  )
}

export function HomeTigerBackground() {
  return <div className="home-tiger-background" aria-hidden="true" />
}

export function SiteHeader(props: Parameters<typeof LegacySiteHeader>[0]) {
  // Admin login has no language prop; preserve its existing private chrome.
  if (marketConfig.market === 'AU' && props.language !== undefined) return <AuRedesignHeader cartItemCount={props.cartItemCount || 0} />
  return <LegacySiteHeader {...props} />
}

function LegacySiteHeader({
  navigate,
  language,
  setLanguage,
  cartItemCount,
}: {
  navigate: (page: Page) => void
  language?: Language
  setLanguage?: (language: Language) => void
  cartItemCount?: number
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const showKidsClasses = isSpringClassCampaignActive()
  const copy = cakeCopy(language || 'en')
  const mobileMenuCopy = language === 'ko'
    ? {
        close: '메뉴 닫기',
        open: '메뉴 열기',
        navigation: '메뉴',
        backdrop: '메뉴 닫기',
      }
    : {
        close: 'Close menu',
        open: 'Open menu',
        navigation: 'Menu',
        backdrop: 'Close menu',
      }
  const cartAriaLabel = cartItemCount === undefined
    ? ''
    : language === 'ko'
      ? cartItemCount === 0 ? '주문 목록 열기, 비어 있음' : `주문 목록 열기, 총 ${cartItemCount}개`
      : cartItemCount === 0
        ? 'Open order, empty'
        : cartItemCount === 1 ? 'Open order, 1 item' : `Open order, ${cartItemCount} items`

  useEffect(() => {
    if (!mobileMenuOpen) return

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false)
    }
    const previousOverflow = document.body.style.overflow

    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [mobileMenuOpen])

  function navigateFromMobileMenu(page: Page) {
    setMobileMenuOpen(false)
    navigate(page)
  }

  function selectMobileLanguage(nextLanguage: Language) {
    setLanguage?.(nextLanguage)
    setMobileMenuOpen(false)
  }

  return (
    <>
      <header className={mobileMenuOpen ? 'site-header is-mobile-menu-open' : 'site-header'}>
        <button
          type="button"
          className="mobile-menu-toggle"
          aria-label={mobileMenuOpen ? mobileMenuCopy.close : mobileMenuCopy.open}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
        <a className="brand-button" href="/" onClick={(event) => { event.preventDefault(); navigate('home') }}>
          <img className="brand-mark" src={headerLogo} alt="verygood chocolate" />
        </a>
        <nav>
          <a className="cakes-nav-button" href="/cakes" onClick={(event) => { event.preventDefault(); navigate('cakes') }}>
            {language === 'ko' ? '케이크' : 'Cakes'}
          </a>
          {showKidsClasses && (
            <a className="kids-nav-button" href="/classes" onClick={(event) => { event.preventDefault(); navigate('classes') }}>
              {copy.kidsNav}
            </a>
          )}
          <a href="/lookup" rel="nofollow" onClick={(event) => { event.preventDefault(); navigate('lookup') }}>
            {copy.lookupNav}
          </a>
          {cartItemCount !== undefined && (
            <a
              className="cart-nav-button"
              href="/cart"
              rel="nofollow"
              aria-label={cartAriaLabel}
              onClick={(event) => { event.preventDefault(); setMobileMenuOpen(false); navigate('cart') }}
            >
              <ShoppingBag size={16} aria-hidden="true" />
              <span className="cart-nav-label">{language === 'ko' ? '주문' : 'Order'}</span>
              {cartItemCount > 0 && (
                <span className="cart-nav-count" aria-hidden="true">
                  {cartItemCount > 99 ? '99+' : cartItemCount}
                </span>
              )}
            </a>
          )}
        </nav>
      </header>
      <div
        className={`mobile-navigation-drawer${mobileMenuOpen ? ' is-open' : ''}`}
        aria-hidden={!mobileMenuOpen}
      >
        <button
          type="button"
          className="mobile-navigation-backdrop"
          aria-label={mobileMenuCopy.backdrop}
          onClick={() => setMobileMenuOpen(false)}
        />
        <aside
          id="mobile-navigation"
          className="mobile-navigation-panel"
          role="dialog"
          aria-modal={mobileMenuOpen}
          aria-label={mobileMenuCopy.navigation}
        >
          <nav className="mobile-navigation-links" aria-label={mobileMenuCopy.navigation}>
            <a className="cakes-nav-button" href="/cakes" onClick={(event) => { event.preventDefault(); navigateFromMobileMenu('cakes') }}>
              {language === 'ko' ? '케이크' : 'Cakes'}
            </a>
            {showKidsClasses && (
              <a className="kids-nav-button" href="/classes" onClick={(event) => { event.preventDefault(); navigateFromMobileMenu('classes') }}>
                {copy.kidsNav}
              </a>
            )}
            <a href="/lookup" rel="nofollow" onClick={(event) => { event.preventDefault(); navigateFromMobileMenu('lookup') }}>
              {copy.lookupNav}
            </a>
          </nav>
          {language && setLanguage && (
            <div className="mobile-navigation-language" role="group" aria-label={copy.languageLabel}>
              <span>{copy.languageLabel}</span>
              <div>
                <button
                  type="button"
                  className={language === 'en' ? 'is-active' : ''}
                  onClick={() => selectMobileLanguage('en')}
                >
                  EN
                </button>
                <button
                  type="button"
                  className={language === 'ko' ? 'is-active' : ''}
                  onClick={() => selectMobileLanguage('ko')}
                >
                  한국어
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
      {language && setLanguage && (
        <div className="language-strip" aria-label={copy.languageLabel}>
          <span>{copy.languageHelp}</span>
          <div className="language-toggle" role="group" aria-label={copy.languageLabel}>
            <button
              type="button"
              className={language === 'en' ? 'is-active' : ''}
              onClick={() => setLanguage('en')}
            >
              EN
            </button>
            <button
              type="button"
              className={language === 'ko' ? 'is-active' : ''}
              onClick={() => setLanguage('ko')}
            >
              <span className="language-label-full">한국어</span>
              <span className="language-label-short">KO</span>
            </button>
          </div>
        </div>
      )}
    </>
  )
}

export function SiteFooter({
  navigate,
  language,
}: {
  navigate: (page: Page) => void
  language: Language
}) {
  const contentRef = useRef<HTMLDivElement | null>(null)
  const showKidsClasses = isSpringClassCampaignActive()

  useEffect(() => {
    const node = contentRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      ([entry]) => {
        const footer = node.closest('.site-footer')
        if (!footer) return
        if (entry.isIntersecting && entry.intersectionRatio > 0.08) {
          footer.classList.add('is-revealed')
        } else if (!entry.isIntersecting) {
          footer.classList.remove('is-revealed')
        }
      },
      { threshold: [0, 0.08, 0.2, 0.4] }
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const copy = language === 'ko'
    ? {
        service: '케이크 주문 & 키즈 클래스',
        order: '케이크 주문',
        classes: '키즈 클래스',
        reviews: '후기',
        lookup: '주문 조회',
        location: '쇼콜라티에가 주문에 맞춰 만드는 케이크',
        description: marketConfig.market === 'AU'
          ? '쇼콜라티에용 커버춰 초콜릿으로 만들고, 시드니에서 손으로 정성껏 완성합니다.'
          : '쇼콜라티에용 커버춰 초콜릿으로 만들고, 멜로즈 파크에서 손으로 정성껏 완성합니다.',
      }
    : {
        service: 'Cake orders & kids classes',
        order: 'Order cakes',
        classes: 'Kids classes',
        reviews: 'Reviews',
        lookup: 'Find my order',
        location: 'Made to order by our chocolatier',
        description: marketConfig.market === 'AU'
          ? 'Chocolate-first cakes made with chocolatier-grade couverture chocolate and finished by hand in Sydney.'
          : 'Chocolate-first cakes made with chocolatier-grade couverture chocolate and finished by hand in Melrose Park.',
      }

  return (
    <footer className="site-footer">
      <img className="site-footer-tiger" src="/redesign/tiger.png" alt="" aria-hidden="true" />
      <img className="site-footer-heart" src={heartLogoImg} alt="verygood chocolate" />
      <div ref={contentRef} className="site-footer-content">
        <p className="site-footer-service">{copy.service}</p>
        <p className="site-footer-location">{copy.location}</p>
        <p className="site-footer-address">{copy.description}</p>
        {marketConfig.market === 'AU' && <p>{storefrontPickupLocation().address}</p>}
        <nav className="site-footer-nav" aria-label={language === 'ko' ? '푸터 메뉴' : 'Footer navigation'}>
          <a href="/reserve" onClick={(event) => { event.preventDefault(); navigate('reserve') }}>{copy.order}</a>
          {showKidsClasses && (
            <a href="/classes" onClick={(event) => { event.preventDefault(); navigate('classes') }}>{copy.classes}</a>
          )}
          <a href="/reviews"
            onClick={(event) => {
              event.preventDefault()
              navigate('reviews')
            }}
          >
            {copy.reviews}
          </a>
          <a href="/lookup" onClick={(event) => { event.preventDefault(); navigate('lookup') }}>{copy.lookup}</a>
          <a
            href="https://www.instagram.com/verygood_syd/"
            target="_blank"
            rel="noreferrer"
            aria-label="Instagram @verygood_syd"
          >
            Instagram
          </a>
        </nav>
        <p className="site-footer-business">
          <span>verygood chocolate</span>
          <span className="site-footer-business-separator" aria-hidden="true"> · </span>
          <span>ABN 84 144 047 411</span>
        </p>
        <small>© {new Date().getFullYear()} verygood chocolate</small>
      </div>
    </footer>
  )
}

export function VanillaFreshCreamCakeSilhouette({ productName }: { productName: string }) {
  return (
    <div className="vanilla-fresh-cream-silhouette" role="img" aria-label={`${productName} photo coming soon`}>
      <svg viewBox="0 0 240 180" aria-hidden="true">
        <path d="M48 68h144l-14 73H62z" />
        <path d="M38 58c0-15 18-25 40-25h84c22 0 40 10 40 25v11H38z" />
        <path d="M65 84h110v12H65zm-7 27h124v12H58z" fill="var(--canvas)" />
      </svg>
      <span>PHOTO COMING SOON</span>
    </div>
  )
}
