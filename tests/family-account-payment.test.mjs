import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { projectCustomerOrderDetail } from '../appwrite-functions/reservation-api/src/customer-orders.js'
import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { buildBookingConfirmationPayload, buildBookingDeliveryPayload, createResendTransport } from '../appwrite-functions/reservation-notification/src/main.js'
import { buildCakeReminderPayload } from '../appwrite-functions/booking-reminder/src/reminder-templates.js'
import { parseStoredOrderLines as notificationOrder } from '../appwrite-functions/reservation-notification/shared/reservation-api/business.js'
import { parseStoredOrderLines as reminderOrder } from '../appwrite-functions/booking-reminder/shared/reservation-api/business.js'

// Load the Vite client parser AND its actual view without starting a server or writing a bundle.
const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { resolveDir: root, contents: `export { parseCustomerOrderDetail } from './src/lib/customer-orders'; export { CustomerOrderDetail } from './src/components/CustomerOrderDetail'` },
  write: false, bundle: true, packages: 'external', platform: 'node', format: 'cjs', jsx: 'automatic',
  define: { 'import.meta.env': JSON.stringify({ VITE_MARKET: 'AU' }) }, loader: { '.webp': 'empty' },
})
const client = { exports: {} }
new Function('require', 'module', outputFiles[0].text)(createRequire(import.meta.url), client)
const { parseCustomerOrderDetail, CustomerOrderDetail } = client.exports
const family = { familyPromoVersion: 1, promoCode: '1SFAMILY' }
const pack = (pieces = 6) => ({ lineId: 'box', offerId: `fresh-lemon-cupcakes-${pieces}`, quantity: 1, individualPackaging: true })
const classic = { lineId: 'cake', offerId: 'pound-cake', quantity: 1, finish: 'basic' }
const cream = { lineId: 'cream', offerId: 'addon-cream', quantity: 1, parentLineId: 'cake' }
function saved(lines, promo = family, reviewCoupon) {
  const row = buildRenewalOrderData({ contractVersion: RENEWAL_CONTRACT, orderLines: lines, ...promo,
    privacyConsent: true, customerName: 'Example Test', customerEmail: 'customer@example.invalid', customerPhone: '0412345678',
    pickupDate: '2027-02-03', pickupTime: '12:00',
  }, { now: new Date('2026-11-30T13:00:00Z'), reservationNumber: 'VG-C-AU-TEST', reviewCoupon })
  return { ...row, $id: 'synthetic-row' }
}

test('account reads the AUD 35.40 stored family box, including the default zero, in both languages', () => {
  const row = saved([pack()])
  assert.deepEqual([row.subtotalCents, row.discountCents, row.individualPackagingFeeCents, row.totalPriceCents], [3600, 360, 300, 3540])
  const projection = projectCustomerOrderDetail(row)
  const detail = parseCustomerOrderDetail(JSON.parse(JSON.stringify(projection)))
  assert.deepEqual(detail, projection)
  assert.equal(detail.view.orderLines[0].selection.chocolateIcingCount, 0)
  for (const [language, summary] of [['en', 'Lemon icing 6 / Dark chocolate 0 per box'], ['ko', '레몬 아이싱 6개 / 다크 초콜릿 0개 (박스당)']]) {
    const html = renderToStaticMarkup(createElement(CustomerOrderDetail, { detail, language, onClose() {} }))
    assert.ok(html.includes(summary)); assert.match(html, /35\.40/)
  }
})

for (const pieces of [6, 8, 12, 16]) {
  test(`account counts are per ${pieces}-piece lemon box, not per order`, () => {
    for (const n of [1, pieces]) {
      const projection = projectCustomerOrderDetail(saved([{ ...pack(pieces), chocolateIcingCount: n, quantity: 2 }]))
      assert.equal(parseCustomerOrderDetail(projection).view.orderLines[0].selection.chocolateIcingCount, n)
      projection.view.orderLines[0].selection.chocolateIcingCount = pieces + 1
      assert.throws(() => parseCustomerOrderDetail(projection), /INVALID_CUSTOMER_RESPONSE/)
    }
  })
}

test('account rejects malformed or misplaced counts rather than coercing them', () => {
  const project = () => projectCustomerOrderDetail(saved([pack()]))
  for (const n of [null, true, '0', {}, [], -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    const detail = project(); detail.view.orderLines[0].selection.chocolateIcingCount = n
    assert.throws(() => parseCustomerOrderDetail(detail), /INVALID_CUSTOMER_RESPONSE/)
  }
  for (const mutate of [l => delete l.selection.chocolateIcingCount, l => { l.selection = null }, l => { l.selection = [] },
    l => { l.chocolateIcingCount = 0 }, l => { l.selection.privateNote = 'no' }, l => { l.productId = 'cupcake-half-dozen' },
    l => { l.selection = {} }, l => { l.selection.mode = 'gift-four' }, l => { l.selection.individualPackaging = 'true' },
    l => { l.selection.finish = 'not-a-lemon-finish' }, l => { l.selection.quantity = 0 }]) {
    const detail = project(); mutate(detail.view.orderLines[0]); assert.throws(() => parseCustomerOrderDetail(detail), /INVALID_CUSTOMER_RESPONSE/)
  }
  const other = projectCustomerOrderDetail(saved([{ ...pack(), offerId: 'cupcake-half-dozen' }]))
  assert.deepEqual(parseCustomerOrderDetail(other), other)
  other.view.orderLines[0].selection.chocolateIcingCount = 0
  assert.throws(() => parseCustomerOrderDetail(other), /INVALID_CUSTOMER_RESPONSE/)
  const legacy = project(); legacy.view.format = 'legacy'; delete legacy.view.contractVersion
  assert.throws(() => parseCustomerOrderDetail(legacy), /INVALID_CUSTOMER_RESPONSE/)
})

const from = 'shop@example.invalid'
async function providerBody(row, confirmed) {
  const options = { from, env: { MARKET: 'AU' } }
  const payload = confirmed
    ? buildBookingConfirmationPayload({ ...options, sourceType: 'cake', reservation: { ...row, status: '예약확정', paymentStatus: '입금확인' } })
    : buildBookingDeliveryPayload({ ...options, role: 'customer', reservation: row })
  let body
  const transport = createResendTransport({ apiKey: 'offline-only', post: async (_url, data) => {
    body = structuredClone(data); return { id: 'captured-locally' }
  } })
  await transport.send(payload)
  assert.deepEqual(body.to, ['customer@example.invalid'])
  return body
}

// Assert label and amount together in BOTH provider representations, not just somewhere in the email.
function hasRow(body, label, value) {
  assert.ok(body.text.split('\n').includes(`${label}: ${value}`), `text: ${label}: ${value}`)
  assert.ok(body.html.split('<tr>').some(tr => tr.includes(`>${label}</th>`) && tr.split('</tr>')[0].includes(`>${value}</td>`)), `html: ${label}: ${value}`)
}
for (const confirmed of [false, true]) {
  test(`family ${confirmed ? 'paid confirmation' : 'receipt'}: separate AUD 0.35 and AUD 5.17, saved payable AUD 46.48`, async () => {
    const row = saved([classic, cream])
    assert.deepEqual([row.subtotalCents, row.discountBasisCents, row.discountPercent, row.discountCents, row.totalPriceCents], [5200, 5165, 10, 552, 4648])
    const body = await providerBody(row, confirmed)
    for (const label of confirmed ? ['Payment received', '결제 확인 금액'] : ['Amount due', '총 결제금액']) {
      assert.ok(body.text.includes(`${label}: AUD 46.48`)); assert.ok(body.html.replace(/<[^>]+>/g, '').includes(`${label}AUD 46.48`))
    }
    for (const label of ['Subtotal','소계']) hasRow(body, label, 'AUD 52.00')
    for (const label of ['Add-on savings','추가 상품 할인']) hasRow(body, label, '(-AUD 0.35)')
    for (const label of ['Family discount','패밀리 할인']) hasRow(body, label, '10% (-AUD 5.17)')
    for (const text of [body.text, body.html]) assert.doesNotMatch(text, /10%\s*\(-AUD 5\.52\)|1SFAMILY|MILY/)
  })
}

test('packaging is outside family savings; non-family discounts (even coupon suffix MILY) retain their labels', async () => {
  for (const confirmed of [false, true]) {
    const lemon = await providerBody(saved([pack()]), confirmed)
    hasRow(lemon, 'Family discount', '10% (-AUD 3.60)'); hasRow(lemon, '패밀리 할인', '10% (-AUD 3.60)')
    assert.doesNotMatch(lemon.text, /Add-on savings|추가 상품 할인/)
    for (const [row, amount] of [[saved([classic, cream], {}), '(-AUD 0.35)'],
      [saved([classic], { promoCode: 'VGMILY' }, { id: 'review-test', codeLast4: 'MILY', rewardPercent: 10 }), '10% (-AUD 4.50)']]) {
      const body = await providerBody(row, confirmed)
      for (const label of ['Discount', '할인']) hasRow(body, label, amount)
      for (const text of [body.text, body.html]) assert.doesNotMatch(text, /Family discount|패밀리 할인|Add-on savings|추가 상품 할인/)
    }
  }
})

test('reminder shares the stored lemon summary; inconsistent saved cents are rejected by notification and reminder', async () => {
  const row = saved([pack()])
  const reminder = buildCakeReminderPayload({ reservation: row, from })
  for (const text of [reminder.text, reminder.html]) { assert.match(text, /Lemon icing 6 \/ Dark chocolate 0/); assert.match(text, /AUD 35\.40/) }
  const corrupt = { ...row, totalPriceCents: 3541 }
  assert.throws(() => buildCakeReminderPayload({ reservation: corrupt, from }), /INVALID_STORED_ORDER/)
  for (const confirmed of [false, true]) await assert.rejects(providerBody(corrupt, confirmed), /INVALID_STORED_ORDER/)
})

test('both Function readers and the member account agree on the saved mixed-order amounts', () => {
  const row = saved([classic, cream])
  const account = parseCustomerOrderDetail(projectCustomerOrderDetail(row))
  for (const quote of [notificationOrder(row), reminderOrder(row), account.view]) {
    assert.deepEqual([quote.subtotalCents, quote.discountBasisCents, quote.discountCents, quote.totalPriceCents], [5200, 5165, 552, 4648])
  }
})

test('member account and email readers keep the sale gift at AUD 40 in a family basket', () => {
  const row = saved([{ lineId: 'gift', offerId: 'almond-triangle-gift-4x60g', quantity: 1 },
    { lineId: 'single', offerId: 'almond-triangle-60g', quantity: 1 }], { ...family, expectedAlmondGiftBoxPriceCents: 4000, almondGiftCouponVersion: 1 })
  const detail = parseCustomerOrderDetail(projectCustomerOrderDetail(row))
  for (const quote of [notificationOrder(row), reminderOrder(row), detail.view]) {
    assert.deepEqual([quote.subtotalCents, quote.discountBasisCents, quote.discountCents, quote.totalPriceCents], [5200, 1200, 120, 5080])
  }
  for (const language of ['en', 'ko']) assert.match(renderToStaticMarkup(createElement(CustomerOrderDetail, { detail, language, onClose() {} })), /50\.80/)
})
