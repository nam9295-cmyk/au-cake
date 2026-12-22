import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { BagView } from '../src/features/au-checkout/BagView'
import { CheckoutView } from '../src/features/au-checkout/CheckoutView'
import { initialBag, previewPayment, previewQuote } from '../src/dev/au-checkout/fixtures'

const quote = previewQuote(initialBag('/cart'))
const actions = { onEdit: () => {}, onRemove: () => {}, onQuantity: () => {} }
const order = { actions, needsReview: false, feeCents: 0, language: 'en' as const, quote, totalCents: quote!.totalPriceCents }
const checkout = {
  ...order, contact: { email: '', name: '', phone: '' },
  onContact: () => {}, canSubmit: true, onPayment: () => {},
}

test('only direct bag and checkout entries seed the two catalog items', () => {
  assert.deepEqual(initialBag('/cakes'), [])
  assert.deepEqual(initialBag('/cakes/pave-chocolate-cake'), [])
  assert.deepEqual(initialBag('/reserve'), initialBag('/cart'))
  assert.deepEqual(quote?.lines.map(line => [line.selection.offerId, line.quantity]), [
    ['smore-6', 1], ['pave-chocolate-100g', 1],
  ])
  assert.equal(order.totalCents, 3700)
  assert.equal(previewQuote([]), null)
})

test('bag renders priced items without contact inputs', () => {
  const html = renderToStaticMarkup(<BagView {...order} />)
  assert.match(html, /A\$37\.00/)
  assert.doesNotMatch(html, /<input|<form/)
})

test('checkout renders exactly one email, name and phone in order', () => {
  for (const language of ['en', 'ko'] as const) {
    const html = renderToStaticMarkup(<CheckoutView {...checkout} language={language} />)
    assert.deepEqual(Array.from(html.matchAll(/<input\b[^>]*\bname="([^"]+)"/g), m => m[1]), ['email', 'name', 'phone'])
    assert.doesNotMatch(html, /<form[^>]+action=|cc-number/)
  }
})

test('preview submission prevents navigation and invokes only the local callback when allowed', t => {
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  const complete = t.mock.fn()
  const preventDefault = t.mock.fn()
  for (const canSubmit of [false, true]) {
    const form = CheckoutView({ ...checkout, canSubmit, onPayment: previewPayment(complete) })
    form.props.onSubmit({ preventDefault })
    assert.equal(complete.mock.callCount(), Number(canSubmit))
  }
  assert.equal(preventDefault.mock.callCount(), 2)
  assert.equal(request.mock.callCount(), 0)
})

import { amount, dateLabel, timeLabel } from '../src/features/au-checkout/model'
import { orderTotal, replaceGroup, removeGroup } from '../src/features/au-checkout/products'
import { deliveryDemo } from '../src/dev/au-checkout/fixtures'
import { checkDelivery, switchMode } from '../src/features/au-checkout/availability'

test('calendar labels preserve the date and localise midnight, noon and afternoon', () => {
  assert.equal(dateLabel('2027-01-08', 'en'), 'Fri 8 Jan')
  assert.deepEqual(['00:00','10:30','12:00','14:00'].map(time => timeLabel(time, 'en')), ['12:00 am','10:30 am','12:00 pm','2:00 pm'])
  assert.equal(timeLabel('14:00', 'ko'), '14:00')
})

test('sample bag quantity and fulfilment use integer-cent totals', () => {
  const [first, second] = initialBag('/cart')
  assert.equal(previewQuote([{ ...first, quantity: 2 }, second])?.totalPriceCents, 6200)
  const delivery = { mode: 'delivery' as const, delivery: checkDelivery({ suburb: 'Chatswood', postcode: '2067' }, deliveryDemo) }
  assert.equal(amount(orderTotal(quote, delivery)), 'A$45.00')
  assert.equal(amount(orderTotal(quote, switchMode(delivery, 'pickup'))), 'A$37.00')
})

test('editing keeps the parent in place, updates strawberry pricing and removes only linked extras', () => {
  const cake = { lineId: 'cake', offerId: 'pave-cake', quantity: 1, size: '4in', chocolateType: 'dark', finish: 'fresh-strawberries' }
  const extra = { lineId: 'extra', parentLineId: 'cake', offerId: 'addon-cream', quantity: 1 }
  const later = initialBag('/cart')
  assert.equal(previewQuote([cake])?.totalPriceCents, 5500)
  const larger = { ...cake, size: '6in' }
  assert.equal(previewQuote([larger])?.totalPriceCents, 9300)
  const updated = replaceGroup([cake, ...later], [larger, extra])
  assert.deepEqual(updated, [larger, extra, ...later])
  assert.equal(previewQuote(updated)?.lines[1].discountCents, 35)
  assert.deepEqual(removeGroup(updated, 'cake'), later)
  assert.deepEqual(removeGroup(updated, 'extra'), [larger, ...later])
})
