import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { createReservationHandler } from '../appwrite-functions/reservation-api/src/main.js'
import { env } from './fixtures/au-checkout-database.mjs'
import { fixture, expired, origin } from './fixtures/au-stripe.mjs'

const server = createRequire(new URL('../appwrite-functions/reservation-api/package.json', import.meta.url))

test('the official Stripe dependency belongs only to the reservation function', () => {
  assert.ok(server('./package.json').dependencies.stripe)
  assert.equal(typeof server('stripe'), 'function')
  const root = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.ok(!root.dependencies.stripe && !root.devDependencies.stripe)
})

test('bad webhook signatures are rejected before any JSON parsing, service access or logging', async () => {
  let touches = 0
  const handle = createReservationHandler({
    env: { ...env, STRIPE_WEBHOOK_SECRET: randomBytes(32).toString('hex') },
    servicesForRequest() { touches++ },
  })
  const req = { path: '/stripe/webhook', method: 'POST', bodyBinary: Buffer.from('{}'), headers: {},
    get bodyJson() { touches++; throw new Error('body parsed before authentication') } }
  const response = await handle({ req, res: { json: (_, status) => status }, log() { touches++ }, error() { touches++ } })
  assert.equal(response, 400)
  assert.equal(touches, 0)
})

test('server creates one hosted AU card session for the fixed discounted pickup amount', async () => {
  const f = await fixture({ coupon: true })
  await f.start()
  await f.start()
  assert.equal(f.posts.length, 1)
  const [{ values, stored, key }] = f.posts
  assert.equal(stored.idempotencyKey, key)
  assert.equal(stored.creationStartedAt, f.now.toISOString())
  assert.match(stored.creationBodyHash, /^[0-9a-f]{64}$/)
  assert.equal(values.mode, 'payment')
  assert.equal(values.currency, 'aud')
  const fields = [...new URLSearchParams(f.posts[0].body)]
  assert.deepEqual(fields.filter(([name]) => /^(?:allowed_)?payment_method_types(?:\[|$)/.test(name)),
    [['allowed_payment_method_types[0]', 'card']])
  assert.equal(values['line_items[0][price_data][currency]'], 'aud')
  assert.equal(values['line_items[0][price_data][unit_amount]'], '2945')
  assert.equal(values['line_items[0][quantity]'], '1')
  assert.equal(values.client_reference_id, f.data.requestId)
  assert.equal(values['metadata[attemptId]'], f.data.attemptId)
  assert.equal(values.success_url, origin + '/cart?checkout=success')
  assert.equal(values.cancel_url, origin + '/cart?checkout=cancel')
  assert.ok(!Object.keys(values).some(k => /discount|promotion|tax|customer|line_items\[1\]/.test(k)))
  assert.equal(f.attempt().stripeSessionId, f.session.id)
  assert.deepEqual(f.calls[0], { method: 'GET', path: '/v1/account' })
  const status = await f.call('status')
  assert.equal(status.body.result.status, 'pending')
  assert.equal(status.body.result.url, undefined)
  assert.equal(status.body.result.sessionId, undefined)
  f.session.url = 'https://checkout.stripe.com.invalid/c/pay/bad'
  assert.ok((await f.call('start')).status >= 400)
})

test('rejects arbitrary return URLs, forged session and paid flags, unsafe scope and wrong owners before create', async () => {
  const f = await fixture()
  for (const changes of [{ success_url: origin }, { cancel_url: 'https://example.invalid' },
    { payment_status: 'paid' }, { sessionId: 'cs_test_bad' }, { amount_total: 1 }]) {
    assert.equal((await f.call('start', changes)).status, 400)
    assert.equal((await f.call('status', {}, changes)).status, 400)
  }
  f.user = 'member-b'
  assert.equal((await f.call('start')).status, 403)
  f.user = null
  assert.ok((await f.call('status')).status >= 400)
  f.user = 'member-a'
  for (const changes of [{ AU_STRIPE_RETURN_ORIGIN: origin + '.invalid' }, { AU_STRIPE_RETURN_ORIGIN: undefined },
    { STRIPE_SECRET_KEY: undefined }, { STRIPE_SECRET_KEY: 'live' }, { MARKET: 'KR' },
    { AU_RENEWAL_WRITES_ENABLED: 'false' }, { AU_STRIPE_CHECKOUT_ENABLED: 'false' }]) {
    const before = { ...f.config }
    Object.assign(f.config, changes)
    assert.ok((await f.call('start')).status >= 400)
    Object.assign(f.config, before)
  }
  assert.equal(f.calls.length, 0)
  f.account = 'acct_wrong'
  assert.ok((await f.call('start')).status >= 400)
  assert.equal(f.posts.length, 0)
})

test('guest token binds both the session and the return path and exposes no session lookup capability', async () => {
  const f = await fixture({ guest: true })
  await f.start()
  f.pay()
  for (const action of ['status', 'start', 'retry']) {
    assert.equal((await f.call(action, {}, { checkoutGuestToken: 'wrong' })).status, 403)
  }
  const res = await f.call('status')
  assert.equal(res.status, 200)
  assert.equal(res.body.result.status, 'paid')
  assert.ok(!JSON.stringify([res, f.logs, f.db.writes]).includes(f.grant.checkoutGuestToken))
  assert.ok(!/stripeSessionId|payment_intent|idempotencyKey|ownerHash|checkout.stripe.com/.test(JSON.stringify(res)))
})

test('uncertain create only repeats the identical stored body/key and never rotates an unresolved attempt', async () => {
  const f = await fixture()
  f.timeout = true
  assert.equal((await f.call('start')).status, 503)
  assert.equal(f.posts.length, 1)
  assert.equal(f.attempt().stripeSessionId, null)
  assert.ok((await f.call('retry')).status >= 400)
  f.now = new Date(+f.now + 60_000)
  f.timeout = false
  await f.start()
  assert.equal(f.posts.length, 2)
  assert.equal(f.posts[0].key, f.posts[1].key)
  assert.equal(f.posts[0].body, f.posts[1].body)
  assert.equal(f.sessions.size, 1)
  assert.equal(f.db.all('au_payments').length, 1)
})

test('a pre-upgrade unknown session creation cannot replay a different body even inside the retry window', async () => {
  const f = await fixture()
  const attempt = f.attempt()
  // Reconstruct the exact pre-upgrade JSON and key order persisted before contacting Stripe.
  const legacy = {
    mode: 'payment', currency: 'aud', payment_method_types: ['card'],
    line_items: [{ price_data: {
      currency: 'aud', unit_amount: attempt.payableCents, product_data: { name: 'AU pickup order' },
    }, quantity: 1 }],
    client_reference_id: attempt.reservationId,
    metadata: {
      environment: attempt.environment, accountId: attempt.accountId, reservationId: attempt.reservationId,
      attemptId: attempt.$id, attemptNumber: String(attempt.attemptNumber), quoteHash: attempt.quoteHash,
    },
    success_url: origin + '/cart?checkout=success', cancel_url: origin + '/cart?checkout=cancel',
  }
  attempt.creationStartedAt = f.now.toISOString()
  attempt.creationBodyHash = createHash('sha256').update(JSON.stringify(legacy)).digest('hex')
  const before = structuredClone(attempt)
  f.now = new Date(+f.now + 60_000)
  const start = await f.call('start')
  assert.equal(start.status, 409)
  assert.equal(start.body.code, 'CHECKOUT_CONFLICT')
  assert.equal((await f.call('retry')).status, 409)
  assert.equal(f.posts.length, 0)
  assert.deepEqual(f.db.all('au_payments'), [before])
})

test('unknown creation past 24h or a changed payload blocks new POSTs, signed verified recovery still works', async () => {
  const f = await fixture()
  f.timeout = true
  await f.call('start')
  const saved = f.attempt().creationBodyHash
  f.attempt().creationBodyHash = 'changed'
  assert.ok((await f.call('start')).status >= 400)
  f.attempt().creationBodyHash = saved
  f.now = new Date(+f.now + 86_400_000)
  for (const action of ['start', 'retry']) assert.ok((await f.call(action)).status >= 400)
  assert.equal(f.posts.length, 1)
  f.pay()
  assert.equal((await f.webhook()).status, 200)
  assert.equal(f.attempt().status, 'paid')
  assert.equal(f.attempt().stripeSessionId, f.session.id)
})

test('only retrieved expiry permits the next numbered attempt, concurrent retries allocate it once', async () => {
  const f = await fixture()
  await f.start()
  assert.ok((await f.call('retry')).status >= 400)
  assert.ok((await f.webhook({ type: expired })).status >= 400)
  assert.equal(f.attempt().status, 'pending')
  f.expire()
  const responses = await Promise.all([f.call('retry'), f.call('retry')])
  const next = responses.find(r => r.status === 200)?.body.result
  assert.equal(next?.attemptNumber, 2)
  assert.equal(f.attempt().status, 'expired')
  assert.equal(f.db.all('au_payments').length, 2)
  f.data.attemptId = next.attemptId
  await f.start()
  assert.notEqual(f.posts[0].key, f.posts[1].key)
  f.pay()
  assert.ok((await f.call('retry')).status >= 400)
  assert.equal(f.db.all('au_payments').length, 2)
  assert.equal(f.attempt().status, 'paid')
})

test('raw bytes only, invalid methods/signatures, wrong environment/account and damaged payload write nothing', async () => {
  const f = await fixture()
  const writes = f.db.writes.length
  for (const changes of [{ method: 'GET' }, { headers: {} }, { headers: { 'stripe-signature': 'broken' } },
    { bodyBinary: null }, { bodyBinary: '{}' }, { bodyBinary: Buffer.from('{}') }]) {
    const res = await f.webhook({}, req => Object.assign(req, changes))
    assert.ok([400, 405].includes(res.status))
  }
  const compact = await f.webhook({}, req => {
    req.bodyBinary = Buffer.from(JSON.stringify(JSON.parse(req.bodyBinary)))
    return req
  })
  assert.equal(compact.status, 400)
  for (const change of [{ livemode: true }, { account: 'acct_different' }]) {
    assert.equal((await f.webhook(change)).status, 400)
  }
  assert.equal(f.db.writes.length, writes)
  assert.equal(f.calls.length, 0)
})

function settled(f) {
  assert.equal(f.attempt().status, 'paid')
  assert.equal(f.row().paymentStatus, '입금확인')
  assert.equal(f.row().status, '예약신청')
  assert.equal(f.row().checkoutState, 'paid')
  assert.equal(f.outbox().length, 1)
  assert.equal(f.outbox()[0].status, 'pending')
  assert.equal(f.outbox()[0].attemptId, f.data.attemptId)
}

test('browser closed: webhook alone settles once, retries and stale expiry never downgrade or enqueue twice', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  f.session.currency = 'AUD'
  const first = await f.webhook({}, req => {
    req.headers = { 'stripe-signature': req.headers['Stripe-Signature'] }
    req.bodyBinary = new Uint8Array(req.bodyBinary)
    return req
  })
  assert.equal(first.status, 200)
  settled(f)
  const writes = f.db.writes.length
  assert.equal((await f.webhook()).status, 200)
  assert.equal(f.db.writes.length, writes)
  for (const event of [{ id: 'evt_again' }, { id: 'evt_old', type: expired }]) {
    assert.equal((await f.webhook(event)).status, 200)
  }
  assert.equal(f.events().length, 3)
  assert.ok(f.events().every(e => e.status === 'processed' && e.processedAt))
  assert.equal(f.db.writes.filter(w => w.collectionId === 'reservations' && w.row.checkoutState === 'paid').length, 1)
  settled(f)
})

test('two webhooks, replay and simultaneous server return settle atomically only once', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  const results = await Promise.all([f.webhook(), f.call('status'), f.webhook({ id: 'evt_more' }), f.webhook()])
  assert.ok(results.every(r => r.status === 200))
  settled(f)
  assert.equal(f.events().length, 2)
  assert.equal(f.db.all('au_payment_claims').length, 2)
  assert.ok(f.events().every(e => e.processedAt))
  const paidAt = f.attempt().paidAt
  assert.ok(paidAt)
  f.now = new Date(+f.now + 1000)
  assert.equal((await f.call('status')).body.result.status, 'paid')
  assert.equal(f.attempt().paidAt, paidAt)
})

test('both return and webhook re-read and reject mismatches even if the event says paid', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  const original = structuredClone(f.session)
  let count = 0
  for (const changes of [
    { amount_total: original.amount_total + 1 }, { amount_total: String(original.amount_total) }, { currency: 'usd' },
    { livemode: true }, { id: 'cs_test_another' }, { mode: 'subscription' }, { client_reference_id: 'another' },
    { payment_status: 'unpaid' }, { payment_intent: null }, { status: 'open' },
    ...['environment', 'accountId', 'reservationId', 'attemptId', 'attemptNumber', 'quoteHash'].map(key =>
      ({ metadata: { ...original.metadata, [key]: 'wrong' } })),
  ]) {
    Object.assign(f.session, original, changes)
    const readCount = () => f.calls.filter(c => c.path.endsWith(original.id)).length
    const before = readCount()
    const data = { object: { object: 'checkout.session', id: original.id, payment_status: 'paid' } }
    assert.ok((await f.webhook({ id: 'evt_case' + count++, data })).status >= 400)
    assert.ok((await f.call('status')).status >= 400)
    assert.equal(readCount(), before + 2)
    assert.equal(f.attempt().status, 'pending')
    assert.equal(f.row().paymentStatus, '입금대기')
    assert.equal(f.outbox().length, 0)
  }
  Object.assign(f.session, original)
  f.account = 'acct_other'
  assert.ok((await f.webhook()).status >= 400)
  assert.ok((await f.call('status')).status >= 400)
  assert.equal(f.attempt().status, 'pending')
  assert.ok(f.events().every(event => !event.processedAt))
})

test('inbox precedes retrieve and a failed outbox insert rolls back settlement and resumes on replay', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  f.readFailure = true
  assert.equal((await f.webhook()).status, 503)
  assert.equal(f.events()[0].status, 'received')
  f.readFailure = false
  const create = f.db.createDocument
  let hit = false
  f.db.createDocument = async args => {
    if (args.collectionId === 'au_checkout_outbox') {
      hit = true
      throw new Error(f.config.STRIPE_SECRET_KEY)
    }
    return create(args)
  }
  assert.equal((await f.webhook()).status, 503)
  assert.ok(hit)
  assert.equal(f.events().length, 1)
  assert.equal(f.events()[0].processedAt, null)
  assert.equal(f.row().paymentStatus, '입금대기')
  assert.equal(f.attempt().status, 'pending')
  assert.equal(f.outbox().length, 0)
  f.db.createDocument = create
  assert.equal((await f.webhook()).status, 200)
  settled(f)
  assert.equal(f.events()[0].status, 'processed')
})

test('late success after retrieved expiry or cancellation is held, even with a newer pending attempt', async () => {
  for (const previous of ['expired', 'cancelled', 'replaced']) {
    const f = await fixture()
    await f.start()
    if (previous === 'cancelled') f.row().status = '예약취소'
    else {
      f.expire()
      assert.equal((await f.webhook({ id: 'evt_expired', type: expired })).status, 200)
      assert.equal(f.attempt().status, 'expired')
      if (previous === 'replaced') assert.equal((await f.call('retry')).status, 200)
    }
    f.pay()
    assert.equal((await f.webhook()).status, 200)
    assert.equal(f.row().checkoutState, 'needs_reconciliation')
    assert.equal(f.attempt().status, 'needs_reconciliation')
    assert.equal(f.row().paymentStatus, '입금대기')
    assert.equal(f.outbox().length, 0)
    f.data.attemptId = f.db.all('au_payments').at(-1).$id
    assert.ok((await f.call('start')).status >= 400)
    assert.equal(f.posts.length, 1)
  }
})

test('second paid session or different intent quarantines the order, preserves evidence and holds pending mail', async () => {
  for (const secondSession of [false, true]) {
    const f = await fixture()
    await f.start()
    f.pay()
    assert.equal((await f.call('status')).status, 200)
    const original = f.session.id
    if (secondSession) {
      f.session = { ...f.session, id: 'cs_test_another' }
      f.sessions.set(f.session.id, f.session)
    } else f.pay('pi_second')
    assert.equal((await f.webhook()).status, 200)
    assert.equal(f.row().checkoutState, 'needs_reconciliation')
    assert.equal(f.attempt().status, 'needs_reconciliation')
    assert.equal(f.attempt().stripePaymentIntentId, 'pi_one')
    assert.equal(f.attempt().stripeSessionId, original)
    assert.equal(f.outbox().length, 1)
    assert.equal(f.outbox()[0].status, 'held')
    assert.equal(f.row().status, '예약신청')
  }
})

test('the same intent on two orders is never applied twice and both are held', async () => {
  const a = await fixture()
  const b = await fixture({ db: a.db })
  for (const [i, f] of [a, b].entries()) {
    await f.start()
    f.pay('pi_shared')
    assert.equal((await f.webhook({ id: 'evt_shared' + i })).status, 200)
  }
  assert.equal(a.row().checkoutState, 'needs_reconciliation')
  assert.equal(b.row().checkoutState, 'needs_reconciliation')
  assert.equal(b.row().paymentStatus, '입금대기')
  assert.equal(a.outbox().length, 1)
  assert.equal(a.outbox()[0].status, 'held')
})

test('no secrets, raw event, Stripe PII or hosted URL in logs, error responses or persistence', async () => {
  const f = await fixture()
  f.timeout = true
  assert.equal((await f.call('start')).status, 503)
  f.timeout = false
  await f.start()
  const url = f.session.url
  f.pay()
  assert.equal((await f.webhook()).status, 200)
  const safe = JSON.stringify([f.logs, f.responses.filter(r => !r.body.result?.url), f.db.writes, f.posts])
  for (const text of [f.config.STRIPE_SECRET_KEY, f.config.STRIPE_WEBHOOK_SECRET,
    '원문 전용 개인 데이터', 'private-stripe@example.invalid', url]) assert.ok(!safe.includes(text))
  const payment = JSON.stringify([f.responses, f.logs, f.posts, f.db.all('au_payments'), f.events(), f.outbox()])
  for (const text of [f.input.customerName, f.input.customerPhone, f.input.customerEmail]) assert.ok(!payment.includes(text))
})

test('turning off new sessions leaves signed events and owner reconciliation available in the same sandbox', async () => {
  const f = await fixture()
  await f.start()
  f.config.AU_STRIPE_CHECKOUT_ENABLED = 'false'
  f.pay()
  assert.equal((await f.webhook()).status, 200)
  assert.equal((await f.call('status')).body.result.status, 'paid')
  assert.ok((await f.call('start')).status >= 400)
  settled(f)
})

test('a damaged stored amount, unsafe table or missing transaction support prevents any Stripe calls', async () => {
  for (const change of [
    f => { f.attempt().payableCents++ },
    f => { f.db.createTransaction = undefined },
    f => {
      const get = f.db.getCollection
      f.db.getCollection = args => args.collectionId === 'au_checkout_outbox'
        ? { $id: args.collectionId, enabled: true, documentSecurity: true, $permissions: [] } : get(args)
    },
  ]) {
    const f = await fixture()
    change(f)
    assert.equal((await f.call('start')).status, 503)
    assert.equal(f.calls.length, 0)
    assert.equal(f.attempt().creationStartedAt, undefined)
  }
})

test('an old expiry under a different event ID is acknowledged after retry, without expiring the new attempt', async () => {
  const f = await fixture()
  await f.start()
  f.expire()
  const retry = await f.call('retry')
  assert.equal(retry.status, 200)
  assert.equal((await f.webhook({ type: expired, id: 'evt_prior' })).status, 200)
  assert.equal(f.events()[0].status, 'processed')
  assert.equal(f.row().checkoutState, 'pending')
  f.data.attemptId = retry.body.result.attemptId
  await f.start()
  assert.equal(f.attempt().attemptNumber, 2)
  assert.equal(f.attempt().status, 'pending')
})

test('new sessions require the webhook secret before any provider calls', async () => {
  const f = await fixture()
  delete f.config.STRIPE_WEBHOOK_SECRET
  assert.equal((await f.call('start')).status, 503)
  assert.equal(f.calls.length, 0)
})

test('the dedicated webhook path rejects missing signatures even with the schedule header', async () => {
  const f = await fixture()
  const response = await f.webhook({}, req => {
    req.headers = { 'x-appwrite-trigger': 'schedule' }
    return req
  })
  assert.equal(response.status, 400)
  assert.equal(f.calls.length, 0)
})

test('a concurrent start race uses one stable key, and a lost commit acknowledgement is replayable', async () => {
  const f = await fixture()
  const results = await Promise.all(Array.from({ length: 6 }, () => f.start()))
  assert.equal(new Set(results.map(r => r.body.result.url)).size, 1)
  assert.equal(new Set(f.posts.map(p => p.key)).size, 1)
  assert.equal(new Set(f.posts.map(p => p.body)).size, 1)
  assert.equal(f.sessions.size, 1)
  f.pay()
  const commit = f.db.updateTransaction
  let lost = true
  f.db.updateTransaction = async args => {
    await commit(args)
    if (args.commit && lost) {
      lost = false
      throw new Error('response lost')
    }
  }
  assert.equal((await f.webhook()).status, 503)
  settled(f)
  assert.equal((await f.webhook()).status, 200)
  settled(f)
  assert.equal(f.events().length, 1)
})

test('a signed event before any creation cannot attach an arbitrary paid session to an attempt', async () => {
  const f = await fixture()
  const a = f.attempt()
  f.session = {
    object: 'checkout.session', id: 'cs_test_unknown', livemode: false, mode: 'payment',
    client_reference_id: a.reservationId, amount_total: a.payableCents, currency: 'aud',
    metadata: { accountId: a.accountId, reservationId: a.reservationId, environment: a.environment,
      quoteHash: a.quoteHash, attemptId: a.$id, attemptNumber: '1' },
  }
  f.pay()
  f.sessions.set(f.session.id, f.session)
  assert.ok((await f.webhook()).status >= 400)
  assert.equal(f.attempt().status, 'pending')
  assert.equal(f.outbox().length, 0)
})

test('a return to the original session cannot overwrite disputed evidence or release an order on hold', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  await f.call('status')
  f.pay('pi_disputed')
  assert.equal((await f.webhook()).status, 200)
  f.pay()
  const res = await f.call('status')
  assert.equal(res.body.result.status, 'needs_reconciliation')
  assert.equal(f.attempt().disputedIntentId, 'pi_disputed')
  assert.equal(f.outbox()[0].status, 'held')
})

test('an order-level expiry alone prevents automatic settlement even with a stale pending attempt', async () => {
  const f = await fixture()
  await f.start()
  f.row().checkoutState = 'expired'
  f.pay()
  assert.equal((await f.webhook()).status, 200)
  assert.equal(f.row().checkoutState, 'needs_reconciliation')
  assert.equal(f.outbox().length, 0)
})

test('both hosted Checkout paths preserve the verified session and its query or fragment on resume', async () => {
  const f = await fixture()
  await f.start()
  for (const path of ['g', 'c']) {
    for (const suffix of ['', '?lang=en', '#fragment', '?lang=en#fragment']) {
      f.session.url = 'https://checkout.stripe.com/' + path + '/pay/' + f.session.id + suffix
      const res = await f.start()
      assert.equal(res.body.result.sessionId, f.session.id)
    }
  }
  assert.equal(f.posts.length, 1)
})

test('a hosted URL must point to exactly the verified session path', async () => {
  const f = await fixture()
  await f.start()
  const { id } = f.session
  for (const url of [
    'https://checkout.stripe.com/x/pay/' + id,
    'https://checkout.stripe.com/c/pay/' + id + 'another',
    'https://checkout.stripe.com/g/pay/' + id + 'extra',
    'https://checkout.stripe.com/g/pay/' + id + '/..',
    'https://checkout.stripe.com/g/../g/pay/' + id,
    'https://checkout.stripe.com/g/%2e%2e/g/pay/' + id,
    'https://checkout.stripe.com/g/pay/' + id + '%2Fother',
    'https://checkout.stripe.com/g/pay/' + id + '/other',
    'http://checkout.stripe.com/g/pay/' + id,
    'https://checkout.stripe.com.invalid/g/pay/' + id,
    'https://checkout.stripe.com:443/g/pay/' + id,
    'https://checkout.stripe.com:8443/g/pay/' + id,
    'https://user@checkout.stripe.com/g/pay/' + id,
    'https://checkout.stripe.com@invalid.example/g/pay/' + id,
    'https://checkout.stripe.com/g/pay/' + id + '#bad value',
  ]) {
    f.session.url = url
    const res = await f.call('start')
    assert.equal(res.status, 503)
    assert.equal(res.body.result, undefined)
  }
  assert.equal(f.posts.length, 1)
})
