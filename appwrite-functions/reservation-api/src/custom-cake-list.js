export const CUSTOM_CAKE_LIST_PAGE_SIZE = 100
export const CUSTOM_CAKE_LIST_MAX_PAGES = 10
export const CUSTOM_CAKE_ADMIN_RESULT_LIMIT = 200

const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
const fail = () => { throw Object.assign(new Error('PERSISTENCE_INVALID_RECORD'), { code: 'PERSISTENCE_INVALID_RECORD' }) }
const lookupKeys = ['contractVersion', 'requestNumber', 'status', 'customer', 'pickup', 'lines', 'quote', 'paidSmoreLines', 'acceptance', 'acceptanceHistory']
const quoteKeys = ['currency', 'pricingPolicyVersion', 'promotionEligibilityAt', 'baseCents', 'cakeDiscountCents', 'paidSmoreQuantity', 'paidSmoreTotalCents', 'giftSmoreQuantity', 'knownTotalCents', 'isFinalQuote', 'designExtraCents', 'figurineExtraCents', 'finalTotalCents', 'quoteVersion']
const customLineKeys = ['kind', 'lineId', 'parentCakeLineId', 'productId', 'quantity', 'tier', 'size', 'designNote', 'figurineSource', 'photoRefs']
const smoreLineKeys = ['kind', 'lineId', 'productId', 'quantity', 'parentCakeLineId']
const pricedSmoreKeys = [...smoreLineKeys, 'unitPriceCents', 'subtotalCents', 'discountPercent', 'discountCents', 'totalCents']
const acceptanceKeys = ['acceptedQuoteVersion', 'acceptedAt']

function safeCustomCakeLookup(value) {
  if (!exact(value, lookupKeys)
    || !exact(value.customer, ['customerName', 'customerPhone', 'customerEmail'])
    || !exact(value.pickup, ['pickupDate', 'pickupTime'])
    || !exact(value.quote, [...quoteKeys, ...(Object.hasOwn(value.quote || {}, 'familyDiscountCents') ? ['familyDiscountCents'] : []), ...(Object.hasOwn(value.quote || {}, 'manualDiscount') ? ['manualDiscount'] : [])])
    || !Array.isArray(value.lines) || !value.lines.every(line => exact(line, line.kind === 'custom-cake' ? customLineKeys : smoreLineKeys))
    || !Array.isArray(value.paidSmoreLines) || !value.paidSmoreLines.every(line => exact(line, pricedSmoreKeys))
    || (value.acceptance !== null && !exact(value.acceptance, acceptanceKeys))
    || !Array.isArray(value.acceptanceHistory) || !value.acceptanceHistory.every(item => exact(item, acceptanceKeys))) fail()
  return structuredClone(value)
}

export async function scanCustomCakeSnapshots(repository, { forCalendar = false } = {}) {
  const rows = []
  const cursors = new Set()
  let cursor
  // The admin recent-request list is bounded. The monthly calendar must find
  // every appointment, including those beyond the first 1,000 snapshots.
  for (let page = 0; forCalendar || page < CUSTOM_CAKE_LIST_MAX_PAGES; page++) {
    const batch = await repository.list('snapshots', {
      limit: CUSTOM_CAKE_LIST_PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
      ...(forCalendar ? { isolateInvalidSnapshots: true } : {}),
    })
    rows.push(...batch)
    if (batch.length < CUSTOM_CAKE_LIST_PAGE_SIZE) break
    cursor = batch.at(-1).id
    if (forCalendar && (!cursor || cursors.has(cursor))) fail()
    cursors.add(cursor)
  }
  return rows
}

export async function listRecentCustomCakeRequests(repository, { familyAware = false } = {}) {
  const rows = await scanCustomCakeSnapshots(repository)
  const snapshots = rows
    .filter(row => row.value.request.contractVersion === 'custom-cake.v1')
    .map(row => safeCustomCakeLookup(row.value.lookupResponse))
  // The released table has no notice field. This is a historical view only;
  // operators must reload /admin/custom-cakes and see '가족 할인 포함' before
  // using its count for current work. Never invent a booking or rewrite money.
  const visible = familyAware ? snapshots : snapshots.filter(s => !Object.hasOwn(s.quote, 'familyDiscountCents'))
  if (snapshots.length && !visible.length) throw Object.assign(new Error('CAPABILITY_UNAVAILABLE'), { code: 'CAPABILITY_UNAVAILABLE' })
  return visible
    .sort((left, right) =>
      right.quote.promotionEligibilityAt.localeCompare(left.quote.promotionEligibilityAt)
      || right.requestNumber.localeCompare(left.requestNumber))
    .slice(0, CUSTOM_CAKE_ADMIN_RESULT_LIMIT)
}
