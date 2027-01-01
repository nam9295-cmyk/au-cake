// Run in an ego-browser nodejs round on a dedicated TaskSpace page:
// const { previewJourney } = await import('/absolute/path/to/tests/au-order-preview-journey.mjs')
// for (const width of [390, 1440]) console.log(await previewJourney(page, width, '/tmp/au-checkout-p1-ego'))
// In a separate final round finish the space with await task.finish({ keep: [] }).
export async function previewJourney(page, width, directory) {
  const base = 'http://127.0.0.1:5174/checkout-preview.html#/'
  const mobile = width === 390
  const height = mobile ? 844 : 900
  const screenshots = []
  const check = (condition, label) => { if (!condition) throw Error(label) }
  const observe = () => page.snapshot({ scope: 'full_page' })
  const click = async selector => {
    await page.click(selector)
    await observe()
  }
  const button = name => click('role:button[name="' + name + '"]')
  const see = text => page.waitForFunction(value => document.querySelector('main')?.innerText.toLowerCase().includes(value.toLowerCase()), text, { timeout: 4000 })
  const enter = async path => {
    await page.goto(base + path)
    await page.reload()
    await page.waitForSelector('main h1')
    await observe()
    check(await page.url() === base + path, 'Direct reload ' + path)
  }
  const panel = '.au-scenarios summary'
  const select = async (value, panelField = 'first') => {
    await click(panel)
    await page.selectOption('.au-scenarios label:' + panelField + '-of-type select', value)
    await observe()
    await click(panel)
  }
  const toggle = async name => {
    await click(panel)
    await button(name)
    await click(panel)
  }
  const language = async lang => {
    await click('.au-v02-actions ' + (mobile ? '.au-language-compact' : 'button[lang="' + lang + '"]'))
    await page.waitForSelector('.app-shell[lang="' + lang + '"]')
  }
  const show = async (selector = null) => {
    await page.evaluate(q => {
      if (q) document.querySelector(q).scrollIntoView({ block: 'center', behavior: 'instant' })
      else window.scrollTo(0, 0)
    }, selector)
    await observe()
  }
  const shot = async label => {
    await page.evaluate(async () => {
      await document.fonts.ready
      const visible = [...document.images].filter(img => {
        const rect = img.getBoundingClientRect()
        return !img.closest('details:not([open])') && img.checkVisibility() && rect.width && rect.top < innerHeight && rect.bottom > 0
      })
      await Promise.all(visible.map(img => img.decode()))
      await Promise.all(document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations === 1).map(a => a.finished.catch(() => {})))
    })
    const fits = await page.evaluate(([w,h]) => {
      const nodes = [document.documentElement, ...document.querySelectorAll('.au-picker-body, .au-action, .au-summary, .au-pave-sticky-order')]
      return innerWidth === w && innerHeight === h && nodes.every(el => el.scrollWidth <= el.clientWidth + 1)
    }, [width,height])
    check(fits, 'Overflow or wrong viewport on ' + label)
    if (directory) {
      const file = width + '-' + label + '.png'
      await page.screenshot({ path: directory + '/' + file })
      screenshots.push(file)
    }
  }

  let sharedShadow
  async function selected(selector, filled = false) {
    const styles = await page.evaluate(q => [...document.querySelectorAll(q)].map(node => {
      const css = getComputedStyle(node)
      return { shadow: css.boxShadow, border: css.borderTopColor, background: css.backgroundColor }
    }), selector)
    check(styles.length > 0, 'Expected a selection for ' + selector)
    for (const { shadow, border, background } of styles) {
      sharedShadow ??= shadow
      check(shadow === sharedShadow && shadow.includes('rgba(237, 197, 196, 0.') && !shadow.includes('inset'), selector + ' shadow ' + shadow)
      check(border === 'rgb(31, 90, 70)' && background === (filled ? border : 'rgb(255, 255, 255)'), selector + ' colours')
    }
  }
  const mode = '.au-modes label:has(:checked)'
  const payment = '.au-payment label:has(:checked)'
  const day = '.au-calendar-day[aria-pressed=true]'
  const time = '.au-times button[aria-pressed=true]'
  const verifyMonth = async (month, first) => {
    await page.waitForSelector('.weekend-calendar-header')
    const result = await page.evaluate(label => {
      const header = document.querySelector('.weekend-calendar-header')
      const days = [...document.querySelectorAll('.au-calendar-day')]
      return {
        label: header.querySelector('strong').textContent === label,
        min: header.querySelector('button').disabled,
        targets: days.length >= 28 && days.every(d => d.offsetWidth >= 44 && d.offsetHeight >= 44),
        columns: getComputedStyle(document.querySelector('.weekend-calendar-grid')).gridTemplateColumns.split(' ').length,
        top: header.getBoundingClientRect().top,
      }
    }, month)
    check(result.label && result.min === first && result.targets && result.columns === 7, month + JSON.stringify(result))
    return result.top
  }

  await page.goto(base + 'cakes')
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 })
  await page.cdp('Network.enable')
  await page.cdp('Runtime.enable')
  await page.cdp('Log.enable')
  await page.events()
  let requests = 0
  const audit = async () => {
    for (const { method, params } of await page.events()) {
      if (method === 'Network.requestWillBeSent') {
        const { url, method: verb } = params.request
        if (url.startsWith('data:')) continue
        requests++
        check(verb === 'GET' && url.startsWith('http://127.0.0.1:5174/') &&
          !/stripe|appwrite-client|node_modules\/.*appwrite|CartProvider|CustomerAccountProvider|useCardCheckout|analytics|\/src\/(main|App)\.tsx/i.test(url), verb + ' ' + url)
      }
      if (method === 'Network.responseReceived') check(params.response.status < 400, params.response.url)
      if (method === 'Runtime.exceptionThrown') throw Error(params.exceptionDetails.text)
      if (method === 'Log.entryAdded' && params.entry.level === 'error') throw Error(params.entry.text)
    }
  }
  const pave = 'cakes/pave-chocolate-cake'
  for (const [path, label] of [['cakes','menu'], [pave,'pave'], ['cart','bag'], ['reserve','checkout']]) {
    await enter(path)
    if (path === pave) {
      const layout = await page.evaluate(() => {
        const element = q => document.querySelector(q)
        const gallery = element('.au-pave-gallery-main')
        const thumbs = element('.au-pave-thumbnails')
        const active = thumbs.querySelector('[aria-pressed=true]')
        return {
          hero: gallery.offsetWidth, dots: getComputedStyle(active,'::after').width,
          thumb: thumbs.querySelector('img').offsetWidth, columns: getComputedStyle(thumbs).gridTemplateColumns.split(' ').length,
          sticky: getComputedStyle(element('.au-pave-purchase')).position,
          action: getComputedStyle(element('.au-pave-sticky-order')).position,
          radius: getComputedStyle(element('.cake-detail-option')).borderRadius,
        }
      })
      check(layout.radius === '0px' && (mobile ? layout.hero === width && layout.thumb === 0 && layout.dots === '16px' && layout.action === 'fixed'
        : layout.columns === 6 && layout.thumb > 0 && layout.sticky === 'sticky'), JSON.stringify(layout))
    }
    if (path === 'cart') {
      await see('A$37.00')
      check(await page.evaluate(() => document.querySelector('.au-total').getBoundingClientRect().bottom <
        document.querySelector('.au-action').getBoundingClientRect().top), 'Bag total must fit above the action')
    }
    if (path === 'reserve' && mobile) {
      await shot('checkout-collapsed')
      await click('.au-summary summary')
    }
    await shot(label + '-en')
    await language('ko')
    if (path === 'cart' || path === 'reserve') {
      await see('스모어스틱 · 6개입')
      await see('파베초콜릿 · 하트 통 100g')
    }
    await shot(label + '-ko')
    await language('en')
    if (path === 'cakes') {
      await selected(mode)
      await click('.au-modes label:last-child')
      await shot('menu-delivery-en')
      await selected(mode)
      await language('ko')
      await shot('menu-delivery-ko')
      await language('en')
    }
    if (path === pave) {
      await show('.au-pave-size-options')
      await shot('options-en')
      await selected('.au-pave-purchase .cake-detail-option.is-selected')
      await language('ko')
      await shot('options-ko')
      await language('en')
    }
    if (path === 'reserve') {
      await show('.au-payment')
      await shot('payment-en')
      await selected(payment)
      await click('.au-payment label:last-child')
      await shot('payment-transfer-en')
      await selected(payment)
      await language('ko')
      await show('.au-payment')
      await shot('payment-transfer-ko')
      await selected(payment)
      await language('en')
    }
    await audit()
  }

  await enter('cart')
  await button('Choose pickup time')
  const top = await verifyMonth('January 2027', true)
  check(await page.evaluate(() => document.querySelector('button[aria-label^="2027-01-07"]').disabled), 'Unavailable weekday')
  await shot('calendar-en')
  await selected('.au-picker ' + mode)
  await selected(day, true)
  check(await page.evaluate(() => !document.querySelector('.au-times')), 'Date step is calendar only')
  await button('Next')
  await button('9:00 am')
  await button('Back')
  await button('Next month')
  check(Math.abs(await verifyMonth('February 2027', false) - top) < 1, 'Month controls moved')
  check(await page.evaluate(() => document.querySelector('dialog footer .au-primary').disabled), 'Hidden choice cannot be applied')
  await click('button[aria-label="2027-02-12"]')
  await selected(day, true)
  await button('Next')
  await see('Available times')
  check(await page.evaluate(() => !document.querySelector('.au-calendar') &&
    document.querySelector('.au-picker-date').innerText.includes('Fri 12 Feb')), 'Time step shows chosen date')
  check(await page.evaluate(() => document.querySelector('dialog footer .au-primary').disabled &&
    !document.querySelector('.au-times [aria-pressed=true]')), 'New date must clear previous time')
  await button('9:30 am')
  await shot('february-en')
  await selected(time, true)
  await button('Apply')
  await see('Fri 12 Feb · 9:30 am')
  await shot('february-bag')
  await language('ko')
  await button('변경')
  await verifyMonth('2027년 2월', false)
  await shot('february-ko')
  await selected(day, true)
  await button('다음')
  await selected(time, true)
  await button('날짜 변경')
  await button('다음 달')
  await verifyMonth('2027년 3월', false)
  await click('button[aria-label="2027-03-12"]')
  await button('다음')
  await button('10:30')
  await shot('times-ko')
  await button('이전')
  await button('취소')
  await see('09:30')
  await language('en')
  for (const close of ['Close', 'Escape']) {
    await button('Change')
    await verifyMonth('February 2027', false)
    await button('Previous month')
    await verifyMonth('January 2027', true)
    await click('button[aria-label="2027-01-08"]')
    await button('Next')
    await button('10:30 am')
    if (close === 'Close') await button('Close')
    else await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('.au-picker'))
    await observe()
    await see('Fri 12 Feb · 9:30 am')
  }
  await audit()

  await enter(pave)
  await button('Next product photo')
  check(await page.evaluate(() => document.querySelector('.au-pave-thumbnails [aria-pressed=true]').ariaLabel === 'Photo 2'), 'Next photo')
  await button('Previous product photo')
  await click('loc=role:button[name*="6 inch serves"]')
  await click('loc=role:button[name*="Fresh Strawberries"]')
  await button('Check pickup times')
  await button('Next')
  await button('10:30 am')
  await shot('picker')
  await selected(time, true)
  await button('Apply')
  await see('Fri 8 Jan · 10:30 am')
  check(await page.evaluate(() => document.querySelector('.au-pave-photo-labels').innerText.includes('Fri 8 Jan · 10:30 am')), 'Pickup label')
  await show()
  await shot('pave-selected')
  const extras = '.au-pave-purchase details:first-of-type > summary'
  await click(extras)
  await click('button[aria-label*="Cream"][aria-label$="increase"]')
  await show('.renewal-extras-grid')
  await shot('extras')
  await selected('.renewal-extra-card.is-selected')
  await click(extras)
  await see('+A$6.65')
  await see('AUD 99.65')
  const action = mobile ? '.au-pave-sticky-order' : '.au-detail-purchase'
  await click(action + ' button')
  await see('View bag · A$99.65')
  check(await page.evaluate(() => [...document.querySelectorAll('.au-pave-order-button')].filter(n => n.offsetWidth).length === 1), 'Only one bag action')
  await show('.au-pave-purchase .renewal-stepper-field')
  await shot('pave-added')
  await show('.au-pave-hook')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.au-pave-hook')).opacity === '1')
  await shot('story')
  await click(action + ' a')
  await see('Your bag')
  await click('.au-line:first-child .au-tools button.au-text:first-of-type')
  await see('Save changes')
  await click('loc=role:button[name*="Basic Included"]')
  await click(action + ' button')
  await see('Checkout · A$81.65')
  check(await page.evaluate(() => document.querySelectorAll('.au-line').length === 2 && !!document.querySelector('.au-linked')), 'Edit in place')
  await audit()

  // Start from a non-empty bag to distinguish the selection subtotal from the bag total.
  await enter('cart')
  await click('.au-bag a[href="#/cakes"]')
  await page.waitForSelector('.au-cakes')
  await observe()
  await click('.au-cakes a[href="#/cakes/chocolate-mochi"]')
  await see('Flavours')
  await button('Strawberry increase')
  const packaging = '.au-pave-purchase details:last-of-type > summary'
  await click(packaging)
  await click('.renewal-check input')
  await click(packaging)
  await see('Individually wrapped +A$1.00')
  await see('AUD 19.00')
  await show('.mochi-flavours')
  await shot('mochi-flavours')
  await selected('.mochi-flavour.is-selected')
  await show(packaging)
  await shot('packaging')
  await click(action + ' button')
  await see('View bag · A$56.00')
  await click(action + ' a')
  await see('Your bag')
  await button('Increase Strawberry')
  await see('A$66.50')
  await button('Decrease Strawberry')
  await see('A$56.00')
  await audit()

  await enter('cart')
  await button('Choose pickup time')
  check(await page.evaluate(() => document.activeElement.ariaLabel === 'Close'), 'Dialog focus')
  await page.keyboard.press('Tab')
  check(await page.evaluate(() => !!document.activeElement.closest('dialog')), 'Dialog tab order')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement.textContent === 'Choose pickup time')
  await observe()
  await select('Lead time')
  await button('Check pickup times')
  await button('Next')
  await button('10:30 am')
  await button('Apply')
  await see('Checkout · A$37.00')
  check(await page.url() === base + 'cart', 'Applying a time must not navigate')
  await toggle('Add mochi')
  await see('24 hours')
  await shot('mochi-conflict')
  await button('Change')
  await button('Next')
  check(await page.evaluate(() => document.querySelector('.au-times [aria-pressed=true]')?.textContent === '2:00 pm'), 'Proposed alternative')
  await button('Back')
  await button('Cancel')
  await see('Fri 8 Jan · 10:30 am')
  await toggle('Remove mochi')
  await select('Cut-off')
  await toggle('19:59 → 20:00')
  await see('12:00 pm')
  await shot('cutoff')

  await select('Delivery')
  await button('Check delivery area')
  const postcode = '.au-delivery input[inputmode=numeric]'
  await page.fill(postcode, '2000')
  await observe()
  await button('Check area')
  await see('Delivery is unavailable')
  await shot('delivery-ineligible')
  await button('Switch to pickup')
  await button('Next')
  await button('Apply')
  await see('Checkout · A$37.00')
  await button('Change')
  await click('.au-picker .au-modes label:last-child')
  await page.fill('.au-delivery label:first-child input', 'Chatswood')
  await page.fill(postcode, '2067')
  await observe()
  await button('Check area')
  await page.fill('.au-delivery label:nth-of-type(3) input', 'Example venue')
  await page.selectOption('.au-delivery select', { index: 1 })
  await observe()
  await shot('delivery-eligible')
  await button('Apply')
  await see('Checkout · A$45.00')
  await shot('delivery-bag')
  await click('.au-bag a[href="#/cakes"]')
  await page.waitForSelector('.au-cakes')
  await observe()
  await click('.au-cakes a[href="#/cakes/pave-chocolate-cake"]')
  await see('Delivery · Chatswood 2067')
  check(await page.evaluate(() => document.querySelector('.au-pave-photo-labels').innerText.includes('Delivery · Chatswood 2067')), 'Delivery label')
  await shot('pave-delivery')
  await click('.au-v02-actions .au-v02-bag')
  await see('Checkout · A$45.00')
  await button('Change')
  await click('.au-picker .au-modes label:first-child')
  await button('Next')
  await button('Apply')
  await button('Checkout · A$37.00')
  await see('Contact')
  await button('Sign in to fill your details')
  await page.fill('[name=email]', 'guest@example.invalid')
  await page.evaluate(() => history.back())
  await see('Your bag')
  await observe()
  await page.evaluate(() => history.forward())
  await see('Contact')
  await observe()
  await select('Offline')
  await shot('offline')
  await button('Retry')
  const email = () => page.evaluate(() => document.querySelector('[name=email]').value)
  check(await email() === 'guest@example.invalid', 'Contact should survive history and retry')
  await click('[name=privacy]')
  await select('Price changed', 'last')
  await button('Continue to Stripe · A$35.00')
  await see('Accept the revised total')
  await show('.au-change')
  await shot('price-consent')
  await click('[name=acceptedPrice]')
  await button('Continue to Stripe · A$35.00')
  await button('Simulate interruption')
  check(await page.evaluate(() => !document.querySelector('main').innerText.includes('Continue to Stripe')), 'Duplicate payment')
  await button('Check status again')
  await see('Payment received')
  await see('Awaiting store confirmation')
  for (const name of ['Cancelled', 'Expired']) {
    await select(name, 'last')
    await button('Return to checkout')
    check(await email() === 'guest@example.invalid', 'Contact recovery')
  }
  await select('Transfer', 'last')
  await button('Send request · A$37.00')
  await see('Transfer reference')
  await shot('transfer')
  await select('Closed')
  await see('1 Jan 2027')
  check(await page.evaluate(() => !document.querySelector('main form, main dialog')), 'Closed checkout')
  await shot('closed')
  await toggle('Reset')
  check(await email() === '', 'Reset')
  check(await page.url() === base + 'reserve', 'Unexpected redirection')
  await audit()
  check(requests > 0, 'Missing network events')
  return { width, requests, screenshots }
}
