import { CustomerAuthCallback } from './components/CustomerAuthCallback'
import {readCheckoutResume} from './lib/customer-checkout-draft'
import {useCustomerAccount} from './lib/customer-account-context'
import {GuestCartImport} from './components/GuestCartImport'
import { renewalCardForPath } from '../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import CakesPage from './CakesPage'
import { AuRedesignFooter, AuRedesignHeader } from './components/AuRedesignChrome'
import { AuLanguageProvider } from './components/AuLanguage'
import { AuCategoryPage } from './pages/AuCategoryPage'
import { AuChocolatePage } from './pages/AuChocolatePage'
import CartPage from './CartPage'
import { isChocolateProductId } from '../appwrite-functions/reservation-api/src/chocolate-products.js'
import { supportsChocolateOrderLines } from './lib/repository'
import { useCart } from './CartProvider'
import {
  AnnouncementTicker,
  AnalyticsConsentBanner,
  HomeTigerBackground,
  SiteFooter,
  SiteHeader,
} from './components/SiteChrome'
import { ClassCompletePage } from './pages/ClassCompletePage'
import { ClassesPage } from './pages/ClassesPage'
import { CompletePage } from './pages/CompletePage'
// Keep the pre-rendered editorial page stable during the initial client render.
import CompanyPortfolioPage from './pages/CompanyPortfolioPage'
import { CustomCakeCompletePage } from './pages/CustomCakeCompletePage'
import { HomePage } from './pages/HomePage'
import { LookupPage } from './pages/LookupPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { getCakeSlugFromPath, getChocolateSlugFromPath, getPageFromPath, isHogirlPath, isRenewalBagPath, normalizeAuShopPath, pathForCake, pathForPage, shouldLoadStoreSettings, type Page } from './lib/app-routes'
import { type CakeDetailSelection } from './lib/cake-detail'
import type { CartLine } from './lib/cart'
import type { CustomCakeCreateResponse } from './lib/custom-cake-contract'
import {
  DEFAULT_PRODUCT_ID,
  DEFAULT_SETTINGS,
} from './lib/constants'
import { appwriteConfig, functions, isAppwriteConfigured } from './lib/appwrite'
import { normalizeReviewCouponCode } from './lib/review-coupon-client'
import {
  readStoredLanguage,
  storeLanguage,
  type Language,
} from './lib/i18n'
import { getAuPublicContent } from './lib/public-content'
import { marketConfig } from './lib/market'
import { getSettings, supportsCakeOrderLines } from './lib/repository'
import { applySeo } from './lib/seo'
import {
  trackEvent,
  trackPageView,
} from './lib/analytics'
import type {
  ClassReservation,
  ProductId,
  Reservation,
  StoreSettings,
} from './lib/types'

const AuRenewalCatalog = lazy(() => import('./pages/AuRenewalCatalog'))
const AuRenewalBag = lazy(() => import('./pages/AuRenewalBag'))
const CakeDetailPage = lazy(() => import('./CakeDetailPage'))
const ReservePage = lazy(() => import('./pages/ReservePage').then(({ ReservePage }) => ({ default: ReservePage })))
const ClassReservePage = lazy(() => import('./pages/ClassReservePage').then(({ ClassReservePage }) => ({ default: ClassReservePage })))
const CustomCakePage = lazy(() => import('./pages/CustomCakePage').then(({ CustomCakePage }) => ({ default: CustomCakePage })))
const ReviewPage = lazy(() => import('./ReviewPage'))
const ReviewsArchive = lazy(() => import('./ReviewsArchive'))

const AdminLoginPage = lazy(() => import('./AdminLoginPage').then(({ AdminLoginPage }) => ({ default: AdminLoginPage })))
const AdminDashboardPage = lazy(() => import('./AdminDashboardPage').then(({ AdminDashboardPage }) => ({ default: AdminDashboardPage })))
const AdminReservationsPage = lazy(() => import('./AdminReservationsPage').then(({ AdminReservationsPage }) => ({ default: AdminReservationsPage })))
const AdminClassesPage = lazy(() => import('./AdminClassesPage').then(({ AdminClassesPage }) => ({ default: AdminClassesPage })))
const AdminReviewsPage = lazy(() => import('./AdminReviewsPage'))
const AdminMembersPage = lazy(() => import('./AdminMembersPage'))
const ReadOnlyCalendarPage = lazy(() => import('./ReadOnlyCalendarPage'))
const HogirlApp = lazy(() => import('./stories/hogirl/HogirlApp'))
const KoreaCustomerStoriesPage = lazy(() => import('./pages/KoreaCustomerStoriesPage'))
const AuBusinessServicePage = lazy(() => import('./pages/AuBusinessServicePage'))
const AccountPage = lazy(() => import('./pages/AccountPage').then(({ AccountPage }) => ({ default: AccountPage })))

function PrivateRouteFallback() {
  return <div role="status" aria-live="polite">Loading…</div>
}

function HogirlRouteFallback() {
  return <div role="status" aria-live="polite">Loading story…</div>
}

function EditorialRouteFallback() {
  return <div role="status" aria-live="polite">Loading page…</div>
}

function App({ Catalog = AuRenewalCatalog }: { Catalog?: ComponentType<{ path: string }> } = {}) {
  const customer = useCustomerAccount()
  const preferredLanguageApplied = useRef(new Set<string>())
  const explicitLanguage = useRef(false)
  const cart=useCart()
  const {
    lines: cartLines,
    itemCount: cartItemCount,
    add: addCartLine,
    update: updateCartLine,
    remove: removeCartLine,
    removeSubmitted: removeSubmittedCartLines,
  } = cart
  const [reservationOwner,setReservationOwner]=useState(cart.checkoutOwner)
  const legacyResume=useMemo(()=>readCheckoutResume('legacy',cart.checkoutOwner),[cart.checkoutOwner])
  const legacyContext='draft' in legacyResume?legacyResume.draft.checkoutContext:null
  const legacyOrigin=useMemo(()=>legacyResume.status==='cart-changed'?cartLines:Array.isArray(legacyContext?.cartOrigin)?legacyContext.cartOrigin as CartLine[]:[],[legacyResume.status,cartLines,legacyContext])
  const legacySelection=legacyResume.status==='cart-changed'?legacyOrigin[0]?.selection:legacyContext?.initialSelection as CakeDetailSelection|null
  const legacyOrderLines=legacyResume.status==='cart-changed'?legacyOrigin.map(line=>line.selection):legacyContext?.initialOrderLines as CakeDetailSelection[]|null
  const [pathname, setPathname] = useState(() => window.location.pathname)
  const page = getPageFromPath(pathname)
  const needsStoreSettings = shouldLoadStoreSettings(pathname)
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS)
  const [completedReservation, setCompletedReservation] = useState<Reservation | null>(null)
  const [completedCustomCake, setCompletedCustomCake] = useState<CustomCakeCreateResponse | null>(null)
  const [lookupRequestNumber, setLookupRequestNumber] = useState('')

  const [completedClassReservation, setCompletedClassReservation] = useState<ClassReservation | null>(null)
  const [reservationProductIdState, setReservationProductId] = useState<ProductId>(()=>legacySelection?.productId||(legacyContext?.initialProductId as ProductId)||DEFAULT_PRODUCT_ID)
  const [reservationSelectionState, setReservationSelection] = useState<CakeDetailSelection | null>(legacySelection||null)
  const [reservationOrderLinesState, setReservationOrderLines] = useState<CakeDetailSelection[] | null>(legacyOrderLines||null)
  const sameReservationOwner=reservationOwner===cart.checkoutOwner
  const reservationProductId=sameReservationOwner?reservationProductIdState:legacySelection?.productId||DEFAULT_PRODUCT_ID
  const reservationSelection=sameReservationOwner?reservationSelectionState:legacySelection||null
  const reservationOrderLines=sameReservationOwner?reservationOrderLinesState:legacyOrderLines||null
  const [cakeOrderLinesAvailable, setCakeOrderLinesAvailable] = useState<boolean | null>(null)
  const [chocolateOrderLinesAvailable, setChocolateOrderLinesAvailable] = useState<boolean | null>(null)
  const hasChocolate = cartLines.some((line) => isChocolateProductId(line.selection.productId))
  const [reservationSessionKey, setReservationSessionKey] = useState(0)
  const [pendingReviewCoupon, setPendingReviewCoupon] = useState('')
  const [pendingReviewRewardPercent, setPendingReviewRewardPercent] = useState<5 | 10 | null>(null)
  const [language, setLanguageState] = useState<Language>(readStoredLanguage)
  const hasLoadedSettings = useRef(false)
  const cartOriginLinesRef = useRef<CartLine[]>([])
  const [initialLegacyOrigin] = useState(() => legacyOrigin.map(line => ({...line, selection:{...line.selection}})))
  useEffect(() => { cartOriginLinesRef.current = initialLegacyOrigin }, [initialLegacyOrigin])
  useEffect(()=>{if('draft'in legacyResume)cartOriginLinesRef.current=legacyOrigin.map(line=>({...line,selection:{...line.selection}}))},[legacyResume,legacyOrigin])

  const setLanguage = useCallback((nextLanguage: Language) => {
    explicitLanguage.current = true
    try { sessionStorage.setItem('verygood-au-language-explicit', 'true') } catch { /* Current visit still takes precedence. */ }
    setLanguageState(nextLanguage)
    storeLanguage(nextLanguage)
  }, [])
  useEffect(() => {
    if (marketConfig.market !== 'AU' || !customer.enabled || customer.state.status !== 'authenticated') return
    const identity = customer.state.identity
    let cancelled = false
    queueMicrotask(() => {
      if (cancelled || preferredLanguageApplied.current.has(identity.userId)) return
      preferredLanguageApplied.current.add(identity.userId)
      let selected = explicitLanguage.current
      try { selected ||= sessionStorage.getItem('verygood-au-language-explicit') === 'true' } catch { /* Respect the in-memory choice. */ }
      if (!selected) { setLanguageState(identity.profile.language); try { storeLanguage(identity.profile.language) } catch { /* The in-memory language still applies. */ } }
    })
    return () => { cancelled = true }
  }, [customer.enabled, customer.state])

  useEffect(() => {
    if (page === 'review' || page === 'hogirl') return
    if (page === 'portfolio') { document.documentElement.lang = 'en-AU'; return }
    document.documentElement.lang = language === 'ko'
      ? 'ko'
      : getAuPublicContent().site.language
  }, [language, page])

  useEffect(() => {
    if (!needsStoreSettings || hasLoadedSettings.current) return
    hasLoadedSettings.current = true
    getSettings().then(setSettings)
  }, [needsStoreSettings])

  useEffect(() => {
    if (page !== 'cart' || cartLines.length < 2) return
    let cancelled = false
    supportsCakeOrderLines().then((available) => {
      if (!cancelled) setCakeOrderLinesAvailable(available)
    })
    return () => { cancelled = true }
  }, [cartLines.length, page])

  useEffect(() => {
    if (page !== 'cart' || !hasChocolate) return
    let cancelled = false
    supportsChocolateOrderLines().then((available) => {
      if (!cancelled) setChocolateOrderLinesAvailable(available)
    })
    return () => { cancelled = true }
  }, [hasChocolate, page])

  useEffect(() => {
    const handlePop = () => {
      cartOriginLinesRef.current = []
      setReservationOrderLines(null)
      setPathname(window.location.pathname)
    }
    window.addEventListener('popstate', handlePop)
    return () => window.removeEventListener('popstate', handlePop)
  }, [])

  useEffect(() => {
    if (isHogirlPath(pathname)) return
    applySeo(pathname)
    if (!pathname.startsWith('/admin') && !pathname.startsWith('/account') && page !== 'calendar' && page !== 'review') trackPageView(pathname)
  }, [page, pathname])

  const pushPage = useCallback((nextPage: Page) => {
    if (nextPage === 'reserve') trackEvent('booking_start', { booking_type: 'cake' })
    if (nextPage === 'class-reserve') trackEvent('booking_start', { booking_type: 'kids_class' })
    const path = pathForPage(nextPage)
    window.history.pushState(null, '', path)
    setPathname(path)
    window.scrollTo({ top: 0 })
  }, [])

  const navigate = useCallback((nextPage: Page) => {
    cartOriginLinesRef.current = []
    setReservationOrderLines(null)
    if (nextPage === 'reserve') {
      setReservationOwner(cart.checkoutOwner)
      setReservationProductId(DEFAULT_PRODUCT_ID)
      setReservationSelection(null)
      setReservationSessionKey((current) => current + 1)
    }
    pushPage(nextPage)
  }, [pushPage,cart.checkoutOwner])

  const navigateToCake = useCallback((slug: string) => {
    cartOriginLinesRef.current = []
    setReservationOrderLines(null)
    if (slug === 'custom-cake') {
      pushPage('custom-cake')
      return
    }
    const path = pathForCake(slug)
    window.history.pushState(null, '', path)
    setPathname(path)
    window.scrollTo({ top: 0 })
  }, [pushPage])

  const completeCustomCake = useCallback((result: CustomCakeCreateResponse) => {
    setCompletedCustomCake(result)
    pushPage('custom-cake-complete')
  }, [pushPage])

  const goToCustomCakeLookup = useCallback((requestNumber: string) => {
    setLookupRequestNumber(requestNumber)
    pushPage('lookup')
  }, [pushPage])

  const continueCartOrder = useCallback(() => {
    if(!cart.isCurrent())return
    setReservationOwner(cart.checkoutOwner)
    const snapshot: CartLine[] = cartLines.map((line) => ({ lineKey: line.lineKey, selection: { ...line.selection } }))
    if (snapshot.length === 0 || (snapshot.length > 1 && cakeOrderLinesAvailable !== true) || (hasChocolate && chocolateOrderLinesAvailable !== true)) return
    const first = snapshot[0]
    setReservationProductId(first.selection.productId)
    setReservationSelection({ ...first.selection })
    setReservationOrderLines(snapshot.length > 1 ? snapshot.map((line) => ({ ...line.selection })) : null)
    cartOriginLinesRef.current = snapshot
    setReservationSessionKey((current) => current + 1)
    pushPage('reserve')
  }, [cakeOrderLinesAvailable, chocolateOrderLinesAvailable, hasChocolate, cartLines, pushPage,cart])

  const orderCakeFromReview = useCallback((couponCode: string, rewardPercent: 5 | 10) => {
    const normalized = normalizeReviewCouponCode(couponCode)
    if (!normalized) return
    setPendingReviewCoupon(normalized)
    setPendingReviewRewardPercent(rewardPercent)
    navigate('reserve')
  }, [navigate])

  const consumeRenewalCoupon = useCallback(() => {
    setPendingReviewCoupon('')
    setPendingReviewRewardPercent(null)
  }, [])

  const completeReservation = useCallback((reservation: Reservation) => {
    if(!cart.isCurrent())return
    const originLines = cartOriginLinesRef.current
    removeSubmittedCartLines(originLines)
    cartOriginLinesRef.current = []
    setReservationOrderLines(null)
    setPendingReviewCoupon('')
    setPendingReviewRewardPercent(null)
    setCompletedReservation(reservation)
  }, [removeSubmittedCartLines,cart])

  const isAdminPage =
    page === 'admin-login' ||
    page === 'admin' ||
    page === 'admin-reservations' ||
    page === 'admin-custom-cakes' ||
    page === 'admin-classes' ||
    page === 'admin-reviews' ||
    page === 'admin-members'
  const isPrivatePage = isAdminPage || page === 'calendar' || page === 'account'
  const currentCakeSlug = getCakeSlugFromPath(pathname) || ''
  const isAuHome = marketConfig.market === 'AU' && page === 'home'
  const isAuRedesignPage = marketConfig.market === 'AU' && ['cakes', 'cake-detail', 'chocolates', 'chocolate-detail', 'custom-cake', 'portfolio', 'customer-stories', 'business'].includes(page)

  const renewalPath = normalizeAuShopPath(pathname)
  if (page === 'account-auth-callback') return <CustomerAuthCallback />
  const renewalRoute = marketConfig.market === 'AU' && (['/cakes','/chocolates','/celebrate','/custom-cakes','/business','/cart','/reserve'].includes(renewalPath) || !!renewalCardForPath(renewalPath, window.location.search) || page === 'cake-detail' || page === 'chocolate-detail')
  if (renewalRoute) return (
    <AuLanguageProvider language={language} setLanguage={setLanguage}>
      <div className="app-shell au-redesign-shell">
        <AuRedesignHeader cartItemCount={cartItemCount} />
        <Suspense fallback={<EditorialRouteFallback />}>
          {isRenewalBagPath(renewalPath) ? (
            <AuRenewalBag
              settings={settings}
              initialPromoCode={sameReservationOwner ? pendingReviewCoupon : ''}
              onInitialPromoConsumed={consumeRenewalCoupon}
            />
          ) : <Catalog path={renewalPath} />}
        </Suspense>
        <AuRedesignFooter />
        <AnalyticsConsentBanner language={language} />
      </div>
    </AuLanguageProvider>
  )

  if (page === 'review') return (
    <Suspense fallback={<EditorialRouteFallback />}>
      <ReviewPage onOrderCake={orderCakeFromReview} />
    </Suspense>
  )

  return (
    <AuLanguageProvider language={language} setLanguage={setLanguage}>
      {page === 'home' && <HomeTigerBackground />}
      <div className={`app-shell${page === 'home' ? ' home-shell' : ''}${isAuHome ? ' au-home-shell' : ''}${isAuRedesignPage || page === 'account' ? ' au-redesign-shell' : ''}${isPrivatePage && page !== 'account' ? ' admin-shell' : ''}`}>
      {!isAppwriteConfigured && page !== 'portfolio' && page !== 'customer-stories' && page !== 'business' && (
        <div className="env-notice">{language === 'ko' ? 'Appwrite 환경변수가 없어서 로컬 데모 저장소로 실행 중입니다.' : 'Appwrite environment variables are missing, so the local demo store is active.'}</div>
      )}
      {!isPrivatePage && !isAuRedesignPage && !isAuHome && <AnnouncementTicker language={language} />}

      {page === 'home' && <HomePage navigate={navigate} navigateToCake={navigateToCake} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />}
      {page === 'portfolio' && <>
        <AuRedesignHeader cartItemCount={cartItemCount} />
        <CompanyPortfolioPage />
      </>}
      {page === 'hogirl' && (
        <Suspense fallback={<HogirlRouteFallback />}>
          <HogirlApp pathname={pathname} />
        </Suspense>
      )}
      {page === 'not-found' && (
        <>
          <SiteHeader navigate={navigate} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />
          <NotFoundPage language={language} />
        </>
      )}
      {page === 'cakes' && (
        <>
          {isAuRedesignPage ? <AuRedesignHeader cartItemCount={cartItemCount} /> : <SiteHeader navigate={navigate} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />}
          <CakesPage language={language} onOpenCake={navigateToCake} />
        </>
      )}
      {(page === 'chocolates' || page === 'chocolate-detail') && isAuRedesignPage && <>
        <AuRedesignHeader cartItemCount={cartItemCount} />
        {page === 'chocolates' ? <AuCategoryPage category="chocolates" language={language} /> : <AuChocolatePage key={pathname} slug={getChocolateSlugFromPath(pathname) || ''} onAddToOrder={addCartLine} onViewOrder={() => navigate('cart')} />}
      </>}
      {page === 'customer-stories' && marketConfig.market === 'AU' && <><AuRedesignHeader cartItemCount={cartItemCount} /><Suspense fallback={<EditorialRouteFallback />}><KoreaCustomerStoriesPage /></Suspense></>}
      {page === 'business' && marketConfig.market === 'AU' && <><AuRedesignHeader cartItemCount={cartItemCount} /><Suspense fallback={<EditorialRouteFallback />}><AuBusinessServicePage slug={pathname.replace(/\/$/, '').split('/').at(-1) || ''} /></Suspense></>}
      {page === 'custom-cake' && (
        <Suspense fallback={<EditorialRouteFallback />}>
          <CustomCakePage
            navigate={navigate}
            language={language}
            setLanguage={setLanguage}
            cartItemCount={cartItemCount}
            onComplete={completeCustomCake}
          />
        </Suspense>
      )}
      {page === 'custom-cake-complete' && (
        <CustomCakeCompletePage
          navigate={navigate}
          language={language}
          setLanguage={setLanguage}
          cartItemCount={cartItemCount}
          createdResult={completedCustomCake}
          onGoToLookup={goToCustomCakeLookup}
        />
      )}
      {page === 'cart' && (
        <>
          <SiteHeader navigate={navigate} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />
          <CartPage
            guestCartNotice={<GuestCartImport language={language}/>}
            language={language}
            lines={cartLines}
            cakeOrderLinesAvailable={cakeOrderLinesAvailable}
            chocolateOrderLinesAvailable={chocolateOrderLinesAvailable}
            onUpdate={updateCartLine}
            onRemove={removeCartLine}
            onContinue={continueCartOrder}
            onBrowseCakes={() => navigate('cakes')}
          />
        </>
      )}
      {page === 'cake-detail' && (
        <>
          {isAuRedesignPage ? <AuRedesignHeader cartItemCount={cartItemCount} /> : <SiteHeader navigate={navigate} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />}
          <Suspense fallback={<EditorialRouteFallback />}>
            <CakeDetailPage
              key={currentCakeSlug}
              slug={currentCakeSlug}
              language={language}
              onBack={() => navigate(marketConfig.market === 'AU' && currentCakeSlug === 'smore-stick' ? 'chocolates' : 'cakes')}
              onBrowseCakes={() => navigate('cakes')}
              onOpenCake={navigateToCake}
              onAddToOrder={addCartLine}
              onViewOrder={() => navigate('cart')}
            />
          </Suspense>
        </>
      )}
      {page === 'classes' && <ClassesPage navigate={navigate} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />}
      {page === 'reviews' && (
        <>
          <SiteHeader navigate={navigate} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />
          <Suspense fallback={<EditorialRouteFallback />}>
            <ReviewsArchive
              language={language}
              executor={functions}
              functionId={appwriteConfig.reviewApiFunctionId}
              functionEndpoint={appwriteConfig.publicEndpoint}
            />
          </Suspense>
        </>
      )}
      {page === 'class-reserve' && (
        <Suspense fallback={<EditorialRouteFallback />}>
          <ClassReservePage navigate={navigate} onComplete={setCompletedClassReservation} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />
        </Suspense>
      )}
      {page === 'class-complete' && <ClassCompletePage navigate={navigate} reservation={completedClassReservation} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />}
      {page === 'reserve' && !sameReservationOwner&&!('draft'in legacyResume)&&<main role="status">{language==='ko'?'계정이 변경되었습니다. 장바구니에서 다시 시작해주세요.':'Your account changed. Continue from your bag.'}<a href="/cart">{language==='ko'?'장바구니':'Your bag'}</a></main>}
      {page === 'reserve' && (sameReservationOwner||'draft'in legacyResume) && (
        <Suspense fallback={<EditorialRouteFallback />}>
          <ReservePage
            key={`${reservationSessionKey}:${cart.checkoutOwner}`}
            navigate={navigate}
            settings={settings}
            initialProductId={reservationProductId}
            initialSelection={reservationSelection}
            initialOrderLines={reservationOrderLines}
            initialPromoCode={pendingReviewCoupon}
            initialRewardPercent={pendingReviewRewardPercent}
            captureCartOrigin={() => cartOriginLinesRef.current}
            onInitialPromoConsumed={() => setPendingReviewCoupon('')}
            reviewDemoMode={import.meta.env.DEV && import.meta.env.VITE_REVIEW_DEMO_MODE === 'true'}
            onComplete={completeReservation}
            language={language}
            setLanguage={setLanguage}
            cartItemCount={cartItemCount}
          />
        </Suspense>
      )}
      {page === 'complete' && (
        <CompletePage navigate={navigate} reservation={completedReservation} settings={settings} language={language} setLanguage={setLanguage} cartItemCount={cartItemCount} />
      )}
      {page === 'lookup' && (
        <LookupPage
          key={lookupRequestNumber}
          navigate={navigate}
          language={language}
          setLanguage={setLanguage}
          cartItemCount={cartItemCount}
          initialRequestNumber={lookupRequestNumber}
        />
      )}
      {isPrivatePage && (
        <Suspense fallback={<PrivateRouteFallback />}>
          {page === 'account' && <><AuRedesignHeader cartItemCount={cartItemCount}/><AccountPage language={language}/><AuRedesignFooter/></>}
          {page === 'admin-login' && <AdminLoginPage navigate={navigate} />}
          {page === 'admin' && <AdminDashboardPage navigate={navigate} />}
          {page === 'admin-members' && <AdminMembersPage navigate={navigate} />}
          {page === 'admin-reservations' && <AdminReservationsPage navigate={navigate} />}
          {page === 'admin-custom-cakes' && <AdminReservationsPage navigate={navigate} />}
          {page === 'admin-classes' && <AdminClassesPage navigate={navigate} />}
          {page === 'admin-reviews' && (
            <AdminReviewsPage
              navigate={navigate}
              demoEnabled={import.meta.env.DEV && import.meta.env.VITE_REVIEW_DEMO_MODE === 'true'}
              development={import.meta.env.DEV}
            />
          )}
          {page === 'calendar' && <ReadOnlyCalendarPage />}
        </Suspense>
      )}
      {!isPrivatePage && !isAuHome && (isAuRedesignPage ? <AuRedesignFooter /> : <SiteFooter navigate={navigate} language={language} />)}
      {!isPrivatePage && <AnalyticsConsentBanner language={language} />}
    </div>
    </AuLanguageProvider>
  )
}

export default App
