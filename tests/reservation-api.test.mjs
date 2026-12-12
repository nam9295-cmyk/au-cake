import { test } from 'node:test'
import * as assert from 'node:assert/strict'
import { AppwriteException } from './reservation-sdk.mjs'
import { row as manualRow } from './fixtures/manual-order.mjs'
import { createCustomCakeRepository, CUSTOM_CAKE_RESOURCE_KEYS } from '../appwrite-functions/reservation-api/src/custom-cake-persistence.js'
import { scanCustomCakeSnapshots } from '../appwrite-functions/reservation-api/src/custom-cake-list.js'
import {
  ReservationApiError,
  buildCakeReservation,
  buildClassReservation as productionBuildClassReservation,
  isSpringClassBookingDateAllowed,
  SPRING_CLASS_CAMPAIGN_2026,
  isCakePickupServiceTime,
  isCakePickupBlocked,
  isSchoolPickupWindowClosed,
  getValidPromoCode,
  matchesLookupPhone,
  parseStoredOrderLines,
  publicCakeReservation,
  resolveCakeCatalogMode,
  serializeStoredOrderLines,
} from '../appwrite-functions/reservation-api/src/business.js'
import { calendarLogin, listCalendarEvents, createCake, createClass, lookupCake } from '../appwrite-functions/reservation-api/src/main.js'

const now = new Date('2026-07-10T00:00:00.000Z')
// Internal pricing/validation tests explicitly exercise the open campaign.
const bookingDateAllowed = (value, at) => isSpringClassBookingDateAllowed(value, at, { ...SPRING_CLASS_CAMPAIGN_2026, enabled: true })
const buildClassReservation = (input, options) => productionBuildClassReservation(input, { ...options, bookingDateAllowed })

const cakeInput = {
  customerName: 'Jenny Cake',
  customerPhone: '+61 412 345 678',
  customerEmail: ' Jenny.Cake@Example.COM ',
  productId: 'pave-cake',
  cakeSize: '15cm',
  chocolateType: 'milk',
  poundAddon: 'none',
  quantity: 1,
  pickupDate: '2026-07-11',
  pickupTime: '10:00',
  cacaoPercent: '100',
  requestNote: 'Happy birthday',
  promoCode: '',
  privacyConsent: true,
}

const classInput = {
  classType: 'school-holiday-private-cake-class',
  classDate: '2026-10-03',
  classTime: '13:00',
  bookingType: 'year-1-2',
  parentName: 'Jenny Parent',
  parentPhone: '0412 345 678',
  parentEmail: 'Jenny@Example.com',
  childName: 'Mina',
  childAge: 8,
  schoolYear: 'Year 2',
  secondChildName: '',
  secondChildAge: null,
  secondChildSchoolYear: '',
  allergyNote: 'None',
  emergencyContact: 'John 0400 000 000',
  pickupPerson: 'Jenny Parent',
  parentConsent: true,
  cancellationAgreement: true,
  privacyConsent: true,
  photoConsent: false,
}

function assertApiError(code, callback, status) {
  assert.throws(callback, (error) => error instanceof ReservationApiError
    && error.code === code
    && (status === undefined || error.status === status))
}

function multiCakeInput(orderLines, overrides = {}) {
  const {
    productId: _productId,
    cakeSize: _cakeSize,
    chocolateType: _chocolateType,
    poundAddon: _poundAddon,
    chocolateIcingCount: _chocolateIcingCount,
    vanillaCreamCount: _vanillaCreamCount,
    partyDecorationCount: _partyDecorationCount,
    vanillaCakeSheet: _vanillaCakeSheet,
    vanillaCakeFlavor: _vanillaCakeFlavor,
    quantity: _quantity,
    cacaoPercent: _cacaoPercent,
    ...common
  } = cakeInput
  return { ...common, orderLines, ...overrides }
}

test('cake API requires and normalizes a customer email address', () => {
  const reservation = buildCakeReservation(cakeInput, { now, reservationNumber: 'VG-C-AU-EMAIL' })
  assert.equal(reservation.customerEmail, 'jenny.cake@example.com')

  for (const customerEmail of ['', 'not-an-email', `${'a'.repeat(109)}@example.com`]) {
    assertApiError('INVALID_EMAIL', () => buildCakeReservation(
      { ...cakeInput, customerEmail },
      { now, reservationNumber: 'VG-C-AU-INVALID-EMAIL' },
    ))
  }
})

test('production Class campaign rejects new reservations before slot or reservation writes', async () => {
  assert.equal(SPRING_CLASS_CAMPAIGN_2026.enabled, true)
  assertApiError('INVALID_CLASS_DATE', () => productionBuildClassReservation({ ...classInput, classDate: '2026-10-13' }, { now }))
  const calls = []
  const databases = {
    async getDocument() { calls.push('read'); throw new AppwriteException('Not found', 404) },
    async createTransaction() { calls.push('transaction'); throw new Error('must not write') },
    async createDocument() { calls.push('write'); throw new Error('must not write') },
  }
  await assert.rejects(createClass(databases, {
    ...classInput, classDate: '2026-10-13', requestId: '11111111-1111-4111-8111-111111111111',
    campaign: { enabled: true }, bookingDateAllowed: true,
  }, { now }), { code: 'INVALID_CLASS_DATE', status: 400 })
  assert.deepEqual(calls, ['read'])
})

test('closed Class campaign replays stored success before current date eligibility without changing admin data', async () => {
  const request = { ...classInput, requestId: '11111111-1111-4111-8111-111111111111' }
  const stored = { $id: request.requestId, ...buildClassReservation(request, { now, reservationNumber: 'VG-KC-AU-SAVED' }) }
  const before = structuredClone(stored)
  const databases = { async getDocument() { return structuredClone(stored) } }
  const response = await createClass(databases, request, { now: new Date('2027-01-01T00:00:00Z') })
  assert.equal(response.reservationNumber, 'VG-KC-AU-SAVED')
  assert.equal(response.totalPriceCents, 9900)
  assert.equal(response.createdAt, now.toISOString())
  assert.equal(response.status, 'Requested')
  assert.deepEqual(await createClass(databases, { ...request, parentPhone: '+61 412 345 678', parentEmail: 'jenny@example.com' }, { now }), response)
  assert.deepEqual(stored, before)
  Object.assign(stored, { status: 'Confirmed', paymentStatus: 'Paid', adminMemo: 'Keep this note', totalPriceCents: 12345 })
  const managed = await createClass(databases, request, { now: new Date('2027-01-01T00:00:00Z') })
  assert.equal(managed.status, 'Confirmed')
  assert.equal(managed.paymentStatus, 'Paid')
  assert.equal(managed.adminMemo, 'Keep this note')
  assert.equal(managed.totalPriceCents, 12345)
})

test('Class replay rejects changed payloads under the same request ID', async () => {
  const request = { ...classInput, requestId: '11111111-1111-4111-8111-111111111111' }
  const stored = { $id: request.requestId, ...buildClassReservation(request, { now, reservationNumber: 'VG-KC-AU-SAVED' }) }
  const databases = { async getDocument() { return structuredClone(stored) } }
  for (const change of [
    { parentPhone: '0412345679' }, { parentName: 'Other Parent' }, { parentEmail: 'other@example.com' },
    { childName: 'Other Child' }, { childAge: 9 }, { schoolYear: 'Year 1' },
    { classDate: '2026-09-26' }, { classDate: 'not-a-date' }, { classTime: '10:00' },
    { classType: 'cupcake-chocolate-class' }, { extensionMinutes: 30 },
    { allergyNote: 'Peanuts' }, { emergencyContact: 'Other contact' }, { pickupPerson: 'Other person' },
    { photoConsent: true }, { parentConsent: false }, { privacyConsent: false },
    { cancellationAgreement: false }, { promoCode: 'WRONGCODE' },
    { coursePlan: 'basic-advanced-package', advancedClassDate: '2026-10-10', advancedClassTime: '16:00' },
  ]) {
    await assert.rejects(createClass(databases, { ...request, ...change }, { now }), { code: 'REQUEST_ID_CONFLICT', status: 409 })
  }
})

test('Class replay compares package sessions and second-child details without reopening bookings', async () => {
  for (const [extra, changes] of [
    [{ coursePlan: 'basic-advanced-package', advancedClassDate: '2026-10-10', advancedClassTime: '16:00' }, [
      { advancedClassDate: '2026-09-26' }, { advancedClassTime: '10:00' }, { advancedExtensionMinutes: 30 },
    ]],
    [{ bookingType: '2-friends', secondChildName: 'Leo', secondChildAge: 8, secondChildSchoolYear: 'Year 2' }, [
      { secondChildName: 'Other Child' }, { secondChildAge: 9 }, { secondChildSchoolYear: 'Year 3' },
    ]],
  ]) {
    const request = { ...classInput, ...extra, requestId: '11111111-1111-4111-8111-111111111111' }
    const stored = { $id: request.requestId, ...buildClassReservation(request, { now, reservationNumber: 'VG-KC-AU-SAVED' }) }
    const databases = { async getDocument() { return structuredClone(stored) } }
    const closed = { now: new Date('2027-01-01T00:00:00Z') }
    assert.equal((await createClass(databases, request, closed)).reservationNumber, 'VG-KC-AU-SAVED')
    for (const change of changes) {
      await assert.rejects(createClass(databases, { ...request, ...change }, closed), { code: 'REQUEST_ID_CONFLICT', status: 409 })
    }
  }
})

test('Class concurrent-create recovery applies the same payload conflict check', async () => {
  const request = { ...classInput, requestId: '11111111-1111-4111-8111-111111111111' }
  for (const changed of [false, true]) {
    let reads = 0, rolledBack = false
    const stored = { $id: request.requestId, ...buildClassReservation({ ...request, childName: changed ? 'Other Child' : request.childName }, { now, reservationNumber: 'VG-KC-AU-WINNER' }) }
    const databases = {
      async getDocument() {
        if (++reads === 1) throw new AppwriteException('Not found', 404)
        return structuredClone(stored)
      },
      async listDocuments() { return { documents: [] } },
      async createTransaction() { return { $id: 'tx-conflict' } },
      async createDocument() { throw new AppwriteException('Already exists', 409) },
      async updateTransaction({ rollback }) { rolledBack = rollback },
    }
    const result = createClass(databases, request, { now, bookingDateAllowed })
    if (changed) await assert.rejects(result, { code: 'REQUEST_ID_CONFLICT', status: 409 })
    else assert.equal((await result).reservationNumber, 'VG-KC-AU-WINNER')
    assert.equal(rolledBack, true)
  }
})

test('class API stores both kids course types at the existing prices', () => {
  const cakeCourse = buildClassReservation(classInput, { now, reservationNumber: 'VG-KC-AU-CAKE' })
  const cupcakeCourse = buildClassReservation(
    { ...classInput, classType: 'cupcake-chocolate-class', bookingType: '1-child', schoolYear: 'Year 3' },
    { now, reservationNumber: 'VG-KC-AU-CUPCAKE' },
  )

  assert.equal(cakeCourse.classType, 'school-holiday-private-cake-class')
  assert.equal(cakeCourse.totalPrice, 99)
  assert.equal(cupcakeCourse.classType, 'cupcake-chocolate-class')
  assert.equal(cupcakeCourse.totalPrice, 109)
  assertApiError('INVALID_CLASS_TYPE', () => buildClassReservation(
    { ...classInput, classType: 'unknown-class' },
    { now, reservationNumber: 'VG-KC-AU-INVALID' },
  ))
})

test('class API authoritatively prices basic, advanced and package extensions in cents', () => {
  const basic = buildClassReservation({ ...classInput, coursePlan: 'basic', extensionMinutes: 30 }, { now, reservationNumber: 'BASIC' })
  assert.equal(basic.durationMinutes, 120)
  assert.equal(basic.totalPriceCents, 11900)
  assert.equal(basic.totalPrice, 119)

  const advanced = buildClassReservation({
    ...classInput, coursePlan: 'advanced', classType: 'advanced-2-tier-cake-class', bookingType: '1-child',
    schoolYear: 'Year 4', extensionMinutes: 30, totalPriceCents: 1,
  }, { now, reservationNumber: 'ADVANCED' })
  assert.equal(advanced.durationMinutes, 150)
  assert.equal(advanced.totalPriceCents, 17900)

  const packageBooking = buildClassReservation({
    ...classInput, coursePlan: 'basic-advanced-package', advancedClassDate: '2026-10-10', advancedClassTime: '16:00',
    extensionMinutes: 30, advancedExtensionMinutes: 30, totalPriceCents: 1,
  }, { now, reservationNumber: 'PACKAGE' })
  assert.equal(packageBooking.durationMinutes, 120)
  assert.equal(packageBooking.advancedDurationMinutes, 150)
  assert.equal(packageBooking.subtotalCents, 29800)
  assert.equal(packageBooking.discountPercent, 5)
  assert.equal(packageBooking.discountCents, 1290)
  assert.equal(packageBooking.totalPriceCents, 28510)
  assert.equal(packageBooking.totalPrice, 285)
})

test('class API allows Basic from Kindy and Advanced and packages from Year 1–6', () => {
  const kindyBasic = buildClassReservation({ ...classInput, schoolYear: 'Kindy' }, { now, reservationNumber: 'BASIC-KINDY' })
  const yearOneBasic = buildClassReservation({ ...classInput, schoolYear: 'Year 1' }, { now, reservationNumber: 'BASIC-YEAR-1' })
  assert.equal(kindyBasic.totalPriceCents, 9900)
  assert.equal(yearOneBasic.totalPriceCents, 9900)
  assertApiError('INVALID_SCHOOL_YEAR', () => buildClassReservation({
    ...classInput, coursePlan: 'advanced', classType: 'advanced-2-tier-cake-class', schoolYear: 'Kindy',
  }, { now }))
  assert.doesNotThrow(() => buildClassReservation({
    ...classInput, coursePlan: 'advanced', classType: 'advanced-2-tier-cake-class', schoolYear: 'Year 1',
  }, { now }))
  assert.doesNotThrow(() => buildClassReservation({
    ...classInput, coursePlan: 'basic-advanced-package', schoolYear: 'Year 1',
    advancedClassDate: '2026-10-10', advancedClassTime: '16:00',
  }, { now }))
})

test('class API accepts the three scheduled Spring dates and rejects invalid extensions and multi-child advanced/package requests', () => {
  assert.doesNotThrow(() => buildClassReservation({ ...classInput, classDate: '2026-09-26' }, { now }))
  assert.doesNotThrow(() => buildClassReservation({ ...classInput, classDate: '2026-10-03' }, { now }))
  assert.doesNotThrow(() => buildClassReservation({ ...classInput, classDate: '2026-10-10' }, { now }))
  assertApiError('INVALID_CLASS_DATE', () => buildClassReservation({ ...classInput, classDate: '2026-07-13' }, { now }))
  assertApiError('INVALID_CLASS_DATE', () => buildClassReservation({ ...classInput, classDate: '2026-10-13' }, { now }))
  assertApiError('INVALID_CLASS_DATE', () => buildClassReservation({ ...classInput, classDate: '2026-10-17' }, { now }))
  assertApiError('INVALID_EXTENSION', () => buildClassReservation({ ...classInput, extensionMinutes: 15 }, { now }))
  assertApiError('INVALID_PARTY_SIZE', () => buildClassReservation({
    ...classInput, coursePlan: 'advanced', classType: 'advanced-2-tier-cake-class', bookingType: '2-friends',
    secondChildName: 'Leo', secondChildAge: 10, secondChildSchoolYear: 'Year 4',
  }, { now }))
  assertApiError('INVALID_PACKAGE_SESSION', () => buildClassReservation({
    ...classInput, coursePlan: 'basic-advanced-package', advancedClassDate: classInput.classDate, advancedClassTime: classInput.classTime,
  }, { now }))
  assertApiError('INVALID_PACKAGE_SESSION', () => buildClassReservation({
    ...classInput, coursePlan: 'basic-advanced-package', advancedClassDate: '2026-10-13', advancedClassTime: '16:00',
  }, { now }))
})

test('package class creation reserves both slots in the same transaction with actual durations', async () => {
  const creates = []
  const documents = new Map()
  const databases = {
    async getDocument({ documentId }) {
      const document = documents.get(documentId)
      if (!document) throw new AppwriteException('Not found', 404, 'document_not_found')
      return document
    },
    async listDocuments() { return { documents: [] } },
    async createTransaction() { return { $id: 'tx-package' } },
    async createDocument(request) {
      creates.push(request)
      const document = { $id: request.documentId, ...request.data }
      if (request.collectionId === 'class_reservations') documents.set(request.documentId, document)
      return document
    },
    async updateTransaction() {},
  }
  await createClass(databases, {
    ...classInput, requestId: 'f65f7e08-20f7-4b4a-b12a-6b42c043b268', coursePlan: 'basic-advanced-package',
    advancedClassDate: '2026-10-10', advancedClassTime: '16:00', extensionMinutes: 30, advancedExtensionMinutes: 30,
  }, { now, bookingDateAllowed })
  const slotCreates = creates.filter((request) => request.collectionId === 'class_booked_dates')
  assert.equal(slotCreates.length, 2)
  assert.deepEqual(slotCreates.map((request) => request.data), [
    { classDate: '2026-10-03', classTime: '13:00', durationMinutes: 120, createdAt: now.toISOString() },
    { classDate: '2026-10-10', classTime: '16:00', durationMinutes: 150, createdAt: now.toISOString() },
  ])
  assert.ok(creates.every((request) => request.transactionId === 'tx-package'))
})

test('cake API preserves Pave CakeSize IDs and approved prices', () => {
  for (const [cakeSize, expectedPrice] of [['15cm', 79], ['19cm', 99], ['22cm', 137]]) {
    const reservation = buildCakeReservation(
      { ...cakeInput, cakeSize, totalPrice: 1, totalPriceCents: 1 },
      { now, reservationNumber: `VG-C-AU-PAVE-${cakeSize}` },
    )
    assert.equal(reservation.cakeSize, cakeSize)
    assert.equal(reservation.totalPrice, expectedPrice)
    assert.equal(reservation.totalPriceCents, expectedPrice * 100)
  }
})

test('Whole Cake catalog separates current inch pricing, compat centimetre pricing, and stored history', () => {
  assert.equal(resolveCakeCatalogMode(undefined), 'required')
  assert.equal(resolveCakeCatalogMode(''), 'required')
  assert.equal(resolveCakeCatalogMode('required'), 'required')
  assert.equal(resolveCakeCatalogMode('compat'), 'compat')
  assert.equal(resolveCakeCatalogMode('COMPAT'), 'required')

  const currentPrices = [
    ['pave-cake', [['6in', 7900], ['8in', 10900], ['10in', 15900]]],
    ['buttercream-cake', [['6in', 7500], ['8in', 9900], ['10in', 14500]]],
    ['fresh-strawberry-vanilla-cream-cake', [['6in', 6500], ['8in', 8900], ['10in', 12900]]],
    ['fresh-strawberry-chocolate-cream-cake', [['6in', 6900], ['8in', 9500], ['10in', 13500]]],
  ]
  for (const [productId, prices] of currentPrices) {
    for (const [cakeSize, unitPriceCents] of prices) {
      const reservation = buildCakeReservation({
        ...cakeInput,
        productId,
        cakeSize,
        quantity: 2,
        vanillaCakeSheet: 'chocolate',
        vanillaCakeFlavor: 'triple-berry',
        vanillaCakePointColor: 'blue',
      }, { now, reservationNumber: `CURRENT-${productId}-${cakeSize}`, cakeCatalogMode: 'required' })
      assert.equal(reservation.totalPriceCents, unitPriceCents * 2)
      const storedLine = JSON.parse(reservation.orderLinesJson).lines[0]
      assert.equal(storedLine.unitPriceCents, unitPriceCents)
      if (productId.startsWith('fresh-strawberry-')) {
        assert.deepEqual(
          [storedLine.vanillaCakeSheet, storedLine.vanillaCakeFlavor, storedLine.vanillaCakePointColor],
          ['vanilla', 'triple-berry', 'pink'],
        )
      }
    }
  }

  for (const productId of ['pave-cake', 'buttercream-cake', 'fresh-strawberry-vanilla-cream-cake', 'fresh-strawberry-chocolate-cream-cake']) {
    for (const cakeSize of ['7in', '9in', '11in']) {
      assertApiError('INVALID_CAKE_SIZE', () => buildCakeReservation(
        { ...cakeInput, productId, cakeSize },
        { now, reservationNumber: `INVALID-${productId}-${cakeSize}`, cakeCatalogMode: 'required' },
      ))
    }
  }
  assertApiError('INVALID_PRODUCT', () => buildCakeReservation(
    { ...cakeInput, productId: 'fresh-strawberry-unknown-cake', cakeSize: '6in' },
    { now, reservationNumber: 'INVALID-STRAWBERRY', cakeCatalogMode: 'required' },
  ))

  for (const priceClaim of [{ unitPrice: 1 }, { total: 1 }, { serves: 999 }, { forgedOption: 'yes' }]) {
    assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation(
      { ...cakeInput, productId: 'fresh-strawberry-vanilla-cream-cake', cakeSize: '6in', ...priceClaim },
      { now, reservationNumber: `STRAWBERRY-UNKNOWN-${Object.keys(priceClaim)[0]}`, cakeCatalogMode: 'required' },
    ))
  }
  assertApiError('INVALID_PRODUCT', () => buildCakeReservation(
    { ...cakeInput, productId: 'vanilla-fresh-cream-cake', cakeSize: '15cm' },
    { now, reservationNumber: 'REQUIRED-LEGACY-VANILLA', cakeCatalogMode: 'required' },
  ))
  assertApiError('INVALID_CAKE_SIZE', () => buildCakeReservation(
    { ...cakeInput, productId: 'pave-cake', cakeSize: '15cm' },
    { now, reservationNumber: 'REQUIRED-LEGACY-PAVE', cakeCatalogMode: 'required' },
  ))

  const compatPrices = [
    ['pave-cake', [['15cm', 7900], ['19cm', 9900], ['22cm', 13700]]],
    ['buttercream-cake', [['15cm', 7400], ['19cm', 9400], ['22cm', 12800]]],
    ['vanilla-fresh-cream-cake', [['15cm', 6900], ['19cm', 8900], ['22cm', 11900]]],
  ]
  for (const [productId, prices] of compatPrices) {
    for (const [cakeSize, unitPriceCents] of prices) {
      const reservation = buildCakeReservation(
        { ...cakeInput, productId, cakeSize },
        { now, reservationNumber: `COMPAT-${productId}-${cakeSize}`, cakeCatalogMode: 'compat' },
      )
      assert.equal(reservation.totalPriceCents, unitPriceCents)
      assert.deepEqual(parseStoredOrderLines(reservation).lines.map((line) => [line.productId, line.cakeSize, line.unitPriceCents]), [
        [productId, cakeSize, unitPriceCents],
      ])
    }
  }

  const secondary = buildCakeReservation(
    { ...cakeInput, productId: 'cupcake-dozen', cupcakeFinish: 'basic' },
    { now, reservationNumber: 'REQUIRED-SECONDARY', cakeCatalogMode: 'required' },
  )
  assert.equal(secondary.totalPriceCents, 5500)

  assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation(multiCakeInput([{
    productId: 'fresh-strawberry-vanilla-cream-cake', cakeSize: '6in', quantity: 1, unitPriceCents: 1,
  }]), { now, reservationNumber: 'TAMPERED-PRICE', cakeCatalogMode: 'required' }))
  assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation(multiCakeInput([{
    productId: 'fresh-strawberry-chocolate-cream-cake', cakeSize: '8in', quantity: 1, serves: 999,
  }]), { now, reservationNumber: 'TAMPERED-SERVES', cakeCatalogMode: 'required' }))
})

test('cake API persists new Vanilla Fresh Cream Cake orders with chocolate sheets and plain fresh cream', () => {
  for (const [cakeSize, expectedPrice] of [['15cm', 69], ['19cm', 89], ['22cm', 119]]) {
    const reservation = buildCakeReservation(
      {
        ...cakeInput,
        productId: 'vanilla-fresh-cream-cake',
        cakeSize,
        cacaoPercent: '100',
        chocolateType: 'milk',
        poundAddon: 'vanilla-cream',
        vanillaCakeSheet: 'chocolate',
        vanillaCakeFlavor: 'plain',
        vanillaCakePointColor: 'blue',
        quantity: 2,
        totalPrice: 1,
        totalPriceCents: 1,
      },
      { now, reservationNumber: `VG-C-AU-VANILLA-${cakeSize}` },
    )

    assert.equal(reservation.productId, 'vanilla-fresh-cream-cake')
    assert.equal(reservation.cakeSize, cakeSize)
    assert.equal(reservation.totalPrice, expectedPrice * 2)
    assert.equal(reservation.totalPriceCents, expectedPrice * 200)
    assert.equal(reservation.cacaoPercent, '기본')
    assert.equal(reservation.chocolateType, 'dark')
    assert.equal(reservation.poundAddon, 'none')
    assert.equal(reservation.vanillaCakeSheet, 'chocolate')
    assert.equal(reservation.vanillaCakeFlavor, 'plain')
    assert.equal(JSON.parse(reservation.orderLinesJson).lines[0].vanillaCakePointColor, 'blue')
  }

  const legacy = buildCakeReservation(
    { ...cakeInput, productId: 'vanilla-fresh-cream-cake' },
    { now, reservationNumber: 'VG-C-AU-VANILLA-LEGACY' },
  )
  assert.equal(legacy.vanillaCakeSheet, 'chocolate')
  assert.equal(legacy.vanillaCakeFlavor, 'plain')
  assert.equal(JSON.parse(legacy.orderLinesJson).lines[0].vanillaCakePointColor, 'pink')
  const invalidPointColor = buildCakeReservation(
    { ...cakeInput, productId: 'vanilla-fresh-cream-cake', vanillaCakePointColor: 'black' },
    { now, reservationNumber: 'VG-C-AU-VANILLA-INVALID-COLOR' },
  )
  assert.equal(JSON.parse(invalidPointColor.orderLinesJson).lines[0].vanillaCakePointColor, 'pink')
  for (const invalid of [
    { vanillaCakeSheet: 'red-velvet' },
    { vanillaCakeFlavor: 'strawberry' },
    { vanillaCakeSheet: 1 },
    { vanillaCakeFlavor: 1 },
  ]) {
    assertApiError('INVALID_VANILLA_CAKE_OPTION', () => buildCakeReservation(
      { ...cakeInput, productId: 'vanilla-fresh-cream-cake', ...invalid },
      { now, reservationNumber: 'VG-C-AU-VANILLA-INVALID' },
    ))
  }
})

test('cake API sells Buttercream Cake by size with chocolate sheets, plain buttercream layers, and an approved point colour', () => {
  for (const [cakeSize, totalPrice] of [['15cm', 74], ['19cm', 94], ['22cm', 128]]) {
    const reservation = buildCakeReservation({
      ...cakeInput,
      productId: 'buttercream-cake',
      cakeSize,
      chocolateType: 'milk',
      poundAddon: 'vanilla-cream',
      vanillaCakeSheet: 'chocolate',
      vanillaCakeFlavor: 'plain',
      vanillaCakePointColor: 'blue',
      totalPrice: 1,
      totalPriceCents: 1,
    }, { now, reservationNumber: `VG-C-AU-BUTTERCREAM-${cakeSize}` })

    assert.deepEqual(
      [reservation.productId, reservation.cakeSize, reservation.chocolateType, reservation.poundAddon, reservation.totalPrice],
      ['buttercream-cake', cakeSize, 'dark', 'none', totalPrice],
    )
    assert.deepEqual(
      JSON.parse(reservation.orderLinesJson).lines[0],
      {
        productId: 'buttercream-cake', cakeSize, chocolateType: 'dark', poundAddon: 'none', cupcakeFinish: 'basic',
        chocolateIcingCount: 0, chocolateExtra: 'none', chocolateExtraCents: 0, vanillaCreamCount: 0, partyDecorationCount: 0,
        vanillaCakeSheet: 'chocolate', vanillaCakeFlavor: 'plain', vanillaCakePointColor: 'blue',
        quantity: 1, unitPriceCents: totalPrice * 100, subtotalCents: totalPrice * 100,
        discountPercent: 0, discountCents: 0, totalPriceCents: totalPrice * 100,
      },
    )
  }
})

test('stored legacy Vanilla flavours and pre-colour Buttercream fields remain readable', () => {
  const legacyCases = [
    ['vanilla-fresh-cream-cake', 'chocolate', 'nutella-chocolate-chip'],
    ['buttercream-cake', 'vanilla', 'triple-berry'],
  ]

  for (const [productId, vanillaCakeSheet, vanillaCakeFlavor] of legacyCases) {
    const historical = buildCakeReservation({
      ...cakeInput,
      productId,
      vanillaCakeFlavor: 'plain',
    }, { now, reservationNumber: `VG-C-AU-LEGACY-CREAM-${productId}` })
    const payload = JSON.parse(historical.orderLinesJson)
    payload.lines[0].vanillaCakeSheet = vanillaCakeSheet
    payload.lines[0].vanillaCakeFlavor = vanillaCakeFlavor
    historical.vanillaCakeSheet = vanillaCakeSheet
    historical.vanillaCakeFlavor = vanillaCakeFlavor
    historical.orderLinesJson = JSON.stringify(payload)

    assert.deepEqual(parseStoredOrderLines(historical).lines, payload.lines)
  }
})

test('cake API sells current Brownie Cheesecake variants while historical variants remain readable', () => {
  const prices = [
    ['brownie-cheesecake', 85],
    ['pave-brownie-cheesecake', 95],
  ]
  for (const [productId, totalPrice] of prices) {
    const reservation = buildCakeReservation({ ...cakeInput, productId, brownieCreamOption: 'none' }, {
      now,
      reservationNumber: `VG-C-AU-${productId}`,
    })
    assert.equal(reservation.totalPrice, totalPrice)
    assert.equal(reservation.cakeSize, '15cm')
  }

  assertApiError('INVALID_PRODUCT', () => buildCakeReservation({
    ...cakeInput,
    productId: 'choco-basque-cheesecake',
  }, { now, reservationNumber: 'VG-C-AU-RETIRED-BASQUE' }))
  assertApiError('INVALID_PRODUCT', () => buildCakeReservation({
    ...cakeInput,
    productId: 'eiffel-tower-brownie-cheesecake',
  }, { now, reservationNumber: 'VG-C-AU-RETIRED-EIFFEL-BROWNIE' }))

  const historicalLine = {
    productId: 'choco-basque-cheesecake', cakeSize: '15cm', chocolateType: 'dark', poundAddon: 'none',
    chocolateIcingCount: 0, vanillaCreamCount: 0, partyDecorationCount: 0,
    vanillaCakeSheet: 'vanilla', vanillaCakeFlavor: 'triple-berry', vanillaCakePointColor: 'pink',
    quantity: 1, unitPriceCents: 5500, subtotalCents: 5500, discountPercent: 0, discountCents: 0, totalPriceCents: 5500,
  }
  const historical = {
    productId: historicalLine.productId, cakeSize: historicalLine.cakeSize, chocolateType: historicalLine.chocolateType,
    poundAddon: historicalLine.poundAddon, chocolateIcingCount: historicalLine.chocolateIcingCount,
    vanillaCreamCount: historicalLine.vanillaCreamCount, partyDecorationCount: historicalLine.partyDecorationCount,
    vanillaCakeSheet: historicalLine.vanillaCakeSheet, vanillaCakeFlavor: historicalLine.vanillaCakeFlavor,
    quantity: historicalLine.quantity, totalPrice: 55, subtotalCents: 5500, discountBasisCents: 0,
    discountPercent: 0, discountCents: 0, totalPriceCents: 5500, orderLineCount: 1, orderItemCount: 1,
    createdAt: now.toISOString(), orderLinesJson: JSON.stringify({ version: 1, lines: [historicalLine] }),
  }
  assert.deepEqual(parseStoredOrderLines(historical).lines, [historicalLine])

  const eiffelHistoricalLine = {
    ...historicalLine,
    productId: 'eiffel-tower-brownie-cheesecake', unitPriceCents: 7000, subtotalCents: 7000, totalPriceCents: 7000,
  }
  const eiffelHistorical = {
    ...historical,
    productId: eiffelHistoricalLine.productId, totalPrice: 70, subtotalCents: 7000, totalPriceCents: 7000,
    orderLinesJson: JSON.stringify({ version: 1, lines: [eiffelHistoricalLine] }),
  }
  assert.deepEqual(parseStoredOrderLines(eiffelHistorical).lines, [eiffelHistoricalLine])
})



test('cake API rejects stale Brownie clients without the explicit finish marker before pricing', () => {
  for (const productId of ['brownie-cheesecake', 'pave-brownie-cheesecake']) {
    assertApiError('INVALID_BROWNIE_CREAM_OPTION', () => buildCakeReservation(
      { ...cakeInput, productId },
      { now, reservationNumber: `STALE-${productId}` },
    ))
    assertApiError('INVALID_BROWNIE_CREAM_OPTION', () => buildCakeReservation(multiCakeInput([
      { productId, quantity: 1 },
      { productId: 'pave-cake', cakeSize: '6in', quantity: 1 },
    ]), { now, reservationNumber: `STALE-MULTI-${productId}` }))
  }
})

test('cake API prices Brownie Cheesecake variants and the approved Cupcake pack-and-finish table', () => {
  const basicBrownie = buildCakeReservation(
    { ...cakeInput, productId: 'brownie-cheesecake', cakeSize: '22cm', poundAddon: 'extra-chocolate', brownieCreamOption: 'none' },
    { now, reservationNumber: 'VG-C-AU-CHEESE-85' },
  )
  const paveBrownie = buildCakeReservation(
    { ...cakeInput, productId: 'pave-brownie-cheesecake', brownieCreamOption: 'none' },
    { now, reservationNumber: 'VG-C-AU-CHEESE-95' },
  )
  const cupcakeCases = [
    ['cupcake-half-dozen', 'basic', 31],
    ['cupcake-half-dozen', 'vanilla-fresh-cream', 36],
    ['cupcake-half-dozen', 'chocolate-buttercream', 41],
    ['cupcake-dozen', 'basic', 55],
    ['cupcake-dozen', 'vanilla-fresh-cream', 64],
    ['cupcake-dozen', 'chocolate-buttercream', 73],
  ]

  assert.equal(basicBrownie.cakeSize, '15cm')
  assert.equal(basicBrownie.poundAddon, 'none')
  assert.equal(basicBrownie.totalPrice, 85)
  assert.equal(paveBrownie.totalPrice, 95)
  for (const [productId, cupcakeFinish, price] of cupcakeCases) {
    const cupcakes = buildCakeReservation({
      ...cakeInput,
      productId,
      cupcakeFinish,
      poundAddon: 'extra-chocolate',
      chocolateType: 'milk',
      vanillaCreamCount: 4,
      partyDecorationCount: 3,
    }, { now, reservationNumber: `VG-C-AU-${productId}-${cupcakeFinish}` })
    assert.equal(cupcakes.poundAddon, 'none')
    assert.equal(cupcakes.chocolateType, 'dark')
    assert.equal(cupcakes.cupcakeFinish, cupcakeFinish)
    assert.equal(cupcakes.vanillaCreamCount, 0)
    assert.equal(cupcakes.partyDecorationCount, 0)
    assert.equal(cupcakes.totalPrice, price)
    assert.equal(cupcakes.totalPriceCents, price * 100)
  }
})

test('cake API validates, prices, stores, and publishes Brownie Fresh cream per cake for single and multi-line orders', () => {
  const freshCream = buildCakeReservation({
    ...cakeInput,
    productId: 'brownie-cheesecake',
    brownieCreamOption: 'fresh-cream',
    quantity: 2,
  }, { now, reservationNumber: 'VG-C-AU-BROWNIE-FRESH-CREAM' })
  const [freshCreamLine] = parseStoredOrderLines(freshCream).lines

  assert.equal(freshCream.totalPriceCents, 21000)
  assert.equal(freshCreamLine.brownieCreamOption, 'fresh-cream')
  assert.equal(freshCreamLine.unitPriceCents, 10500)
  assert.equal(publicCakeReservation(freshCream).orderLines[0].brownieCreamOption, 'fresh-cream')

  const order = buildCakeReservation(multiCakeInput([
    { productId: 'brownie-cheesecake', brownieCreamOption: 'none', quantity: 1 },
    { productId: 'brownie-cheesecake', brownieCreamOption: 'fresh-cream', quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-BROWNIE-CREAM-MULTI' })
  assert.equal(order.orderLineCount, 2)
  assert.equal(order.totalPriceCents, 19000)
  assert.deepEqual(
    parseStoredOrderLines(order).lines.map((line) => [line.brownieCreamOption, line.unitPriceCents]),
    [['none', 8500], ['fresh-cream', 10500]],
  )

  assertApiError('INVALID_BROWNIE_CREAM_OPTION', () => buildCakeReservation({
    ...cakeInput,
    productId: 'brownie-cheesecake',
    brownieCreamOption: 'custard',
  }, { now, reservationNumber: 'VG-C-AU-BROWNIE-CREAM-INVALID' }))

  const ineligible = buildCakeReservation({
    ...cakeInput,
    productId: 'pave-brownie-cheesecake',
    brownieCreamOption: 'fresh-cream',
  }, { now, reservationNumber: 'VG-C-AU-BROWNIE-CREAM-INELIGIBLE' })
  const [paveLine] = parseStoredOrderLines(ineligible).lines
  assert.equal(ineligible.totalPriceCents, 9500)
  assert.equal(Object.hasOwn(paveLine, 'brownieCreamOption'), false)
})

test('cake API authoritatively stores and prices Chocolate Extras once per order line', () => {
  const eligibleCases = [
    ['pave-cake', '6in', 'eiffel-6', 7900, 1000],
    ['pave-cake', '6in', 'pave-100g', 7900, 1200],
    ['pave-cake', '6in', 'combo', 7900, 2000],
    ['buttercream-cake', '8in', 'eiffel-6', 9900, 1000],
    ['pound-cake', '15cm', 'pave-100g', 4500, 1200],
    ['brownie-cheesecake', '15cm', 'combo', 8500, 2000],
    ['pave-brownie-cheesecake', '15cm', 'eiffel-6', 9500, 1000],
  ]
  for (const [productId, cakeSize, chocolateExtra, unitPriceCents, chocolateExtraCents] of eligibleCases) {
    const reservation = buildCakeReservation({
      ...cakeInput, productId, cakeSize, chocolateExtra,
      ...(productId === 'brownie-cheesecake' || productId === 'pave-brownie-cheesecake' ? { brownieCreamOption: 'none' } : {}),
      ...(productId === 'buttercream-cake' ? {
        vanillaCakeSheet: 'chocolate', vanillaCakeFlavor: 'plain', vanillaCakePointColor: 'blue',
      } : {}),
    }, { now, reservationNumber: `VG-C-AU-EXTRA-${productId}-${chocolateExtra}` })
    const line = parseStoredOrderLines(reservation).lines[0]
    assert.deepEqual(
      [line.chocolateExtra, line.chocolateExtraCents, line.unitPriceCents, line.subtotalCents, line.totalPriceCents],
      [chocolateExtra, chocolateExtraCents, unitPriceCents, unitPriceCents + chocolateExtraCents, unitPriceCents + chocolateExtraCents],
    )
    assert.equal(publicCakeReservation(reservation).orderLines[0].chocolateExtra, chocolateExtra)
  }

  const noExtra = buildCakeReservation(
    { ...cakeInput, productId: 'pave-cake', cakeSize: '6in' },
    { now, reservationNumber: 'VG-C-AU-EXTRA-NONE' },
  )
  assert.deepEqual(
    parseStoredOrderLines(noExtra).lines[0].chocolateExtra,
    'none',
  )
  assert.equal(parseStoredOrderLines(noExtra).lines[0].chocolateExtraCents, 0)

  for (const [chocolateExtra, expectedTotal] of [['eiffel-6', 16800], ['combo', 17800]]) {
    const reservation = buildCakeReservation({
      ...cakeInput, productId: 'pave-cake', cakeSize: '6in', quantity: 2, chocolateExtra,
    }, { now, reservationNumber: `VG-C-AU-EXTRA-QUANTITY-${chocolateExtra}` })
    assert.equal(reservation.totalPriceCents, expectedTotal)
  }

  const reviewDiscounted = buildCakeReservation(
    { ...cakeInput, productId: 'pave-cake', cakeSize: '6in', chocolateExtra: 'combo' },
    {
      now,
      reservationNumber: 'VG-C-AU-EXTRA-DISCOUNT',
      reviewCoupon: { id: 'review-extra', codeLast4: 'ABCD', rewardPercent: 10 },
    },
  )
  assert.deepEqual(
    [reviewDiscounted.subtotalCents, reviewDiscounted.discountBasisCents, reviewDiscounted.discountCents, reviewDiscounted.totalPriceCents],
    [9900, 9900, 990, 8910],
  )

  assertApiError('INVALID_CHOCOLATE_EXTRA', () => buildCakeReservation(
    { ...cakeInput, productId: 'pave-cake', cakeSize: '6in', chocolateExtra: 'foobar' },
    { now, reservationNumber: 'VG-C-AU-EXTRA-UNKNOWN' },
  ))
  assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation(multiCakeInput([{
    productId: 'pave-cake', cakeSize: '6in', quantity: 1, chocolateExtraCents: 1,
  }]), { now, reservationNumber: 'VG-C-AU-EXTRA-FORGED' }))

  for (const productId of [
    'fresh-strawberry-vanilla-cream-cake', 'fresh-strawberry-chocolate-cream-cake',
    'cupcake-half-dozen', 'fresh-lemon-cupcakes-6',
  ]) {
    const reservation = buildCakeReservation({
      ...cakeInput, productId, cakeSize: productId.startsWith('fresh-strawberry') ? '6in' : '15cm',
      chocolateExtra: 'combo', ...(productId === 'cupcake-half-dozen' ? { cupcakeFinish: 'basic' } : {}),
    }, { now, reservationNumber: `VG-C-AU-EXTRA-INELIGIBLE-${productId}` })
    const line = parseStoredOrderLines(reservation).lines[0]
    assert.deepEqual([line.chocolateExtra, line.chocolateExtraCents], ['none', 0])
  }

  const historicalLine = {
    productId: 'pave-cake', cakeSize: '15cm', chocolateType: 'dark', poundAddon: 'none', cupcakeFinish: 'basic',
    chocolateIcingCount: 0, vanillaCreamCount: 0, partyDecorationCount: 0,
    vanillaCakeSheet: 'vanilla', vanillaCakeFlavor: 'triple-berry', vanillaCakePointColor: 'pink', individualPackaging: false,
    quantity: 1, unitPriceCents: 7900, subtotalCents: 7900, discountPercent: 0, discountCents: 0,
    individualPackagingPieces: 0, individualPackagingFeeCents: 0, totalPriceCents: 7900,
  }
  const historical = {
    productId: historicalLine.productId, cakeSize: historicalLine.cakeSize, chocolateType: historicalLine.chocolateType,
    poundAddon: historicalLine.poundAddon, cupcakeFinish: historicalLine.cupcakeFinish,
    chocolateIcingCount: 0, vanillaCreamCount: 0, partyDecorationCount: 0,
    vanillaCakeSheet: historicalLine.vanillaCakeSheet, vanillaCakeFlavor: historicalLine.vanillaCakeFlavor,
    quantity: 1, subtotalCents: 7900, discountBasisCents: 0, discountPercent: 0, discountCents: 0,
    totalPriceCents: 7900, totalPrice: 79, orderLineCount: 1, orderItemCount: 1, createdAt: now.toISOString(),
    individualPackagingPieces: 0, individualPackagingFeeCents: 0,
    orderLinesJson: JSON.stringify({ version: 1, lines: [historicalLine] }),
  }
  assert.deepEqual(parseStoredOrderLines(historical).lines, [historicalLine])
  assert.deepEqual(
    [publicCakeReservation(historical).orderLines[0].chocolateExtra, publicCakeReservation(historical).orderLines[0].chocolateExtraCents],
    ['none', 0],
  )
})

test('cake API rejects missing or unsupported active Cupcake finishes', () => {
  for (const cupcakeFinish of [undefined, '', 'party-decoration', 'extra-chocolate']) {
    assertApiError('INVALID_CUPCAKE_FINISH', () => buildCakeReservation(
      { ...cakeInput, productId: 'cupcake-dozen', cupcakeFinish },
      { now, reservationNumber: 'VG-C-AU-CUPCAKE-INVALID' },
    ))
  }
})

test('stored legacy Cupcake count orders remain readable while new Cupcake orders require cupcakeFinish', () => {
  const legacyLine = {
    productId: 'cupcake-dozen', cakeSize: '15cm', chocolateType: 'dark', poundAddon: 'none',
    chocolateIcingCount: 0, vanillaCreamCount: 4, partyDecorationCount: 3,
    vanillaCakeSheet: 'vanilla', vanillaCakeFlavor: 'triple-berry', vanillaCakePointColor: 'pink',
    quantity: 1, unitPriceCents: 6000, subtotalCents: 6000, discountPercent: 0, discountCents: 0, totalPriceCents: 6000,
  }
  const historical = {
    productId: legacyLine.productId, cakeSize: legacyLine.cakeSize, chocolateType: legacyLine.chocolateType,
    poundAddon: legacyLine.poundAddon, chocolateIcingCount: legacyLine.chocolateIcingCount,
    vanillaCreamCount: legacyLine.vanillaCreamCount, partyDecorationCount: legacyLine.partyDecorationCount,
    vanillaCakeSheet: legacyLine.vanillaCakeSheet, vanillaCakeFlavor: legacyLine.vanillaCakeFlavor,
    quantity: legacyLine.quantity, totalPrice: 60, subtotalCents: 6000, discountBasisCents: 0,
    discountPercent: 0, discountCents: 0, totalPriceCents: 6000, orderLineCount: 1, orderItemCount: 1,
    createdAt: now.toISOString(), orderLinesJson: JSON.stringify({ version: 1, lines: [legacyLine] }),
  }

  assert.deepEqual(parseStoredOrderLines(historical).lines, [legacyLine])
  assert.deepEqual(publicCakeReservation(historical).orderLines, [{
    ...legacyLine,
    chocolateExtra: 'none',
    chocolateExtraCents: 0,
  }])
})

test('cake API derives protected fields and cents on the server', () => {
  const reservation = buildCakeReservation(
    {
      ...cakeInput,
      quantity: 2,
      totalPrice: 1,
      totalPriceCents: 1,
      status: '픽업완료',
      paymentStatus: '입금확인',
      adminMemo: 'forged',
    },
    { now, reservationNumber: 'VG-C-AU-TEST' },
  )

  assert.equal(reservation.reservationNumber, 'VG-C-AU-TEST')
  assert.equal(reservation.customerPhone, '0412345678')
  assert.equal(reservation.status, '예약신청')
  assert.equal(reservation.paymentStatus, '입금대기')
  assert.equal(reservation.adminMemo, '')
  assert.equal(reservation.totalPrice, 158)
  assert.equal(reservation.totalPriceCents, 15800)
  assert.equal(reservation.cacaoPercent, '기본')
})

test('cake API prices Fresh Lemon Cupcake packs, excludes promo, and supports multiple identical packs', () => {
  const prices = {
    'fresh-lemon-cupcakes-6': 36,
    'fresh-lemon-cupcakes-8': 45,
    'fresh-lemon-cupcakes-12': 65,
    'fresh-lemon-cupcakes-16': 85,
  }

  for (const [productId, expectedPrice] of Object.entries(prices)) {
    const reservation = buildCakeReservation(
      { ...cakeInput, productId, quantity: 1, cakeSize: '22cm', poundAddon: 'extra-chocolate', promoCode: 'CHOCOLATE' },
      { now, reservationNumber: `VG-C-AU-${productId}` },
    )
    assert.equal(reservation.totalPrice, expectedPrice)
    assert.equal(reservation.totalPriceCents, expectedPrice * 100)
    assert.equal(reservation.quantity, 1)
    assert.equal(reservation.cakeSize, '15cm')
    assert.equal(reservation.poundAddon, 'none')
    assert.equal(reservation.requestNote.includes('[Promo'), false)
  }

  const twoPacks = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-6', quantity: 2, chocolateIcingCount: 3 },
    { now, reservationNumber: 'VG-C-AU-LEMON-TWO-PACKS' },
  )
  assert.equal(twoPacks.quantity, 2)
  assert.equal(twoPacks.chocolateIcingCount, 3)
  assert.equal(twoPacks.totalPrice, 75)
  assert.equal(twoPacks.totalPriceCents, 7500)
})

test('cake API prices Lemon Cake chocolate icing per piece before promo', () => {
  const sixPack = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-6', quantity: 1, chocolateIcingCount: 3 },
    { now, reservationNumber: 'VG-C-AU-LEMON-6-3' },
  )
  const twelvePack = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-12', quantity: 1, chocolateIcingCount: 8 },
    { now, reservationNumber: 'VG-C-AU-LEMON-12-8' },
  )
  const promoted = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-6', quantity: 1, chocolateIcingCount: 3, promoCode: 'lemoni' },
    { now, reservationNumber: 'VG-C-AU-LEMON-6-3-PROMO' },
  )

  assert.equal(sixPack.chocolateIcingCount, 3)
  assert.equal(sixPack.totalPrice, 37.5)
  assert.equal(sixPack.totalPriceCents, 3750)
  assert.equal(twelvePack.chocolateIcingCount, 8)
  assert.equal(twelvePack.totalPrice, 69)
  assert.equal(promoted.totalPrice, 33.75)
  assert.equal(promoted.totalPriceCents, 3375)
})

test('cake API validates Lemon Cake chocolate icing count and clears it for other products', () => {
  for (const chocolateIcingCount of [-1, 1.5, 7]) {
    assertApiError('INVALID_ICING_COUNT', () => buildCakeReservation(
      { ...cakeInput, productId: 'fresh-lemon-cupcakes-6', quantity: 1, chocolateIcingCount },
      { now, reservationNumber: `VG-C-AU-INVALID-ICING-${chocolateIcingCount}` },
    ))
  }

  const pave = buildCakeReservation(
    { ...cakeInput, productId: 'pave-cake', chocolateIcingCount: 4 },
    { now, reservationNumber: 'VG-C-AU-PAVE-NO-ICING-MIX' },
  )
  assert.equal(pave.chocolateIcingCount, 0)
  assert.equal(pave.totalPrice, 79)
})

test('Chocolate promo policy remains scoped to retired Basque IDs and cannot create a new order', () => {
  assert.equal(getValidPromoCode('choco-basque-cheesecake', ' ChOcOlAtE ', now), 'chocolate')
  assert.equal(getValidPromoCode('brownie-cheesecake', 'chocolate', now), null)
  assertApiError('INVALID_PRODUCT', () => buildCakeReservation(
    { ...cakeInput, productId: 'choco-basque-cheesecake', promoCode: 'chocolate' },
    { now, reservationNumber: 'VG-C-AU-PROMO-RETIRED' },
  ))
  const pound = buildCakeReservation(
    { ...cakeInput, productId: 'pound-cake', promoCode: 'chocolate' },
    { now, reservationNumber: 'VG-C-AU-PROMO-POUND' },
  )
  assert.equal(pound.totalPrice, 45)
  assert.equal(pound.requestNote, 'Happy birthday')
})

test('cake API applies Lemoni promo only to Fresh Lemon Cupcakes and records an audit note', () => {
  const lemon = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-8', quantity: 1, promoCode: ' LeMoNi ' },
    { now, reservationNumber: 'VG-C-AU-PROMO-LEMONI' },
  )
  const brownie = buildCakeReservation(
    { ...cakeInput, productId: 'brownie-cheesecake', brownieCreamOption: 'none', promoCode: 'lemoni' },
    { now, reservationNumber: 'VG-C-AU-LEMONI-BROWNIE' },
  )

  assert.equal(lemon.totalPrice, 40.5)
  assert.equal(lemon.totalPriceCents, 4050)
  assert.match(lemon.requestNote, /^\[Promo lemoni\] 10% discount applied: 45\.00 -> 40\.50/)
  assert.equal(brownie.totalPrice, 85)
  assert.equal(brownie.requestNote, 'Happy birthday')
})

test('cake API expires Chocolate after 15 July and Lemoni after 16 July in Sydney', () => {
  const chocolateValid = getValidPromoCode('choco-basque-cheesecake', 'chocolate', new Date('2026-07-15T13:59:59.000Z'))
  const chocolateExpired = getValidPromoCode('choco-basque-cheesecake', 'chocolate', new Date('2026-07-15T14:00:00.000Z'))
  const lemoniValid = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-8', quantity: 1, pickupDate: '2026-07-18', promoCode: 'lemoni' },
    { now: new Date('2026-07-16T13:59:59.000Z'), reservationNumber: 'VG-C-AU-LEMONI-VALID' },
  )
  const lemoniExpired = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-8', quantity: 1, pickupDate: '2026-07-18', promoCode: 'lemoni' },
    { now: new Date('2026-07-16T14:00:00.000Z'), reservationNumber: 'VG-C-AU-LEMONI-EXPIRED' },
  )

  assert.equal(chocolateValid, 'chocolate')
  assert.equal(chocolateExpired, null)
  assert.equal(lemoniValid.totalPrice, 40.5)
  assert.equal(lemoniExpired.totalPrice, 45)
})

test('cake API rejects invalid consent, quantity, mobile and pickup time', () => {
  assertApiError('CONSENT_REQUIRED', () => buildCakeReservation({ ...cakeInput, privacyConsent: false }, { now }))
  assertApiError('INVALID_QUANTITY', () => buildCakeReservation({ ...cakeInput, quantity: 6 }, { now }))
  assertApiError('INVALID_PHONE', () => buildCakeReservation({ ...cakeInput, customerPhone: '1234' }, { now }))
  assertApiError('INVALID_PRODUCT', () => buildCakeReservation({ ...cakeInput, productId: '__proto__' }, { now }))
  assertApiError('INVALID_REQUEST', () => buildCakeReservation({ ...cakeInput, website: 'spam.example' }, { now }))
  assertApiError('INVALID_PICKUP_TIME', () => buildCakeReservation({ ...cakeInput, pickupTime: '10:07' }, { now }))
  assertApiError('PICKUP_TIME_TOO_SOON', () => buildCakeReservation({ ...cakeInput, pickupDate: '2026-07-10' }, { now }))
})

test('cake API applies the Sydney 20:00 next-day pickup cutoff', () => {
  const beforeEight = new Date('2026-07-10T09:59:59.000Z')
  const atEight = new Date('2026-07-10T10:00:00.000Z')

  assert.doesNotThrow(() => buildCakeReservation(
    { ...cakeInput, pickupDate: '2026-07-11', pickupTime: '10:00' },
    { now: beforeEight },
  ))
  assertApiError('PICKUP_TIME_TOO_SOON', () => buildCakeReservation(
    { ...cakeInput, pickupDate: '2026-07-11', pickupTime: '11:30' },
    { now: atEight },
  ))
  assert.doesNotThrow(() => buildCakeReservation(
    { ...cakeInput, pickupDate: '2026-07-11', pickupTime: '12:00' },
    { now: atEight },
  ))
})

test('cake API authoritatively enforces daily 15-minute Cake pickup windows and the bounded closure', () => {
  for (const [pickupDate, pickupTime] of [
    ['2026-08-27', '08:00'],
    ['2026-08-27', '15:15'],
    ['2026-08-27', '20:00'],
    ['2026-08-29', '08:00'],
    ['2026-08-29', '09:15'],
    ['2026-08-29', '12:00'],
    ['2026-08-29', '20:00'],
  ]) {
    assert.equal(isCakePickupServiceTime(pickupDate, pickupTime), true, `${pickupDate} ${pickupTime}`)
    assert.doesNotThrow(() => buildCakeReservation(
      { ...cakeInput, pickupDate, pickupTime },
      { now, reservationNumber: 'VALID-PICKUP' },
    ))
  }

  for (const [pickupDate, pickupTime, errorCode] of [
    ['2026-08-27', '07:45', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-27', '20:15', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-29', '07:45', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-29', '09:30', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-29', '09:45', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-29', '11:45', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-29', '20:15', 'PICKUP_TIME_UNAVAILABLE'],
    ['2026-08-29', '09:29', 'INVALID_PICKUP_TIME'],
    ['2026-08-29', '11:59', 'INVALID_PICKUP_TIME'],
  ]) {
    assert.equal(isCakePickupServiceTime(pickupDate, pickupTime), false, `${pickupDate} ${pickupTime}`)
    assertApiError(errorCode, () => buildCakeReservation(
      { ...cakeInput, pickupDate, pickupTime },
      { now, reservationNumber: 'PICKUP-CLOSED' },
    ))
  }
})

test('class API derives price and protected fields and validates the second child', () => {
  const reservation = buildClassReservation(
    {
      ...classInput,
      bookingType: '2-friends',
      secondChildName: 'Leo',
      secondChildAge: 10,
      secondChildSchoolYear: 'Year 4',
      totalPrice: 1,
      status: 'Completed',
    },
    { now, reservationNumber: 'VG-KC-AU-TEST' },
  )
  assert.equal(reservation.totalPrice, 198)
  assert.equal(reservation.status, 'Requested')
  assert.equal(reservation.parentEmail, 'jenny@example.com')
  assert.equal(reservation.photoConsent, false)

  assertApiError('INVALID_SECOND_CHILD_NAME', () => buildClassReservation({
    ...classInput,
    bookingType: '2-friends',
    secondChildSchoolYear: 'Year 4',
  }, { now }))
  assertApiError('CONSENT_REQUIRED', () => buildClassReservation({ ...classInput, privacyConsent: false }, { now }))
})

test('Kids Class occupancy and legacy cake openings do not close Cake pickup', () => {
  const slots = ['10:00', '13:00', '16:00'].map((classTime) => ({ classDate: '2026-07-25', classTime }))
  assert.equal(isCakePickupBlocked('2026-07-25', '10:00', slots), false)
  assert.equal(isCakePickupBlocked('2026-07-25', '14:30', slots), false)
  assert.equal(isCakePickupBlocked('2026-07-25', '19:00', slots), false)
  assert.equal(
    isCakePickupBlocked('2026-07-25', '19:00', slots, [{ pickupDate: '2026-07-25', pickupTime: '19:00' }]),
    false,
  )
  assert.equal(
    isCakePickupBlocked('2026-07-25', '19:30', slots, [{ pickupDate: '2026-07-25', pickupTime: '19:00' }]),
    false,
  )
})

test('lookup accepts only a matching full AU mobile number', () => {
  assert.equal(matchesLookupPhone('+61 412 345 678', '0412 345 678'), true)
  assert.equal(matchesLookupPhone('0412 345 678', '+61 412 345 678'), true)
  assert.equal(matchesLookupPhone('0412 345 678', '5678'), false)
  assert.equal(matchesLookupPhone('0412 345 678', ''), false)
  assert.equal(matchesLookupPhone('0412 345 678', '8'), false)
  assert.equal(matchesLookupPhone('0412 345 678', '0000'), false)
})

test('lookup API rejects a last-four-only request before reading reservations', async () => {
  let listCalls = 0
  const databases = {
    async listDocuments() {
      listCalls += 1
      return { documents: [] }
    },
  }
  await assert.rejects(
    () => lookupCake(databases, { reservationNumber: 'VG-C-AU-123', phone: '5678' }),
    (error) => error instanceof ReservationApiError && error.code === 'INVALID_LOOKUP',
  )
  assert.equal(listCalls, 0)
})

test('public lookup response excludes customer PII, notes and raw dollar totals', () => {
  const response = publicCakeReservation({
    ...buildCakeReservation(cakeInput, { now, reservationNumber: 'VG-C-AU-PUBLIC' }),
    customerName: 'Private Name',
    customerPhone: '0412345678',
    requestNote: 'Private message',
    adminMemo: 'Private memo',
  })
  assert.equal(response.reservationNumber, 'VG-C-AU-PUBLIC')
  assert.equal('customerName' in response, false)
  assert.equal('customerPhone' in response, false)
  assert.equal('requestNote' in response, false)
  assert.equal('adminMemo' in response, false)
  assert.equal('totalPrice' in response, false)
  assert.equal(response.totalPriceCents, 7900)
})

test('cake API preserves one-line Lemoni pricing and promo note while storing a versioned line', () => {
  const reservation = buildCakeReservation(
    { ...cakeInput, productId: 'fresh-lemon-cupcakes-8', promoCode: ' LeMoNi ' },
    { now, reservationNumber: 'VG-C-AU-LEGACY-LINE' },
  )
  const stored = parseStoredOrderLines(reservation)

  assert.equal(reservation.productId, 'fresh-lemon-cupcakes-8')
  assert.equal(reservation.quantity, 1)
  assert.equal(reservation.subtotalCents, 4500)
  assert.equal(reservation.discountCents, 450)
  assert.equal(reservation.totalPriceCents, 4050)
  assert.equal(reservation.totalPrice, 40.5)
  assert.equal(reservation.requestNote, '[Promo lemoni] 10% discount applied: 45.00 -> 40.50\nHappy birthday')
  assert.equal(reservation.orderLineCount, 1)
  assert.equal(reservation.orderItemCount, 1)
  assert.equal(reservation.discountBasisCents, 4500)
  assert.equal(stored.version, 1)
  assert.equal(stored.lines.length, 1)
  assert.equal(stored.lines[0].unitPriceCents, 4500)
  assert.doesNotThrow(() => parseStoredOrderLines({
    ...reservation,
    totalPrice: Math.round(reservation.totalPrice),
  }))
})

test('cake API normalizes, authoritatively prices and aggregates two distinct server lines', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', cakeSize: '19cm', chocolateType: 'milk', quantity: 2 },
    { productId: 'pound-cake', poundAddon: 'extra-chocolate', chocolateType: 'milk', quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-MULTI-2' })
  const { lines } = parseStoredOrderLines(reservation)

  assert.deepEqual(
    [reservation.productId, reservation.cakeSize, reservation.chocolateType, reservation.quantity],
    ['pave-cake', '19cm', 'milk', 2],
  )
  assert.deepEqual(
    [reservation.subtotalCents, reservation.discountBasisCents, reservation.discountPercent, reservation.discountCents, reservation.totalPriceCents, reservation.totalPrice],
    [25000, 0, 0, 0, 25000, 250],
  )
  assert.deepEqual([reservation.orderLineCount, reservation.orderItemCount], [2, 3])
  assert.deepEqual(lines.map((line) => [line.productId, line.unitPriceCents, line.subtotalCents, line.totalPriceCents]), [
    ['pave-cake', 9900, 19800, 19800],
    ['pound-cake', 5200, 5200, 5200],
  ])
})

test('cake API authoritatively prices individual packaging after product pricing', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'cupcake-half-dozen', cupcakeFinish: 'basic', individualPackaging: true, quantity: 1 },
    { productId: 'cupcake-dozen', cupcakeFinish: 'basic', individualPackaging: true, quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-PACKAGING' })
  const { lines } = parseStoredOrderLines(reservation)

  assert.deepEqual(
    [reservation.subtotalCents, reservation.individualPackagingPieces, reservation.individualPackagingFeeCents, reservation.totalPriceCents],
    [8600, 18, 900, 9500],
  )
  assert.deepEqual(lines.map((line) => [
    line.productId,
    line.individualPackaging,
    line.individualPackagingPieces,
    line.individualPackagingFeeCents,
    line.totalPriceCents,
  ]), [
    ['cupcake-half-dozen', true, 6, 300, 3400],
    ['cupcake-dozen', true, 12, 600, 6100],
  ])
})

test('cake API makes aggregate selected Cupcake and Lemon packaging free at AUD 100 before discounts', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'cupcake-dozen', cupcakeFinish: 'basic', individualPackaging: true, quantity: 1 },
    { productId: 'fresh-lemon-cupcakes-8', individualPackaging: true, quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-PACKAGING-FREE' })
  const { lines } = parseStoredOrderLines(reservation)

  assert.equal(reservation.subtotalCents, 10000)
  assert.equal(reservation.individualPackagingPieces, 20)
  assert.equal(reservation.individualPackagingFeeCents, 0)
  assert.equal(reservation.totalPriceCents, reservation.subtotalCents)
  assert.deepEqual(lines.map((line) => line.individualPackagingFeeCents), [0, 0])
})

test('stored orders retain a valid legacy piece-based packaging fee for historical display', () => {
  const current = buildCakeReservation(multiCakeInput([
    { productId: 'cupcake-dozen', cupcakeFinish: 'basic', individualPackaging: true, quantity: 2 },
  ]), { now, reservationNumber: 'VG-C-AU-PACKAGING-LEGACY' })
  const currentLine = parseStoredOrderLines(current).lines[0]
  const legacyLine = {
    ...currentLine,
    individualPackagingFeeCents: 1200,
    totalPriceCents: 12200,
  }
  const historical = {
    ...current,
    individualPackagingFeeCents: 1200,
    totalPriceCents: 12200,
    totalPrice: 122,
    orderLinesJson: serializeStoredOrderLines([legacyLine]),
  }

  assert.equal(current.individualPackagingFeeCents, 0)
  assert.doesNotThrow(() => parseStoredOrderLines(historical))
  assert.equal(parseStoredOrderLines(historical).lines[0].individualPackagingFeeCents, 1200)
})

test('cake API rejects invalid or ineligible packaging and ignores forged single-order fees', () => {
  assertApiError('INVALID_INDIVIDUAL_PACKAGING', () => buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', individualPackaging: true, quantity: 1 },
  ]), { now }))
  assertApiError('INVALID_INDIVIDUAL_PACKAGING', () => buildCakeReservation(multiCakeInput([
    { productId: 'cupcake-dozen', cupcakeFinish: 'basic', individualPackaging: 'yes', quantity: 1 },
  ]), { now }))
  assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation(multiCakeInput([
    { productId: 'cupcake-dozen', individualPackaging: true, individualPackagingFeeCents: 1, quantity: 1 },
  ]), { now }))

  const reservation = buildCakeReservation({
    ...cakeInput,
    productId: 'cupcake-half-dozen',
    cupcakeFinish: 'basic',
    individualPackaging: true,
    individualPackagingFeeCents: 1,
    totalPriceCents: 1,
  }, { now })
  assert.equal(reservation.individualPackagingFeeCents, 300)
  assert.equal(reservation.totalPriceCents, 3400)
})

test('multi-line cake API rejects client line metadata, forged prices and top-level legacy line fields', () => {
  for (const forged of [
    { lineKey: 'client-key' },
    { unitPriceCents: 1 },
    { subtotalCents: 1 },
    { totalPriceCents: 1 },
    { promoCode: 'lemoni' },
    { customerName: 'Private' },
    { requestNote: 'Private' },
    { pickupDate: '2099-01-01' },
    { unknown: true },
  ]) {
    assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation(multiCakeInput([
      { productId: 'pave-cake', quantity: 1, ...forged },
    ]), { now }))
  }
  for (const legacyField of ['productId', 'cakeSize', 'chocolateType', 'poundAddon', 'quantity', 'cacaoPercent']) {
    assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation({
      ...multiCakeInput([{ productId: 'pave-cake', quantity: 1 }]),
      [legacyField]: legacyField === 'quantity' ? 1 : 'forged',
    }, { now }))
  }
  for (const orderLines of [null, {}, [], 'lines']) {
    assertApiError('INVALID_ORDER_LINE', () => buildCakeReservation({ ...multiCakeInput([]), orderLines }, { now }))
  }
})

test('multi-line cake API merges normalized hidden-option duplicates in first-seen position', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    {
      productId: 'brownie-cheesecake', brownieCreamOption: 'none', cakeSize: '22cm', chocolateType: 'milk', poundAddon: 'extra-chocolate',
      chocolateIcingCount: 4, vanillaCreamCount: 4, partyDecorationCount: 4,
      vanillaCakeSheet: 'chocolate', vanillaCakeFlavor: 'nutella-chocolate-chip', quantity: 2,
    },
    { productId: 'pave-cake', cakeSize: '15cm', quantity: 1 },
    { productId: 'brownie-cheesecake', brownieCreamOption: 'none', quantity: 3 },
  ]), { now, reservationNumber: 'VG-C-AU-MERGED' })
  const { lines } = parseStoredOrderLines(reservation)

  assert.deepEqual(lines.map((line) => [line.productId, line.quantity]), [
    ['brownie-cheesecake', 5],
    ['pave-cake', 1],
  ])
  assert.deepEqual(
    [lines[0].cakeSize, lines[0].chocolateType, lines[0].poundAddon, lines[0].chocolateIcingCount,
      lines[0].vanillaCreamCount, lines[0].partyDecorationCount, lines[0].vanillaCakeSheet, lines[0].vanillaCakeFlavor],
    ['15cm', 'dark', 'none', 0, 0, 0, 'vanilla', 'triple-berry'],
  )
  assert.deepEqual([reservation.orderLineCount, reservation.orderItemCount], [2, 6])
})

test('multi-line cake API rejects merged quantity overflow, non-integer quantities and unknown products', () => {
  assertApiError('INVALID_QUANTITY', () => buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', cakeSize: '15cm', quantity: 3 },
    { productId: 'pave-cake', cakeSize: '15cm', quantity: 3 },
  ]), { now }))
  for (const quantity of ['1', 0, 1.5, 6]) {
    assertApiError('INVALID_QUANTITY', () => buildCakeReservation(multiCakeInput([
      { productId: 'pave-cake', quantity },
    ]), { now }))
  }
  for (const productId of ['retired4', '__proto__']) {
    assertApiError('INVALID_PRODUCT', () => buildCakeReservation(multiCakeInput([
      { productId, quantity: 1 },
    ]), { now }))
  }
})

test('static promo discounts only eligible lines from one aggregate basis and writes one bounded audit line', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, quantity: 1 },
    { productId: 'pave-cake', cakeSize: '15cm', quantity: 1 },
    { productId: 'fresh-lemon-cupcakes-8', quantity: 1 },
  ], { promoCode: ' LeMoNi ' }), { now, reservationNumber: 'VG-C-AU-MIXED-PROMO' })
  const { lines } = parseStoredOrderLines(reservation)

  assert.deepEqual(
    [reservation.subtotalCents, reservation.discountBasisCents, reservation.discountPercent, reservation.discountCents, reservation.totalPriceCents],
    [16050, 8150, 10, 815, 15235],
  )
  assert.deepEqual(lines.map((line) => [line.productId, line.discountPercent, line.discountCents]), [
    ['fresh-lemon-cupcakes-6', 10, 365],
    ['pave-cake', 0, 0],
    ['fresh-lemon-cupcakes-8', 10, 450],
  ])
  assert.equal(reservation.requestNote, '[Promo lemoni] 10% discount applied: 81.50 -> 73.35\nHappy birthday')
  assert.equal(reservation.requestNote.match(/\[Promo/g)?.length, 1)
})

test('product discounts exclude individual packaging fees', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'fresh-lemon-cupcakes-6', individualPackaging: true, quantity: 1 },
  ], { promoCode: 'lemoni' }), { now, reservationNumber: 'VG-C-AU-PACKAGING-PROMO' })

  assert.deepEqual([
    reservation.subtotalCents,
    reservation.discountBasisCents,
    reservation.discountCents,
    reservation.individualPackagingFeeCents,
    reservation.totalPriceCents,
  ], [3600, 3600, 360, 300, 3540])
})

test('aggregate discount allocation breaks equal fractional ties by canonical key, not request order', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'fresh-lemon-cupcakes-8', chocolateIcingCount: 1, quantity: 1 },
    { productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, quantity: 1 },
  ], { promoCode: '' }), {
    now,
    reservationNumber: 'VG-C-AU-TIE',
    reviewCoupon: { id: 'coupon-tie', rewardPercent: 5, codeLast4: 'Q2MK' },
  })
  const { lines } = parseStoredOrderLines(reservation)

  assert.deepEqual(lines.map((line) => [line.productId, line.discountCents]), [
    ['fresh-lemon-cupcakes-8', 227],
    ['fresh-lemon-cupcakes-6', 183],
  ])
  assert.equal(reservation.discountBasisCents, 8200)
  assert.equal(reservation.discountCents, 410)
})

test('review and manual coupon percentages apply once across every normalized line', () => {
  for (const [rewardPercent, expectedDiscount, expectedTotal] of [[5, 578, 10972], [10, 1155, 10395]]) {
    const reservation = buildCakeReservation(multiCakeInput([
      { productId: 'pave-cake', quantity: 1 },
      { productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, quantity: 1 },
    ], { promoCode: '' }), {
      now,
      reservationNumber: `VG-C-AU-REVIEW-${rewardPercent}`,
      reviewCoupon: { id: `coupon-${rewardPercent}`, rewardPercent, codeLast4: 'Q2MK' },
    })
    const { lines } = parseStoredOrderLines(reservation)
    assert.equal(reservation.discountBasisCents, 11550)
    assert.equal(reservation.discountPercent, rewardPercent)
    assert.equal(reservation.discountCents, expectedDiscount)
    assert.equal(reservation.totalPriceCents, expectedTotal)
    assert.deepEqual(lines.map((line) => line.discountPercent), [rewardPercent, rewardPercent])
    assert.equal(reservation.requestNote, 'Happy birthday')
  }
})

test('stored order line JSON contains only canonical order and authoritative price fields', () => {
  const rawPromo = ' LeMoNi '
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, quantity: 1 },
  ], { promoCode: rawPromo }), { now, reservationNumber: 'VG-C-AU-SAFE-JSON' })
  const payload = JSON.parse(reservation.orderLinesJson)
  const allowed = [
    'productId', 'cakeSize', 'chocolateType', 'poundAddon', 'cupcakeFinish', 'chocolateIcingCount', 'vanillaCreamCount',
    'partyDecorationCount', 'vanillaCakeSheet', 'vanillaCakeFlavor', 'vanillaCakePointColor', 'quantity', 'unitPriceCents',
    'chocolateExtra', 'chocolateExtraCents', 'subtotalCents', 'discountPercent', 'discountCents', 'totalPriceCents',
  ].sort()

  assert.deepEqual(Object.keys(payload).sort(), ['lines', 'version'])
  assert.deepEqual(Object.keys(payload.lines[0]).sort(), allowed)
  assert.equal(reservation.orderLinesJson.includes('Jenny Cake'), false)
  assert.equal(reservation.orderLinesJson.includes('0412345678'), false)
  assert.equal(reservation.orderLinesJson.includes('Happy birthday'), false)
  assert.equal(reservation.orderLinesJson.includes(rawPromo.trim()), false)
  assert.equal(reservation.orderLinesJson.includes('lineKey'), false)
})

test('stored order line parser fails closed on malformed, unsupported, empty, extra-key and inconsistent documents', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', quantity: 1 },
    { productId: 'pound-cake', quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-PARSE' })
  const parsed = JSON.parse(reservation.orderLinesJson)
  const withPayload = (payload, overrides = {}) => ({ ...reservation, ...overrides, orderLinesJson: JSON.stringify(payload) })
  const extraKey = JSON.parse(JSON.stringify(parsed))
  extraKey.lines[0].customerName = 'Private'
  const badPrice = JSON.parse(JSON.stringify(parsed))
  badPrice.lines[0].totalPriceCents -= 1

  assert.equal(parseStoredOrderLines({ reservationNumber: 'legacy' }), null)
  for (const document of [
    { ...reservation, orderLinesJson: '{' },
    withPayload({ version: 2, lines: parsed.lines }),
    withPayload({ version: 1, lines: [] }),
    withPayload(extraKey),
    withPayload(badPrice),
    { ...reservation, totalPriceCents: reservation.totalPriceCents + 1 },
    { ...reservation, orderLineCount: 99 },
    { ...reservation, orderItemCount: 99 },
    { ...reservation, productId: 'pound-cake' },
  ]) {
    assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(document), 500)
  }
  assertApiError('INVALID_STORED_ORDER', () => publicCakeReservation({ ...reservation, orderLinesJson: '{' }), 500)
})

test('stored order parser keeps approved marker-free pre-price-update cake lines readable', () => {
  const legacyCases = [
    ['pave-cake', '15cm', 7500],
    ['pave-cake', '19cm', 9500],
    ['pave-cake', '22cm', 11500],
    ['vanilla-fresh-cream-cake', '15cm', 7500],
    ['vanilla-fresh-cream-cake', '19cm', 9800],
    ['vanilla-fresh-cream-cake', '22cm', 13900],
    ['buttercream-cake', '15cm', 7500],
    ['buttercream-cake', '19cm', 9800],
    ['buttercream-cake', '22cm', 13900],
    ['brownie-cheesecake', '15cm', 5800],
    ['pave-brownie-cheesecake', '15cm', 6800],
  ]

  for (const [productId, cakeSize, legacyUnitPriceCents] of legacyCases) {
    const current = buildCakeReservation({
      ...cakeInput,
      productId,
      cakeSize,
      ...(['brownie-cheesecake', 'pave-brownie-cheesecake'].includes(productId)
        ? { brownieCreamOption: 'none' }
        : {}),
      totalPrice: 1,
      totalPriceCents: 1,
    }, { now, reservationNumber: `VG-C-AU-LEGACY-PRICE-${productId}-${cakeSize}` })
    const historical = structuredClone(current)
    const payload = JSON.parse(historical.orderLinesJson)
    if (productId === 'brownie-cheesecake') delete payload.lines[0].brownieCreamOption
    payload.lines[0].unitPriceCents = legacyUnitPriceCents
    payload.lines[0].subtotalCents = legacyUnitPriceCents
    payload.lines[0].totalPriceCents = legacyUnitPriceCents
    historical.orderLinesJson = JSON.stringify(payload)
    historical.subtotalCents = legacyUnitPriceCents
    historical.totalPriceCents = legacyUnitPriceCents
    historical.totalPrice = legacyUnitPriceCents / 100

    assert.equal(parseStoredOrderLines(historical).lines[0].unitPriceCents, legacyUnitPriceCents)
  }



  for (const brownieCreamOption of ['none', 'fresh-cream']) {
    const underpricedBrownie = buildCakeReservation({
      ...cakeInput,
      productId: 'brownie-cheesecake',
      brownieCreamOption,
      totalPrice: 1,
      totalPriceCents: 1,
    }, { now, reservationNumber: `VG-C-AU-BROWNIE-LEGACY-FORGERY-${brownieCreamOption}` })
    const underpricedPayload = JSON.parse(underpricedBrownie.orderLinesJson)
    underpricedPayload.lines[0].unitPriceCents = 5800
    underpricedPayload.lines[0].subtotalCents = 5800
    underpricedPayload.lines[0].totalPriceCents = 5800
    underpricedBrownie.orderLinesJson = JSON.stringify(underpricedPayload)
    underpricedBrownie.subtotalCents = 5800
    underpricedBrownie.totalPriceCents = 5800
    underpricedBrownie.totalPrice = 58
    assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(underpricedBrownie), 500)
    assertApiError('INVALID_STORED_ORDER', () => publicCakeReservation(underpricedBrownie), 500)
  }

  const forged = buildCakeReservation({ ...cakeInput, totalPrice: 1, totalPriceCents: 1 }, {    now,
    reservationNumber: 'VG-C-AU-LEGACY-PRICE-FORGED',
  })
  const forgedPayload = JSON.parse(forged.orderLinesJson)
  forgedPayload.lines[0].unitPriceCents = 7800
  forgedPayload.lines[0].subtotalCents = 7800
  forgedPayload.lines[0].totalPriceCents = 7800
  forged.orderLinesJson = JSON.stringify(forgedPayload)
  forged.subtotalCents = 7800
  forged.totalPriceCents = 7800
  forged.totalPrice = 78
  assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(forged), 500)
})

test('stored order parser requires aggregate and first-line projections for versioned documents', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', cakeSize: '19cm', chocolateType: 'milk', quantity: 2 },
    { productId: 'pound-cake', poundAddon: 'extra-chocolate', quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-REQUIRED-PROJECTIONS' })
  const requiredKeys = [
    'subtotalCents', 'discountBasisCents', 'discountPercent', 'discountCents', 'totalPriceCents', 'totalPrice',
    'orderLineCount', 'orderItemCount', 'productId', 'cakeSize', 'chocolateType', 'poundAddon',
    'chocolateIcingCount', 'vanillaCreamCount', 'partyDecorationCount', 'vanillaCakeSheet', 'vanillaCakeFlavor', 'quantity',
  ]
  for (const key of requiredKeys) {
    const incomplete = { ...reservation }
    delete incomplete[key]
    assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(incomplete), 500)
  }
})

test('stored order parser rejects missing, partial, or ineligible discount provenance', () => {
  const review = buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', quantity: 1 },
    { productId: 'pound-cake', quantity: 1 },
  ], { promoCode: '' }), {
    now,
    reservationNumber: 'VG-C-AU-REVIEW-PROVENANCE',
    reviewCoupon: { id: 'review-proof', rewardPercent: 10, codeLast4: 'Q2MK' },
  })
  const missingProvenance = { ...review }
  delete missingProvenance.reviewCouponId
  delete missingProvenance.appliedPromoCodeLast4
  assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(missingProvenance), 500)

  const validManual = buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', quantity: 1 },
    { productId: 'pound-cake', quantity: 1 },
  ], { promoCode: '' }), {
    now,
    reservationNumber: 'VG-C-AU-MANUAL-PROVENANCE',
    reviewCoupon: { id: 'manual:coupon-proof', rewardPercent: 5, codeLast4: 'Q2MK' },
  })
  assert.doesNotThrow(() => parseStoredOrderLines(validManual))
  for (const reviewCouponId of ['manual:', 'manual:bad space', 'manual:_bad']) {
    assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines({ ...validManual, reviewCouponId }), 500)
  }
  assertApiError(
    'INVALID_STORED_ORDER',
    () => parseStoredOrderLines({ ...review, reviewCouponId: 'manual:coupon-proof' }),
    500,
  )

  const partialPayload = JSON.parse(review.orderLinesJson)
  partialPayload.lines[1].discountPercent = 0
  partialPayload.lines[1].discountCents = 0
  partialPayload.lines[1].totalPriceCents = partialPayload.lines[1].subtotalCents
  const partialReview = {
    ...review,
    orderLinesJson: JSON.stringify(partialPayload),
    discountBasisCents: partialPayload.lines[0].subtotalCents,
    discountCents: partialPayload.lines[0].discountCents,
    totalPriceCents: partialPayload.lines.reduce((sum, line) => sum + line.totalPriceCents, 0),
  }
  partialReview.totalPrice = partialReview.totalPriceCents / 100
  assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(partialReview), 500)

  const staticOrder = buildCakeReservation(multiCakeInput([
    { productId: 'fresh-lemon-cupcakes-6', chocolateIcingCount: 1, quantity: 1 },
    { productId: 'pave-cake', quantity: 1 },
  ], { promoCode: 'lemoni' }), { now, reservationNumber: 'VG-C-AU-STATIC-PROVENANCE' })
  const ineligiblePayload = JSON.parse(staticOrder.orderLinesJson)
  ineligiblePayload.lines[0].discountPercent = 0
  ineligiblePayload.lines[0].discountCents = 0
  ineligiblePayload.lines[0].totalPriceCents = ineligiblePayload.lines[0].subtotalCents
  ineligiblePayload.lines[1].discountPercent = 10
  ineligiblePayload.lines[1].discountCents = 750
  ineligiblePayload.lines[1].totalPriceCents = ineligiblePayload.lines[1].subtotalCents - 750
  const ineligibleStatic = {
    ...staticOrder,
    orderLinesJson: JSON.stringify(ineligiblePayload),
    discountBasisCents: 7500,
    discountCents: 750,
    totalPriceCents: ineligiblePayload.lines.reduce((sum, line) => sum + line.totalPriceCents, 0),
  }
  ineligibleStatic.totalPrice = ineligibleStatic.totalPriceCents / 100
  assertApiError('INVALID_STORED_ORDER', () => parseStoredOrderLines(ineligibleStatic), 500)
})

test('public cake projection exposes sanitized multi-lines and synthesizes sanitized legacy counts', () => {
  const reservation = buildCakeReservation(multiCakeInput([
    { productId: 'pave-cake', cakeSize: '19cm', quantity: 2 },
    { productId: 'pound-cake', poundAddon: 'vanilla-cream', quantity: 1 },
  ]), { now, reservationNumber: 'VG-C-AU-PUBLIC-MULTI' })
  const response = publicCakeReservation({
    ...reservation,
    customerName: 'Private Name', customerPhone: '0412345678', requestNote: 'Private note', adminMemo: 'Private memo',
  })

  assert.deepEqual([response.orderLineCount, response.orderItemCount], [2, 3])
  assert.deepEqual(response.orderLines.map((line) => [line.productId, line.quantity]), [['pave-cake', 2], ['pound-cake', 1]])
  assert.deepEqual(response.orderLines.map((line) => [
    line.unitPriceCents, line.subtotalCents, line.discountPercent, line.discountCents, line.totalPriceCents,
  ]), [[9900, 19800, 0, 0, 19800], [5500, 5500, 0, 0, 5500]])
  assert.deepEqual([
    response.subtotalCents, response.discountBasisCents, response.discountPercent,
    response.discountCents, response.totalPriceCents,
  ], [25300, 0, 0, 0, 25300])
  assert.equal(JSON.stringify(response.orderLines).includes('Private'), false)

  const currentBrownie = buildCakeReservation({
    ...cakeInput,
    productId: 'brownie-cheesecake',
    brownieCreamOption: 'none',
  }, { now, reservationNumber: 'VG-C-AU-PUBLIC-LEGACY-BROWNIE' })
  const historicalBrowniePayload = JSON.parse(currentBrownie.orderLinesJson)
  delete historicalBrowniePayload.lines[0].brownieCreamOption
  historicalBrowniePayload.lines[0].unitPriceCents = 5800
  historicalBrowniePayload.lines[0].subtotalCents = 5800
  historicalBrowniePayload.lines[0].totalPriceCents = 5800
  const historicalBrownie = publicCakeReservation({
    ...currentBrownie,
    orderLinesJson: JSON.stringify(historicalBrowniePayload),
    subtotalCents: 5800,
    totalPriceCents: 5800,
    totalPrice: 58,
  })
  assert.equal(Object.hasOwn(historicalBrownie.orderLines[0], 'brownieCreamOption'), false)

  const legacy = publicCakeReservation({
    reservationNumber: 'VG-C-AU-PUBLIC-LEGACY', productId: 'pave-cake', cakeSize: '22cm', chocolateType: 'milk',
    poundAddon: 'none', quantity: 2, pickupDate: '2099-07-11', pickupTime: '10:00', status: '예약신청', paymentStatus: '입금대기',
  })
  assert.deepEqual([legacy.orderLineCount, legacy.orderItemCount], [1, 2])
  assert.equal('totalPriceCents' in legacy, false)
  assert.deepEqual(legacy.orderLines, [{
    productId: 'pave-cake', cakeSize: '22cm', chocolateType: 'milk', poundAddon: 'none', chocolateIcingCount: 0,
    chocolateExtra: 'none', chocolateExtraCents: 0, vanillaCreamCount: 0, partyDecorationCount: 0,
    vanillaCakeSheet: 'vanilla', vanillaCakeFlavor: 'triple-berry', vanillaCakePointColor: 'pink', quantity: 2,
  }])
})

test('versioned order line serialization enforces only the UTF-8 technical byte ceiling', () => {
  const reservation = buildCakeReservation(cakeInput, { now, reservationNumber: 'VG-C-AU-SERIALIZE' })
  const line = parseStoredOrderLines(reservation).lines[0]
  assertApiError('ORDER_TOO_LARGE', () => serializeStoredOrderLines(Array.from({ length: 500 }, () => line)), 413)
})

test('calendar login rejects a wrong PIN and returns a signed token for the configured PIN', () => {
  const env = {
    CALENDAR_VIEW_PIN: '123456',
    CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough',
  }
  assertApiError('CALENDAR_UNAUTHORIZED', () => calendarLogin({ pin: '000000' }, env, now))
  const result = calendarLogin({ pin: '123456' }, env, now)
  assert.equal(typeof result.token, 'string')
  assert.ok(result.token.length > 40)
})

test('calendar API returns only sanitised events for the requested month', async () => {
  const env = {
    CALENDAR_VIEW_PIN: '123456',
    CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough',
  }
  const { token } = calendarLogin({ pin: '123456' }, env, now)
  const calls = []
  const databases = {
    async listDocuments(request) {
      calls.push(request)
      if (request.collectionId === 'reservations') {
        return { documents: [{
          $id: 'cake-1', pickupDate: '2026-07-25', pickupTime: '10:00', productId: 'pave-cake', quantity: 1,
          customerName: 'Private', customerPhone: '0412345678', status: '예약확정', adminMemo: 'Private',
        }] }
      }
      if (calls.length === 2) return { documents: [{
        $id: 'class-1', classDate: '2026-07-25', classTime: '11:00',
        advancedClassDate: '2026-08-01', advancedClassTime: '13:00', coursePlan: 'basic-advanced-package',
        durationMinutes: 90, advancedDurationMinutes: 120, extensionMinutes: 0, advancedExtensionMinutes: 0,
        subtotalCents: 25800, discountPercent: 5, discountCents: 1290, totalPriceCents: 24510,
        parentName: 'Private', childName: 'Private', status: 'Requested', allergyNote: 'Private',
      }] }
      return { documents: [{
        $id: 'class-2', classDate: '2026-06-28', classTime: '10:00',
        advancedClassDate: '2026-07-26', advancedClassTime: '13:00', coursePlan: 'basic-advanced-package',
        durationMinutes: 90, advancedDurationMinutes: 150, extensionMinutes: 0, advancedExtensionMinutes: 30,
        subtotalCents: 27800, discountPercent: 5, discountCents: 1290, totalPriceCents: 26510,
        parentName: 'Private', childName: 'Private', status: 'Requested', allergyNote: 'Private',
      }] }
    },
  }

  const result = await listCalendarEvents(databases, { token, month: '2026-07' }, env, now)
  assert.equal(calls.length, 3)
  assert.equal(result.month, '2026-07')
  assert.deepEqual(result.events.map((event) => [event.kind, event.date, event.time]), [
    ['cake', '2026-07-25', '10:00'],
    ['class', '2026-07-25', '11:00'],
    ['class', '2026-07-26', '13:00'],
  ])
  assert.equal(result.events.some((event) => event.date === '2026-08-01'), false)
  assert.equal(JSON.stringify(result).includes('Private'), false)
  assert.equal(JSON.stringify(result).includes('0412345678'), false)
})

test('PIN calendar independently paginates 201 cakes, 201 primary and 201 advanced appointments with tied dates', async () => {
  const env = { CALENDAR_VIEW_PIN: '123456', CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough' }
  const { token } = calendarLogin({ pin: env.CALENDAR_VIEW_PIN }, env, now)
  const ids = Array.from({ length: 201 }, (_, i) => String(i).padStart(3, '0'))
  const cakes = ids.map(id => ({
    $id: 'cake-' + id, pickupDate: '2026-12-23', pickupTime: '21:00', productId: 'pound-cake', quantity: 1,
  }))
  const lessons = ids.map(id => ({
    $id: 'lesson-' + id, classDate: '2026-12-01', classTime: '11:00', coursePlan: 'basic-advanced-package',
    advancedClassDate: '2026-12-31', advancedClassTime: '13:00', status: 'Confirmed',
  }))
  const pages = { pickupDate: [], classDate: [], advancedClassDate: [] }
  const databases = { async listDocuments({ queries, total }) {
    assert.equal(total, false)
    const query = method => queries.map(q => JSON.parse(q)).find(q => q.method === method)
    const { attribute: field, values: [startDate] } = query('greaterThanEqual')
    assert.equal(startDate, '2026-12-01')
    assert.equal(query('lessThanEqual').attribute, field)
    assert.deepEqual(query('lessThanEqual').values, ['2026-12-31'])
    assert.equal(query('orderAsc').attribute, '$id')
    const rows = field === 'pickupDate' ? cakes : lessons
    const after = query('cursorAfter')?.values[0]
    const start = after ? rows.findIndex(row => row.$id === after) + 1 : 0
    if (after) assert.ok(start > 0)
    pages[field].push(start)
    return { documents: rows.slice(start, start + query('limit').values[0]) }
  } }
  const { events, reviewCount } = await listCalendarEvents(databases, { token, month: '2026-12' }, env, now)
  for (const starts of Object.values(pages)) assert.deepEqual(starts, [0, 100, 200])
  assert.equal(events.length, 603)
  assert.equal(reviewCount ?? 0, 0)
  assert.deepEqual(events.map(row => row.id), [
    ...ids.map(id => 'class:lesson-' + id), ...ids.map(id => 'cake:cake-' + id),
    ...ids.map(id => 'class:lesson-' + id + ':advanced'),
  ])
})

test('PIN calendar isolates corrupt rows, counts each package once, and preserves manual and legacy appointments without leaking failures', async () => {
  const env = { CALENDAR_VIEW_PIN: '123456', CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough', CUSTOM_CAKE_PERSISTENCE_ENABLED: 'true' }
  const { token } = calendarLogin({ pin: env.CALENDAR_VIEW_PIN }, env, now)
  const manual = { ...manualRow(), pickupDate: '2026-12-24', pickupTime: '12:40' }
  const legacy = { $id: 'legacy', pickupDate: '2026-12-25', pickupTime: '20:00', productId: 'pound-cake', quantity: 1, orderLinesJson: null }
  const databases = { async listDocuments({ collectionId }) {
    if (collectionId === 'reservations') return { documents: [
      { ...manual, $id: 'broken-manual', orderLinesJson: '{private' }, manual,
      { ...legacy, $id: 'broken-legacy', orderLinesJson: '{private' }, legacy,
      { ...legacy, $id: 'broken-envelope', orderLineCount: 2 },
      { ...legacy, $id: 'broken-time', pickupTime: 'private@example.com' },
    ] }
    return { documents: [
      { $id: 'lesson', classDate: '2026-12-10', classTime: '11:00', status: 'Cancelled' },
      { $id: 'broken-package', classDate: '2026-12-10', classTime: '11:00', advancedClassDate: '2026-12-26', advancedClassTime: null },
      { $id: 'broken-status', classDate: '2026-12-10', classTime: '11:00', status: 'private@example.com' },
    ] }
  } }
  const repository = { async list() { return [
    { id: 'broken-custom', value: { request: { contractVersion: 'custom-cake.v1' }, lookupResponse: { customer: 'private' } } },
    { id: 'unrelated', value: { request: { contractVersion: 'cake-order.v2' } } },
  ] } }
  const result = await listCalendarEvents(databases, { token, month: '2026-12' }, env, now, repository)
  assert.deepEqual(result.events.map(e => e.id), ['class:lesson', 'cake:synthetic-manual', 'cake:legacy'])
  assert.equal(result.events[0].isCancelled, true)
  assert.equal(result.events[1].time, '12:40')
  assert.match(result.events[1].label, /Gâteau Cupcakes/)
  assert.equal(result.reviewCount, 7)
  assert.doesNotMatch(JSON.stringify(result), /private|broken|Synthetic Buyer|0412345678|INVALID_|orderLinesJson|adminMemo/)
})

test('PIN calendar isolates malformed stored snapshots without weakening strict repository reads or hiding transport errors', async () => {
  const env = { CALENDAR_VIEW_PIN: '123456', CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough', CUSTOM_CAKE_PERSISTENCE_ENABLED: 'true' }
  const { token } = calendarLogin({ pin: env.CALENDAR_VIEW_PIN }, env, now)
  const request = { contractVersion: 'cake-order.v2', requestId: 'private-id' }
  const malformedQuote = {
    currency: 'AUD', pricingPolicyVersion: 'cake-order.2026-09.v2', pricedAt: '2026-12-01T00:00:00.000Z',
    lines: [null], subtotalCents: 100,
  }
  const nested = {
    format: 'custom-cake-storage.v1', historyCounts: { quoteHistory: 0, transitionAudit: 0, acceptanceHistory: 0 },
    body: JSON.stringify({ request, creationResponse: { ...request, pricing: malformedQuote }, lookupResponse: request }),
  }
  const databases = { async listDocuments({ collectionId }) {
    if (collectionId === 'snapshots') return { documents: [
      { $id: 'private', schemaVersion: 1, payloadJson: '{private' },
      { $id: 'private-nested', schemaVersion: 1, payloadJson: JSON.stringify(nested) },
    ] }
    return { documents: [] }
  } }
  const repository = createCustomCakeRepository(databases, {
    enabled: true, databaseId: 'db', bucketId: 'bucket', ...Object.fromEntries(CUSTOM_CAKE_RESOURCE_KEYS.map(key => [key, key])),
  })
  await assert.rejects(repository.list('snapshots'), /PERSISTENCE_INVALID_RECORD/)
  const input = { token, month: '2026-12' }
  assert.deepEqual(await listCalendarEvents(databases, input, env, now, repository), { month: '2026-12', events: [], reviewCount: 2 })
  databases.listDocuments = async () => { throw new Error('NETWORK_FAILED') }
  await assert.rejects(listCalendarEvents(databases, input, env, now, repository), /NETWORK_FAILED/)
  databases.listDocuments = async () => ({ documents: Array.from({ length: 100 }, (_, i) => ({ $id: 'same-page-' + i })) })
  await assert.rejects(listCalendarEvents(databases, input, { ...env, CUSTOM_CAKE_PERSISTENCE_ENABLED: 'false' }, now), /CALENDAR_UNAVAILABLE/)
})

test('calendar includes custom cake schedules beyond 1,000 snapshots without customer PII or changing the admin list limit', async () => {
  const env = {
    CALENDAR_VIEW_PIN: '123456',
    CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough',
    CUSTOM_CAKE_PERSISTENCE_ENABLED: 'true',
  }
  const { token } = calendarLogin({ pin: '123456' }, env, now)
  let databaseCall = 0
  const databases = { async listDocuments() {
    databaseCall++
    if (databaseCall === 1) return { documents: [{ $id: 'cake-1', pickupDate: '2026-07-25', pickupTime: '10:00', productId: 'pave-cake', quantity: 1, status: '예약확정' }] }
    if (databaseCall === 2) return { documents: [{ $id: 'class-1', classDate: '2026-07-25', classTime: '11:00', status: 'Requested' }] }
    return { documents: [] }
  } }
  const lookup = (requestNumber, status, pickupDate) => ({
    contractVersion: 'custom-cake.v1', requestNumber, status,
    customer: { customerName: 'Private Customer', customerPhone: '0412345678', customerEmail: 'private@example.com' },
    pickup: { pickupDate, pickupTime: '12:30' },
    lines: [{ kind: 'custom-cake', tier: 'single', size: '6in', quantity: 1, designNote: 'Private design', figurineSource: 'shop', photoRefs: ['private-photo'] }],
  })
  const earlierRows = Array.from({ length: 1000 }, (_, index) => ({
    id: `page-one-${String(index).padStart(3, '0')}`,
    value: { request: { contractVersion: 'custom-cake.v1' }, lookupResponse: lookup(`OUTSIDE-${index}`, 'requested', '2026-08-01') },
  }))
  const finalPage = [
    ['CUSTOM-REQUESTED', 'requested'], ['CUSTOM-CONFIRMED', 'confirmed'], ['CUSTOM-CANCELLED', 'cancelled'],
  ].map(([requestNumber, status], index) => ({ id: `page-two-${index}`, value: { request: { contractVersion: 'custom-cake.v1' }, lookupResponse: lookup(requestNumber, status, '2026-07-26') } }))
  const snapshots = [...earlierRows, ...finalPage]
  const cursors = []
  const repository = { async list(kind, options) {
    assert.equal(kind, 'snapshots'); cursors.push(options.cursor)
    const start = options.cursor ? snapshots.findIndex(row => row.id === options.cursor) + 1 : 0
    return snapshots.slice(start, start + options.limit)
  } }

  const result = await listCalendarEvents(databases, { token, month: '2026-07' }, env, now, repository)
  assert.equal(cursors.length, 11)
  assert.equal(cursors.at(-1), 'page-one-999')
  assert.equal((await scanCustomCakeSnapshots(repository)).length, 1000)
  assert.deepEqual(result.events.filter(event => event.id.startsWith('custom-cake:')).map(event => [event.id, event.status, event.isCancelled]), [
    ['custom-cake:CUSTOM-REQUESTED', 'Requested', false],
    ['custom-cake:CUSTOM-CONFIRMED', 'Confirmed', false],
    ['custom-cake:CUSTOM-CANCELLED', 'Cancelled', true],
  ])
  assert.ok(result.events.some(event => event.id === 'cake:cake-1'))
  assert.ok(result.events.some(event => event.id === 'class:class-1'))
  const json = JSON.stringify(result)
  for (const privateValue of ['Private Customer', '0412345678', 'private@example.com', 'Private design', 'private-photo']) assert.equal(json.includes(privateValue), false)
})

test('calendar handles empty enabled custom snapshots without changing legacy events', async () => {
  const env = { CALENDAR_VIEW_PIN: '123456', CALENDAR_TOKEN_SECRET: 'a-calendar-test-secret-that-is-long-enough', CUSTOM_CAKE_PERSISTENCE_ENABLED: 'true' }
  const { token } = calendarLogin({ pin: '123456' }, env, now)
  const databases = { async listDocuments() { return { documents: [] } } }
  const repository = { async list() { return [] } }
  assert.deepEqual(await listCalendarEvents(databases, { token, month: '2026-07' }, env, now, repository), { month: '2026-07', events: [] })
})

test('cake creation is idempotent without reading Class or legacy Cake-opening collections', async () => {
  const requestId = 'f65f7e08-20f7-4b4a-b12a-6b42c043b268'
  const documents = new Map()
  let creates = 0
  const databases = {
    async getDocument({ documentId }) {
      const document = documents.get(documentId)
      if (!document) throw new AppwriteException('Not found', 404, 'document_not_found')
      return document
    },
    async listDocuments({ collectionId }) {
      assert.equal(collectionId, 'reservations')
      return { documents: [] }
    },
    async createDocument({ documentId, data }) {
      creates += 1
      const document = { $id: documentId, ...data }
      documents.set(documentId, document)
      return document
    },
  }

  const futureCakeInput = {
    ...cakeInput,
    productId: 'fresh-lemon-cupcakes-6',
    chocolateIcingCount: 3,
    quantity: 1,
    pickupDate: '2099-07-11',
  }
  const runtimeConfig = {
    cakeDatabaseId: 'verygood_cake_au', cakeReservationsId: 'reservations',
    reviewCouponsId: 'review_coupons', manualCouponsId: 'manual_coupons',
    reviewCouponHmacSecret: Buffer.alloc(32, 7),
  }
  const first = await createCake(databases, { ...futureCakeInput, requestId }, { runtimeConfig })
  const retry = await createCake(databases, { ...futureCakeInput, requestId }, { runtimeConfig })
  assert.equal(creates, 1)
  assert.equal(first.chocolateIcingCount, 3)
  assert.equal(first.totalPriceCents, 3750)
  assert.equal(retry.id, first.id)
  assert.equal(retry.reservationNumber, first.reservationNumber)
})
