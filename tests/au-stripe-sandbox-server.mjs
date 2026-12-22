// Standalone test process. Never imported by the app, packaged functions or deploy tools.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const host = '127.0.0.1'
const port = 4242
const authority = host + ':' + port
const origin = 'http://' + authority
const accountId = 'acct_1UmVDlF3TqiwSRfB'
const users = new Set(['guest', 'member-a', 'member-b', 'admin-a'])
const actions = new Set([
  'renewal-health', 'checkout-guest-access', 'create-cake', 'checkout-start',
  'checkout-status', 'checkout-retry', 'lookup-cake', 'customer-orders', 'customer-order',
  'admin-checkout-status', 'admin-checkout-reconcile', 'admin-checkout-update',
])
const mailActions = new Set(['get-booking-confirmation-status', 'get-booking-email-status',
  'retry-booking-email', 'send-booking-confirmation'])
const pages = new Set(['/cart', '/reserve', '/cart?checkout=success', '/cart?checkout=cancel', '/lookup', '/admin', '/kr'])

function validate(env) {
  const fixed = { HOST: host, PORT: String(port), MARKET: 'AU', AU_STRIPE_ENVIRONMENT: 'sandbox',
    AU_STRIPE_RETURN_ORIGIN: origin }
  if (!env || env.AU_STRIPE_SANDBOX_ACCOUNT_ID !== accountId ||
      typeof env.STRIPE_SECRET_KEY !== 'string' || !/^sk_test_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY) ||
      typeof env.STRIPE_WEBHOOK_SECRET !== 'string' || !/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET) ||
      Object.entries(fixed).some(([key, value]) => env[key] !== undefined && env[key] !== value)) {
    throw Error('INVALID_SANDBOX')
  }
  return { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET,
    AU_STRIPE_SANDBOX_ACCOUNT_ID: accountId, AU_STRIPE_RETURN_ORIGIN: origin }
}

// Two private ESM identities, never the normal imports. Refuse source drift instead
// of finding/replacing arbitrary domains. There is no origin parameter.
async function localHandler() {
  const tag = '?au-sandbox-loopback'
  const main = new URL('../appwrite-functions/reservation-api/src/main.js' + tag, import.meta.url)
  const stripe = new URL('./au-checkout-stripe.js' + tag, main)
  function replaceOnce(source, from, to) {
    if (source.split(from).length !== 2) throw Error('SANDBOX_SOURCE_CHANGED')
    return source.replace(from, to)
  }
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== main.href && url !== stripe.href) return next(url, context)
      let source = readFileSync(new URL(url), 'utf8')
      if (url === main.href) {
        source = replaceOnce(source, "from './au-checkout-stripe.js'", "from './au-checkout-stripe.js" + tag + "'")
        source = replaceOnce(source, "env.AU_STRIPE_RETURN_ORIGIN === 'https://au.verygood-chocolate.com'",
          "env.AU_STRIPE_RETURN_ORIGIN === '" + origin + "'")
      } else {
        source = replaceOnce(source, "const auOrigin = 'https://au.verygood-chocolate.com'", "const auOrigin = '" + origin + "'")
      }
      return { format: 'module', source, shortCircuit: true }
    },
  })
  try { return (await import(main.href)).createReservationHandler }
  finally { hook.deregister() }
}

async function assetsFor(market) {
  const { build } = await import('esbuild')
  const entry = market === 'AU' ? 'client' : 'kr'
  const settings = { VITE_MARKET: market, VITE_ADMIN_EMAILS: 'admin@example.invalid' }
  if (market === 'AU') Object.assign(settings, {
    VITE_APPWRITE_ENDPOINT: 'https://mock.invalid/v1', VITE_APPWRITE_PROJECT_ID: 'checkout-test',
    VITE_APPWRITE_CAKE_DATABASE_ID: 'cake-db', VITE_RESERVATION_API_MODE: 'all',
    VITE_RESERVATION_NOTIFY_FUNCTION_ID: 'reservation-notification', VITE_AU_STRIPE_CHECKOUT_ENABLED: 'true',
  })
  const result = await build({
    absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
    entryPoints: ['tests/fixtures/au-stripe-sandbox-' + entry + '.tsx'],
    bundle: true, write: false, outfile: 'memory/' + market + '.js', jsx: 'automatic', logLevel: 'silent',
    define: { 'import.meta.env': JSON.stringify(settings), 'indexedDB.open': 'window.sandboxOpen' },
    loader: { '.jpg': 'empty', '.webp': 'empty', '.png': 'empty', '.svg': 'empty', '.woff2': 'empty' },
    plugins: [{ name: 'local-assets', setup(b) {
      // The real transfer notice contains a public PayID. This harness must never invite a transfer.
      b.onLoad({ filter: /\/RenewalPaymentNotice\.tsx$/ }, ({ path }) => ({
        loader: 'tsx', contents: readFileSync(path, 'utf8').replace(/PayID: [0-9 ]+/g, 'PayID: TEST ONLY · DO NOT TRANSFER'),
      }))
      // The KR screen has its own empty lookup store and no AU/API transport.
      if (market === 'KR') {
        b.onResolve({ filter: /^\.\.\/lib\/(custom-cake-)?repository$/ }, args =>
          args.importer.endsWith('/pages/LookupPage.tsx') ? { path: 'lookup', namespace: 'kr-only' } : undefined)
        b.onLoad({ filter: /.*/, namespace: 'kr-only' }, () => ({ contents:
          'export async function getReservationByNumber() { return null }' +
          'export async function getCakeWireRepository() { return { getCustomCakeRequest: async () => null } }' }))
      }
      b.onResolve({ filter: /^\// }, ({ path }) => ({ path, external: true }))
    } }],
  })
  return result.outputFiles.map(file => ['/' + file.path.split('/').pop(), file.contents])
}

function inspect(db, mail) {
  const rows = db.all('reservations')
  const order = id => rows.findIndex(row => row.$id === id) + 1
  return {
    reservations: rows.map((row, i) => ({
      order: i + 1, method: row.checkoutMethod ?? 'transfer', state: row.checkoutMethod === 'stripe' ? (row.checkoutState ?? 'pending') : row.paymentStatus,
      bookingStatus: row.status, totalPriceCents: row.totalPriceCents, refundedCents: row.refundedCents ?? 0,
    })),
    attempts: db.all('au_payments').map(row => ({
      order: order(row.reservationId), number: row.attemptNumber, status: row.status,
      payableCents: row.payableCents, refundedCents: row.refundedCents ?? 0, released: Boolean(row.releasedAt),
    })),
    events: db.all('au_provider_events').map(({ type, status }) => ({ type, status })),
    outbox: db.all('au_checkout_outbox').map(row => ({ order: order(row.reservationId), kind: row.kind, status: row.status })),
    mailCount: mail.length, mail: mail.map(({ sourceId, ...summary }) => ({ order: order(sourceId), ...summary })),
  }
}

function adminRow(row) {
  return Object.fromEntries(Object.entries(row).filter(([key]) =>
    !/hash|token|fingerprint|customerUserId|secret|stripeSession|paymentIntent|idempotency/i.test(key)))
}

const json = (body, status = 200) => ({ body, status })
const denied = (status = 403) => json({ ok: false, code: 'SANDBOX_DENIED' }, status)
const context = req => ({ req, res: { json }, log() {}, error() {} })

async function route(req, { db, inbox, handle, assets, run }) {
  const { method, url, headers, socket } = req
  if (socket.remoteAddress !== host || socket.localAddress !== host || headers.host !== authority ||
      Object.keys(headers).some(key => /^(?:forwarded$|x-forwarded-|x-original-|x-rewrite-)/.test(key))) return denied()

  // Cross-site top-level GETs are necessary for the two hosted Checkout returns.
  if (method === 'GET' && pages.has(url)) {
    const market = url === '/kr' ? 'KR' : 'AU'
    return { status: 200, type: 'text/html; charset=utf-8',
      body: '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>' + market + ' · Sandbox only</title><link rel="stylesheet" href="/' + market + '.css">' +
        '<div id="root" data-run="' + run + '"></div><script src="/' + market + '.js"></script>' }
  }
  if (method === 'GET' && assets.has(url)) {
    return { status: 200, type: url.endsWith('.css') ? 'text/css' : 'text/javascript', body: assets.get(url) }
  }
  const webhook = url === '/stripe/webhook'
  const user = headers['x-au-sandbox-user'] ?? 'guest'
  if (!webhook && (!users.has(user) || (headers['x-au-market'] ?? 'AU') !== 'AU' ||
      (headers.origin ?? origin) !== origin || !['same-origin', 'none'].includes(headers['sec-fetch-site'] ?? 'none'))) return denied()
  if (method === 'GET' && url === '/api/sandbox-inspector') return json(inspect(db, inbox.mail))
  if (method === 'GET' && url === '/api/admin') {
    if (user !== 'admin-a') return denied()
    const documents = db.all('reservations').map(adminRow)
    return json({ total: documents.length, documents })
  }
  if (method !== 'POST' || !['/api/reservation', '/api/admin', '/api/mail', '/stripe/webhook'].includes(url)) return denied(404)
  if (!webhook && (headers.origin !== origin || !/^application\/json(?:;|$)/i.test(headers['content-type'] ?? ''))) return denied()
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 1024 * 1024) return denied(413)
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  let result, transferId
  if (webhook) {
    result = await handle(context({ method, path: url, bodyBinary: bytes, headers: { 'stripe-signature': headers['stripe-signature'] } }))
  } else {
    let bodyJson
    try { bodyJson = JSON.parse(bytes.toString('utf8')) } catch { return denied(400) }
    if (url === '/api/mail') {
      if (user !== 'admin-a' || !mailActions.has(bodyJson?.action) || bodyJson.data?.sourceType !== 'cake') return denied()
      return inbox.manual(bodyJson)
    }
    if (url === '/api/admin') {
      if (user !== 'admin-a') return denied()
      const row = db.all('reservations').find(r => r.$id === bodyJson?.id)
      const changes = bodyJson?.changes
      if (!row || row.checkoutMethod === 'stripe' || !changes || typeof changes !== 'object' || Array.isArray(changes) ||
          Object.keys(changes).some(key => !['adminMemo', 'paymentStatus', 'status', 'updatedAt'].includes(key))) return denied()
      if (('status' in changes && !['예약신청', '예약확정', '취소', '픽업완료'].includes(changes.status)) ||
          ('paymentStatus' in changes && !['입금대기', '입금확인', '현장결제', '환불필요'].includes(changes.paymentStatus))) return denied()
      return json(adminRow(await db.updateDocument({ collectionId: 'reservations', documentId: row.$id, data: changes })))
    }
    if (!actions.has(bodyJson?.action)) return denied()
    const auth = user === 'guest' ? {} : { 'x-appwrite-user-id': user, 'x-appwrite-user-jwt': 'fixture' }
    result = await handle(context({ method, path: '/', bodyJson, headers: auth }))
    if (bodyJson.action === 'create-cake' && !bodyJson.data?.checkout) transferId = result.body?.result?.id
  }
  if (result.status === 200) await inbox.flush(transferId)
  return result
}

export async function startSandbox({ env, stripeHttpClient, now = () => new Date() } = {}) {
  const credentials = validate(env)
  const { checkoutDb, env: fixture } = await import('./fixtures/au-checkout-database.mjs')
  const { createInbox } = await import('./fixtures/au-stripe-sandbox-mail.mjs')
  const createReservationHandler = await localHandler()
  const db = checkoutDb()
  const inbox = createInbox(db, fixture, context, now)
  const handle = createReservationHandler({
    env: { ...fixture, ...credentials, AU_RENEWAL_PREORDERS_ENABLED: 'true' },
    now, stripeHttpClient, chocolateWritesEnabled: true,
    servicesForRequest: req => ({
      databases: db, accountForJwt: async () => ({ get: async () => ({ $id: req.headers['x-appwrite-user-id'], status: true }) }),
    }),
  })
  const assets = new Map([...await assetsFor('AU'), ...await assetsFor('KR')])
  const local = { db, inbox, handle, assets, run: randomUUID() }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "connect-src 'self'; img-src 'self' data:; font-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'")
    try {
      const { body, status, type } = await route(req, local)
      res.statusCode = status
      res.setHeader('Content-Type', type ?? 'application/json; charset=utf-8')
      res.end(type ? body : JSON.stringify(body))
    } catch {
      res.statusCode = 500
      res.end()
    }
  })
  server.listen(port, host)
  await once(server, 'listening')
  return server
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2) throw Error('INVALID_SANDBOX')
    const env = validate(process.env)
    // Keep even the CLI secrets out of child processes (including esbuild).
    for (const key of Object.keys(process.env)) {
      if (!['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER'].includes(key)) delete process.env[key]
    }
    await startSandbox({ env })
    console.log('Sandbox ready · memory only')
    for (const path of ['/cart', '/lookup', '/admin', '/kr', '/api/sandbox-inspector']) console.log(origin + path)
  } catch {
    console.error('Sandbox not started. Check test credentials, runtime and loopback port.')
    process.exitCode = 1
  }
}
