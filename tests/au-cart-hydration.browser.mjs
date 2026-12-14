// Open /robots.txt on an account-enabled local AU build in Playwright CLI,
// then run-code --filename tests/au-cart-hydration.browser.mjs.
async (page) => {
  const { origin, hostname } = new URL(page.url())
  const check = (ok, message) => { if (!ok) throw Error(message) }
  check(['127.0.0.1', 'localhost'].includes(hostname), 'Use a local AU preview')
  const product = '/cakes/chocolate-cupcakes?offer=cupcake-dozen&finish=chocolate-buttercream'
  const user = { $id: 'cart-test', status: true, email: 'cart@example.test', prefs: {} }
  const saved = { version: 1, lines: [{ lineId: 'saved', offerId: 'pave-cake', size: '6in', quantity: 1 }] }
  const errors = []
  for (const [member, withKeepsake] of [[false, false], [true, false], [false, true], [true, true]]) {
    const keepsake = member ? 'cotton-pouch' : 'hogirl-keyring'
    const name = 'verygood-au-renewal-cart-v1' + (member ? ':user:' + user.$id : '')
    const context = await page.context().browser().newContext({
      serviceWorkers: 'block', viewport: { width: 390, height: 844 },
      storageState: { cookies: [], origins: [{ origin, localStorage: [{ name, value: JSON.stringify(saved) }] }] },
    })
    const tab = await context.newPage()
    tab.setDefaultTimeout(6000)
    tab.on('pageerror', error => errors.push(error.message))
    let release, signedIn = member
    const gate = new Promise(resolve => { release = resolve })
    const account = r => r.method() === 'GET' && new URL(r.url()).pathname.endsWith('/account')
    await context.route('**/*', async route => {
      const r = route.request(), url = new URL(r.url())
      const headers = {
        'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Headers': r.headers()['access-control-request-headers'] || '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      }
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (account(r)) {
        await gate
        return route.fulfill(signedIn ? { headers, json: user } : { status: 401, headers, json: { code: 401, message: 'Guest' } })
      }
      if (url.pathname.endsWith('/account/sessions/current')) {
        return route.fulfill({ headers, json: { userId: user.$id, expire: '2099-01-01T00:00:00Z' } })
      }
      if (url.pathname.endsWith('/settings/documents')) return route.fulfill({ headers, json: { documents: [], total: 0 } })
      if (url.pathname.endsWith('/executions')) {
        const { action } = JSON.parse(r.postDataJSON().body)
        if (action !== 'renewal-health') errors.push('Unexpected action ' + action)
        return route.fulfill({ headers, status: 503, json: { code: 503 } })
      }
      if (url.origin === origin && ['GET', 'HEAD'].includes(r.method()) && !url.pathname.startsWith('/appwrite/')) return route.continue()
      return route.abort()
    })
    try {
      await Promise.all([tab.waitForRequest(account), tab.goto(origin + product, { waitUntil: 'domcontentloaded' })])
      const success = tab.locator('.renewal-options a[href="/cart"]')
      const regular = tab.locator('.renewal-options .au-pave-order-button')
      const sticky = tab.locator('.au-pave-sticky-order .au-pave-order-button')
      await (member ? sticky : regular).click()
      check(!await success.count(), 'Displayed success before resolving the bag owner')
      check(await regular.isDisabled() && await sticky.isDisabled(), 'Allowed duplicate click during restore')
      const quick = tab.locator('.keepsake-card').filter({ has: tab.locator('a[href="/keepsakes/' + keepsake + '"]') })
      if (withKeepsake) {
        await quick.locator('button').click()
        check(await quick.locator('button').isDisabled(), 'Allowed duplicate quick add during restore')
        check(!await quick.locator('a[href="/cart"]').count(), 'Confirmed keepsake before restore')
      }
      release()
      await (withKeepsake ? quick.locator('a[href="/cart"]') : success).click()
      const verifyBag = async () => {
        const lines = tab.locator('.renewal-bag > li')
        await lines.nth(withKeepsake ? 2 : 1).waitFor()
        const text = await lines.allInnerTexts()
        if (withKeepsake) check(text.some(t => member ? /Cotton Pouch.*AUD 3\.00/.test(t) : /Hogirl.*AUD 5\.00/.test(t)), 'Lost keepsake during restore')
        check(text.length === (withKeepsake ? 3 : 2) && text.some(t => t.includes('Pavé')), 'Lost or duplicated a saved line')
        check(text.some(t => /Chocolate Buttercream.*12 pieces.*AUD 73\.00/.test(t)), 'Lost or duplicated cupcake selection')
      }
      await verifyBag()
      await tab.reload()
      await verifyBag()
      signedIn = !member
      await tab.reload()
      await tab.locator('.renewal-empty-bag').waitFor()
      check(!await tab.locator('.renewal-bag > li').count(), 'Cart crossed accounts')
      if (!member) {
        signedIn = false
        await tab.addInitScript(() => {
          const write = Storage.prototype.setItem
          Storage.prototype.setItem = function (key, value) {
            if (!key.startsWith('verygood-au-cart-events-v1:')) write.call(this, key, value)
          }
        })
        await tab.goto(origin + product)
        await regular.click()
        await tab.locator('.renewal-options [role=alert]').filter({ hasText: /could not be updated/ }).waitFor()
        check(!await success.count() && !await tab.locator('.au-pave-view-order').count(), 'Confirmed a discarded write')
        await quick.locator('button').click()
        await quick.getByRole('status').filter({ hasText: /Could not save/ }).waitFor()
        check(!await quick.locator('a[href="/cart"]').count(), 'Confirmed a discarded keepsake')
        await tab.goto(origin + '/cart')
        await verifyBag()
      }
    } finally {
      release()
      await context.close()
    }
  }
  check(!errors.length, errors.join(', '))
  return { guest: true, member: true, reload: true, isolated: true, discardedWrite: true, keepsakes: true }
}
