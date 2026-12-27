import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const contentPath = new URL('../src/content/au-public-pages.json', import.meta.url)
const htmlShellPath = new URL('../index.html', import.meta.url)
const content = JSON.parse(await readFile(contentPath, 'utf8'))
const htmlShell = await readFile(htmlShellPath, 'utf8')
const customerCopySources = await Promise.all([
  '../src/pages/HomePage.tsx',
  '../src/components/SiteChrome.tsx',
  '../src/lib/market.ts',
  '../src/lib/i18n.ts',
  '../src/lib/cake-detail.ts',
  '../scripts/setup-appwrite.mjs',
  '../public/llms.txt',
].map(async (path) => [path, await readFile(new URL(path, import.meta.url), 'utf8')]))

const cakePages = content.cakePages
const productStartingPrices = Object.fromEntries(
  Object.entries(cakePages)
    .filter(([, page]) => page.schema === 'product-offer')
    .map(([slug, page]) => [slug, page.startingPrice]),
)

test('AU public content owns the approved homepage contract', () => {
  assert.equal(content.home.title, 'Chocolate Cakes Sydney | Pre-order for Pickup | verygood chocolate')
  assert.equal(content.home.h1, 'Made-to-Order Chocolate Cakes in Sydney')
  assert.equal(content.home.description, "Browse made-to-order cakes and treats for pre-arranged pickup in Artarmon, Sydney: Pavé chocolate gâteau, signature gâteau loaf, cupcakes, vanilla fresh cream cake, brownie basque cheesecake, lemon cake and s'more sticks.")
  assert.equal(content.home.pickup, 'Cake pick-up · Wed & Fri 09:00–20:00 · Sat & Sun 09:00–13:00')
  assert.equal('orderingSteps' in content.home, false)
  assert.match(content.home.faq[0].answer, /Wednesday and Friday 09:00–20:00/)
  assert.equal('ctas' in content.home, false)
  assert.equal(content.cakePages['smore-stick'].availability, 'https://schema.org/InStock')
})

test('AU customer copy replaces small-batch claims with chocolatier-grade couverture chocolate', () => {
  const publicContentText = JSON.stringify(content)
  assert.doesNotMatch(publicContentText, /small[- ]batch/i)
  assert.match(publicContentText, /chocolatier-grade couverture chocolate/i)
  assert.doesNotMatch(htmlShell, /small[- ]batch/i)
  assert.match(JSON.stringify(content.site), /chocolatier-grade couverture chocolate/i)
  for (const [path, source] of customerCopySources) {
    assert.doesNotMatch(source, /small[- ]batch|소량/i, path)
    assert.match(source, /chocolatier-grade couverture chocolate|쇼콜라티에용 커버춰 초콜릿/i, path)
  }
})

test('AU public product copy and price summaries use current Whole Cake copy and two-decimal money', () => {
  const strawberryVanilla = cakePages['fresh-strawberry-vanilla-cream-cake']
  const lemon = cakePages['lemon-cake']
  const brownie = cakePages['brownie-cheesecake']
  const smore = cakePages['smore-stick']
  const buttercreamLegacy = content.legacyCakePages['buttercream-cake']

  assert.match(strawberryVanilla.description, /Real vanilla bean/)
  assert.match(strawberryVanilla.description, /fresh strawberries/)
  assert.equal(strawberryVanilla.optionSummary, 'Choose a size')

  assert.equal(buttercreamLegacy.description, 'This product is no longer part of the current cake catalogue.')
  assert.equal(buttercreamLegacy.schema, 'webpage-only')

  assert.match(cakePages['chocolate-cupcakes'].priceSummary, /Fresh Vanilla Cream.*Cacao Velvet Cream/)
  assert.match(cakePages['signature-gateau-au-chocolat'].priceSummary, /Fresh Vanilla Cream \+AUD 10\.00/)

  assert.match(smore.description, /marshmallows toasted on a stick/)
  assert.equal(smore.optionSummary, 'Bulk discounts from 6+ sticks')

  assert.equal(
    lemon.description,
    'Made with freshly squeezed lemon juice and fresh lemon zest, from the cake batter to the lemon syrup and glaze. A bright, citrus-forward little cake finished with real lemon flavour in every step.',
  )
  assert.equal(
    brownie.description,
    'A rich dark chocolate brownie base topped with a baked Basque-style cheesecake layer. Two contrasting textures come together in one chocolate-and-cheesecake dessert.',
  )
  assert.doesNotMatch(brownie.description, /6 inch|serving 8|three finishing options/i)
  for (const page of Object.values(cakePages)) {
    assert.match(page.priceSummary, /AUD \d+\.\d{2}/, page.name)
    assert.doesNotMatch(page.priceSummary, /(?:From |\+)?AUD \d+(?![\d.])/, page.name)
  }
})

test('HTML shell fallback uses the current eight-cake homepage description', () => {
  assert.ok(htmlShell.includes(content.home.description))
  assert.equal(htmlShell.includes('chocolate Basque cheesecake, pound cake and cupcakes'), false)
})

test('AU cake pages own starting prices and final schema modes', () => {
  assert.deepEqual(productStartingPrices, {
    'pave-chocolate-cake': 79,
    'fresh-strawberry-vanilla-cream-cake': 65,
    'chocolate-cupcakes': 31,
    'signature-gateau-au-chocolat': 45,
    'lemon-cake': 36,
    'brownie-cheesecake': 85,
    'smore-stick': 4.5,
  })
  assert.equal(content.legacyCakePages['buttercream-cake'].schema, 'webpage-only')
  assert.equal(content.legacyCakePages['buttercream-cake'].startingPrice, null)
  assert.equal(content.legacyCakePages['fresh-strawberry-chocolate-cream-cake'].schema, 'webpage-only')
  assert.equal(content.legacyCakePages['fresh-strawberry-chocolate-cream-cake'].startingPrice, null)
  assert.equal(content.legacyCakePages['chocolate-pound-cake-and-cupcakes'].schema, 'webpage-only')
  assert.equal(content.legacyCakePages['chocolate-pound-cake-and-cupcakes'].startingPrice, null)
  assert.equal(Object.hasOwn(content.legacyCakePages['chocolate-pound-cake-and-cupcakes'], 'aggregateOffer'), false)
  assert.equal(Object.hasOwn(content.legacyCakePages['chocolate-pound-cake-and-cupcakes'], 'product'), false)
  assert.equal(content.legacyCakePages['vanilla-fresh-cream-cake'].schema, 'webpage-only')
  assert.equal(content.legacyCakePages['vanilla-fresh-cream-cake'].startingPrice, null)
  assert.equal(Object.hasOwn(content.legacyCakePages['vanilla-fresh-cream-cake'], 'product'), false)
  assert.equal(Object.hasOwn(content.legacyCakePages['vanilla-fresh-cream-cake'], 'aggregateOffer'), false)
})

test('AU public content has no guide output and includes every known direct-access noindex route', () => {
  assert.equal(content.guides, undefined)
  assert.equal(content.home.relatedGuides, undefined)
  assert.ok(content.knownDirectAccessRoutes.includes('/reserve'))
  assert.ok(content.knownDirectAccessRoutes.includes('/admin/reviews'))
  assert.ok(!content.knownDirectAccessRoutes.includes('/cakes/christmas-gift-set'))
  assert.deepEqual(content.noindexOperationalRoutes, [
    '/cart',
    '/reserve',
    '/complete',
    '/lookup',
    '/class-reserve',
    '/class-complete',
    '/calendar',
    '/review',
    '/admin',
    '/admin/login',
    '/admin/reservations',
    '/admin/classes',
    '/admin/reviews',
  ])
})
