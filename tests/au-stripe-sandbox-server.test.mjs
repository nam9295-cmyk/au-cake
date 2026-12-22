import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { request, Server } from 'node:http'
import { env as fixtureEnv, checkoutDb, options, order } from './fixtures/au-checkout-database.mjs'
import { createReservationHandler } from '../appwrite-functions/reservation-api/src/main.js'

const Stripe = createRequire(new URL('../appwrite-functions/reservation-api/package.json', import.meta.url))('stripe')
const production = 'https://au.verygood-chocolate.com'
const origin = 'http://127.0.0.1:4242'
const account = 'acct_1UmVDlF3TqiwSRfB'
const mock = () => randomBytes(32).toString('hex')
const credentials = () => ({
  STRIPE_SECRET_KEY: 'sk_test_' + mock(), STRIPE_WEBHOOK_SECRET: 'whsec_' + mock(),
  AU_STRIPE_SANDBOX_ACCOUNT_ID: account,
})
const moduleUnderTest = () => import('./au-stripe-sandbox-server.mjs')

function fakeStripe() {
  const calls = [], creates = [], sessions = new Map(), refunds = []
  return {
    calls, creates, sessions, refunds,
    getClientName: () => 'offline',
    async makeRequest(_host, _port, path, method, headers, body) {
      calls.push(method + ' ' + path.split('?')[0])
      let result
      if (method === 'GET' && path === '/v1/account') result = { id: this.account ?? account }
      if (method === 'POST' && path === '/v1/checkout/sessions') {
        const data = Object.fromEntries(new URLSearchParams(body))
        creates.push(data)
        const key = headers['Idempotency-Key'] ?? headers['idempotency-key']
        const id = 'cs_test_' + key
        const metadata = {}
        for (const [k,v] of Object.entries(data)) if (k.startsWith('metadata[')) metadata[k.slice(9,-1)] = v
        if (!sessions.has(id)) sessions.set(id, {
          id, metadata, object: 'checkout.session', mode: 'payment', livemode: false,
          status: 'open', payment_status: 'unpaid', payment_intent: null,
          currency: data.currency, client_reference_id: data.client_reference_id,
          amount_total: Number(data['line_items[0][price_data][unit_amount]']),
          url: 'https://checkout.stripe.com/g/pay/' + id + '#offline',
        })
        result = sessions.get(id)
      }
      if (method === 'GET' && path.startsWith('/v1/checkout/sessions/')) result = sessions.get(path.split('/').pop())
      if (method === 'GET' && path.startsWith('/v1/refunds?')) result = { object: 'list', data: refunds, has_more: false }
      if (!result) throw Error('offline transport denied')
      return { getStatusCode: () => 200, getHeaders: () => ({}), toJSON: async () => structuredClone(result) }
    },
  }
}

async function standardHandler(returnOrigin, transport = fakeStripe()) {
  const db = checkoutDb()
  const env = { ...fixtureEnv, ...credentials(), AU_STRIPE_RETURN_ORIGIN: returnOrigin }
  const handler = createReservationHandler({
    env, now: () => options.now, stripeHttpClient: transport, servicesForRequest: () => ({ databases: db }),
  })
  const call = bodyJson => handler({ req: { method: 'POST', path: '/', bodyJson, headers: { origin } },
    log() {}, error() {}, res: { json: (body, status) => ({ status, ...body }) } })
  const health = (await call({ action: 'renewal-health' })).result
  const { requestId, checkoutGuestToken } = (await call({ action: 'checkout-guest-access' })).result
  const created = await call({ action: 'create-cake', data: order({ requestId }), checkoutGuestToken })
  const start = await call({ action: 'checkout-start', data: { requestId, attemptId: created.result.checkout.attemptId }, checkoutGuestToken })
  return { enabled: health.stripeCheckoutEnabled, status: start.status, creates: transport.creates }
}

test('unmodified deployment handler pins the AU domain even for a loopback caller', async () => {
  for (const value of [origin, 'http://localhost:4242', production + '.invalid', production + '/', undefined]) {
    assert.deepEqual(await standardHandler(value), { enabled: false, status: 503, creates: [] })
  }
  const result = await standardHandler(production)
  assert.equal(result.enabled, true)
  assert.equal(result.status, 200)
  assert.equal(result.creates[0].success_url, production + '/cart?checkout=success')
  assert.equal(result.creates[0].cancel_url, production + '/cart?checkout=cancel')
})

test('fail before listening or printing credentials on invalid host, key, account, origin, mode or port', async () => {
  const { startSandbox } = await moduleUnderTest()
  const good = credentials()
  for (const patch of [{ STRIPE_SECRET_KEY: undefined }, { STRIPE_SECRET_KEY: 'sk_live_' + mock() },
    { STRIPE_SECRET_KEY: '' }, { STRIPE_WEBHOOK_SECRET: '' }, { STRIPE_WEBHOOK_SECRET: 'other' },
    { AU_STRIPE_SANDBOX_ACCOUNT_ID: 'acct_other' }, { AU_STRIPE_SANDBOX_ACCOUNT_ID: undefined },
    { HOST: '0.0.0.0' }, { PORT: '4243' }, { AU_STRIPE_RETURN_ORIGIN: production }, { MARKET: 'KR' },
    { AU_STRIPE_ENVIRONMENT: 'live' }]) {
    await assert.rejects(startSandbox({ env: { ...good, ...patch }, stripeHttpClient: fakeStripe() }), /INVALID_SANDBOX/)
  }
  const child = spawnSync(process.execPath, ['tests/au-stripe-sandbox-server.mjs'], {
    env: { ...good, PORT: '4243' }, encoding: 'utf8', timeout: 5000,
  })
  assert.equal(child.status, 1)
  assert.equal(child.stdout, '')
  assert.ok(!child.stderr.includes(good.STRIPE_SECRET_KEY) && !child.stderr.includes(good.STRIPE_WEBHOOK_SECRET))
})

let testPort
function send(path, { body, headers = {}, method = body === undefined ? 'GET' : 'POST' } = {}) {
  return new Promise((resolve,reject) => {
    assert.ok(testPort && testPort !== 4242)
    const req = request({ hostname: '127.0.0.1', port: testPort, path, method,
      headers: { host: '127.0.0.1:4242', ...headers } }, res => {
      const output = []
      res.on('data', b => output.push(b))
      res.on('end', () => {
        const text = Buffer.concat(output).toString()
        const data = res.headers['content-type']?.startsWith('application/json') ? JSON.parse(text) : null
        resolve({ status: res.statusCode, text, headers: res.headers, ...data })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}
function api(action, data, extra = {}, user = 'guest', headers = {}) {
  return send('/api/reservation', { body: JSON.stringify({ action, data, ...extra }),
    headers: { origin, 'Content-Type': 'application/json', 'x-au-sandbox-user': user, ...headers } })
}

async function setup(t) {
  const { startSandbox } = await moduleUnderTest()
  const env = credentials(), stripeHttpClient = fakeStripe()
  // Verify the exact bind request, but isolate test sockets from a running CLI sandbox.
  const listen = Server.prototype.listen
  const bind = t.mock.method(Server.prototype, 'listen', function (port, host) {
    assert.equal(host, '127.0.0.1')
    assert.equal(port, 4242)
    return listen.call(this, 0, host)
  })
  const server = await startSandbox({ env, stripeHttpClient, now: () => options.now })
  t.after(() => {
    testPort = undefined
    return new Promise(resolve => server.close(resolve))
  })
  assert.equal(bind.mock.callCount(), 1)
  assert.equal(server.address().address, '127.0.0.1')
  testPort = server.address().port
  const stripe = new Stripe(env.STRIPE_SECRET_KEY, { httpClient: stripeHttpClient })
  const webhook = (type, object, id, alter = false) => {
    const payload = JSON.stringify({ id, object: 'event', livemode: false, type, data: { object }, note: '테스트' }, null, 2) + '\n'
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: env.STRIPE_WEBHOOK_SECRET })
    return send('/stripe/webhook', { body: Buffer.from(payload + (alter ? ' ' : '')), headers: { 'Stripe-Signature': header } })
  }
  return { env, stripeHttpClient, webhook }
}

test('local UI, KR boundary, host and origin restrictions and no key in served assets', async t => {
  const { env, stripeHttpClient } = await setup(t)
  for (const path of ['/cart','/reserve','/cart?checkout=success','/cart?checkout=cancel','/lookup','/admin','/kr']) {
    const page = await send(path)
    assert.equal(page.status, 200)
    assert.match(page.headers['content-security-policy'], /connect-src 'self'/)
    const script = page.text.match(/<script[^>]+src="([^"]+)"/)?.[1]
    assert.ok(script?.startsWith('/'))
    const js = await send(script)
    assert.equal(js.status, 200)
    assert.ok(!js.text.includes(env.STRIPE_SECRET_KEY) && !js.text.includes(env.STRIPE_WEBHOOK_SECRET))
    if (path !== '/kr') {
      for (const name of ['AuRenewalBag','LookupPage','AdminReservationsPage','ReservationDrawer','/api/reservation']) {
        assert.ok(js.text.includes(name), name)
      }
      assert.ok(!js.text.includes('mockRedirect'))
      assert.ok(js.text.includes('window.location.assign('))
      assert.ok(!/PayID: [0-9]/.test(js.text))
    } else {
      assert.ok(js.text.includes('LookupPage'))
      for (const marker of ['checkout-start', 'checkout.stripe.com', '/api/reservation', 'AuRenewalBag']) {
        assert.ok(!js.text.includes(marker), marker)
      }
    }
  }
  for (const path of ['/cart?checkout=success&next=evil','/cart?checkout=success&checkout=cancel','/cart?checkout=other','/secret.env']) {
    assert.ok((await send(path)).status >= 400)
  }
  for (const headers of [{ host: 'localhost:4242' }, { origin: 'https://example.invalid' },
      { 'x-forwarded-host': 'example.invalid' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.ok((await send('/api/sandbox-inspector', { headers })).status >= 400)
    assert.ok((await api('renewal-health', undefined, {}, 'guest', headers)).status >= 400)
  }
  assert.equal((await api('renewal-health')).result.stripeCheckoutEnabled, true)
  assert.ok((await api('renewal-health', undefined, {}, 'guest', { 'x-au-market': 'KR' })).status >= 400)
  assert.equal((await api('admin-checkout-status', {}, {}, 'guest', { 'x-appwrite-user-id':'admin-a' })).status, 401)
  assert.ok((await api('calendar-login', {})).status >= 400)
  assert.ok((await api('checkout-start', { success_url: production })).status >= 400)
  assert.equal(stripeHttpClient.calls.length, 0)
  assert.deepEqual(await standardHandler(origin), { enabled: false, status: 503, creates: [] })
})

async function place(user = 'guest', transfer = false) {
  const member = user !== 'guest'
  const grant = member || transfer ? null : (await api('checkout-guest-access')).result
  const input = order({ ...(grant && { requestId: grant.requestId }), ...(transfer && { checkout: undefined }) })
  const auth = member ? { customerAccount: 'link' } : grant ? { checkoutGuestToken: grant.checkoutGuestToken } : {}
  const response = await api('create-cake', input, auth, user)
  assert.equal(response.status, 200, response.code)
  const data = { requestId: input.requestId, attemptId: response.result.checkout?.attemptId }
  return { data, auth, input, receipt: response.result }
}

test('guest card → exact local return URLs → raw signature → one real template in memory → refund summary, no PII', async t => {
  const { env, stripeHttpClient: provider, webhook } = await setup(t)
  const { data, auth, input, receipt } = await place()
  assert.equal(receipt.checkout.payableCents, 6000)
  assert.equal((await send('/api/sandbox-inspector')).reservations[0].state, 'pending')
  for (const field of ['success_url', 'cancel_url', 'returnOrigin']) {
    const altered = await api('checkout-start', { ...data, [field]: 'https://example.invalid' }, auth)
    assert.equal(altered.status, 400)
  }
  assert.equal(provider.calls.length, 0)
  const start = await api('checkout-start',data,auth)
  assert.equal(start.status,200,start.code)
  assert.ok(start.result.url.startsWith('https://checkout.stripe.com/g/pay/cs_test_'))
  assert.equal(start.result.sessionId, [...provider.sessions.values()][0].id)
  assert.equal(provider.creates[0]['allowed_payment_method_types[0]'], 'card')
  assert.ok(!Object.hasOwn(provider.creates[0], 'payment_method_types[0]'))
  assert.equal(provider.creates[0].success_url, origin + '/cart?checkout=success')
  assert.equal(provider.creates[0].cancel_url, origin + '/cart?checkout=cancel')
  const back = await send('/cart?checkout=cancel', { headers: { 'sec-fetch-site': 'cross-site' } })
  assert.equal(back.status, 200)
  assert.equal((await send('/api/sandbox-inspector')).mailCount, 0)
  const session = [...provider.sessions.values()][0]
  Object.assign(session, { status: 'complete', payment_status: 'paid', payment_intent: 'pi_localonly', url: null })
  const complete = alter => webhook('checkout.session.completed',session,'evt_complete',alter)
  assert.equal((await complete(true)).status,400)
  assert.equal((await send('/stripe/webhook',{body:'{}'})).status,400)
  const inspect = () => send('/api/sandbox-inspector')
  assert.equal((await inspect()).events.length,0)
  const results = await Promise.all([complete(),complete(),api('checkout-status',data,auth)])
  assert.ok(results.every(r => r.status===200))
  const report = await inspect()
  assert.equal(report.reservations[0].state,'paid')
  assert.equal(report.attempts.length,1)
  assert.equal(report.events.length,1)
  assert.equal(report.outbox[0].status,'sent')
  assert.equal(report.mailCount,1)
  assert.equal(report.mail[0].template,'booking-received-customer')
  assert.match(report.mail[0].subject,/payment received/i)
  assert.equal(report.mail[0].payId,false)
  for (const hidden of [input.customerName,input.customerEmail,input.customerPhone, data.requestId,auth.checkoutGuestToken,
    env.STRIPE_SECRET_KEY,env.STRIPE_WEBHOOK_SECRET,session.id,session.payment_intent,'evt_complete','checkoutGuestToken','idempotencyKey','ownerHash']) {
    assert.ok(!report.text.includes(hidden))
  }
  const refund = { object:'refund', id:'re_local', status:'succeeded', currency:'aud', payment_intent:session.payment_intent, amount:1500 }
  provider.refunds.push(refund)
  assert.equal((await webhook('refund.created',refund,'evt_ref')).status,200)
  assert.equal((await inspect()).reservations[0].refundedCents,1500)
})

test('mock member isolation, admin-only booking and confirmation, transfer receipt, wrong account stops before POST', async t => {
  const { stripeHttpClient: provider } = await setup(t)
  const { data, auth } = await place('member-a')
  assert.equal((await api('checkout-status',data,auth,'member-b')).status,403)
  assert.equal((await api('customer-order',{id:data.requestId},{},'member-b')).status,404)
  assert.equal((await api('customer-order',{id:data.requestId},{},'member-a')).status,200)
  assert.equal((await api('admin-checkout-status',{requestId:data.requestId},{},'member-a')).status,403)
  assert.equal((await send('/api/admin')).status,403)
  provider.account='acct_other'
  assert.equal((await api('checkout-start',data,auth,'member-a')).status,503)
  assert.equal(provider.creates.length,0)
  provider.account=account
  assert.equal((await api('checkout-start',data,auth,'member-a')).status,200)
  Object.assign([...provider.sessions.values()][0], {status:'complete',payment_status:'paid',payment_intent:'pi_local',url:null})
  assert.equal((await api('checkout-status',data,auth,'member-a')).result.status,'paid')
  const admin = { origin,'content-type':'application/json','x-au-sandbox-user':'admin-a' }
  const orders = await send('/api/admin',{headers:admin})
  assert.equal(orders.documents[0].checkoutState,'paid')
  assert.ok(!orders.text.includes('checkoutQuoteHash'))
  const update={requestId:data.requestId,changes:{status:'예약확정'}}
  assert.equal((await api('admin-checkout-update',update,{},'admin-a')).status,200)
  const body=JSON.stringify({action:'send-booking-confirmation', data:{reservationId:data.requestId,sourceType:'cake'}})
  assert.equal((await send('/api/mail',{body,headers:admin})).ok,true)
  assert.equal((await send('/api/sandbox-inspector')).mailCount,2)
  const transfer=await place('guest',true)
  const lookup=await api('lookup-cake',{reservationNumber:transfer.receipt.reservationNumber,phone:transfer.input.customerPhone})
  assert.equal(lookup.status,200)
  assert.equal(lookup.result.checkoutMethod,undefined)
  const report=await send('/api/sandbox-inspector')
  assert.ok(report.mail.some(m=>m.payId))
  assert.ok(!report.text.includes(transfer.input.customerPhone))
})

test('expiration, safe retry, webhook-only completion and all three refund notifications over loopback', async t => {
  const { stripeHttpClient: provider, webhook } = await setup(t)
  const { data, auth } = await place()
  const inspect = () => send('/api/sandbox-inspector')
  const first = await api('checkout-start', data, auth)
  assert.equal(first.status, 200)
  assert.ok((await api('checkout-start', data, auth)).result.url === first.result.url)
  assert.equal(provider.creates.length, 1)
  const [old] = provider.sessions.values()
  Object.assign(old, { status: 'expired', url: null })
  for (let i = 0; i < 2; i++) {
    assert.equal((await webhook('checkout.session.expired', old, 'evt_expiration')).status, 200)
  }
  const expired = await inspect()
  assert.equal(expired.events.length, 1)
  assert.equal(expired.attempts[0].released, true)
  assert.equal(expired.reservations[0].state, 'expired')
  assert.equal(expired.mailCount, 0)
  const retry = (await api('checkout-retry', data, auth)).result
  assert.equal(retry.attemptNumber, 2)
  assert.equal((await api('checkout-start', { ...data, attemptId: retry.attemptId }, auth)).status, 200)
  assert.equal(provider.sessions.size, 2)
  const session = [...provider.sessions.values()][1]
  Object.assign(session, { status: 'complete', payment_status: 'paid', payment_intent: 'pi_retry', url: null })
  assert.equal((await webhook('checkout.session.completed', session, 'evt_payment')).status, 200)
  const paid = await inspect()
  assert.equal(paid.mailCount, 1)
  assert.equal(paid.reservations[0].state, 'paid')
  assert.equal(paid.reservations[0].bookingStatus, '예약신청')
  const refund = { object: 'refund', payment_intent: session.payment_intent, currency: 'aud', status: 'succeeded' }
  for (const [id, type, status, amount, sum] of [
    ['a', 'refund.created', 'succeeded', 1200, 1200],
    ['b', 'refund.failed', 'failed', 4500, 1200],
    ['c', 'refund.updated', 'succeeded', 4800, 6000],
  ]) {
    const object = { ...refund, id: 're_' + id, status, amount }
    provider.refunds.push(object)
    assert.equal((await webhook(type, object, 'evt_' + id)).status, 200)
    assert.equal((await inspect()).reservations[0].refundedCents, sum)
    const admin = await api('admin-checkout-reconcile', { requestId: data.requestId }, {}, 'admin-a')
    assert.equal(admin.result.balanceCents, 6000 - sum)
  }
  const final = await inspect()
  assert.equal(final.reservations[0].state, 'refunded')
  assert.equal(final.reservations[0].bookingStatus, '예약신청')
  assert.equal(final.mailCount, 1)
  assert.equal(final.events.length, 5)
  assert.ok(final.events.every(event => event.status === 'processed'))
  assert.deepEqual(provider.calls.filter(call => call.startsWith('POST ')), Array(2).fill('POST /v1/checkout/sessions'))
})
