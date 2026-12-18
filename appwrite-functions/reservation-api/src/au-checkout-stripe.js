import { activeAuClosureWindow } from './au-renewal-pickup-policy.js'
import { assertPrivateTables, providerEventId, checkoutAccess, requireCheckout, checkoutConfig, storeProviderEvent, validSessionId, validStripeKey, validWebhookSecret } from './au-checkout-storage.js'
import { adminOrder, prepareCheckout, reconcileCheckout, reconcileRefunds } from './au-checkout-settlement.js'
import { ReservationApiError } from './reservation-error.js'

const invalid = () => { throw new ReservationApiError('INVALID_CHECKOUT') }
const unavailable = () => { throw new ReservationApiError('CHECKOUT_UNAVAILABLE', 503) }
const noStore = { 'Cache-Control': 'no-store' }
const auOrigin = 'https://au.verygood-chocolate.com'
const refunds = new Set(['refund.created', 'refund.updated', 'refund.failed'])
const sessions = new Set(['checkout.session.completed', 'checkout.session.expired'])
const actions = new Set(['checkout-start', 'checkout-status', 'checkout-retry'])
export const isCheckoutAction = action => actions.has(action)

function requireWebhookSecret(env) {
  if (!validWebhookSecret(env.STRIPE_WEBHOOK_SECRET)) unavailable()
}

async function client(env, checkout, stripeHttpClient) {
  if (!validStripeKey(checkout.environment, env.STRIPE_SECRET_KEY)) unavailable()
  const { default: Stripe } = await import('stripe')
  return new Stripe(env.STRIPE_SECRET_KEY, {
    maxNetworkRetries: 0, timeout: 10_000, telemetry: false,
    ...(stripeHttpClient && { httpClient: stripeHttpClient }),
  })
}

async function checkAccount(stripe, config) {
  // A direct-account Checkout Session doesn't carry the signing key's account.
  if ((await stripe.accounts.retrieve()).id !== requireCheckout(config).accountId) unavailable()
}

export function checkoutFailure(res, error) {
  const known = error instanceof ReservationApiError && [
    'INVALID_CHECKOUT', 'CHECKOUT_CONFLICT', 'CHECKOUT_UNAUTHORIZED', 'CHECKOUT_DISABLED',
    'INVALID_CUSTOMER_REQUEST', 'CUSTOMER_UNAUTHORIZED', 'INVALID_REQUEST_ID',
    'INVALID_PROVIDER_EVENT', 'CHECKOUT_METHOD_NOT_ALLOWED',
  ].includes(error.code)
  return res.json({ ok: false, code: known ? error.code : 'CHECKOUT_UNAVAILABLE' }, known ? error.status : 503, noStore)
}

export async function checkoutRequest({ body, db, config, env, userId, now, stripeHttpClient }) {
  const { action, data, checkoutGuestToken } = body
  if (Object.keys(body).some(k => !['action', 'data', 'checkoutGuestToken', 'customerAccount'].includes(k)) ||
      !data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).some(k => !['requestId', 'attemptId'].includes(k)) ||
      typeof data.requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(data.requestId) ||
      typeof data.attemptId !== 'string' || !/^[a-f0-9]{32}$/.test(data.attemptId)) invalid()
  if (action === 'checkout-status') config = { ...config, checkout: checkoutConfig(env, true) }
  else {
    requireWebhookSecret(env)
    if (env.AU_RENEWAL_WRITES_ENABLED !== 'true' || activeAuClosureWindow(now) || env.AU_STRIPE_RETURN_ORIGIN !== auOrigin) unavailable()
  }
  const access = await checkoutAccess(db, config, data.requestId, userId, checkoutGuestToken)
  const context = { action, attemptId: data.attemptId, db, config, access, userId, now, preordersEnabled: env.AU_RENEWAL_PREORDERS_ENABLED === 'true' }
  const stripe = await client(env, requireCheckout(config), stripeHttpClient)
  let prepared = await prepareCheckout(context, auOrigin)
  if (prepared.status && !prepared.sessionId) return { status: prepared.status }
  await checkAccount(stripe, config)
  if (prepared.needsAccount) prepared = await prepareCheckout(context, auOrigin, true)
  let { sessionId } = prepared
  if (prepared.body) {
    const session = await stripe.checkout.sessions.create(prepared.body, { idempotencyKey: prepared.idempotencyKey })
    sessionId = session.id
  }
  return reconcileCheckout(context, stripe, sessionId)
}

export async function stripeWebhook({ req, res, env, services, now, stripeHttpClient }) {
  try {
    if (req.method !== 'POST') throw new ReservationApiError('CHECKOUT_METHOD_NOT_ALLOWED', 405)
    const signature = req.headers?.['stripe-signature'] ?? req.headers?.['Stripe-Signature']
    const raw = req.bodyBinary
    if (typeof signature !== 'string' || !signature || !(raw instanceof Uint8Array) || !raw.byteLength) invalid()
    requireWebhookSecret(env)
    const checkout = checkoutConfig(env, true)
    if (!checkout) unavailable()
    const stripe = await client(env, checkout, stripeHttpClient)
    let event
    try { event = stripe.webhooks.constructEvent(raw, signature, env.STRIPE_WEBHOOK_SECRET) }
    catch { invalid() }
    const object = event.data?.object
    if (event.object !== 'event' || event.livemode !== checkout.livemode ||
        (object?.livemode !== undefined && object.livemode !== checkout.livemode) ||
        (event.account != null && event.account !== checkout.accountId) || typeof object?.id !== 'string') invalid()
    let reference
    if (refunds.has(event.type)) {
      if (object.object !== 'refund' || object.currency !== 'aud' ||
          !/^re_[A-Za-z0-9_]{1,252}$/.test(object.id) || typeof object.payment_intent !== 'string' ||
          !/^pi_[A-Za-z0-9_]{1,252}$/.test(object.payment_intent)) invalid()
      reference = { paymentIntentId: object.payment_intent, refundId: object.id }
    } else {
      if (!sessions.has(event.type) || object.object !== 'checkout.session' ||
          !validSessionId(checkout.environment, object.id)) invalid()
      reference = { sessionId: object.id }
    }
    const { db, config } = services()
    const scoped = { ...config, checkout }
    const { event: receipt } = await storeProviderEvent(db, scoped, {
      eventId: event.id, type: event.type, ...reference,
    }, now)
    await processReceipt({ db, config: scoped, event: receipt, now }, stripe)
    return res.json({ ok: true }, 200, noStore)
  } catch (error) {
    return checkoutFailure(res, error)
  }
}

async function processReceipt(context, stripe) {
  const { event, config } = context
  if (event.status === 'processed') return
  if (event.status !== 'received') invalid()
  await checkAccount(stripe, config)
  if (refunds.has(event.type) && event.refundId && event.paymentIntentId) {
    return reconcileRefunds(context, stripe, event.paymentIntentId)
  }
  if (!sessions.has(event.type)) invalid()
  await reconcileCheckout(context, stripe, event.sessionId)
}

export const isAdminCheckout = action => ['admin-checkout-status','admin-checkout-reconcile','admin-checkout-update'].includes(action)

export async function adminCheckout({ body, db, config, env, now, stripeHttpClient }) {
  const { action, data } = body
  if (Object.keys(body).some(k => !['action','data'].includes(k)) ||
      !data || typeof data !== 'object' || Array.isArray(data)) invalid()
  config = { ...config, checkout: checkoutConfig(env, true) }
  const { databaseId, accountId, environment } = requireCheckout(config)
  await assertPrivateTables(db, databaseId)
  const context = { db, config, now, action }
  const reconcile = action === 'admin-checkout-reconcile'
  const { requestId, eventId, sessionId, releaseUnstarted, changes } = data
  if (eventId !== undefined) {
    if (action === 'admin-checkout-update' || Object.keys(data).length !== 1 ||
        typeof eventId !== 'string' || !/^evt_[a-zA-Z0-9_]{1,251}$/.test(eventId)) invalid()
    const event = await db.getDocument({
      databaseId, collectionId: 'au_provider_events', documentId: providerEventId(config, eventId),
    })
    if (event.environment !== environment || event.accountId !== accountId || event.eventId !== eventId) invalid()
    if (reconcile) await processReceipt({ ...context, event }, await client(env, requireCheckout(config), stripeHttpClient))
    return { status: reconcile ? 'processed' : event.status }
  }
  const allowed = reconcile ? ['requestId','sessionId','releaseUnstarted']
    : action === 'admin-checkout-update' ? ['requestId','changes'] : ['requestId']
  if (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestId) ||
      Object.keys(data).some(k => !allowed.includes(k))) invalid()
  if (action === 'admin-checkout-update') {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) invalid()
    await adminOrder(context, requestId, { changes })
    return { updated: true }
  }
  if (releaseUnstarted !== undefined) {
    if (releaseUnstarted !== true || sessionId !== undefined) invalid()
    await adminOrder(context, requestId, { releaseUnstarted })
  }
  const { summary, attempt } = await adminOrder(context, requestId)
  if (!reconcile || releaseUnstarted) return summary
  if (sessionId !== undefined && (summary.creation !== 'unknown' || typeof sessionId !== 'string' || !sessionId)) invalid()
  const id = sessionId ?? attempt.stripeSessionId
  if (!id) return summary
  const stripe = await client(env, requireCheckout(config), stripeHttpClient)
  await checkAccount(stripe, config)
  await reconcileCheckout({ ...context, attemptId: attempt.$id }, stripe, id)
  const latest = await adminOrder(context, requestId)
  if (!latest.attempt.stripePaymentIntentId || latest.summary.checkoutState === 'needs_reconciliation') return latest.summary
  await reconcileRefunds(context, stripe, latest.attempt.stripePaymentIntentId)
  return (await adminOrder(context, requestId)).summary
}
