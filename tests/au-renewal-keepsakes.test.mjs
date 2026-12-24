import test from 'node:test'
import assert from 'node:assert/strict'
import { priceRenewalOrder, RENEWAL_CONTRACT, renewalLineSummary } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { parseStoredOrderLines } from '../appwrite-functions/reservation-api/src/stored-order-reader.js'
import { renewalSeoPages } from '../appwrite-functions/reservation-api/src/au-renewal-seo.js'

const keyring = { lineId: 'keyring', offerId: 'hogirl-keyring', quantity: 1 }
const pouch = { lineId: 'pouch', offerId: 'cotton-pouch', quantity: 1 }
const cake = { lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1 }

function book(orderLines, promoCode, reviewCoupon) {
  return buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
    customerEmail: 'buyer@example.com', privacyConsent: true, pickupDate: '2026-12-20', pickupTime: '21:00',
    orderLines, promoCode, ...(promoCode === '1SFAMILY' && { familyPromoVersion: 1 }),
  }, { now: new Date('2026-12-14T01:00:00Z'), reservationNumber: 'VG-TEST', reviewCoupon })
}

test('keepsakes support standalone bulk pickup, use current contracts and never qualify for individual packaging', () => {
  for (const [item, cents, name] of [[keyring, 500, '호걸이 키링'], [pouch, 300, '천연 광목 복주머니 파우치']]) {
    for (const quantity of [1, 8]) {
      const stored = parseStoredOrderLines(book([{ ...item, quantity }]))
      assert.equal(stored.totalPriceCents, quantity * cents)
      assert.equal(stored.lines[0].physicalQuantity, quantity)
      assert.equal(stored.lines[0].individualPackagingFeeCents, 0)
      assert.ok(renewalLineSummary(stored.lines[0], { language: 'ko' }).includes(name))
    }
    assert.throws(() => priceRenewalOrder([{ ...item, individualPackaging: true }]), /INVALID_PACKAGING/)
    for (const contractVersion of ['au-renewal.2026-10.v1', 'au-renewal.2026-10.v2']) {
      assert.throws(() => priceRenewalOrder([item], { contractVersion, storedOnly: true }), /INVALID_PRODUCT/)
    }
    const cupcakes = { lineId: 'cup', offerId: 'cupcake-dozen', quantity: 1, individualPackaging: true }
    const mixed = priceRenewalOrder([cupcakes, { ...item, quantity: 20 }])
    assert.ok(mixed.subtotalCents > 10000)
    assert.equal(mixed.individualPackagingFeeCents, 600)
  }
})

for (const [kind, percent] of [['review', 5], ['review', 10], ['manual', 10], ['family', 10]]) {
  test(`keepsakes reject ${kind} ${percent}% alone and preserve only the cake discount in mixed receipts`, () => {
    const coupon = { id: kind === 'manual' ? 'manual:test' : 'test', codeLast4: 'AB12', rewardPercent: percent }
    const reserve = lines => kind === 'family' ? book(lines, '1SFAMILY') : book(lines, 'VGTESTAB12', coupon)
    for (const lines of [[keyring], [pouch], [keyring, pouch]]) {
      assert.throws(() => reserve(lines), /PROMO_CODE_INVALID/)
    }
    const order = parseStoredOrderLines(reserve([cake, keyring, pouch]))
    assert.equal(order.discountBasisCents, 7500)
    assert.equal(order.totalPriceCents, 8300 - 75 * percent)
    assert.deepEqual(order.lines.map(line => line.discountCents), [75 * percent, 0, 0])
  })
}

test('keepsake static pages offer each item once with no food-specific claims', () => {
  const site = 'https://au.verygood-chocolate.com'
  const pages = renewalSeoPages(site)
  assert.deepEqual(pages['/keepsakes'].structuredData[0].mainEntity.itemListElement.map(item => item.url),
    ['/cakes/christmas-gift-set', '/keepsakes/hogirl-keyring', '/keepsakes/cotton-pouch'].map(url => site + url))
  for (const [item, price] of [[keyring, 5], [pouch, 3]]) {
    const page = pages['/keepsakes/' + item.offerId]
    const product = page.structuredData[0]
    assert.equal(product['@type'], 'Product')
    assert.equal(product.offers.length, 1)
    assert.equal(product.offers[0].priceCurrency, 'AUD')
    assert.equal(Number(product.offers[0].price), price)
    assert.equal(product.offers[0].url, site + '/keepsakes/' + item.offerId)
    assert.doesNotMatch(page.fallbackHtml, /allergen|refrigerat|individual packaging|· Basic/i)
  }
})
