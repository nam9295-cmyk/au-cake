import test from 'node:test'
import { priceRenewalOrder } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import assert from 'node:assert/strict'
import {inspectRenewalCart,replaceRenewalLines,splitMochiSingles,subtractRenewalSubmission,addRenewalLines,removeRenewalLine,parseRenewalCart} from '../src/lib/renewal-cart.js'
test('cart normalizes selection identity, preserves different modes and removes attached addons',()=>{
 const a={lineId:'a',offerId:'pave-cake',size:'6in',quantity:1}
 let lines=addRenewalLines([], [a])
 lines=addRenewalLines(lines,[{...a,lineId:'b'}])
 assert.equal(lines.length,1);assert.equal(lines[0].quantity,2)
 lines=addRenewalLines(lines,[{lineId:'c',offerId:'addon-cream',quantity:2,parentLineId:'a'}])
 assert.equal(removeRenewalLine(lines,'a').length,0)
 assert.deepEqual(parseRenewalCart(JSON.stringify({version:1,lines})),lines)
 assert.equal(parseRenewalCart('{broken').length,0)
})

test('completion subtracts only submitted quantities and leaves selections added meanwhile',()=>{
 const a={lineId:'a',offerId:'pave-cake',size:'6in',quantity:2}
 assert.deepEqual(subtractRenewalSubmission([a,{lineId:'b',offerId:'smore-6',quantity:1}],[{...a,quantity:1}]).map(l=>[l.lineId,l.quantity]),[['a',1],['b',1]])
})

test('retired mochi selections are excluded without deleting other cart products',()=>{
 const cake={lineId:'cake',offerId:'pave-cake',size:'6in',quantity:1}
 const old={lineId:'old',offerId:'mochi',mode:'signature',counts:[1,1,1,1],quantity:1}
 const raw=JSON.stringify({version:1,lines:[cake,old]})
 assert.deepEqual(parseRenewalCart(raw).map(l=>l.offerId),['pave-cake'])
})
test('identical gift boxes merge, different configurations and singles stay independent',()=>{
 const counts={strawberry:1,green_grape:1,mango:0,yakgwa:0,banana:1,butter_redbean:0,nama_chocolate:1}
 const a={lineId:'a',offerId:'mochi',mode:'gift-four',flavourCounts:counts,quantity:2}
 let lines=addRenewalLines([],[a,{...a,lineId:'b',flavourCounts:{...counts,strawberry:0,green_grape:0,banana:0,nama_chocolate:0,mango:2,butter_redbean:2},quantity:1}])
 lines=addRenewalLines(lines,[{...a,lineId:'c',quantity:1}])
 assert.equal(lines.length,2);assert.equal(lines[0].quantity,3)
 lines=addRenewalLines(lines,[{...a,lineId:'s1',mode:'singles',quantity:1},{...a,lineId:'s2',mode:'singles',quantity:1}])
 assert.equal(lines.length,4);assert.deepEqual(lines.slice(2).map(l=>l.quantity),[1,1])
})


test('explicit box allocation removes exactly the selected singles and their packaging charge',()=>{
 const counts={strawberry:1,green_grape:1,mango:1,yakgwa:0,banana:1,butter_redbean:0,nama_chocolate:1}
 const source={lineId:'s',offerId:'mochi',mode:'singles',flavourCounts:counts,quantity:1,individualPackaging:true}
 const before=JSON.stringify(source)
 const {box,remaining}=splitMochiSingles(source,{...counts,nama_chocolate:0},'box')
 assert.equal(JSON.stringify(source),before)
 assert.equal(box.individualPackaging,false);assert.equal(box.quantity,1)
 assert.deepEqual(remaining?.flavourCounts,{strawberry:0,green_grape:0,mango:0,yakgwa:0,banana:0,butter_redbean:0,nama_chocolate:1})
 assert.equal(remaining?.individualPackaging,true)
 assert.throws(()=>splitMochiSingles(source,{...counts,strawberry:4,green_grape:0,mango:0,yakgwa:0,banana:0,nama_chocolate:0},'box'))
 assert.throws(()=>splitMochiSingles(source,{...counts,nama_chocolate:0},'s'))
 const inspection=inspectRenewalCart(JSON.stringify({version:1,lines:[{lineId:'old',offerId:'mochi',mode:'quantity',counts:[2,1,1,1],quantity:1}]}))
 assert.equal(inspection.lines.length,0);assert.equal(inspection.retiredMochi.length,1)
})

test('deployed almond cart requires reselection while cake survives',()=>{
 const old={lineId:'old',offerId:'mochi',mode:'singles',quantity:1,flavourCounts:{strawberry:0,green_grape:0,mandarin:0,amande:1,butter_redbean:0,nama_chocolate:0}}
 const result=inspectRenewalCart(JSON.stringify({version:1,lines:[old,{lineId:'cake',offerId:'pave-cake',size:'6in',quantity:1}]}))
 assert.equal(result.retiredMochi.length,1);assert.equal(result.lines[0].offerId,'pave-cake')
})

const available = [
  { lineId: 'valid', offerId: 'pave-cake', size: '6in', quantity: 1 },
  { lineId: 'sticks', offerId: 'smore-6', quantity: 1 },
]
const inspect = (lines: unknown[]) => inspectRenewalCart(JSON.stringify({ version: 1, lines }))
for (const [offerId, size, finish] of [
  ['pave-cake', '4in', 'fresh-strawberries'],
  ['brownie-whole', '10in', 'vanilla-fresh-cream-strawberries'],
  ['pave-cake', '10in', 'basic'],
  ['brownie-whole', '4in', 'basic'],
  ['brownie-cupcakes-6', undefined, 'vanilla-fresh-cream'],
  ['brownie-cupcakes-12', undefined, 'basic'],
] as const) {
  test(`retired ${offerId} ${size ?? 'box'} preserves the other A$100 and isolates only its own extras`, () => {
    const old = { lineId: 'old', offerId, ...(size ? { size } : { individualPackaging: true }), finish, quantity: 2 }
    const extras = size ? [{ lineId: 'extra', offerId: 'addon-pave', parentLineId: 'old', quantity: 2 }] : []
    const { lines, retiredCakes, retiredPave } = inspect([old, ...extras, ...available])
    assert.deepEqual(lines.map(l => l.lineId), ['valid', 'sticks'])
    assert.equal(priceRenewalOrder(lines).totalPriceCents, 10000)
    assert.deepEqual(retiredCakes, [old, ...extras])
    assert.deepEqual(retiredPave, [])
    const other = { lineId: 'other', parentLineId: 'valid', offerId: 'addon-cream', quantity: 1 }
    const mixed = inspect([...extras, { ...available[0], chocolateType: 'dark' }, other, old, available[1]])
    assert.deepEqual(mixed.lines.map(l => l.lineId), ['valid', 'other', 'sticks'])
    assert.equal(mixed.lines[0].chocolateType, undefined)
    assert.equal(priceRenewalOrder(mixed.lines).totalPriceCents, 10665)
  })
}

test('retired sizes take precedence over Milk and do not absorb mochi, almonds or invalid live lines', () => {
  const milk = { ...available[0], lineId: 'milk', chocolateType: 'milk' }
  const mini = { ...milk, lineId: 'mini', size: '4in' }
  const mochi = { lineId: 'mochi', offerId: 'mochi', mode: 'quantity', quantity: 1 }
  const almond = { lineId: 'triangle', offerId: 'almond-chocoball-80g', almondPackaging: 'triangle-box', quantity: 1 }
  const mixed = inspect([milk, mini, mochi, almond, ...available])
  assert.deepEqual(mixed.retiredPave, [milk])
  assert.deepEqual(mixed.retiredMochi, [mochi])
  assert.deepEqual(mixed.retiredAlmond, [almond])
  assert.deepEqual(mixed.retiredCakes, [mini])
  assert.equal(priceRenewalOrder(mixed.lines).totalPriceCents, 10000)
  for (const invalid of [{ ...available[0], size: '5in' }, { ...available[0], quantity: -2 },
    { ...available[0], finish: 'unknown' }, { ...available[1], parentLineId: 'mini' }]) {
    assert.deepEqual(inspect([mini, invalid]).lines, [])
  }
})

test('same-price cream finishes stay separate through edits and retain their own discounted extras',()=>{
 const left={lineId:'left',offerId:'pave-cake',size:'6in',quantity:1,finish:'chocolate-buttercream'}
 const right={...left,lineId:'right',finish:'chocolate-whipped-cream'}
 const lines=addRenewalLines([],[left,right])
 assert.equal(lines.length,2)
 assert.equal(priceRenewalOrder(lines).totalPriceCents,15000)
 const extra={lineId:'linked-pave',offerId:'addon-pave',quantity:1,parentLineId:'right'}
 const linked=addRenewalLines(lines,[extra])
 const changed=replaceRenewalLines(linked,'left',[{...left,size:'8in',lineId:'replaced'}])
 const quote=priceRenewalOrder(changed)
 assert.equal(quote.lines.find(l=>l.selection.lineId==='right')?.selection.finish,right.finish)
 const child=quote.lines.find(l=>l.productId==='addon-pave')!
 assert.equal(child.selection.parentLineId,'right')
 assert.equal(child.totalPriceCents,1140)
 assert.equal(child.discountPercent,5)
})
