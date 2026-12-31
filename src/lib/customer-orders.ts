import {readPickupDirections} from './au-pickup-location'
import {executeReservationApi} from './repository'
import {normalizeRenewalLines, RENEWAL_OFFERS} from '../../appwrite-functions/reservation-api/src/au-renewal'
import type {CustomerAccountHealth,CustomerOrderDetail,CustomerOrdersPage,CustomerOrderSummary,CustomerOrderView} from './customer-account-types'

function invalid():never { throw new Error('INVALID_CUSTOMER_RESPONSE') }
function object(v:unknown):Record<string,unknown> { if(!v || typeof v!=='object'||Array.isArray(v)) invalid(); return v as Record<string,unknown> }
function keys(v:Record<string,unknown>,allowed:readonly string[]) { if(Object.keys(v).some(k=>!allowed.includes(k))) invalid() }
function text(v:unknown):string { if(typeof v!=='string'||v.length>10000) invalid(); return v }
const summaryKeys=['id','reservationNumber','createdAt','pickupDate','pickupTime','status','paymentStatus','totalPriceCents']
function summary(v:unknown):CustomerOrderSummary {
  const r=object(v); keys(r,summaryKeys)
  for(const k of summaryKeys.filter(k=>k!=='totalPriceCents')) text(r[k])
  if(!r.id || !r.reservationNumber || !Number.isFinite(Date.parse(String(r.createdAt))) || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.pickupDate))) invalid()
  if(r.totalPriceCents!==null && (!Number.isSafeInteger(r.totalPriceCents)||Number(r.totalPriceCents)<0)) invalid()
  return r as CustomerOrderSummary
}
export function parseCustomerAccountHealth(v:unknown):CustomerAccountHealth {
  const r=object(v); keys(r,['enabled','ready'])
  if(typeof r.enabled!=='boolean'||typeof r.ready!=='boolean'||(!r.enabled&&r.ready)) invalid()
  return {enabled:r.enabled,ready:r.ready}
}
export function parseCustomerOrdersPage(v:unknown):CustomerOrdersPage {
  const r=object(v); keys(r,['orders','nextCursor'])
  if(!Array.isArray(r.orders)||r.orders.length>25||(r.nextCursor!==null&&(typeof r.nextCursor!=='string'||!r.nextCursor))) invalid()
  return {orders:r.orders.map(summary),nextCursor:r.nextCursor as string|null}
}
const legacyKeys=['format','reservationNumber','productId','cakeSize','chocolateType','poundAddon','cupcakeFinish','chocolateIcingCount','vanillaCreamCount','partyDecorationCount','vanillaCakeSheet','vanillaCakeFlavor','vanillaCakePointColor','individualPackaging','quantity','pickupDate','pickupTime','cacaoPercent','status','paymentStatus','orderLines','orderLineCount','orderItemCount','subtotalCents','discountBasisCents','discountPercent','discountCents','totalPriceCents','individualPackagingPieces','individualPackagingFeeCents','chocolateExtra','brownieCreamOption']
const renewalKeys=['format','contractVersion','productId','quantity','orderLines','subtotalCents','discountCents','discountBasisCents','discountPercent','totalPriceCents','individualPackagingPieces','individualPackagingFeeCents','orderLineCount','orderItemCount']
const lineKeys=['selection','productId','quantity','productName','unitPriceCents','subtotalCents','physicalQuantity','flavourTotals','priceStatus','policyVersion','individualPackaging','individualPackagingPieces','individualPackagingFeeCents','packagingUnitCents','packagingMode','giftBoxCount','discountPercent','discountCents','totalPriceCents','lineId','cakeSize','chocolateType','poundAddon','cacaoPercent','cupcakeFinish','cupcakeFinishCounts','chocolateIcingCount','vanillaCreamCount','partyDecorationCount','vanillaCakeSheet','vanillaCakeFlavor','vanillaCakePointColor','chocolateExtra','brownieCreamOption','chocolateExtraCents','optionLabel','productLabel','unitPrice','totalPrice']
const selectionKeys = ['lineId','offerId','quantity','size','finish','chocolateType','almondPackaging','individualPackaging','mode','flavourCounts','parentLineId']
function isLemonBox(id:unknown) {
  return typeof id==='string' && Object.hasOwn(RENEWAL_OFFERS,id) && RENEWAL_OFFERS[id].family==='lemon'
}
function validateStoredLemonSelection(s:Record<string,unknown>, contractVersion:unknown) {
  if(typeof contractVersion!=='string') invalid()
  // Unlike checkout input, the stored projection already contains every default (including zero).
  // Use the server's option and per-box bounds without repricing or repairing the response.
  try {
    const [canonical] = normalizeRenewalLines([s], { storedOnly:true, contractVersion })
    return Object.keys(s).length===Object.keys(canonical).length && Object.entries(canonical).every(([k,v])=>s[k]===v)
  } catch { return false }
}
function view(v:unknown):CustomerOrderView {
  const r=object(v)
  if(r.format!=='legacy'&&r.format!=='renewal') invalid()
  keys(r,r.format==='renewal'?renewalKeys:legacyKeys)
  if(r.orderLines!==undefined) {
    if(!Array.isArray(r.orderLines)||r.orderLines.length>100) invalid()
    for(const line of r.orderLines) {
      const l=object(line); keys(l,lineKeys)
      if(r.format==='renewal' || l.selection!==undefined) {
        const s=object(l.selection)
        // Renewal stores this per box in the selection, never on the outer line.
        if(r.format==='renewal' && Object.hasOwn(l,'chocolateIcingCount')) invalid()
        if(r.format==='renewal' && (isLemonBox(s.offerId) || isLemonBox(l.productId))) {
          if(s.offerId!==l.productId || !validateStoredLemonSelection(s,r.contractVersion)) invalid()
        } else keys(s,selectionKeys)
        if(s.almondPackaging !== undefined && s.almondPackaging !== "pouch" && s.almondPackaging !== "triangle-box") invalid()
        if(r.format==='renewal' && (s.offerId==='mochi' || l.productId==='mochi')) {
          if(s.offerId!==l.productId || typeof r.contractVersion!=='string') invalid()
          // Validate the original six- or seven-flavour layout without repricing the order.
          try {
            const [stored]=normalizeRenewalLines([s], { storedOnly:true, contractVersion:r.contractVersion })
            const totals=l.flavourTotals
            const counts=Object.values(stored.flavourCounts!)
            if(totals!==undefined && (!Array.isArray(totals) || totals.length!==counts.length ||
              counts.some((n,i)=>totals[i]!==n*stored.quantity))) invalid()
          } catch { invalid() }
        } else if(s.flavourCounts) {
          const counts=object(s.flavourCounts); keys(counts,['strawberry','green_grape','mandarin','banana','butter_redbean','nama_chocolate'])
          if(Object.values(counts).some(n=>!Number.isSafeInteger(n)||Number(n)<0)) invalid()
        }
        for(const [k,value] of Object.entries(s)) if(k!=='flavourCounts'&&((typeof value!=='string'&&typeof value!=='number'&&typeof value!=='boolean')||(typeof value==='number'&&(!Number.isSafeInteger(value)||value<0)))) invalid()
      }
      if(l.flavourTotals!==undefined&&(!Array.isArray(l.flavourTotals)||l.flavourTotals.some(n=>!Number.isSafeInteger(n)||n<0))) invalid()
      for(const [k,value] of Object.entries(l)) if(k!=='selection'&&k!=='flavourTotals'&&((typeof value!=='string'&&typeof value!=='number'&&typeof value!=='boolean')||(typeof value==='number'&&(!Number.isSafeInteger(value)||value<0)))) invalid()
    }
  }
  for(const [k,value] of Object.entries(r)) if(k!=='orderLines'&&value!==null&&typeof value==='object') invalid()
  if(r.format==='renewal'&&(!Array.isArray(r.orderLines)||typeof r.contractVersion!=='string')) invalid()
  return r as CustomerOrderView
}
export function parseCustomerOrderDetail(v:unknown):CustomerOrderDetail {
  const r=object(v); keys(r,[...summaryKeys,'contact','requestNote','view','pickupAddress','pickupMapUrl'])
  const s=summary(Object.fromEntries(summaryKeys.map(k=>[k,r[k]])))
  const c=object(r.contact); keys(c,['name','phone','email'])
  return {...s,...readPickupDirections(r),contact:{name:text(c.name),phone:text(c.phone),email:text(c.email)},requestNote:text(r.requestNote),view:view(r.view)}
}
export async function getCustomerAccountHealth(execute=executeReservationApi):Promise<CustomerAccountHealth> {
  return execute('customer-account-health',undefined,parseCustomerAccountHealth)
}
export async function getCustomerOrders({cursor}:{cursor?:string}={}):Promise<CustomerOrdersPage> {
  if(cursor!==undefined&&!/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(cursor))throw Error('INVALID_CUSTOMER_REQUEST')
  return executeReservationApi('customer-orders',{...(cursor?{cursor}:{}),limit:25},parseCustomerOrdersPage)
}
export async function getCustomerOrder(id:string):Promise<CustomerOrderDetail> {
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id))throw Error('INVALID_CUSTOMER_REQUEST')
  return executeReservationApi('customer-order',{id},parseCustomerOrderDetail)
}
export function classifyCustomerOrder(order:CustomerOrderSummary,now=new Date()):'upcoming'|'past' {
  if(['픽업완료','취소','completed','cancelled'].includes(order.status))return 'past'
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
  const value=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value||''
  const local=`${value('year')}-${value('month')}-${value('day')} ${value('hour')}:${value('minute')}`
  return `${order.pickupDate} ${order.pickupTime}`>local?'upcoming':'past'
}
