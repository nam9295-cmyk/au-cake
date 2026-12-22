import { getCakeDetailBySlug } from './cake-detail.js'
import { getHogirlRouteFromPath } from '../stories/hogirl/routes.js'
import { renewalCardForPath } from '../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { marketConfig } from './market.js'
import serviceRoutes from '../content/au-service-routes.json' with { type: 'json' }

export { isHogirlPath } from '../stories/hogirl/routes.js'

export function normalizeAuShopPath(path: string) {
  return path.replace(/\.html$/, '').replace(/\/+$/, '') || '/'
}

export function isRenewalBagPath(path: string) {
  return path === '/cart' || path === '/reserve'
}

export function renewalOrderMode(path: string) {
  return normalizeAuShopPath(path) === '/reserve' ? 'checkout' : 'bag'
}

export function shouldLoadStoreSettings(pathname: string, market = marketConfig.market): boolean {
  return pathname === '/complete' || pathname === '/reserve' ||
    (market === 'AU' && isRenewalBagPath(normalizeAuShopPath(pathname)))
}

export type Page =
  | 'home'
  | 'account-auth-callback'
  | 'account'
  | 'portfolio'
  | 'customer-stories'
  | 'business'
  | 'not-found'
  | 'cart'
  | 'cakes'
  | 'cake-detail'
  | 'chocolates'
  | 'chocolate-detail'
  | 'keepsakes'
  | 'custom-cake'
  | 'custom-cake-complete'
  | 'review'
  | 'reviews'
  | 'reserve'
  | 'complete'
  | 'lookup'
  | 'classes'
  | 'class-reserve'
  | 'class-complete'
  | 'hogirl'
  | 'admin-login'
  | 'admin'
  | 'admin-reservations'
  | 'admin-custom-cakes'
  | 'admin-classes'
  | 'admin-reviews'
  | 'admin-members'
  | 'calendar'

export function getCakeSlugFromPath(path: string): string | null {
  if (marketConfig.market === 'AU') path = path.replace(/\.html$/, '').replace(/\/+$/, '')
  const match = /^\/cakes\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path)
  if (!match?.[1] || !getCakeDetailBySlug(match[1], 'en')) return null
  return match[1]
}

export function pathForCake(slug: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return '/cakes'
  return `/cakes/${slug}`
}

export function getPageFromPath(path: string): Page {
  if(marketConfig.market==='AU'&&/^\/account\/?$/.test(path))return 'account'
  if(marketConfig.market==='AU'&&/^\/account\/auth\/callback\/?$/.test(path))return 'account-auth-callback'
  if (getHogirlRouteFromPath(path)) return 'hogirl'
  if (path === '/') return 'home'
  if (marketConfig.market === 'AU' && serviceRoutes.some(route => route.path.startsWith('/business/') && route.path === path.replace(/\/$/, ''))) return 'business'
  if (marketConfig.market === 'AU' && /^\/customer-stories\/korea\/?$/.test(path)) return 'customer-stories'
  if ((path === '/portfolio' || path === '/portfolio/') && marketConfig.market === 'AU') return 'portfolio'
  if (marketConfig.market === 'AU') {
    const shopPath = normalizeAuShopPath(path)
    if (shopPath === '/keepsakes' || (shopPath.startsWith('/keepsakes/') && renewalCardForPath(shopPath))) return 'keepsakes'
  }
  if (path === '/cart') return 'cart'
  if (path === '/cakes') return 'cakes'
  if (path === '/chocolates' && marketConfig.market === 'AU') return 'chocolates'
  if (marketConfig.market === 'AU' && (path.startsWith('/cakes/') || path.startsWith('/chocolates/'))) {
    const shopPath = normalizeAuShopPath(path)
    if (shopPath === '/cakes/custom-cake') return 'custom-cake'
    // All current offers, including the archived Halloween card, resolve before legacy cake URLs.
    if (renewalCardForPath(shopPath)) return shopPath.startsWith('/chocolates/') ? 'chocolate-detail' : 'cake-detail'
  }
  if (path === '/cakes/custom-cake' || path === '/cakes/custom-cake/' || path === '/custom-cake') return 'custom-cake'
  if (path === '/custom-cake/complete') return 'custom-cake-complete'
  if (getCakeSlugFromPath(path)) return 'cake-detail'
  if (path === '/review' || path === '/review.html') return 'review'
  if (path === '/reviews') return 'reviews'
  if (path === '/calendar') return 'calendar'
  if (path === '/reserve') return 'reserve'
  if (path === '/complete') return 'complete'
  if (path === '/lookup') return 'lookup'
  if (path === '/classes' || (marketConfig.market === 'AU' && /^\/classes(?:\/|\.html)$/.test(path))) return 'classes'
  if (path === '/class-reserve') return 'class-reserve'
  if (path === '/class-complete') return 'class-complete'
  if (path === '/admin/login') return 'admin-login'
  if (path === '/admin/reservations') return 'admin-reservations'
  if (path === '/admin/custom-cakes') return 'admin-custom-cakes'
  if (path === '/admin/classes') return 'admin-classes'
  if (path === '/admin/reviews') return 'admin-reviews'
  if (marketConfig.market === 'AU' && /^\/admin\/members\/?$/.test(path)) return 'admin-members'
  if (path === '/admin') return 'admin'
  return 'not-found'
}

export function pathForPage(page: Page): string {
  const paths: Record<Page, string> = {
    'account-auth-callback':'/account/auth/callback',
    account:'/account',
    home: '/',
    portfolio: '/portfolio',
    'customer-stories': '/customer-stories/korea',
    business: '/business/events',
    'not-found': '/404',
    cart: '/cart',
    cakes: '/cakes',
    'cake-detail': '/cakes',
    chocolates: '/chocolates',
    keepsakes: '/keepsakes',
    'chocolate-detail': '/chocolates',
    'custom-cake': '/cakes/custom-cake',
    'custom-cake-complete': '/custom-cake/complete',
    review: '/review',
    reviews: '/reviews',
    reserve: '/reserve',
    complete: '/complete',
    lookup: '/lookup',
    classes: '/classes',
    'class-reserve': '/class-reserve',
    'class-complete': '/class-complete',
    hogirl: '/stories/hogirl',
    'admin-login': '/admin/login',
    admin: '/admin',
    'admin-reservations': '/admin/reservations',
    'admin-custom-cakes': '/admin/custom-cakes',
    'admin-classes': '/admin/classes',
    'admin-reviews': '/admin/reviews',
    'admin-members': '/admin/members',
    calendar: '/calendar',
  }
  return paths[page]
}
