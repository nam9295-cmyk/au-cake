import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures/au-stripe.mjs'
import { checkoutDb, options, order } from './fixtures/au-checkout-database.mjs'
import { createCake } from '../appwrite-functions/reservation-api/src/main.js'
import { buildBookingConfirmationPayload, buildBookingDeliveryPayload, createReservationNotificationHandler } from '../appwrite-functions/reservation-notification/src/main.js'
import { buildCakeReminderPayload, createBookingReminderRunner } from '../appwrite-functions/booking-reminder/src/reminder-business.js'

const from = 'fixture@example.invalid'
const operatorRecipients = ['operator@example.invalid']
const env = { MARKET: 'AU', REVIEW_ADMIN_USER_IDS: 'operator', RESEND_FROM_EMAIL: from,
  RESEND_TO_EMAILS: operatorRecipients[0], RESEND_API_KEY: 'fixture' }

async function transferRow() {
  const input = order()
  delete input.checkout
  const db = checkoutDb()
  await createCake(db, input, options)
  return db.all('reservations')[0]
}

function notifications(reservation) {
  const seen = []
  const handle = createReservationNotificationHandler({
    env, createReservationRepository: () => ({ getReservation: async () => reservation }),
    createLedgerRepository: () => {
      seen.push('ledger')
      return {
        async getOrCreatePending(identity) { return { kind: 'created', delivery: { ...identity, $id: 'delivery', attempts: 0 } } },
        async markAttempt(row) { return row }, async markSent(row) { return row },
      }
    },
    createTransport: () => ({ async send(payload) {
      seen.push(payload.template)
      return { kind: 'accepted', providerMessageId: 'fixture' }
    } }),
  })
  const invoke = bodyJson => handle({ req: { bodyJson, headers: { 'x-appwrite-user-id': 'operator' } }, res: { json: v => v } })
  return { invoke, seen }
}

test('from the first staged reservation through ready, card orders cannot claim the operator or customer receipt', async () => {
  const db = checkoutDb({ transactions: false })
  await createCake(db, order(), options)
  const rows = db.writes.filter(w => w.collectionId === 'reservations').map(w => w.row)
  assert.equal(rows.length, 2)
  for (const row of rows) {
    const { invoke, seen } = notifications(row)
    for (const event of [row, { document: row }, { row }, { payload: row }, { reservation: row }]) {
      assert.deepEqual(await invoke(event), { ok: true, skipped: 'stripe_checkout' })
    }
    assert.deepEqual(seen, [])
  }
})

test('even stale admin confirmation or retry cannot queue transfer instructions for a card reservation', async () => {
  const reservation = { ...await transferRow(), checkoutMethod: 'stripe', checkoutStage: 'ready',
    status: '예약확정', paymentStatus: '입금확인' }
  const { invoke, seen } = notifications(reservation)
  const data = { reservationId: reservation.$id, sourceType: 'cake' }
  const blocked = { ok: false, code: 'CHECKOUT_MESSAGES_DISABLED' }
  assert.deepEqual(await invoke({ action: 'send-booking-confirmation', data }), blocked)
  for (const emailKind of ['booking-received-customer', 'booking-received-operator', 'booking-confirmed-customer']) {
    assert.deepEqual(await invoke({ action: 'retry-booking-email', data: { ...data, emailKind } }), blocked)
  }
  for (const role of ['operator', 'customer']) {
    assert.throws(() => buildBookingDeliveryPayload({ reservation, role, from, operatorRecipients, env }), /CHECKOUT_MESSAGES_DISABLED/)
  }
  assert.throws(() => buildBookingConfirmationPayload({ reservation, sourceType: 'cake', from, env }), /CHECKOUT_MESSAGES_DISABLED/)
  assert.deepEqual(seen, [])
})

test('a confirmed booking flag alone cannot send a card reminder, while the same transfer still sends', async () => {
  const row = { ...await transferRow(), status: '예약확정' }
  const { invoke, seen } = notifications(row)
  await invoke(row)
  assert.deepEqual(seen.sort(), ['booking-received-customer', 'booking-received-operator', 'ledger'])
  const pending = { ...row, checkoutMethod: 'stripe', checkoutStage: 'ready' }
  assert.equal(buildCakeReminderPayload({ reservation: pending, from }) === null, true)
  for (const reservation of [pending, row]) {
    let sent = 0
    const summary = await createBookingReminderRunner({
      now: () => new Date('2026-12-16T23:30:00Z'), from, mode: 'send',
      repository: { listCakeCandidates: async () => [reservation], listClassFirstCandidates: async () => [],
        listClassAdvancedCandidates: async () => [], getCakeReservation: async () => reservation },
      deliver: async () => { sent++; return { status: 'sent' } },
    }).run()
    assert.equal(summary.targetDate, row.pickupDate)
    assert.equal(sent, reservation === pending ? 0 : 1)
    assert.equal(summary.sent, sent)
  }
})

test('checkout outbox accepts exact TablesDB and legacy creates only, then acknowledges once', async () => {
  for (const shape of ['tablesdb.cake-db.tables.au_checkout_outbox.rows.',
    'databases.cake-db.tables.au_checkout_outbox.rows.', 'databases.cake-db.collections.au_checkout_outbox.documents.']) {
    const f = await fixture()
    await f.start()
    f.pay()
    await f.webhook()
    const event = structuredClone(f.outbox()[0])
    const trigger = shape + event.$id + '.create'
    const sent = []
    const handle = createReservationNotificationHandler({
      env: { ...env, APPWRITE_CAKE_DATABASE_ID: 'cake-db' },
      createReservationRepository: () => ({
        getCheckoutIntent: async () => f.outbox()[0], getReservation: async () => f.row(),
        acknowledgeCheckout: async () => { f.outbox()[0].status = 'sent' },
      }),
      createLedgerRepository: () => ({
        async getOrCreatePending(identity) { return { kind: 'created', delivery: { ...identity, $id: 'delivery', attempts: 0 } } },
        async markAttempt(row) { return row }, async markSent(row) { return row },
      }),
      createTransport: () => ({ async send(message) {
        sent.push(message.template)
        return { kind: 'accepted', providerMessageId: 'mock' }
      } }),
    })
    const run = name => handle({ req: { bodyJson: event, headers: { 'x-appwrite-event': name, 'x-appwrite-trigger': 'event' } },
      res: { json: body => body } })
    for (const wrong of ['anything', trigger.replace('cake-db', 'other'), trigger.replace(event.$id, 'other'),
      trigger.replace('.create', '.update'), trigger + '.extra', trigger.replace('au_checkout_outbox', 'other')]) {
      assert.equal((await run(wrong)).skipped, 'stripe_checkout')
    }
    assert.equal(sent.length, 0)
    assert.equal((await run(trigger)).result?.status, 'sent')
    await run(trigger)
    assert.equal(sent.length, 1)
    assert.equal(f.outbox()[0].status, 'sent')
  }
})
