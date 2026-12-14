import test from 'node:test'
import assert from 'node:assert/strict'
import * as orders from '../src/lib/customer-orders'
import {functions} from '../src/lib/appwrite'
import { readFileSync } from 'node:fs'
import { normalizeRenewalLines, renewalLineSummary } from '../appwrite-functions/reservation-api/src/au-renewal'

test('stored Amande gift boxes retain their label and price on member orders only', () => {
  const quote = JSON.parse(readFileSync('tests/fixtures/au-renewal-amande-quote.json','utf8'))
  const line = quote.lines[0]
  const parse = (entry = line) => orders.parseCustomerOrderDetail({
    id:'previous', reservationNumber:'AU-history', createdAt:'2026-10-15T08:00:00Z',
    pickupDate:'2026-10-18', pickupTime:'11:00', status:'픽업완료', paymentStatus:'입금완료',
    contact:{name:'Test', email:'', phone:''}, requestNote:'', totalPriceCents:quote.totalPriceCents,
    view:{format:'renewal', contractVersion:quote.policyVersion, orderLines:[entry], totalPriceCents:quote.totalPriceCents},
  })
  const detail = parse()
  assert.deepEqual(detail.view.orderLines, quote.lines)
  assert.equal(detail.totalPriceCents, 7400)
  assert.match(renewalLineSummary(line), /Amande Chocolat ×1/)
  assert.match(renewalLineSummary(line, {language:'ko'}), /아망드/)
  assert.throws(() => normalizeRenewalLines([line.selection]), /INVALID_MOCHI_COUNTS/)
  for (const extra of [{banana:0}, {unknown:1}, {amande:-1}, {amande:2}]) {
    const selection = {...line.selection, flavourCounts:{...line.selection.flavourCounts, ...extra}}
    assert.throws(() => parse({...line, selection}), /INVALID_CUSTOMER_RESPONSE/)
  }
  assert.throws(() => parse({...line, productId:'pave-cake'}), /INVALID_CUSTOMER_RESPONSE/)
})
test('orders client calls fixed actions, bounds parameters and never chooses owner/source',async()=>{
  const list=Reflect.get(orders,'getCustomerOrders'),detail=Reflect.get(orders,'getCustomerOrder');assert.equal(typeof list,'function');assert.equal(typeof detail,'function')
  const original=functions.createExecution,calls:unknown[]=[]
  try {
    functions.createExecution=(async args=>{calls.push(JSON.parse(args.body!));return {responseStatusCode:200,responseBody:JSON.stringify({ok:true,result:{orders:[],nextCursor:null}})}}) as never
    assert.deepEqual(await list({cursor:'order-a',userId:'forged'}),{orders:[],nextCursor:null})
    assert.deepEqual(calls,[{action:'customer-orders',data:{cursor:'order-a',limit:25}}])
    await assert.rejects(detail('../private'),/INVALID_CUSTOMER_REQUEST/)
    functions.createExecution=(async()=>({responseStatusCode:401,responseBody:'{"ok":false,"code":"CUSTOMER_UNAUTHORIZED"}'})) as never
    await assert.rejects(list({}),/CUSTOMER_UNAUTHORIZED/)
  }finally{functions.createExecution=original}
})
test('upcoming/past uses Sydney local date, midnight/DST and completed/cancelled state',()=>{
  const classify=Reflect.get(orders,'classifyCustomerOrder');assert.equal(typeof classify,'function')
  const order={pickupDate:'2026-10-04',pickupTime:'09:00',status:'예약확정'}
  assert.equal(classify(order,new Date('2026-10-03T15:30:00Z')),'upcoming')
  assert.equal(classify(order,new Date('2026-10-03T23:00:00Z')),'past')
  assert.equal(classify({...order,status:'취소'},new Date('2026-10-01T00:00:00Z')),'past')
  assert.equal(classify({...order,status:'픽업완료'},new Date('2026-10-01T00:00:00Z')),'past')
  assert.equal(classify({...order,pickupDate:'2026-10-03'},new Date('2026-10-03T14:00:00Z')),'past')
})

test('member order history accepts pouch selections and previously purchased triangle packaging', () => {
  const order = {
    id: 'order-a', reservationNumber: 'AU-1', createdAt: '2026-11-28T00:00:00Z',
    pickupDate: '2026-12-02', pickupTime: '09:00', status: '예약확정', paymentStatus: '입금대기', totalPriceCents: 1200,
    contact: { name: 'Test', email: '', phone: '' }, requestNote: '',
  }
  function parse(almondPackaging: string) {
    return orders.parseCustomerOrderDetail({
      ...order, view: { format: 'renewal', contractVersion: 'au-renewal.2026-11.v3',
        orderLines: [{ selection: { lineId: 'a', offerId: 'almond-chocoball-80g', quantity: 1, almondPackaging } }] },
    })
  }
  for (const packaging of ['pouch', 'triangle-box']) assert.doesNotThrow(() => parse(packaging))
  assert.throws(() => parse('other'), /INVALID_CUSTOMER_RESPONSE/)
})

test('member Mandarin history preserves banana and rejects totals from a seven-flavour layout', () => {
  const q=JSON.parse(readFileSync('tests/fixtures/au-renewal-mandarin-quote.json','utf8'))
  const entry=q.lines[0]
  const parse=(line=entry)=>orders.parseCustomerOrderDetail({
    id:'mandarin',reservationNumber:'AU-history',createdAt:'2026-11-10T08:00:00Z',
    pickupDate:'2026-11-13',pickupTime:'11:00',status:'픽업완료',paymentStatus:'입금완료',
    contact:{name:'Test',email:'',phone:''},requestNote:'',totalPriceCents:q.totalPriceCents,
    view:{format:'renewal',contractVersion:q.policyVersion,orderLines:[line],totalPriceCents:q.totalPriceCents},
  })
  assert.deepEqual(parse().view.orderLines,q.lines)
  assert.equal(parse().totalPriceCents,7000)
  assert.match(renewalLineSummary(entry),/Mandarin ×2 \/ Banana ×1/)
  assert.match(renewalLineSummary(entry,{language:'ko'}),/만다린 ×2 \/ 바나나 ×1/)
  for(const flavourTotals of [[0,0,4,2,0,2,0],[0,0,2,4,0,2]]){
    assert.throws(()=>parse({...entry,flavourTotals}),/INVALID_CUSTOMER_RESPONSE/)
  }
})
