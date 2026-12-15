// Run from ego-browser nodejs with two managed test pages and a fresh origin
// printed by node tests/au-card-browser.mjs. Never navigate to a provider.
import assert from 'node:assert/strict'

const until = (p, text) => p.waitForFunction(
  word => document.body.innerText.toLowerCase().includes(word.toLowerCase()), text, { timeout: 5000 })
const wait = (p, fn) => p.waitForFunction(fn, undefined, { timeout: 5000 })
const size = (p, width) => p.cdp('Emulation.setDeviceMetricsOverride',
  { width, height: width < 600 ? 844 : 900, mobile: width < 600, deviceScaleFactor: 1 })

async function check(p, quantities, bank = false) {
  const state = await p.evaluate(() => ({
    bank: /PayID|BSB|계좌|이체|입금|bank transfer|transfer reference/i.test(document.querySelector('main').innerText),
    calls: mock.calls.filter(action => action !== 'renewal-health'),
    redirects: mock.redirects, invalidAuth: mock.invalidAuth, second: mock.secondAttempt,
    quantities: mock.quantities, overflow: document.documentElement.scrollWidth > innerWidth + 1,
    leak: JSON.stringify([localStorage, sessionStorage, location.href, document.body.innerText]).includes('G'.repeat(43)),
  }))
  assert.equal(state.bank, bank)
  assert.ok(!state.leak && !state.invalidAuth && !state.overflow)
  if (quantities) assert.deepEqual(state.quantities, quantities)
  return state
}

async function input(p, card = true) {
  await p.waitForSelector('input[value=stripe]', { timeout: 5000 })
  await p.fill('input[name=name]', 'Test Name')
  await p.fill('input[name=phone]', '0491570006')
  await p.fill('input[name=email]', 'test@example.invalid')
  await p.click('.weekend-date-trigger', { label: 'Opening pickup calendar' })
  await p.click('button[aria-label^="2026-12-18"]', { label: 'Choosing fixture pickup date' })
  await p.selectOption('select', { index: 1 })
  await p.click('input[name=privacy]', { label: 'Accepting mock order consent' })
  if (card) await p.click('input[value=stripe]', { label: 'Selecting card payment' })
  await check(p, [1], !card)
  await p.evaluate(() => {
    const form = document.querySelector('form.renewal-checkout')
    form.requestSubmit()
    form.requestSubmit()
  })
}

export async function interrupt(p, origin) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  await p.goto(origin + '/cart?user=b')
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
  await p.goto(origin + '/cart?change')
  await input(p)
  await until(p, 'Confirm total and pay')
  const review = await check(p, [1])
  assert.equal(review.redirects, 0)
  assert.deepEqual(review.calls, ['checkout-guest-access', 'create-cake'])
  await until(p, 'AUD 57.00')
  await p.click('text=Confirm total and pay', { label: 'Confirming revised test total' })
  await wait(p, () => mock.redirects === 1)
  await p.evaluate(() => mock.add())
  await check(p, [2, 1])
  await size(p, 390)
  await p.goto(origin + '/cart?checkout=cancel&lang=ko')
  await until(p, '이어서 결제하기')
  await check(p, [2, 1])
  await p.click('text=이어서 결제하기', { label: 'Resuming the existing session' })
  await wait(p, () => mock.redirects === 1)
  assert.ok(!(await check(p)).calls.includes('checkout-retry'))
  for (const [state, text] of [['unknown', 'Checking your payment'], ['uncertain', 'Checking your payment'], ['needs_reconciliation', 'contact the store'], ['expired', 'Try payment again']]) {
    await p.goto(origin + '/cart?checkout=success&state=' + state)
    await wait(p, () => mock.calls.includes('checkout-status'))
    await until(p, text)
    if (state !== 'expired') assert.ok(!await p.evaluate(() => /Resume payment|Try payment again/.test(document.body.innerText)))
    assert.equal((await check(p, [2, 1])).redirects, 0)
  }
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
  await p.goto(origin + '/cart?user=a&checkout=cancel')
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
      await p.fill('.lookup-form input:not([inputmode])', 'MOCK-AU-1234')
      await p.fill('.lookup-form input[inputmode=tel]', '0491570006')
      await p.click('.lookup-form button', { label: 'Verifying card lookup details' })
      await p.waitForSelector('.result-panel', { timeout: 5000 })
      await check(p)
    }
  }
  await p.goto(origin + '/cart?user=b&disabled')
  await until(p, 'PayID')
  assert.equal(await p.evaluate(() => !!document.querySelector('input[value=stripe]')), false)
  await p.goto(origin + '/cart?user=b&checkout=success')
  await until(p, 'Checking your payment')
  assert.deepEqual((await check(p, [1])).calls, [])
  await p.goto(origin + '/cart?user=c&transfer')
  await input(p, false)
  await until(p, 'Request received')
  await check(p, [], true)
  console.log('Eight lookup variants, disabled flag, untrusted query and immediate transfer cleanup passed')
  await interrupt(p, origin)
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
  await p.click('tbody tr:nth-child(' + (texts.findIndex(text => text.includes('부분 환불')) + 1) + ') button', { label: 'Opening partial refund details' })
  await until(p, '결제 내역 대조')
  const drawer = () => p.evaluate(() => document.querySelector('.drawer-backdrop').innerText)
  assert.match(await drawer(), /35\.00.*25\.00/)
  assert.doesNotMatch(await drawer(), /입금상태|PayID|BSB|Booking receipt|환불 실행/)
  await p.fill('.drawer-backdrop textarea', 'fixture memo')
  await p.click('text=예약 수정 저장', { label: 'Saving only test memo' })
  await wait(p, () => mock.calls.includes('admin-checkout-update'))
  await p.click('text=결제 내역 대조', { label: 'Comparing simulated refund totals' })
  await wait(p, () => document.querySelector('.drawer-backdrop')?.innerText.includes('전액 환불'))
  assert.match(await drawer(), /60\.00.*0\.00/)
  console.log('Admin list, detail, protected memo and reconciliation passed')
  for (const [state, label] of [['partially_refunded','partially refunded'], ['refunded','fully refunded'], ['expired','has expired']]) {
    await p.goto(origin + '/cart')
    await input(p)
    await wait(p, () => mock.redirects === 1)
    await p.goto(origin + '/cart?state=' + state)
    await until(p, label)
    await check(p, [1])
    await p.click('text=Back to your bag', { label: 'Returning without removing items' })
    await until(p, 'PayID')
    await check(p, [1], true)
    await p.reload()
    await until(p, 'PayID')
    await check(p, [1], true)
    console.log(state, 'dismissal retained the item')
  }
  for (const lang of ['ko','en']) for (const state of ['partially_refunded','refunded']) {
    await size(p, lang === 'ko' ? 390 : 1366)
    await p.goto(origin + '/lookup?state=' + state + '&lang=' + lang)
    await p.fill('.lookup-form input:not([inputmode])', 'MOCK-AU-1234')
    await p.fill('.lookup-form input[inputmode=tel]', '0491570006')
    await p.click('.lookup-form button', { label: 'Checking customer refund copy' })
    await until(p, lang === 'ko' ? '환불' : 'refunded')
    await check(p)
  }
  console.log('Korean and English customer refund lookups passed')
}
