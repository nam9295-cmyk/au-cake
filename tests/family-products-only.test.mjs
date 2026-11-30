import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { AppwriteException } from './reservation-sdk.mjs'
import { createClass } from '../appwrite-functions/reservation-api/src/main.js'
import { buildClassReservation } from '../appwrite-functions/reservation-api/src/business.js'

const opts = { now: new Date('2026-12-02T02:00:00Z'), market: 'AU', runtimeConfig: {kidsDatabaseId:'kids-test',classReservationsId:'classes',classBookedDatesId:'slots'}, bookingDateAllowed: () => true }
const base = {classDate:'2026-12-12',classTime:'10:00',bookingType:'year-1-2',schoolYear:'Year 2',parentName:'Fixture Parent',parentEmail:'fixture@example.invalid',parentPhone:'0400000000', childName:'Fixture Child',childAge:7,emergencyContact:'Fixture Parent',pickupPerson:'Fixture Parent',parentConsent:true,cancellationAgreement:true,privacyConsent:true,photoConsent:false}
for (const [name,extra] of Object.entries({basic:{},advanced:{coursePlan:'advanced',classType:'advanced-2-tier-cake-class'},package:{coursePlan:'basic-advanced-package',advancedClassDate:'2026-12-13',advancedClassTime:'13:00'}})) {
  test(`products only: ${name} class rejects the family code during the campaign before reserving any slot`, async () => {
    const input={...base,...extra,requestId:randomUUID()};const regular=buildClassReservation(input,opts)
    assert.equal(regular.discountPercent,name==='package'?5:0)
    let writes=0
    const db={getDocument:async()=>{throw new AppwriteException('Not found',404,'document_not_found')},listDocuments:async()=>({documents:[]}),createTransaction:async()=>{writes++;throw Error('unexpected write')}}
    for(const version of [{},{familyPromoVersion:1}]) await assert.rejects(createClass(db,{...input,...version,promoCode:' 1sFaMiLy '},opts),{code:'PROMO_CODE_INVALID'})
    assert.equal(writes,0)
  })
}
