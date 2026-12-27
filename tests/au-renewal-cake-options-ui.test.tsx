import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {AuRenewalShop} from '../src/pages/AuRenewalShop'
import {CartProvider} from '../src/CartProvider'
import {AuLanguageContext} from '../src/lib/au-language'
import {inspectRenewalCart, RENEWAL_CART_KEY, addRenewalLines} from '../src/lib/renewal-cart'
import {readCustomerCart, CART_EVENT_PREFIX} from '../src/lib/customer-cart-storage'
import {renewalSeoPages} from '../appwrite-functions/reservation-api/src/au-renewal-seo'
const milk={lineId:'old',offerId:'pave-cake',size:'8in',quantity:1,chocolateType:'milk'}
const good={lineId:'good',offerId:'brownie-whole',size:'6in',quantity:1}
function storage(values:Record<string,string>={}) {
 const data=new Map(Object.entries(values))
 return {get length(){return data.size}, key:(i:number)=>[...data.keys()][i]??null,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)}}
}
function render(path:string,language:'en'|'ko'='en',lines:unknown[]=[]) {
 const store=storage({[RENEWAL_CART_KEY]:JSON.stringify({version:1,lines})})
 Object.assign(globalThis,{window:{location:new URL(path,'https://example.test'),localStorage:store},localStorage:store})
 return renderToStaticMarkup(<AuLanguageContext.Provider value={{language,setLanguage(){}}}><CartProvider><AuRenewalShop path={path.split('?')[0]}/></CartProvider></AuLanguageContext.Provider>)
}
test('all six Gâteau cupcake schema links restore the selected box, finish and payable total', () => {
 const entry=renewalSeoPages('https://example.test')['/cakes/chocolate-cupcakes']
 const offers=entry.structuredData.find(s=>s['@type']==='Product')!.offers as {url:string;price:string}[]
 assert.deepEqual(offers.map(o=>o.price), ['31.00','36.00','41.00','55.00','64.00','73.00'])
 for(const [i,offer] of offers.entries()) {
  const url=new URL(offer.url)
  const html=render(url.pathname+url.search)
  const selected=html.match(/renewal-cup-pack is-selected">([\s\S]*?)<\/fieldset>/g) ?? []
  assert.equal(selected.length,1,offer.url)
  assert.ok(selected[0].includes((i<3?'6':'12')+' cupcakes per box'),offer.url)
  const active=selected[0].match(/aria-pressed="true"[^>]*>([\s\S]*?)<\/button>/)?.[1]
  assert.ok(active?.includes(['Classic','Fresh Vanilla Cream','Cacao Velvet Cream'][i%3]),offer.url)
  assert.ok(html.includes('<strong><span class="au-mobile-price">AUD '+offer.price+'</span></strong>'),offer.url)
 }
})
test('cupcake links restore quantity and reject foreign or invalid options', () => {
 const base='/cakes/chocolate-cupcakes?'
 assert.match(render(base+'offer=cupcake-dozen&finish=vanilla-fresh-cream&quantity=2'),/au-mobile-price">AUD 128\.00<\/span><\/strong>/)
 assert.match(render(base+'offer=pave-cake&finish=constructor&quantity=-1'),/au-mobile-price">AUD 31\.00<\/span><\/strong>/)
})
test('cupcakes and lemon cake show the same before-discount packaging rule in both languages', () => {
 for(const path of ['/cakes/chocolate-cupcakes','/cakes/lemon-cake']) {
  assert.match(render(path), /cupcakes and lemon cakes total AUD 100 or more before discounts/)
  assert.match(render(path,'ko'), /컵케이크와 레몬케이크의 할인 전 상품 금액 합계가 AUD 100 이상/)
 }
})
for(const language of ['en','ko'] as const) test(`whole cakes start at 6 inches, expose exclusive decorations and correct totals (${language})`,()=>{
 for(const [path,total] of [['/cakes/pave-chocolate-cake','75.00'],['/cakes/brownie-cheesecake','82.00']]) {
  const html=render(path,language)
  assert.ok(html.includes(`AUD ${total}`))
  assert.match(html,language==='en'?/6 inch/:/6인치/)
  assert.ok(html.includes(language==='en'?'Fresh Vanilla Cream Box · 100g':'프레쉬 바닐라 크림 박스 · 100g'))
  assert.doesNotMatch(html, /Mini 4 inch|미니 4인치|10 inch|10인치/)
  assert.doesNotMatch(html, />Milk<|>밀크</)
 }
 const pave=render('/cakes/pave-chocolate-cake?size=6in&finish=fresh-strawberries&quantity=2',language)
 assert.match(pave,/AUD 186\.00/)
 const brownie=render('/cakes/brownie-cheesecake?size=8in&finish=vanilla-fresh-cream-strawberries&quantity=2',language)
 assert.match(brownie,/AUD 314\.00/)
 assert.match(brownie,/\+A\$15/)
 assert.match(brownie,/\+A\$25/)
 assert.doesNotMatch(brownie,/>vanilla-fresh-cream-strawberries</)
})
test('retired Milk keeps other local and account items and requires explicit reselection',()=>{
 const raw=JSON.stringify({version:1,lines:[milk,good]})
 const inspection=inspectRenewalCart(raw)
 assert.deepEqual(inspection.lines.map(l=>l.lineId),['good'])
 assert.equal(inspection.retiredPave.length,1)
 for(const owner of ['guest','user:test'] as const) {
  const store=storage({[owner==='guest'?RENEWAL_CART_KEY:`${RENEWAL_CART_KEY}:${owner}`]:raw})
  assert.equal(readCustomerCart(store,owner).renewalLines.length,1)
  assert.equal(readCustomerCart(store,owner).paveReselectionLines.length,1)
  const eventStore=storage({[`${CART_EVENT_PREFIX}${owner}:old-event`]:JSON.stringify({version:1,id:'old-event',clock:1,action:{type:'renewal-add',lines:[milk,good]}})})
  assert.equal(readCustomerCart(eventStore,owner).renewalLines.length,1)
  assert.equal(readCustomerCart(eventStore,owner).paveReselectionLines.length,1)
 }
 const html=render('/cart','en',[milk,good])
 assert.match(html,/Milk.*no longer|no longer.*Milk/)
 assert.match(html,/Brownie Basque/)
 assert.match(html,/Re-select|Choose again/)
 const detail=render('/cakes/pave-chocolate-cake?size=8in&chocolateType=milk')
 assert.match(detail,/Choose Dark/)
 assert.match(detail,/<button[^>]*disabled[^>]*>Add to bag/)
})
test('different whole cake sizes and finishes remain separate cart lines',()=>{
 const lines=addRenewalLines([],[{...good,lineId:'a',size:'6in',finish:'basic'},{...good,lineId:'b',size:'6in',finish:'vanilla-fresh-cream-strawberries'},{...good,lineId:'c',size:'8in',finish:'vanilla-fresh-cream-strawberries'}])
 assert.equal(lines.length,3)
})
test('cart edit restores the complete active cake selection',()=>{
 const html=render('/cakes/brownie-cheesecake?edit=good','en',[{...good,size:'8in',quantity:2,finish:'vanilla-fresh-cream-strawberries'}])
 assert.match(html,/AUD 314\.00/)
 assert.match(html,/Update bag/)
})
import {ProductDetailRows} from '../src/components/ProductDetailRows'
import {CustomerOrderDetail} from '../src/components/CustomerOrderDetail'
import {priceRenewalOrder} from '../appwrite-functions/reservation-api/src/au-renewal.js'
test('lookup displays v3 topping names and historical Milk; account reorder asks to reselect Milk',()=>{
 const newLine=priceRenewalOrder([{...good,size:'4in',finish:'vanilla-fresh-cream-strawberries'}],{contractVersion:'au-renewal.2026-11.v3'}).lines[0]
 const oldLine=priceRenewalOrder([milk],{contractVersion:'au-renewal.2026-10.v2'}).lines[0]
 for(const [line,expected] of [[newLine,/Fresh Vanilla Cream \+ Fresh Strawberries/],[oldLine,/Milk/]] as const) {
  const html=renderToStaticMarkup(<dl><ProductDetailRows reservation={line as never} language="en"/></dl>)
  assert.match(html,expected)
  assert.doesNotMatch(html,/>vanilla-fresh-cream-strawberries</)
 }
 const detail={reservationNumber:'OLD',pickupDate:'2026-11-20',pickupTime:'09:00',status:'예약신청',paymentStatus:'미입금',totalPriceCents:10700,contact:{name:'Test',phone:'0412345678',email:'test@example.test'},requestNote:'',view:{format:'renewal',orderLines:[oldLine]}}
 const html=renderToStaticMarkup(<CustomerOrderDetail detail={detail as never} language="en" onClose={()=>{}}/>)
 assert.match(html,/Milk chocolate Pavé is no longer available/)
 assert.match(html,/chocolateType=milk/)
})
import {CustomerAccountContext,disabledCustomerAccount} from '../src/lib/customer-account-context'
import {renewalSelectionHref} from '../src/lib/renewal-cart'
test('account edit waits for restored cart before initializing the cake and attached extras',()=>{
 const store=storage({[`${RENEWAL_CART_KEY}:user:test`]:JSON.stringify({version:1,lines:[{lineId:'cake',offerId:'pave-cake',size:'6in',quantity:1},{lineId:'cream',offerId:'addon-cream',parentLineId:'cake',quantity:2}]})})
 Object.assign(globalThis,{window:{location:new URL('https://example.test/cakes/pave-chocolate-cake?edit=cake&size=6in'),localStorage:store},localStorage:store})
 const renderAccount=(state:unknown)=>renderToStaticMarkup(<CustomerAccountContext.Provider value={{...disabledCustomerAccount,enabled:true,state} as never}><AuLanguageContext.Provider value={{language:'en',setLanguage(){}}}><CartProvider><AuRenewalShop path="/cakes/pave-chocolate-cake"/></CartProvider></AuLanguageContext.Provider></CustomerAccountContext.Provider>)
 const checking=renderAccount({status:'checking'})
 assert.match(checking,/Checking your account/)
 assert.doesNotMatch(checking,/Update bag/)
 const restored=renderAccount({status:'authenticated',identity:{userId:'test',loginEmail:'test@example.test',profile:{version:1,name:'Test',phone:'',contactEmail:'',language:'en'}}})
 assert.match(restored,/AUD 88\.30/)
 assert.match(restored,/Update bag/)
})
test('historical removal, replacement, completion and clear do not resurrect Milk notices',()=>{
 for(const action of [{type:'renewal-remove',id:'old'},{type:'renewal-clear'},{type:'renewal-replace',id:'old',lines:[good]},{type:'renewal-submitted',lines:[milk]}]) {
  const store=storage({[`${CART_EVENT_PREFIX}guest:add`]:JSON.stringify({version:1,id:'add',clock:1,action:{type:'renewal-add',lines:[milk,good]}}),[`${CART_EVENT_PREFIX}guest:later`]:JSON.stringify({version:1,id:'later',clock:2,action})})
  assert.equal(readCustomerCart(store,'guest').paveReselectionLines.length,0,action.type)
 }
})
test('reselection links are provided only for cakes whose complete configuration is restored',()=>{
 const link=renewalSelectionHref({lineId:'cup',offerId:'cupcake-half-dozen',quantity:2,finish:'vanilla-fresh-cream',individualPackaging:true})!
 assert.match(link,/wrap=1/)
 assert.match(render(link),/AUD 78\.00/)
 assert.equal(renewalSelectionHref({lineId:'lemon',offerId:'fresh-lemon-cupcakes-6',quantity:1,chocolateIcingCount:3}),null)
})
import {replaceRenewalLines} from '../src/lib/renewal-cart'
test('successful cake edit persists attached extras and leaves the consumed edit URL',()=>{
 let lines=[{lineId:'cake',offerId:'pave-cake',size:'6in',quantity:1},{lineId:'cream',offerId:'addon-cream',quantity:2,parentLineId:'cake'}],destination=''
 const cart={ready:true,owner:'guest',renewalLines:lines,replaceRenewal(id:string,next:typeof lines){lines=replaceRenewalLines(lines,id,next) as typeof lines;cart.renewalLines=lines;return true}}
 Object.assign(globalThis,{window:{location:{href:'https://example.test/cakes/pave-chocolate-cake?edit=cake&size=6in',search:'?edit=cake&size=6in',replace:(url:string)=>{destination=url}}}})
 const slots:unknown[]=[];let cursor=0
 const dispatcher={useContext(context:unknown){return context===AuLanguageContext?{language:'en',t:(en:string)=>en}:cart},useState(initial:unknown){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],(next:unknown)=>{slots[i]=typeof next==='function'?next(slots[i]):next}]},useEffect(){},useMemo(fn:()=>unknown){return fn()},useRef(initial:unknown){return {current:initial}}}
 const internals=(React as unknown as {__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE:{H:unknown}}).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,previous=internals.H
 let tree:React.ReactElement
 try {
  internals.H=dispatcher;cursor=0
  tree=AuRenewalShop({path:'/cakes/pave-chocolate-cake'})
  while(typeof tree.type==='function')tree=(tree.type as (props:unknown)=>React.ReactElement)(tree.props)
 }finally{internals.H=previous}
 function find(node:unknown):{props:{onClick:()=>void}}|undefined {
  if(!node||typeof node!=='object')return
  if(Array.isArray(node)){for(const child of node){const hit=find(child);if(hit)return hit};return}
  const element=node as {type:unknown;props:{className?:string;children?:unknown;onClick:()=>void}}
  if(element.type==='button'&&element.props.className==='au-pave-order-button')return element
  return find(element.props?.children)
 }
 find(tree)!.props.onClick()
 assert.equal(destination,'/cart','the next edit must use the persisted cart identity')
 assert.equal(lines.find(line=>line.offerId==='addon-cream')?.quantity,2)
 assert.ok(lines.some(line=>line.offerId==='pave-cake'))
})
test('mini cake galleries use supplied photos and cream selection updates the lead photo',()=>{
 const first=(html:string)=>html.match(/class="au-pave-gallery-main"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/)?.[1];
 assert.equal(first(render('/cakes/brownie-cheesecake?size=4in')),'/products/basque-mini-960.webp');
 assert.equal(first(render('/cakes/brownie-cheesecake?size=4in&finish=vanilla-fresh-cream')),'/products/basque-on-cream-mini-960.webp');
 assert.equal(first(render('/cakes/pave-chocolate-cake?size=4in')),'/products/pave-4inch-960.webp');
 assert.notEqual(first(render('/cakes/brownie-cheesecake?size=6in')),'/products/basque-mini-960.webp');
 assert.notEqual(first(render('/cakes/pave-chocolate-cake?size=6in')),'/products/pave-4inch-960.webp');
});
test('strawberry options lead with the matching photos at every cake size',()=>{
 const first=(html:string)=>html.match(/class="au-pave-gallery-main"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/)?.[1];
 for(const size of ['4in','6in','8in','10in']) {
  assert.equal(first(render(`/cakes/pave-chocolate-cake?size=${size}&finish=fresh-strawberries`)),'/products/pave-strawberry-960.webp');
  const html=render(`/cakes/brownie-cheesecake?size=${size}&finish=vanilla-fresh-cream-strawberries`);
  assert.equal(first(html),'/products/basque-cream-strawberry-960.webp');
  assert.doesNotMatch(html,/basque-strawberry-|tree decoration/);
 }
});

const savedMini={lineId:'previous',offerId:'pave-cake',size:'4in',finish:'fresh-strawberries',chocolateType:'dark',quantity:2}
const attached={lineId:'attached',offerId:'addon-pave',parentLineId:'previous',quantity:1}
const current=[{lineId:'round',offerId:'pave-cake',size:'6in',quantity:1},{lineId:'sticks',offerId:'smore-6',quantity:1}]
for (const language of ['en','ko'] as const) {
 test(`saved cakes are separate from totals and gate both bag and checkout (${language})`,()=>{
  for(const path of ['/cart','/reserve']){
   const html=render(path,language,[savedMini,attached,...current])
   assert.match(html,/A\$100\.00/)
   assert.match(html,language==='en'?/Needs your attention/:/다시 선택할 상품/)
   assert.match(html,language==='en'?/Choose a size/:/사이즈 다시 선택/)
   assert.match(html,language==='en'?/Mini 4 inch/:/미니 4인치/)
   assert.match(html,language==='en'?/Fresh Strawberries/:/딸기/)
   assert.match(html,language==='en'?/Pavé Chocolate · 100g/:/파베 초콜릿 · 100g/)
   assert.match(html,/edit=previous/)
   assert.doesNotMatch(html,/chocolateType=dark|<form|href="\/reserve"/)
  }
  const solo=render('/cart',language,[{lineId:'oldbox',offerId:'brownie-cupcakes-12',quantity:1,individualPackaging:true,finish:'vanilla-fresh-cream'}])
  assert.match(solo,language==='en'?/discontinued/:/판매가 종료/)
  assert.match(solo,language==='en'?/Individual packaging/:/개별 포장/)
  assert.match(solo,/form=whole/)
  assert.match(solo,/form=loaf/)
  assert.doesNotMatch(solo,/Your bag is empty|장바구니가 비어|<form/)
 })
}
test('a saved retired size needs an explicit choice and restores the original finish, quantity and extra',()=>{
 const href=renewalSelectionHref(savedMini,savedMini.lineId)!
 assert.match(href,/size=4in/)
 assert.doesNotMatch(href,/chocolateType=dark/)
 const html=render(href.replace('size=4in','size=8in').replace('quantity=2','quantity=1'),'en',[savedMini,attached,...current])
 assert.match(html,/Choose a new size/)
 assert.match(html,/<button[^>]*disabled[^>]*>Update bag/)
 assert.match(html,/fresh-strawberries|Fresh Strawberries/)
 assert.match(html,/data-extra="addon-pave"/)
 assert.match(html,/Cancel/)
})

for (const language of ['en','ko'] as const) {
 test(`both cake families link directly to each current style (${language})`,()=>{
  const menu=render('/cakes',language)
  assert.equal(menu.match(/data-au-product=/g)?.length,2)
  for(const path of ['pave-chocolate-cake','signature-gateau-au-chocolat','chocolate-cupcakes','brownie-cheesecake?form=whole','brownie-cheesecake?form=loaf'])
   assert.ok(menu.includes('href="/cakes/'+path))
  for(const price of [75,45,31,82,58])assert.ok(menu.includes('A$'+price))
  assert.doesNotMatch(menu,/brownie-cupcakes/)
 })
 test(`round finishes stay independent of strawberries at either size (${language})`,()=>{
  for (const [finish,photo] of [['chocolate-buttercream','gateau-buttercream'],['chocolate-whipped-cream','gateau-whipped-cream']])
   for (const [size,price] of [['6in',93],['8in',137]]) {
    const html=render(`/cakes/pave-chocolate-cake?size=${size}&finish=${finish}-strawberries`,language)
    assert.ok(html.includes('AUD '+price+'.00'))
    assert.ok(html.includes(photo+'-strawberry-960.webp'))
    assert.ok(html.includes(language==='en'?'Reference image':'참고 이미지'))
    assert.match(html,/type="checkbox"[^>]*checked/)
    assert.doesNotMatch(html,/PAVÉ GANACHE INSIDE|Smooth pavé ganache between|tree decoration|>Milk<|>Dark<|>Included</)
   }
  for(const [finish,price] of [['basic',82],['vanilla-fresh-cream',92],['vanilla-fresh-cream-strawberries',107]]) {
   const html=render('/cakes/brownie-cheesecake?finish='+finish,language)
   assert.ok(html.includes('AUD '+price+'.00'))
   assert.equal(html.includes('type="checkbox"'),finish!=='basic')
  }
 })
 test(`saved gâteau finishes restore their matching cream photo and recipe (${language})`,()=>{
  const ko=language==='ko'
  for(const [finish,file,label,height,ingredient] of [
   ['chocolate-buttercream','gateau-buttercream','Cacao Velvet Cream',720,ko?/커버춰 초콜릿/:/couverture chocolate/i],
   ['chocolate-whipped-cream','gateau-whipped-cream','Fresh Vanilla Cream',900,ko?/바닐라빈/:/real vanilla bean/i],
  ] as const) {
   for(const berries of [false,true]) {
    const html=render('/cakes/pave-chocolate-cake?offer=pave-cake&size=6in&finish='+finish+(berries?'-strawberries':''),language)
    const lead=html.match(/class="au-pave-gallery-main"[^>]*>[\s\S]*?(<img[^>]*>)/)?.[1] ?? ''
    assert.ok(lead.includes(`src="/products/${file}${berries?'-strawberry':''}-960.webp"`))
    assert.ok(lead.includes(`alt="${label} ${berries?'with fresh strawberries':'finish'}"`))
    assert.ok(lead.includes('width="960"') && lead.includes(`height="${height}"`))
    assert.match(html.split('class="au-pave-hook"')[1]?.split('</section>')[0] ?? '',ingredient)
   }
  }
 })
 test(`loaf chocolate choices and mixed box URLs (${language})`,()=>{
  const loaf=render('/cakes/signature-gateau-au-chocolat?finish=extra-chocolate&chocolateType=milk',language)
  assert.match(loaf,language==='en'?/>Milk</:/>밀크</)
  assert.doesNotMatch(loaf,/Choose your size|사이즈 선택/)
  const boxes=render('/cakes/chocolate-cupcakes?box=6:chocolate-buttercream:1:0&box=12:vanilla-fresh-cream:1:0',language)
  assert.ok(boxes.includes(language==='en'?'Fresh Vanilla Cream':'프레쉬 바닐라 크림'))
  assert.ok(boxes.includes(language==='en'?'Cacao Velvet Cream':'카카오 벨벳크림'))
  assert.match(boxes,/AUD 105\.00/)
  assert.doesNotMatch(boxes,/>Milk<|>밀크</)
 })
}
