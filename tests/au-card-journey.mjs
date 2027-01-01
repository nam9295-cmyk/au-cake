// Run from ego-browser nodejs with two managed test pages and a fresh origin
// printed by node tests/au-card-browser.mjs. Never navigate to a provider.
import assert from 'node:assert/strict'

const snap = p => p.snapshot({scope:'full_page'})
// Scope resets to fixture data on the isolated loopback server.
export async function reset(p, peer, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  for (const tab of [peer,p].filter(Boolean)) {
    await tab.goto(origin + '/fixture-reset')
    await snap(tab)
    await tab.evaluate(() => {
      if (document.title !== 'AU mock reset') throw Error('Wrong origin')
      for (const key of Object.keys(sessionStorage)) if (/^(verygood-|fixture-)/.test(key)) sessionStorage.removeItem(key)
    })
  }
  await p.evaluate(async () => {
    if (document.title !== 'AU mock reset') throw Error('Wrong origin')
    for (const key of Object.keys(localStorage)) if (/^(verygood-|fixture-)/.test(key)) localStorage.removeItem(key)
    await new Promise((resolve,reject) => {
      const req = indexedDB.deleteDatabase('verygood-au-card-checkout-v1')
      req.onsuccess = resolve
      req.onerror = req.onblocked = () => reject(Error('Fixture reset blocked'))
    })
  })
}
const until = (p, text) => p.waitForFunction(
  word => document.body.innerText.toLowerCase().includes(word.toLowerCase()), text, { timeout: 5000 })
const wait = (p, fn) => p.waitForFunction(fn, undefined, { timeout: 5000 })
const size = (p, width) => p.cdp('Emulation.setDeviceMetricsOverride',
  { width, height: width < 600 ? 844 : 900, mobile: width < 600, deviceScaleFactor: 1 })

async function check(p, quantities, bank = false) {
  const state = await p.evaluate(() => ({
    bank: /PayID|BSB|계좌|이체|입금|bank transfer|transfer reference/i.test(document.querySelector('main').innerText
      .replace(document.querySelector('input[value=stripe]:checked')?.closest('.au-payment')?.innerText || '', '')),
    calls: mock.calls.filter(action => action !== 'renewal-health'),
    redirects: mock.redirects, invalidAuth: mock.invalidAuth, second: mock.secondAttempt,
    focuses: mock.focuses, quantities: mock.quantities, overflow: document.documentElement.scrollWidth > innerWidth + 1,
    leak: JSON.stringify([localStorage, sessionStorage, location.href, document.body.innerText]).includes('G'.repeat(43)),
  }))
  assert.equal(state.bank, bank)
  assert.ok(!state.leak && !state.invalidAuth && !state.overflow)
  if (quantities) assert.deepEqual(state.quantities, quantities)
  return state
}

async function choose(p) {
  await snap(p)
  await p.click('.au-compact button[aria-haspopup=dialog]', { label:'Opening monthly pickup calendar' })
  await snap(p)
  await p.click('button[aria-label="2027-01-15"]', { label:'Choosing fixture pickup date' })
  await snap(p)
  await p.click('.au-picker .au-primary', { label:'Continuing to pickup times' })
  await snap(p)
  await p.click('.au-times button >> nth=3', { label:'Selecting pickup time' })
  await snap(p)
  await p.click('.au-picker .au-primary', { label:'Applying pickup time' })
}
export async function checkout(p) {
  await p.waitForSelector('.au-bag .au-action button')
  assert.equal(await p.evaluate(() => location.pathname === '/cart' && !document.forms.length), true)
  if (!await p.evaluate(() => document.querySelector('.au-compact span')?.textContent.includes('·'))) await choose(p)
  assert.match(await p.evaluate(() => document.querySelector('.au-bag .au-action button').innerText), /Checkout|주문서/i)
  await snap(p)
  await p.click('.au-bag .au-action button', { label:'Opening the checkout form' })
  await wait(p, () => location.pathname === '/reserve' && !!document.querySelector('form.au-checkout-form'))
  await snap(p)
}
export async function contact(p) {
  await snap(p)
  await p.fill('input[name=name]', 'Test Name')
  await snap(p)
  await p.fill('input[name=phone]', '0491570006')
  await snap(p)
  await p.fill('input[name=email]', 'test@example.invalid')
  await snap(p)
  await p.click('input[name=privacy]', { label: 'Accepting mock order consent' })
}
export async function submit(p) {
  await snap(p)
  await p.evaluate(() => {
    mock.testing = true
    const form = document.querySelector('form.au-checkout-form')
    form.requestSubmit()
    form.requestSubmit()
  })
}
async function input(p, card = true) {
  await checkout(p)
  await p.waitForSelector('input[value=stripe]', { timeout: 5000 })
  await contact(p)
  if (card) await p.click('input[value=stripe]', { label: 'Selecting card payment' })
  await check(p, [1], !card)
  assert.equal(await p.evaluate(() => /0421 567 776|BSB|PayID/.test(document.querySelector('main').innerText)), false)
  await submit(p)
}

export async function interrupt(p, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  await p.goto(origin + '/cart?seed&user=b')
  await input(p)
  await wait(p, () => mock.redirects === 1)
  await p.evaluate(() => mock.add())
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'orders' && value.cleaned) {
        IDBObjectStore.prototype.put = put
        mock.interrupted = true
        throw Error('mock lost acknowledgement')
      }
      return put.call(this, value, key)
    }
    mock.status = 'paid'
    window.dispatchEvent(new Event('focus'))
  })
  await wait(p, () => mock.interrupted)
  await check(p, [1, 1])
  await p.goto(origin + '/cart?user=b&state=paid')
  await until(p, 'reviewing your booking')
  await check(p, [1, 1])
  console.log('Recovered lost cleanup acknowledgement without a second subtraction')
}

export async function journey(p, peer, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  await size(p, 1366)
  await p.goto(origin + '/cart?seed&change')
  await input(p)
  await until(p, 'Confirm total and pay')
  const review = await check(p, [1])
  assert.equal(review.redirects, 0)
  assert.deepEqual(review.calls, ['checkout-guest-access', 'create-cake'])
  await until(p, 'AUD 57.00')
  await snap(p)
  await p.click('text=Confirm total and pay', { label: 'Confirming revised test total' })
  await wait(p, () => mock.redirects === 1)
  await p.evaluate(() => mock.add())
  await check(p, [2, 1])
  await size(p, 390)
  await p.goto(origin + '/cart?checkout=cancel&lang=ko')
  await until(p, '이어서 결제하기')
  await check(p, [2, 1])
  await p.evaluate(() => { mock.testing=true })
  await snap(p)
  await p.click('text=이어서 결제하기', { label: 'Resuming the existing session' })
  await wait(p, () => mock.redirects === 1)
  assert.ok(!(await check(p)).calls.includes('checkout-retry'))
  for (const [state, text] of [['unknown', 'Checking your payment'], ['uncertain', 'Checking your payment'], ['needs_reconciliation', 'contact the store'], ['expired', 'Try payment again']]) {
    await p.goto(origin + '/cart?checkout=success&lang=en&state=' + state)
    await wait(p, () => mock.calls.includes('checkout-status'))
    await until(p, text)
    if (state !== 'expired') assert.ok(!await p.evaluate(() => /Resume payment|Try payment again/.test(document.body.innerText)))
    assert.equal((await check(p, [2, 1])).redirects, 0)
  }
  await snap(p)
  await p.click('text=Try payment again', { label: 'Retrying after verified expiry' })
  await wait(p, () => mock.redirects === 1)
  const retry = await check(p)
  assert.ok(retry.second)
  assert.deepEqual(retry.calls.slice(-2), ['checkout-retry', 'checkout-start'])
  await Promise.all([p.goto(origin + '/cart?checkout=success&state=paid&lang=ko'), peer.goto(origin + '/cart?state=paid')])
  await until(p, '결제가 완료됐어요')
  await until(peer, 'reviewing your booking')
  await check(p, [1, 1])
  await check(peer, [1, 1])
  await p.reload()
  await until(p, '결제가 완료됐어요')
  await check(p, [1, 1])
  assert.equal(await p.evaluate(() => Object.values(localStorage).filter(v => v.includes('renewal-submitted')).length), 1)
  console.log('Guest, price change, double submit, cancellation, unknown, hold, expiry, two tabs and reload passed')

  await p.goto(origin + '/cart?user=a&lang=ko')
  await input(p)
  await wait(p, () => mock.redirects === 1)
  assert.deepEqual((await check(p, [1])).calls, ['create-cake', 'checkout-start'])
  await p.evaluate(() => mock.switchUser('b'))
  await p.waitForSelector('input[value=stripe]')
  await check(p, [1], true)
  await p.evaluate(() => { mock.status = 'paid'; mock.wait = true; mock.switchUser('a') })
  await wait(p, () => !!mock.release)
  await p.evaluate(() => mock.switchUser('b'))
  await until(p, 'b@example.invalid')
  await p.evaluate(() => { mock.wait = false; mock.release() })
  await p.waitForSelector('input[value=stripe]')
  await check(p, [1], true)
  await size(p, 1366)
  await p.goto(origin + '/cart?user=a&checkout=cancel&lang=en')
  await until(p, 'Resume payment')
  await check(p, [1])
  await p.evaluate(() => {
    mock.status = 'paid'
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  await until(p, 'reviewing your booking')
  await check(p, [])
  await p.evaluate(() => mock.switchUser(''))
  await until(p, 'MOCK-guest')
  await check(p, [1, 1])
  console.log('Member, delayed A to B switch, back navigation and guest restore passed')

  for (const [language, width] of [['ko', 390], ['en', 1366]]) {
    await size(p, width)
    for (const state of ['pending', 'paid', 'expired', 'needs_reconciliation']) {
      await p.goto(origin + '/lookup?state=' + state + '&lang=' + language)
      await snap(p)
      await p.fill('.lookup-form input:not([inputmode])', 'MOCK-AU-1234')
      await snap(p)
      await p.fill('.lookup-form input[inputmode=tel]', '0491570006')
      await snap(p)
      await p.click('.lookup-form button', { label: 'Verifying card lookup details' })
      await p.waitForSelector('.result-panel', { timeout: 5000 })
      await check(p)
    }
  }
  await p.goto(origin + '/cart?user=b&disabled')
  await checkout(p)
  await until(p, 'Bank transfer')
  assert.equal(await p.evaluate(() => !!document.querySelector('input[value=stripe]')), false)
  await p.goto(origin + '/cart?user=b&checkout=success')
  await until(p, 'Checking your payment')
  assert.deepEqual((await check(p, [1])).calls, [])
  await p.goto(origin + '/cart?user=c&transfer')
  await input(p, false)
  await until(p, 'Request received')
  await check(p, [], true)
  console.log('Eight lookup variants, disabled flag, untrusted query and immediate transfer cleanup passed')
  // Run interrupt independently after reset.
}

export async function refundJourney(p, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  await size(p, 1366)
  await p.goto(origin + '/admin-fixture')
  await until(p, '부분 환불')
  const texts = await p.evaluate(() => [...document.querySelectorAll('tbody tr')].map(tr => tr.innerText))
  for (const label of ['결제 대기','결제 완료','만료','부분 환불','전액 환불','대조 필요']) {
    assert.ok(texts.some(text => text.includes(label)))
  }
  await snap(p)
  await p.click('tbody tr:nth-child(' + (texts.findIndex(text => text.includes('부분 환불')) + 1) + ') button', { label: 'Opening partial refund details' })
  await until(p, '결제 내역 대조')
  const drawer = () => p.evaluate(() => document.querySelector('.drawer-backdrop').innerText)
  assert.match(await drawer(), /35\.00.*25\.00/)
  assert.doesNotMatch(await drawer(), /입금상태|PayID|BSB|Booking receipt|환불 실행/)
  await snap(p)
  await p.fill('.drawer-backdrop textarea', 'fixture memo')
  await snap(p)
  await p.click('text=예약 수정 저장', { label: 'Saving only test memo' })
  await wait(p, () => mock.calls.includes('admin-checkout-update'))
  await snap(p)
  await p.click('text=결제 내역 대조', { label: 'Comparing simulated refund totals' })
  await wait(p, () => document.querySelector('.drawer-backdrop')?.innerText.includes('전액 환불'))
  assert.match(await drawer(), /60\.00.*0\.00/)
  console.log('Admin list, detail, protected memo and reconciliation passed')
  for (const [state, label] of [['partially_refunded','partially refunded'], ['refunded','fully refunded'], ['expired','has expired']]) {
    await p.goto(origin + '/cart?seed')
    await input(p)
    await wait(p, () => mock.redirects === 1)
    await p.goto(origin + '/cart?state=' + state)
    await until(p, label)
    await check(p, [1])
    await snap(p)
    await p.click('text=Back to your bag', { label: 'Returning without removing items' })
    await until(p, 'Your bag')
    await check(p, [1], false)
    await checkout(p)
    await until(p, 'Bank transfer')
    await check(p, [1], true)
    await p.goto(origin + '/cart')
    await p.reload()
    await until(p, 'Your bag')
    await check(p, [1], false)
    await checkout(p)
    await until(p, 'Bank transfer')
    await check(p, [1], true)
    console.log(state, 'dismissal retained the item')
  }
  for (const lang of ['ko','en']) for (const state of ['partially_refunded','refunded']) {
    await size(p, lang === 'ko' ? 390 : 1366)
    await p.goto(origin + '/lookup?state=' + state + '&lang=' + lang)
    await snap(p)
    await p.fill('.lookup-form input:not([inputmode])', 'MOCK-AU-1234')
    await snap(p)
    await p.fill('.lookup-form input[inputmode=tel]', '0491570006')
    await snap(p)
    await p.click('.lookup-form button', { label: 'Checking customer refund copy' })
    await until(p, lang === 'ko' ? '환불' : 'refunded')
    await check(p)
  }
  console.log('Korean and English customer refund lookups passed')
}

// Additional real storefront journeys for the isolated AU harness.
async function click(p, selector, label) {
  await snap(p)
  await p.click(selector, { label, timeout: 4000 })
}

async function product(p, origin, width, lang, capture = async () => {}) {
  await size(p, width)
  await p.goto(origin + '/cakes?lang=' + lang)
  await p.waitForSelector('.au-selection button')
  await capture('menu')
  await click(p, '.au-selection button', 'Opening the menu calendar')
  await click(p, '.weekend-calendar-nav:last-child', 'Moving to next month')
  await click(p, '[aria-label="2027-02-12"]', 'Choosing a February pickup')
  await capture('calendar')
  await click(p, '.au-picker .au-primary', 'Continuing to pickup times')
  await click(p, '.au-times button >> nth=3', 'Selecting a morning slot')
  await capture('times')
  await click(p, '.au-picker .au-primary', 'Saving the pickup preference')
  await click(p, '.cake-families article[data-au-product="gateau"] > a', 'Opening the Pavé cake')
  await wait(p, () => location.pathname === '/cakes/pave-chocolate-cake' && !!document.querySelector('.au-compact span'))
  await capture('pave')
  const purchase = width < 768 ? '.au-pave-sticky-order' : '.au-detail-purchase'
  await click(p, purchase + ' button.au-pave-order-button', 'Adding one Pavé cake')
  await p.waitForSelector(purchase + ' a.au-pave-order-button', {timeout:4000})
  await click(p, purchase + ' a.au-pave-order-button', 'Viewing the updated bag')
  await wait(p, () => location.pathname === '/cart' && !!document.querySelector('.au-bag .au-action button'))
  await check(p,[1])
  await capture('bag')
  await checkout(p)
  await capture('checkout')
}

export async function integration(p, peer, origin) {
  await reset(p,peer,origin)
  await product(p,origin,390,'en')
  await contact(p)
  await p.evaluate(() => { mock.waitCreate = true })
  await submit(p)
  await wait(p, () => !!mock.releaseCreate)
  await p.evaluate(async () => { await mock.add(); mock.releaseCreate() })
  await until(p,'Request received')
  const received = await check(p,[1,1],true)
  assert.deepEqual(received.calls,['create-cake'])
  assert.ok(await p.evaluate(() => mock.transfer && mock.validInput && !!document.querySelector('.copy-button') &&
    document.body.innerText.includes('Test Name') && document.body.innerText.includes('MOCK-TRANSFER')))
  console.log('Single guest transfer kept new items and displayed the final receipt')

  await reset(p,peer,origin)
  await product(p,origin,1440,'en')
  await contact(p)
  await p.evaluate(() => mock.offerCoupon())
  await wait(p, () => mock.consumed === 1 && document.querySelector('input[name=promo]').value.length > 0)
  await click(p, '.au-contact button', 'Signing into fixture account')
  await until(p,'Import guest bag')
  assert.ok(await p.evaluate(() => !document.forms.length && !document.body.innerText.includes('Test Name')))
  await click(p, 'text=Import guest bag', 'Importing guest bag explicitly')
  await until(p,'Use guest details with this bag')
  await click(p,'text=Use guest details with this bag','Reviewing guest order details')
  await wait(p, () => !!document.querySelector('input[value=stripe]') && !location.search)
  assert.ok(await p.evaluate(() => {
    const data = new FormData(document.forms[0])
    return data.get('privacy') === 'on' && data.get('email') === 'test@example.invalid' &&
      data.get('promo') === 'FOXKIWI7Q2MK' && document.body.innerText.includes('12 Feb')
  }))
  await click(p,'input[value=stripe]','Choosing card for member')
  await submit(p)
  await until(p,'Confirm total and pay')
  assert.deepEqual((await check(p,[1])).calls,['create-cake'])
  assert.ok(await p.evaluate(() => !mock.redirects && mock.coupons === 1 && mock.consumed === 1 && mock.validInput))
  await click(p,'text=Confirm total and pay','Accepting member coupon total')
  await wait(p, () => mock.redirects === 1)
  await p.evaluate(() => { mock.closed=true; mock.status='paid'; window.dispatchEvent(new Event('focus')) })
  await until(p,'reviewing your booking')
  assert.deepEqual((await check(p,[])).calls, ['create-cake','checkout-status','checkout-start','checkout-status'])
  console.log('Explicit member import restored contact, time, consent and one coupon. Payment survived closure')

  for (const scenario of ['blocked','nolocks','disabled','offline']) {
    await reset(p,peer,origin)
    await p.goto(origin + '/cart?seed&' + scenario)
    if (scenario === 'offline') {
      await until(p,'Retry')
      assert.equal(await p.evaluate(() => !!document.querySelector('form,.au-picker,.au-action')),false)
      await snap(p)
      await p.evaluate(() => {
        mock.offline = false
        mock.disabled = true
        document.querySelector('.au-notice button').click()
      })
    }
    await checkout(p)
    await until(p,'unavailable')
    assert.ok(await p.evaluate(() => !document.querySelector('input[value=stripe]') && document.querySelector('input[value=transfer]').checked))
    assert.deepEqual((await check(p,[1],true)).calls,[])
  }
  for (const returned of ['success','cancel']) {
    await p.goto(origin+'/cart?checkout='+returned)
    await until(p,'No verified payment')
    assert.ok(await p.evaluate(() => !/Payment received|MOCK-|Resume payment|Send request/.test(document.body.innerText)))
    assert.deepEqual((await check(p,[1])).calls,[])
  }
  console.log('Blocked IndexedDB, absent locks, disabled card, offline retry and bare returns passed')

  await reset(p,peer,origin)
  await p.goto(origin+'/cart?seed')
  await checkout(p)
  await contact(p)
  await click(p,'input[value=stripe]','Choosing a card initially')
  await p.evaluate(() => { mock.disabled = true; mock.closedDates=['2027-01-15']; window.dispatchEvent(new Event('focus')) })
  await p.waitForSelector('.au-slot-warning')
  await chooseDifferent(p)
  assert.ok(await p.evaluate(() => !document.querySelector('input[value=transfer]').checked && document.querySelector('button[type=submit]').disabled))
  await submit(p)
  assert.deepEqual((await check(p,[1],true)).calls,[])
  await snap(p)
  await p.focus('input[value=transfer]')
  await p.press('input[value=transfer]', 'Space')
  await wait(p, () => document.querySelector('input[value=transfer]').checked)
  await p.evaluate(() => { mock.priceError = true })
  await submit(p)
  await until(p, 'Accept updated total')
  await wait(p, () => !!document.querySelector('button[type=submit]:disabled'))
  await submit(p)
  assert.deepEqual((await check(p,[1],true)).calls,['create-cake'])
  await click(p,'text=Accept updated total','Accepting the revised estimate')
  await p.evaluate(() => { mock.lostWrite = true })
  await submit(p)
  await until(p,'Check your order')
  await p.reload()
  await until(p,'Check your order')
  assert.deepEqual((await check(p,[1])).calls,[])
  console.log('Changed slot, loss of card eligibility, explicit transfer re-consent and lost response passed')
}

async function chooseDifferent(p) {
  await click(p,'.au-compact button[aria-haspopup=dialog]', 'Changing a blocked slot')
  await click(p,'[aria-label="2027-01-16"]', 'Choosing the next day')
  await click(p,'.au-picker .au-primary','Continuing to pickup times')
  await click(p,'.au-times button >> nth=2','Selecting another morning slot')
  await click(p,'.au-picker .au-primary','Confirming the new slot')
}

export async function concurrent(p, peer, origin) {
  await reset(p,peer,origin)
  await p.goto(origin + '/cart?seed')
  await checkout(p)
  await contact(p)
  await click(p,'input[value=stripe]','Selecting card in first tab')
  await peer.goto(origin+'/cart')
  await checkout(peer)
  await contact(peer)
  await click(peer,'input[value=stripe]','Selecting card in peer tab')
  // Moving between managed tabs can refocus either page. Each focus is
  // allowed one read-only status refresh, never another checkout start.
  for (const tab of [p,peer]) await tab.evaluate(() => {
    mock.focuses = 0
    window.addEventListener('focus', () => { mock.focuses++ })
  })
  await p.evaluate(() => { mock.waitCreate = true })
  await submit(p)
  await wait(p, () => !!mock.releaseCreate)
  await submit(peer)
  await p.evaluate(() => mock.releaseCreate())
  await wait(p, () => mock.redirects === 1)
  await until(peer,'Resume payment')
  const primary = await check(p,[1])
  const secondary = await check(peer,[1])
  assert.deepEqual(primary.calls.slice(0,3),['checkout-guest-access','create-cake','checkout-start'])
  assert.equal(primary.redirects,1)
  assert.equal(secondary.redirects,0)
  assert.equal(secondary.calls[0],'checkout-status')
  for (const [tab, count] of [[primary,3],[secondary,1]]) {
    const extra = tab.calls.slice(count)
    assert.ok(extra.length <= tab.focuses && extra.every(call => call === 'checkout-status'))
  }
  // Unload both documents and re-enter from the persistent store.
  await peer.goto(origin+'/fixture-reset')
  await p.goto(origin+'/fixture-reset')
  await p.goto(origin+'/cart?checkout=success&state=paid')
  await until(p,'reviewing your booking')
  assert.deepEqual((await check(p,[])).calls,['checkout-status'])
  await p.goto(origin+'/cart?state=partially_refunded')
  await until(p,'partially refunded')
  assert.equal(await p.evaluate(() => Object.values(localStorage).filter(v => v.includes('renewal-submitted')).length),1)
  console.log('Two simultaneous tabs created one attempt, recovered after unloading both and deducted once through refund')
}

export async function captureFlow(p,peer,origin,width,lang,directory) {
  assert.ok([360,390,430,768,1440].includes(width) && ['en','ko'].includes(lang))
  if (directory) assert.match(directory,/^\/tmp\/(?:au-checkout-p2-ego|au-menu-p25-ego\/step2)\/$/)
  const capture = async name => {
    await snap(p)
    const metrics = await p.evaluate(async section => {
      if (section === 'payment') document.querySelector('.au-payment').scrollIntoView({block:'center',behavior:'instant'})
      else if (section === 'transfer-details') document.querySelector('.bank-account-card').scrollIntoView({block:'center',behavior:'instant'})
      else if (section !== 'calendar' && section !== 'times') scrollTo({top:0,behavior:'instant'})
      await document.fonts.ready
      await Promise.all([...document.images].filter(img => img.getBoundingClientRect().top < innerHeight &&
        img.getBoundingClientRect().bottom > 0 && img.offsetWidth && img.getBoundingClientRect().right > 0 &&
        img.getBoundingClientRect().left < innerWidth && !img.closest('details:not([open])')).map(img => img.decode()))
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const main = document.querySelector('main')
      if (section === 'calendar' || section === 'times') {
        const body = main.querySelector('.au-picker-body')
        if (!body || body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1 ||
          !!body.querySelector('.au-calendar') !== (section === 'calendar') ||
          !!body.querySelector('.au-times') !== (section === 'times')) throw Error(section + ' step layout')
      }
      const address = '108 Reserve Road, Artarmon NSW 2064'
      if (!main.textContent.includes(address) || /Melrose Park|Bundil|14\/108/.test(main.innerText)) throw Error(section + ' pickup address')
      const street = main.querySelector('.au-address')
      if (['menu','location','pave','bag','checkout','review','paid'].includes(section)) {
        const bounds = street?.getBoundingClientRect()
        const button = main.querySelector('.au-compact > button, .au-location summary > span:last-child')
        if (street?.innerText !== address || !bounds?.height || bounds.left < 0 ||
          bounds.right > (button?.getBoundingClientRect().left ?? innerWidth) + 1 ||
          street.scrollWidth > street.clientWidth + 1) throw Error(section + ' address layout')
      }
      if (section === 'location' || section === 'checkout' || section === 'transfer') {
        const map = main.querySelector('a[href^="https://www.google.com/maps/"]')
        if (!map?.getClientRects().length || map.href !== 'https://www.google.com/maps/search/?api=1&query=108+Reserve+Road%2C+Artarmon+NSW+2064' ||
          map.target !== '_blank' || !map.relList.contains('noopener') || !map.relList.contains('noreferrer')) throw Error(section + ' map')
      }
      return [innerWidth,innerHeight,document.documentElement.scrollWidth,
        performance.getEntriesByType('resource').filter(e=>!e.name.startsWith(location.origin) && !e.name.startsWith('data:')).length,
        /Delivery|DEMO10|Recipient name|0421 567 776/.test(document.querySelector('main')?.innerText || ''),document.documentElement.lang]
    }, name)
    assert.deepEqual(metrics,[width,width<600?844:900,width,0,false,lang],name + ' ' + JSON.stringify(metrics))
    if (directory) await p.screenshot({path:directory+width+'-'+name+'-'+lang+'.png'})
  }
  await reset(p,peer,origin)
  await product(p,origin,width,lang,async name => {
    await capture(name)
    if (name === 'menu') {
      await click(p,'.au-location summary','Opening pickup details')
      await p.waitForSelector('.au-location[open] a')
      await capture('location')
      await click(p,'.au-location summary','Closing pickup details')
    }
  })
  await contact(p)
  await capture('payment')
  await submit(p)
  await wait(p, () => !!document.querySelector('.copy-button'))
  await capture('transfer')
  await capture('transfer-details')
  await reset(p,peer,origin)
  await p.goto(origin+'/cart?seed&change&lang='+lang)
  await input(p)
  await until(p,lang==='ko'?'금액 확인 후 결제':'Confirm total and pay')
  await capture('review')
  await click(p,'.au-card-status .au-primary','Confirming the changed amount')
  await wait(p, () => mock.redirects === 1)
  await p.goto(origin+'/cart?checkout=success&state=paid&lang='+lang)
  await until(p,lang==='ko'?'결제가 완료됐어요':'reviewing your booking')
  await capture('paid')
  console.log(directory ? 'Captured 11 screens' : 'Checked 11 screens',width,lang)
}
