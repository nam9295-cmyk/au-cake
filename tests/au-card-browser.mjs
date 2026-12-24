// Serve only a local, isolated checkout harness. No environment files or network transports.
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { RENEWAL_CARDS } from '../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { checkoutDb, options, order } from './fixtures/au-checkout-database.mjs'
import { createCake, lookupCake } from '../appwrite-functions/reservation-api/src/main.js'

import history from './fixtures/au-renewal-v3-menu.json' with { type: 'json' }
import { auBookingLocation } from '../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { renewalLineSummary } from '../appwrite-functions/reservation-api/src/au-renewal.js'

// Only the projected totals and labels leave this in-memory fixture.
async function replay(name, language) {
  const { input, document, attempt } = history[name]
  const store = checkoutDb()
  await store.createDocument({ collectionId: 'reservations', documentId: document.$id, data: document })
  if (attempt) await store.createDocument({ collectionId: 'au_payments', documentId: attempt.$id, data: attempt })
  const previous = store.writes.length
  const result = await lookupCake(store, { reservationNumber: document.reservationNumber, phone: input.customerPhone })
  const config = { ...options.runtimeConfig, market: 'AU', reviewCouponHmacSecret: Buffer.alloc(32, 1).toString('base64url') }
  const opts = { ...options, runtimeConfig: config, now: new Date('2027-02-10T00:00:00Z') }
  const receipt = await createCake(store, input, opts)
  const fresh = checkoutDb()
  const rejected = await createCake(fresh, input, { ...opts, now: options.now })
    .then(() => false, err => /UNSUPPORTED_CONTRACT/.test(err.message))
  return {
    total: result.totalPriceCents, replay: receipt.totalPriceCents, discount: result.discountCents,
    lines: result.orderLines.map(line => renewalLineSummary(line, { lines: result.orderLines, language })),
    pickup: auBookingLocation(result.pickupDate).address, rejected, writes: store.writes.length - previous + fresh.writes.length,
  }
}

const port = Number(process.argv[2] ?? 0)
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Expected a loopback port')
const pages = new Set(['/cakes','/chocolates','/keepsakes','/celebrate','/cart','/reserve','/lookup','/admin-fixture','/fixture-reset',
  ...Object.values(RENEWAL_CARDS).flat().map(card => card.href.split('?')[0])])
const types = { '.webp':'image/webp', '.jpg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml',
  '.avif':'image/avif', '.jpeg':'image/jpeg', '.woff2':'font/woff2' }
const assets = realpathSync('public')
const db = checkoutDb(), input = order()
const receipt = await createCake(db, input, options)
const lookup = await lookupCake(db, { reservationNumber: receipt.reservationNumber, phone: input.customerPhone })
const { outputFiles } = await build({
  entryPoints: ['tests/fixtures/au-card-browser.tsx'], bundle: true, write: false, outdir: 'memory', jsx: 'automatic', publicPath: '/', assetNames: 'fixture-assets/[name]-[hash]',
  define: {
    'import.meta.env': JSON.stringify({ VITE_MARKET: 'AU', VITE_ADMIN_EMAILS: 'admin@example.invalid', VITE_RESERVATION_API_MODE: 'all', VITE_AU_STRIPE_CHECKOUT_ENABLED: 'true',
      VITE_APPWRITE_ENDPOINT: 'https://mock.invalid/v1', VITE_APPWRITE_PROJECT_ID: 'fixture', VITE_APPWRITE_CAKE_DATABASE_ID: 'fixture' }),
    'window.location.assign': 'window.mockRedirect', 'window.mockLookup': JSON.stringify(lookup),
    'window.mockCardRow': JSON.stringify(db.all('reservations')[0]),
  },
  loader: { '.jpg': 'empty', '.webp': 'empty', '.png': 'empty', '.svg': 'empty', '.woff2': 'empty' },
  plugins: [{ name: 'local-assets', setup(b) {
    b.onResolve({ filter: /^\// }, ({ path }) => ({ path, external: true }))
    b.onLoad({filter: /\/src\/assets\/options\/[^/]+\.webp$/}, ({path}) => ({loader:'file', contents:readFileSync(path)}))
    b.onLoad({filter: /\.css$/}, ({path}) => ({loader:'css',
      contents:readFileSync(path,'utf8').replace(/@import\s+url\(['"]https:[^'"]+['"]\);/g,'')}))
    b.onLoad({filter: /\/RenewalPaymentNotice\.tsx$/}, ({path}) => ({loader:'tsx',
      contents:readFileSync(path,'utf8').replace(/PayID: [0-9 ]+/g,'PayID: TEST ONLY · DO NOT TRANSFER')}))
  } }],
})
const server = createServer((req, res) => {
  const reject = () => { res.writeHead(404); res.end() }
  if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + server.address().port) return reject()
  let path
  try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname) } catch { return reject() }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
  const historical = path.match(/^\/fixture-history\/(large|mini|family)\/(en|ko)$/)
  if (historical) {
    res.setHeader('Content-Type', 'application/json')
    return replay(historical[1], historical[2]).then(summary => res.end(JSON.stringify(summary)), reject)
  }
  const asset = outputFiles.find(f => f.path === resolve('memory' + path))
  if (asset) {
    res.setHeader('Content-Type', types[extname(path)] ?? (path.endsWith('.css') ? 'text/css' : 'text/javascript'))
    return res.end(asset.contents)
  }
  if (path === '/fixture-reset') {
    res.setHeader('Content-Type','text/html')
    return res.end('<!doctype html><title>AU mock reset</title>')
  }
  const type = types[extname(path)]
  if (type && /^\/(?:products\/|fonts\/|redesign\/|home\/|category-marker-|favicon\.|icons\.)/.test(path)) {
    try {
      const file = realpathSync(resolve(assets, '.' + path))
      if (!file.startsWith(assets + sep) || !statSync(file).isFile()) return reject()
      res.setHeader('Content-Type', type)
      return createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch { return reject() }
  }
  if (!pages.has(path)) return reject()
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end('<!doctype html><title>AU · Local pickup test · No real payments</title><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/au-card-browser.css"><div id="root"></div><script src="/au-card-browser.js"></script>')
})
server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/cakes'))
