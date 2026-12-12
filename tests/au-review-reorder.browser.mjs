// In a fresh Playwright CLI session open <local AU preview>/robots.txt,
// then run-code --filename tests/au-review-reorder.browser.mjs.
// All API calls are intercepted and only static loopback requests pass through.
async (page) => {
  const { origin, hostname } = new URL(page.url())
  const check = (value, message) => { if (!value) throw Error(message) }
  check(['127.0.0.1', 'localhost'].includes(hostname), 'Run against a local AU preview')
  const code = 'FOXKIWI7Q2MK', errors = [], writes = [], reviews = []
  let health = 'open', release
  const pendingResponse = new Promise(resolve => { release = resolve })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.text().includes(code)) errors.push('Coupon logged') })
  page.on('framenavigated', frame => { if (frame.url().includes(code)) errors.push('Coupon in navigation') })
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (request.url().includes(code)) errors.push('Coupon in request URL')
    const json = body => route.fulfill({ json: body })
    const success = result => json({ status: 'completed', responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result }) })
    const unavailable = () => json({ status: 'completed', responseStatusCode: 503, responseBody: '{"ok":false,"code":"SERVICE_UNAVAILABLE"}' })
    if (request.method() === 'POST' && /\/functions\/[^/]+\/executions$/.test(url.pathname)) {
      const { action, data } = JSON.parse(request.postDataJSON().body)
      if (action === 'load-invite') return success({ sourceType: 'cake', label: 'Test cake', experienceDate: '2026-12-04', hasPhoto: false })
      if (action === 'submit-review') {
        reviews.push(action)
        return success({ rewardPercent: 5, couponCode: code, couponExpiresAt: '2027-01-10T00:00:00Z' })
      }
      if (action === 'renewal-health') {
        if (health === 'waiting') await pendingResponse
        return health === 'failed' ? unavailable() : success({
          enabled: health === 'open', preordersEnabled: true, weekendApproved: true,
          contractVersion: 'au-renewal.2026-11.v3', pickupPolicyVersion: 'au-renewal-pickup.2026-10-14.v2',
        })
      }
      if (action === 'create-cake') { writes.push(data); return unavailable() }
      errors.push('Unexpected action ' + action)
      return unavailable()
    }
    if (/\/settings\/documents$/.test(url.pathname)) return json({ total: 0, documents: [] })
    if (/\/account$/.test(url.pathname)) return route.fulfill({ status: 401, json: { code: 401, message: 'Guest' } })
    if (url.origin === origin && ['GET', 'HEAD'].includes(request.method())) return route.continue()
    if (request.resourceType() === 'stylesheet') return route.fulfill({ contentType: 'text/css', body: '' })
    if (request.resourceType() === 'script') return route.fulfill({ contentType: 'text/javascript', body: '' })
    return route.abort()
  })
  await page.clock.setFixedTime(new Date('2026-12-12T00:00:00Z'))
  await page.addInitScript(() => {
    localStorage.setItem('au-cake-language', 'en')
    localStorage.setItem('vg-analytics-consent', 'granted')
    window.dataLayer = []
    window.gtag = (...values) => window.dataLayer.push(values)
  })
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
  const promo = page.locator('input[name=promo]')
  const submit = page.getByRole('button', { name: 'Send request', exact: true })
  const retry = page.getByRole('button', { name: 'Try again', exact: true })
  const checking = page.getByText('Checking online availability…')
  const closed = page.getByText(/Online requests for this selection are not open yet/)
  const verifyPrivate = async () => {
    const privateFlow = await page.evaluate(code => !JSON.stringify([window.dataLayer, localStorage, history.state]).includes(code), code)
    check(privateFlow, 'Coupon leaked into analytics, durable storage or browser history')
  }
  const orderAgain = async () => {
    await page.goto(origin + '/review#' + 'A'.repeat(43))
    await page.locator('.review-stars label').last().click()
    await page.locator('.review-form textarea').fill('A local fixture review.')
    await page.locator('.review-submit').click()
    await page.locator('.review-ticket a[href="/reserve"]').click()
    await page.waitForURL(origin + '/reserve')
    await page.locator('main.renewal-cart').waitFor()
    await verifyPrivate()
  }
  await orderAgain()
  await page.locator('.renewal-empty-bag a').click()
  await page.locator('main a[href="/cakes/pave-chocolate-cake"]').first().click()
  await page.getByRole('button', { name: 'Add to bag', exact: true }).click()
  await page.getByRole('link', { name: 'View bag', exact: true }).first().waitFor()
  await page.goto(origin + '/reserve')
  await page.waitForFunction(code => document.querySelector('input[name=promo]')?.value === code, code)
  check(await page.evaluate(code => !JSON.stringify(sessionStorage).includes(code), code), 'Pending code was not removed')
  await verifyPrivate()
  await page.reload()
  check(await promo.inputValue() === '', 'Coupon applied twice')
  health = 'failed'
  await orderAgain()
  await retry.waitFor()
  check(await promo.inputValue() === code, 'Direct handoff failed')
  check(await submit.isDisabled() && !await closed.isVisible(), 'Failed health displayed as closed')
  health = 'waiting'
  await retry.click()
  await checking.waitFor()
  check(await submit.isDisabled() && !await closed.isVisible(), 'Unchecked bag allowed submission or displayed as closed')
  health = 'closed'
  release()
  await closed.waitFor()
  check(await submit.isDisabled() && !await retry.isVisible(), 'Confirmed closure offers retry')
  health = 'failed'
  await page.reload()
  await retry.waitFor()
  await promo.fill('KEEP-MY-CODE')
  health = 'open'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await retry.waitFor({ state: 'hidden' })
  await checking.waitFor({ state: 'hidden' })
  await page.locator('.weekend-date-trigger').click()
  await page.getByRole('button', { name: /^2026-12-15/ }).click()
  await page.locator('.renewal-checkout select').selectOption('12:00')
  for (const [name, value] of Object.entries({ name: 'Local Buyer', phone: '0412345678', email: 'local@example.test' })) {
    await page.locator('input[name=' + name + ']').fill(value)
  }
  await page.locator('input[name=privacy]').check()
  health = 'failed'
  await submit.click()
  await retry.waitFor()
  check(writes.length === 0 && await submit.isDisabled(), 'Failed preflight sent an order')
  health = 'open'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await retry.waitFor({ state: 'hidden' })
  await checking.waitFor({ state: 'hidden' })
  check(await promo.inputValue() === 'KEEP-MY-CODE', 'Retry replaced the existing code')
  check(writes.length === 0 && await submit.isEnabled(), 'Recovery should enable an explicit submit only')
  await submit.click()
  await page.getByText('SERVICE_UNAVAILABLE', { exact: true }).waitFor()
  check(writes.length === 1 && writes[0].promoCode === 'KEEP-MY-CODE', 'Wrong submission payload')

  // A saved checkout's existing promo must win over a pending review handoff.
  await page.goto(origin + '/robots.txt')
  await page.evaluate(() => localStorage.clear())
  await orderAgain()
  await page.locator('.renewal-empty-bag').waitFor()
  const flow = await page.evaluate(() => {
    const flowId = crypto.randomUUID()
    const cart = JSON.stringify({ version: 1, lines: [{ lineId: 'cake', offerId: 'pave-cake', size: '6in', quantity: 1 }] })
    localStorage.setItem('verygood-au-renewal-cart-v1', cart)
    sessionStorage.setItem('verygood-au-customer-checkout-v1:' + flowId, JSON.stringify({
      version: 1, kind: 'renewal', cartOwner: 'guest', flowId, savedAt: Date.now(), returnTo: '/reserve',
      requestId: crypto.randomUUID(), form: { promo: 'MY-EXISTING-CODE' }, dirtyFields: ['promo'],
      checkoutContext: {}, cartSnapshot: [], cartSignature: cart,
    }))
    return flowId
  })
  await page.goto(origin + '/reserve?customerResume=' + flow)
  await page.waitForURL(origin + '/reserve')
  check(await promo.inputValue() === 'MY-EXISTING-CODE', 'Pending reward overwrote a restored promo')
  check(await page.evaluate(code => !JSON.stringify(sessionStorage).includes(code), code), 'Conflicting reward was retained')
  check(!errors.length && reviews.length === 3, 'Browser checks failed: ' + errors.join(', '))
  return { reviews: reviews.length, mockOrders: writes.length, errors }
}
