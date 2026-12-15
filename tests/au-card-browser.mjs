// Serve only a local, isolated checkout harness. No environment files or network transports.
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { checkoutDb, options, order } from './fixtures/au-checkout-database.mjs'
import { createCake, lookupCake } from '../appwrite-functions/reservation-api/src/main.js'

const db = checkoutDb(), input = order()
const receipt = await createCake(db, input, options)
const lookup = await lookupCake(db, { reservationNumber: receipt.reservationNumber, phone: input.customerPhone })
const { outputFiles } = await build({
  entryPoints: ['tests/fixtures/au-card-browser.tsx'], bundle: true, write: false, outdir: 'memory', jsx: 'automatic',
  define: {
    'import.meta.env': JSON.stringify({ VITE_MARKET: 'AU', VITE_ADMIN_EMAILS: 'admin@example.invalid', VITE_RESERVATION_API_MODE: 'all', VITE_AU_STRIPE_CHECKOUT_ENABLED: 'true',
      VITE_APPWRITE_ENDPOINT: 'https://mock.invalid/v1', VITE_APPWRITE_PROJECT_ID: 'fixture', VITE_APPWRITE_CAKE_DATABASE_ID: 'fixture' }),
    'window.location.assign': 'window.mockRedirect', 'window.mockLookup': JSON.stringify(lookup),
    'window.mockCardRow': JSON.stringify(db.all('reservations')[0]),
  },
  loader: { '.jpg': 'empty', '.webp': 'empty', '.png': 'empty', '.svg': 'empty', '.woff2': 'empty' },
  plugins: [{ name: 'local-assets', setup(b) { b.onResolve({ filter: /^\// }, ({ path }) => ({ path, external: true })) } }],
})
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const asset = outputFiles.find(f => f.path.endsWith(path))
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'none'; form-action 'none'")
  if (asset) {
    res.setHeader('Content-Type', path.endsWith('.css') ? 'text/css' : 'text/javascript')
    return res.end(asset.contents)
  }
  if (!['/cart','/lookup','/admin-fixture'].includes(path)) { res.statusCode = 404; return res.end() }
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/au-card-browser.css"><div id="root"></div><script src="/au-card-browser.js"></script>')
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/cart'))
