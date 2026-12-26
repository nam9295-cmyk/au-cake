import test from 'node:test'
import assert from 'node:assert/strict'
import { christmasGiftSetPricing, isChristmasGiftSetPromoActive, priceRenewalOrder, RENEWAL_CONTRACT, RENEWAL_OFFERS, V3_CONTRACT, renewalLineSummary, renewalProductName } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { parseStoredOrderLines } from '../appwrite-functions/reservation-api/src/stored-order-reader.js'
import { renewalPickupSlots } from '../appwrite-functions/reservation-api/src/au-renewal-pickup.js'
import { familyDiscountCents } from '../appwrite-functions/reservation-api/src/family-campaign.js'
import { projectCustomerOrderDetail } from '../appwrite-functions/reservation-api/src/customer-orders.js'
import { collectionHref, DISPLAY_GROUPS, renewalCardForPath } from '../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { buildNotificationText } from '../appwrite-functions/reservation-notification/src/main.js'
import { buildCakeReminderPayload } from '../appwrite-functions/booking-reminder/src/reminder-business.js'
import { sanitizeCakeCalendarEvent } from '../appwrite-functions/reservation-api/src/calendar-access.js'

const gift = (count = 1, quantity = 1) => ({lineId: 'gift', offerId: 'christmas-gift-set-' + count, quantity})
const cake = {lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1}
const start = new Date('2026-12-13T00:00:00+11:00')
const end = new Date('2026-12-21T00:00:00+11:00')
const later = new Date('2026-12-26T10:00:00+11:00')
const before = d => new Date(d.getTime() - 1)
const sale = [2200, 20000, 40000, 60000]
const regular = [2700, ...sale.slice(1)]
const sizes = [1, 10, 20, 30]

test('retired sets still resolve by URL but are absent from the storefront and rejected by v4', () => {
  const card = renewalCardForPath('/cakes/christmas-gift-set/')
  assert.deepEqual(card.offers, sizes.map(size => gift(size).offerId))
  assert.equal(collectionHref(card.id), '/keepsakes')
  assert.deepEqual(DISPLAY_GROUPS.keepsakes.map(item => item.id), ['hogirl-keyring', 'cotton-pouch'])
  assert.ok(Object.values(DISPLAY_GROUPS).flat().every(item => item.id !== card.id))
  assert.equal(RENEWAL_CONTRACT, 'au-renewal.2026-12.v4')
  for (const count of sizes) {
    const item = gift(count)
    assert.equal(RENEWAL_OFFERS[item.offerId].retired, true)
    for (const now of [start, later]) {
      assert.throws(() => priceRenewalOrder([item], {now, localPreview:true}), {code:'INVALID_PRODUCT'})
      assert.throws(() => buildRenewalOrderData({
        contractVersion: RENEWAL_CONTRACT, customerName:'Test Buyer', customerPhone:'0412345678',
        customerEmail:'buyer@example.com', privacyConsent:true, pickupDate:'2027-01-01', pickupTime:'10:00',
        orderLines:[cake, item],
      }, {now, reservationNumber:'VG-TEST'}), {code:'INVALID_PRODUCT'})
    }
  }
})

test('v3 Sydney launch pricing and the extended pickup window retain their historical boundaries', () => {
  for (const [now, prices] of [[before(start),regular], [start,sale], [before(end),sale], [end,regular], [later,regular]]) {
    assert.equal(isChristmasGiftSetPromoActive(now), prices === sale)
    for (const [i, count] of sizes.entries()) {
      const order = gift(count, 7)
      const quote = priceRenewalOrder([order], {now, contractVersion: V3_CONTRACT})
      const line = quote.lines[0]
      assert.equal(line.unitPriceCents, prices[i])
      assert.equal(quote.totalPriceCents, prices[i] * 7)
      assert.equal(line.physicalQuantity, count * 7)
      assert.equal(renewalProductName(line, 'ko'), `크리스마스 선물세트 · ${count}세트`)
      assert.equal(christmasGiftSetPricing(order.offerId, now).saving, 2700 * count - prices[i])
      assert.throws(() => priceRenewalOrder([{...order, individualPackaging:true}], {now, contractVersion: V3_CONTRACT}), /INVALID_PACKAGING/)
      for (const contractVersion of ['au-renewal.2026-10.v1','au-renewal.2026-10.v2']) {
        assert.throws(() => priceRenewalOrder([order], {contractVersion, storedOnly:true}), /INVALID_PRODUCT/)
      }
    }
  }
  assert.deepEqual(renewalPickupSlots([gift()], '2026-12-13', start), [])
  const slots = renewalPickupSlots([gift()], '2026-12-20', start)
  assert.deepEqual([slots[0], slots.at(-1)], ['09:00','21:00'])
  assert.deepEqual(renewalPickupSlots([gift()], '2026-12-23', start), [])
  assert.ok(renewalPickupSlots([gift()], '2027-01-01', end).includes('10:00'))
})

// Exercise the original receipt format without routing any v3 request through a new-order writer.
function receipt(orders, now, discount = {}) {
  const {lines, version, policyVersion, ...totals} = priceRenewalOrder(orders, {now, contractVersion:V3_CONTRACT, ...discount})
  return {
    $id:'gift', reservationNumber:'VG-TEST', customerName:'Test Buyer', customerPhone:'0412345678',
    customerEmail:'buyer@example.com', status:'예약확정', paymentStatus:'입금확인', createdAt:now.toISOString(),
    pickupDate:'2027-01-01', pickupTime:'10:00', productId:lines[0].productId, quantity:lines[0].quantity,
    ...totals, orderLineCount:lines.length, totalPrice:totals.totalPriceCents / 100,
    orderLinesJson:JSON.stringify({version, policyVersion, lines, discountPercent:totals.discountPercent}),
    ...(discount.familyDiscount && {appliedPromoCodeLast4:'MILY'}),
    ...(discount.reviewCoupon && {reviewCouponId:discount.reviewCoupon.id, appliedPromoCodeLast4:'AB12'}),
  }
}

test('v3 mixed receipts retain review, manual and Family discounts only on eligible items', () => {
  for (const now of [start, end]) for (const count of sizes) {
    for (const [kind, percent] of [['review',5], ['review',10], ['manual',10], ['family',10]]) {
      const discount = kind === 'family' ? {familyDiscount:familyDiscountCents}
        : {reviewCoupon:{id:kind === 'manual' ? 'manual:test' : 'test', rewardPercent:percent}}
      const reserve = lines => receipt(lines, now, discount)
      assert.throws(() => reserve([gift(count)]), /PROMO_CODE_INVALID/)
      const row = reserve([cake, gift(count)])
      assert.equal(JSON.parse(row.orderLinesJson).almondGiftCouponVersion, undefined)
      const stored = parseStoredOrderLines(row)
      assert.equal(stored.discountBasisCents, 7500)
      assert.equal(stored.discountCents, 75 * percent)
      assert.equal(stored.lines[0].discountCents, 75 * percent)
      assert.equal(stored.lines[1].discountCents, 0)
      assert.equal(stored.lines[1].discountPercent, 0)
      assert.equal(stored.totalPriceCents, 7500 - 75 * percent + (now === start ? sale : regular)[sizes.indexOf(count)])
    }
  }
})

test('v3 single and bulk prices replay in customer accounts, calendar, notifications and reminders', () => {
  for (const [now, cents] of [[start,2200],[end,2700]]) {
    const row = receipt(sizes.map(count => ({...gift(count), lineId:'gift-'+count})), now)
    const saved = parseStoredOrderLines(row)
    assert.equal(saved.totalPriceCents, 120000+cents)
    assert.match(renewalLineSummary(saved.lines[2]), /20 sets/)
    const account = projectCustomerOrderDetail(row)
    assert.equal(account.view.contractVersion, V3_CONTRACT)
    assert.deepEqual(account.view.orderLines, saved.lines)
    for (const output of [buildNotificationText(row), buildCakeReminderPayload({reservation:row,from:'test@example.com'}).text,
      sanitizeCakeCalendarEvent(row).label]) {
      for (const line of saved.lines) assert.ok(output.includes(line.productName), line.productName)
    }
    const altered = JSON.parse(row.orderLinesJson)
    altered.lines[0].unitPriceCents = 100
    assert.throws(() => parseStoredOrderLines({...row,orderLinesJson:JSON.stringify(altered)}))
  }
})
