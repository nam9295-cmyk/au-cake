import test from 'node:test'
import assert from 'node:assert/strict'
import { expired, fixture } from './fixtures/au-stripe.mjs'

function operator(f) {
  f.user = 'admin-a'
}
const refund = (id, amount, status = 'succeeded') => ({
  object: 'refund', id: 're_' + id, amount, status, currency: 'aud', payment_intent: 'pi_one',
})
const event = (object, id, type = 'refund.created') => ({
  id: 'evt_' + id, type, data: { object: { ...object, amount: 999999 } },
})
async function paid() {
  const f = await fixture()
  await f.start()
  f.pay()
  assert.equal((await f.webhook()).status, 200)
  f.row().status = '예약확정'
  return f
}
function check(f, state, amount) {
  assert.equal(f.row().checkoutState, state)
  assert.equal(f.row().refundedCents ?? 0, amount)
  assert.equal(f.attempt().refundedCents ?? 0, amount)
  assert.equal(f.row().paymentStatus, '입금확인')
  assert.equal(f.row().status, '예약확정')
  assert.equal(f.outbox().length, 1)
  if (state !== 'paid') assert.equal(f.outbox()[0].status, 'held')
}

test('signed dashboard refunds page through 1500 + 2000 then 2500, ignore duplicate and reversed envelopes, preserve booking', async () => {
  const f = await paid()
  f.config.AU_STRIPE_CHECKOUT_ENABLED = 'false'
  f.refunds = [refund('a', 1500)]
  const a = event(f.refunds[0], 'a', 'refund.updated')
  assert.equal((await f.webhook(a)).status, 200)
  check(f, 'partially_refunded', 1500)
  f.refunds.unshift(refund('b', 2000), refund('x', 100, 'pending'))
  for (const e of [event(f.refunds[0], 'b'), a, event(f.refunds[2], 'earlier')]) {
    assert.equal((await f.webhook(e)).status, 200)
    check(f, 'partially_refunded', 3500)
  }
  operator(f)
  const result = (await f.admin('status')).body.result
  assert.equal(result.balanceCents, 2500)
  assert.equal(result.refundedCents, 3500)
  f.refunds.unshift(refund('c', 2500))
  assert.equal((await f.webhook(event(f.refunds[0], 'c'))).status, 200)
  check(f, 'refunded', 6000)
  assert.equal((await f.admin('status')).body.result.balanceCents, 0)
  assert.equal((await f.webhook({ id: 'evt_late_completion' })).status, 200)
  f.user = 'member-a'
  assert.equal((await f.call('status')).body.result.status, 'refunded')
  check(f, 'refunded', 6000)
  assert.equal(f.calls.filter(r => r.method !== 'GET').length, 1)
  assert.ok(f.events().every(e => e.status === 'processed'))
})

test('pending, failed, canceled and requires_action never count, list wins over stale failed notification', async () => {
  const f = await paid()
  f.refunds = ['pending','failed','canceled','requires_action'].map(s => refund(s, 6000, s))
  assert.equal((await f.webhook(event(f.refunds[1], 'failure', 'refund.failed'))).status, 200)
  check(f, 'paid', 0)
  f.refunds[0].status = 'succeeded'
  assert.equal((await f.webhook(event(f.refunds[1], 'older', 'refund.failed'))).status, 200)
  check(f, 'refunded', 6000)
})

test('foreign or malformed refunds and tampered raw bytes cannot change a payment', async () => {
  const f = await paid()
  const a = refund('a', 100)
  f.refunds = [a]
  const e = event(a, 'invalid')
  await f.webhook(e, req => { req.bodyBinary = Buffer.concat([req.bodyBinary, Buffer.from(' ')]); return req })
  assert.equal(f.events().length, 1)
  for (const input of [{ ...e, livemode: true }, { ...e, account: 'acct_wrong' },
    ...[{ currency: 'usd' }, { payment_intent: 'pi_unknown' }, { id: 're_foreign' }, { livemode: true }]
      .map((change,i) => event({ ...a, ...change }, 'wrong' + i))]) {
    await f.webhook(input)
    check(f, 'paid', 0)
  }
  for (const change of [{ currency: 'usd' }, { payment_intent: 'pi_other' }, { amount: -1 }, { amount: 0.01 }]) {
    f.refunds = [{ ...a, ...change }]
    assert.ok((await f.webhook(e)).status >= 400)
    check(f, 'paid', 0)
  }
  f.account = 'acct_other'
  f.refunds = [a]
  assert.ok((await f.webhook(e)).status >= 400)
  check(f, 'paid', 0)
})

test('an older concurrent list cannot erase a newer refund, excess quarantines without changing booking', async () => {
  const f = await paid()
  const a = refund('a', 1500), b = refund('b', 2000)
  f.refunds = [a]
  f.beforeListResponse = async () => {
    f.beforeListResponse = null
    f.refunds.unshift(b)
    assert.equal((await f.webhook(event(b, 'second'))).status, 200)
  }
  assert.equal((await f.webhook(event(a, 'refund_first'))).status, 200)
  check(f, 'partially_refunded', 3500)
  f.refunds.push(refund('c', 2501))
  assert.equal((await f.webhook(event(f.refunds[2], 'excess'))).status, 200)
  check(f, 'needs_reconciliation', 6001)
  await f.webhook({ id: 'evt_paid_again' })
  check(f, 'needs_reconciliation', 6001)
})

for (const [code, table] of [['FOXKIWI7Q2MK','review_coupons'],['JENNIETEST7','manual_coupons']]) {
  test(table + ' held on open/cancel, restored once on verified expiry, late payment held without messages', async () => {
    const f = await fixture({ coupon: code })
    const coupon = () => f.db.all(table)[0]
    await f.start()
    assert.equal((await f.call('status')).body.result.status, 'pending')
    await f.webhook({ id: 'evt_false_expiry', type: expired })
    assert.equal(coupon().status, 'redeemed')
    f.expire()
    for (const id of ['evt_expired','evt_expired','evt_replay']) {
      assert.equal((await f.webhook({ id, type: expired })).status, 200)
      assert.equal(f.row().checkoutState, 'expired')
      assert.equal(f.row().status, '취소')
      assert.equal(coupon().status, 'active')
      assert.equal(coupon().redeemedReservationId, null)
      assert.ok(f.attempt().releasedAt)
    }
    assert.equal(f.db.writes.filter(w => w.collectionId === table && w.row.status === 'active').length, 1)
    Object.assign(coupon(), { status: 'redeemed', redeemedReservationId: 'another' })
    await f.webhook({ id: 'evt_another', type: expired })
    assert.ok((await f.call('retry')).status >= 400)
    assert.equal(coupon().redeemedReservationId, 'another')
    f.pay()
    assert.equal((await f.webhook()).status, 200)
    assert.equal(f.row().checkoutState, 'needs_reconciliation')
    assert.equal(f.row().status, '취소')
    assert.equal(f.outbox().length, 0)
  })
}
test('a verified retry reclaims only a still-valid coupon and stale expiry cannot release a newer attempt', async () => {
  const f = await fixture({ coupon: true })
  await f.start()
  f.expire()
  await f.call('status')
  const coupon = () => f.db.all('review_coupons')[0]
  assert.equal(coupon().status, 'active')
  const end = coupon().expiresAt
  coupon().expiresAt = f.now.toISOString()
  assert.ok((await f.call('retry')).status >= 400)
  coupon().expiresAt = end
  const replies = await Promise.all([f.call('retry'), f.call('retry')])
  assert.equal(replies.filter(r => r.status === 200).length, 1)
  await f.webhook({ id: 'evt_old', type: expired })
  assert.equal(coupon().redeemedReservationId, f.row().$id)
  assert.equal(f.row().status, '예약신청')
  assert.equal(f.row().checkoutAttemptNumber, 2)
})
test('expiry cannot release a foreign coupon, another active attempt, a paid order or a closed pickup for retry', async () => {
  for (const mode of ['foreign','other','paid','closed']) {
    const f = await fixture({ coupon: true })
    await f.start()
    const coupon = () => f.db.all('review_coupons')[0]
    if (mode === 'foreign') coupon().redeemedReservationId = 'another'
    if (mode === 'other') await f.db.createDocument({ collectionId: 'au_payments', documentId: 'other',
      data: { ...f.attempt(), $id: 'other', attemptNumber: 2 } })
    if (mode === 'paid') { f.pay(); await f.webhook() }
    f.expire()
    await f.webhook({ id: 'evt_exp', type: expired })
    if (mode === 'closed') {
      f.now = new Date('2026-12-19T09:00:00Z')
      assert.ok((await f.call('retry')).status >= 400)
      assert.equal(coupon().status, 'active')
    } else assert.equal(coupon().status, 'redeemed')
  }
})
test('admin actions require an active matching JWT identity and explicit administrator list before any provider access', async () => {
  const f = await fixture()
  for (const action of ['status','reconcile','update']) {
    f.config.APPWRITE_ADMIN_USER_IDS = 'operator'
    f.user = null
    assert.equal((await f.admin(action)).status, 401)
    f.user = 'member-a'
    assert.equal((await f.admin(action)).status, 403)
    assert.equal((await f.admin(action, undefined, 'operator')).status, 401)
    f.user = 'operator'
    delete f.config.APPWRITE_ADMIN_USER_IDS
    assert.equal((await f.admin(action)).status, 403)
  }
  assert.equal(f.calls.length, 0)
})

test('unstarted can be explicitly released, unknown cannot, known metadata recovers missing session with new checkout disabled', async () => {
  for (const unknown of [true, false]) {
    const f = await fixture({ coupon: true })
    if (unknown) { f.timeout = true; await f.call('start') }
    operator(f)
    f.config.AU_STRIPE_CHECKOUT_ENABLED = 'false'
    const data = { requestId: f.row().$id }
    const result = await f.admin('reconcile', data)
    assert.equal(result.status, 200)
    assert.equal(result.body.result.creation, unknown ? 'unknown' : 'unstarted')
    assert.equal(f.db.all('review_coupons')[0].status, 'redeemed')
    const release = await f.admin('reconcile', { ...data, releaseUnstarted: true })
    if (unknown) {
      assert.equal(release.status, 409)
      assert.equal(f.db.all('review_coupons')[0].status, 'redeemed')
      f.pay()
      assert.equal((await f.admin('reconcile', { ...data, sessionId: f.session.id })).body.result.checkoutState, 'paid')
      assert.equal(f.outbox().length, 1)
    } else {
      assert.equal(release.status, 200)
      assert.equal(f.db.all('review_coupons')[0].status, 'active')
      assert.equal(f.row().checkoutState, 'expired')
      f.user = 'member-a'
      f.config.AU_STRIPE_CHECKOUT_ENABLED = 'true'
      assert.ok((await f.call('start')).status >= 400)
    }
  }
})
test('admin replays interrupted session and refund inbox records and repairs missed refunds with checkout disabled', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  f.readFailure = true
  assert.equal((await f.webhook()).status, 503)
  f.readFailure = false
  f.config.AU_STRIPE_CHECKOUT_ENABLED = 'false'
  operator(f)
  const data = { requestId: f.row().$id }
  assert.equal((await f.admin('reconcile', { eventId: 'evt_first' })).status, 200)
  assert.equal(f.row().checkoutState, 'paid')
  f.refundFailure = true
  f.refunds = [refund('a', 1500)]
  assert.equal((await f.webhook(event(f.refunds[0], 'missing'))).status, 503)
  f.refundFailure = false
  assert.equal((await f.admin('reconcile', { eventId: 'evt_missing' })).status, 200)
  assert.equal(f.row().refundedCents, 1500)
  assert.ok(f.events().every(e => e.status === 'processed'))
  f.refunds.push(refund('b', 2000))
  const response = await f.admin('reconcile', data)
  assert.equal(response.status, 200)
  assert.equal(response.body.result.balanceCents, 2500)
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.doesNotMatch(JSON.stringify(response), /ownerHash|customer|stripeSessionId|idempotencyKey|quoteHash|pi_one/)
  assert.equal(f.posts.length, 1)
})
test('admin reconciliation repairs missed expiry, updates only allowed operational fields with fresh paid check', async () => {
  const f = await fixture({ coupon: true })
  await f.start()
  f.expire()
  operator(f)
  assert.equal((await f.admin('reconcile')).status, 200)
  assert.equal(f.row().checkoutState, 'expired')
  assert.equal(f.db.all('review_coupons')[0].status, 'active')
  const g = await paid()
  operator(g)
  const update = changes => g.admin('update',{ requestId: g.row().$id, changes })
  for (const changes of [{ paymentStatus: '입금대기' }, { quantity: 9 }, { checkoutState: 'pending' },
    { totalPriceCents: 10 }, { refundedCents: 0 }, { orderLinesJson: '[]' }, { status: 'wrong' }]) {
    assert.ok((await update(changes)).status >= 400)
  }
  assert.equal((await update({ status: '취소', adminMemo: 'manual' })).status, 200)
  assert.equal(g.row().checkoutState, 'paid')
  assert.equal(g.row().adminMemo, 'manual')
  g.refunds = [refund('full', 6000)]
  assert.equal((await g.webhook(event(g.refunds[0], 'full'))).status, 200)
  assert.ok((await update({ status: '예약확정' })).status >= 400)
  assert.equal(g.row().status, '취소')
  assert.equal(g.row().checkoutState, 'refunded')
})

test('failed account preflight is unstarted, whereas an interrupted provider POST stays unknown', async () => {
  const f = await fixture({ coupon: true })
  f.account = 'acct_wrong'
  assert.equal((await f.call('start')).status, 503)
  assert.equal(f.posts.length, 0)
  assert.equal(f.attempt().creationStartedAt, undefined)
  operator(f)
  assert.equal((await f.admin('status')).body.result.creation, 'unstarted')
})

test('the same payment may be reconciled downward when the provider reports failure after success', async () => {
  const f = await paid()
  f.refunds = [refund('a',1500), refund('b',2000)]
  await f.webhook(event(f.refunds[1], 'both'))
  check(f, 'partially_refunded', 3500)
  f.refunds[1].status = 'failed'
  assert.equal((await f.webhook(event(f.refunds[1], 'failed_after_success', 'refund.failed'))).status, 200)
  check(f, 'partially_refunded', 1500)
})

test('refund arriving before payment cannot attach to the wrong order and stays recoverable by event ID', async () => {
  const f = await fixture()
  await f.start()
  f.pay()
  f.refunds = [refund('a', 1500)]
  const early = event(f.refunds[0], 'early')
  assert.ok((await f.webhook(early)).status >= 400)
  assert.equal(f.events()[0].status, 'received')
  assert.equal(f.row().refundedCents, undefined)
  assert.equal((await f.webhook()).status, 200)
  operator(f)
  const data = { eventId: early.id }
  assert.equal((await f.admin('status', data)).body.result.status, 'received')
  assert.equal((await f.admin('reconcile', data)).body.result.status, 'processed')
  assert.equal(f.row().refundedCents, 1500)
  assert.equal(f.outbox()[0].status, 'held')
})

test('coupon write rolls back on reservation failure, then two concurrent expiries settle once', async () => {
  const f = await fixture({ coupon: true })
  await f.start()
  f.expire()
  const update = f.db.updateDocument
  f.db.updateDocument = async args => {
    if (args.collectionId === 'reservations') throw Error('interrupted')
    return update(args)
  }
  const e = { type: expired, id: 'evt_expire_a' }
  assert.equal((await f.webhook(e)).status, 503)
  assert.equal(f.db.all('review_coupons')[0].status, 'redeemed')
  assert.equal(f.attempt().releasedAt, undefined)
  f.db.updateDocument = update
  const results = await Promise.all([f.webhook(e), f.webhook({ ...e, id: 'evt_expire_b' })])
  assert.ok(results.every(r => r.status === 200))
  assert.equal(f.db.all('review_coupons')[0].status, 'active')
  assert.equal(f.row().checkoutState, 'expired')
  assert.ok(f.events().every(r => r.status === 'processed'))
})
