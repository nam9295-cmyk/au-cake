import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { rolldown } from 'rolldown'
import postcss from 'postcss'

const baseline = '398093eab6474e94200ab33121916780e7450b9b'
const cached = new Map()

function render(market, original = false) {
  const key = `${market}-${original}`
  if (!cached.has(key)) cached.set(key, renderPages(market, original))
  return cached.get(key)
}

async function renderPages(market, original) {
  const directory = await mkdtemp(join(tmpdir(), 'phase1-market-'))
  const bundle = await rolldown({
    input: 'phase1-render-test', platform: 'node',
    transform: { jsx: { runtime: 'automatic' }, define: { 'import.meta.env': JSON.stringify({ VITE_MARKET: market }) } },
    plugins: [{
      name: 'phase1-render',
      resolveId(id) {
        if (id === 'phase1-render-test') return resolve('phase1-render-test.ts')
        // The checkpoint imports the same photos from their former source locations.
        if (original && /^\.\/assets\/(cupcake-hero\.webp|basquecheesecake\.webp|pave-cake-card\.jpg)$/.test(id)) {
          return resolve('public/redesign', id.split('/').at(-1))
        }
      },
      load(id) {
        if (id.endsWith('/phase1-render-test.ts')) return `
          import React from 'react';
          import { renderToStaticMarkup } from 'react-dom/server';
          import CakesPage from './src/CakesPage';
          import CakeDetailPage from './src/CakeDetailPage';
          import { CustomCakePage } from './src/pages/CustomCakePage';
          import { HomePage } from './src/pages/HomePage';
          ${original ? 'const App = null' : "import App from './src/App'"}
          import { CartProvider } from './src/CartProvider';
          import AuRenewalCatalog from './src/pages/AuRenewalCatalog';
          import { getPageFromPath } from './src/lib/app-routes';
          import { getSeoConfig } from './src/lib/seo';
          import { RENEWAL_CARDS } from './appwrite-functions/reservation-api/src/au-renewal-catalog.js';
          import { getAuHomeCollections } from './src/lib/au-home';
          const props = { language: '${market === 'KR' ? 'ko' : 'en'}', navigate() {},
            navigateToCake() {}, setLanguage() {}, cartItemCount: 2, onComplete() {},
            onOpenCake() {}, onBack() {}, onBrowseCakes() {}, onAddToOrder() {}, onViewOrder() {} };
          const html = (component, extra = {}) => renderToStaticMarkup(React.createElement(component, {...props, ...extra}));
          const routed = href => {
            const location = new URL(href,'https://example.test');
            globalThis.window = { location, localStorage: { getItem() { return null } } };
            return renderToStaticMarkup(React.createElement(CartProvider, null, React.createElement(App, {Catalog: AuRenewalCatalog})));
          };
          const kr = '${market}' === 'KR';
          const chocolates = ['/chocolates', ...RENEWAL_CARDS.chocolates.map(card => card.href)];
          const paths = [...chocolates, '/chocolates/unknown'];
          const legacy = kr ? {
            home: html(HomePage), cakes: html(CakesPage), cake: html(CakeDetailPage, {slug:'pave-chocolate-cake'}),
            cupcake: html(CakeDetailPage, {slug:'chocolate-cupcakes'}), custom: html(CustomCakePage),
          } : null;
          const shop = kr ? paths : [
            '/', '/cakes', '/celebrate', '/keepsakes', ...paths,
            ...Object.values(RENEWAL_CARDS).flat().map(card => card.href),
            '/cakes/halloween-meringue', '/cakes/fresh-strawberry-vanilla-cream-cake',
            '/chocolates/chocolate-mochi/', '/cakes/smore-bouquet.html',
          ];
          console.log(JSON.stringify({
            legacy,
            markup: ${original} ? {} : Object.fromEntries([...new Set(shop)].map(href => [href, routed(href)])),
            homeCollections: kr ? [] : getAuHomeCollections('en'),
            custom: kr ? null : html(CustomCakePage),
            chocolateSeo: chocolates.map(getSeoConfig),
            routes: paths.map(getPageFromPath),
          }));
        `
        const relative = id.replace(`${resolve('.')}/`, '')
        if (original && ['src/CakesPage.tsx', 'src/CakeDetailPage.tsx', 'src/pages/CustomCakePage.tsx', 'src/pages/HomePage.tsx', 'src/lib/smore.ts', 'src/lib/smore-quantity.ts'].includes(relative)) {
          return execFileSync('git', ['show', `${baseline}:${relative}`], { encoding: 'utf8' })
        }
        if (/\.(png|jpg|webp|svg)$/.test(id)) return `export default ${JSON.stringify(relative.replace(/^public\//, '/'))}`
      },
    }],
  })
  try {
    const file = join(directory, 'render.mjs')
    await bundle.write({ dir: directory, entryFileNames: 'render.mjs', format: 'esm' })
    return JSON.parse(execFileSync(process.execPath, [file], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, env: { ...process.env, VITE_MARKET: market } }))
  } finally {
    await bundle.close()
    await rm(directory, { recursive: true, force: true })
  }
}

test('AU route entry renders the current home, collections and offer details together', async () => {
  const { markup, homeCollections } = await render('AU')
  const categories = { whole: '/cakes', chocolates: '/chocolates', keepsakes: '/keepsakes' }
  for (const group of homeCollections) {
    const listing = markup[categories[group.id]]
    assert.match(listing, /renewal-collection/)
    assert.equal((listing.match(/data-au-product=/g) || []).length, group.products.length)
    for (const product of group.products) {
      const article = listing.split('data-au-product="' + product.id + '"')[1]?.split('</article>')[0]
      assert.ok(article?.includes('href="' + product.href + '"'), product.href)
      if (product.image) {
        assert.ok(article.includes('src="' + product.image + '"'), product.id)
        assert.equal(readFileSync('public' + product.image).toString('ascii', 8, 12), 'WEBP')
      }
      if (product.price) assert.ok(article.includes(product.price), product.id)
      const detail = markup[product.href]
      assert.equal((detail.match(/<h1[ >]/g) || []).length, 1, product.href)
      assert.match(detail, /au-pave-sticky-order/, product.href)
      assert.doesNotMatch(detail, /au-redesign-category|cake-detail-not-found|au-chocolate-variants/, product.href)
    }
  }
  assert.match(markup['/celebrate'], /href="\/cakes\/smore-stick"/)
  assert.match(markup['/celebrate'], /href="\/cakes\/smore-bouquet"/)
  assert.match(markup['/chocolates'], /smore-stick/)
  assert.match(markup['/cakes/smore-bouquet.html'], /au-pave-sticky-order/)
  assert.match(markup['/chocolates/chocolate-mochi/'], /au-pave-sticky-order/)
})

test('AU purchases have active almond packs, loaf and whole options, and retired routes are preserved', async () => {
  const { markup } = await render('AU')
  const almond = markup['/chocolates/almond-chocoball']
  assert.equal((almond.match(/class="renewal-option-photo/g) || []).length, 6)
  for (const price of ['12.00', '60.00', '25.00', '50.00']) assert.ok(almond.includes('AUD ' + price), price)
  assert.match(almond, /Add to bag/)
  assert.match(markup['/cakes/brownie-cheesecake?form=whole'], /Brownie Basque Whole Cake/)
  assert.match(markup['/cakes/brownie-cheesecake?form=loaf'], /Brownie Basque Loaf/)
  assert.match(markup['/cakes/chocolate-cupcakes'], /Chocolate Buttercream/)
  assert.match(markup['/cakes/fresh-strawberry-vanilla-cream-cake'], /no longer available for new orders/)
  assert.match(markup['/cakes/halloween-meringue'], /Halloween Meringue Pops/)
})

test('AU chocolate URLs render the renewal shop, never the old category or a KR product', async () => {
  const au = await render('AU')
  const kr = await render('KR')
  assert.deepEqual(au.routes, ['chocolates', ...Array(4).fill('chocolate-detail'), 'not-found'])
  assert.deepEqual(kr.routes, Array(6).fill('not-found'))
  for (const html of Object.values(kr.markup)) assert.doesNotMatch(html, /renewal-collection|au-pave-sticky-order|au-redesign-shell/)
  assert.doesNotMatch(au.markup['/chocolates/unknown'], /renewal-collection|au-pave-sticky-order/)
})

test('Pavé presentation uses approved facts, current prices, matching imagery and real related routes', async () => {
  const { markup } = await render('AU')
  const cake = markup['/cakes/pave-chocolate-cake']
  const cupcake = markup['/cakes/chocolate-cupcakes']
  const smore = markup['/cakes/smore-stick']
  assert.match(cake, /57\.9% dark couverture chocolate/)
  for (const price of ['75.00', '107.00', '11.40', '6.65', '9.50']) assert.ok(cake.includes(price), price)
  assert.doesNotMatch(cake, /70%|single-origin|Valrhona|VIDEO PLACEHOLDER|COMING SOON|insulated|complimentary|15cm|18cm|21cm/)
  const story = cake.slice(cake.indexOf('class="au-pave-story"'))
  const sections = [...story.matchAll(/<section class="(au-pave-[^"]+)"/g)].map((match) => match[1])
  assert.deepEqual(sections, ['au-pave-hook', 'au-pave-inside', 'au-pave-texture', 'au-pave-video', 'au-pave-occasions', 'au-pave-packaging', 'au-pave-practical', 'au-pave-related'])
  const occasion = story.match(/<section class="au-pave-occasions"[\s\S]*?<\/section>/)[0]
  assert.deepEqual([...occasion.matchAll(/src="\/products\/pave-detail\/(.*?)-960.webp"/g)].map((match) => match[1]), ['party', 'occasion', 'birthday', 'gathering'])
  const video = story.match(/<section class="au-pave-video"[\s\S]*?<\/section>/)[0]
  assert.match(video, /angle-960.webp/)
  assert.match(video, /<video[^>]*src="\/products\/pave-detail\/cake-party-zoom.mp4"/)
  assert.doesNotMatch(video, /controls=|<button/)
  assert.match(video, /preload="none"/)
  assert.match(video, /muted=""/)
  assert.match(video, /loop=""/)
  assert.doesNotMatch(video, /autoPlay|autoplay/)
  assert.match(cake, /class="au-pave-option-price"/)
  const related = story.match(/<section class="au-pave-related"[\s\S]*?<\/section>/)[0]
  assert.deepEqual([...related.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), ['/cakes/signature-gateau-au-chocolat', '/cakes/brownie-cheesecake?form=whole', '/chocolates/almond-chocoball'])
  assert.match(related, /\/products\/chocolates\/almond-chocoball.webp/)
  assert.doesNotMatch(cupcake + smore, /pave-detail\/hero/)
  assert.doesNotMatch(cake, /159\.00|>10″</)
  assert.match(cupcake, /href="\/cakes">Back to collection/)
  assert.match(smore, /href="\/chocolates">Back to collection/)
  assert.match(cake, /href="\/cakes">Back to collection/)
  const css = postcss.parse(readFileSync('src/styles/au-pave-detail.css', 'utf8'))
  css.walkRules((rule) => { for (const selector of rule.selectors) assert.ok(selector.includes('.au-pave-detail'), selector) })
})

test('AU custom introduction explains original design without adding an unsupported upload or enabled submit', async () => {
  const { custom } = await render('AU')
  for (const heading of ['SEND 3 REFERENCES', 'TELL US THE OCCASION', 'WE DESIGN FOR YOU', 'RECEIVE YOUR QUOTE']) assert.ok(custom.includes(heading))
  assert.match(custom, /not reproduce/)
  assert.match(custom, /id="custom-cake-request-form"/)
  assert.match(custom, /type="submit"[^>]*disabled/)
  assert.doesNotMatch(custom, /type="file"/)
})

test('Home services link to informational pages with the approved enquiry status, not fake orders', async () => {
  const home = (await render('AU')).markup['/']
  const services = home.match(/class="au-v02-business-grid"([\s\S]*?)<\/section>/)[1]
  assert.deepEqual([...services.matchAll(/href="(\/business\/[^\"]+)"/g)].map(match => match[1]), ['/business/events', '/business/cafe-supply', '/business/consulting'])
  assert.match(services, /Coming Soon · Enquiries/)
  assert.match(services, /Introduction · Enquiries/)
  assert.doesNotMatch(services, /<form|Add to order|Checkout/i)
})

test('AU Home has a public heading, a reachable collection anchor and keyboard-operable best products', async () => {
  const home = (await render('AU')).markup['/']
  assert.equal((home.match(/<h1\b/g) || []).length, 1)
  assert.doesNotMatch(home, /COPY TBD/)
  assert.match(home, /id="au-collection"/)
  for (const className of ['au-v02-best-image', 'au-v02-best-action']) {
    const links = [...home.matchAll(new RegExp(`<a[^>]*class="${className}"[^>]*href="(/(?:cakes|chocolates)/[^\"]+)"`, 'g'))]
    assert.equal(links.length, 4)
    assert.equal(new Set(links.map(link => link[1])).size, 4)
  }
})

test('all Phase 1 CSS rules require an AU-only shell', () => {
  const css = postcss.parse(readFileSync('src/styles/au-phase1.css', 'utf8'))
  css.walkRules((rule) => {
    for (const selector of rule.selectors) assert.ok(/\.au-(?:redesign|home)-shell\b/.test(selector), `Unscoped: ${selector}`)
  })
})

test('current chocolates have truthful AU metadata and confirmed offers', async () => {
  for (const seo of (await render('AU')).chocolateSeo) {
    assert.match(seo.title, /chocolat/i)
    assert.notEqual(seo.noindex, true)
    assert.doesNotMatch(JSON.stringify(seo), /InStock/)
    assert.ok(seo.structuredData.some(entry => ["Product", "CollectionPage"].includes(entry["@type"])))
  }
  for (const seo of (await render('KR')).chocolateSeo) assert.match(seo.title, /Not Found/)
})

test('KR Home, category, cake, cupcake and custom render byte-for-byte like the checkpoint', async () => {
  const current = (await render('KR')).legacy
  const previous = (await render('KR', true)).legacy
  for (const key of ['home', 'cakes', 'cake', 'cupcake', 'custom']) {
    assert.equal(current[key], previous[key], `KR ${key} changed`)
    assert.doesNotMatch(current[key], /au-redesign-|data-au-template/)
  }
})
