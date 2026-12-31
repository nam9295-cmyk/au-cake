import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './fixtures/au-stripe.mjs'
import { createReservationHandler, lookupCake } from '../appwrite-functions/reservation-api/src/main.js'
import { createReservationNotificationHandler, createRuntimeReservationRepository } from '../appwrite-functions/reservation-notification/src/main.js'
import { createEmailDeliveryRepository } from '../appwrite-functions/shared/email-delivery-repository.js'
import { buildCakeReminderPayload, createBookingReminderRunner } from '../appwrite-functions/booking-reminder/src/reminder-business.js'

const from = 'pickup@example.invalid'
const noBank = /PayID|\bBSB\b|Account:|bank transfer|transfer reference|payment reference|payment required|amount due|입금|계좌|송금|이체|결제해 주세요/i
function api(f, changes = {}, user = 'member-a') {
  const handle = createReservationHandler({
    now: () => f.now, env: { ...f.config, ...changes },
    servicesForRequest: () => ({ databases: f.db, accountForJwt: async () => ({ get: async () => ({ $id: user, status: true }) }) }),
  })
  return (action, data) => handle({
    req: { headers: { 'x-appwrite-user-id': user, 'x-appwrite-user-jwt': 'fixture' }, bodyJson: { action, data } },
    res: { json: (body, status) => ({ ...body, status }) }, error() {}, log() {},
  })
}

test('renewal-health advertises a configured AU sandbox only and exposes no credentials', async () => {
  const f = await fixture()
  for (const changes of [{}, { MARKET: 'KR' }, { AU_STRIPE_CHECKOUT_ENABLED: undefined },
    { AU_RENEWAL_WRITES_ENABLED: 'false' }, { STRIPE_SECRET_KEY: undefined }, { STRIPE_WEBHOOK_SECRET: '' },
    { AU_STRIPE_SANDBOX_DATABASE_ID: 'other' }, { AU_STRIPE_RETURN_ORIGIN: 'https://invalid.example' }]) {
    const response = await api(f, changes)('renewal-health')
    assert.equal(response.result.stripeCheckoutEnabled, !Object.keys(changes).length)
    assert.ok(!JSON.stringify(response).includes(f.config.STRIPE_SECRET_KEY))
    assert.ok(!JSON.stringify(response).includes(f.config.STRIPE_WEBHOOK_SECRET))
  }
})

test('the Sydney closure disables even correctly configured card checkout', async () => {
  const f = await fixture()
  f.now = new Date('2026-12-22T01:00:00Z')
  const response = await api(f)('renewal-health')
  assert.equal(response.result.enabled, false)
  assert.equal(response.result.stripeCheckoutEnabled, false)
})

test('phone lookup and authorized member detail project only safe card state and never an attempt grant', async () => {
  const f = await fixture()
  const data = { reservationNumber: f.row().reservationNumber, phone: f.input.customerPhone }
  for (const state of ['pending', 'paid', 'partially_refunded', 'refunded', 'needs_reconciliation']) {
    if (state === 'paid') { await f.start(); f.pay(); await f.webhook() }
    if (state.includes('refunded') || state === 'needs_reconciliation') f.row().checkoutState = state
    const member = await api(f)('customer-order', { id: f.row().$id })
    for (const row of [await lookupCake(f.db, data), member.result]) {
      assert.equal(row.checkoutMethod, 'stripe')
      assert.equal(row.checkoutState, state)
      assert.doesNotMatch(JSON.stringify(row), /attemptId|ownerHash|checkoutGuestToken|stripeSessionId|payment_intent|idempotencyKey|quoteHash/i)
    }
  }
  assert.equal((await api(f, {}, 'member-b')('customer-order', { id: f.row().$id })).status, 404)
})

test('only verified AU pickup details expose unit directions after confirmation', async () => {
  const f = await fixture()
  const { reservationNumber, $id: id } = f.row()
  const data = { reservationNumber, phone: f.input.customerPhone }
  const details = async () => Promise.all([api(f)('lookup-cake', data), api(f)('customer-order', { id })])
  const noDirections = response => assert.doesNotMatch(JSON.stringify(response), /pickupAddress|pickupMapUrl|14(?:\/|%2F)108/)
  await f.start()
  f.pay()
  await f.webhook()
  Object.assign(f.row(), { pickupDate: '2027-01-01', status: '예약확정' })
  for (const response of await details()) {
    assert.equal(response.status, 200)
    assert.equal(response.result.pickupAddress, '14/108 Reserve Road, Artarmon NSW 2064')
    assert.equal(response.result.pickupMapUrl, 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064')
  }
  const list = await api(f)('customer-orders', {})
  assert.equal(list.result.orders.length, 1)
  noDirections(list)
  assert.equal((await api(f)('lookup-cake', { ...data, phone: '0411111111' })).result, null)
  assert.equal((await api(f)('lookup-cake', { ...data, reservationNumber: 'WRONG-ORDER' })).result, null)
  const denied = await api(f, {}, 'member-b')('customer-order', { id })
  assert.equal(denied.status, 404)
  noDirections(denied)
  noDirections(await api(f, { MARKET: 'KR' })('lookup-cake', data))
  for (const changes of [{ pickupDate: '2026-12-31' }, { status: '예약신청' }, { status: '취소' },
    { paymentStatus: '입금대기' }, { checkoutState: 'refunded' }]) {
    const original = { ...f.row() }
    Object.assign(f.row(), changes)
    for (const response of await details()) {
      assert.equal(response.status, 200)
      noDirections(response)
    }
    Object.assign(f.row(), original)
  }
})

async function inbox() {
  const f = await fixture()
  await f.start()
  f.pay()
  await f.webhook()
  const db = f.db, messages = []
  const env = { ...f.config, APPWRITE_FUNCTION_API_ENDPOINT: 'https://appwrite.test.invalid/v1', REVIEW_ADMIN_USER_IDS: 'operator', RESEND_FROM_EMAIL: from, RESEND_API_KEY: 'fixture' }
  const headers = { 'x-appwrite-key': 'fixture', 'x-appwrite-trigger': 'event',
    'x-appwrite-event': 'databases.cake-db.collections.au_checkout_outbox.documents.' + f.row().$id + '.create' }
  // Model the existing unique index on email_deliveries.eventKey.
  const insert = db.createDocument
  db.createDocument = args => {
    if (args.collectionId === 'email_deliveries' && db.all('email_deliveries').some(r => r.eventKey === args.data.eventKey)) {
      throw Object.assign(new Error('duplicate'), { code: 409, type: 'document_already_exists' })
    }
    return insert(args)
  }
  const handle = createReservationNotificationHandler({
    env,
    createReservationRepository: args => createRuntimeReservationRepository({ ...args, createDatabases: () => db }),
    createLedgerRepository: () => createEmailDeliveryRepository({
      databases: db, databaseId: 'cake-db', collectionId: 'email_deliveries', idFactory: randomUUID,
    }),
    createTransport: () => ({ async send(payload) {
      messages.push(payload)
      return { kind: 'accepted', providerMessageId: 'mock-message-' + messages.length }
    } }),
  })
  const invoke = (bodyJson, headers) => handle({ req: { bodyJson, headers }, res: { json: value => value } })
  const event = structuredClone(f.outbox()[0])
  const receive = (changes = {}, meta = headers) => invoke({ ...event, ...changes }, meta)
  const confirm = () => invoke({ action: 'send-booking-confirmation', data: { sourceType: 'cake', reservationId: f.row().$id } },
    { 'x-appwrite-user-id': 'operator', 'x-appwrite-key': 'fixture' })
  return { f, db, messages, receive, confirm }
}

test('paid outbox and store confirmation deliver separate bilingual messages once via the real ledger', async () => {
  const { f, db, messages, receive, confirm } = await inbox()
  await confirm()
  assert.equal(messages.length, 0)
  await Promise.all([receive({ customerEmail: 'forged@example.invalid' }), receive()])
  await receive()
  assert.equal(messages.length, 1)
  assert.equal(f.outbox()[0].status, 'sent')
  assert.match(messages[0].text, /Payment received\. We're reviewing your booking\./)
  assert.match(messages[0].text, /결제가 완료됐어요\. 매장에서 예약을 확인하고 있어요\./)
  assert.doesNotMatch(messages[0].subject, /booking confirmed|예약 확정/i)
  f.row().status = '예약확정'
  await Promise.all([confirm(), confirm()])
  await confirm()
  await receive()
  assert.equal(messages.length, 2)
  assert.match(messages[1].text, /Your booking is confirmed/i)
  assert.match(messages[1].text, /예약이 확정/)
  assert.notEqual(messages[0].template, messages[1].template)
  assert.notEqual(messages[0].eventKey, messages[1].eventKey)
  assert.notEqual(messages[0].idempotencyKey, messages[1].idempotencyKey)
  for (const message of messages) {
    assert.ok(message.to[0] === f.input.customerEmail)
    assert.match(message.templateVersion, /stripe/)
    assert.doesNotMatch(message.text + message.html + message.subject, noBank)
    assert.ok(message.html.includes('lang="en"') && message.html.includes('lang="ko"'))
    assert.ok(message.text.includes(f.row().reservationNumber))
    assert.match(message.text, /60\.00/)
  }
  assert.deepEqual(db.all('email_deliveries').map(row => row.status), ['sent', 'sent'])
})

test('stale, forged, held and unpaid events cannot deliver or fall back to transfer instructions', async () => {
  const { f, db, messages, receive, confirm } = await inbox()
  await receive({}, {})
  await receive({ attemptId: 'wrong' })
  await receive({ reservationId: 'wrong' })
  await receive({ status: 'held' })
  assert.equal(messages.length, 0)
  for (const changes of [{ checkoutState: 'needs_reconciliation' }, { checkoutState: 'pending' },
    { paymentStatus: '입금대기' }, { status: '취소' }]) {
    const row = f.row(), saved = { ...row }
    Object.assign(row, changes)
    await receive()
    if (!changes.status) { row.status = '예약확정'; await confirm() }
    Object.assign(row, saved)
  }
  f.outbox()[0].status = 'held'
  await receive()
  f.row().status = '예약확정'
  await confirm()
  assert.equal(messages.length, 0)
  assert.equal(db.all('email_deliveries').length, 0)
})

test('card D-1 runner checks paid and confirmed together, including the final fresh read', async () => {
  const { f } = await inbox()
  const confirmed = { ...f.row(), status: '예약확정' }
  for (const changes of [{}, { checkoutState: 'needs_reconciliation' }, { paymentStatus: '입금대기' },
    { checkoutState: 'refunded' }, { checkoutState: 'partially_refunded' },
    { checkoutState: 'pending' }, { status: '예약신청' }, { status: '취소' }]) {
    const reservation = { ...confirmed, ...changes }, messages = []
    const allowed = !Object.keys(changes).length
    assert.equal(!!buildCakeReminderPayload({ reservation, from }), allowed)
    const result = await createBookingReminderRunner({
      now: () => new Date('2026-12-16T23:30:00Z'), from, mode: 'send',
      repository: { listCakeCandidates: async () => [confirmed], listClassFirstCandidates: async () => [],
        listClassAdvancedCandidates: async () => [], getCakeReservation: async () => reservation },
      deliver: async payload => { messages.push(payload); return { status: 'sent' } },
    }).run()
    assert.equal(result.sent, Number(allowed))
    assert.equal(messages.length, Number(allowed))
    if (allowed) assert.doesNotMatch(JSON.stringify(messages), noBank)
  }
})

test('an accepted but unbound creation is distinguishable from an open Stripe session on return', async () => {
  const f = await fixture({ guest: true })
  f.timeout = true
  assert.equal((await f.call('start')).status, 503)
  const status = await f.call('status')
  assert.equal(status.body.result.checkoutState, 'checking')
  assert.equal(f.posts.length, 1)
  f.timeout = false
  await f.start()
  const open = await f.call('status')
  assert.equal(open.body.result.status, 'pending')
  assert.notEqual(open.body.result.checkoutState, 'checking')
})

test('real signed refund transitions hold the queued payment notice, confirmation and D-1 together', async () => {
  for (const [amount,state] of [[1500,'partially_refunded'],[6000,'refunded'],[6001,'needs_reconciliation']]) {
    const { f, messages, receive, confirm } = await inbox()
    f.row().status = '예약확정'
    const object = { object: 'refund', id: 're_test', status: 'succeeded', payment_intent: 'pi_one', currency: 'aud', amount }
    f.refunds = [object]
    assert.equal((await f.webhook({ id: 'evt_refunded', type: 'refund.updated', data: { object } })).status, 200)
    assert.equal(f.row().checkoutState, state)
    await receive()
    await confirm()
    assert.equal(messages.length, 0)
    assert.equal(!!buildCakeReminderPayload({ reservation: f.row(), from }), false)
  }
})
