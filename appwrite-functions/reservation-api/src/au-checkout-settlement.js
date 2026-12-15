import { Query } from 'node-appwrite'
import { validateRenewalPickup } from './au-renewal-pickup.js'
import { readRenewalDocument } from './au-renewal-reader.js'
import { createHash } from 'node:crypto'
import { attemptFor, beginCheckout, paymentKey, requireCheckout, validSessionId, verifyCoupon } from './au-checkout-storage.js'
import { ReservationApiError } from './reservation-error.js'

const unavailable = () => { throw new ReservationApiError('CHECKOUT_UNAVAILABLE', 503) }
const conflict = () => { throw new ReservationApiError('CHECKOUT_CONFLICT', 409) }
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const held = 'needs_reconciliation'
const settledStates = ['paid', 'partially_refunded', 'refunded']
const replayWindowMs = (24 * 60 - 1) * 60_000

function documents(db, databaseId, transactionId) {
  const key = (collectionId, documentId) => ({ databaseId, collectionId, documentId, transactionId })
  const get = (table, id) => db.getDocument(key(table, id))
  return {
    transactionId, get,
    async optional(table, id) {
      try { return await get(table, id) }
      catch (error) { if (error?.code !== 404) throw error }
    },
    create: (table, id, data) => db.createDocument({ ...key(table, id), data, permissions: [] }),
    update: (table, id, data) => db.updateDocument({ ...key(table, id), data }),
  }
}

// Provider I/O stays outside the transaction. A concurrent winner changes what
// the loser can apply, so retry only a conflict, with fresh document reads.
async function atomic({ db, config }, work) {
  for (let retry = 0; ; retry++) {
    const transactionId = await beginCheckout(db, true)
    try {
      const result = await work(documents(db, config.cakeDatabaseId, transactionId))
      await db.updateTransaction({ transactionId, commit: true })
      return result
    } catch (error) {
      try { await db.updateTransaction({ transactionId, rollback: true }) } catch { /* Already closed. */ }
      if (error?.code !== 409 || retry >= 3) throw error
    }
  }
}

function metadata(attempt) {
  return {
    environment: attempt.environment, accountId: attempt.accountId, reservationId: attempt.reservationId,
    attemptId: attempt.$id, attemptNumber: String(attempt.attemptNumber), quoteHash: attempt.quoteHash,
  }
}

async function records(tx, { config, access, userId }, id) {
  const { environment, accountId } = requireCheckout(config)
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) conflict()
  const attempt = await tx.get('au_payments', id)
  if (access && (access.reservationId !== attempt.reservationId || access.ownerHash !== attempt.ownerHash)) {
    throw new ReservationApiError('CHECKOUT_UNAUTHORIZED', 403)
  }
  const row = await tx.get(config.cakeReservationsId, attempt.reservationId)
  if (access && (row.customerUserId || null) !== (userId || null)) {
    throw new ReservationApiError('CHECKOUT_UNAUTHORIZED', 403)
  }
  const owner = { accountId, environment, ownerHash: attempt.ownerHash, reservationId: row.$id }
  const expected = attemptFor(owner, row, attempt.attemptNumber)
  if (row.checkoutMethod !== 'stripe' || row.checkoutStage !== 'ready' || row.checkoutQuoteHash !== expected.quoteHash ||
      !Number.isSafeInteger(attempt.attemptNumber) || attempt.attemptNumber < 1 || attempt.$id !== id ||
      id !== paymentKey(config, row.$id, attempt.attemptNumber).documentId ||
      ['environment', 'accountId', 'reservationId', 'requestFingerprint', 'quoteHash', 'totalPriceCents',
        'deliveryFeeCents', 'payableCents', 'currency', 'idempotencyKey'].some(k => attempt[k] !== expected[k])) unavailable()
  return { attempt, row, owner }
}

function payable(row, attempt) {
  return (row.checkoutAttemptNumber ?? 1) === attempt.attemptNumber && row.status === '예약신청' &&
    row.paymentStatus === '입금대기' && (row.checkoutState == null ||
      (['pending', 'expired'].includes(row.checkoutState) && row.checkoutState === attempt.status))
}

function createBody(attempt, origin) {
  return {
    mode: 'payment', currency: 'aud', allowed_payment_method_types: ['card'],
    line_items: [{ price_data: {
      currency: 'aud', unit_amount: attempt.payableCents, product_data: { name: 'AU pickup order' },
    }, quantity: 1 }],
    client_reference_id: attempt.reservationId, metadata: metadata(attempt),
    success_url: origin + '/cart?checkout=success', cancel_url: origin + '/cart?checkout=cancel',
  }
}

export async function prepareCheckout(context, origin, accountVerified = false) {
  const { action, attemptId, now, config, db } = context
  return atomic(context, async tx => {
    const { attempt, row } = await records(tx, context, attemptId)
    if (action === 'checkout-status') {
      return { sessionId: attempt.stripeSessionId, status: row.checkoutState === held ? held : attempt.status }
    }
    if (action === 'checkout-retry') {
      if (!attempt.stripeSessionId || !['pending', 'expired'].includes(attempt.status) ||
          (!payable(row, attempt) && !reopenable(row, attempt))) conflict()
      return { sessionId: attempt.stripeSessionId }
    }
    if (attempt.status !== 'pending' || !payable(row, attempt)) conflict()
    await verifyCoupon(db, config, row, tx.transactionId)
    if (attempt.stripeSessionId) return { sessionId: attempt.stripeSessionId }
    const body = createBody(attempt, origin)
    const creationBodyHash = digest(body)
    if (attempt.creationStartedAt || attempt.creationBodyHash) {
      // Leave a margin for transport delay before Stripe can prune the key.
      const elapsed = now.getTime() - Date.parse(attempt.creationStartedAt)
      if (creationBodyHash !== attempt.creationBodyHash || !(elapsed >= 0 && elapsed < replayWindowMs)) conflict()
    } else {
      // A failed account lookup has not sent a create request. Revalidate
      // ownership, coupon and attempt after that I/O, before fencing the POST.
      if (!accountVerified) return { needsAccount: true }
      await tx.update('au_payments', attempt.$id, {
        creationStartedAt: now.toISOString(), creationBodyHash, updatedAt: now.toISOString(),
      })
    }
    return { body, idempotencyKey: attempt.idempotencyKey }
  })
}

function verifySession(session, attempt) {
  if (!attempt.creationStartedAt || !attempt.creationBodyHash || session.livemode !== (attempt.environment === 'live') || session.mode !== 'payment' ||
      session.client_reference_id !== attempt.reservationId || session.currency?.toLowerCase() !== 'aud' ||
      session.amount_total !== attempt.payableCents ||
      Object.entries(metadata(attempt)).some(([key, value]) => session.metadata?.[key] !== value)) conflict()
  if (session.status === 'complete' && session.payment_status === 'paid' &&
      typeof session.payment_intent === 'string' && /^pi_[A-Za-z0-9_]{1,252}$/.test(session.payment_intent)) return 'paid'
  if (session.payment_status !== 'unpaid') conflict()
  if (session.status === 'expired') return 'expired'
  if (session.status === 'open') return 'pending'
  conflict()
}

// A deterministic document per provider identifier prevents two orders
// acquiring the same charge even when the requests race.
function claimId({ environment, accountId }, kind, providerId) {
  return digest([environment, accountId, kind, providerId]).slice(0, 32)
}

async function claim(tx, attempt, kind, providerId) {
  const { accountId, environment } = attempt
  const id = claimId(attempt, kind, providerId)
  const existing = await tx.optional('au_payment_claims', id)
  if (!existing) {
    await tx.create('au_payment_claims', id, { accountId, environment, kind, providerId, attemptId: attempt.$id })
  } else if (existing.attemptId !== attempt.$id) return existing.attemptId
}

async function quarantine(tx, config, attempt, session, time) {
  // Keep the first conflicting pair when the original charge is read again.
  if (attempt.status === held) return
  await tx.update('au_payments', attempt.$id, {
    status: held, updatedAt: time, disputedSessionId: session.id, disputedIntentId: session.payment_intent,
  })
  await tx.update(config.cakeReservationsId, attempt.reservationId, { checkoutState: held })
  const notice = await tx.optional('au_checkout_outbox', attempt.reservationId)
  if (notice?.status === 'pending') await tx.update('au_checkout_outbox', notice.$id, { status: 'held' })
}

async function settle(tx, context, attempt, row, session, time) {
  const { config } = context
  const sessionOwner = await claim(tx, attempt, 'session', session.id)
  const intentOwner = await claim(tx, attempt, 'intent', session.payment_intent)
  const otherOwners = new Set([sessionOwner, intentOwner].filter(Boolean))
  const duplicate = attempt.status === 'paid' && attempt.stripeSessionId === session.id &&
    attempt.stripePaymentIntentId === session.payment_intent && settledStates.includes(row.checkoutState) &&
    row.paymentStatus === '입금확인' && (row.checkoutAttemptNumber ?? 1) === attempt.attemptNumber
  if (!otherOwners.size && duplicate) return row.checkoutState
  if (otherOwners.size || attempt.status !== 'pending' || !payable(row, attempt) ||
      (attempt.stripeSessionId && attempt.stripeSessionId !== session.id) ||
      (attempt.stripePaymentIntentId && attempt.stripePaymentIntentId !== session.payment_intent)) {
    for (const id of otherOwners) await quarantine(tx, config, await tx.get('au_payments', id), session, time)
    await quarantine(tx, config, attempt, session, time)
    return held
  }
  await tx.update('au_payments', attempt.$id, {
    stripeSessionId: session.id, stripePaymentIntentId: session.payment_intent,
    status: 'paid', paidAt: time, updatedAt: time,
  })
  await tx.update(config.cakeReservationsId, row.$id, { checkoutState: 'paid', paymentStatus: '입금확인' })
  await tx.create('au_checkout_outbox', row.$id, {
    reservationId: row.$id, attemptId: attempt.$id, kind: 'checkout_paid', status: 'pending', createdAt: time,
  })
  return 'paid'
}

async function applySession(tx, context, session) {
  const { config, now, action, event, attemptId } = context
  const { attempt, row, owner } = await records(tx, context, attemptId ?? session.metadata?.attemptId)
  const status = verifySession(session, attempt)
  const time = now.toISOString()
  if (status === 'paid') return { status: await settle(tx, context, attempt, row, session, time) }
  if (attempt.stripeSessionId && attempt.stripeSessionId !== session.id) conflict()
  if (attempt.status === 'paid' || attempt.status === held || row.checkoutState === held) {
    return { status: row.checkoutState ?? attempt.status }
  }
  // A different event ID can describe an already-expired, superseded session.
  if (status === 'expired' && attempt.status === 'expired' && action !== 'checkout-retry' &&
      (attempt.releasedAt || (row.checkoutAttemptNumber ?? 1) !== attempt.attemptNumber)) return { status }
  if (status === 'pending' && event) unavailable()
  if (!payable(row, attempt) && !(status === 'expired' && (reopenable(row, attempt) ||
      (row.status === '취소' && action !== 'checkout-retry')))) conflict()
  if (await claim(tx, attempt, 'session', session.id)) conflict()
  if (status === 'pending') {
    if (attempt.status !== 'pending') conflict()
    if (!attempt.stripeSessionId) await tx.update('au_payments', attempt.$id, { stripeSessionId: session.id, updatedAt: time })
    return { status }
  }
  if (!['pending', 'expired'].includes(attempt.status)) conflict()
  if (action === 'checkout-retry') {
    await ensureOnlyAttempt(tx, context, row, attempt)
    await reserveAgain(tx, context, row, attempt)
    if (attempt.status !== 'expired') {
      await tx.update('au_payments', attempt.$id, { stripeSessionId: session.id, status, updatedAt: time })
    }
    const attemptNumber = attempt.attemptNumber + 1
    const next = attemptFor(owner, row, attemptNumber)
    const id = paymentKey(config, row.$id, attemptNumber).documentId
    await tx.create('au_payments', id, { ...next, createdAt: time, updatedAt: time })
    await tx.update(config.cakeReservationsId, row.$id, { checkoutAttemptNumber: attemptNumber, checkoutState: 'pending', status: '예약신청' })
    return { status: 'pending', attemptId: id, attemptNumber }
  }
  await releaseUnpaid(tx, context, row, attempt, session.id)
  return { status }
}

// Both signed notifications and authenticated returns must come through here.
// Neither the event name nor a browser-supplied result is payment evidence.
export async function reconcileCheckout(context, stripe, sessionId) {
  if (!validSessionId(requireCheckout(context.config).environment, sessionId)) conflict()
  const session = await stripe.checkout.sessions.retrieve(sessionId)
  if (session.id !== sessionId || session.object !== 'checkout.session') conflict()
  const { event, now } = context
  const result = await atomic(context, async tx => {
    if (event && (await tx.get('au_provider_events', event.$id)).status === 'processed') return {}
    const outcome = await applySession(tx, context, session)
    if (event) await tx.update('au_provider_events', event.$id, { status: 'processed', processedAt: now.toISOString() })
    return outcome
  })
  if (context.action === 'checkout-retry' && !result.attemptId) conflict()
  if (context.action === 'checkout-start' && result.status === 'pending') {
    if (typeof session.url !== 'string' || /\s/.test(session.url)) unavailable()
    const path = session.url.split(/[?#]/, 1)[0]
    if (path !== 'https://checkout.stripe.com/c/pay/' + sessionId &&
        path !== 'https://checkout.stripe.com/g/pay/' + sessionId) unavailable()
    result.url = session.url
    result.sessionId = sessionId
  }
  return result
}

function reopenable(row, attempt) {
  return row.status === '취소' && row.checkoutState === 'expired' && attempt.status === 'expired' &&
    attempt.reopenPickup && attempt.releasedAt && row.paymentStatus === '입금대기' &&
    (row.checkoutAttemptNumber ?? 1) === attempt.attemptNumber
}

async function ensureOnlyAttempt(tx, { db, config }, row, attempt) {
  if ((row.checkoutAttemptNumber ?? 1) !== attempt.attemptNumber || row.paymentStatus !== '입금대기' ||
      !['예약신청', '취소'].includes(row.status) || !['pending','expired'].includes(row.checkoutState ?? 'pending') ||
      !['pending','expired'].includes(attempt.status) || attempt.paidAt || attempt.stripePaymentIntentId ||
      attempt.disputedIntentId || row.refundedCents) conflict()
  const { documents, total } = await db.listDocuments({
    databaseId: config.cakeDatabaseId, collectionId: 'au_payments', transactionId: tx.transactionId,
    queries: [Query.equal('reservationId', row.$id), Query.limit(100)], total: true,
  })
  // Fail closed on a partial history, a payment, or another viable session.
  if (total !== documents.length || total !== attempt.attemptNumber ||
      !documents.some(other => other.$id === attempt.$id) ||
      documents.some(other => other.$id !== attempt.$id && (other.status !== 'expired' ||
        other.paidAt || other.stripePaymentIntentId || other.disputedIntentId))) conflict()
}

function couponKey(config, row) {
  const manual = row.reviewCouponId.startsWith('manual:')
  return manual ? [config.manualCouponsId, row.reviewCouponId.slice(7)] : [config.reviewCouponsId, row.reviewCouponId]
}

// AU cake availability uses the booking itself. Only undo our own automatic
// cancellation on retry. Class booked dates are entirely separate.
async function releaseUnpaid(tx, context, row, attempt, sessionId) {
  const { config, now } = context
  if (attempt.releasedAt) return
  await ensureOnlyAttempt(tx, context, row, attempt)
  const time = now.toISOString()
  const release = { status: 'expired', releasedAt: time, updatedAt: time, stripeSessionId: sessionId,
    reopenPickup: row.status === '예약신청' }
  if (row.reviewCouponId) {
    const key = couponKey(config, row)
    const coupon = await tx.get(...key)
    if (coupon.status !== 'redeemed' || coupon.redeemedReservationId !== row.$id || !coupon.codeHash) conflict()
    release.releasedCouponHash = coupon.codeHash
    await tx.update(...key, { status: 'active', redeemedReservationId: null, redeemedAt: null })
  }
  await tx.update('au_payments', attempt.$id, release)
  await tx.update(config.cakeReservationsId, row.$id, { checkoutState: 'expired', status: '취소', updatedAt: time })
}

async function reserveAgain(tx, context, row, attempt) {
  const { config, now, db, preordersEnabled } = context
  const quote = readRenewalDocument(row)
  validateRenewalPickup(quote.lines.map(line => line.selection),
    row.pickupDate, row.pickupTime, now, { preordersEnabled })
  if (!row.reviewCouponId) return
  const key = couponKey(config, row)
  const coupon = await tx.get(...key)
  if (!(Date.parse(coupon.expiresAt) > now.getTime()) || coupon.scope !== 'cake' ||
      coupon.rewardPercent !== quote.discountPercent || coupon.codeLast4 !== row.appliedPromoCodeLast4) conflict()
  if (!attempt.releasedAt) return verifyCoupon(db, config, row, tx.transactionId)
  if (!reopenable(row, attempt) || coupon.status !== 'active' || coupon.redeemedReservationId ||
      !coupon.codeHash || coupon.codeHash !== attempt.releasedCouponHash) conflict()
  await tx.update(...key, { status: 'redeemed', redeemedReservationId: row.$id, redeemedAt: now.toISOString() })
}

async function refundTarget(tx, context, intent) {
  const { accountId, environment } = requireCheckout(context.config)
  const link = await tx.optional('au_payment_claims', claimId({ accountId, environment }, 'intent', intent))
  if (!link || link.kind !== 'intent' || link.accountId !== accountId || link.environment !== environment ||
      link.providerId !== intent) conflict()
  const pair = await records(tx, context, link.attemptId)
  const { attempt, row } = pair
  if (attempt.stripePaymentIntentId !== intent || !attempt.paidAt || row.paymentStatus !== '입금확인' ||
      !['paid', held].includes(attempt.status) || ![...settledStates, held].includes(row.checkoutState) ||
      (row.checkoutAttemptNumber ?? 1) !== attempt.attemptNumber) conflict()
  return pair
}

async function sumRefunds(stripe, intent, expectedId, expectedLivemode) {
  const seen = new Set()
  let cursor, total = 0
  do {
    const page = await stripe.refunds.list({ payment_intent: intent, limit: 100, ...(cursor && { starting_after: cursor }) })
    if (page.object !== 'list' || !Array.isArray(page.data) || typeof page.has_more !== 'boolean' ||
        (page.has_more && !page.data.length)) unavailable()
    for (const refund of page.data) {
      if (refund.object !== 'refund' || typeof refund.id !== 'string' || !/^re_[A-Za-z0-9_]{1,252}$/.test(refund.id) ||
          refund.payment_intent !== intent || refund.currency !== 'aud' || (refund.livemode !== undefined && refund.livemode !== expectedLivemode) ||
          !Number.isSafeInteger(refund.amount) || refund.amount <= 0 || seen.has(refund.id) ||
          !['pending','requires_action','failed','canceled','succeeded'].includes(refund.status)) conflict()
      seen.add(refund.id)
      if (refund.status === 'succeeded') total += refund.amount
      if (!Number.isSafeInteger(total)) conflict()
    }
    cursor = page.has_more ? page.data.at(-1).id : null
  } while (cursor)
  if (expectedId && !seen.has(expectedId)) conflict()
  return total
}

// Take a revision before the remote read. A concurrent commit invalidates that
// entire snapshot, even when the new sum is smaller after a failed refund.
export async function reconcileRefunds(context, stripe, intent) {
  const { config, now, event } = context
  const time = now.toISOString()
  for (let round = 0; round < 4; round++) {
    const before = await atomic(context, tx => refundTarget(tx, context, intent))
    const refundedCents = await sumRefunds(stripe, intent, event?.refundId, requireCheckout(config).livemode)
    const applied = await atomic(context, async tx => {
      if (event && (await tx.get('au_provider_events', event.$id)).status === 'processed') return true
      const { attempt, row } = await refundTarget(tx, context, intent)
      if (attempt.$id !== before.attempt.$id || attempt.refundRevision !== before.attempt.refundRevision) return false
      const status = attempt.status === held || row.checkoutState === held || refundedCents > attempt.payableCents
        ? held : refundedCents === attempt.payableCents ? 'refunded' : refundedCents ? 'partially_refunded' : 'paid'
      await tx.update('au_payments', attempt.$id, {
        refundedCents, refundRevision: (attempt.refundRevision ?? 0) + 1, updatedAt: time,
        ...(status === held && { status: held }),
      })
      await tx.update(config.cakeReservationsId, row.$id, { checkoutState: status, refundedCents })
      if (status !== 'paid') {
        const notice = await tx.optional('au_checkout_outbox', row.$id)
        if (notice?.status === 'pending') await tx.update('au_checkout_outbox', row.$id, { status: 'held' })
      }
      if (event) await tx.update('au_provider_events', event.$id, { status: 'processed', processedAt: time })
      return true
    })
    if (applied) return
  }
  unavailable()
}

export async function adminOrder(context, requestId, { changes, releaseUnstarted } = {}) {
  const { config, now } = context
  return atomic(context, async tx => {
    const saved = await tx.get(config.cakeReservationsId, requestId)
    const id = paymentKey(config, requestId, saved.checkoutAttemptNumber ?? 1).documentId
    const { attempt, row } = await records(tx, context, id)
    const creation = attempt.stripeSessionId ? 'bound' : attempt.creationStartedAt || attempt.creationBodyHash
      ? 'unknown' : attempt.releasedAt ? 'released' : 'unstarted'
    if (releaseUnstarted) {
      if (creation !== 'unstarted' || attempt.status !== 'pending') conflict()
      await releaseUnpaid(tx, context, row, attempt, null)
    }
    if (changes) {
      const { status, adminMemo } = changes
      if (!Object.keys(changes).length || Object.keys(changes).some(key => !['status', 'adminMemo'].includes(key)) ||
          (Object.hasOwn(changes, 'adminMemo') && (typeof adminMemo !== 'string' || adminMemo.length > 2000)) ||
          (Object.hasOwn(changes, 'status') && !['예약신청', '예약확정', '픽업완료', '취소'].includes(status))) conflict()
      if (status && status !== row.status && status !== '취소' &&
          (attempt.status !== 'paid' || row.checkoutState !== 'paid' || row.paymentStatus !== '입금확인')) conflict()
      await tx.update(config.cakeReservationsId, requestId, { ...changes, updatedAt: now.toISOString() })
    }
    const refundedCents = attempt.refundedCents ?? 0
    return { attempt, summary: {
      creation, checkoutState: row.checkoutState ?? attempt.status, payableCents: attempt.payableCents, refundedCents,
      balanceCents: Math.max(0, attempt.payableCents - refundedCents),
    } }
  })
}
