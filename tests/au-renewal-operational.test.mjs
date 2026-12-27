import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { buildCakeNotificationRows, buildBookingConfirmationPayload, buildNotificationText } from '../appwrite-functions/reservation-notification/src/main.js'
import { buildCakeReminderPayload } from '../appwrite-functions/booking-reminder/src/reminder-business.js'
import { sanitizeCakeCalendarEvent } from '../appwrite-functions/reservation-api/src/calendar-access.js'
test('renewal operational outputs preserve packs, physical counts, flavours and linked extras',()=>{
 const row=buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-10-23',pickupTime:'09:00',privacyConsent:true,orderLines:[{lineId:'cake',offerId:'brownie-whole',size:'6in',finish:'vanilla-fresh-cream',quantity:1},{lineId:'extra',offerId:'addon-cream',parentLineId:'cake',quantity:1},{lineId:'mochi',offerId:'mochi',mode:'singles',flavourCounts:{strawberry:10,green_grape:0,mango:0,yakgwa:0,banana:0,butter_redbean:0,nama_chocolate:0},quantity:1,individualPackaging:true},{lineId:'eiffel',offerId:'eiffel-six-plus-one',quantity:1}]},{now:new Date('2026-10-20T00:00:00Z'),reservationNumber:'VG-TEST',renewalPolicy:{preordersEnabled:true}})
 row.$id='renewal-test'
 const email=buildBookingConfirmationPayload({reservation:row,sourceType:'cake',from:'test@example.com'})
 const reminder=buildCakeReminderPayload({reservation:row,from:'test@example.com'})
 for(const text of [JSON.stringify(buildCakeNotificationRows(row)),buildNotificationText(row),email.text,reminder.text,sanitizeCakeCalendarEvent(row).label]){
  assert.match(text,/6 inch/);assert.match(text,/Fresh Vanilla Cream/);assert.match(text,/Strawberry ×10/);assert.match(text,/36 pieces/);assert.match(text,/For item 1: Brownie Basque Cheesecake · Round, 6 inch/);assert.match(text,/Individual packaging: 10 pieces \(AUD 5.00\)/)
 }
})

test('operational extras identify the numbered parent without leaking stable IDs',async()=>{
 const {priceRenewalOrder,renewalLineSummary,renewalProductName}=await import('../appwrite-functions/reservation-api/src/au-renewal.js')
 const q=priceRenewalOrder([{lineId:'parent-a',offerId:'pave-cake',size:'6in',quantity:1},{lineId:'parent-b',offerId:'pave-cake',size:'8in',quantity:1},{lineId:'extra',offerId:'addon-cream',parentLineId:'parent-b',quantity:1}])
 assert.doesNotMatch(renewalLineSummary(q.lines[1]),/parent-b/)
 assert.equal(q.lines[2].productName,'Separate Vanilla Cream · 100g box')
 assert.equal(renewalProductName(q.lines[2],'en'),'Fresh Vanilla Cream Box · 100g')
 assert.equal(renewalProductName(q.lines[2],'ko'),'프레쉬 바닐라 크림 박스 · 100g')
 assert.match(renewalLineSummary(q.lines[2], {lines:q.lines}),/For item 2: Signature Chocolate Gâteau · Round, 8 inch/)
})

test('lookup notification reminder and PIN Calendar retain an existing approved out-of-hours appointment',async()=>{
 const {renewalReservationProjection}=await import('../appwrite-functions/reservation-api/src/au-renewal-reader.js')
 const row=buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-10-24',pickupTime:'12:00',privacyConsent:true,orderLines:[{lineId:'a',offerId:'pave-cake',size:'6in',quantity:1}]},{now:new Date('2026-10-20T00:00:00Z'),reservationNumber:'HISTORY-TEST'})
 row.$id='history-test';row.pickupDate='2026-10-26';row.pickupTime='18:30'
 const before=JSON.stringify(row)
 const lookup=renewalReservationProjection(row),calendar=sanitizeCakeCalendarEvent(row)
 assert.equal(lookup.pickupDate,row.pickupDate);assert.equal(lookup.pickupTime,'18:30')
 assert.ok(JSON.stringify(calendar).includes('18:30'))
 for(const text of [buildBookingConfirmationPayload({reservation:row,sourceType:'cake',from:'test@example.com'}).text,buildCakeReminderPayload({reservation:row,from:'test@example.com'}).text])assert.match(text,/18:30/)
 assert.equal(JSON.stringify(row),before)
})


test('seven-flavour mixed boxes round-trip through v2 and all operational outputs without changing historical readers',async()=>{
 const {parseStoredOrderLines}=await import('../appwrite-functions/reservation-api/src/stored-order-reader.js')
 const counts=(v)=>({strawberry:0,green_grape:0,mango:0,yakgwa:0,banana:0,butter_redbean:0,nama_chocolate:0,...v})
 const row=buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-10-23',pickupTime:'09:00',privacyConsent:true,orderLines:[
  {lineId:'box-a',offerId:'mochi',mode:'gift-four',flavourCounts:counts({strawberry:1,green_grape:1,banana:1,nama_chocolate:1}),quantity:2},
  {lineId:'box-b',offerId:'mochi',mode:'gift-four',flavourCounts:counts({mango:2,yakgwa:2}),quantity:1},
  {lineId:'singles',offerId:'mochi',mode:'singles',flavourCounts:counts({nama_chocolate:3}),quantity:1,individualPackaging:true},
 ]},{now:new Date('2026-10-20T00:00:00Z'),reservationNumber:'VG-TEST',renewalPolicy:{preordersEnabled:true}})
 row.$id='seven-flavour-test'
 const saved=JSON.stringify(row),q=parseStoredOrderLines(row)
 assert.equal(q.policyVersion,RENEWAL_CONTRACT);assert.equal(q.totalPriceCents,13350)
 assert.deepEqual(q.lines.map(l=>l.giftBoxCount),[2,1,0]);assert.deepEqual(q.lines.map(l=>l.physicalQuantity),[8,4,3])
 for(const text of [JSON.stringify(buildCakeNotificationRows(row)),buildNotificationText(row),buildBookingConfirmationPayload({reservation:row,sourceType:'cake',from:'test@example.com'}).text,buildCakeReminderPayload({reservation:row,from:'test@example.com'}).text,sanitizeCakeCalendarEvent(row).label]){
  assert.doesNotMatch(text,/box-a|gift-four|Green Grape ×0/);assert.match(text,/Each box: Strawberry ×1/);assert.match(text,/Mango ×2 \/ Yakgwa ×2/);assert.match(text,/Original ×3/);assert.match(text,/AUD 25.50/)
 }
 assert.equal(JSON.stringify(row),saved)
})
test('Current strawberry cakes keep exact options and totals in lookup, calendar, confirmation and reminder',async()=>{
 const {renewalReservationProjection}=await import('../appwrite-functions/reservation-api/src/au-renewal-reader.js')
 for(const [offerId,size,finish,total,label] of [['pave-cake','6in','fresh-strawberries',18600,'Pavé Ganache + Fresh Strawberries'],
  ['pave-cake','6in','chocolate-buttercream',15000,'Cacao Velvet Cream'],
  ['pave-cake','8in','chocolate-whipped-cream-strawberries',27400,'Fresh Vanilla Cream + Fresh Strawberries'],
  ['brownie-loaf',undefined,'vanilla-fresh-cream',13600,'Fresh Vanilla Cream'],['brownie-whole','8in','vanilla-fresh-cream-strawberries',31400,'Fresh Vanilla Cream + Fresh Strawberries']]) {
  const row=buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-11-13',pickupTime:'09:00',privacyConsent:true,orderLines:[{lineId:'cake',offerId,size,finish,quantity:2}]},{now:new Date('2026-11-07T00:00:00Z'),reservationNumber:'V4-TEST'})
  row.$id='v4-test'
  assert.equal(renewalReservationProjection(row).totalPriceCents,total)
  assert.equal(renewalReservationProjection(row).orderLines[0].selection.finish,finish)
  for(const text of [buildNotificationText(row),buildBookingConfirmationPayload({reservation:row,sourceType:'cake',from:'test@example.com'}).text,buildCakeReminderPayload({reservation:row,from:'test@example.com'}).text,sanitizeCakeCalendarEvent(row).label]) {
   assert.ok(text.includes(label),label)
   assert.ok(text.includes((total/100).toFixed(2)))
  }
 }
})

test('bulk bouquet packs retain their price, stick count and family promo in receipts and fulfilment', async () => {
  const { parseStoredOrderLines } = await import('../appwrite-functions/reservation-api/src/stored-order-reader.js')
  const { renewalProductName, priceRenewalOrder } = await import('../appwrite-functions/reservation-api/src/au-renewal.js')
  for (const [pieces, cents] of [[1, 550], [3, 1500], [5, 2200], [10, 4000]]) {
    const offerId = `smore-bouquet-${pieces}`
    const orderLines = [{ lineId: 'bouquet', offerId, quantity: 7 }]
    const row = buildRenewalOrderData({
      contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
      customerEmail: 'buyer@example.com', pickupDate: '2026-12-09', pickupTime: '10:00', privacyConsent: true,
      orderLines, promoCode: '1SFAMILY', familyPromoVersion: 1,
    }, { now: new Date('2026-12-03T00:00:00Z'), reservationNumber: 'VG-TEST' })
    row.$id = 'bouquet-test'
    const stored = parseStoredOrderLines(row)
    const [pack] = stored.lines
    const name = `S’more Bouquet · ${pieces} ${pieces === 1 ? 'stick' : 'sticks'}`
    assert.equal(pack.productName, name)
    assert.equal(renewalProductName(pack, 'ko'), `스모어 부케 · ${pieces}개입`)
    assert.equal(pack.unitPriceCents, cents)
    assert.equal(pack.physicalQuantity, 7 * pieces)
    assert.equal(stored.discountBasisCents, 7 * cents)
    assert.equal(stored.totalPriceCents, 7 * cents - Math.round(7 * cents / 10))
    for (const text of [buildNotificationText(row), buildBookingConfirmationPayload({ reservation: row, sourceType: 'cake', from: 'test@example.com' }).text,
      buildCakeReminderPayload({ reservation: row, from: 'test@example.com' }).text, sanitizeCakeCalendarEvent(row).label]) {
      assert.ok(text.includes(name))
      assert.match(text, /×7/)
    }
    for (const contractVersion of ['au-renewal.2026-10.v1', 'au-renewal.2026-10.v2']) {
      assert.throws(() => priceRenewalOrder(orderLines, { contractVersion, storedOnly: true }), /INVALID_PRODUCT/)
    }
  }
})

test('Dot Cake accepts bulk orders and Family discounts under the current contract only', async () => {
  const { parseStoredOrderLines } = await import('../appwrite-functions/reservation-api/src/stored-order-reader.js')
  const { renewalProductName, priceRenewalOrder } = await import('../appwrite-functions/reservation-api/src/au-renewal.js')
  for (const [pieces, price] of [[1, 650], [6, 3600], [12, 6900]]) {
    const item = { lineId: 'dot', offerId: 'dot-cake-' + pieces, quantity: 7 }
    const row = buildRenewalOrderData({
      contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
      customerEmail: 'buyer@example.com', pickupDate: '2026-12-20', pickupTime: '21:00', privacyConsent: true,
      orderLines: [item], promoCode: '1SFAMILY', familyPromoVersion: 1,
    }, { now: new Date('2026-12-14T01:00:00Z'), reservationNumber: 'VG-TEST' })
    row.$id = 'dot-test'
    const receipt = parseStoredOrderLines(row)
    const pack = receipt.lines[0]
    const name = 'Dot Cake · ' + (pieces === 1 ? 'Single' : 'Box of ' + pieces)
    assert.equal(pack.productName, name)
    assert.equal(renewalProductName(pack, 'ko'), '닷케이크 · ' + (pieces === 1 ? '1개' : pieces + '개 박스'))
    assert.equal(pack.unitPriceCents, price)
    assert.equal(pack.physicalQuantity, 7 * pieces)
    assert.equal(pack.individualPackagingFeeCents, 0)
    assert.equal(receipt.discountBasisCents, 7 * price)
    assert.equal(receipt.totalPriceCents, 7 * price * 0.9)
    for (const text of [buildNotificationText(row), buildCakeReminderPayload({ reservation: row, from: 'test@example.com' }).text, sanitizeCakeCalendarEvent(row).label]) {
      assert.ok(text.includes(name))
      assert.match(text, /×7/)
    }
    for (const contractVersion of ['au-renewal.2026-10.v1', 'au-renewal.2026-10.v2']) {
      assert.throws(() => priceRenewalOrder([item], { contractVersion, storedOnly: true }), /INVALID_PRODUCT/)
    }
    assert.throws(() => priceRenewalOrder([{ ...item, individualPackaging: true }]), /INVALID_PACKAGING/)
    const lemon = { lineId: 'lemon', offerId: 'fresh-lemon-cupcakes-6', quantity: 1, individualPackaging: true }
    const mixed = priceRenewalOrder([lemon, { ...item, quantity: 10 }])
    assert.equal(mixed.individualPackagingFeeCents, 300)
  }
})

test('stored Mandarin and Amande boxes keep their own six-slot receipt through lookup, accounts, PIN calendar and mail', async () => {
 const {readFile}=await import('node:fs/promises')
 const {priceRenewalOrder,renewalLineSummary}=await import('../appwrite-functions/reservation-api/src/au-renewal.js')
 const {readRenewalDocument}=await import('../appwrite-functions/reservation-api/src/au-renewal-reader.js')
 const {projectCustomerOrderDetail}=await import('../appwrite-functions/reservation-api/src/customer-orders.js')
 for(const [flavour,label] of [['mandarin','Mandarin ×2'],['amande','Amande Chocolat ×1']]) {
  const q=JSON.parse(await readFile(`tests/fixtures/au-renewal-${flavour}-quote.json`,'utf8'))
  const selections=q.lines.map(line=>line.selection)
  assert.throws(()=>priceRenewalOrder(selections),/INVALID_MOCHI_COUNTS/)
  assert.deepEqual(priceRenewalOrder(selections,{storedOnly:true,contractVersion:q.policyVersion}),q)
  const row={
   $id:'history-'+flavour,$createdAt:'2026-11-10T00:00:00.000Z',reservationNumber:'AU-HISTORY',status:'예약확정',paymentStatus:'입금완료',
   customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-11-13',pickupTime:'10:00',
   ...q,productId:'mochi',quantity:q.lines[0].quantity,orderLineCount:q.lines.length,
   orderLinesJson:JSON.stringify({version:2,policyVersion:q.policyVersion,lines:q.lines,discountPercent:q.discountPercent}),
  }
  const before=JSON.stringify(row)
  assert.deepEqual(readRenewalDocument(row),q)
  const projected=projectCustomerOrderDetail(row)
  assert.deepEqual(projected.view.orderLines,q.lines)
  for (const text of [renewalLineSummary(projected.view.orderLines[0]),sanitizeCakeCalendarEvent(row).label,
   buildNotificationText(row),buildBookingConfirmationPayload({reservation:row,sourceType:'cake',from:'test@example.com'}).text,
   buildCakeReminderPayload({reservation:row,from:'test@example.com'}).text]) {
    assert.ok(text.includes(label),text)
    assert.doesNotMatch(text,/Mango|Yakgwa/)
  }
  assert.equal(JSON.stringify(row),before)
  const corrupt=JSON.parse(row.orderLinesJson)
  corrupt.lines[0].flavourTotals.push(0)
  assert.throws(()=>readRenewalDocument({...row,orderLinesJson:JSON.stringify(corrupt)}),/INVALID_STORED_ORDER/)
 }
})
