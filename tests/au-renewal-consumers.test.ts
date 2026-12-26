import history from './fixtures/au-renewal-v3-menu.json' with { type:'json' }
import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { toReservation, toPublicReservation } from '../src/lib/stored-order-reader.js'
import { buildAdminReservationUpdate } from '../src/lib/admin-reservation-edit.js'
import { reservationsToCsv, buildSmsMessage } from '../src/lib/utils.js'
import { renewalReservationProjection } from '../appwrite-functions/reservation-api/src/au-renewal-reader.js'

test('renewal admin, public lookup, CSV and local SMS renderer preserve snapshot facts',()=>{
 const doc={...buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-10-23',pickupTime:'09:00',privacyConsent:true,orderLines:[{lineId:'a',offerId:'brownie-whole',size:'6in',quantity:1,finish:'vanilla-fresh-cream'}]},{now:new Date('2026-10-20T00:00:00Z'),reservationNumber:'VG-TEST'}),$id:'test'}
 const reservation=toReservation(doc as never)
 const publicOrder=toPublicReservation(renewalReservationProjection(doc) as never)
 assert.equal(reservation.totalPriceCents,9200);assert.equal(publicOrder.totalPriceCents,9200)
 assert.match(reservationsToCsv([reservation]),/6in/)
 assert.match(buildSmsMessage(reservation),/Brownie Basque/)
 const edit=buildAdminReservationUpdate(reservation,{adminMemo:'checked'} as never)
 assert.equal(edit.cakeSize,'6in');assert.equal(edit.adminMemo,'checked')
 assert.equal(edit.cacaoPercent,'기본')
 assert.throws(()=>buildAdminReservationUpdate(reservation,{quantity:2} as never),/MULTI_LINE_EDIT_UNAVAILABLE/)
})

import { buildAdminCalendarEvents } from '../src/lib/admin-calendar.js'
import { formatOrderLineSummary } from '../src/lib/order-lines.js'
test('admin calendar, CSV and SMS show readable Mochi contents without UUID or empty flavours',()=>{
 const doc={...buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-10-23',pickupTime:'09:00',privacyConsent:true,orderLines:[{lineId:'test-internal-id',offerId:'mochi',mode:'gift-four',quantity:1,flavourCounts:{strawberry:2,green_grape:0,mango:0,yakgwa:0,banana:0,butter_redbean:0,nama_chocolate:2}}]},{now:new Date('2026-10-20T00:00:00Z'),reservationNumber:'VG-TEST',renewalPolicy:{preordersEnabled:true}}),$id:'test'}
 const before=JSON.stringify(doc), reservation=toReservation(doc as never)
 const event=buildAdminCalendarEvents([reservation],[])[0]
 assert.match(event.title,/Chocolate Mochi/)
 for(const text of [event.subtitle,formatOrderLineSummary(reservation.orderLines![0]),reservationsToCsv([reservation]),buildSmsMessage(reservation)]){
  assert.match(text,/Strawberry ×2 \/ Original ×2/)
  assert.match(text,/AUD 36.00/)
  assert.doesNotMatch(text,/test-internal-id|gift-four|Green Grape/)
 }
 assert.equal(JSON.stringify(doc),before)
})

test('admin, lookup, calendar, CSV and SMS retain bulk bouquet pack details', () => {
  const doc = { ...buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
    customerEmail: 'buyer@example.com', pickupDate: '2026-12-09', pickupTime: '10:00', privacyConsent: true,
    orderLines: [{ lineId: 'bouquet', offerId: 'smore-bouquet-10', quantity: 7 }],
  }, { now: new Date('2026-12-03T00:00:00Z'), reservationNumber: 'VG-TEST' }), $id: 'bouquet' }
  const admin = toReservation(doc as never)
  const lookup = toPublicReservation(renewalReservationProjection(doc) as never)
  assert.equal(admin.totalPriceCents, 28000)
  assert.deepEqual(admin.orderLines, lookup.orderLines)
  const line = admin.orderLines![0]
  for (const text of [formatOrderLineSummary(line), buildAdminCalendarEvents([admin], [])[0].subtitle,
    reservationsToCsv([admin]), buildSmsMessage(admin)]) {
    assert.match(text, /S’more Bouquet · 10 sticks/)
    assert.match(text, /×7/)
    assert.match(text, /70 pieces/)
  }
})

test('two same-priced round finishes reach admin, lookup, calendar, CSV and SMS from saved lines', () => {
 const doc={...buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2027-01-08',pickupTime:'09:00',privacyConsent:true,
  orderLines:['chocolate-buttercream','chocolate-whipped-cream'].map((finish,i)=>({lineId:'test-'+i,offerId:'pave-cake',size:'6in',quantity:1,finish}))},
  {now:new Date('2027-01-01T00:00:00Z'),reservationNumber:'VG-TEST'}),$id:'finish-test'}
 const admin=toReservation(doc as never)
 const lookup=toPublicReservation(renewalReservationProjection(doc) as never)
 assert.deepEqual(admin.orderLines,lookup.orderLines)
 assert.equal(admin.totalPriceCents,15000)
 for(const value of [admin.orderLines!.map(line=>formatOrderLineSummary(line)).join(' '),
   buildAdminCalendarEvents([admin],[])[0].subtitle,reservationsToCsv([admin]),buildSmsMessage(admin)]){
  assert.match(value,/Chocolate Buttercream/)
  assert.match(value,/Chocolate Whipped Cream/)
 }
})

test('frozen v3 Christmas line keeps its accepted price and title in admin and public lookup', () => {
  const row = history.family.document
  const admin = toReservation(row as never)
  const lookup = toPublicReservation(renewalReservationProjection(row) as never)
  assert.deepEqual(admin.orderLines, lookup.orderLines)
  assert.equal(admin.totalPriceCents, 13800)
  assert.equal(lookup.totalPriceCents, 13800)
  const line = admin.orderLines!.find(item => item.productId === 'christmas-gift-set-1')!
  assert.match(formatOrderLineSummary(line), /Christmas Gift Set · 1 Set.*AUD 22\.00/)
  assert.match(reservationsToCsv([admin]), /Christmas Gift Set · 1 Set/)
})
