import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { card, checkoutDb, env, options, order } from './fixtures/au-checkout-database.mjs'
import { createCake, createClass, createReservationHandler, lookupCake, resolveReservationConfig } from '../appwrite-functions/reservation-api/src/main.js'
import { canonicalRenewalRequest } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { digestCakeRequestPayload } from '../appwrite-functions/reservation-api/src/coupon-digest.js'
import * as checkout from '../appwrite-functions/reservation-api/src/au-checkout.js'

const conflict = { status: 409, code: 'REQUEST_ID_CONFLICT' }
const transfer = input => {
  const data = { ...input }
  delete data.checkout
  return data
}

function api(db, config = env) {
  const logs = []
  const handle = createReservationHandler({
    env: config, now: () => options.now, chocolateWritesEnabled: true,
    servicesForRequest: () => ({ databases: db, accountForJwt: async () => ({
      get: async () => ({ $id: 'member-a', status: true }),
    }) }),
  })
  return async (bodyJson, userId) => handle({
    req: { bodyJson, headers: userId ? { 'x-appwrite-user-id': userId, 'x-appwrite-user-jwt': 'fixture' } : {} },
    res: { json: (body, status, headers) => ({ body, status, headers, logs }) },
    log: line => logs.push(line), error: line => logs.push(line),
  })
}

test('v3 accepts only the exact pickup contract and the transfer digest stays identical', async () => {
  const input = order()
  const plain = transfer(input)
  const canonical = canonicalRenewalRequest(plain, { allowHistorical: true })
  assert.ok(!Object.hasOwn(canonical, 'checkout'))
  const db = checkoutDb()
  const response = await createCake(db, plain, options)
  const saved = db.all('reservations')[0]
  assert.equal(saved.requestFingerprint, digestCakeRequestPayload(canonical, options.runtimeConfig.reviewCouponHmacSecret))
  assert.ok(!Object.hasOwn(saved, 'checkoutMethod') && !Object.hasOwn(response, 'checkout'))
  assert.deepEqual(await createCake(db, plain, options), response)
  assert.equal(db.all('au_payments').length, 0)
  await assert.rejects(createCake(db, input, options), conflict)
  assert.deepEqual(canonicalRenewalRequest(input).checkout, card)
  for (const invalid of [null, false, {}, { ...card, version: '1' }, { ...card, method: 'bank' },
    { ...card, fulfilment: 'delivery' }, { ...card, payableCents: 1 }, { ...card, deliveryFeeCents: 0 }]) {
    assert.throws(() => canonicalRenewalRequest({ ...input, checkout: invalid }))
  }
  for (const contractVersion of ['au-renewal.2026-10.v1', 'au-renewal.2026-10.v2']) {
    assert.throws(() => canonicalRenewalRequest({ ...input, contractVersion }, { allowHistorical: true }))
  }
})

test('disabled, mismatched sandbox, non-AU and unsafe collection permissions cannot create a transfer or a card order', async () => {
  const db = checkoutDb()
  for (const changes of [
    { AU_STRIPE_CHECKOUT_ENABLED: undefined, VITE_AU_STRIPE_CHECKOUT_ENABLED: 'true' },
    { AU_STRIPE_CHECKOUT_ENABLED: 'false' }, { MARKET: 'KR' }, { MARKET: undefined },
    { AU_STRIPE_ENVIRONMENT: 'live' }, { AU_STRIPE_SANDBOX_ACCOUNT_ID: '' },
    { APPWRITE_FUNCTION_PROJECT_ID: 'other' }, { AU_STRIPE_SANDBOX_DATABASE_ID: 'other' },
    { APPWRITE_CAKE_DATABASE_ID: 'verygood_cake_au', AU_STRIPE_SANDBOX_DATABASE_ID: 'verygood_cake_au' },
  ]) {
    const runtimeConfig = resolveReservationConfig({ ...env, ...changes })
    await assert.rejects(createCake(db, order(), { ...options, runtimeConfig }), { code: 'CHECKOUT_DISABLED', status: 503 })
  }
  const unsafe = checkoutDb({ publicPayments: true })
  await assert.rejects(createCake(unsafe, order(), options), { status: 503 })
  const misplaced = await api(db)({ action: 'create-cake', data: transfer(order()), checkout: card })
  assert.equal(misplaced.status, 400)
  assert.equal(unsafe.writes.length + db.writes.length, 0)
})

test('rejects forged totals, zero, provisional, closed pickups, disabled products, manual and non-renewal orders', async () => {
  const db = checkoutDb()
  for (const changes of [
    { totalPriceCents: 1 }, { deliveryFeeCents: 700 }, { payableCents: 1 }, { discountCents: 5999 },
    { paymentStatus: '입금확인' }, { customerUserId: 'member-b' }, { productId: 'manual-order' },
    { contractVersion: 'custom-cake.v1' }, { contractVersion: undefined }, { pickupTime: '22:00' },
    { orderLines: [{ lineId: 'a', offerId: 'brownie-cupcakes-6', quantity: 1 }] },
  ]) await assert.rejects(createCake(db, order(changes), options))
  for (const count of [1,10,20,30]) {
    const data = order({ orderLines:[{lineId:'gift', offerId:'christmas-gift-set-'+count, quantity:1}],
      ...(count === 1 && {expectedChristmasGiftSetPriceCents:2200}) })
    await assert.rejects(createCake(db, data, options), {code:'INVALID_PRODUCT'})
    await assert.rejects(createCake(db, transfer(data), options), {code:'INVALID_PRODUCT'})
  }
  await assert.rejects(createClass(db, order(), options), { code: 'INVALID_CHECKOUT' })
  await assert.rejects(createCake(db, order(), { ...options, chocolateWritesEnabled: false }), { code: 'CHOCOLATE_WRITES_DISABLED' })
  await assert.rejects(createCake(db, order(), { ...options, renewalPolicy: { enabled: false } }), { code: 'RENEWAL_WRITES_DISABLED' })
  assert.equal(db.writes.length, 0)
  assert.throws(() => checkout.pickupCheckoutTotals(0), { code: 'CHECKOUT_AMOUNT_INVALID' })
})

for (const transactions of [true, false]) {
  test('concurrent pickup and refresh share one immutable attempt, transactions=' + transactions, async () => {
    const db = checkoutDb({ transactions })
    const input = order()
    const [a, b] = await Promise.all([createCake(db, input, options), createCake(db, input, options)])
    assert.deepEqual(a, b)
    assert.deepEqual(await createCake(db, { ...input, customerName: '  Checkout Fixture  ' }, options), a)
    assert.equal(db.all('reservations').length, 1)
    assert.equal(db.all('au_payments').length, 1)
    const [row] = db.all('reservations')
    const [attempt] = db.all('au_payments')
    assert.equal(row.status, '예약신청')
    assert.equal(row.paymentStatus, '입금대기')
    assert.equal(row.checkoutMethod, 'stripe')
    assert.equal(row.checkoutStage, 'ready')
    assert.equal(row.customerUserId, 'member-a')
    assert.equal(attempt.reservationId, input.requestId)
    assert.equal(attempt.requestFingerprint, row.requestFingerprint)
    assert.equal(attempt.attemptNumber, 1)
    assert.equal(attempt.status, 'pending')
    assert.equal(attempt.currency, 'AUD')
    assert.equal(attempt.environment, 'sandbox')
    assert.equal(attempt.accountId, env.AU_STRIPE_SANDBOX_ACCOUNT_ID)
    assert.equal(attempt.stripeSessionId, null)
    assert.equal(attempt.stripePaymentIntentId, null)
    assert.equal(attempt.createdAt, options.now.toISOString())
    assert.equal(attempt.deliveryFeeCents, 0)
    assert.equal(attempt.payableCents, 6000)
    assert.ok(attempt.idempotencyKey.length >= 32)
    assert.deepEqual(db.writes.find(w => w.collectionId === 'au_payments').permissions, [])
    assert.equal(a.checkout.attemptId, attempt.$id)
    assert.equal(a.checkout.payableCents, 6000)
    assert.equal(a.checkout.status, 'pending')
    assert.doesNotMatch(JSON.stringify(a), /ownerHash|idempotencyKey|customerPhone|customerEmail|stripeSessionId/)
    for (const changed of [
      transfer(input), { ...input, requestNote: 'different' }, { ...input, totalPriceCents: 1 },
      { ...input, checkout: { ...card, method: 'transfer' } }, { ...input, checkout: { ...card, fulfilment: 'delivery' } },
      { ...input, orderLines: [{ ...input.orderLines[0], quantity: 2 }] },
    ]) await assert.rejects(createCake(db, changed, options), conflict)
    await assert.rejects(createCake(db, input, { ...options, verifiedCustomerUserId: 'member-b' }), conflict)
    await assert.rejects(createCake(db, input, { ...options, verifiedCustomerUserId: undefined }), conflict)
    assert.equal(db.all('au_payments').length, 1)
  })
}

test('verified member link works with private checkout collections and cannot be forged by another member', async () => {
  const db = checkoutDb()
  const invoke = api(db)
  const body = { action: 'create-cake', data: order(), customerAccount: 'link' }
  assert.equal((await invoke(body, 'member-b')).status, 401)
  assert.equal((await invoke(body, 'member-a')).status, 200)
  assert.equal(db.all('reservations')[0].customerUserId, 'member-a')
  assert.equal((await api(checkoutDb({ publicPayments: true }))(body, 'member-a')).status, 503)
})

test('server guest capability is bound to one server-assigned request and never appears in storage, logs or lookup', async () => {
  const db = checkoutDb()
  const invoke = api(db)
  const issue = { action: 'checkout-guest-access' }
  const grant = await invoke(issue)
  assert.equal(grant.status, 200)
  assert.equal(grant.headers['Cache-Control'], 'no-store')
  const { requestId, checkoutGuestToken } = grant.body.result
  assert.ok(checkoutGuestToken?.length >= 43)
  assert.equal((await invoke({ ...issue, data: { requestId } })).status, 400)
  const data = order({ requestId })
  const body = { action: 'create-cake', data, checkoutGuestToken }
  assert.equal((await invoke({ action: 'create-cake', data })).status, 403)
  const res = await invoke(body)
  assert.equal(res.status, 200)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.deepEqual((await invoke(body)).body, res.body)
  const other = (await invoke(issue)).body.result
  for (const token of [undefined, other.checkoutGuestToken, res.body.result.reservationNumber]) {
    const wrong = await invoke({ ...body, checkoutGuestToken: token })
    assert.ok([403, 409].includes(wrong.status))
    assert.equal(wrong.body.result, undefined)
  }
  await assert.rejects(createCake(db, data, options), conflict)
  assert.equal((await invoke({ ...body, data: order() })).status, 403)
  assert.equal((await invoke({ ...body, data: transfer(data) })).status, 400)
  const { reservationNumber } = res.body.result
  await assert.rejects(lookupCake(db, { reservationNumber }), { code: 'INVALID_LOOKUP' })
  const lookup = await lookupCake(db, { reservationNumber, phone: data.customerPhone })
  assert.doesNotMatch(JSON.stringify(lookup), /attemptId|ownerHash|idempotencyKey|checkoutGuestToken|paymentUrl/)
  assert.match(db.all('au_payments')[0].ownerHash, /^[a-f0-9]{64}$/)
  assert.ok(!JSON.stringify([db.writes, res.body, res.logs]).includes(checkoutGuestToken))
})

test('a persisted price, owner, account or status mismatch never returns a usable attempt', async () => {
  const db = checkoutDb()
  const input = order({ promoCode: '1SFAMILY', familyPromoVersion: 1 })
  const result = await createCake(db, input, options)
  assert.equal(result.checkout.payableCents, 5400)
  assert.deepEqual(await createCake(db, input, { ...options, now: new Date('2027-03-01') }), result)
  const attempt = db.all('au_payments')[0]
  for (const [field, value] of Object.entries({ payableCents: 1, currency: 'USD', ownerHash: 'other', accountId: 'another',
    environment: 'live', status: 'expired', reservationId: randomUUID(), requestFingerprint: 'bad' })) {
    const original = attempt[field]
    attempt[field] = value
    await assert.rejects(createCake(db, input, options))
    attempt[field] = original
  }
  db.all('reservations')[0].status = '예약취소'
  await assert.rejects(createCake(db, input, options))
  assert.equal(db.all('au_payments').length, 1)
})

for (const code of ['FOXKIWI7Q2MK', 'JENNIETEST7']) {
  test('concurrent ' + (code.startsWith('JENNIE') ? 'manual' : 'review') + ' coupon use commits one discounted reservation and attempt', async () => {
    const db = checkoutDb()
    const input = db.seedCoupon(code)
    const all = await Promise.allSettled([input, input, { ...input, requestId: randomUUID() }].map(data => createCake(db, data, options)))
    const successes = all.filter(row => row.status === 'fulfilled')
    assert.ok(successes.length >= 1 && successes.length < 3)
    assert.equal(db.all('reservations').length, 1)
    assert.equal(db.all('au_payments').length, 1)
    const [saved] = db.all('reservations')
    const [coupon] = db.all(code.startsWith('JENNIE') ? 'manual_coupons' : 'review_coupons')
    assert.equal(coupon.redeemedReservationId, saved.$id)
    assert.equal(coupon.status, 'redeemed')
    assert.equal(db.all('au_payments')[0].payableCents, 2945)
    assert.equal(saved.totalPrice, 29)
    assert.equal(successes.length, saved.$id === input.requestId ? 2 : 1)
    const replay = await createCake(db, { ...input, requestId: saved.$id }, options)
    assert.equal(replay.checkout.payableCents, 2945)
    await assert.rejects(createCake(db, { ...input, requestId: randomUUID() }, options))
    coupon.redeemedReservationId = 'unrelated'
    await assert.rejects(createCake(db, { ...input, requestId: saved.$id }, options))
  })
}

test('failure at any transaction stage rolls back and an ambiguous successful commit is replayed', async () => {
  for (const failAt of ['begin', 'create:reservations', 'update:review_coupons', 'create:au_payments', 'beforeCommit', 'afterCommit']) {
    const db = checkoutDb({ failAt })
    const input = db.seedCoupon()
    if (failAt === 'afterCommit') {
      assert.equal((await createCake(db, input, options)).checkout.payableCents, 2945)
    } else {
      await assert.rejects(createCake(db, input, options))
      assert.equal(db.all('reservations').length, 0)
      assert.equal(db.all('au_payments').length, 0)
      assert.equal(db.all('review_coupons')[0].status, 'active')
    }
    assert.equal((await createCake(db, input, options)).checkout.payableCents, 2945)
    assert.equal(db.all('au_payments').length, 1)
  }
})

test('without transaction support no coupon or shared claim is consumed and the same request can retry once restored', async () => {
  const db = checkoutDb()
  const begin = db.createTransaction
  db.createTransaction = undefined
  const input = db.seedCoupon()
  const gate = { beforeNew: async () => {}, identity: () => ({ requestId: input.requestId }) }
  await assert.rejects(createCake(db, input, options), { code: 'CHECKOUT_TRANSACTION_REQUIRED' })
  await assert.rejects(createCake(db, order(), { ...options, legacyGate: gate }), { code: 'CHECKOUT_TRANSACTION_REQUIRED' })
  assert.equal(db.writes.length, 0)
  db.createTransaction = begin
  assert.equal((await createCake(db, input, options)).checkout.payableCents, 2945)
})

test('legacy claim joins the same transaction and a conflict aborts both records', async () => {
  const db = checkoutDb()
  const input = order()
  let claimTx
  const legacyGate = {
    beforeNew: async () => {}, identity: id => ({ requestId: id }), assertNoForeignClaim: async () => {},
    async claim(id) { claimTx = id; throw Object.assign(new Error('conflict'), conflict) },
  }
  await assert.rejects(createCake(db, input, { ...options, legacyGate }), conflict)
  assert.ok(claimTx && db.writes.every(w => w.transactionId === claimTx))
  assert.equal(db.all('reservations').length + db.all('au_payments').length, 0)
})

test('without transactions only the matching owner can finish an interrupted attempt or readiness update', async () => {
  for (const failAt of ['create:au_payments', 'update:reservations']) {
    const db = checkoutDb({ transactions: false, failAt })
    const input = order()
    await assert.rejects(createCake(db, input, options))
    assert.equal(db.all('reservations')[0].checkoutStage, 'reserved')
    assert.equal(db.writes[0].row.checkoutMethod, 'stripe')
    assert.equal(db.all('au_payments').length, failAt === 'create:au_payments' ? 0 : 1)
    await assert.rejects(createCake(db, input, { ...options, verifiedCustomerUserId: 'other' }), conflict)
    const [a, b] = await Promise.all([createCake(db, input, options), createCake(db, input, options)])
    assert.deepEqual(a, b)
    assert.equal(db.all('reservations')[0].checkoutStage, 'ready')
    assert.equal(db.all('au_payments').length, 1)
    assert.equal(db.all('reservations').length, 1)
  }
})

test('event storage is private and reserves a unique provider identity without storing raw events', async () => {
  const { checkoutSchema, storeProviderEvent } = await import('../appwrite-functions/reservation-api/src/au-checkout-storage.js')
  const db = checkoutDb()
  for (const table of ['au_payments', 'au_provider_events']) {
    assert.deepEqual(checkoutSchema[table].permissions, [])
    assert.equal(checkoutSchema[table].documentSecurity, false)
  }
  const event = { eventId: 'evt_fixture', type: 'fixture', raw: 'not retained' }
  const insert = () => storeProviderEvent(db, options.runtimeConfig, event, options.now)
  const results = await Promise.all([insert(), insert()])
  assert.deepEqual(results.map(r => r.created).sort(), [false, true])
  assert.equal(db.all('au_provider_events').length, 1)
  assert.equal(db.all('au_provider_events')[0].raw, undefined)
  assert.deepEqual(db.writes[0].permissions, [])
})

test('a staged retry respects closed pickups and sales pauses, and new orders retain quantity limits', async () => {
  const db = checkoutDb({ transactions: false, failAt: 'create:au_payments' })
  const input = order()
  await assert.rejects(createCake(db, input, options), /injected/)
  for (const change of [
    { renewalPolicy: { enabled: true, closedDates: [input.pickupDate] } },
    { chocolateWritesEnabled: false }, { renewalPolicy: { enabled: false } },
    { now: new Date('2026-12-19T00:00:00Z') },
  ]) await assert.rejects(createCake(db, input, { ...options, ...change }))
  assert.equal(db.all('au_payments').length, 0)
  assert.equal(db.all('reservations')[0].checkoutStage, 'reserved')
  await assert.rejects(createCake(db, order({ orderLines: [{ ...input.orderLines[0], quantity: 6 }] }), options),
    { code: 'INVALID_QUANTITY' })
  assert.equal(db.all('reservations').length, 1)
})

test('an invalid transaction receipt cannot downgrade to independent reservation and payment writes', async () => {
  const db = checkoutDb()
  db.createTransaction = async () => ({ $id: 123 })
  await assert.rejects(createCake(db, order(), options), { code: 'CHECKOUT_UNAVAILABLE' })
  assert.equal(db.writes.length, 0)
})

test('a missing committed payment never gets recreated and an unrelated read error cannot trigger recovery', async () => {
  const db = checkoutDb()
  const input = order()
  await createCake(db, input, options)
  const read = db.getDocument.bind(db)
  const count = db.writes.length
  for (const code of [404, 503]) {
    db.getDocument = args => {
      if (args.collectionId === 'au_payments') throw Object.assign(new Error('read unavailable'), { code })
      return read(args)
    }
    await assert.rejects(createCake(db, input, options), { code: 'CHECKOUT_UNAVAILABLE' })
    assert.equal(db.writes.length, count)
  }
})

test('a scoped guest cannot replay with changed price acknowledgments or a switched payment account', async () => {
  const invoke = api(checkoutDb())
  const grant = (await invoke({ action: 'checkout-guest-access' })).body.result
  const data = order({ requestId: grant.requestId, orderLines: [{ lineId: 'a', offerId: 'almond-triangle-gift-4x60g', quantity: 1 }],
    expectedAlmondGiftBoxPriceCents: 5000 })
  const body = { action: 'create-cake', data, checkoutGuestToken: grant.checkoutGuestToken }
  assert.equal((await invoke(body)).body.result.checkout.payableCents, 5000)
  assert.equal((await invoke({ ...body, data: { ...data, expectedAlmondGiftBoxPriceCents: 4000 } })).status, 409)
  const other = api(checkoutDb(), { ...env, AU_STRIPE_SANDBOX_ACCOUNT_ID: 'acct_otherFixture' })
  assert.equal((await other(body)).status, 403)
})

test('the payment tables cannot overlap existing resources, even on a nominal sandbox', async () => {
  const db = checkoutDb()
  for (const change of [{ APPWRITE_CAKE_RESERVATIONS_TABLE_ID: 'au_payments' },
    { APPWRITE_REVIEW_COUPONS_TABLE_ID: 'au_provider_events' }, { APPWRITE_MANUAL_COUPONS_TABLE_ID: 'au_payments' }]) {
    const runtimeConfig = resolveReservationConfig({ ...env, ...change })
    await assert.rejects(createCake(db, order(), { ...options, runtimeConfig }), { code: 'CHECKOUT_DISABLED' })
  }
  assert.equal(db.writes.length, 0)
})

test('AU temporary closure (21–31 Dec 2026) pauses new online orders and reopens automatically on 1 Jan 2027', async () => {
  const closedInvoke = (iso) => {
    const handler = createReservationHandler({
      env,
      now: () => new Date(iso),
      servicesForRequest: () => ({ databases: checkoutDb() }),
    })
    return async (body) => {
      let status = 200, out
      await handler({
        req: { path: '/', headers: {}, bodyJson: body, bodyText: JSON.stringify(body) },
        res: { json: (payload, code = 200) => { status = code; out = payload; return payload } },
        log() {}, error() {},
      })
      return { status, body: out }
    }
  }
  const before = closedInvoke('2026-12-20T12:59:59Z')
  assert.equal((await before({ action: 'renewal-health' })).body.result.enabled, true)

  for (const closedAt of ['2026-12-20T13:00:00Z', '2026-12-25T00:00:00Z', '2026-12-31T12:59:59Z']) {
    const during = closedInvoke(closedAt)
    const health = await during({ action: 'renewal-health' })
    assert.equal(health.body.result.enabled, false, closedAt)
    assert.equal(health.body.result.stripeCheckoutEnabled, false, closedAt)
    const guest = await during({ action: 'checkout-guest-access' })
    assert.equal(guest.status, 503, closedAt)
    assert.equal(guest.body.code, 'RENEWAL_WRITES_DISABLED', closedAt)
    const transferRes = await during({ action: 'create-cake', data: transfer(order({ pickupDate: '2027-01-02', pickupTime: '10:00' })) })
    assert.equal(transferRes.status, 503, closedAt)
    assert.equal(transferRes.body.code, 'RENEWAL_WRITES_DISABLED', closedAt)
  }

  const reopened = closedInvoke('2026-12-31T13:00:00Z')
  const reopenedHealth = await reopened({ action: 'renewal-health' })
  assert.equal(reopenedHealth.body.result.enabled, true)
  assert.equal((await reopened({ action: 'checkout-guest-access' })).status, 200)
})
