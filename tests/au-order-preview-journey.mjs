// Run with an isolated Playwright page and the loopback Vite server. No storefront credentials needed.
export async function previewJourney(page) {
  const base = 'http://127.0.0.1:5174/checkout-preview.html#/'
  const requests = []
  const errors = []
  const onRequest = request => requests.push(request.method() + ' ' + request.url())
  const onError = error => errors.push(error.message)
  const onConsole = message => { if (message.type() === 'error') errors.push(message.text()) }
  const onResponse = response => { if (response.status() >= 400) errors.push(response.url()) }
  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('pageerror', onError)
  page.on('console', onConsole)
  const check = (condition, label) => { if (!condition) throw Error(label) }
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
  const see = text => page.locator('main').getByText(text, { exact: false }).first().waitFor()
  const panel = page.getByText('Preview only · No orders or payments')
  const select = async (name, value) => {
    await panel.click()
    await page.getByRole('combobox', { name }).selectOption(value)
    await panel.click()
  }
  const toggle = async name => {
    await panel.click()
    await button(name).click()
    await panel.click()
  }
  const enter = async hash => {
    await page.goto(base + hash)
    await page.reload()
    await page.locator('main').waitFor()
  }
  const fit = async label => {
    const fits = await page.evaluate(() => {
      const nodes = [document.documentElement, ...document.querySelectorAll('.au-picker-body, .au-action, .au-summary')]
      return nodes.every(el => el.scrollWidth <= el.clientWidth + 1)
    })
    check(fits, 'Overflow on ' + label)
  }
  try {
    for (const hash of ['cakes', 'cakes/pave-chocolate-cake', 'cart', 'reserve']) {
      await enter(hash)
      for (const width of [360, 390, 430, 768, 1440]) {
        await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
        await fit(hash + ' EN ' + width)
        await toggle('KO')
        await fit(hash + ' KO ' + width)
        await toggle('EN')
      }
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await enter('cart')
    const total = await page.locator('.au-total').boundingBox()
    const bar = await page.locator('.au-action').boundingBox()
    check(total.y + total.height < bar.y && bar.y + bar.height <= 845, 'Bag total and action must fit')
    await button('Choose pickup time').click()
    check(await button('Close').evaluate(el => el === document.activeElement), 'Dialog focus')
    await page.keyboard.press('Tab')
    check(await page.evaluate(() => !!document.activeElement.closest('dialog')), 'Dialog tab order')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement.textContent === 'Choose pickup time')
    await select('Scenario', 'Lead time')
    await button('Check pickup times').click()
    await button('10:30 am').click()
    await button('Apply').click()
    await see('Checkout · A$37.00')
    check(page.url() === base + 'cart', 'Applying a time must not navigate')
    await toggle('Add mochi')
    await see('24 hours')
    await button('Change').click()
    check(await button(/2:00 pm/).getAttribute('aria-pressed') === 'true', 'Proposed alternative')
    await button('Cancel').click()
    await see('Fri 8 Jan · 10:30 am')
    await toggle('Remove mochi')
    await select('Scenario', 'Cut-off')
    await toggle('19:59 → 20:00')
    await see('12:00 pm')
    await select('Scenario', 'Delivery')
    await button('Check delivery area').click()
    await page.getByRole('textbox', { name: 'Postcode' }).fill('2000')
    await button('Check area').click()
    await see('Delivery is unavailable')
    await button('Switch to pickup').click()
    await button('Apply').click()
    await see('Checkout · A$37.00')
    await button('Change').click()
    await page.getByRole('radio', { name: 'Delivery' }).check()
    await page.getByRole('textbox', { name: 'Suburb' }).fill('Chatswood')
    await page.getByRole('textbox', { name: 'Postcode' }).fill('2067')
    await button('Check area').click()
    await page.getByRole('textbox', { name: /Address/ }).fill('Example venue')
    await page.getByRole('combobox', { name: /Delivery window/ }).selectOption({ index: 1 })
    await button('Apply').click()
    await see('Checkout · A$45.00')
    await button('Change').click()
    await page.getByRole('radio', { name: 'Pickup' }).check()
    await button('Apply').click()
    await button('Checkout · A$37.00').click()
    await button('Sign in to fill your details').click()
    const email = page.locator('[name=email]')
    await email.fill('guest@example.invalid')
    await page.goBack()
    await see('Your bag')
    await page.goForward()
    await see('Contact')
    await select('Scenario', 'Offline')
    await button('Retry').click()
    check(await email.inputValue() === 'guest@example.invalid', 'Contact should survive history and retry')
    await page.locator('[name=privacy]').check()
    await select('Payment preview', 'Price changed')
    await button('Continue to Stripe · A$35.00').click()
    await see('Accept the revised total')
    await page.locator('[name=acceptedPrice]').check()
    await button('Continue to Stripe · A$35.00').click()
    await button('Simulate interruption').click()
    check(await button(/Continue to Stripe/).count() === 0, 'Duplicate payment')
    await button('Check status again').click()
    await see('Payment received')
    await see('Awaiting store confirmation')
    for (const name of ['Cancelled', 'Expired']) {
      await select('Payment preview', name)
      await button('Return to checkout').click()
      check(await email.inputValue() === 'guest@example.invalid', 'Contact recovery')
    }
    await select('Payment preview', 'Transfer')
    await button('Send request · A$37.00').click()
    await see('Transfer reference')
    await select('Scenario', 'Closed')
    await see('1 Jan 2027')
    check(await page.locator('form,dialog').count() === 0, 'Closed checkout')
    await toggle('Reset')
    check(await email.inputValue() === '', 'Reset')
    check(page.url() === base + 'reserve', 'Unexpected redirection')
    const unexpected = requests.filter(url => !url.startsWith('GET http://127.0.0.1:5174/') ||
      /stripe|appwrite-client|CartProvider|CustomerAccountProvider|useCardCheckout|analytics|\/src\/(main|App)\.tsx/i.test(url))
    check(!errors.length && !unexpected.length, JSON.stringify({ errors, unexpected }))
    return { requests: requests.length, errors, unexpected }
  } finally {
    page.off('request', onRequest)
    page.off('response', onResponse)
    page.off('pageerror', onError)
    page.off('console', onConsole)
  }
}
