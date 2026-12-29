import test from 'node:test'
import { AppwriteException } from 'node-appwrite'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {renderToStaticMarkup as html} from 'react-dom/server'
import { functions, isAppwriteConfigured } from '../src/lib/appwrite'
import { createRenewalOrder } from '../src/lib/renewal-client'
import { getCakeWireRepository } from '../src/lib/custom-cake-repository'
import { marketConfig } from '../src/lib/market'
import { ClassReservePage } from '../src/pages/ClassReservePage'
import { mount } from './family-client-mount.jsx'
import BagPage from '../src/pages/AuRenewalBag'
import { RENEWAL_CART_KEY } from '../src/lib/renewal-cart'
import { readCustomerCart } from '../src/lib/customer-cart-storage'
import { TransferReceipt } from '../src/features/au-checkout/TransferReceipt'
import { BookingPromoField } from '../src/components/BookingPromoField'
import { CustomerOrderDetail } from '../src/components/CustomerOrderDetail'
import { OrderDetailRows } from '../src/components/ProductDetailRows'
import { CustomCakeLookupResult } from '../src/components/CustomCakeLookupResult'
import { parseCustomCakeLookupResponse, parseCustomCakeCreateResponse } from '../src/lib/custom-cake-client'
import { disabledCustomerAccount, CustomerAccountContext } from '../src/lib/customer-account-context'
import { AuLanguageContext } from '../src/lib/au-language'
import { DEFAULT_SETTINGS } from '../src/lib/constants'
import { buildFamilyCustomData, normalizeFamilyCustomRequest, applyCustomFamilyDiscount } from '../appwrite-functions/reservation-api/src/custom-cake-family.js'
import { reviseCustomCakeV1Quote } from '../appwrite-functions/reservation-api/src/cake-order-pricing.js'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { renewalReservationProjection } from '../appwrite-functions/reservation-api/src/au-renewal-reader.js'
import { CustomCakePage } from '../src/pages/CustomCakePage'
import { CustomCakeCompletePage } from '../src/pages/CustomCakeCompletePage'
import { canonicalRenewalRequest } from 'old-writer:au-renewal-storage.js'
import { normalizeCustomCakeV1Request } from 'old-writer:cake-order-input.js'
import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { RENEWAL_PICKUP_POLICY_VERSION as pickupPolicyVersion } from '../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
const inputCode = '  1sFaMiLy  '
const canonical = '1SFAMILY'
const custom = JSON.parse(readFileSync('tests/fixtures/custom-cake-contract/custom-v1.json','utf8'))
custom.request.pickup.pickupDate = '2027-02-03' // pickup can be after the promotion ends
const cart = { contractVersion:RENEWAL_CONTRACT, requestId:custom.request.requestId, ...custom.request.customer, pickupDate:'2026-12-04',pickupTime:'18:00',orderLines:[{lineId:'cake',offerId:'pave-cake',size:'6in',quantity:1}], requestNote:'',website:'',privacyConsent:true }
const now = new Date('2026-09-27T00:00:00Z')
const props = {navigate(){},onComplete(){},setLanguage(){},cartItemCount:0,language:'en' as const}
function wire(reply) {
  const calls=[]
  functions.createExecution=async ({body})=>{const call=JSON.parse(body);calls.push(call);return reply(call)}
  return calls
}
const makeCustomReceipt = data=>buildFamilyCustomData(normalizeFamilyCustomRequest(data),{now:new Date('2026-12-01T00:00:00Z'),requestNumber:'CUSTOM-TEST'}).creationResponse
const success = result=>({responseStatusCode:200,responseBody:JSON.stringify({ok:true,result})})
const denied = {responseStatusCode:400,responseBody:JSON.stringify({ok:false,code:'PROMO_CODE_INVALID'})}
const configuredAu = marketConfig.market==='AU' && isAppwriteConfigured

test('cart: exact member envelope and guarded family payload fail the old writer; no fallback', {skip:!configuredAu}, async()=>{
  const calls=wire(({action})=> action==='renewal-health'?success({contractVersion:RENEWAL_CONTRACT,pickupPolicyVersion,enabled:true,preordersEnabled:true,weekendApproved:true}):denied)
  await assert.rejects(createRenewalOrder({...cart,promoCode:inputCode},{customerAccount:'link'}), /PROMO_CODE_INVALID/)
  assert.deepEqual(calls.filter(c=>c.action==='create-cake'),[{action:'create-cake',data:{...cart,promoCode:canonical,familyPromoVersion:1},customerAccount:'link'}])
  const oldRequest = { ...cart, contractVersion: 'au-renewal.2026-11.v3', promoCode: '' }
  assert.doesNotThrow(()=>canonicalRenewalRequest(oldRequest))
  assert.throws(()=>canonicalRenewalRequest({...oldRequest, promoCode: canonical, familyPromoVersion: 1}), {code:'INVALID_REQUEST'})
  assert.throws(()=>canonicalRenewalRequest(calls.at(-1).data),{code:'INVALID_REQUEST'})
})
test('custom: preserve customer/pickup/lines; family payload fails old parser; receipt uses saved quote', {skip:!configuredAu}, async()=>{
  let created
  const calls=wire(({data})=>{created=makeCustomReceipt(data);return success(created)})
  const receipt=await (await getCakeWireRepository()).createCustomCakeRequest({...custom.request,promoCode:inputCode})
  assert.deepEqual(calls,[{action:'create-custom-cake-request',data:{...custom.request,promoCode:canonical,familyPromoVersion:1}}])
  assert.doesNotThrow(()=>normalizeCustomCakeV1Request(custom.request))
  assert.throws(()=>normalizeCustomCakeV1Request(calls[0].data),{code:'INVALID_REQUEST'})
  assert.deepEqual(receipt.quote,created.quote)
  const result=html(<CustomCakeCompletePage {...props} createdResult={receipt} onGoToLookup={()=>{}}/>)
  for(const s of ['AUD $16.53','AUD $148.77','To be confirmed']) assert.ok(result.includes(s))
})

test('products only: open class has no promo field; only AU custom exposes its new promo field', t=>{
  t.mock.timers.enable({apis:['Date'],now}) // inspect an open form, do not reopen the archived campaign
  const group=html(<ClassReservePage {...props}/>),cake=html(<CustomCakePage {...props}/>)
  for (const form of [group,cake]) assert.doesNotMatch(form,/1sfamily/i)
  assert.doesNotMatch(group,/name="promoCode"/)
  if (marketConfig.market==='AU') assert.match(cake,/name="promoCode"/)
  else assert.match(cake,/September Pre-order Offer/)
})
test('revised family quote uses saved extras and add-ons; rejects inconsistent cents and stacking', {skip:!configuredAu},()=>{
  const {quote, paidSmoreLines}=makeCustomReceipt({...custom.request,promoCode:canonical,familyPromoVersion:1})
  const revised=applyCustomFamilyDiscount(reviseCustomCakeV1Quote(quote,{quoteVersion:2,designExtraCents:200001,figurineExtraCents:3004,paidSmoreLines}), custom.request.lines)
  const lookup=parseCustomCakeLookupResponse({...custom.lookup,status:'quoted',quote:revised})
  const page=html(<CustomCakeLookupResult result={lookup} language="en"/>)
  for(const text of ['AUD $216.53','AUD $1978.82']) assert.ok(page.includes(text))
  for(const changes of [{familyDiscountCents:1652,knownTotalCents:14878},{cakeDiscountCents:10},{familyDiscountCents:undefined},{manualDiscount:{}}]) {
    assert.throws(()=>parseCustomCakeCreateResponse({...custom.created,quote:{...quote,...changes}}),/INVALID_RESPONSE/)
  }
  assert.deepEqual(parseCustomCakeLookupResponse(custom.finalLookup),custom.finalLookup)
})

const mixedGiftLines = [{lineId:'gift',offerId:'almond-triangle-gift-4x60g',quantity:1},{lineId:'single',offerId:'almond-triangle-60g',quantity:1}]

async function mountFamilyBag(t, lines, pickupDate) {
  const handlers={addEventListener(){},removeEventListener(){},setInterval(){},clearInterval(){},setTimeout(){},clearTimeout(){}}
  t.mock.method(globalThis,'FormData', function(target){return target})
  const previous = {window:globalThis.window,document:globalThis.document,localStorage:globalThis.localStorage}
  const stored = JSON.stringify({version:1,lines})
  const localStorage = {getItem:key=>key===RENEWAL_CART_KEY?stored:null}
  Object.assign(globalThis,{window:{...handlers,location:new URL('https://example.invalid/reserve')},document:handlers,localStorage})
  t.after(()=>Object.assign(globalThis,previous))
  const removeRenewalSubmitted=t.mock.fn()
  const basket={...readCustomerCart(localStorage,'guest'),owner:'guest',checkoutOwner:'guest',ready:true,isCurrent:()=>true,removeRenewalSubmitted}
  const context=ctx=>ctx===CustomerAccountContext?disabledCustomerAccount:ctx===AuLanguageContext?{language:'en'}:basket
  const outer=mount(BagPage,{mode:'checkout',settings:DEFAULT_SETTINGS},context).render()
  const page=mount(outer.type,outer.props,context);await page.flush()
  const view=()=>page.find(n=>n.props?.formRef)
  const bar=view().props.fulfilment.props.children[0]
  bar.props.onChange({mode:'pickup',pickup:{date:pickupDate,time:'10:00'}})
  page.render()
  const fields=new Map(Object.entries({name:'Fixture Buyer',email:'fixture@example.invalid',phone:'0412345678',promo:inputCode,privacy:'on',note:'',payment:'transfer'}))
  const submit=()=>{
    const checkout=view()
    assert.equal(checkout.props.canSubmit,true)
    return checkout.type(checkout.props).props.onSubmit({preventDefault(){},currentTarget:fields})
  }
  return { page, submit, removeRenewalSubmitted }
}

for (const mixedGift of [false, true]) test(mixedGift ? 'bag sends mixed gift reader capability and shows the saved $50.80' : 'bag submission shows only the saved total, discount and undiscounted packaging, also in lookup/account', {skip:!configuredAu},async t=>{
  const at=new Date('2026-12-01T00:00:00Z'); t.mock.timers.enable({apis:['Date'],now:at})
  const lines=mixedGift ? mixedGiftLines : [{lineId:'pack',offerId:'cupcake-half-dozen',quantity:1,individualPackaging:true}]
  let receipt: ReturnType<typeof renewalReservationProjection>
  const calls=wire(({action,data})=>{
    if(action==='renewal-health')return success({contractVersion:RENEWAL_CONTRACT,pickupPolicyVersion,enabled:true,preordersEnabled:true,weekendApproved:true})
    const saved=buildRenewalOrderData(data,{now:at,reservationNumber:'VG-TEST',renewalPolicy:{preordersEnabled:true}})
    receipt=renewalReservationProjection(saved);return success(receipt)
  })
  const { page, submit, removeRenewalSubmitted }=await mountFamilyBag(t,lines,'2026-12-04')
  await submit()
  assert.equal(calls.filter(c=>c.action==='create-cake').length,1)
  if(mixedGift) {
    const { data }=calls.find(c=>c.action==='create-cake');assert.equal(data.almondGiftCouponVersion,1);assert.equal(data.expectedAlmondGiftBoxPriceCents,4000)
    assert.deepEqual([receipt.discountBasisCents,receipt.discountCents,receipt.totalPriceCents],[1200,120,5080])
  }
  const submitted=calls.find(c=>c.action==='create-cake').data.orderLines
  assert.deepEqual(submitted.map(line=>line.lineId),lines.map(line=>line.lineId))
  assert.deepEqual(removeRenewalSubmitted.mock.calls.map(call=>call.arguments),[[submitted]])
  const result=html(page.render());assert.match(result,/Request received/)
  assert.match(result,/Melrose Park, NSW/)
  assert.doesNotMatch(result,/Bundil|Pulse|bSVbF8/i)
  assert.doesNotMatch(result,/Reserve Road/)
  assert.equal(receipt.individualPackagingFeeCents,mixedGift?0:300)
  for(const key of mixedGift?['discountCents','totalPriceCents']:['discountCents','individualPackagingFeeCents','totalPriceCents']) assert.ok(result.includes(`AUD ${(receipt[key]/100).toFixed(2)}`),`receipt missing ${key}`)
  const lookup=html(<dl><OrderDetailRows reservation={receipt} language="en"/></dl>)
  const account=html(<CustomerOrderDetail language="en" onClose={()=>{}} detail={{...receipt,contact:{name:'Fixture',phone:'',email:''},view:{...receipt,format:'renewal'}}}/>)
  for(const page of [lookup,account])assert.match(page,/Discount/i)
})

test('non-ASCII lookalike is not upgraded into a valid family request', {skip:!configuredAu},async()=>{
  const calls=wire(({action}:{action:string})=>action==='renewal-health'?success({contractVersion:RENEWAL_CONTRACT,pickupPolicyVersion,enabled:true,preordersEnabled:true,weekendApproved:true}):denied);await assert.rejects(createRenewalOrder({...cart,promoCode:'1ſfamily'}))
  assert.equal(calls.at(-1).action,'create-cake');assert.notEqual(calls.at(-1).data.promoCode,canonical);assert.ok(!('familyPromoVersion' in calls.at(-1).data))
})

test('pending discount copy is independent of email, account and prior orders', {skip:!configuredAu},()=>{
  for(const language of ['en','ko']) {
    const status=html(<BookingPromoField value={inputCode} onChange={()=>{}} language={language} disabled={false}/>).split('role="status"')[1]
    assert.ok(status);assert.doesNotMatch(status,/email|member|sign in|previous|once|이메일|회원|한 번/i)
  }
})

function orderStore() {
  const rows=new Map(),mutations=[]
  const db={ async getDocument({documentId}){if(!rows.has(documentId))throw new AppwriteException('Absent',404,'document_not_found');return rows.get(documentId)},
    async listDocuments(){return {documents:[]}}, async createDocument({documentId,collectionId,data}){mutations.push(`create:${collectionId}`);assert.equal(collectionId,'orders');assert.ok(!rows.has(documentId));const doc={...data,$id:documentId};rows.set(documentId,doc);return doc},
    async updateDocument({collectionId}){mutations.push(`update:${collectionId}`);throw Error('Unexpected order update')} }
  return { db, rows, mutations }
}

test('checkout blocks resubmission after a lost response and API replay preserves the mixed family receipt across gift sale expiry', {skip:!configuredAu}, async t=>{
  let serviceTime=Date.parse('2026-12-06T12:59:59.999Z')
  t.mock.timers.enable({apis:['Date'],now:serviceTime})
  const { db, rows, mutations }=orderStore()
  const {createReservationHandler}=await import('../appwrite-functions/reservation-api/src/main.js')
  const handler=createReservationHandler({
    env:{MARKET:'AU', APPWRITE_CAKE_RESERVATIONS_TABLE_ID:'orders', REVIEW_COUPON_HMAC_SECRET:Buffer.alloc(32,1).toString('base64url'),
      AU_RENEWAL_WRITES_ENABLED:'true', AU_RENEWAL_PREORDERS_ENABLED:'true'},
    servicesForRequest:()=>({databases:db}), now:()=>new Date(serviceTime),
  })
  const attempts=[]
  t.mock.method(functions,'createExecution',async ({body})=>{
    const request=JSON.parse(body)
    const reply=await handler({req:{bodyJson:request,bodyText:body,headers:{}},
      res:{json:(body,status)=>({body,status})}, log(){}, error(){}})
    if(request.action==='create-cake') {
      attempts.push({data:request.data,...reply})
      if(attempts.length===1 && reply.status===200) throw Error('Lost response after order save')
    }
    return {responseStatusCode:reply.status,responseBody:JSON.stringify(reply.body)}
  })

  const {page,submit,removeRenewalSubmitted}=await mountFamilyBag(t,mixedGiftLines,'2026-12-11')
  await submit()
  const [first]=attempts
  assert.equal(first.status,200,first.body.code)
  assert.equal(first.data.expectedAlmondGiftBoxPriceCents,4000)
  assert.equal(first.data.almondGiftCouponVersion,1)
  const saved=structuredClone(rows.get(first.data.requestId))
  assert.equal(saved.totalPriceCents,5080)
  assert.deepEqual(mutations,['create:orders'])
  const unresolved=html(page.render())
  assert.match(unresolved,/Check your order/)
  assert.doesNotMatch(unresolved,/<form|Send request|Request received/)
  assert.equal(removeRenewalSubmitted.mock.callCount(),0)

  serviceTime+=1
  t.mock.timers.tick(1)
  assert.match(html(page.render()),/Check your order/)
  assert.equal(attempts.length,1)
  // Exercise idempotent replay at the client boundary. An uncertain checkout
  // must keep its bag and cannot offer a second submission.
  const recovered = await createRenewalOrder({...first.data,expectedAlmondGiftBoxPriceCents:5000})
  assert.equal(attempts.length,2)
  const retry=attempts[1]
  assert.equal(retry.data.requestId,first.data.requestId)
  assert.deepEqual(retry.data.orderLines,first.data.orderLines)
  assert.equal(retry.data.expectedAlmondGiftBoxPriceCents,5000)
  assert.deepEqual([...rows.values()],[saved])
  assert.deepEqual(mutations,['create:orders'])
  assert.deepEqual({reader:retry.data.almondGiftCouponVersion,status:retry.status,code:retry.body.code},
    {reader:1,status:200,code:undefined})
  assert.deepEqual(retry.body.result,first.body.result)
  assert.deepEqual(recovered,first.body.result)
  const confirmation=html(<TransferReceipt language="en" settings={DEFAULT_SETTINGS}
    result={{receipt:recovered,today:'2027-01-01',customerName:'Fixture Buyer',cartSaved:false}}/>)
  assert.match(confirmation,/Request received/)
  assert.ok(confirmation.includes(saved.reservationNumber))
  assert.match(confirmation,/AUD 50\.80/)
  assert.equal(removeRenewalSubmitted.mock.callCount(),0)
})

test('same guest email can order twice; request replay gives the original receipt without a usage ledger', {skip:!configuredAu},async()=>{
  const {createCake}=await import('../appwrite-functions/reservation-api/src/main.js')
  const { db, rows, mutations }=orderStore()
  const opts={now:new Date('2026-12-01T00:00:00Z'),runtimeConfig:{market:'AU',cakeDatabaseId:'test',cakeReservationsId:'orders',reviewCouponHmacSecret:Buffer.alloc(32,1)},renewalPolicy:{enabled:true,preordersEnabled:true}}
  wire(async({action,data})=>action==='renewal-health'?success({contractVersion:RENEWAL_CONTRACT,pickupPolicyVersion,enabled:true,preordersEnabled:true,weekendApproved:true}):success(await createCake(db,data,opts)))
  const one={...cart,promoCode:inputCode},two={...one,requestId:crypto.randomUUID()}
  const first=await createRenewalOrder(one),second=await createRenewalOrder(two)
  assert.equal(first.totalPriceCents,6750);assert.equal(second.totalPriceCents,6750)
  opts.now=new Date('2027-02-01T00:00:00Z');assert.deepEqual(await createRenewalOrder(one),first)
  assert.deepEqual(mutations,['create:orders','create:orders']);assert.equal(rows.size,2)
})

test('KR does not send a family write and retains its existing custom request for other inputs', {skip:marketConfig.market!=='KR'},async()=>{
  const calls=wire(()=>success(custom.created)),repo=await getCakeWireRepository()
  await assert.rejects(async()=>repo.createCustomCakeRequest({...custom.request,promoCode:inputCode}),/PROMO_CODE_INVALID/)
  assert.equal(calls.length,0)
  await repo.createCustomCakeRequest(custom.request);assert.deepEqual(calls[0].data,custom.request)
})