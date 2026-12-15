import { createHash, createHmac, randomUUID } from 'node:crypto'
import { secureTextEqual } from './calendar-access.js'
import { pickupCheckoutTotals } from './au-checkout.js'
import { requireGiftCouponReader } from './au-renewal-storage.js'
import { readRenewalDocument } from './au-renewal-reader.js'
import { ReservationApiError } from './reservation-error.js'

// Shared with the additive schema migration. The reservations collection gains nullable checkoutMethod,
// checkoutStage, checkoutQuoteHash, checkoutAttemptNumber, refundedCents and checkoutState. A reservation's $id is its requestId.
export const checkoutSchema = {
  au_payments: {
    documentSecurity: false, permissions: [],
    unique: [['reservationId', 'attemptNumber'], ['idempotencyKey']],
    fields: {
      reservationId: 'string(36)', attemptNumber: 'integer', requestFingerprint: 'string(64)',
      ownerHash: 'string(64)', quoteHash: 'string(64)', environment: 'string(16)', accountId: 'string(64)',
      totalPriceCents: 'integer', deliveryFeeCents: 'integer', payableCents: 'integer', currency: 'string(3)',
      status: 'string(32)', idempotencyKey: 'string(64)', stripeSessionId: 'string(255)?',
      stripePaymentIntentId: 'string(255)?', creationStartedAt: 'datetime?', creationBodyHash: 'string(64)?',
      refundedCents: 'integer?', refundRevision: 'integer?', releasedAt: 'datetime?',
      releasedCouponHash: 'string(64)?', reopenPickup: 'boolean?',
      paidAt: 'datetime?', disputedSessionId: 'string(255)?', disputedIntentId: 'string(255)?',
      createdAt: 'datetime', updatedAt: 'datetime',
    },
  },
  au_payment_claims: {
    documentSecurity: false, permissions: [],
    unique: [['environment', 'accountId', 'kind', 'providerId']],
    fields: {
      environment: 'string(16)', accountId: 'string(64)', kind: 'string(16)',
      providerId: 'string(255)', attemptId: 'string(36)',
    },
  },
  au_checkout_outbox: {
    documentSecurity: false, permissions: [],
    unique: [['reservationId', 'kind']],
    fields: {
      reservationId: 'string(36)', attemptId: 'string(36)', kind: 'string(32)',
      status: 'string(32)', createdAt: 'datetime',
    },
  },
  au_provider_events: {
    documentSecurity: false, permissions: [],
    unique: [['environment', 'accountId', 'eventId']],
    fields: {
      environment: 'string(16)', accountId: 'string(64)', eventId: 'string(255)', type: 'string(128)',
      refundId: 'string(255)?', paymentIntentId: 'string(255)?',
      sessionId: 'string(255)?', status: 'string(32)', receivedAt: 'datetime', processedAt: 'datetime?',
    },
  },
}

const hash = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const unavailable = () => { throw new ReservationApiError('CHECKOUT_UNAVAILABLE', 503) }
const conflict = () => { throw new ReservationApiError('REQUEST_ID_CONFLICT', 409) }
const isResourceId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(value)

export function checkoutDatabaseId(env) {
  if (env.AU_STRIPE_ENVIRONMENT === 'sandbox') return env.AU_STRIPE_SANDBOX_DATABASE_ID
  if (env.AU_STRIPE_ENVIRONMENT === 'live') return env.AU_STRIPE_LIVE_DATABASE_ID
}

export function checkoutConfig(env, existing = false) {
  const environment = env.AU_STRIPE_ENVIRONMENT
  const enabled = env.AU_STRIPE_CHECKOUT_ENABLED === 'true' ||
    (existing === true && env.AU_STRIPE_CHECKOUT_ENABLED === 'false')
  if (env.MARKET !== 'AU' || !enabled || !['sandbox', 'live'].includes(environment) ||
      Object.entries(env).some(([key, id]) => key.endsWith('_TABLE_ID') && Object.hasOwn(checkoutSchema, id))) return null

  const livemode = environment === 'live'
  const prefix = livemode ? 'AU_STRIPE_LIVE_' : 'AU_STRIPE_SANDBOX_'
  const accountId = env[prefix + 'ACCOUNT_ID']
  const projectId = env[prefix + 'PROJECT_ID']
  const databaseId = checkoutDatabaseId(env)
  if (typeof accountId !== 'string' || !/^acct_[a-zA-Z0-9]{1,59}$/.test(accountId) ||
      !isResourceId(projectId) || projectId !== env.APPWRITE_FUNCTION_PROJECT_ID ||
      !isResourceId(databaseId) || databaseId !== env.APPWRITE_CAKE_DATABASE_ID) return null
  if (livemode) {
    if (databaseId === 'ca_test_cake_au' || databaseId === env.AU_STRIPE_SANDBOX_DATABASE_ID ||
        accountId === env.AU_STRIPE_SANDBOX_ACCOUNT_ID) return null
  } else if (databaseId === 'verygood_cake_au') return null
  return { environment, livemode, accountId, databaseId, projectId }
}

export function requireCheckout(config) {
  const checkout = config.checkout
  if (config.market !== 'AU' || !['sandbox', 'live'].includes(checkout?.environment) ||
      checkout.livemode !== (checkout.environment === 'live') || checkout.databaseId !== config.cakeDatabaseId) {
    throw new ReservationApiError('CHECKOUT_DISABLED', 503)
  }
  return checkout
}

export function validStripeKey(environment, key) {
  if (typeof key !== 'string') return false
  return environment === 'live' ? /^sk_live_[A-Za-z0-9]+$/.test(key)
    : environment === 'sandbox' && /^sk_test_[A-Za-z0-9]+$/.test(key)
}

export function validWebhookSecret(value) {
  return typeof value === 'string' && /^whsec_[A-Za-z0-9]+$/.test(value)
}

export function validSessionId(environment, id) {
  if (typeof id !== 'string') return false
  return environment === 'live' ? /^cs_live_[A-Za-z0-9_]{1,247}$/.test(id)
    : environment === 'sandbox' && /^cs_test_[A-Za-z0-9_]{1,247}$/.test(id)
}

export function isPrivateCheckoutCollection(collection) {
  return collection?.enabled === true && collection.documentSecurity === false &&
    Array.isArray(collection.$permissions) && collection.$permissions.length === 0
}

export async function assertPrivateTables(db, databaseId) {
  const names = Object.keys(checkoutSchema)
  const tables = await Promise.all(names.map(collectionId => db.getCollection({ databaseId, collectionId })))
  if (!tables.every((table, index) => table?.$id === names[index] && isPrivateCheckoutCollection(table))) unavailable()
}

// Never sign a caller-selected ID. A lost create response can be recovered with
// the original pair, but neither the reservation number nor the UUID is a grant.
function guestToken(config, requestId) {
  const { projectId, databaseId, accountId } = requireCheckout(config)
  return createHmac('sha256', config.reviewCouponHmacSecret)
    .update(JSON.stringify(['au-pickup-guest-v1', projectId, databaseId, accountId, requestId]))
    .digest('base64url')
}

export function issueCheckoutGuestAccess(config) {
  const requestId = randomUUID()
  return { requestId, checkoutGuestToken: guestToken(config, requestId) }
}

export async function checkoutAccess(db, config, requestId, userId, token) {
  const { databaseId, accountId, environment } = requireCheckout(config)
  if (userId) {
    if (token !== undefined || !isResourceId(userId)) throw new ReservationApiError('INVALID_CHECKOUT')
  } else if (!secureTextEqual(token, guestToken(config, requestId))) {
    throw new ReservationApiError('CHECKOUT_UNAUTHORIZED', 403)
  }
  await assertPrivateTables(db, databaseId)
  const ownerHash = userId ? hash('member', userId, requestId) : hash('guest', token, requestId)
  return { accountId, environment, ownerHash, reservationId: requestId }
}

// Only explicit absence of transaction support permits the staged protocol.
// Coupon redemption and the cross-wire claim require a real atomic commit.
export async function beginCheckout(db, requiresTransaction) {
  if (typeof db.createTransaction === 'function' && typeof db.updateTransaction === 'function') {
    try {
      const tx = await db.createTransaction()
      const id = tx?.$id || tx?.id
      if (!isResourceId(id)) unavailable()
      return id
    } catch (error) {
      if (error?.code !== 501 && !(error?.code === 404 && error.type === 'general_route_not_found')) throw error
    }
  }
  if (requiresTransaction) throw new ReservationApiError('CHECKOUT_TRANSACTION_REQUIRED', 503)
  return null
}

export function attemptFor(access, row, attemptNumber = row.checkoutAttemptNumber ?? 1) {
  const totals = pickupCheckoutTotals(row.totalPriceCents)
  const quoteHash = hash(access, row.requestFingerprint, row.orderLinesJson, row.pickupDate, row.pickupTime,
    row.reviewCouponId ?? null, totals, 'AUD')
  return {
    ...access, ...totals, currency: 'AUD', attemptNumber, requestFingerprint: row.requestFingerprint,
    quoteHash, idempotencyKey: hash('au-checkout-v1', access, attemptNumber, quoteHash),
    status: 'pending', stripeSessionId: null, stripePaymentIntentId: null,
    createdAt: row.createdAt, updatedAt: row.createdAt,
  }
}

export function paymentKey(config, reservationId, attemptNumber = 1) {
  return { databaseId: config.cakeDatabaseId, collectionId: 'au_payments',
    documentId: hash('au-payment', reservationId, attemptNumber).slice(0, 32) }
}

export async function saveCheckout(db, config, access, data, transactionId) {
  const attempt = attemptFor(access, data)
  const reservation = {
    ...data, totalPrice: Math.round(data.totalPrice), checkoutQuoteHash: attempt.quoteHash,
    checkoutStage: transactionId ? 'ready' : 'reserved',
  }
  await db.createDocument({
    databaseId: config.cakeDatabaseId, collectionId: config.cakeReservationsId, documentId: access.reservationId,
    data: reservation, ...(transactionId ? { transactionId } : {}),
  })
  if (transactionId) await db.createDocument({
    ...paymentKey(config, access.reservationId), data: attempt, permissions: [], transactionId,
  })
}

export async function verifyCoupon(db, config, row, transactionId) {
  if (!row.reviewCouponId) return
  const manual = row.reviewCouponId.startsWith('manual:')
  const coupon = await db.getDocument({
    databaseId: config.cakeDatabaseId, collectionId: manual ? config.manualCouponsId : config.reviewCouponsId,
    documentId: manual ? row.reviewCouponId.slice(7) : row.reviewCouponId, transactionId,
  })
  if (coupon.status !== 'redeemed' || coupon.redeemedReservationId !== row.$id) unavailable()
}

// Called only after verifying owner and request fingerprint. An attempt is
// usable only after re-reading both records and, if applicable, the coupon.
export async function readCheckout(db, config, access, row, input) {
  if (row.$id !== access.reservationId || row.checkoutMethod !== 'stripe' ||
      row.status !== '예약신청' || row.paymentStatus !== '입금대기' || row.checkoutState === 'needs_reconciliation' ||
      !['reserved', 'ready'].includes(row.checkoutStage)) conflict()
  const quote = requireGiftCouponReader(input, readRenewalDocument(row))
  if (quote.lines.some(line => line.priceStatus !== 'confirmed')) unavailable()
  const expected = attemptFor(access, row)
  if (row.checkoutQuoteHash !== expected.quoteHash) unavailable()
  const key = paymentKey(config, row.$id, expected.attemptNumber)
  const staged = row.checkoutStage === 'reserved'
  if (staged && row.reviewCouponId) unavailable()
  await verifyCoupon(db, config, row)
  let attempt
  try {
    attempt = await db.getDocument(key)
  } catch (error) {
    if (error?.code !== 404 || !staged) unavailable()
    // Insert only after the reservation exists. Never replace an earlier attempt.
    try { await db.createDocument({ ...key, data: expected, permissions: [] }) }
    catch (failure) { if (failure?.code !== 409) throw failure }
    attempt = await db.getDocument(key)
  }
  for (const field of ['reservationId', 'attemptNumber', 'ownerHash', 'quoteHash', 'requestFingerprint',
    'environment', 'accountId', 'totalPriceCents', 'deliveryFeeCents', 'payableCents', 'currency', 'idempotencyKey', 'status']) {
    if (attempt[field] !== expected[field]) unavailable()
  }
  if (attempt.$id !== key.documentId) unavailable()
  if (staged) {
    const ready = await db.updateDocument({
      databaseId: config.cakeDatabaseId, collectionId: config.cakeReservationsId, documentId: row.$id,
      data: { checkoutStage: 'ready' },
    })
    if (ready.checkoutStage !== 'ready' || ready.status !== row.status ||
        ready.paymentStatus !== row.paymentStatus || ready.checkoutQuoteHash !== expected.quoteHash) unavailable()
  }
  return {
    id: row.$id, reservationNumber: row.reservationNumber, status: row.status,
    paymentStatus: row.paymentStatus, totalPriceCents: attempt.totalPriceCents,
    checkout: {
      version: 1, method: 'stripe', fulfilment: 'pickup', attemptId: attempt.$id,
      attemptNumber: attempt.attemptNumber, status: attempt.status, currency: attempt.currency,
      deliveryFeeCents: attempt.deliveryFeeCents, payableCents: attempt.payableCents,
    },
  }
}

// Internal insert-only inbox. Signature checking and processing are separate.
export function providerEventId(config, eventId) {
  const { environment, accountId } = requireCheckout(config)
  return hash(environment, accountId, eventId).slice(0, 32)
}

export async function storeProviderEvent(db, config, { eventId, type, sessionId = null, refundId = null, paymentIntentId = null }, now) {
  const { environment, accountId, databaseId } = requireCheckout(config)
  if (typeof eventId !== 'string' || !/^evt_[a-zA-Z0-9_]{1,251}$/.test(eventId) ||
      typeof type !== 'string' || !/^[a-z0-9_.]{1,128}$/.test(type)) throw new ReservationApiError('INVALID_PROVIDER_EVENT')
  await assertPrivateTables(db, databaseId)
  const key = { databaseId, collectionId: 'au_provider_events', documentId: providerEventId(config, eventId) }
  const data = { environment, accountId, eventId, type, sessionId, refundId, paymentIntentId, status: 'received', receivedAt: now.toISOString(), processedAt: null }
  try {
    const event = await db.createDocument({ ...key, data, permissions: [] })
    return { created: true, event }
  } catch (error) {
    if (error?.code !== 409) throw error
    const event = await db.getDocument(key)
    if (event.eventId !== eventId || event.accountId !== accountId || event.environment !== environment || event.type !== type ||
        (event.sessionId ?? null) !== sessionId || (event.refundId ?? null) !== refundId ||
        (event.paymentIntentId ?? null) !== paymentIntentId) unavailable()
    return { created: false, event }
  }
}
