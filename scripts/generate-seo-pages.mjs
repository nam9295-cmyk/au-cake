import { ARTARMON_ADDRESS } from '../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { auOrganizationSchema, renewalSeoPages, seoRobots, classArchiveSeo } from '../appwrite-functions/reservation-api/src/au-renewal-seo.js'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import auPublicPages from '../src/content/au-public-pages.json' with { type: 'json' }
import homeV02 from '../src/content/au-home-v02.json' with { type: 'json' }
import { CHOCOLATE_PRODUCTS } from '../appwrite-functions/reservation-api/src/chocolate-products.js'
import { getHogirlSeoDefinitions } from './hogirl-seo.mjs'
import { getPortfolioSeoDefinition } from './portfolio-seo.mjs'
import { getServiceSeoDefinitions } from './services-seo.mjs'
import { renderAuLlms } from './render-au-llms.mjs'
import { publishedJournalEntries, storefrontReading, readingHtml } from './journal-relations.mjs'
import { addHomeLoading } from './au-loading.mjs'
import kr from '../src/content/kr-seo.json' with { type: 'json' }
import { seoMarket } from './seo-market.mjs'

const { market, siteUrl, brand } = seoMarket()
const isAuMarket = market === 'AU'
const distDir = join(process.cwd(), 'dist')
const defaultSocialImage = auPublicPages.site.defaultSocialImage
const defaultSocialImageUrl = `${siteUrl}${defaultSocialImage.path}`

const seoBuildTime = new Date()
const organization = isAuMarket ? auOrganizationSchema(siteUrl, auPublicPages.site, seoBuildTime) : null

const cakeEntries = Object.entries(auPublicPages.cakePages).map(([slug, page]) => ({ slug, ...page }))
const legacyCakeEntries = Object.entries(auPublicPages.legacyCakePages).map(([slug, page]) => ({ slug, ...page }))
const chocolateFamilies = [...new Set(Object.values(CHOCOLATE_PRODUCTS).map((product) => product.family))]
const chocolateEntries = isAuMarket ? chocolateFamilies.map((slug) => {
  const variants = Object.values(CHOCOLATE_PRODUCTS).filter((product) => product.family === slug)
  return { slug, name: variants[0].name, variants }
}) : []
const chocolateDescription = 'Explore the verygood chocolate collection, choose your pack and request Artarmon pick-up.'
const cakeListItems = cakeEntries.map((cake, index) => ({
  '@type': 'ListItem',
  position: index + 1,
  name: cake.name,
  url: `${siteUrl}/cakes/${cake.slug}`,
}))
const cakeItemList = {
  '@type': 'ItemList',
  '@id': `${siteUrl}/cakes#item-list`,
  name: `${brand} Sydney cake catalogue`,
  numberOfItems: cakeListItems.length,
  itemListElement: cakeListItems,
}

const homeFaqPage = {
  '@type': 'FAQPage',
  '@id': `${siteUrl}/#faq`,
  mainEntity: auPublicPages.home.faq.map((item) => ({
    '@type': 'Question',
    name: item.question,
    acceptedAnswer: {
      '@type': 'Answer',
      text: item.answer,
    },
  })),
}

function canonicalFor(path) {
  return path === '/' ? siteUrl : `${siteUrl}${path}`
}

function imageFor(page) {
  return page.imagePath ? `${siteUrl}${page.imagePath}` : undefined
}

function breadcrumb(path, name) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${canonicalFor(path)}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: siteUrl },
      { '@type': 'ListItem', position: 2, name: 'Cakes', item: `${siteUrl}/cakes` },
      { '@type': 'ListItem', position: 3, name, item: canonicalFor(path) },
    ],
  }
}

function productSchema(cake, path) {
  return {
    '@type': 'Product',
    '@id': `${canonicalFor(path)}#product`,
    name: cake.name,
    description: cake.description,
    ...(imageFor(cake) ? { image: imageFor(cake) } : {}),
    brand: { '@type': 'Brand', name: brand },
    category: 'Made-to-order cake',
    offers: {
      '@type': 'Offer',
      url: canonicalFor(path),
      priceCurrency: 'AUD',
      price: cake.startingPrice,
      ...(cake.availability ? { availability: cake.availability } : {}),
      seller: organization,
    },
  }
}

function cakeFallback(cake) {
  const isLegacy = cake.schema === 'webpage-only'
  const image = imageFor(cake)
  const legacyActions = cake.slug === 'chocolate-pound-cake-and-cupcakes'
    ? '<p><a href="/cakes/signature-gateau-au-chocolat">Signature Gâteau au Chocolat</a> · <a href="/cakes/chocolate-cupcakes">Chocolate Cupcakes</a></p>'
    : cake.slug === 'chocolatiers-basque-cheesecake'
      ? '<p><a href="/cakes">View current cakes</a></p>'
      : cake.slug === 'vanilla-fresh-cream-cake'
        ? '<p><a href="/cakes">View current cakes</a></p>'
        : '<p><a href="/reserve">Request this cake</a></p>'
  const productDetails = isLegacy ? '' : `
        <p><strong>Price guide:</strong> ${escapeHtml(cake.priceSummary)}</p>
        <p><strong>Options:</strong> ${escapeHtml(cake.optionSummary)}</p>
        <p>Made to order for pre-arranged pickup at ${escapeHtml(ARTARMON_ADDRESS)}. Availability is checked after your request and payment is confirmed separately.</p>`
  return `
      <main class="seo-fallback">
        <p><a href="/cakes">View all cakes</a></p>
        <h1>${escapeHtml(cake.name)}</h1>
        ${image ? `<p><img src="${image}" alt="${escapeHtml(cake.imageAlt)}" width="${cake.imageWidth}" height="${cake.imageHeight}" loading="eager" decoding="async" /></p>` : ''}
        <p>${escapeHtml(cake.description)}</p>
        ${productDetails}
        ${legacyActions}
      </main>`
}

function cakePageConfig(cake, robots = 'index, follow') {
  const path = `/cakes/${cake.slug}`
  const image = imageFor(cake)
  const isWebPageOnly = cake.schema === 'webpage-only'
  return {
    title: cake.title,
    description: cake.description,
    robots,
    ogType: isWebPageOnly ? 'website' : 'product',
    ...(image ? {} : { omitImage: true }),
    ...(image ? { image, imageType: cake.imageType, imageWidth: cake.imageWidth, imageHeight: cake.imageHeight } : {}),
    structuredData: isWebPageOnly
      ? [
          {
            '@type': 'WebPage',
            '@id': `${canonicalFor(path)}#webpage`,
            name: cake.name,
            description: cake.description,
            url: canonicalFor(path),
          },
          breadcrumb(path, cake.name),
        ]
      : [productSchema(cake, path), breadcrumb(path, cake.name)],
    fallbackHtml: cakeFallback(cake),
  }
}

const privatePages = {
  ...(isAuMarket ? {
    '/admin/members': {title:`Members Admin | ${brand}`,description:'Private member administration.',output:'directory',extensionlessAlias:true},
    '/account': {title:`My Account | ${brand}`,description:'Private customer account.',output:'directory',extensionlessAlias:true},
    '/account/auth/callback': {title:`Sign in | ${brand}`,description:'Private authentication return.',output:'directory',extensionlessAlias:true},
  } : {}),
  '/cart': {
    title: `Your Cart | ${brand}`,
    description: `Review your selected cakes before sending one cake request to ${brand} Sydney.`,
  },
  '/reserve': {
    title: `Request a Chocolate Cake | ${brand}`,
    description: `Submit a cake booking request to ${brand} Sydney.`,
  },
  '/complete': {
    title: `Cake Booking Summary | ${brand}`,
    description: 'Review your cake booking or look up an existing request.',
  },
  '/lookup': {
    title: `Find Your Booking | ${brand}`,
    description: `Look up an existing ${brand} booking.`,
  },
  '/class-reserve': {
    title: `Request a Kids Cake Class | ${brand}`,
    description: 'Submit a private kids cake class booking request.',
  },
  '/class-complete': {
    title: `Class Booking Summary | ${brand}`,
    description: 'Review your kids cake class booking or look up an existing request.',
  },
  '/calendar': {
    title: `Private Schedule | ${brand}`,
    description: 'Private read-only booking schedule.',
  },
  '/review': {
    title: `Share Your Review | ${brand}`,
    description: `Share private feedback about your ${brand} experience.`,
  },
  '/admin': {
    title: `Admin | ${brand}`,
    description: `${brand} administration.`,
  },
  '/admin/login': {
    title: `Admin Login | ${brand}`,
    description: `${brand} administration login.`,
  },
  '/admin/reservations': {
    title: `Cake Reservations Admin | ${brand}`,
    description: `${brand} cake reservation administration.`,
  },
  '/admin/classes': {
    title: `Class Reservations Admin | ${brand}`,
    description: `${brand} class reservation administration.`,
  },
  '/admin/reviews': {
    title: `Review Moderation Admin | ${brand}`,
    description: 'Private review moderation administration.',
  },
}

const homeFallback = `
      <main class="seo-fallback">
        <h1>${escapeHtml(isAuMarket ? homeV02.headline : auPublicPages.home.h1)}</h1>
        <p>${escapeHtml(isAuMarket ? homeV02.description : auPublicPages.home.hero)}</p>
        <p><strong>${escapeHtml(auPublicPages.home.pickup)}</strong></p>
        <section>
          <h2>Chocolate cakes available to request</h2>
          <ul>${cakeEntries.map((cake) => `<li><a href="/cakes/${cake.slug}">${escapeHtml(cake.name)}</a> — ${escapeHtml(cake.priceSummary)}</li>`).join('')}</ul>
        </section>
        <section>
          <h2>Sydney cake order FAQ</h2>
          ${auPublicPages.home.faq.map((item) => `<article><h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p></article>`).join('')}
        </section>
      </main>`

const pages = {
  '/': {
    title: auPublicPages.home.title,
    description: isAuMarket ? homeV02.description : auPublicPages.home.description,
    robots: 'index, follow',
    structuredData: [
      organization,
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        url: siteUrl,
        name: `${brand} Sydney`,
        publisher: { '@id': `${siteUrl}/#organization` },
        inLanguage: auPublicPages.site.language,
      },
      cakeItemList,
      homeFaqPage,
    ],
    fallbackHtml: homeFallback,
  },
  '/cakes': {
    title: auPublicPages.catalogue.title,
    description: auPublicPages.catalogue.description,
    robots: 'index, follow',
    structuredData: [
      organization,
      {
        '@type': 'CollectionPage',
        '@id': `${siteUrl}/cakes#collection`,
        name: auPublicPages.catalogue.collectionName,
        description: auPublicPages.catalogue.description,
        url: `${siteUrl}/cakes`,
        mainEntity: `${siteUrl}/cakes#item-list`,
      },
      cakeItemList,
    ],
    fallbackHtml: `
      <main class="seo-fallback">
        <h1>${escapeHtml(auPublicPages.catalogue.h1)}</h1>
        <p>${escapeHtml(auPublicPages.catalogue.intro)}</p>
        <ul>${cakeEntries.map((cake) => `<li><a href="/cakes/${cake.slug}">${escapeHtml(cake.name)}</a> — ${escapeHtml(cake.priceSummary)}</li>`).join('')}</ul>
      </main>`,
  },
  ...(isAuMarket ? {
    '/chocolates': {
      title: `Chocolates | ${brand}`,
      description: chocolateDescription,
      robots: 'noindex, nofollow',
      omitImage: true,
      fallbackHtml: `
      <main class="seo-fallback">
        <h1>CHOCOLATES</h1>
        <p>${escapeHtml(chocolateDescription)}</p>
        <ul>${chocolateEntries.map((entry) => `<li><a href="/chocolates/${entry.slug}">${escapeHtml(entry.name)}</a></li>`).join('')}</ul>
      </main>`,
    },
    ...Object.fromEntries(chocolateEntries.map((entry) => {
      const path = `/chocolates/${entry.slug}`
      return [path, {
        title: `${entry.name} | ${brand}`,
        description: chocolateDescription,
        robots: 'noindex, nofollow',
        omitImage: true,
        fallbackHtml: `
      <main class="seo-fallback">
        <p><a href="/chocolates">View all chocolates</a></p>
        <h1>${escapeHtml(entry.name)}</h1>
        <p>${escapeHtml(chocolateDescription)}</p>
        <ul>${entry.variants.map((variant) => `<li>${escapeHtml(variant.saleUnit)} — AUD ${(variant.unitPriceCents / 100).toFixed(2)}</li>`).join('')}</ul>
      </main>`,
      }]
    })),
  } : {}),
  '/classes': {
    title: auPublicPages.classes.title,
    description: auPublicPages.classes.description,
    robots: 'index, follow',
    structuredData: [
      organization,
      {
        '@type': 'Course',
        '@id': `${siteUrl}/classes#course`,
        name: auPublicPages.classes.courseName,
        description: auPublicPages.classes.courseDescription,
        url: `${siteUrl}/classes`,
        provider: { '@id': `${siteUrl}/#organization` },
        educationalLevel: auPublicPages.classes.educationalLevel,
        inLanguage: auPublicPages.site.language,
        offers: {
          '@type': 'AggregateOffer',
          url: `${siteUrl}/class-reserve`,
          priceCurrency: 'AUD',
          lowPrice: auPublicPages.classes.baseLowPrice,
          highPrice: auPublicPages.classes.baseHighPrice,
        },
      },
    ],
    fallbackHtml: `
      <main class="seo-fallback">
        <h1>${escapeHtml(auPublicPages.classes.h1)}</h1>
        <p>${escapeHtml(auPublicPages.classes.intro)}</p>
        <section>
          <h2>Basic and Advanced Spring Vacation classes</h2>
          <p>${escapeHtml(auPublicPages.classes.courseDescription)}</p>
        </section>
        <section>
          <h2>Price Guide</h2>
          <p>Base course/package range: AUD ${auPublicPages.classes.baseLowPrice}–${auPublicPages.classes.baseHighPrice.toFixed(2)}.</p>
          <p>${escapeHtml(auPublicPages.classes.packageSummary)}</p>
          <p>${escapeHtml(auPublicPages.classes.extensionSummary)}</p>
          <p>Availability and full payment must be confirmed before the booking is complete. Parents must declare allergies and dietary requirements before confirmation.</p>
          <p><a href="/class-reserve" rel="nofollow">Request a kids cake class</a> or return to <a href="/">Sydney cake orders</a>.</p>
        </section>
      </main>`,
  },
  '/reviews': {
    title: auPublicPages.reviews.title,
    description: auPublicPages.reviews.description,
    robots: 'index, follow',
    structuredData: [organization],
    fallbackHtml: `
      <main class="seo-fallback">
        <h1>${escapeHtml(auPublicPages.reviews.h1)}</h1>
        <p>${escapeHtml(auPublicPages.reviews.intro)}</p>
        <p><a href="/cakes">View our cakes</a> or learn about <a href="/classes">kids cake decorating classes</a>.</p>
      </main>`,
  },
  ...Object.fromEntries(cakeEntries.map(cake => [`/cakes/${cake.slug}`, cakePageConfig(cake)])),
  ...Object.fromEntries(legacyCakeEntries.map(cake => [`/cakes/${cake.slug}`, cakePageConfig(cake, 'noindex, nofollow')])),
  ...Object.fromEntries(Object.entries(auPublicPages.standalonePages).map(([path, page]) => [path, {
    title: page.title,
    description: page.description,
    robots: 'index, follow',
    fallbackHtml: `
      <main class="seo-fallback">
        <h1>${escapeHtml(page.h1)}</h1>
        <p>${escapeHtml(page.intro)}</p>
        <p>${escapeHtml(page.priceSummary)}</p>
        <p>${escapeHtml(page.pickup)}</p>
      </main>`,
  }])),
  ...Object.fromEntries(Object.entries(privatePages).map(([path, page]) => [path, { ...page, robots: 'noindex, nofollow' }])),
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function upsertHeadTag(html, pattern, tag) {
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace('</head>', `    ${tag}\n  </head>`)
}

function removeHeadTag(html, pattern) {
  return html.replace(pattern, '')
}

function renderPage(template, path, config) {
  const canonical = config.canonical || canonicalFor(path)
  const title = escapeHtml(config.title)
  const description = escapeHtml(config.description)
  const image = config.omitImage ? null : config.image || defaultSocialImageUrl
  const imageType = config.imageType || defaultSocialImage.type
  const imageWidth = config.imageWidth || defaultSocialImage.width
  const imageHeight = config.imageHeight || defaultSocialImage.height
  const imageAlt = escapeHtml(config.imageAlt || config.title)

  let rendered = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`)
    .replace(/<meta\s+name="description"[\s\S]*?\/>/, `<meta name="description" content="${description}" />`)
    .replace(/<meta\s+name="robots"[\s\S]*?\/>/, `<meta name="robots" content="${seoRobots(config)}" />`)
    .replace(/<link\s+rel="canonical"[\s\S]*?\/>/, `<link rel="canonical" href="${canonical}" />`)
    .replace(/<meta\s+property="og:title"[\s\S]*?\/>/, `<meta property="og:title" content="${title}" />`)
    .replace(/<meta\s+property="og:description"[\s\S]*?\/>/, `<meta property="og:description" content="${description}" />`)
    .replace(/<meta\s+property="og:url"[\s\S]*?\/>/, `<meta property="og:url" content="${canonical}" />`)
    .replace(/<meta\s+name="twitter:title"[\s\S]*?\/>/, `<meta name="twitter:title" content="${title}" />`)
    .replace(/<meta\s+name="twitter:description"[\s\S]*?\/>/, `<meta name="twitter:description" content="${description}" />`)

  if (config.htmlLang) {
    rendered = rendered.replace(/<html\s+lang="[^"]*">/, `<html lang="${escapeHtml(config.htmlLang)}">`)
  }

  rendered = upsertHeadTag(rendered, /<meta\s+property="og:type"[\s\S]*?\/>/, `<meta property="og:type" content="${config.ogType || 'website'}" />`)
  rendered = upsertHeadTag(rendered, /<meta\s+property="og:site_name"[\s\S]*?\/>/, `<meta property="og:site_name" content="${brand}" />`)
  if (image) {
    if (isAuMarket) rendered = upsertHeadTag(rendered, /<meta\s+property="og:image:alt"[\s\S]*?\/>/, `<meta property="og:image:alt" content="${imageAlt}" />`)
    rendered = upsertHeadTag(rendered, /<meta\s+property="og:image"[\s\S]*?\/>/, `<meta property="og:image" content="${image}" />`)
    rendered = upsertHeadTag(rendered, /<meta\s+property="og:image:type"[\s\S]*?\/>/, `<meta property="og:image:type" content="${imageType}" />`)
    rendered = upsertHeadTag(rendered, /<meta\s+property="og:image:width"[\s\S]*?\/>/, `<meta property="og:image:width" content="${imageWidth}" />`)
    rendered = upsertHeadTag(rendered, /<meta\s+property="og:image:height"[\s\S]*?\/>/, `<meta property="og:image:height" content="${imageHeight}" />`)
    rendered = upsertHeadTag(rendered, /<meta\s+name="twitter:image"[\s\S]*?\/>/, `<meta name="twitter:image" content="${image}" />`)
  } else {
    rendered = removeHeadTag(rendered, /\s*<meta\s+property="og:image"[\s\S]*?\/>/)
    rendered = removeHeadTag(rendered, /\s*<meta\s+property="og:image:type"[\s\S]*?\/>/)
    rendered = removeHeadTag(rendered, /\s*<meta\s+property="og:image:width"[\s\S]*?\/>/)
    rendered = removeHeadTag(rendered, /\s*<meta\s+property="og:image:height"[\s\S]*?\/>/)
    rendered = removeHeadTag(rendered, /\s*<meta\s+name="twitter:image"[\s\S]*?\/>/)
  }
  rendered = upsertHeadTag(rendered, /<meta\s+name="twitter:card"[\s\S]*?\/>/, '<meta name="twitter:card" content="summary_large_image" />')

  rendered = rendered.replace(/\s*<link\s+rel="alternate"\s+data-vg-hreflang="static"[^>]*>/g, '')
  if (config.alternateLinks?.length) {
    const alternateTags = config.alternateLinks
      .map((link) => `<link rel="alternate" data-vg-hreflang="static" hreflang="${escapeHtml(link.hreflang)}" href="${escapeHtml(link.href)}" />`)
      .join('\n    ')
    rendered = rendered.replace('</head>', `    ${alternateTags}\n  </head>`)
  }

  if (config.structuredData?.length) {
    const scripts = config.structuredData
      .map((data) => `<script type="application/ld+json" data-vg-structured-data="static">${JSON.stringify({ '@context': 'https://schema.org', ...data })}</script>`)
      .join('\n    ')
    rendered = rendered.replace('</head>', `    ${scripts}\n  </head>`)
  }

  if (isAuMarket && path === '/') rendered = addHomeLoading(rendered)
  if (!config.fallbackHtml) return rendered
  const content = isAuMarket && path === '/' ? config.fallbackHtml.replace('<main>', '<main data-au-static-home>') : config.fallbackHtml
  return rendered.replace('<div id="root"></div>', `<div id="root">${content}</div>`)
}

const template = await readFile(join(distDir, 'index.html'), 'utf8')
const templateWithoutCatalog = removeHeadTag(template, /\s*<link\b[^>]*\bdata-au-catalog\b[^>]*>/g)
const hogirlSeo = isAuMarket ? await getHogirlSeoDefinitions({ siteUrl, brand }) : null
const portfolioPages = isAuMarket ? { '/portfolio': await getPortfolioSeoDefinition(siteUrl) } : {}
if (isAuMarket) portfolioPages['/portfolio'].structuredData.push(organization)
const servicePages = isAuMarket ? await getServiceSeoDefinitions(siteUrl) : {}
const renewedPages = isAuMarket ? renewalSeoPages(siteUrl, auPublicPages, homeV02, seoBuildTime) : {}
const publishedStories = isAuMarket ? publishedJournalEntries() : []
if (isAuMarket) {
  for (const [path, links] of Object.entries(storefrontReading(publishedStories))) {
    const config = renewedPages[path]
    if (config) config.fallbackHtml = config.fallbackHtml.replace('</main>', () => readingHtml('Related Journal', links, escapeHtml) + '</main>')
  }
}
if (isAuMarket) pages['/classes'] = classArchiveSeo(siteUrl)
// Service hubs use the same rendered components and metadata as the live UI.
const allPages = isAuMarket
  ? { ...pages, ...hogirlSeo.pages, ...portfolioPages, ...renewedPages, ...servicePages }
  : Object.fromEntries([...Object.keys(kr.pages), ...kr.privatePaths, ...kr.legacyPaths].map(path => {
      const page = kr.pages[path]
      return [path, {
        title: page?.title ?? brand, description: page?.description ?? brand,
        htmlLang: kr.language, noindex: !page, omitImage: true,
        fallbackHtml: page ? `<main class="seo-fallback"><h1>${escapeHtml(page.title)}</h1><p>${escapeHtml(page.description)}</p></main>` : '',
      }]
    }))
if (isAuMarket) for (const path of Object.keys(allPages)) {
 if (/^\/cakes\/(levain-cookies|fresh-strawberry-vanilla-cream-cake)$/.test(path)) allPages[path] = { title: 'Current menu | verygood chocolate', description: 'Explore our current menu.', noindex: true, fallbackHtml: '<main><h1>Explore our current menu</h1><a href="/cakes">Cake &amp; Bake</a></main>' }
}
for (const [path, config] of Object.entries(allPages)) {
  const outputPath = path === '/' ? join(distDir, 'index.html')
    : config.output === 'directory' || path === '/cakes/custom-cake' || (isAuMarket && Object.hasOwn(auPublicPages.standalonePages, path)) ? join(distDir, path.slice(1), 'index.html')
      : join(distDir, `${path.slice(1)}.html`)
  await mkdir(dirname(outputPath), { recursive: true })
  const usesCatalog = path !== '/' && Object.hasOwn(renewedPages, path)
  const rendered = renderPage(usesCatalog ? template : templateWithoutCatalog, path, config)
  await writeFile(outputPath, rendered)
  // Vite resolves /path through path.html and /path/ through path/index.html.
  // Both use the same document and canonical URL, including without JavaScript.
  if (config.extensionlessAlias || path === '/cakes/custom-cake') {
    await writeFile(join(distDir, `${path.slice(1)}.html`), rendered)
  }
}

const indexablePaths = isAuMarket ? [
  ...new Set([
    '/',
    '/cakes',
    ...Object.keys(renewedPages).filter(path => !renewedPages[path].noindex),
    ...Object.keys(auPublicPages.standalonePages),
    '/classes',
    '/reviews',
    ...hogirlSeo.indexablePaths,
    ...Object.keys(portfolioPages),
    ...Object.keys(servicePages),
  ]),
] : Object.keys(kr.pages)
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexablePaths.filter(path => seoRobots(allPages[path] || {}) === 'index, follow').map((path) => `  <url><loc>${canonicalFor(path)}</loc></url>`).join('\n')}
</urlset>
`
await writeFile(join(distDir, 'sitemap.xml'), sitemap)

const llms = isAuMarket
  ? renderAuLlms(auPublicPages, hogirlSeo.llmsEntries, { stories: publishedStories, services: servicePages, now: seoBuildTime })
  : [`# ${brand}`, '', ...indexablePaths.map(path =>
      `- ${allPages[path].title}: ${allPages[path].description} ${canonicalFor(path)}`), ''].join('\n')
await writeFile(join(distDir, 'llms.txt'), llms)

// Vite copies these public AU files into dist before this step. Keep the source files intact.
if (!isAuMarket) {
  for (const name of ['pave-strawberry','basque-cream-strawberry','gateau-buttercream','gateau-buttercream-strawberry','gateau-whipped-cream','gateau-whipped-cream-strawberry']) {
    for (const width of [480,960]) await rm(join(distDir, 'products', `${name}-${width}.webp`), {force:true})
  }
  // Vite also copies AU-only product photography into a KR build by default.
  for (const id of ['christmas-gift-set', 'dot-cake', 'keepsakes', 'mochi-detail']) {
    await rm(join(distDir, 'products', id), { recursive: true, force: true })
  }
  for (const photo of ['mochi-yakgwa', 'mochi-mango', 'mochi-mochi-7']) {
    await rm(join(distDir, 'products', 'renewal-photos', photo + '.webp'), { force: true })
  }
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8')
  await writeFile(join(distDir, 'robots.txt'), robots.replace(/^Sitemap:.*$/m, `Sitemap: ${siteUrl}/sitemap.xml`))
  await writeFile(join(distDir, '404.html'), `<!doctype html>
<html lang="${kr.language}"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex, follow" /><title>페이지를 찾을 수 없습니다 | ${brand}</title></head>
<body><main><h1>페이지를 찾을 수 없습니다</h1><a href="/">${brand} 홈으로 돌아가기</a></main></body></html>
`)
}

console.log(`Generated ${Object.keys(allPages).length} route-specific SEO pages and ${indexablePaths.length} sitemap URLs for ${market}.`)
