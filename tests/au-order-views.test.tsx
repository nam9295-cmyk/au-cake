import test from 'node:test'
import assert from 'node:assert/strict'
import { mount } from './family-client-mount.jsx'
import { PickupCalendar, SlotPicker } from '../src/features/au-checkout/SlotPicker'
import { renderToStaticMarkup } from 'react-dom/server'
import { BagView } from '../src/features/au-checkout/BagView'
import { PreviewCheckout as CheckoutView } from '../src/dev/au-checkout/PreviewCheckout'
import { deliveryDemo, mochi, initialBag, previewQuote } from '../src/dev/au-checkout/fixtures'
import { blankDraft, previewPayment, previewPromo, toggleMember } from '../src/dev/au-checkout/payment'
import { PaymentResult } from '../src/dev/au-checkout/PaymentResult'
import { checkoutErrors } from '../src/features/au-checkout/checkout'
import { amount, dateLabel, timeLabel } from '../src/features/au-checkout/model'
import { ProductView } from '../src/features/au-checkout/ProductView'
import { AuPaveGallery } from '../src/components/AuPaveGallery'
import { cardFor, orderTotal, replaceGroup, removeGroup } from '../src/features/au-checkout/products'
import { FulfilmentBar } from '../src/features/au-checkout/FulfilmentBar'
import { checkDelivery, switchMode, pickupAvailability } from '../src/features/au-checkout/availability'

const quote = previewQuote(initialBag('/cart'))
const actions = { onEdit: () => {}, onRemove: () => {}, onQuantity: () => {} }
const order = { actions, needsReview: false, feeCents: 0, language: 'en' as const, quote, totalCents: quote!.totalPriceCents }

const checkout = {
  ...order, draft: { ...toggleMember(blankDraft), privacy: true },
  onDraft: () => {}, canSubmit: true, onPayment: () => {}, onMember: () => {},
  onChoose: () => {}, fulfilment: null, promoStatus: 'none' as const, adjustment: 0,
}

test('only direct bag and checkout entries seed the two catalog items', () => {
  assert.deepEqual(initialBag('/cakes'), [])
  assert.deepEqual(initialBag('/cakes/pave-chocolate-cake'), [])
  assert.deepEqual(initialBag('/reserve'), initialBag('/cart'))
  assert.deepEqual(quote?.lines.map(line => [line.selection.offerId, line.quantity]), [
    ['smore-6', 1], ['pave-chocolate-100g', 1],
  ])
  assert.equal(order.totalCents, 3700)
  assert.equal(previewQuote([]), null)
})

test('bag renders priced items without contact inputs', () => {
  const html = renderToStaticMarkup(<BagView {...order} />)
  assert.match(html, /A\$37\.00/)
  assert.doesNotMatch(html, /<input|<form/)
})

test('checkout renders exactly one email, name and phone in order', () => {
  for (const language of ['en', 'ko'] as const) {
    const html = renderToStaticMarkup(<CheckoutView {...checkout} language={language} />)
    assert.deepEqual(Array.from(html.matchAll(/<input\b[^>]*\bname="(email|name|phone)"/g), m => m[1]), ['email', 'name', 'phone'])
    assert.doesNotMatch(html, /<form[^>]+action=|cc-number/)
  }
})

test('preview submission prevents navigation and invokes only the local callback when allowed', t => {
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  const complete = t.mock.fn()
  const preventDefault = t.mock.fn()
  for (const canSubmit of [false, true]) {
    const form = CheckoutView({ ...checkout, canSubmit, onPayment: () => complete(previewPayment('card')) })
    form.props.onSubmit({ preventDefault })
    assert.equal(complete.mock.callCount(), Number(canSubmit))
  }
  assert.equal(preventDefault.mock.callCount(), 2)
  assert.equal(request.mock.callCount(), 0)
  assert.equal(complete.mock.calls[0].arguments[0], 'handoff')
})


test('calendar labels preserve the date and localise midnight, noon and afternoon', () => {
  assert.equal(dateLabel('2027-01-08', 'en'), 'Fri 8 Jan')
  assert.deepEqual(['00:00','10:30','12:00','14:00'].map(time => timeLabel(time, 'en')), ['12:00 am','10:30 am','12:00 pm','2:00 pm'])
  assert.equal(timeLabel('14:00', 'ko'), '14:00')
})

test('sample bag quantity and fulfilment use integer-cent totals', () => {
  const [first, second] = initialBag('/cart')
  assert.equal(previewQuote([{ ...first, quantity: 2 }, second])?.totalPriceCents, 6200)
  const delivery = { mode: 'delivery' as const, delivery: checkDelivery({ suburb: 'Chatswood', postcode: '2067' }, deliveryDemo) }
  assert.equal(amount(orderTotal(quote, delivery)), 'A$45.00')
  assert.equal(amount(orderTotal(quote, switchMode(delivery, 'pickup'))), 'A$37.00')
})

test('editing keeps the parent in place, updates strawberry pricing and removes only linked extras', () => {
  const cake = { lineId: 'cake', offerId: 'pave-cake', quantity: 1, size: '6in', finish: 'fresh-strawberries' }
  const extra = { lineId: 'extra', parentLineId: 'cake', offerId: 'addon-cream', quantity: 1 }
  const later = initialBag('/cart')
  assert.equal(previewQuote([cake])?.totalPriceCents, 9300)
  const larger = { ...cake, size: '8in' }
  assert.equal(previewQuote([larger])?.totalPriceCents, 13700)
  const updated = replaceGroup([cake, ...later], [larger, extra])
  assert.deepEqual(updated, [larger, extra, ...later])
  assert.equal(previewQuote(updated)?.lines[1].discountCents, 35)
  assert.deepEqual(removeGroup(updated, 'cake'), later)
  assert.deepEqual(removeGroup(updated, 'extra'), [larger, ...later])
})

test('member fill respects cleared and edited fields, mobile and consent are validated', () => {
  const draft = toggleMember({ ...blankDraft, name: 'Demo A', touched: { email: true, name: true } })
  assert.equal(draft.name, 'Demo A')
  assert.equal(draft.email, '')
  assert.ok(draft.phone)
  const errors = checkoutErrors({ ...draft, phone: '123' }, 'none', false, 'en')
  assert.deepEqual(Object.keys(errors), ['email','phone','privacy'])
  assert.deepEqual(checkoutErrors(checkout.draft, 'none', false, 'en'), {})
})

test('promo stays pending until validated and discounts only eligible items', () => {
  const sample = initialBag('/cart')
  const now = new Date('2027-01-07T10:00:00+11:00')
  assert.equal(previewPromo(sample, now, 'DEMO10', false).status, 'pending')
  assert.equal(previewPromo(sample, now, 'other', true).status, 'invalid')
  assert.equal(previewPromo([sample[0]], now, 'DEMO10', true).status, 'invalid')
  const applied = previewPromo(sample, now, 'DEMO10', true)
  assert.equal(applied.status, 'verified')
  assert.equal(applied.quote?.totalPriceCents, 3580)
})

test('changed price needs new consent, transfer details only follow a simulated request', () => {
  const draft = { ...checkout.draft, method: 'transfer' as const }
  const html = renderToStaticMarkup(<CheckoutView {...checkout} draft={draft} adjustment={200} totalCents={3500} />)
  assert.match(html, /Send request · A\$35.00/)
  assert.match(html, /A\$37.00/)
  assert.doesNotMatch(html, /VG-DEMO|transfer@example\.invalid|Transfer reference|Copy reference/)
  assert.ok(checkoutErrors(draft, 'none', true, 'en').acceptedPrice)
  assert.equal(previewPayment(draft.method), 'transfer')
})

test('preview payment states keep handoff, interruption, cancellation, receipt and transfer distinct', () => {
  for (const [state, message] of [
    ['handoff','Simulated Stripe checkout'], ['checking','Check status again'],
    ['cancelled','Payment cancelled'], ['expired','Payment expired'],
    ['paid','Payment received'], ['transfer','Copy reference'],
  ] as const) {
    const html = renderToStaticMarkup(<PaymentResult state={state} language="en" totalCents={3700} onChange={() => {}} />)
    assert.ok(html.includes(message))
    assert.doesNotMatch(html, /Continue to Stripe|Send request|cc-number/)
    if (state === 'paid') assert.match(html, /Awaiting store confirmation/)
    if (state === 'transfer') assert.match(html, /VG-DEMO/)
  }
})

test('single mochi steppers adjust flavour counts while keeping the catalog quantity at one', () => {
  const html = renderToStaticMarkup(<BagView {...order} quote={previewQuote([mochi])} totalCents={1000} />)
  assert.match(html, /Increase Strawberry/)
  assert.match(html, /Decrease Strawberry"[^>]*disabled|disabled=""[^>]*Decrease Strawberry/)
})

test('invalid pickup opens with a proposed alternative but keeps the original in the summary', () => {
  const choice = { date: '2027-01-08', time: '10:30' }
  const availability = pickupAvailability([mochi], new Date('2027-01-07T14:00:00+11:00'), { enabled: true, preordersEnabled: true }, choice)
  const html = renderToStaticMarkup(<FulfilmentBar language="en" compact editing setEditing={() => {}}
    availability={availability} value={{ mode: 'pickup', pickup: choice }} onChange={() => {}} onRetry={() => {}} />)
  assert.match(html, /10:30 am/)
  assert.match(html, /role="alert"[^>]*>This item needs 24 hours/)
  assert.doesNotMatch(html, /au-times/)
  assert.equal(availability.kind, 'open')
  const picker = mountPicker('en', availability)
  picker.click('Next')
  assert.equal(picker.button('2:00 pm')['aria-pressed'], true)
  assert.deepEqual(picker.applied, [])
  assert.doesNotMatch(html, /Sending your own driver/)
})

test('changed selections stay visible, excluded, and blocked until explicitly resolved', () => {
  const html = renderToStaticMarkup(<BagView {...order} needsReview action={{ label: 'Checkout', run: () => {} }} />)
  assert.match(html, /Needs your attention/)
  assert.match(html, /Choose again/)
  assert.match(html, /A\$37.00/)
  assert.doesNotMatch(html, />Checkout</)
})

test('clearing the bag after a checked promo never prices an empty order', () => {
  assert.equal(previewPromo([], new Date('2027-01-07T10:00:00+11:00'), 'DEMO10', true).quote, null)
})

test('Pavé reuses the storefront gallery, expanded options, purchase bar and story with preview fulfilment', () => {
  const html = renderToStaticMarkup(<ProductView card={cardFor('pave-cake')!} language="en"
    now={new Date('2027-01-07T10:00:00+11:00')} linked={[]} totalCents={3700}
    fulfilment={<button>Change</button>} fulfilmentLabel="Fri 8 Jan · 10:30 am" onSave={() => true} />)
  for (const value of ['au-pave-gallery-main', 'au-pave-thumbnails', 'Fri 8 Jan · 10:30 am', 'Change',
    'cake-detail-option is-selected', 'serves approx. 8–10', 'Choose your finish', 'Fresh Vanilla Cream', 'Fresh Strawberries', 'au-pave-story',
    'au-pave-sticky-order', 'Order total', 'AUD 45.00', 'href="#/cakes/signature-gateau-au-chocolat"']) {
    assert.ok(html.includes(value), value)
  }
  assert.equal((html.match(/<details class="au-fold"/g) ?? []).length, 2)
  assert.doesNotMatch(html, /SYDNEY PICKUP|type="radio"|37\.00/)
  assert.match(renderToStaticMarkup(<AuPaveGallery />), /SYDNEY PICKUP/)
})

test('the bag and checkout both identify Korean products and pack quantities', () => {
  for (const view of [<BagView {...order} language="ko" />, <CheckoutView {...checkout} language="ko" />]) {
    const html = renderToStaticMarkup(view)
    assert.match(html, /스모어스틱 · 6개입/)
    assert.match(html, /파베초콜릿 · 하트 통 100g/)
  }
})

const pickupNow = new Date('2027-01-07T10:00:00+11:00')
function pickerOptions(value?: { date: string, time: string }) {
  const availability = pickupAvailability(initialBag('/cart'), pickupNow, { enabled: true, closedDates: ['2027-01-09'] }, value)
  assert.equal(availability.kind, 'open')
  return availability
}

function mountPicker(language: 'en' | 'ko', availability = pickerOptions()) {
  const applied: { date: string, time: string }[] = []
  let cancelled = false
  const picker = mount(SlotPicker, { language, availability, onApply: value => applied.push(value), onCancel: () => { cancelled = true } })
  const html = () => renderToStaticMarkup(picker.render())
  function button(name: string, calendar = false) {
    const view = calendar ? mount(PickupCalendar, picker.find(node => node.type === PickupCalendar).props) : picker
    return view.find(node => node.type === 'button' &&
      (node.props['aria-label'] ?? node.props.children) === name).props
  }
  function click(name: string, calendar = false) {
    const control = button(name, calendar)
    assert.ok(!control.disabled, name)
    control.onClick({ currentTarget: { scrollIntoView() {} } })
    picker.render()
  }
  const step = (index: number) => picker.find(node => node.props.className === 'au-picker-steps').props.children[index].props
  return { html, button, click, step, applied, cancelled: () => cancelled }
}

for (const language of ['en','ko'] as const) {
  const ko = language === 'ko'
  const next = ko ? '다음' : 'Next'
  const back = ko ? '이전' : 'Back'
  const apply = ko ? '적용' : 'Apply'
  const changeDate = ko ? '날짜 변경' : 'Change date'
  const date = dateLabel('2027-01-08', language)
  const time = timeLabel('10:30', language)

  test('SlotPicker starts with date only and blocks a hidden date in another month (' + language + ')', () => {
    const view = mountPicker(language)
    const html = view.html()
    assert.match(html, /au-picker-steps.*aria-current="step".*STEP 01.*STEP 02/)
    assert.match(html, ko ? /날짜 선택.*시간 선택/ : /Date.*Time/)
    assert.match(html, ko ? /2027년 1월.*다음 달.*일<.*토</ : /January 2027.*Next month.*Sun<.*Mon<.*Tue<.*Wed<.*Thu<.*Fri<.*Sat</)
    assert.match(html, /aria-label="2027-01-08" aria-pressed="true"/)
    assert.doesNotMatch(html, /au-times|pickup-times|More dates|Fewer dates/)
    assert.ok(html.includes(date))
    assert.ok(!view.button(next).disabled)
    assert.ok(view.button(ko ? '이전 달' : 'Previous month', true).disabled)
    for (const day of ['2027-01-06', '2027-01-09', '2027-01-11']) {
      assert.ok(html.split('<button').some(part => part.split('>')[0].includes(day) && part.split('>')[0].includes('disabled')))
    }
    view.click(ko ? '다음 달' : 'Next month', true)
    assert.ok(view.button(next).disabled)
    assert.ok(view.step(1).disabled)
    assert.ok(view.html().includes(ko ? '날짜를 선택해 주세요' : 'Select a date'))
    view.click('2027-02-12', true)
    assert.ok(!view.button(next).disabled)
    assert.doesNotMatch(view.html(), /au-times/)
    view.click(ko ? '취소' : 'Cancel')
    assert.ok(view.cancelled())
    assert.deepEqual(view.applied, [])
  })

  test('Next reveals Sydney time slots and only a chosen time can be applied (' + language + ')', () => {
    const view = mountPicker(language)
    view.click(next)
    const html = view.html()
    assert.doesNotMatch(html, /au-calendar/)
    assert.match(html, /STEP 01.*✓.*aria-current="step".*STEP 02/)
    assert.ok(html.includes(date) && html.includes(changeDate))
    assert.match(html, ko ? /가능한 시간.*시드니 시간 기준.*au-times/ : /Available times.*Sydney time.*au-times/)
    assert.ok(html.includes(ko ? '픽업 시간을 선택해 주세요' : 'Select a pickup time'))
    assert.ok(view.button(apply).disabled)
    view.click(time)
    assert.ok(!view.button(apply).disabled)
    assert.ok(view.html().includes(date + ' · ' + time))
    view.click(back)
    assert.match(view.html(), /aria-label="2027-01-08" aria-pressed="true"/)
    view.click(next)
    assert.equal(view.button(time)['aria-pressed'], true)
    assert.deepEqual(view.applied, [])
    view.click(apply)
    assert.deepEqual(view.applied, [{date: '2027-01-08', time: '10:30'}])
  })

  test('restored slots survive going back, but changing the date clears the time (' + language + ')', () => {
    const view = mountPicker(language, pickerOptions({ date:'2027-02-12', time:'10:30' }))
    assert.match(view.html(), /aria-label="2027-02-12" aria-pressed="true"/)
    view.click(next)
    assert.ok(!view.button(apply).disabled)
    assert.equal(view.button(time)['aria-pressed'], true)
    view.click(changeDate)
    view.click('2027-02-13', true)
    assert.match(view.html(), /aria-label="2027-02-13" aria-pressed="true"/)
    view.click(next)
    assert.ok(view.button(apply).disabled)
    assert.doesNotMatch(view.html(), /aria-pressed="true"/)
  })
}

test('step buttons move between the estimated date and times without committing', () => {
  const estimate = pickupAvailability([], pickupNow, {enabled: true})
  assert.equal(estimate.kind, 'open')
  const view = mountPicker('en', estimate)
  assert.match(view.html(), /Estimated for general items/)
  assert.equal(view.step(0)['aria-current'], 'step')
  assert.ok(!view.step(1).disabled)
  view.step(1).onClick()
  assert.doesNotMatch(view.html(), /Estimated for general items|au-calendar/)
  assert.equal(view.step(1)['aria-current'], 'step')
  view.step(0).onClick()
  assert.match(view.html(), /au-calendar/)
  assert.deepEqual(view.applied, [])
})

test('delivery preview keeps its independent fields and actions without pickup steps', () => {
  let delivered = false
  const alternative = { title:'Delivery details', fields:<p>Delivery window</p>, ready:true, apply: () => { delivered = true } }
  const view = mount(SlotPicker, { language:'en', availability:pickerOptions(), alternative, onCancel:()=>{}, onApply:()=>assert.fail() })
  const html = renderToStaticMarkup(view.render())
  assert.match(html, /Delivery details.*Delivery window.*Cancel.*Apply/)
  assert.doesNotMatch(html, /au-picker-steps|au-calendar|au-times|Next/)
  view.find(node => node.props.className === 'au-primary').props.onClick()
  assert.ok(delivered)
})

import { priceRenewalOrder } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { ProductDetailRows } from '../src/components/ProductDetailRows'
import { OrderSummary } from '../src/features/au-checkout/OrderSummary'
import { TransferReceipt } from '../src/features/au-checkout/TransferReceipt'
import { DEFAULT_SETTINGS } from '../src/lib/constants'

for (const language of ['en','ko'] as const) test(`exact round cake finishes and images reach the bag, checkout, receipt and drawer (${language})`,()=>{
  const priced = priceRenewalOrder(['basic','chocolate-buttercream','chocolate-whipped-cream-strawberries'].map((finish,i)=>
    ({lineId:'cake-'+i,offerId:'pave-cake',size:'8in',finish,quantity:1})))
  const orderView = {...order,language,quote:priced,totalCents:priced.totalPriceCents}
  const bag=renderToStaticMarkup(<BagView {...orderView}/>)
  const summary=renderToStaticMarkup(<OrderSummary {...orderView} bagHref="/cart"/>)
  const receipt={...priced,orderLines:priced.lines,pickupDate:'2027-01-08',pickupTime:'09:00',reservationNumber:'TEST'}
  const result=renderToStaticMarkup(<TransferReceipt language={language} settings={DEFAULT_SETTINGS}
    result={{receipt,cartSaved:true,today:'2027-01-01',customerName:'Test'}} />)
  const drawer=renderToStaticMarkup(<dl>{priced.lines.map(line=><ProductDetailRows key={line.selection.lineId} reservation={line as never} language={language}/>)}</dl>)
  for(const html of [bag,summary,result,drawer]){
    for (const name of language==='en'?['Signature Chocolate Gâteau · Round','Pavé Ganache','Cacao Velvet Cream','Fresh Vanilla Cream + Fresh Strawberries']
      :['시그니처 초콜릿 갸또 · 원형','파베 가나슈','카카오 벨벳크림','프레쉬 바닐라 크림 + 생딸기']) assert.ok(html.includes(name),name)
  }
  for(const html of [bag,summary]){
    assert.match(html,/gateau-buttercream-960.webp/)
    assert.match(html,/gateau-whipped-cream-strawberry-960.webp/)
  }
})
