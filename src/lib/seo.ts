import { auOrganizationSchema, renewalSeoPages, seoRobots, classArchiveSeo } from '../../appwrite-functions/reservation-api/src/au-renewal-seo.js'
import portfolioSeo from '../content/au-portfolio-seo.json' with { type: 'json' }
import homeV02 from '../content/au-home-v02.json' with { type: 'json' }
import serviceRoutes from '../content/au-service-routes.json' with { type: 'json' }
import serviceLandings from '../content/au-service-landings-seo.json' with { type: 'json' }
import { getKrSeoConfig } from './kr-seo.js'
import { marketConfig } from './market.js'
import {
  getPublicCakePage,
  getAuPublicContent,
  isLegacyCakePublicPage,
  getPublicRoutePage,
  SITE_URL,
} from './public-content.js'

const publicContent = getAuPublicContent()
const brand = publicContent.site.brand
const serviceSeoPages = [...serviceLandings, ...serviceRoutes]

export type SeoConfig = {
  title: string
  description: string
  canonical?: string
  noindex?: boolean
  robots?: string
  imageAlt?: string
  ogType?: 'website' | 'product'
  omitImage?: boolean
  image?: string
  imageType?: string
  imageWidth?: number
  imageHeight?: number
  alternateLinks?: Array<{
    hreflang: string
    href: string
  }>
  structuredData?: Array<Record<string, unknown>>
}

function getBreadcrumbList(pathname: string, name: string): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${SITE_URL}${pathname}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Cakes', item: `${SITE_URL}/cakes` },
      { '@type': 'ListItem', position: 3, name, item: `${SITE_URL}${pathname}` },
    ],
  }
}

const publicSeo: Record<string, SeoConfig> = {
  ...Object.fromEntries(Object.entries(publicContent.standalonePages).map(([path, page]) => [path, {
    title: page.title,
    description: page.description,
    canonical: `${SITE_URL}${path}`,
  }])),
  '/reviews': {
    title: getPublicRoutePage('/reviews')!.title,
    description: getPublicRoutePage('/reviews')!.description,
    canonical: `${SITE_URL}/reviews`,
    get structuredData() { return [auOrganizationSchema(SITE_URL, publicContent.site)] },
  },
}

// Only legacy pages have metadata outside the renewal catalogue. They never advertise offers.
function getLegacyCakeSeo(pathname: string): SeoConfig | null {
  const slug = /^\/cakes\/([a-z0-9-]+)$/.exec(pathname)?.[1]
  if (!slug || !isLegacyCakePublicPage(slug)) return null
  const page = getPublicCakePage(slug)
  if (!page) return null
  const image = page.imagePath ? `${SITE_URL}${page.imagePath}` : undefined
  const imageAttributes = image
    ? { image, imageType: page.imageType, imageWidth: page.imageWidth, imageHeight: page.imageHeight }
    : {}
  const breadcrumb = getBreadcrumbList(pathname, page.name)

  return {
    title: page.title,
    description: page.description,
    canonical: `${SITE_URL}${pathname}`,
    noindex: true,
    ogType: 'website',
    ...imageAttributes,
    structuredData: [
      {
        '@type': 'WebPage',
        '@id': `${SITE_URL}${pathname}#webpage`,
        name: page.name,
        description: page.description,
        url: `${SITE_URL}${pathname}`,
      },
      breadcrumb,
    ],
  }
}

const privateSeo: Record<string, SeoConfig> = {
  '/admin/members': {title:`Members Admin | ${brand}`,description:'Private member administration.',noindex:true},
  '/account': {title:`My Account | ${brand}`,description:'Private customer account.',noindex:true},
  '/account/auth/callback': {title:`Sign in | ${brand}`,description:'Private authentication return.',noindex:true},
  '/cart': {
    title: `Your Cart | ${brand}`,
    description: `Review your selected cakes before sending one cake request to ${brand} Sydney.`,
    noindex: true,
  },
  '/admin/reviews': {
    title: `Review Moderation Admin | ${brand}`,
    description: 'Private review moderation administration.',
    noindex: true,
  },
  '/reserve': {
    title: `Request a Chocolate Cake | ${brand}`,
    description: `Submit a cake booking request to ${brand} Sydney.`,
    noindex: true,
  },
  '/complete': {
    title: `Cake Booking Summary | ${brand}`,
    description: 'Review your cake booking or look up an existing request.',
    noindex: true,
  },
  '/lookup': {
    title: `Find Your Booking | ${brand}`,
    description: `Look up an existing ${brand} booking.`,
    noindex: true,
  },
  '/class-reserve': {
    title: `Request a Kids Cake Class | ${brand}`,
    description: 'Submit a private kids cake class booking request.',
    noindex: true,
  },
  '/class-complete': {
    title: `Class Booking Summary | ${brand}`,
    description: 'Review your kids cake class booking or look up an existing request.',
    noindex: true,
  },
  '/calendar': {
    title: `Private Schedule | ${brand}`,
    description: 'Private read-only booking schedule.',
    noindex: true,
  },
  '/review': {
    title: `Share Your Review | ${brand}`,
    description: `Share private feedback about your ${brand} experience.`,
    canonical: `${SITE_URL}/review`,
    noindex: true,
  },
}

function setMeta(selector: string, attribute: string, value: string) {
  let element = document.head.querySelector<HTMLMetaElement>(selector)
  if (!element) {
    element = document.createElement('meta')
    const match = /^meta\[(name|property)="([^"]+)"\]$/.exec(selector)
    if (!match) throw new Error('Unsupported meta selector')
    element.setAttribute(match[1], match[2])
    document.head.appendChild(element)
  }
  element.setAttribute(attribute, value)
}
function removeMeta(selector: string) {
  document.head.querySelector<HTMLMetaElement>(selector)?.remove()
}


export function getSeoConfig(pathname: string): SeoConfig {
  if (marketConfig.market === 'KR') return getKrSeoConfig(pathname)
  const query = new URLSearchParams(pathname.split('?')[1])
  pathname = pathname.split('?')[0].replace(/\.html$/, '').replace(/\/+$/, '') || '/'
  if (pathname === '/classes') return classArchiveSeo(SITE_URL)
  const service = serviceSeoPages.find(route => route.path === pathname)
  if (service) return { title: service.title, description: service.description, canonical: `${SITE_URL}${service.path}`, structuredData: [{ '@type': 'WebPage', name: service.title, url: `${SITE_URL}${service.path}`, inLanguage: 'en-AU' }] }
  const renewed = renewalSeoPages(SITE_URL, publicContent, homeV02)[pathname]
  // A single canonical product covers both styles, with a style-specific
  // share image when a customer opens the loaf link.
  if (renewed && pathname === '/cakes/brownie-cheesecake' && query.get('form') === 'loaf') {
    return { ...renewed, title:'Brownie Basque Cheesecake · Loaf | verygood chocolate',
      image:SITE_URL + '/products/renewal-photos/cheese-pound-hero.webp',
      imageAlt:'Brownie Basque Cheesecake · Loaf', imageWidth:1024, imageHeight:1024 }
  }
  if (renewed) return renewed
  if (pathname === '/cakes/fresh-strawberry-vanilla-cream-cake') return {title: 'Current menu | verygood chocolate', description: 'Explore our current menu.', canonical: `${SITE_URL}${pathname}`, noindex: true}
  if (pathname === '/portfolio') {
    const image = portfolioSeo.image
    return {
      title: portfolioSeo.title, description: portfolioSeo.description,
      canonical: `${SITE_URL}/portfolio`,
      image: `${SITE_URL}${image.src}`, imageType: 'image/webp', imageWidth: image.width, imageHeight: image.height,
      structuredData: [{ '@type': 'AboutPage', '@id': `${SITE_URL}/portfolio#webpage`, name: portfolioSeo.title, url: `${SITE_URL}/portfolio`, inLanguage: 'en-AU', about: { '@id': `${SITE_URL}/#organization` } }, auOrganizationSchema(SITE_URL, publicContent.site)],
    }
  }
  if (publicSeo[pathname]) return publicSeo[pathname]
  const cakeDetailSeo = getLegacyCakeSeo(pathname)
  if (cakeDetailSeo) return cakeDetailSeo
  if (privateSeo[pathname]) return privateSeo[pathname]
  if (pathname.startsWith('/admin')) {
    return {
      title: `Admin | ${brand}`,
      description: `${brand} administration.`,
      noindex: true,
    }
  }
  return {
    title: `Page Not Found | ${brand}`,
    description: 'The requested page could not be found.',
    noindex: true,
  }
}

export function applySeoConfig(config: SeoConfig, pathname: string) {
  const canonical = config.canonical || `${SITE_URL}${pathname}`
  const defaultImage = publicContent.site.defaultSocialImage
  const image = config.omitImage ? null : config.image || SITE_URL + defaultImage.path
  const imageType = config.imageType || defaultImage.type
  const imageWidth = config.imageWidth || defaultImage.width
  const imageHeight = config.imageHeight || defaultImage.height

  document.title = config.title
  setMeta('meta[name="description"]', 'content', config.description)
  setMeta('meta[name="robots"]', 'content', seoRobots(config))
  setMeta('meta[property="og:type"]', 'content', config.ogType || 'website')
  setMeta('meta[property="og:title"]', 'content', config.title)
  setMeta('meta[property="og:description"]', 'content', config.description)
  setMeta('meta[property="og:url"]', 'content', canonical)
  if (image) {
    setMeta('meta[property="og:image"]', 'content', image)
    if (marketConfig.market === 'AU') setMeta('meta[property="og:image:alt"]', 'content', config.imageAlt || config.title)
    setMeta('meta[property="og:image:type"]', 'content', imageType)
    setMeta('meta[property="og:image:width"]', 'content', String(imageWidth))
    setMeta('meta[property="og:image:height"]', 'content', String(imageHeight))
  } else {
    removeMeta('meta[property="og:image"]')
    removeMeta('meta[property="og:image:alt"]')
    removeMeta('meta[property="og:image:type"]')
    removeMeta('meta[property="og:image:width"]')
    removeMeta('meta[property="og:image:height"]')
  }
  setMeta('meta[name="twitter:title"]', 'content', config.title)
  setMeta('meta[name="twitter:description"]', 'content', config.description)
  if (image) {
    setMeta('meta[name="twitter:image"]', 'content', image)
  } else {
    removeMeta('meta[name="twitter:image"]')
  }

  let canonicalElement = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!canonicalElement) {
    canonicalElement = document.createElement('link')
    canonicalElement.rel = 'canonical'
    document.head.appendChild(canonicalElement)
  }
  canonicalElement.href = canonical

  document.head.querySelectorAll('link[data-vg-hreflang]').forEach((element) => element.remove())
  config.alternateLinks?.forEach(({ hreflang, href }) => {
    const link = document.createElement('link')
    link.rel = 'alternate'
    link.hreflang = hreflang
    link.href = href
    link.dataset.vgHreflang = 'true'
    document.head.appendChild(link)
  })

  document.head.querySelectorAll('script[data-vg-structured-data]').forEach((element) => element.remove())
  config.structuredData?.forEach((data) => {
    const script = document.createElement('script')
    script.type = 'application/ld+json'
    script.dataset.vgStructuredData = 'true'
    script.text = JSON.stringify({ '@context': 'https://schema.org', ...data })
    document.head.appendChild(script)
  })
}

export function applySeo(pathname: string) {
  const route = typeof window !== 'undefined' && pathname === window.location.pathname ? pathname + window.location.search : pathname
  applySeoConfig(getSeoConfig(route), pathname)
}
