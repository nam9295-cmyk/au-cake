import { useCallback, useEffect, useRef, useState } from 'react'
import type { RenewalSelection } from '../../appwrite-functions/reservation-api/src/au-renewal'
import type { useCart } from '../CartProvider'
import type { CardState } from './types'

import type {CustomerCheckoutDraft,CustomerProfile} from './customer-account-types'
import {MARKET} from './market'
import { renewalSubmissionLines } from './renewal-cart'
import {CART_EVENT_PREFIX,scopedCartSignature,type CartOwner} from './customer-cart-storage'
export type DraftStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export const CUSTOMER_DRAFT_PREFIX='verygood-au-customer-checkout-v1:'
const returnPrefix='verygood-au-customer-return-v1:'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const ttl=30*60*1000,maxBytes=65536
const renewalForm=['name','phone','email','date','time','note','promo','privacy']
const legacyForm=['productId','cacaoPercent','cakeSize','chocolateType','poundAddon','chocolateExtra','brownieCreamOption','cupcakeFinish','chocolateIcingCount','vanillaCreamCount','partyDecorationCount','vanillaCakeSheet','vanillaCakeFlavor','vanillaCakePointColor','individualPackaging','pickupDate','pickupTime','quantity','customerName','customerPhone','customerEmail','requestNote','promoCode','privacy','website']
function safeTree(value:unknown,depth=0):boolean {
  if(depth>12)return false
  if(value===null||typeof value==='boolean')return true
  if(typeof value==='string')return value.length<=maxBytes
  if(typeof value==='number')return Number.isFinite(value)
  if(Array.isArray(value))return value.length<=100&&value.every(v=>safeTree(v,depth+1))
  if(typeof value==='object')return Object.entries(value).every(([k,v])=>!['__proto__','constructor','prototype','customerUserId','token','jwt','secret'].includes(k)&&safeTree(v,depth+1))
  return false
}
function validReturn(v:{version?:unknown;flowId?:unknown;savedAt?:unknown;returnTo?:unknown;cartOnly?:unknown},now:number) {
  return v?.version===1&&typeof v.flowId==='string'&&uuid.test(v.flowId)&&typeof v.savedAt==='number'&&Number.isFinite(v.savedAt)&&now>=v.savedAt&&now-v.savedAt<=ttl&&['/account','/cart','/reserve'].includes(String(v.returnTo))&&(v.cartOnly===undefined||v.cartOnly===true&&v.returnTo==='/cart')
}
function validDraft(d:CustomerCheckoutDraft,now:number) {
  if(!validReturn(d,now)||!['renewal','legacy'].includes(d.kind)||!uuid.test(d.requestId)||!['/cart','/reserve'].includes(d.returnTo)||!d.form||typeof d.form!=='object'||Array.isArray(d.form)||!Array.isArray(d.dirtyFields)||!Array.isArray(d.cartSnapshot)||typeof d.cartSignature!=='string'||!d.checkoutContext||Array.isArray(d.checkoutContext)||typeof d.checkoutContext!=='object'||!safeTree(d))return false
  if(Object.keys(d).some(k=>!['version','kind','cartOwner','flowId','savedAt','returnTo','requestId','form','dirtyFields','checkoutContext','cartSnapshot','cartSignature'].includes(k)))return false
  if(d.cartOwner!==undefined&&d.cartOwner!=='guest'&&!/^user:[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(d.cartOwner))return false
  const allowed=d.kind==='renewal'?renewalForm:legacyForm
  if(Object.entries(d.form).some(([k,v])=>!allowed.includes(k)||!['string','number','boolean'].includes(typeof v))||d.dirtyFields.some(k=>typeof k!=='string'||!allowed.includes(k)))return false
  return Object.keys(d.checkoutContext).every(k=>['initialProductId','initialSelection','initialOrderLines','initialPromoCode','initialRewardPercent','reviewRewardHandoff','cartOrigin'].includes(k))
}
export function saveAccountReturn(storage:DraftStorage,value:{flowId:string;savedAt:number;returnTo:string;cartOnly?:true}):boolean {
  const flow={version:1,flowId:value.flowId,savedAt:value.savedAt,returnTo:value.returnTo,...(value.cartOnly!==undefined?{cartOnly:value.cartOnly}:{})}
  try{if(!validReturn(flow,value.savedAt))return false;storage.setItem(returnPrefix+flow.flowId,JSON.stringify(flow));return true}catch{return false}
}
export function readAccountReturn(storage:DraftStorage,flowId:string,now=Date.now()):{returnTo:string;cartOnly?:true}|null {
  try{if(!uuid.test(flowId))return null;const flow=JSON.parse(storage.getItem(returnPrefix+flowId)||'null');return flow?.flowId===flowId&&validReturn(flow,now)?{returnTo:flow.returnTo,...(flow.cartOnly===true?{cartOnly:true as const}:{})}:null}catch{return null}
}
export function saveCustomerSignInReturn(storage:DraftStorage,value:{flowId:string;savedAt:number;pathname:string;draft?:CustomerCheckoutDraft}):boolean {
 if(value.draft)return saveCheckoutDraft(storage,value.draft).ok
 const cartOnly=['/cart','/cart/','/cart.html'].includes(value.pathname)
 return saveAccountReturn(storage,{flowId:value.flowId,savedAt:value.savedAt,returnTo:cartOnly?'/cart':'/account',...(cartOnly?{cartOnly:true}:{} )})
}
export function saveCheckoutDraft(storage:DraftStorage,draft:CustomerCheckoutDraft):{ok:true}|{ok:false} {
  try {
    const text=JSON.stringify(draft)
    if(new TextEncoder().encode(text).length>maxBytes||!validDraft(JSON.parse(text),draft.savedAt))return {ok:false}
    storage.setItem(CUSTOMER_DRAFT_PREFIX+draft.flowId,text)
    if(!saveAccountReturn(storage,draft))throw Error('storage')
    return {ok:true}
  }catch{return {ok:false}}
}
export type CheckoutResume={status:'missing'|'invalid'|'owner-changed'}|{status:'restored'|'cart-changed';draft:CustomerCheckoutDraft}
export function restoreCheckoutDraft(storage:DraftStorage,{flowId,now,cartSignature,cartOwner}:{flowId:string;now:number;cartSignature:string;cartOwner?:CartOwner}):CheckoutResume {
  try {
    if(!uuid.test(flowId))return {status:'invalid'}
    const text=storage.getItem(CUSTOMER_DRAFT_PREFIX+flowId)
    if(text===null)return {status:'missing'}
    if(new TextEncoder().encode(text).length>maxBytes)return {status:'invalid'}
    const draft=JSON.parse(text)
    if(draft.flowId!==flowId||!validDraft(draft,now))return {status:'invalid'}
    if(cartOwner!==undefined&&draft.cartOwner&&draft.cartOwner!=='guest'&&draft.cartOwner!==cartOwner)return {status:'owner-changed'}
    return {status:draft.cartSignature===cartSignature?'restored':'cart-changed',draft}
  } catch{return {status:'invalid'}}
}
export function clearCheckoutDraft(storage:DraftStorage,flowId:string) {if(!uuid.test(flowId))return;try{storage.removeItem(CUSTOMER_DRAFT_PREFIX+flowId);storage.removeItem(returnPrefix+flowId)}catch{/* No navigation or order write on storage failure. */}}
export function checkoutCallbackTarget(storage:DraftStorage,flowId:string,now=Date.now()):string {
  const flow=readAccountReturn(storage,flowId,now)
  if(!flow||flow.returnTo==='/account')return '/account'
  if(flow.cartOnly)return '/cart'
  // Callback only validates and routes. The authenticated destination checks the
  // actual cart owner before applying fields, and acknowledges after review.
  const result=restoreCheckoutDraft(storage,{flowId,now,cartSignature:''})
  return 'draft'in result&&result.draft.returnTo===flow.returnTo?`${flow.returnTo}?customerResume=${encodeURIComponent(flowId)}`:'/account'
}
export function fillUntouchedContact<T extends {customerName:string;customerPhone:string;customerEmail:string}>(form:T,dirtyFields:readonly string[],profile:CustomerProfile):T {
  const next={...form}
  for(const [field,key] of [['customerName','name'],['customerPhone','phone'],['customerEmail','contactEmail']] as const)if(!dirtyFields.includes(field)&&!form[field])next[field]=profile[key]
  return next
}
export function checkoutCartSignature(kind:'renewal'|'legacy',owner:CartOwner='guest'):string {
  try{return scopedCartSignature(localStorage,kind,owner)}catch{throw Error('AUTH_DRAFT_UNAVAILABLE')}
}
export function readCheckoutResume(kind:'renewal'|'legacy',owner:CartOwner='guest'):CheckoutResume {
  if(typeof window==='undefined'||MARKET!=='AU')return {status:'missing'}
  try {
    const flowId=new URL(window.location.href).searchParams.get('customerResume')
    if(!flowId)return {status:'missing'}
    const result=restoreCheckoutDraft(sessionStorage,{flowId,now:Date.now(),cartSignature:checkoutCartSignature(kind,owner),cartOwner:owner})
    return 'draft'in result&&result.draft.kind!==kind?{status:'invalid'}:result
  }catch{return {status:'invalid'}}
}
export function acknowledgeCheckoutResume(draft:CustomerCheckoutDraft) {
  try{clearCheckoutDraft(sessionStorage,draft.flowId);const url=new URL(window.location.href);if(url.searchParams.get('customerResume')===draft.flowId){url.searchParams.delete('customerResume');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash)}}catch{/* The form is already restored; retry acknowledgement on a later mount. */}
}
export function restoreCheckoutForm<T extends Record<string,string|number|boolean>>(defaults:T,draft?:CustomerCheckoutDraft):T {
  const next={...defaults}
  if(draft)for(const k of Object.keys(defaults))if(typeof draft.form[k]===typeof defaults[k])next[k as keyof T]=draft.form[k] as T[keyof T]
  return next
}

/** Preserve the original submission identity and form before refreshing a changed menu. */
export function saveCheckoutForRefresh(storage:DraftStorage,draft:CustomerCheckoutDraft,href:string):string|null {
  if(!saveCheckoutDraft(storage,draft).ok)return null
  const url=new URL(href)
  url.searchParams.set('customerResume',draft.flowId)
  return url.pathname+url.search+url.hash
}

export function offerCard(market: string, display: unknown, available: boolean, confirmed: boolean) {
  return market === 'AU' && display === 'true' && available === true && confirmed
}

type CardTransport = typeof import('./renewal-client')
type Draft = Awaited<ReturnType<CardTransport['createCardOrder']>> & {
  owner: string
  checkoutGuestToken?: string
  lines: RenewalSelection[]
  cakeLabels?: { en: string[]; ko: string[] }
  displayedCents: number
  approved: boolean
  approval?: string
  cleaned?: boolean
  previousRemovals?: string[]
  pickup?: { date: string, time: string }
}
// Bind consent to the submitted snapshot. Later additions to the live cart
// belong to the next order, never to this payment.
function orderIdentity(draft: Draft) {
  return JSON.stringify([draft.owner, draft.requestId, draft.displayedCents, draft.payableCents, draft.pickup, draft.lines])
}
type Unanswered = { owner: string, unanswered: true }
type Panel = { state: CardState | 'review' | 'checking'; draft?: Draft; unanswered?: boolean }
type Input = Parameters<CardTransport['createCardOrder']>[0] & { orderLines: RenewalSelection[], pickupDate: string, pickupTime: string }
const database = 'verygood-au-card-checkout-v1'

// A tab-only auth return draft cannot restore a closed tab. Keep the limited
// guest grant with this order only, outside URLs, form drafts and cart events.
async function pending(owner: string, write?: Draft | Unanswered | null): Promise<Draft | Unanswered | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('orders')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('orders', write === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('orders')
      const read = write === undefined ? store.get(owner) : undefined
      if (write === null) store.delete(owner)
      else if (write) store.put(write, owner)
      tx.oncomplete = () => resolve(read?.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

// CartProvider appends a durable localStorage event synchronously. Remember
// matching events *before* subtraction so a crash before the IndexedDB ack
// cannot subtract the same quantities again on the next visit.
function removalIds(owner: CartOwner, lines: RenewalSelection[]) {
  const prefix = CART_EVENT_PREFIX + owner + ':'
  const submitted = JSON.stringify(renewalSubmissionLines(lines))
  const ids: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key?.startsWith(prefix)) continue
    const raw = localStorage.getItem(key)
    if (!raw?.includes('renewal-submitted')) continue
    try {
      const entry = JSON.parse(raw)
      if (entry.version === 1 && key === prefix + entry.id && entry.action?.type === 'renewal-submitted' &&
          JSON.stringify(renewalSubmissionLines(entry.action.lines)) === submitted) ids.push(entry.id)
    } catch { /* The cart reader also ignores malformed journal entries. */ }
  }
  return ids
}

function returning() {
  return typeof window !== 'undefined' &&
    ['success', 'cancel'].includes(new URLSearchParams(window.location?.search).get('checkout') ?? '')
}

function clearReturn() {
  if (!returning()) return
  const url = new URL(window.location.href)
  url.searchParams.delete('checkout')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

export function useCardCheckout(cart: ReturnType<typeof useCart>, client: CardTransport, configured: boolean) {
  const { checkoutOwner, isCurrent, removeRenewalSubmitted, ready } = cart
  const owner = checkoutOwner === 'guest' ? 'guest' : 'member:' + checkoutOwner.slice(5)
  const supported = MARKET === 'AU' && configured && 'cardAction' in client && typeof window !== 'undefined' &&
    typeof window.navigator?.locks?.request === 'function' && 'indexedDB' in window
  const [storageReady, setStorageReady] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(() =>
    supported || (MARKET === 'AU' && returning()) ? { state: 'checking' } : null)
  const [working, setWorking] = useState(false)
  const active = useRef(false)
  const locked = useRef(false)
  const grant = useRef<{ key: string; requestId: string; checkoutGuestToken: string } | null>(null)
  const current = useCallback(() => active.current && isCurrent(), [isCurrent])

  // A single owner lock covers read, status, synchronous cart journal append
  // and acknowledgement. Another tab always re-reads after acquiring the lock.
  const run = useCallback(async (command: 'check' | 'continue' | 'dismiss' | 'create' | 'retry' | 'clear-unanswered',
    submission?: { input: Input; displayedCents: number; member: boolean; matchesCart: () => boolean; cakeLabels?: Draft['cakeLabels'] }, expected?: Draft) => {
    if (!current() || locked.current) return
    locked.current = true
    setWorking(true)
    let draft: Draft | undefined
    let creating = false
    try {
      await navigator.locks.request(database + ':' + owner, async () => {
        if (!current()) return
        const savedOrder = await pending(owner)
        if (!current()) return
        setStorageReady(true)
        if (savedOrder && 'unanswered' in savedOrder) {
          if (command === 'clear-unanswered' && savedOrder.owner === owner) {
            await pending(owner, null)
            if (current()) { clearReturn(); setPanel(null) }
          } else setPanel({ state: 'checking', unanswered: true })
          return
        }
        draft = savedOrder
        if (draft && (draft.owner !== owner || !Array.isArray(draft.lines) ||
            (owner === 'guest' && !draft.checkoutGuestToken))) {
          draft = undefined
          setStorageReady(false)
          setPanel({ state: 'checking' })
          return
        }
        const sameOrder = draft && expected && draft.attemptId === expected.attemptId &&
          orderIdentity(draft) === orderIdentity(expected) && draft.approved === expected.approved
        if (draft?.approval && !draft.cleaned && draft.approval !== orderIdentity(draft)) {
          setPanel({ state: 'needs_reconciliation', draft })
          return
        }
        if (command === 'dismiss' && draft && sameOrder && !draft.cleaned) {
          const { status } = await client.cardAction('checkout-status', draft)
          if (!current()) return
          if (['expired', 'partially_refunded', 'refunded'].includes(status)) {
            await pending(owner, null)
            clearReturn()
            if (current()) setPanel(null)
            return
          }
        }
        if (command === 'dismiss' && (!draft || (sameOrder && draft.cleaned))) {
          if (draft) await pending(owner, null)
          clearReturn()
          if (current()) setPanel(null)
          return
        }
        let start = (command === 'continue' || command === 'retry') && sameOrder
        if (!draft && submission) {
          const { input, displayedCents, member } = submission
          let token
          let requestId = input.requestId
          if (!member) {
            if (grant.current?.key !== requestId) grant.current = { key: requestId, ...await client.requestGuestCheckout() }
            if (!current()) return
            token = grant.current.checkoutGuestToken
            requestId = grant.current.requestId
          }
          if (!submission.matchesCart()) return
          // Persist the in-flight write before it leaves the tab. A lost
          // response or a tab close must not permit another create-cake.
          await pending(owner, {owner, unanswered: true})
          if (!current() || !submission.matchesCart()) { await pending(owner, null); return }
          creating = true
          const saved = await client.createCardOrder({ ...input, requestId }, token).catch(async error => {
            if (error instanceof Error && /^(PROMO_CODE_|ALMOND_PRICE_CHANGED|CHRISTMAS_PRICE_CHANGED|PICKUP_|INVALID_(?!STORED)|CONSENT_REQUIRED|PREORDER_NOT_OPEN|SEASONAL_PRODUCT_ENDED|RENEWAL_UNAVAILABLE)/.test(error.message)) {
              await pending(owner, null)
              creating = false
            }
            throw error
          })
          draft = { ...saved, owner, checkoutGuestToken: token, lines: input.orderLines,
            ...(submission.cakeLabels?.en.length ? { cakeLabels: submission.cakeLabels } : {}),
            pickup: { date: input.pickupDate, time: input.pickupTime },
            displayedCents, approved: saved.payableCents === displayedCents }
          if (draft.approved) draft.approval = orderIdentity(draft)
          await pending(owner, draft)
          creating = false
          grant.current = null
          start = draft.approved
        }
        if (!current()) return
        if (!draft) {
          setPanel(returning() ? { state: 'checking' } : null)
          return
        }
        clearReturn()
        if (!draft.approved && !start && submission) { setPanel({ state: 'review', draft }); return }
        if (start && !submission) {
          const { status } = await client.cardAction('checkout-status', draft)
          if (!current()) return
          if (status === 'expired' && command === 'retry') {
            // Only the server can re-reserve the same items, amount and time.
            const next = await client.cardAction('checkout-retry', draft)
            if (next.attemptNumber !== draft.attemptNumber + 1 || !next.attemptId) throw Error('INVALID_CHECKOUT')
            draft = { ...draft, attemptId: next.attemptId, attemptNumber: next.attemptNumber }
            await pending(owner, draft)
            if (!draft.approved) { if (current()) setPanel({state:'review', draft}); return }
          } else if (status !== 'pending' || command === 'retry') {
            start = false
          }
          if (start && !draft.approved) {
            draft.approved = true
            draft.approval = orderIdentity(draft)
            await pending(owner, draft)
          }
        }
        if (!current()) return
        if (start) {
          const next = await client.cardAction('checkout-start', draft)
          if (!current()) return
          if (next.url) {
            setPanel({ state: 'checking', draft })
            window.location.assign(next.url)
            return
          }
        }
        const { status } = await client.cardAction('checkout-status', draft)
        if (!current()) return
        if (status === 'paid' && !draft.cleaned) {
          const ids = removalIds(checkoutOwner, draft.lines)
          if (!draft.previousRemovals) {
            draft.previousRemovals = ids
            await pending(owner, draft)
          }
          if (!current()) return
          const before = draft.previousRemovals
          if (!ids.some(id => !before.includes(id))) {
            const removed: unknown = removeRenewalSubmitted(draft.lines)
            if (removed === false) throw Error('CART_SAVE_FAILED')
          }
          draft.cleaned = true
          draft.lines = []
          delete draft.approval
          await pending(owner, draft)
        }
        if (current()) setPanel({ state: status === 'pending' && !draft.approved ? 'review' : status, draft })
      })
    } catch (error) {
      if (!current()) return
      if (creating) { setPanel({state: 'checking', unanswered: true}); return }
      if (submission && !draft) throw error
      if (!draft && !returning() && command === 'check') {
        setStorageReady(false)
        setPanel(null)
      } else setPanel({ state: 'checking', draft })
    } finally {
      locked.current = false
      if (active.current) setWorking(false)
    }
  }, [checkoutOwner, client, current, owner, removeRenewalSubmitted])

  useEffect(() => {
    active.current = true
    if (!ready || !supported) return () => { active.current = false }
    const check = () => { void run('check') }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) check() }
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) check() })
    window.addEventListener('pageshow', restore)
    window.addEventListener('popstate', check)
    window.addEventListener('focus', check)
    return () => {
      active.current = false
      cancelled = true
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('popstate', check)
      window.removeEventListener('focus', check)
    }
  }, [ready, supported, run])
  return {
    storageReady, panel, working, supported,
    async guardTransfer<T>(write: () => Promise<T>) {
      if (!supported || !storageReady) return write()
      // A card may have appeared in a second tab after this form opened.
      const result = await navigator.locks.request(database + ':' + owner, async () => {
        if (!current() || await pending(owner) || !current()) return
        return write()
      })
      if (!result) await run('check')
      return result
    },
    check: () => run('check'),
    resume: () => run(panel?.state === 'expired' ? 'retry' : 'continue', undefined, panel?.draft),
    dismiss: () => run(panel?.unanswered ? 'clear-unanswered' : 'dismiss', undefined, panel?.draft),
    submit: (input: Input, displayedCents: number, member: boolean, matchesCart: () => boolean = () => true, cakeLabels?: Draft['cakeLabels']) =>
      run('create', { input, displayedCents, member, matchesCart, cakeLabels }),
  }
}
