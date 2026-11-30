import assert from 'node:assert/strict'
import test from 'node:test'
import * as campaign from '../appwrite-functions/reservation-api/src/family-campaign.js'

const { assertFamilyEligible, familyDiscountCents, isFamilyCode } = campaign
const during = new Date('2026-12-20T01:00:00Z')
const invalid = { code: 'PROMO_CODE_INVALID' }

test('recognizes only the whole ASCII code, without coercion or stacked codes', () => {
  for (const code of ['1SFAMILY', ' 1sFaMiLy\t']) assert.equal(isFamilyCode(code), true)
  for (const code of [undefined, null, {}, ['1SFAMILY'], '', '1SFAMILIES', '1ſFAMILY', '1S FAMILY', 'JENNIETEST7', '1SFAMILY,JENNIETEST7']) {
    assert.equal(isFamilyCode(code), false)
    assert.throws(() => assertFamilyEligible(code, during), invalid)
  }
})

test('uses Sydney submission midnights, to the millisecond', () => {
  for (const [instant, eligible] of [
    ['2026-11-30T12:59:59.999Z', false], ['2026-11-30T13:00:00.000Z', true],
    ['2027-01-31T12:59:59.999Z', true], ['2027-01-31T13:00:00.000Z', false],
  ]) {
    const check = () => assertFamilyEligible(' 1sfamily ', new Date(instant))
    if (eligible) assert.doesNotThrow(check); else assert.throws(check, invalid)
  }
})

test('eligibility requires a valid server Date, not an absent value, timestamp string or pickup day', () => {
  for (const now of [undefined, null, NaN, new Date(NaN), '2026-12-01', during.toISOString(), +during]) {
    assert.throws(() => assertFamilyEligible('1SFAMILY', now), invalid)
  }
})

test('separate orders for the same customer can reuse the code without registering a use', () => {
  const bookings = [
    { customer: 'guest-a', kind: 'ordinary', cents: 2400 },
    { customer: 'guest-a', kind: 'custom', cents: 12005 },
    { customer: 'guest-b', kind: 'ordinary', cents: 2400 },
    { customer: 'guest-a', kind: 'custom', cents: 9900 },
    { customer: 'guest-a', kind: 'ordinary', cents: 2400 },
  ]
  // Only submission time, code and net price enter the rule, never the customer or order type.
  const discounts = bookings.map(({ cents }) => {
    assertFamilyEligible('1SFAMILY', during)
    return familyDiscountCents(cents)
  })
  assert.deepEqual(discounts, [240, 1201, 240, 990, 240])
  assert.deepEqual(Object.keys(campaign).sort(), ['assertFamilyEligible', 'assertFamilyEligibleAt', 'familyDiscountCents', 'isFamilyCode'])
})

test('pure V2 pricing accepts only a finite server timestamp inside the same Sydney window', () => {
  const open = Date.parse('2026-11-30T13:00:00Z'), close = Date.parse('2027-01-31T13:00:00Z')
  for (const time of [open, close - 1]) assert.doesNotThrow(() => campaign.assertFamilyEligibleAt('1SFAMILY', time))
  for (const time of [open - 1, close, String(open), during, NaN, Infinity, null]) assert.throws(() => campaign.assertFamilyEligibleAt('1SFAMILY', time), invalid)
})

test('rounds 10% of net eligible product cents once; no minimum or rounding overflow', () => {
  // A $30 product after $6 built-in savings, with $2.50 packaging billed separately.
  assert.equal(familyDiscountCents(3000 - 600), 240)
  for (const cents of [0, 1, 4, 5, 14, 15, 99, ...Array.from({ length: 12 }, (_, i) => Number.MAX_SAFE_INTEGER - i)]) {
    assert.equal(familyDiscountCents(cents), Number((BigInt(cents) + 5n) / 10n))
  }
  for (const cents of [-1, 0.5, NaN, Infinity, '100', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => familyDiscountCents(cents), { code: 'ORDER_AMOUNT_OVERFLOW' })
  }
})
