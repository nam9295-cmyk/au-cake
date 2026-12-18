import test from 'node:test'
import assert from 'node:assert/strict'
import { christmasGiftSetPricing, isChristmasGiftSetPromoActive, priceRenewalOrder, RENEWAL_CONTRACT, renewalLineSummary, renewalProductName } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { parseStoredOrderLines } from '../appwrite-functions/reservation-api/src/stored-order-reader.js'
import { renewalPickupSlots } from '../appwrite-functions/reservation-api/src/au-renewal-pickup.js'
import { renderRenewalLlms, renewalSeoPages } from '../appwrite-functions/reservation-api/src/au-renewal-seo.js'
import { buildNotificationText } from '../appwrite-functions/reservation-notification/src/main.js'
import { buildCakeReminderPayload } from '../appwrite-functions/booking-reminder/src/reminder-business.js'
import { sanitizeCakeCalendarEvent } from '../appwrite-functions/reservation-api/src/calendar-access.js'
import content from '../src/content/au-public-pages.json' with { type: 'json' }
import home from '../src/content/au-home-v02.json' with { type: 'json' }

const gift = (count = 1, quantity = 1) => ({lineId: 'gift', offerId: 'christmas-gift-set-' + count, quantity})
const cake = {lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1}
const start = new Date('2026-12-13T00:00:00+11:00')
const end = new Date('2026-12-21T00:00:00+11:00')
const later = new Date('2026-12-26T10:00:00+11:00')
const before = d => new Date(d.getTime() - 1)
const sale = [2200, 20000, 40000, 60000]
const regular = [2700, ...sale.slice(1)]
const sizes = [1, 10, 20, 30]

test('Sydney launch changes only the single set, including the last millisecond and after Christmas', () => {
  for (const [now, prices] of [[before(start),regular], [start,sale], [before(end),sale], [end,regular], [later,regular]]) {
    assert.equal(isChristmasGiftSetPromoActive(now), prices === sale)
    for (const [i, count] of sizes.entries()) {
      const order = gift(count, 7)
      const quote = priceRenewalOrder([order], {now})
      const line = quote.lines[0]
      assert.equal(line.unitPriceCents, prices[i])
      assert.equal(quote.totalPriceCents, prices[i] * 7)
      assert.equal(line.physicalQuantity, count * 7)
      assert.equal(renewalProductName(line, 'ko'), `크리스마스 선물세트 · ${count}세트`)
      assert.equal(christmasGiftSetPricing(order.offerId, now).saving, 2700 * count - prices[i])
      assert.throws(() => priceRenewalOrder([{...order, individualPackaging:true}], {now}), /INVALID_PACKAGING/)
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

function book(orderLines, now, fields = {}, reviewCoupon) {
  return buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
    customerEmail: 'buyer@example.com', privacyConsent: true, pickupDate: '2027-01-01', pickupTime:'10:00',
    orderLines, ...fields,
  }, {now, reservationNumber:'VG-TEST', reviewCoupon})
}

test('review, manual and Family codes are rejected for gifts alone and discount only the cake in mixed receipts', () => {
  for (const now of [start, end]) for (const count of sizes) {
    const expected = count === 1 ? {expectedChristmasGiftSetPriceCents: now === start ? 2200 : 2700} : {}
    for (const [kind, percent] of [['review',5], ['review',10], ['manual',10], ['family',10]]) {
      const fields = kind === 'family' ? {promoCode:'1SFAMILY',familyPromoVersion:1} : {promoCode:'VGTESTAB12'}
      const coupon = kind === 'family' ? undefined : {id:kind === 'manual' ? 'manual:test' : 'test',codeLast4:'AB12',rewardPercent:percent}
      const reserve = lines => book(lines, now, {...fields, ...expected}, coupon)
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

test('server guards the quoted single price and replays accepted amounts for calendar, notifications and reminders', () => {
  for (const [now, cents] of [[start,2200],[end,2700]]) {
    for (const stale of [undefined, 4900-cents]) {
      assert.throws(() => book([gift()], now, {expectedChristmasGiftSetPriceCents:stale}), /CHRISTMAS_PRICE_CHANGED/)
    }
    const row = book([gift(), {...gift(10,2),lineId:'multi'}], now, {expectedChristmasGiftSetPriceCents:cents})
    row.$id = 'test'
    const saved = parseStoredOrderLines(row)
    assert.equal(saved.totalPriceCents, 40000+cents)
    assert.match(renewalLineSummary(saved.lines[1]), /20 sets/)
    for (const output of [buildNotificationText(row),buildCakeReminderPayload({reservation:row,from:'test@example.com'}).text,sanitizeCakeCalendarEvent(row).label]) {
      assert.match(output, /Christmas Gift Set · 1 Set/)
      assert.match(output, /Christmas Gift Set · 10 Sets/)
    }
    const altered = JSON.parse(row.orderLinesJson)
    altered.lines[0].unitPriceCents = 100
    assert.throws(() => parseStoredOrderLines({...row,orderLinesJson:JSON.stringify(altered)}))
  }
})

test('static product offers cover both sides of the cutoff and bulk deep links remain year-round', () => {
  const origin = 'https://example.test', path = '/cakes/christmas-gift-set'
  for (const now of [before(start),start,end,later]) {
    const pages = renewalSeoPages(origin, content, home, now)
    const page = pages[path]
    assert.equal(page.canonical, origin + path)
    assert.ok(pages['/celebrate'].fallbackHtml.includes(path))
    assert.equal(page.image, origin + '/products/christmas-gift-set/studio-1-960.webp')
    const {offers} = page.structuredData.find(item => item['@type'] === 'Product')
    const llms = renderRenewalLlms(origin,[],now)
    const active = at => offers.filter(o => (!o.validFrom || at >= Date.parse(o.validFrom)) && (!o.validThrough || at <= Date.parse(o.validThrough)))
    assert.deepEqual(active(now).map(o => Number(o.price)*100), now === start ? sale : regular)
    assert.deepEqual(active(later).map(o => Number(o.price)*100), regular)
    for (const [i, count] of sizes.entries()) {
      assert.equal(active(now)[i].url, origin + path + '?offer=' + gift(count).offerId)
    }
    for (const text of [page.fallbackHtml, llms.split('Christmas Gift Set:').at(-1).split('\n- ')[0]]) {
      for (const cents of regular) assert.ok(text.includes('AUD ' + (cents/100).toFixed(2)))
      assert.equal(text.includes('AUD 22.00'), now < end)
    }
    if (now < end) assert.equal(offers.find(o => o.price === '22.00').priceValidUntil, '2026-12-20')
  }
})
