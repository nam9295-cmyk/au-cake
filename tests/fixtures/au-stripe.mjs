import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { createCake, createReservationHandler, resolveReservationConfig } from '../../appwrite-functions/reservation-api/src/main.js'
import { issueCheckoutGuestAccess } from '../../appwrite-functions/reservation-api/src/au-checkout-storage.js'
import { checkoutDb, env, options, order } from './au-checkout-database.mjs'

const Stripe = createRequire(new URL('../../appwrite-functions/reservation-api/package.json', import.meta.url))('stripe')
export const origin = 'https://au.verygood-chocolate.com'
const secret = () => randomBytes(32).toString('hex')
export const completed = 'checkout.session.completed'
export const expired = 'checkout.session.expired'

// Only the HTTP transport is fake. Exercise the SDK's real request encoding,
// resource methods, error handling and raw webhook signature implementation.
export async function fixture({ live = false, guest = false, coupon = false, db = checkoutDb() } = {}) {
  const config = { ...env, AU_STRIPE_RETURN_ORIGIN: origin,
    STRIPE_SECRET_KEY: (live ? 'sk_live_' : 'sk_test_') + secret(), STRIPE_WEBHOOK_SECRET: 'whsec_' + secret() }
  if (live) Object.assign(config, {
    AU_STRIPE_ENVIRONMENT: 'live', AU_STRIPE_LIVE_ACCOUNT_ID: 'acct_isolatedFixture',
    AU_STRIPE_LIVE_PROJECT_ID: env.APPWRITE_FUNCTION_PROJECT_ID, AU_STRIPE_LIVE_DATABASE_ID: env.APPWRITE_CAKE_DATABASE_ID,
    AU_STRIPE_SANDBOX_DATABASE_ID: 'other-db',
  })
  const runtimeConfig = resolveReservationConfig(config)
  const grant = guest ? issueCheckoutGuestAccess(runtimeConfig) : {}
  const input = coupon ? db.seedCoupon(typeof coupon === 'string' ? coupon : undefined) : order(guest ? { requestId: grant.requestId } : {})
  const created = await createCake(db, input, { ...options, runtimeConfig,
    verifiedCustomerUserId: guest ? undefined : 'member-a', checkoutGuestToken: grant.checkoutGuestToken })
  const data = { requestId: created.id, attemptId: created.checkout.attemptId }
  const calls = [], posts = [], logs = [], responses = []
  const sessions = new Map()
  const f = { config, db, input, data, posts, calls, logs, responses, sessions, grant,
    refunds: [], now: options.now, user: guest ? null : 'member-a', account: live ? config.AU_STRIPE_LIVE_ACCOUNT_ID : config.AU_STRIPE_SANDBOX_ACCOUNT_ID,
    row: () => db.all('reservations').find(row => row.$id === data.requestId),
    attempt: () => db.all('au_payments').find(row => row.$id === data.attemptId),
    outbox: () => db.all('au_checkout_outbox'),
    events: () => db.all('au_provider_events'),
  }
  const stripeHttpClient = {
    getClientName: () => 'fixture',
    async makeRequest(host, port, path, method, headers, body) {
      calls.push({ method, path })
      let result
      if (path === '/v1/account' && method === 'GET') result = { id: f.account }
      else if (path === '/v1/checkout/sessions' && method === 'POST') {
        const key = headers['Idempotency-Key'] ?? headers['idempotency-key']
        const values = Object.fromEntries(new URLSearchParams(body))
        const stored = db.all('au_payments').find(a => a.idempotencyKey === key)
        posts.push({ key, body, values, stored: structuredClone(stored) })
        const metadata = {}
        for (const [name, value] of Object.entries(values)) {
          if (name.startsWith('metadata[')) metadata[name.slice(9, -1)] = value
        }
        const id = (live ? 'cs_live_' : 'cs_test_') + key
        if (!sessions.has(id)) sessions.set(id, {
          object: 'checkout.session', id, metadata, client_reference_id: values.client_reference_id,
          livemode: live, mode: values.mode, status: 'open', payment_status: 'unpaid', payment_intent: null,
          currency: values.currency, amount_total: Number(values['line_items[0][price_data][unit_amount]']),
          url: 'https://checkout.stripe.com/c/pay/' + id + '#fixture',
          customer_details: { email: 'private-stripe@example.invalid' },
        })
        f.session = sessions.get(id)
        if (f.timeout) throw new Error(config.STRIPE_SECRET_KEY + config.STRIPE_WEBHOOK_SECRET)
        result = f.session
      } else if (method === 'GET' && path.startsWith('/v1/checkout/sessions/')) {
        result = sessions.get(path.split('/').pop())
        if (f.readFailure) throw new Error(config.STRIPE_WEBHOOK_SECRET)
      }
      if (method === 'GET' && path.startsWith('/v1/refunds?')) {
        if (f.refundFailure) throw Error('interrupted')
        const params = new URL(path, 'https://example.invalid').searchParams
        assert.equal(params.get('payment_intent'), f.intent ?? 'pi_one')
        const offset = f.refunds.findIndex(item => item.id === params.get('starting_after')) + 1
        const data = structuredClone(f.refunds.slice(offset, offset + 2))
        result = { object: 'list', data, has_more: offset + data.length < f.refunds.length, url: '/v1/refunds' }
        await f.beforeListResponse?.()
      }
      if (!result) throw new Error('unexpected Stripe call')
      return { getStatusCode: () => 200, getHeaders: () => ({}), toJSON: async () => structuredClone(result) }
    },
  }
  const handler = createReservationHandler({
    env: config, now: () => f.now, stripeHttpClient,
    servicesForRequest: () => ({ databases: db, accountForJwt: async () => ({
      get: async () => ({ $id: f.user, status: true }),
    }) }),
  })
  const request = req => handler({ req, log: line => logs.push(line), error: line => logs.push(line),
    res: { json(body, status, headers) {
      const response = { body, status, headers }
      responses.push(response)
      return response
    } },
  })
  f.admin = (action, data = { requestId: f.row().$id }, id = f.user) => request({
    method: 'POST', path: '/', headers: id ? { 'x-appwrite-user-id': id, 'x-appwrite-user-jwt': 'fixture' } : {},
    bodyJson: { action: 'admin-checkout-' + action, data },
  })
  f.call = (action, changes = {}, extras = {}) => request({
    method: 'POST', path: '/', headers: f.user ? { 'x-appwrite-user-id': f.user, 'x-appwrite-user-jwt': 'fixture' } : {},
    bodyJson: { action: 'checkout-' + action, data: { ...data, ...changes },
      ...(guest ? { checkoutGuestToken: grant.checkoutGuestToken } : { customerAccount: 'link' }), ...extras },
  })
  f.start = async () => {
    const res = await f.call('start')
    assert.equal(res.status, 200, res.body.code)
    assert.ok(res.body.result.url === f.session.url)
    assert.equal(res.headers['Cache-Control'], 'no-store')
    return res
  }
  f.pay = (id = 'pi_one') => Object.assign(f.session, { status: 'complete', payment_status: 'paid', payment_intent: id, url: null })
  f.expire = () => Object.assign(f.session, { status: 'expired', payment_status: 'unpaid', url: null })
  const signer = new Stripe(config.STRIPE_SECRET_KEY, { httpClient: stripeHttpClient })
  f.webhook = (changes = {}, alter = req => req) => {
    const event = { id: 'evt_first', object: 'event', livemode: live, type: completed,
      data: { object: { id: f.session?.id ?? 'cs_test_unknown', object: 'checkout.session',
        payment_status: 'paid', extra: '원문 전용 개인 데이터' } }, ...changes }
    const payload = JSON.stringify(event, null, 2) + '\n'
    const signature = signer.webhooks.generateTestHeaderString({ payload, secret: config.STRIPE_WEBHOOK_SECRET })
    return request(alter({ path: '/stripe/webhook', method: 'POST', bodyBinary: Buffer.from(payload),
      headers: { 'Stripe-Signature': signature }, get bodyJson() { throw new Error('unexpected JSON read') } }))
  }
  return f
}
