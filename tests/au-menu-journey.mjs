// Run through ego-browser nodejs, in a single task with two managed fixture tabs.
// await menuJourney(p, peer, 'http://127.0.0.1:4176', 390, 'en')
import assert from 'node:assert/strict'
import { reset, checkout, contact, submit } from './au-card-journey.mjs'

const directory = '/tmp/au-menu-p25-ego/step2/'
const gateau = '/cakes/pave-chocolate-cake'
const basque = '/cakes/brownie-cheesecake'
const loaf = '/cakes/signature-gateau-au-chocolat'
const cups = '/cakes/chocolate-cupcakes'
const key = 'verygood-au-renewal-cart-v1'
const saved = [
  { lineId:'mini', offerId:'pave-cake', size:'4in', finish:'fresh-strawberries', chocolateType:'dark', quantity:1 },
  { lineId:'extra', parentLineId:'mini', offerId:'addon-pave', quantity:1 },
  { lineId:'large', offerId:'brownie-whole', size:'10in', finish:'vanilla-fresh-cream-strawberries', quantity:1 },
  { lineId:'old-box', offerId:'brownie-cupcakes-6', quantity:1 },
]
const wait = (p, fn, arg) => p.waitForFunction(fn, arg, {timeout:5000})
const snap = p => p.snapshot({scope:'full_page'})
async function tap(p, selector, label) {
  await snap(p)
  // The fixed header can cover the browser's auto-scroll target. Exercise
  // native keyboard activation for option tiles and style links as well.
  if (/^\.au-receipt|^\.au-summary|^\.cake-cancel|^\.au-saved-cake|^#cake-style|^\.au-pave-size-options|^\.cake-finishes|^\.renewal-(option-grid|cup-pack)/.test(selector))
    await p.press(selector,'Enter')
  else await p.click(selector, {label})
}
const price = async (p, amount, selector = '.renewal-total strong') => {
  await wait(p, ({selector, amount}) => {
    const text = document.querySelector(selector)?.textContent ?? ''
    return Number(text.replace(/[^0-9.]/g,'')) === amount
  }, {selector, amount})
}
const size = (p, width, height = width < 600 ? 844 : 900) => p.cdp('Emulation.setDeviceMetricsOverride',
  { width, height, mobile:width < 600, deviceScaleFactor:1 })

function review(p, peer, origin, width, lang) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.ok([360,390,430,768,1440].includes(width) && ['en','ko'].includes(lang))
  const capture = [390,1440].includes(width)
  async function fresh(lines = []) {
    await reset(p,peer,origin)
    await size(p,width)
    await p.evaluate(({lang,key,lines}) => {
      if (document.title !== 'AU mock reset') throw Error('Only the local fixture may be seeded')
      sessionStorage.setItem('fixture-language',lang)
      if (lines.length) localStorage.setItem(key, JSON.stringify({version:1, lines}))
    }, {lang,key,lines})
  }
  async function go(path, selector = 'main') {
    await p.goto(origin + path)
    await p.waitForSelector(selector,{timeout:5000})
  }
  async function inspect(name, target = null, save = true) {
    await snap(p)
    const report = await p.evaluate(async target => {
      await document.fonts.ready
      if (target) document.querySelector(target).scrollIntoView({block:'center',behavior:'instant'})
      else scrollTo({top:0,behavior:'instant'})
      const visible = [...document.images].filter(img => {
        const r = img.getBoundingClientRect()
        return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && !img.closest('details:not([open])')
      })
      await Promise.all(visible.map(img => img.decode().catch(()=>{})))
      const sticky = document.querySelector('.au-pave-sticky-order')?.getBoundingClientRect()
      const chat = document.querySelector('#vg-chat-launcher')?.getBoundingClientRect()
      const last = target && document.querySelector(target).getBoundingClientRect()
      return {
        width:innerWidth, lang:document.documentElement.lang,
        extra:Math.max(0,document.documentElement.scrollWidth-innerWidth-1),
        broken:visible.filter(i=>!i.naturalWidth).map(i=>i.src),
        covered:!!(sticky?.height && ((chat?.height && chat.bottom > sticky.top) ||
          (target === '.au-fold:last-of-type summary' && last.bottom > sticky.top))),
        external:performance.getEntriesByType('resource').some(e=>!e.name.startsWith(location.origin+'/') && !e.name.startsWith('data:')),
        unsafe:/DEMO10|Recipient name|0421 567 776|Delivery/.test(document.querySelector('main')?.innerText || ''),
      }
    },target)
    assert.deepEqual(report,{width,lang,extra:0,broken:[],covered:false,external:false,unsafe:false},name+' '+JSON.stringify(report))
    if (capture && save) await p.screenshot({path:directory+width+'-'+name+'-'+lang+'.png'})
  }
  const purchase = width < 768 ? '.au-pave-sticky-order' : '.au-detail-purchase'
  async function add({edit = false, view = true} = {}) {
    await tap(p,purchase+' button',edit ? 'Updating the saved cake' : 'Adding selection to bag')
    if (!edit) {
      await p.waitForSelector(purchase+' a.au-pave-order-button',{timeout:4000})
      if (!view) return
      await tap(p,purchase+' a.au-pave-order-button','Reviewing the updated bag')
    }
    await p.waitForSelector('.au-bag .au-line',{timeout:5000})
  }
  return { fresh, go, inspect, add }
}

export async function roundJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect,add}=review(p,peer,origin,width,lang)
  await fresh()
  await go('/cakes?lang='+lang,'.au-selection button')
  await inspect('menu')
  await inspect('style-links','.cake-families .cake-styles')
  assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.cake-families article')].map(article=>
    [...article.querySelectorAll('.cake-styles a')].map(a=>a.getAttribute('href')))),[[gateau,loaf,cups],[basque+'?form=whole',basque+'?form=loaf']])
  assert.equal(await p.evaluate(()=>document.querySelectorAll('a a,a button').length),0)
  await inspect('footer','footer')
  assert.equal(await p.evaluate(()=>document.querySelector('footer').innerText.match(/84 144 047 411/g)?.length),1)
  await tap(p,'.cake-families article:first-child > a','Choosing the round gâteau')
  const berry = '.cake-berries input'
  const finish = n=>'.cake-finishes button >> nth='+n
  const large = '.au-pave-size-options button >> nth=1'
  await p.waitForSelector(berry)
  await inspect('gateau')
  const images=['pave-strawberry','gateau-buttercream-strawberry','gateau-whipped-cream-strawberry']
  for (const [i,name] of ['ganache','buttercream','whipped'].entries()) {
    await tap(p,finish(i),'Selecting a gâteau finish')
    await price(p,75)
    assert.equal(await p.evaluate(()=>!!document.querySelector('.cake-reference')),i!==0)
    if (i) await inspect(name)
    await tap(p,berry,'Adding fresh strawberries')
    await price(p,93)
    await inspect(name+'-berries')
    await inspect(name+'-choices','.cake-finishes')
    const photo=await p.evaluate(()=>document.querySelector('.au-pave-gallery-main img').currentSrc)
    assert.ok(photo.includes(images[i]+'-'),photo)
    await p.reload()
    await price(p,93)
    assert.equal(await p.evaluate(()=>document.querySelector('.cake-berries input').checked),true)
    if (i < 2) await tap(p,berry,'Removing the fresh strawberries')
  }
  await tap(p,large,'Choosing eight inch gâteau')
  await price(p,137)
  await tap(p,'.renewal-stepper-field .au-pave-quantity button:last-child >> nth=0','Increasing the cake quantity')
  await price(p,274)
  await inspect('last-option','.au-fold:last-of-type summary')
  await add()
  await price(p,274,'.au-total')
  await tap(p,'.au-line a.au-text','Editing the vanilla gâteau')
  await price(p,274)
  await tap(p,'.renewal-stepper-field .au-pave-quantity button:first-child >> nth=0','Reducing the cake quantity')
  await price(p,137)
  await add({edit:true})
  await price(p,137,'.au-total')
  assert.deepEqual(await p.evaluate(()=>mock.lines.map(l=>[l.size,l.finish,l.quantity,'strawberries' in l])),[['8in','chocolate-whipped-cream-strawberries',1,false]])
  await inspect('edited')
  await go(basque+'?form=whole','.au-pave-size-options')
  await inspect('basque')
  for (const [start,cream,fruit] of [[82,92,107],[117,132,157]]) {
    if (start===117) await tap(p,large,'Choosing eight inch cheesecake')
    await price(p,start)
    await tap(p,finish(1),'Choosing fresh vanilla cream')
    await price(p,cream)
    await tap(p,berry,'Adding berries to cream')
    await price(p,fruit)
    if (start===117) {
      await inspect('basque-berries')
      await inspect('basque-choices','.cake-finishes')
    }
    await tap(p,finish(0),'Restoring the classic cheesecake')
    await price(p,start)
    assert.ok(await p.evaluate(()=>!document.querySelector('.cake-berries') && document.querySelector('.cake-finishes [role=status]').textContent.length > 0))
  }
  await tap(p,'#cake-style a >> nth=1','Opening the Basque loaf')
  await wait(p,()=>location.search.includes('form=loaf') && !document.querySelector('.au-pave-size-options'))
  await price(p,58)
  console.log('PASS round, edit, cheesecake',width,lang)
}

export async function styleJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect,add}=review(p,peer,origin,width,lang)
  await fresh()
  await go(loaf,'#cake-style')
  await price(p,45)
  await tap(p,'.renewal-option-grid button >> nth=1','Choosing extra chocolate')
  await price(p,52)
  await tap(p,'.renewal-option-grid button >> nth=4','Choosing milk chocolate')
  await wait(p,()=>location.search.includes('chocolateType=milk'))
  await inspect('loaf','.renewal-option-grid')
  await tap(p,'#cake-style a >> nth=2','Switching to cupcake boxes')
  await wait(p,()=>location.pathname.endsWith('/chocolate-cupcakes') && document.querySelectorAll('.renewal-cup-pack').length===2)
  await price(p,31)
  assert.ok(await p.evaluate(()=>!location.search.includes('chocolateType') && !document.querySelector('.cake-berries,.au-pave-size-options') &&
    !!document.querySelector('#cake-style + [role=status]')))
  await p.evaluate(()=>history.back())
  await wait(p,()=>location.search.includes('chocolateType=milk') && !!document.querySelector('.renewal-option-grid'))
  await p.evaluate(()=>history.forward())
  await wait(p,()=>!!document.querySelector('.renewal-cup-pack'))
  await tap(p,'.renewal-cup-pack .renewal-option-grid button >> nth=1','Choosing buttercream for six')
  await tap(p,'.renewal-cup-pack .renewal-option-grid button >> nth=5','Choosing vanilla for twelve')
  await tap(p,'.renewal-cup-pack .au-pave-quantity button:last-child >> nth=1','Adding a dozen box')
  await price(p,105)
  await p.reload()
  await price(p,105)
  assert.equal(await p.evaluate(()=>new URLSearchParams(location.search).getAll('box').length),2)
  await inspect('cupcakes','.renewal-cup-pack + .renewal-cup-pack')
  await add()
  await price(p,105,'.au-total')
  assert.deepEqual(await p.evaluate(()=>mock.lines.map(l=>[l.offerId, l.finish, !!l.individualPackaging, !!l.chocolateType,!!l.size])),[
    ['cupcake-half-dozen','chocolate-buttercream',false,false,false],['cupcake-dozen','vanilla-fresh-cream',false,false,false],
  ])
  await inspect('cupcake-bag')
  console.log('PASS loaf, history and mixed cupcakes',width,lang)
}

export async function groupJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect}=review(p,peer,origin,width,lang)
  await fresh()
  for (const [path,count] of [['chocolates',7],['keepsakes',3],['celebrate',3]]) {
    await go('/'+path,'.renewal-grid')
    await inspect(path==='keepsakes'?'gifts':path)
    assert.equal(await p.evaluate(()=>document.querySelectorAll('[data-au-product]').length),count)
    assert.ok(await p.evaluate(()=>!document.querySelector('a button, a a, dialog[open]')))
    if (path==='keepsakes') {
      await inspect('gift-links','.au-menu-gifts')
      await tap(p,'.au-menu-gifts a:first-child','Choosing the almond gift')
      await wait(p,()=>location.search.includes('offer=almond-triangle-gift-4x60g') && !!document.querySelector('.renewal-total'))
      await price(p,50)
    } else {
      await inspect('smores-'+path,'.smore-styles')
      await tap(p,'.smore-styles a:first-child','Opening the stick options')
      await wait(p,()=>location.pathname==='/cakes/smore-stick' && !!document.querySelector('.smore-styles a:first-child[aria-current]'))
      await price(p,25)
      await tap(p,'.smore-styles a:last-child','Opening the bouquet options')
      await wait(p,()=>location.pathname==='/cakes/smore-bouquet' && !!document.querySelector('.smore-styles a:last-child[aria-current]'))
      await price(p,5.5)
    }
  }
  console.log('PASS menu, gift and S’mores routes',width,lang)
}

export async function savedJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect,add}=review(p,peer,origin,width,lang)
  await fresh()
  for (const path of [gateau+'?size=4in',basque+'?form=whole&size=10in']) {
    await go(path,'.au-pave-size-options')
    assert.ok(await p.evaluate(()=>!!document.querySelector('.au-detail-purchase button:disabled') &&
      !document.querySelector('.au-pave-size-options .is-selected') && !!document.querySelector('.au-pave-fieldset [role=alert]')))
  }
  await go('/cakes/brownie-cupcakes')
  assert.ok(await p.evaluate(()=>!document.querySelector('.au-pave-order-button') &&
    document.querySelectorAll('main a[href^="/cakes/brownie-cheesecake?form="]').length===2))
  await inspect('discontinued')
  const cream = finish => ({offerId:'pave-cake',lineId:finish,finish,size:'6in',quantity:1})
  await fresh([cream('chocolate-buttercream'),cream('chocolate-whipped-cream'),...saved])
  await go('/cart','.au-saved-cake')
  await price(p,150,'.au-total')
  assert.deepEqual(await p.evaluate(()=>[document.querySelectorAll('.au-line').length,document.querySelectorAll('.au-saved-cake').length,
    !!document.querySelector('.au-bag .au-action button')]),[2,3,false])
  await inspect('retired')
  await inspect('saved-items','.au-saved-cake')
  await tap(p,'.au-saved-cake a >> nth=0','Reselecting the retired mini')
  await p.waitForSelector('.cake-cancel')
  await tap(p,'.cake-cancel','Keeping the existing bag')
  await p.waitForSelector('.au-saved-cake')
  await price(p,150,'.au-total')
  await tap(p,'.au-saved-cake a >> nth=0','Choosing an active size')
  await p.waitForSelector('.au-pave-size-options')
  await tap(p,'.au-pave-size-options button >> nth=0','Selecting six inches explicitly')
  await price(p,104.4)
  await add({edit:true})
  await price(p,254.4,'.au-total')
  for (const count of [1,0]) {
    await tap(p,'.au-saved-cake button >> nth=0','Removing the retired item')
    await wait(p,n=>document.querySelectorAll('.au-saved-cake').length===n,count)
  }
  await p.reload()
  await price(p,254.4,'.au-total')
  assert.ok(await p.evaluate(()=>mock.lines.length===4 && mock.lines.some(l=>l.offerId==='addon-pave' &&
    mock.lines.find(p=>p.lineId===l.parentLineId)?.finish==='fresh-strawberries')))
  console.log('PASS retired links, no silent conversions, preserved extra',width,lang)
}

export async function historyJourney(p,peer,origin,width,lang) {
  const {fresh}=review(p,peer,origin,width,lang)
  await fresh()
  for (const [key,total,discount] of [['mini',5500,0],['large',22800,0],['family',13800,1200]]) {
    await p.goto(origin+'/fixture-history/'+key+'/'+lang)
    const row=await p.evaluate(()=>JSON.parse(document.body.innerText))
    assert.deepEqual([row.total,row.replay,row.discount,row.writes,row.rejected],[total,total,discount,0,true])
    assert.match(row.pickup,/Melrose Park/)
    if (key!=='family') {
      assert.match(row.lines[0],key==='mini'?/4/i:/10/i)
      assert.match(row.lines[0],/Strawberries|딸기/i)
      assert.match(row.lines[0],/×1/)
    }
  }
  console.log('PASS exact historical replays and blocked fresh v3 orders',width,lang)
}

const finishes = ['chocolate-buttercream','chocolate-whipped-cream']
const creams = finishes.map(finish => ({lineId:finish,offerId:'pave-cake',finish,size:'6in',quantity:1}))
const names = { en:['Cacao Velvet Cream','Fresh Vanilla Cream'], ko:['카카오 벨벳크림','프레쉬 바닐라 크림'] }
const hasLabels = async (p,lang,selector) => {
  const text=await p.evaluate(selector=>document.querySelector(selector)?.textContent,selector)
  for (const name of names[lang]) assert.ok(text?.includes(name),selector+' '+name)
}

export async function paymentJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect}=review(p,peer,origin,width,lang)
  for (const card of [false,true]) {
    await fresh(creams)
    await go('/cart','.au-line')
    await price(p,150,'.au-total')
    await hasLabels(p,lang,'.au-bag')
    if (!card) await inspect('distinct-bag')
    await checkout(p)
    await hasLabels(p,lang,'.au-summary')
    if (!card) {
      await inspect('distinct-checkout')
      if (width<960) await tap(p,'.au-summary summary','Opening the item summary')
      await inspect('order-lines','.au-summary')
      if (width<600) {
        // Emulate the reduced visual area of an open keyboard and exercise real focus.
        await size(p,width,470)
        await snap(p)
        await p.focus('input[name=email]')
        await p.evaluate(()=>document.activeElement.scrollIntoView({block:'center',behavior:'instant'}))
        assert.ok(await p.evaluate(()=>{
          const r=document.activeElement.getBoundingClientRect()
          return document.activeElement.name==='email' && r.top>=0 &&
            r.bottom<=Math.min(innerHeight,document.querySelector('.au-action')?.getBoundingClientRect().top??innerHeight) &&
            document.documentElement.scrollWidth<=innerWidth+1
        }))
        await size(p,width)
      }
    }
    await contact(p)
    if (card) await tap(p,'input[value=stripe]','Selecting simulated card payment')
    await submit(p)
    await wait(p,card?()=>mock.redirects===1:()=>!!document.querySelector('.copy-button'))
    assert.deepEqual(await p.evaluate(()=>mock.submitted.map(l=>l.finish)),finishes)
    assert.equal(await p.evaluate(()=>mock.calls.filter(c=>c==='create-cake').length),1)
    if (!card) {
      await hasLabels(p,lang,'.au-receipt')
      await tap(p,'.au-receipt > details > summary','Opening transfer receipt details')
      await inspect('distinct-receipt','.au-receipt > details')
      assert.ok(await p.evaluate(()=>mock.transfer && !mock.quantities.length && document.body.innerText.includes('150.00') &&
        document.body.innerText.includes('TEST ONLY')))
      continue
    }
    for (const state of ['pending','unknown','paid']) {
      await go('/cart?checkout='+(state==='pending'?'cancel':'success')+'&state='+state,'.au-card-status dl')
      await wait(p,()=>mock.calls.includes('checkout-status'))
      await hasLabels(p,lang,'.au-card-status')
      assert.ok(await p.evaluate(()=>document.querySelector('.au-card-status').innerText.includes('150.00') && !mock.redirects))
      if (state==='paid') {
        await wait(p,()=>mock.quantities.length===0)
        await p.reload()
        await p.waitForSelector('.au-card-status dl')
        await hasLabels(p,lang,'.au-card-status')
        assert.equal(await p.evaluate(()=>Object.values(localStorage).filter(s=>s.includes('renewal-submitted')).length),1)
      } else assert.deepEqual(await p.evaluate(()=>mock.quantities),[1,1])
      await inspect('card-'+state)
    }
  }
  console.log('PASS transfer, mock cancellation, delay, paid and reload',width,lang)
}

export async function accountJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect}=review(p,peer,origin,width,lang)
  await fresh(creams)
  await go('/cart','.au-line')
  await checkout(p)
  await contact(p)
  await tap(p,'.au-contact button','Signing into fixture account')
  await p.waitForSelector('.customer-cart-actions')
  assert.ok(await p.evaluate(()=>!document.forms.length && !mock.lines.length))
  await tap(p,'.customer-cart-actions button:first-child','Importing the two cakes')
  await wait(p,()=>mock.lines.length===2)
  await tap(p,lang==='en'?'text=Use guest details with this bag':'text=이 장바구니에 비회원 입력 내용 복원','Approving guest contact details')
  await wait(p,()=>!!document.querySelector('input[value=stripe]') && !location.search)
  assert.ok(await p.evaluate(()=>document.forms[0].elements.phone.value.replace(/\D/g,'')==='0491570006'))
  await size(peer,width)
  await peer.goto(origin+'/cart?user=fixture&lang='+lang)
  await peer.waitForSelector('.au-line')
  await tap(peer,'.au-line .au-stepper button:last-child >> nth=0','Changing one cake quantity')
  await wait(p,()=>mock.lines[0]?.quantity===2 && mock.lines[1]?.quantity===1)
  await wait(p,()=>!document.forms.length && !!document.querySelector('.au-notice'))
  await inspect('changed-bag')
  assert.ok(await p.evaluate(()=>!mock.calls.includes('create-cake')))
  await p.evaluate(()=>mock.switchUser('other'))
  await wait(p,()=>!mock.lines.length)
  assert.ok(await p.evaluate(()=>!document.body.innerText.includes('Test Name') && !document.querySelector('input[name=email]')?.value))
  console.log('PASS explicit import, owner isolation and peer re-review',width,lang)
}

export async function mochiJourney(p,peer,origin,width,lang) {
  const {fresh,go,inspect,add}=review(p,peer,origin,width,lang)
  await fresh([creams[0]])
  await go('/cart','.au-compact button')
  await tap(p,'.au-compact button','Opening pickup times')
  await tap(p,'[aria-label="2027-01-08"]','Choosing next day pickup')
  await tap(p,'.au-picker .au-primary','Continuing to pickup times')
  await tap(p,'.au-times button >> nth=3','Choosing an early time')
  await tap(p,'.au-picker .au-primary','Saving early pickup time')
  const previous = await p.evaluate(()=>document.querySelector('.au-compact span').innerText)
  await go('/chocolates/chocolate-mochi','.mochi-modes')
  await tap(p,'.mochi-modes button:last-child','Ordering individual mochi')
  await tap(p,'.mochi-flavour .au-pave-quantity button:last-child >> nth=0','Adding a mochi flavour')
  await add()
  await p.waitForSelector('.au-slot-warning')
  const choice=()=>p.evaluate(()=>document.querySelector('.au-compact span').innerText)
  assert.equal(await choice(),previous)
  assert.match(await p.evaluate(()=>document.querySelector('.au-slot-warning').innerText),/24/)
  await inspect('mochi-conflict')
  await tap(p,'.au-compact button','Reviewing the suggested time')
  await tap(p,'.au-picker .au-primary','Continuing to pickup times')
  await p.waitForSelector('.au-times button[aria-pressed=true]')
  assert.equal(await choice(),previous)
  await tap(p,'.au-picker .au-primary','Accepting the new time')
  await wait(p,()=>!document.querySelector('.au-slot-warning'))
  assert.notEqual(await choice(),previous)
  console.log('PASS 24h conflict and explicit confirmation',width,lang)
}

export async function menuJourney(p,peer,origin,width,lang) {
  for (const journey of [roundJourney, styleJourney, groupJourney, savedJourney, historyJourney, mochiJourney, accountJourney, paymentJourney, launcherJourney])
    await journey(p,peer,origin,width,lang)
  await reset(p,peer,origin)
}

// Check actual public option URLs independently from the selector journeys.
export async function offersJourney(p,peer,origin,width,lang) {
  const {renewalSeoPages} = await import('../appwrite-functions/reservation-api/src/au-renewal-seo.js')
  const pages = renewalSeoPages(origin)
  const offers = [gateau,basque,loaf,cups].flatMap(path=>pages[path].structuredData.find(entry=>entry['@type']==='Product').offers)
  assert.equal(new Set(offers.map(o=>o.url)).size,30)
  const {fresh,go}=review(p,peer,origin,width,lang)
  await fresh()
  for (const {url,price:expected} of offers) {
    const target=new URL(url)
    assert.equal(target.origin,origin)
    await go(target.pathname+target.search,'.renewal-total')
    await price(p,Number(expected))
    const actual=await p.evaluate(()=>({
      href:location.href, active:document.querySelector('#cake-style [aria-current]')?.innerText,
      disabled:document.querySelector('.au-detail-purchase button').disabled,
      overflow:document.documentElement.scrollWidth>innerWidth+1,
    }))
    assert.ok(actual.active && !actual.disabled && !actual.overflow, url)
    for (const [key,value] of target.searchParams) assert.equal(new URL(actual.href).searchParams.get(key),value,url)
  }
  await reset(p,peer,origin)
  console.log('PASS all 30 Schema.org option links and displayed prices',width,lang)
}

// Use the storefront launcher dimensions without loading any external chat script.
export async function launcherJourney(p,peer,origin,width,lang) {
  const {readFile} = await import('node:fs/promises')
  const source=await readFile(new URL('../index.html',import.meta.url),'utf8')
  const css=source.match(/<style>\s*(#vg-chat-launcher\s*\{[\s\S]*?)<\/style>/)?.[1]
  assert.ok(css && !/url\(/i.test(css))
  const {fresh,go}=review(p,peer,origin,width,lang)
  await fresh(creams)
  for (const path of [gateau+'?size=6in&finish=chocolate-buttercream-strawberries',
    gateau+'?size=8in&finish=chocolate-whipped-cream-strawberries','/cart','/reserve']) {
    await go(path,path.startsWith('/cakes/')?'.cake-berries':'.au-action')
    if (path.includes('6in')) await price(p,93)
    if (path.includes('8in')) await price(p,137)
    await snap(p)
    const layout=await p.evaluate(async css=>{
      const style=document.createElement('style')
      style.textContent=css
      document.head.append(style)
      const chat=document.createElement('button')
      chat.id='vg-chat-launcher'
      chat.type='button'
      chat.innerHTML='<span class="vg-chat-icon"></span><span class="vg-chat-label">Message us</span>'
      document.body.append(chat)
      await document.fonts.ready
      scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'})
      const b=chat.getBoundingClientRect()
      const cta=document.querySelector('.au-pave-sticky-order,.au-action')?.getBoundingClientRect()
      const result=[b.width>0,b.bottom<=innerHeight+1,b.right<=innerWidth+1,!cta?.height||b.bottom<=cta.top||b.top>=cta.bottom]
      chat.remove()
      style.remove()
      return result
    },css)
    assert.deepEqual(layout,[true,true,true,true],path+' '+layout)
  }
  console.log('PASS launcher bounds and direct product links',width,lang)
}
