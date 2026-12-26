import test from 'node:test'
import { CART_EVENT_PREFIX, createCustomerCartStore, readCustomerCart, scopedCartSignature } from '../src/lib/customer-cart-storage'
import { RENEWAL_CART_KEY } from '../src/lib/renewal-cart'
import { priceRenewalOrder } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { currentBagSignature } from '../src/features/au-checkout/renewal-draft'
import assert from 'node:assert/strict'
import {saveCheckoutForRefresh,restoreCheckoutDraft} from '../src/lib/customer-checkout-draft'
test('menu upgrade refresh retains contact, options, coupon and original requestId for safe retry',()=>{
 const data=new Map<string,string>();const storage={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)},removeItem:(k:string)=>{data.delete(k)}}
 const draft={version:1 as const,kind:'renewal' as const,cartOwner:'guest' as const,flowId:'11111111-1111-4111-8111-111111111111',savedAt:Date.now(),returnTo:'/cart' as const,requestId:'22222222-2222-4222-8222-222222222222',form:{name:'Original Customer',phone:'0412345678',email:'test@example.test',date:'2026-11-20',time:'09:00',note:'Keep this',promo:'VALIDCOUPON',privacy:true},dirtyFields:['name'],checkoutContext:{},cartSnapshot:[{lineId:'cake',offerId:'pave-cake',size:'6in',finish:'fresh-strawberries',quantity:2}],cartSignature:'same-cart'}
 assert.equal(saveCheckoutForRefresh(storage,draft,'https://example.test/cart?test=1'),'/cart?test=1&customerResume=11111111-1111-4111-8111-111111111111')
 const restored=restoreCheckoutDraft(storage,{flowId:draft.flowId,now:draft.savedAt,cartSignature:'same-cart',cartOwner:'guest'})
 assert.equal(restored.status,'restored')
 assert.ok('draft' in restored)
 assert.deepEqual(restored.draft,draft)
 assert.equal(saveCheckoutForRefresh({...storage,setItem(){throw Error('full')}},draft,'https://example.test/cart'),null)
})

const mini = { lineId:'mini', offerId:'pave-cake', size:'4in', finish:'fresh-strawberries', quantity:1, chocolateType:'dark' }
const extra = { lineId:'extra', offerId:'addon-pave', parentLineId:'mini', quantity:1 }
const valid = { lineId:'valid', offerId:'pave-cake', size:'6in', quantity:1, chocolateType:'dark' }
const sticks = { lineId:'sticks', offerId:'smore-6', quantity:1 }
const retired = [mini, extra]
const mixed = [...retired, valid, sticks]
function setup(lines: unknown[] = []) {
  const data = new Map([[RENEWAL_CART_KEY, JSON.stringify({ version: 1, lines })]])
  const storage = { get length() { return data.size }, key: (i:number) => [...data.keys()][i] ?? null,
    getItem: (k:string) => data.get(k) ?? null, setItem: (k:string,v:string) => { data.set(k,v) } }
  const event = (clock:number, action: unknown, owner='guest') => {
    const id = 'saved-' + clock
    storage.setItem(CART_EVENT_PREFIX + owner + ':' + id, JSON.stringify({ version:1, id, clock, action }))
  }
  return { storage, event }
}
const guest = (storage:ReturnType<typeof setup>['storage']) => createCustomerCartStore({storage,owner:'guest',authFence:false})

test('an old mixed event, later extra, second tab and reload keep only A$100 active until explicit replacement', () => {
  const { storage, event } = setup()
  const tab = guest(storage)
  event(1, { type:'renewal-add', lines:[mini,valid,sticks] })
  event(2, { type:'renewal-add', lines:[extra] })
  tab.refresh()
  const snapshot = tab.getSnapshot()
  assert.equal(priceRenewalOrder(snapshot.renewalLines).totalPriceCents, 10000)
  assert.deepEqual(snapshot.cakeReselectionLines, retired)
  const other = guest(storage)
  assert.throws(() => other.mutate(other.ticket(), {type:'renewal-add', lines:[mini]}))
  assert.throws(() => other.mutate(other.ticket(), {type:'renewal-replace', id:'mini', lines:[mini]}))
  assert.deepEqual(guest(storage).getSnapshot().cakeReselectionLines, retired)
  const replacement = {lineId:'new', offerId:'pave-cake', size:'8in', finish:mini.finish, quantity:1}
  assert.ok(other.mutate(other.ticket(), {type:'renewal-replace', id:'mini', lines:[replacement,{...extra,parentLineId:'new'}]}))
  tab.refresh()
  for (const restored of [tab, other, guest(storage)]) {
    const { renewalLines, cakeReselectionLines } = restored.getSnapshot()
    assert.deepEqual(cakeReselectionLines, [])
    assert.equal(renewalLines.find(line => line.offerId === 'addon-pave')?.parentLineId, 'new')
    assert.equal(priceRenewalOrder(renewalLines).totalPriceCents, 24840)
  }
})

test('guest import preserves disjoint IDs, owner isolation, parent references and consumed imports', () => {
  const { storage } = setup(mixed)
  const member = createCustomerCartStore({storage,owner:'user:A',authFence:false})
  const ticket = member.ticket()
  member.mutate(ticket,{type:'renewal-add',lines:[{...sticks,lineId:'mini',offerId:'smore-12'}]})
  assert.ok(member.getSnapshot().canImportGuest)
  member.mutate(ticket,{type:'import-guest'})
  member.mutate(ticket,{type:'import-guest'})
  const imported = member.getSnapshot()
  assert.equal(priceRenewalOrder(imported.renewalLines).totalPriceCents,14500)
  const [old, child] = imported.cakeReselectionLines
  assert.notEqual(old.lineId,'mini')
  assert.equal(child.parentLineId,old.lineId)
  assert.equal(imported.cakeReselectionLines.length,2)
  member.selectOwner('user:B',false)
  assert.equal(member.getSnapshot().cakeReselectionLines.length,0)
  assert.equal(member.mutate(ticket,{type:'renewal-clear'}),false)
  member.selectOwner('user:A',false)
  member.mutate(member.ticket(),{type:'renewal-remove',id:old.lineId})
  assert.deepEqual(readCustomerCart(storage,'user:A').cakeReselectionLines,[])
  assert.equal(member.getSnapshot().guestAlreadyImported,true)
  assert.deepEqual(readCustomerCart(storage,'guest').cakeReselectionLines,retired)
})

test('past removals, replacements, submissions and clears consume exactly their own saved lines', () => {
  for (const action of [
    { type:'renewal-remove', id:'mini' }, { type:'renewal-clear' },
    { type:'renewal-replace', id:'mini', lines:[{...sticks,lineId:'second'}] },
    { type:'renewal-submitted', lines:retired },
  ]) {
    const {storage,event} = setup()
    event(1,{type:'renewal-add',lines:mixed})
    event(2, action)
    const result = readCustomerCart(storage,'guest')
    assert.deepEqual(result.cakeReselectionLines,[],action.type)
    assert.equal(result.renewalLines.length,action.type==='renewal-clear'?0:2,action.type)
  }
  const {storage} = setup(mixed)
  const store = guest(storage)
  store.mutate(store.ticket(),{type:'renewal-submitted',lines:store.getSnapshot().renewalLines})
  assert.deepEqual(readCustomerCart(storage,'guest').cakeReselectionLines,retired)
  assert.deepEqual(readCustomerCart(storage,'guest').renewalLines,[])
  store.mutate(store.ticket(),{type:'renewal-submitted',lines:retired})
  assert.deepEqual(readCustomerCart(storage,'guest').cakeReselectionLines,[])
})

test('a new retired-only event invalidates a stale submission even before the storage event fires', () => {
  const {storage,event} = setup([sticks])
  const before = readCustomerCart(storage, 'guest').renewalLines
  const original = scopedCartSignature(storage, 'renewal', 'guest')
  const previous = globalThis.localStorage
  Object.assign(globalThis, { localStorage: storage })
  try {
    event(1, { type:'renewal-add', lines:retired })
    assert.notEqual(scopedCartSignature(storage, 'renewal', 'guest'), original)
    assert.throws(() => currentBagSignature('guest', before))
  } finally { Object.assign(globalThis, {localStorage:previous}) }
})

test('a guest import recorded before v4 remains consumed after removing the retired group', () => {
  const {storage,event} = setup(mixed)
  const legacy = JSON.stringify({version:1,lines:[]})
  const importAction = {type:'import-guest',legacy,renewal:mixed,signature:JSON.stringify({legacy,renewal:mixed})}
  event(1,importAction,'user:A')
  event(2,{type:'renewal-remove',id:'mini'},'user:A')
  const member = createCustomerCartStore({storage,owner:'user:A',authFence:false})
  assert.equal(member.getSnapshot().guestAlreadyImported,true)
  assert.equal(member.getSnapshot().canImportGuest,false)
  assert.equal(member.getSnapshot().cakeReselectionLines.length,0)
  assert.equal(priceRenewalOrder(member.getSnapshot().renewalLines).totalPriceCents,10000)
})

test('a pre-upgrade submission consumes normalized active and retired lines without losing later products', () => {
  const {storage,event} = setup(mixed)
  event(1,{type:'renewal-add',lines:[{lineId:'later',offerId:'smore-12',quantity:1}]})
  const normalized = priceRenewalOrder(mixed,{contractVersion:'au-renewal.2026-11.v3'}).lines.map(l=>l.selection)
  event(2,{type:'renewal-submitted',lines:normalized})
  const result = readCustomerCart(storage,'guest')
  assert.deepEqual(result.cakeReselectionLines,[])
  assert.deepEqual(result.renewalLines.map(l=>l.lineId),['later'])
})

test('separate retired cupcake events and archived configurations survive quantity edits and removal', () => {
  const {storage,event} = setup(mixed)
  const box = {lineId:'box',offerId:'brownie-cupcakes-6',finish:'vanilla-fresh-cream',quantity:1}
  event(1,{type:'renewal-add',lines:[box,{...box,lineId:'second'}]})
  event(2,{type:'renewal-update',id:'box',quantity:3})
  event(3,{type:'renewal-remove',id:'mini'})
  assert.deepEqual(readCustomerCart(storage,'guest').cakeReselectionLines,[{...box,quantity:3}])
  const restored=guest(storage)
  restored.mutate(restored.ticket(),{type:'renewal-clear'})
  assert.deepEqual(guest(storage).getSnapshot().cakeReselectionLines,[])
})

test('guest cake import keeps separately archived almond boxes independently removable', () => {
  const triangle = {lineId:'triangle',offerId:'almond-chocoball-80g',almondPackaging:'triangle-box',quantity:1}
  const prior = {...triangle,lineId:'prior'}
  const {storage} = setup([...mixed,triangle])
  storage.setItem(RENEWAL_CART_KEY+':user:A',JSON.stringify({version:1,lines:[prior]}))
  const member = createCustomerCartStore({storage,owner:'user:A',authFence:false})
  member.mutate(member.ticket(),{type:'import-guest'})
  member.mutate(member.ticket(),{type:'renewal-remove',id:triangle.lineId})
  const restored = readCustomerCart(storage,'user:A')
  assert.deepEqual(restored.almondReselectionLines,[prior])
  assert.deepEqual(restored.cakeReselectionLines,retired)
  assert.equal(priceRenewalOrder(restored.renewalLines).totalPriceCents,10000)
})

test('guest and customer event histories isolate retired Christmas packs without losing other items', () => {
  const gifts = [1,10,20,30].map(n => ({ lineId:'set-'+n, offerId:'christmas-gift-set-'+n, quantity:2 }))
  for (const owner of ['guest','user:A'] as const) {
    const {storage,event} = setup()
    event(1,{type:'renewal-add',lines:[valid,...gifts,sticks]},owner)
    const cart = createCustomerCartStore({storage,owner,authFence:false})
    assert.deepEqual(cart.getSnapshot().cakeReselectionLines,gifts)
    assert.equal(priceRenewalOrder(cart.getSnapshot().renewalLines).totalPriceCents,10000)
    assert.throws(() => cart.mutate(cart.ticket(), {type:'renewal-add',lines:[gifts[0]]}))
    for (const {lineId} of gifts) cart.mutate(cart.ticket(),{type:'renewal-remove',id:lineId})
    const restored = readCustomerCart(storage,owner)
    assert.deepEqual(restored.cakeReselectionLines,[])
    assert.deepEqual(restored.renewalLines.map(line=>line.lineId),['valid','sticks'])
    assert.equal(priceRenewalOrder(restored.renewalLines).totalPriceCents,10000)
  }
})
