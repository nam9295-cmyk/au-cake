import test from 'node:test'
import assert from 'node:assert/strict'
import * as menu from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { readRenewalDocument } from '../appwrite-functions/reservation-api/src/au-renewal-reader.js'
import { buildRenewalOrderData } from '../appwrite-functions/reservation-api/src/au-renewal-storage.js'
import { createCake } from '../appwrite-functions/reservation-api/src/main.js'
import { checkoutDb, options } from './fixtures/au-checkout-database.mjs'
import history from './fixtures/au-renewal-v3-menu.json' with { type: 'json' }

const v3 = 'au-renewal.2026-11.v3'
const v4 = 'au-renewal.2026-12.v4'
const cake = (offerId, size, finish = 'basic') => ({ lineId: 'cake', offerId, size, finish, quantity: 1 })
const quote = line => menu.priceRenewalOrder([line])

test('only the December menu writes new orders, and all four policy versions are readable', () => {
  assert.equal(menu.RENEWAL_CONTRACT, v4)
  for (const v of [v4, v3, 'au-renewal.2026-10.v2', 'au-renewal.2026-10.v1']) assert.ok(menu.isRenewalContract(v))
  for (const [id, six, eight] of [['pave-cake',7500,10700], ['brownie-whole',8200,11700]]) {
    assert.equal(menu.RENEWAL_OFFERS[id].price, six)
    assert.deepEqual(menu.RENEWAL_OFFERS[id].sizes, { '6in': six, '8in': eight })
  }
})

for (const [id, base, berries, six, eight, en, ko] of [
  ['pave-cake', 'basic', false, 7500, 10700, 'Pavé Ganache', '파베 가나슈'],
  ['pave-cake', 'basic', true, 9300, 13700, 'Pavé Ganache', '파베 가나슈'],
  ['pave-cake', 'chocolate-buttercream', false, 7500, 10700, 'Chocolate Buttercream', '초코 버터크림'],
  ['pave-cake', 'chocolate-buttercream', true, 9300, 13700, 'Chocolate Buttercream', '초코 버터크림'],
  ['pave-cake', 'chocolate-whipped-cream', false, 7500, 10700, 'Chocolate Whipped Cream', '초코 생크림'],
  ['pave-cake', 'chocolate-whipped-cream', true, 9300, 13700, 'Chocolate Whipped Cream', '초코 생크림'],
  ['brownie-whole', 'basic', false, 8200, 11700, 'Classic', '클래식'],
  ['brownie-whole', 'vanilla-fresh-cream', false, 9200, 13200, 'Vanilla Whipped Cream', '바닐라 생크림'],
  ['brownie-whole', 'vanilla-fresh-cream', true, 10700, 15700, 'Vanilla Whipped Cream', '바닐라 생크림'],
]) {
  const finish = !berries ? base : base === 'basic' ? 'fresh-strawberries' : base + '-strawberries'
  for (const [size, cents] of [['6in', six], ['8in', eight]]) {
    test(`v4 ${id} ${size} ${finish} costs ${cents} cents`, () => {
      const priced = quote({ ...cake(id, size, finish), quantity: 2 })
      const [line] = priced.lines
      assert.equal(line.unitPriceCents, cents)
      assert.equal(priced.totalPriceCents, cents * 2)
      assert.equal(line.selection.finish, finish)
      assert.equal(line.selection.chocolateType, undefined)
      assert.equal(menu.encodeRoundFinish(id, base, berries), finish)
      assert.deepEqual(menu.decodeRoundFinish(id, finish), { finishBase: base, strawberries: berries })
      for (const [language, label, fruit] of [['en', en, 'Fresh Strawberries'], ['ko', ko, '생딸기']]) {
        const summary = menu.renewalLineSummary(line, { language })
        assert.ok(summary.includes(label), summary)
        assert.equal(summary.includes(fruit), berries)
      }
    })
  }
}

for (const [offerId, finish, cents, chocolateType] of [
  ['pound-cake', 'basic', 4500],
  ['pound-cake', 'extra-chocolate', 5200, 'dark'],
  ['pound-cake', 'extra-chocolate', 5200, 'milk'],
  ['pound-cake', 'vanilla-fresh-cream', 5500],
  ['cupcake-half-dozen', 'basic', 3100],
  ['cupcake-half-dozen', 'chocolate-buttercream', 4100],
  ['cupcake-half-dozen', 'vanilla-fresh-cream', 3600],
  ['cupcake-dozen', 'basic', 5500],
  ['cupcake-dozen', 'chocolate-buttercream', 7300],
  ['cupcake-dozen', 'vanilla-fresh-cream', 6400],
  ['brownie-loaf', 'basic', 5800],
  ['brownie-loaf', 'vanilla-fresh-cream', 6800],
]) {
  test(`v4 ${offerId} ${finish} ${chocolateType ?? ''} costs ${cents} cents`, () => {
    const priced = quote({ lineId: 'box', offerId, quantity: 1, finish, chocolateType })
    assert.equal(priced.totalPriceCents, cents)
    assert.equal(priced.lines[0].selection.finish, finish)
    assert.equal(priced.lines[0].selection.chocolateType, chocolateType)
  })
}

test('retired offers and sizes are unavailable even in local preview', () => {
  for (const localPreview of [true, false]) {
    for (const id of ['pave-cake', 'brownie-whole']) {
      for (const size of ['4in', '10in']) {
        assert.throws(() => menu.priceRenewalOrder([cake(id, size)], { localPreview }), /INVALID_SIZE/)
        assert.throws(() => menu.wholeCakeToppingSurchargeCents(id, size, 'basic'))
      }
    }
    for (const id of ['brownie-cupcakes-6', 'brownie-cupcakes-12']) {
      assert.throws(() => menu.priceRenewalOrder([cake(id)], { localPreview }), /INVALID_PRODUCT/)
    }
  }
})

test('malformed finishes, counts, chocolate types and packaging cannot change the menu', () => {
  for (const extra of [{ finish: 'vanilla-fresh-cream' }, { finish: 'constructor' }, { strawberries: true },
    { chocolateType: 'dark' }, { chocolateType: 'milk' }, { individualPackaging: true }, { almondPackaging: 'pouch' },
    ...[0, -1, 1.5, 6, '1'].map(quantity => ({ quantity }))]) {
    assert.throws(() => quote({ ...cake('pave-cake', '6in'), ...extra }))
  }
  assert.throws(() => menu.encodeRoundFinish('brownie-whole', 'basic', true))
  assert.throws(() => menu.encodeRoundFinish('pave-cake', 'basic', 'false'))
  for (const [id, finish] of [['brownie-whole', 'fresh-strawberries'], ['brownie-whole', 'chocolate-buttercream'],
    ['pave-cake', 'vanilla-fresh-cream-strawberries'], ['pound-cake', 'fresh-strawberries'], ['cupcake-dozen', 'chocolate-whipped-cream']]) {
    assert.throws(() => quote(cake(id, id.endsWith('whole') || id === 'pave-cake' ? '8in' : undefined, finish)))
    assert.throws(() => menu.decodeRoundFinish(id, finish))
  }
})

test('frozen November receipts, gift prices, Family allocation and provisional cupcakes replay exactly', () => {
  for (const [doc, total] of [[history.mini.document, 5500], [history.large.document, 22800],
    [history.family.document, 13800], [history.preview, 11400]]) {
    const saved = readRenewalDocument(doc)
    assert.equal(saved.policyVersion, v3)
    assert.equal(saved.totalPriceCents, total)
    assert.equal(JSON.stringify(saved.lines), JSON.stringify(JSON.parse(doc.orderLinesJson).lines))
    const data = JSON.parse(doc.orderLinesJson)
    data.lines[0].productName += ' changed'
    assert.throws(() => readRenewalDocument({ ...doc, orderLinesJson: JSON.stringify(data) }), /INVALID_STORED_ORDER/)
  }
  assert.equal(readRenewalDocument(history.family.document).discountCents, 1200)
  assert.equal(readRenewalDocument(history.mini.document).lines[0].productName, 'Pavé Whole Cake')
  for (const contractVersion of ['au-renewal.2026-10.v1', 'au-renewal.2026-10.v2', v3]) {
    assert.throws(() => menu.priceRenewalOrder([cake('pave-cake', '6in', 'chocolate-whipped-cream')], { contractVersion }))
    if (contractVersion !== v3) {
      assert.throws(() => menu.priceRenewalOrder([cake('pave-cake', '4in')], { contractVersion }))
      assert.throws(() => menu.priceRenewalOrder([cake('dot-cake-6')], { contractVersion }))
    }
  }
})

const config = { ...options.runtimeConfig, market: 'AU', reviewCouponHmacSecret: Buffer.alloc(32, 1).toString('base64url') }
const replayOptions = { ...options, runtimeConfig: config, now: new Date('2027-02-10T00:00:00Z') }
async function seed({document, attempt}, staged = false) {
  const db = checkoutDb()
  await db.createDocument({collectionId: 'reservations', documentId: document.$id,
    data: staged ? { ...document, checkoutStage: 'reserved' } : document})
  if (attempt && !staged) await db.createDocument({collectionId: 'au_payments', documentId: attempt.$id, data: attempt})
  return db
}

for (const name of ['mini', 'large', 'family', 'guest']) {
  test(`v3 ${name} requires the original request, ownership and saved receipt, even after expiry`, async () => {
    const fixture = history[name]
    const { input, document, testGuestGrant } = fixture
    const opts = testGuestGrant ? { ...replayOptions, verifiedCustomerUserId: undefined, checkoutGuestToken: testGuestGrant } : replayOptions
    assert.throws(() => buildRenewalOrderData(input, options))
    const empty = checkoutDb()
    await assert.rejects(createCake(empty, input, { ...opts, now: options.now }), /UNSUPPORTED_CONTRACT/)
    assert.equal(empty.writes.length, 0)
    const missing = await seed({ ...fixture, document: { ...document, requestFingerprint: undefined } })
    await assert.rejects(createCake(missing, input, opts), /REQUEST_ID_CONFLICT/)
    const db = await seed(fixture)
    const before = db.writes.length
    const receipt = await createCake(db, input, opts)
    assert.equal(receipt.totalPriceCents, document.totalPriceCents)
    assert.equal(receipt.reservationNumber, document.reservationNumber)
    if (input.checkout) assert.equal(receipt.checkout.version, 1)
    await assert.rejects(createCake(db, { ...input, requestNote: 'changed' }, opts), /REQUEST_ID_CONFLICT/)
    await assert.rejects(createCake(db, input, { ...opts, verifiedCustomerUserId: 'other' }))
    if (testGuestGrant) await assert.rejects(createCake(db, input, { ...opts, checkoutGuestToken: 'X'.repeat(43) }), /CHECKOUT_UNAUTHORIZED/)
    assert.equal(db.writes.length, before)
  })
}

test('interrupted v3 card creation rechecks the window and write policy without repricing or duplicating', async () => {
  const db = await seed(history.mini, true)
  const { input } = history.mini
  await assert.rejects(createCake(db, input, replayOptions))
  await assert.rejects(createCake(db, input, { ...replayOptions, now: options.now, renewalPolicy: { enabled: false } }))
  assert.equal(db.all('au_payments').length, 0)
  const result = await createCake(db, input, { ...replayOptions, now: options.now })
  assert.equal(result.totalPriceCents, 5500)
  assert.equal(db.all('au_payments').length, 1)
  assert.equal(db.all('reservations').length, 1)
})
