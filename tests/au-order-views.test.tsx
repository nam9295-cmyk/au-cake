import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { BagView } from '../src/features/au-checkout/BagView'
import { CheckoutView } from '../src/features/au-checkout/CheckoutView'
import { initialBag, previewPayment, previewQuote } from '../src/dev/au-checkout/fixtures'

const quote = previewQuote(initialBag('/cart'))
const order = { language: 'en' as const, quote, totalCents: quote!.totalPriceCents }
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
