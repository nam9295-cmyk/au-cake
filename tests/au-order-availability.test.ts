import test from 'node:test'
import assert from 'node:assert/strict'
import { renewalPickupSlots } from '../appwrite-functions/reservation-api/src/au-renewal-pickup.js'
import {
  checkDelivery, fulfilmentReady, pendingDelivery, pickupAvailability, switchMode,
} from '../src/features/au-checkout/availability'
import { deliveryDemo, initialBag, mochi } from '../src/dev/au-checkout/fixtures'
import type { Fulfilment } from '../src/features/au-checkout/model'

const lines = initialBag('/cart')
const policy = { enabled: true, preordersEnabled: true }
const open = new Date('2027-01-07T10:00:00+11:00')
const morning = { date: '2027-01-08', time: '10:30' }

test('Open uses Sydney service dates and treats empty-bag times as estimates', () => {
  const available = pickupAvailability(lines, open, policy)
  assert.equal(available.kind, 'open')
  assert.equal(available.slot.kind, 'unset')
  assert.deepEqual(available.dates.slice(0, 3), [morning.date, '2027-01-09', '2027-01-10'])
  assert.ok(available.dates.length > 3)
  assert.ok(available.timesFor(morning.date).includes(morning.time))
  const estimate = pickupAvailability([], open, policy, morning)
  assert.equal(estimate.kind, 'open')
  assert.equal(estimate.slot.kind, 'provisional')
  assert.deepEqual(estimate.dates, available.dates)
  assert.equal(fulfilmentReady({ mode: 'pickup', pickup: morning }, estimate), false)
})

test('Lead time preserves the earlier choice, suggests 14:00 and revalidates on removal', () => {
  const now = new Date('2027-01-07T14:00:00+11:00')
  const withMochi = pickupAvailability([...lines, mochi], now, policy, morning)
  assert.equal(withMochi.kind, 'open')
  assert.equal(withMochi.slot.kind, 'invalid')
  assert.deepEqual(withMochi.slot.previous, morning)
  assert.equal(withMochi.slot.reason, 'lead-time-24h')
  assert.deepEqual(withMochi.slot.alternatives[0], { ...morning, time: '14:00' })
  const pickup = { mode: 'pickup' as const, pickup: morning }
  assert.equal(fulfilmentReady(pickup, withMochi), false)
  assert.equal(fulfilmentReady(pickup, pickupAvailability(lines, now, policy, morning)), true)
})

test('Cut-off moves from 19:59 to 20:00 Sydney time and leaves noon to policy', () => {
  const before = new Date('2027-01-07T19:59:00+11:00')
  const after = new Date('2027-01-07T20:00:00+11:00')
  const early = pickupAvailability(lines, before, policy, morning)
  assert.equal(early.kind, 'open')
  assert.equal(early.slot.kind, 'valid')
  const late = pickupAvailability(lines, after, policy, morning)
  assert.equal(late.kind, 'open')
  assert.equal(late.slot.kind, 'invalid')
  assert.equal(late.slot.reason, 'cut-off')
  assert.equal(late.timesFor(morning.date).some(t => t < '12:00'), false)
  assert.deepEqual(late.timesFor(morning.date), renewalPickupSlots(lines, morning.date, after, policy))
  assert.equal(late.slot.alternatives[0].time, '12:00')
})

test('Closed pauses ordering with the policy notice, without returning a sold-out calendar', () => {
  const paused = pickupAvailability(lines, new Date('2026-12-22T10:00:00+11:00'), policy)
  assert.equal(paused.kind, 'closed')
  assert.match(paused.notice.en, /1 Jan 2027/)
  assert.ok(!('dates' in paused))
  assert.equal(pickupAvailability(lines, new Date('2027-01-01T10:00:00+11:00'), policy).kind, 'open')
})

test('Offline and checking block submission independently of closure, retry keeps the selection', () => {
  const pickup = { mode: 'pickup' as const, pickup: morning }
  for (const state of ['failed', 'checking'] as const) {
    const result = pickupAvailability(lines, open, state, morning)
    assert.equal(result.kind, state)
    assert.equal(fulfilmentReady(pickup, result), false)
  }
  assert.equal(fulfilmentReady(pickup, pickupAvailability(lines, open, policy, pickup.pickup)), true)
})

test('Delivery requires a separate checked area, address and window. Edits invalidate the quote', () => {
  const pickup: Fulfilment = { mode: 'pickup', pickup: morning }
  const start = switchMode(pickup, 'delivery')
  assert.equal(start.mode, 'delivery')
  assert.deepEqual(start.delivery, pendingDelivery({ suburb: '', postcode: '' }))
  const area = { suburb: 'Chatswood', postcode: '2067' }
  const eligible = checkDelivery(area, deliveryDemo)
  assert.equal(eligible.status, 'eligible')
  assert.equal(eligible.feeCents, 800)
  assert.ok(eligible.windows.length)
  assert.equal(eligible.window, '')
  const availability = pickupAvailability(lines, open, policy, morning)
  assert.equal(fulfilmentReady({ ...start, delivery: eligible }, availability), false)
  const delivery = { ...eligible, address: 'Sample venue', window: eligible.windows[0] }
  assert.equal(fulfilmentReady({ ...start, delivery }, availability), true)
  const edited = pendingDelivery({ ...delivery, suburb: 'Other' })
  assert.deepEqual(edited, { suburb: 'Other', postcode: '2067', status: 'pending', feeCents: null })
  for (const other of [edited, { ...area, postcode: '2000' }]) {
    const rejected = checkDelivery(other, deliveryDemo)
    assert.equal(rejected.status, 'ineligible')
    assert.equal(rejected.feeCents, null)
  }
  assert.equal(checkDelivery(area, () => ({ feeCents: 0, windows: ['Sample'] })).feeCents, 0)
  const restored = switchMode({ ...start, delivery }, 'pickup')
  assert.deepEqual(restored, pickup)
  const changed = pickupAvailability(lines, open, { ...policy, closedDates: [morning.date] }, restored.pickup)
  assert.equal(fulfilmentReady(restored, changed), false)
  assert.equal(fulfilmentReady(restored, availability), true)
})

test('Sydney calendar availability remains live beyond the initial suggestions and over a month ahead', () => {
  const available = pickupAvailability(lines, open, policy)
  assert.equal(available.kind, 'open')
  assert.equal(available.minDate, '2027-01-07')
  for (const date of ['2027-02-12', '2027-04-09', '2028-01-05']) {
    assert.ok(!available.dates.includes(date))
    assert.equal(available.hasSlots(date), true)
    assert.ok(available.timesFor(date).includes('10:30'))
    const selected = pickupAvailability(lines, open, policy, { date, time: '10:30' })
    assert.equal(selected.kind, 'open')
    assert.equal(selected.slot.kind, 'valid')
  }
  for (const date of ['2027-01-06', '2027-02-11']) {
    assert.equal(available.hasSlots(date), false)
    assert.deepEqual(available.timesFor(date), [])
  }
})

test('long closures and later invalid bookings suggest the next service day, never a past date', () => {
  const closedDates = Array.from({ length: 70 }, (_, i) => new Date(Date.UTC(2027, 0, 8 + i)).toISOString().slice(0, 10))
  const available = pickupAvailability(lines, open, { ...policy, closedDates })
  assert.equal(available.kind, 'open')
  assert.equal(available.dates[0], '2027-03-19')
  const blocked = '2027-04-09'
  const changed = pickupAvailability(lines, open, {
    ...policy, closedIntervals: { [blocked]: [{ start: '09:00', end: '20:15' }] },
  }, { date: blocked, time: '10:30' })
  assert.equal(changed.kind, 'open')
  assert.equal(changed.hasSlots(blocked), false)
  assert.equal(changed.slot.kind, 'invalid')
  assert.deepEqual(changed.slot.alternatives[0], { date: '2027-04-10', time: '09:00' })
})

test('Sydney midnight, DST and full-bag cookie or mochi timing use elapsed hours', () => {
  const before = pickupAvailability(lines, new Date('2027-01-07T12:59:59Z'), policy, morning)
  const after = pickupAvailability(lines, new Date('2027-01-07T13:00:00Z'), policy, morning)
  assert.equal(before.kind === 'open' && before.minDate, '2027-01-07')
  assert.equal(after.kind === 'open' && after.minDate, '2027-01-08')
  for (const offerId of ['cookie-six', 'mochi']) {
    for (const [now, date, first] of [
      ['2027-04-03T11:00:00+11:00','2027-04-04','10:00'],
      ['2027-10-02T11:00:00+10:00','2027-10-03','12:00'],
    ]) {
      const selected = {date, time:'09:00'}
      const bag = [...lines, {lineId: 'fresh', offerId, quantity: 1}]
      const available = pickupAvailability(bag, new Date(now), policy, selected)
      assert.equal(available.kind, 'open')
      assert.equal(available.slot.kind, 'invalid')
      assert.equal(available.slot.reason, 'lead-time-24h')
      assert.equal(available.timesFor(date)[0], first)
      assert.deepEqual(available.timesFor(date), renewalPickupSlots(bag, date, new Date(now), policy))
      assert.equal(available.slot.previous.time, '09:00')
    }
  }
})

test('pickup preference is tab and owner scoped, validated and cleared only on matching completion', async t => {
  const { readPickup, writePickup, clearCompletedPickup } = await import('../src/features/au-checkout/pickup-preference')
  const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const values = new Map<string, string>()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  Object.defineProperty(globalThis, 'sessionStorage', {configurable: true, value: storage})
  t.after(() => old ? Object.defineProperty(globalThis, 'sessionStorage', old) : Reflect.deleteProperty(globalThis, 'sessionStorage'))
  writePickup('guest', {...morning, email: 'never@example.invalid'})
  assert.deepEqual(JSON.parse([...values.values()][0]), {version:1, ...morning})
  assert.deepEqual(readPickup('guest'), morning)
  assert.equal(readPickup('user:a'), undefined)
  writePickup('user:a', morning)
  assert.equal(readPickup('user:b'), undefined)
  clearCompletedPickup('user:a', {...morning, time:'11:30'})
  assert.deepEqual(readPickup('user:a'), morning)
  clearCompletedPickup('user:a', morning)
  assert.equal(readPickup('user:a'), undefined)
  assert.deepEqual(readPickup('guest'), morning)
  values.set([...values.keys()][0], '{"version":1,"date":"2027-02-30","time":"10:00"}')
  assert.equal(readPickup('guest'), undefined)
  Object.defineProperty(globalThis, 'sessionStorage', {configurable: true, get() {throw Error('blocked')}})
  assert.doesNotThrow(() => writePickup('guest', morning))
  assert.equal(readPickup('guest'), undefined)
})
