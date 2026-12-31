import {
  beginCheckout, checkoutAccess, issueCheckoutGuestAccess, readCheckout,
  requireCheckout, checkoutConfig, saveCheckout, validStripeKey, validWebhookSecret,
} from './au-checkout-storage.js'
import { adminCheckout, checkoutFailure, isAdminCheckout, checkoutRequest, isCheckoutAction, stripeWebhook } from './au-checkout-stripe.js'
import { activeAuClosureWindow, RENEWAL_PICKUP_POLICY_VERSION } from './au-renewal-pickup-policy.js'
import { assertNotManualOrder } from './manual-order.js'
import { RENEWAL_CONTRACT, V3_CONTRACT, isRenewalContract, MOCHI_FLAVOURS, RENEWAL_OFFERS } from './au-renewal.js'
import { FAMILY_WRITES_ENABLED, familyOrderInput, assertFamilyOrderEligible } from './family-order-input.js'
import { canonicalRenewalRequest, assertStagedRenewalOrder, buildRenewalOrderData, requireGiftCouponReader } from './au-renewal-storage.js'
import { AppwriteException, Client, Databases, ID, Query, Storage, Users } from 'node-appwrite'
import {
  ReservationApiError,
  REVIEW_COUPON_ANIMALS,
  buildCakeReservation,
  buildClassReservation,
  canonicalCakeRequestPayload,
  generateCakeReservationNumber,
  generateClassReservationNumber,
  hashReviewCouponCode,
  isValidDateValue,
  matchesLookupPhone,
  normalizeAustralianMobile,
  normalizeReviewCouponCode,
  parseStoredOrderLines,
  publicCakeReservation,
  resolveCakeCatalogMode,
  resolveCakeCustomerEmailMode,
  validateReviewCoupon,
} from './business.js'
import {
  createCalendarToken,
  projectCalendarMonth,
  sanitizeCustomCakeProductionDetail,
  secureTextEqual,
  verifyCalendarToken,
} from './calendar-access.js'
import { digestCakeRequestPayload, resolveReviewCouponHmacSecret } from './coupon-digest.js'
import { SMORE_WRITES_ENABLED } from './smore-write-policy.js'
import { CHOCOLATE_WRITES_ENABLED } from './chocolate-write-policy.js'
import { isChocolateProductId } from './chocolate-products.js'
import { cakeReservationResponse } from './cake-create-response.js'
import { checkReservationReadiness } from './reservation-health.js'
import { isCakeWireAction, handleCakeWireRequest, handleCakePhotoRecovery } from './custom-cake-routes.js'
import { createLegacyCakeGate } from './custom-cake-legacy-gate.js'
import { createCustomCakeRepository, resolveCustomCakePersistenceConfig } from './custom-cake-persistence.js'
import { scanCustomCakeSnapshots } from './custom-cake-list.js'
import { resolveReservationAppwriteEndpoint } from './appwrite-endpoint.js'
import { checkCustomerAccountReadiness, resolveCustomerAccountResources, customerAdminUserIds } from './customer-account-readiness.js'
import { resolveCustomerIdentity, assertCustomerOrderReplayOwner } from './customer-identity.js'
import { getCustomerOrder, listCustomerOrders, validateCustomerOrderRequest } from './customer-orders.js'
import { confirmedPickupDirections } from './au-booking-location.js'
import { listAdminMembers } from './admin-members.js'

function reservationResourceConfig(env = process.env) {
  const cakeDatabaseId = env.APPWRITE_CAKE_DATABASE_ID || 'verygood_cake_au'
  return {
    cakeDatabaseId,
    market: env.MARKET,
    checkout: checkoutConfig(env),
    kidsDatabaseId: env.APPWRITE_KIDS_DATABASE_ID || cakeDatabaseId,
    cakeReservationsId: env.APPWRITE_CAKE_RESERVATIONS_TABLE_ID || 'reservations',
    settingsId: env.APPWRITE_SETTINGS_TABLE_ID || 'settings',
    classReservationsId: env.APPWRITE_KIDS_RESERVATIONS_TABLE_ID || 'class_reservations',
    classBookedDatesId: env.APPWRITE_KIDS_BOOKED_DATES_TABLE_ID || 'class_booked_dates',

    reviewCouponsId: env.APPWRITE_REVIEW_COUPONS_TABLE_ID || 'review_coupons',
    manualCouponsId: env.APPWRITE_MANUAL_COUPONS_TABLE_ID || 'manual_coupons',
    cakeCatalogMode: resolveCakeCatalogMode(env.CAKE_CATALOG_MODE),
    cakeCustomerEmailMode: resolveCakeCustomerEmailMode(env.CAKE_CUSTOMER_EMAIL_MODE),
    reviewCouponHmacSecret: typeof env.REVIEW_COUPON_HMAC_SECRET === 'string' && env.REVIEW_COUPON_HMAC_SECRET.trim()
      ? resolveReviewCouponHmacSecret(env, ReservationApiError)
      : null,
  }
}

export function resolveReservationConfig(env = process.env) {
  const resolved = reservationResourceConfig(env)
  if (!resolved.reviewCouponHmacSecret) throw new ReservationApiError('FUNCTION_CONFIGURATION_ERROR', 500)
  return resolved
}

const config = reservationResourceConfig()

function clientForRequest(req, env) {
  const endpoint = resolveReservationAppwriteEndpoint(env)
  const projectId = env.APPWRITE_FUNCTION_PROJECT_ID
  const apiKey = req.headers['x-appwrite-key']
  if (!endpoint || !projectId || !apiKey) throw new ReservationApiError('FUNCTION_CONFIGURATION_ERROR', 500)
  return new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey)
}

function requestBody(req) {
  if (typeof req.bodyText === 'string' && Buffer.byteLength(req.bodyText, 'utf8') > 20_000) {
    throw new ReservationApiError('REQUEST_TOO_LARGE', 413)
  }
  const body = req.bodyJson
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ReservationApiError('INVALID_REQUEST')
  return body
}

function isConflict(error) {
  return error instanceof AppwriteException && (error.code === 409 || /unique|duplicate|already exists/i.test(error.message))
}

function documentIdForInput(input) {
  const requestIdMissing = input?.requestId === undefined || input?.requestId === null || input?.requestId === ''
  if (requestIdMissing) {
    if (input && Object.prototype.hasOwnProperty.call(input, 'orderLines')) {
      throw new ReservationApiError('INVALID_REQUEST_ID')
    }
    return ID.unique()
  }
  if (typeof input.requestId !== 'string' || !/^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(input.requestId)) {
    throw new ReservationApiError('INVALID_REQUEST_ID')
  }
  return input.requestId
}

async function getIdempotentDocument(databases, databaseId, collectionId, documentId, customerPhone, phoneField) {
  if (documentId === 'unique()') return null
  try {
    const document = await databases.getDocument({ databaseId, collectionId, documentId })
    if (normalizeAustralianMobile(document[phoneField]) !== customerPhone) {
      throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
    }
    return document
  } catch (error) {
    if (error instanceof AppwriteException && error.code === 404) return null
    throw error
  }
}

function cakeRequestFingerprint(input, runtimeConfig, access) {
  if (access) {
    return digestCakeRequestPayload({
      ...canonicalRenewalRequest(input, { allowHistorical: true }), ...access,
      expectedAlmondGiftBoxPriceCents: input.expectedAlmondGiftBoxPriceCents,
      expectedChristmasGiftSetPriceCents: input.expectedChristmasGiftSetPriceCents,
    }, runtimeConfig.reviewCouponHmacSecret, ReservationApiError)
  }
  return digestCakeRequestPayload(
    isRenewalContract(input?.contractVersion) ? canonicalRenewalRequest(input, { allowHistorical: true }) : canonicalCakeRequestPayload(input, {
      customerEmailMode: runtimeConfig.cakeCustomerEmailMode,
      cakeCatalogMode: runtimeConfig.cakeCatalogMode,
    }),
    runtimeConfig.reviewCouponHmacSecret,
    ReservationApiError,
  )
}

function assertMatchingRequestFingerprint(document, fingerprint) {
  if (!Object.hasOwn(document, 'requestFingerprint')) return
  if (typeof document.requestFingerprint !== 'string' || !secureTextEqual(document.requestFingerprint, fingerprint)) {
    throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
  }
}

function assertRequiredMatchingRequestFingerprint(document, fingerprint) {
  if (!Object.hasOwn(document, 'requestFingerprint')) {
    throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
  }
  assertMatchingRequestFingerprint(document, fingerprint)
}

async function uniqueReservationNumber(databases, databaseId, collectionId, generate) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const reservationNumber = generate()
    const result = await databases.listDocuments({
      databaseId,
      collectionId,
      queries: [Query.equal('reservationNumber', reservationNumber), Query.limit(1)],
      total: false,
    })
    if (result.documents.length === 0) return reservationNumber
  }
  throw new ReservationApiError('RESERVATION_NUMBER_UNAVAILABLE', 503)
}

export { cakeReservationResponse } from './cake-create-response.js'

function classReservationResponse(document) {
  return {
    id: document.$id,
    reservationNumber: document.reservationNumber,
    classType: document.classType,
    classDate: document.classDate,
    classTime: document.classTime,
    coursePlan: document.coursePlan || 'basic',
    extensionMinutes: Number(document.extensionMinutes || 0),
    durationMinutes: Number(document.durationMinutes || 120),
    ...(document.advancedClassDate ? {
      advancedClassDate: document.advancedClassDate,
      advancedClassTime: document.advancedClassTime,
      advancedExtensionMinutes: Number(document.advancedExtensionMinutes || 0),
      advancedDurationMinutes: Number(document.advancedDurationMinutes || 120),
    } : {}),
    bookingType: document.bookingType,
    parentName: document.parentName,
    parentPhone: document.parentPhone,
    parentEmail: document.parentEmail,
    childName: document.childName,
    childAge: document.childAge,
    schoolYear: document.schoolYear,
    secondChildName: document.secondChildName || '',
    secondChildAge: document.secondChildAge ?? null,
    secondChildSchoolYear: document.secondChildSchoolYear || '',
    allergyNote: document.allergyNote || '',
    emergencyContact: document.emergencyContact,
    pickupPerson: document.pickupPerson,
    parentConsent: document.parentConsent,
    cancellationAgreement: document.cancellationAgreement,
    photoConsent: document.photoConsent,
    status: document.status,
    paymentStatus: document.paymentStatus,
    totalPrice: document.totalPriceCents === undefined || document.totalPriceCents === null
      ? Number(document.totalPrice || 0)
      : Number(document.totalPriceCents) / 100,
    totalPriceCents: document.totalPriceCents ?? Math.round(Number(document.totalPrice || 0) * 100),
    subtotalCents: document.subtotalCents,
    discountPercent: document.discountPercent,
    discountCents: document.discountCents,
    depositAmount: document.depositAmount,
    adminMemo: document.adminMemo || '',
    createdAt: document.createdAt || document.$createdAt,
    updatedAt: document.updatedAt || document.$updatedAt,
  }
}

function reviewCouponInput(value) {
  if (value === undefined) return null
  if (typeof value !== 'string') throw new ReservationApiError('PROMO_CODE_INVALID')
  const trimmed = value.trim()
  const upper = trimmed.toUpperCase()
  const hasAnimalPrefix = REVIEW_COUPON_ANIMALS.some((animal) => upper.startsWith(animal))
  if (!upper.startsWith('VG') && !hasAnimalPrefix) return null
  return normalizeReviewCouponCode(trimmed)
}

const LOGGABLE_ACTIONS = new Set([
  'list-admin-members',
  'customer-account-health',
  'checkout-guest-access',
  'customer-orders',
  'customer-order',
  'health',
  'create-cake',
  'create-class',
  'lookup-cake',
  'calendar-login',
  'calendar-events',
  'calendar-production-detail',
])

export function safeReservationLogAction(value) {
  return LOGGABLE_ACTIONS.has(value) ? value : 'unknown'
}

export function publicReservationErrorCode(code) {
  return typeof code === 'string' && code.startsWith('PROMO_CODE_') ? 'PROMO_CODE_INVALID' : code
}

export function reservationFailureResponse(caught, action) {
  if (action === 'health') return { code: 'SERVICE_UNAVAILABLE', status: 503 }
  const known = caught instanceof ReservationApiError
  return {
    code: publicReservationErrorCode(known ? caught.code : 'INTERNAL_ERROR'),
    status: known ? caught.status : 500,
  }
}

function couponLedgerForCode(runtimeConfig, normalizedCode) {
  const manual = normalizedCode.startsWith('JENNIE')
  return {
    collectionId: manual ? runtimeConfig.manualCouponsId : runtimeConfig.reviewCouponsId,
    manual,
  }
}

async function findReviewCoupon(databases, runtimeConfig, normalizedCode, collectionId, transactionId) {
  const result = await databases.listDocuments({
    databaseId: runtimeConfig.cakeDatabaseId,
    collectionId,
    queries: [Query.equal('codeHash', hashReviewCouponCode(normalizedCode, runtimeConfig.reviewCouponHmacSecret)), Query.limit(1)],
    total: false,
    ...(transactionId ? { transactionId } : {}),
  })
  return result.documents[0] || null
}

async function reconcileReviewCouponCommit(
  databases,
  runtimeConfig,
  documentId,
  customerPhone,
  requestFingerprint,
  couponId,
  collectionId,
  expectedReviewCouponId,
  verifiedCustomerUserId,
) {
  let reservation
  let currentCoupon
  try {
    [reservation, currentCoupon] = await Promise.all([
      getIdempotentDocument(
        databases,
        runtimeConfig.cakeDatabaseId,
        runtimeConfig.cakeReservationsId,
        documentId,
        customerPhone,
        'customerPhone',
      ),
      couponId
        ? databases.getDocument({
            databaseId: runtimeConfig.cakeDatabaseId,
            collectionId,
            documentId: couponId,
          }).catch((error) => {
            if (error instanceof AppwriteException && error.code === 404) return null
            throw error
          })
        : Promise.resolve(null),
    ])
    if (reservation) assertRequiredMatchingRequestFingerprint(reservation, requestFingerprint)
  } catch {
    throw new ReservationApiError('PROMO_CODE_INVALID')
  }
  if (
    reservation &&
    reservation.reviewCouponId === expectedReviewCouponId &&
    currentCoupon?.status === 'redeemed' &&
    currentCoupon.redeemedReservationId === documentId
  ) {
    assertCustomerOrderReplayOwner(reservation, verifiedCustomerUserId)
    return cakeReservationResponse(reservation)
  }
  if (currentCoupon?.status === 'redeemed') throw new ReservationApiError('PROMO_CODE_INVALID')
  if (!reservation && (!currentCoupon || currentCoupon.status === 'active')) {
    throw new ReservationApiError('PROMO_CODE_INVALID')
  }
  throw new ReservationApiError('PROMO_CODE_INVALID')
}

function assertOrderWritePolicy(data, smoreWritesEnabled, chocolateWritesEnabled) {
  // Archive-specific write policies apply only to new orders. Stored orders and
  // idempotent replays stay readable across both rollout phases.
  const storedOrder = parseStoredOrderLines(data)
  if (!smoreWritesEnabled && storedOrder?.lines.some(line => line.productId === 'smore-stick')) {
    throw new ReservationApiError('SMORE_WRITES_DISABLED', 503)
  }
  if (!chocolateWritesEnabled && storedOrder?.lines.some(line => isChocolateProductId(line.productId) || RENEWAL_OFFERS[line.productId]?.almondTriangle)) {
    throw new ReservationApiError('CHOCOLATE_WRITES_DISABLED', 503)
  }
  // Storage capacity, not a product maximum: the original Appwrite quantity
  // attribute was created in the signed-32-bit range. Integer range PATCH does
  // not widen that physical column. Keep pricing/line policy independent.
  if (storedOrder?.lines.some(line => line.quantity > 2147483647)) {
    throw new ReservationApiError('QUANTITY_STORAGE_OVERFLOW')
  }
}

export async function createCake(databases, input, {
  now = new Date(),
  runtimeConfig = config,
  smoreWritesEnabled = SMORE_WRITES_ENABLED,
  chocolateWritesEnabled = CHOCOLATE_WRITES_ENABLED,
  legacyGate,
  renewalPolicy = {},
  verifiedCustomerUserId,
  checkoutGuestToken,
} = {}) {
  assertNotManualOrder(input)
  const card = input != null && Object.hasOwn(input, 'checkout')
  if (card) {
    requireCheckout(runtimeConfig)
    if (![RENEWAL_CONTRACT, V3_CONTRACT].includes(input.contractVersion)) throw new ReservationApiError('INVALID_CHECKOUT')
  } else if (checkoutGuestToken !== undefined) throw new ReservationApiError('INVALID_CHECKOUT')
  const family = familyOrderInput(input)
  if (family && ![RENEWAL_CONTRACT, V3_CONTRACT].includes(input.contractVersion)) throw new ReservationApiError('UNSUPPORTED_CONTRACT', 409)
  if (input && Object.hasOwn(input, 'orderLinesJson')) throw new ReservationApiError('MANUAL_ORDER_ADMIN_ONLY', 403)
  const documentId = documentIdForInput(input)
  const customerPhone = normalizeAustralianMobile(input?.customerPhone)
  if (!/^04\d{8}$/.test(customerPhone)) throw new ReservationApiError('INVALID_PHONE')
  const findReservation = () => getIdempotentDocument(
    databases, runtimeConfig.cakeDatabaseId, runtimeConfig.cakeReservationsId, documentId, customerPhone, 'customerPhone',
  )
  const existing = await findReservation()
  const historical = isRenewalContract(input?.contractVersion) && input.contractVersion !== RENEWAL_CONTRACT
  if (!existing && historical) throw new ReservationApiError('UNSUPPORTED_CONTRACT', 409)
  if (existing && (card !== (existing.checkoutMethod === 'stripe') ||
      (card && (existing.customerUserId || null) !== (verifiedCustomerUserId || null)))) {
    throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
  }
  const access = card
    ? await checkoutAccess(databases, runtimeConfig, documentId, verifiedCustomerUserId, checkoutGuestToken)
    : null
  let requestFingerprint
  async function replayCheckout(row) {
    if (!row || row.checkoutMethod !== 'stripe' || (row.customerUserId || null) !== (verifiedCustomerUserId || null)) {
      throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
    }
    assertRequiredMatchingRequestFingerprint(row, requestFingerprint)
    if (row.checkoutStage === 'reserved') {
      // A staged write may be resumed much later. Recheck availability, but
      // never replace the original quote with a new price or discount.
      if (renewalPolicy.enabled !== true) throw new ReservationApiError('RENEWAL_WRITES_DISABLED', 503)
      assertStagedRenewalOrder(input, row, { now, renewalPolicy })
      assertOrderWritePolicy(row, smoreWritesEnabled, chocolateWritesEnabled)
    }
    return readCheckout(databases, runtimeConfig, access, row, input)
  }
  if (existing) {
    if (card) {
      try { requestFingerprint = cakeRequestFingerprint(input, runtimeConfig, access) }
      catch (error) {
        if (error instanceof ReservationApiError) throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
        throw error
      }
      return replayCheckout(existing)
    }
    assertCustomerOrderReplayOwner(existing, verifiedCustomerUserId)
    if ((family || historical) && !existing.requestFingerprint) throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
    if (Object.hasOwn(existing, 'requestFingerprint')) {
      requestFingerprint = cakeRequestFingerprint(input, runtimeConfig)
      assertMatchingRequestFingerprint(existing, requestFingerprint)
    }
    if (!Object.hasOwn(existing, 'requestFingerprint') && legacyGate?.mode === 'required') throw new ReservationApiError('CAKE_ORDER_UPGRADE_REQUIRED', 409)
    return requireGiftCouponReader(input, cakeReservationResponse(existing))
  }
  if (family) assertFamilyOrderEligible(input.promoCode, now, runtimeConfig.market)
  if (input?.contractVersion !== undefined && input.contractVersion !== RENEWAL_CONTRACT) throw new ReservationApiError('UNSUPPORTED_CONTRACT', 409)
  const renewal = input?.contractVersion === RENEWAL_CONTRACT
  if (!renewal && renewalPolicy.enabled === true) throw new ReservationApiError('RENEWAL_CONTRACT_REQUIRED', 409)
  if (renewal && renewalPolicy.enabled !== true) throw new ReservationApiError('RENEWAL_WRITES_DISABLED', 503)
  const buildOrder = renewal ? (value, options) => buildRenewalOrderData(value, { ...options, renewalPolicy }) : buildCakeReservation
  if (legacyGate) await legacyGate.beforeNew(documentId)
  requestFingerprint = cakeRequestFingerprint(input, runtimeConfig, access)
  // Cached checkouts recognize this response and preserve the form while refreshing the retired pack.
  if (renewal && input.orderLines.some(line => line.offerId === 'almond-chocoball-80g' && line.almondPackaging === 'triangle-box')) {
    throw new ReservationApiError('UNSUPPORTED_CONTRACT', 409)
  }
  const sharedIdentity = legacyGate?.identity(documentId, customerPhone, requestFingerprint)

  const normalizedReviewCode = reviewCouponInput(input?.promoCode)
  const safeInput = normalizedReviewCode ? { ...input, promoCode: '' } : input
  let data = {
    ...buildOrder(safeInput, {
      now,
      reservationNumber: 'pending',
      customerEmailMode: runtimeConfig.cakeCustomerEmailMode,
      cakeCatalogMode: runtimeConfig.cakeCatalogMode,
    }),
    requestFingerprint,
    ...(verifiedCustomerUserId ? { customerUserId: verifiedCustomerUserId } : {}),
  }
  assertOrderWritePolicy(data, smoreWritesEnabled, chocolateWritesEnabled)
  data.reservationNumber = await uniqueReservationNumber(
    databases,
    runtimeConfig.cakeDatabaseId,
    runtimeConfig.cakeReservationsId,
    () => generateCakeReservationNumber(now),
  )

  if (!normalizedReviewCode && !card) {
    if (sharedIdentity) {
      const response = await legacyGate.createPlain(sharedIdentity, async transactionId => {
        const document = await databases.createDocument({ databaseId: runtimeConfig.cakeDatabaseId, collectionId: runtimeConfig.cakeReservationsId, documentId, data: { ...data, totalPrice: Math.round(data.totalPrice) }, transactionId })
        return cakeReservationResponse(document)
      })
      if (verifiedCustomerUserId) {
        const final = await databases.getDocument({ databaseId: runtimeConfig.cakeDatabaseId, collectionId: runtimeConfig.cakeReservationsId, documentId })
        assertCustomerOrderReplayOwner(final, verifiedCustomerUserId)
      }
      return requireGiftCouponReader(input, response)
    }
    let document
    try {
      document = await databases.createDocument({
        databaseId: runtimeConfig.cakeDatabaseId,
        collectionId: runtimeConfig.cakeReservationsId,
        documentId,
        data: { ...data, totalPrice: Math.round(data.totalPrice) },
      })
    } catch (error) {
      if (!isConflict(error)) throw error
      const retryDocument = await getIdempotentDocument(
        databases,
        runtimeConfig.cakeDatabaseId,
        runtimeConfig.cakeReservationsId,
        documentId,
        data.customerPhone,
        'customerPhone',
      )
      if (!retryDocument) throw error
      assertRequiredMatchingRequestFingerprint(retryDocument, requestFingerprint)
      document = retryDocument
    }
    assertCustomerOrderReplayOwner(document, verifiedCustomerUserId)
    return requireGiftCouponReader(input, cakeReservationResponse(document))
  }

  let transactionId
  if (card) {
    transactionId = await beginCheckout(databases, Boolean(normalizedReviewCode || sharedIdentity))
    if (!transactionId) {
      // No coupon or cross-wire claim. The unique reservation wins before
      // any attempt is written. Replays finish only this exact reservation.
      try { await saveCheckout(databases, runtimeConfig, access, data, null) }
      catch (error) { if (!isConflict(error)) throw error }
      return replayCheckout(await findReservation())
    }
  } else {
    const transaction = await databases.createTransaction()
    transactionId = transaction.$id || transaction.id
  }
  const couponLedger = normalizedReviewCode ? couponLedgerForCode(runtimeConfig, normalizedReviewCode) : null
  let couponId
  let expectedReviewCouponId
  let commitAttempted = false
  try {
    if (couponLedger) {
      const couponDocument = await findReviewCoupon(
        databases,
        runtimeConfig,
        normalizedReviewCode,
        couponLedger.collectionId,
        transactionId,
      )
      couponId = couponDocument?.$id || couponDocument?.id
      expectedReviewCouponId = couponLedger.manual && couponId ? `manual:${couponId}` : couponId
      const reviewCoupon = validateReviewCoupon(couponDocument, normalizedReviewCode, now, runtimeConfig.reviewCouponHmacSecret)
      const pricingCoupon = couponLedger.manual
        ? { ...reviewCoupon, id: `manual:${reviewCoupon.id}` }
        : reviewCoupon
      expectedReviewCouponId = pricingCoupon.id
      data = {
        ...buildOrder(safeInput, {
          now,
          reservationNumber: data.reservationNumber,
          reviewCoupon: pricingCoupon,
          customerEmailMode: runtimeConfig.cakeCustomerEmailMode,
          cakeCatalogMode: runtimeConfig.cakeCatalogMode,
        }),
        requestFingerprint,
        ...(verifiedCustomerUserId ? { customerUserId: verifiedCustomerUserId } : {}),
      }
    }
    if (card) {
      await saveCheckout(databases, runtimeConfig, access, data, transactionId)
    } else {
      await databases.createDocument({
        databaseId: runtimeConfig.cakeDatabaseId,
        collectionId: runtimeConfig.cakeReservationsId,
        documentId,
        data: { ...data, totalPrice: Math.round(data.totalPrice) },
        transactionId,
      })
    }
    if (sharedIdentity) await legacyGate.claim(transactionId, sharedIdentity, cakeReservationResponse({ ...data, $id: documentId }))
    if (couponLedger) await databases.updateDocument({
      databaseId: runtimeConfig.cakeDatabaseId,
      collectionId: couponLedger.collectionId,
      documentId: couponId,
      data: couponLedger.manual ? {
        status: 'redeemed',
        redeemedAt: now.toISOString(),
        redeemedReservationId: documentId,
      } : {
        status: 'redeemed',
        redeemedAt: now.toISOString(),
        redeemedReservationId: documentId,
        codeCiphertext: null,
        codeIv: null,
        codeAuthTag: null,
        codeEncryptionVersion: null,
      },
      transactionId,
    })
    commitAttempted = true
    await databases.updateTransaction({ transactionId, commit: true })
  } catch (error) {
    try { await databases.updateTransaction({ transactionId, rollback: true }) } catch { /* already rolled back or committed */ }
    if (sharedIdentity && (commitAttempted || isConflict(error))) await legacyGate.assertNoForeignClaim(documentId)
    if (card) {
      // A duplicate, an already-redeemed coupon, or a lost commit response
      // can only succeed via the identical, durable order and payment.
      const committed = await findReservation()
      if (committed) return replayCheckout(committed)
      if (isConflict(error)) throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
      throw error
    }
    if (error instanceof ReservationApiError) {
      if (error.code !== 'PROMO_CODE_INVALID' || !couponId) throw error
      return reconcileReviewCouponCommit(
        databases,
        runtimeConfig,
        documentId,
        customerPhone,
        requestFingerprint,
        couponId,
        couponLedger.collectionId,
        expectedReviewCouponId,
        verifiedCustomerUserId,
      )
    }
    if (commitAttempted || isConflict(error)) {
      return reconcileReviewCouponCommit(
        databases,
        runtimeConfig,
        documentId,
        customerPhone,
        requestFingerprint,
        couponId,
        couponLedger.collectionId,
        expectedReviewCouponId,
        verifiedCustomerUserId,
      )
    }
    throw error
  }

  const document = await databases.getDocument({
    databaseId: runtimeConfig.cakeDatabaseId,
    collectionId: runtimeConfig.cakeReservationsId,
    documentId,
  })
  if (card) return replayCheckout(document)
  assertCustomerOrderReplayOwner(document, verifiedCustomerUserId)
  return cakeReservationResponse(document)
}

function classReplayResponse(document, input) {
  let requested
  try {
    // Revalidate/normalize the request, but never reapply current campaign eligibility
    // to an already committed reservation. Return stored prices and admin state.
    requested = buildClassReservation(input, { reservationNumber: 'pending', bookingDateAllowed: isValidDateValue })
  } catch (error) {
    if (!(error instanceof ReservationApiError)) throw error
    throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
  }
  const stored = classReservationResponse(document)
  for (const key of [
    'classType', 'coursePlan', 'classDate', 'classTime', 'extensionMinutes',
    'advancedClassDate', 'advancedClassTime', 'advancedExtensionMinutes', 'bookingType',
    'parentName', 'parentPhone', 'parentEmail', 'childName', 'childAge', 'schoolYear',
    'secondChildName', 'secondChildAge', 'secondChildSchoolYear', 'allergyNote',
    'emergencyContact', 'pickupPerson', 'parentConsent', 'cancellationAgreement', 'photoConsent',
  ]) {
    if (requested[key] !== stored[key]) throw new ReservationApiError('REQUEST_ID_CONFLICT', 409)
  }
  return stored
}

export async function createClass(databases, input, { now = new Date(), runtimeConfig = config, bookingDateAllowed } = {}) {
  if (input && Object.hasOwn(input, 'checkout')) throw new ReservationApiError('INVALID_CHECKOUT')
  const documentId = documentIdForInput(input)
  const existing = await getIdempotentDocument(
    databases,
    runtimeConfig.kidsDatabaseId,
    runtimeConfig.classReservationsId,
    documentId,
    normalizeAustralianMobile(input?.parentPhone),
    'parentPhone',
  )
  if (existing) return classReplayResponse(existing, input)
  const data = buildClassReservation(input, { now, reservationNumber: 'pending', bookingDateAllowed })
  data.reservationNumber = await uniqueReservationNumber(
    databases,
    runtimeConfig.kidsDatabaseId,
    runtimeConfig.classReservationsId,
    () => generateClassReservationNumber(now),
  )

  const transaction = await databases.createTransaction()
  const transactionId = transaction.$id || transaction.id
  const slots = [
    { classDate: data.classDate, classTime: data.classTime, durationMinutes: data.durationMinutes },
    ...(data.coursePlan === 'basic-advanced-package' ? [{
      classDate: data.advancedClassDate,
      classTime: data.advancedClassTime,
      durationMinutes: data.advancedDurationMinutes,
    }] : []),
  ]

  try {
    for (const slot of slots) {
      await databases.createDocument({
        databaseId: runtimeConfig.kidsDatabaseId,
        collectionId: runtimeConfig.classBookedDatesId,
        documentId: ID.unique(),
        data: { ...slot, createdAt: data.createdAt },
        transactionId,
      })
    }
    await databases.createDocument({
      databaseId: runtimeConfig.kidsDatabaseId,
      collectionId: runtimeConfig.classReservationsId,
      documentId,
      data,
      transactionId,
    })
    await databases.updateTransaction({ transactionId, commit: true })
  } catch (error) {
    try {
      await databases.updateTransaction({ transactionId, rollback: true })
    } catch {
      // The transaction may already have been rolled back by Appwrite.
    }
    if (isConflict(error)) {
      const retryDocument = await getIdempotentDocument(
        databases,
        runtimeConfig.kidsDatabaseId,
        runtimeConfig.classReservationsId,
        documentId,
        data.parentPhone,
        'parentPhone',
      )
      if (retryDocument) return classReplayResponse(retryDocument, input)
      throw new ReservationApiError('CLASS_SESSION_UNAVAILABLE', 409)
    }
    throw error
  }

  const document = await databases.getDocument({
    databaseId: runtimeConfig.kidsDatabaseId,
    collectionId: runtimeConfig.classReservationsId,
    documentId,
  })
  return classReservationResponse(document)
}

function checkoutProjection(row) {
  if (row.checkoutMethod !== 'stripe') return {}
  const state = row.checkoutState ?? 'pending'
  return { checkoutMethod: 'stripe', checkoutState:
    ['pending', 'expired', 'needs_reconciliation'].includes(state) ||
    (['paid', 'partially_refunded', 'refunded'].includes(state) && row.paymentStatus === '입금확인') ? state : 'needs_reconciliation' }
}

export async function lookupCake(databases, input, runtimeConfig = config) {
  const reservationNumber = typeof input.reservationNumber === 'string' ? input.reservationNumber.trim() : ''
  const phone = typeof input.phone === 'string' ? input.phone.trim() : ''
  if (!/^[A-Za-z0-9-]{6,40}$/.test(reservationNumber)) throw new ReservationApiError('INVALID_LOOKUP')
  if (!/^04\d{8}$/.test(normalizeAustralianMobile(phone))) throw new ReservationApiError('INVALID_LOOKUP')

  const result = await databases.listDocuments({
    databaseId: runtimeConfig.cakeDatabaseId,
    collectionId: runtimeConfig.cakeReservationsId,
    queries: [Query.equal('reservationNumber', reservationNumber), Query.limit(10)],
    total: false,
  })
  const match = result.documents.find((document) =>
    document.reservationNumber === reservationNumber && matchesLookupPhone(document.customerPhone, phone))
  if (!match) return null
  return {
    ...publicCakeReservation(match), ...checkoutProjection(match),
    ...(runtimeConfig.market === 'AU' && confirmedPickupDirections(match)),
  }
}

function calendarConfig(env) {
  const pin = env.CALENDAR_VIEW_PIN
  const secret = env.CALENDAR_TOKEN_SECRET
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin) || typeof secret !== 'string' || secret.length < 32) {
    throw new ReservationApiError('FUNCTION_CONFIGURATION_ERROR', 500)
  }
  return { pin, secret }
}

export function calendarLogin(input, env = process.env, now = new Date()) {
  const { pin, secret } = calendarConfig(env)
  const suppliedPin = typeof input?.pin === 'string' ? input.pin.trim() : ''
  if (!secureTextEqual(suppliedPin, pin)) throw new ReservationApiError('CALENDAR_UNAUTHORIZED', 401)
  return { token: createCalendarToken(secret, now), expiresInDays: 30 }
}

async function listCalendarDocuments(databases, databaseId, collectionId, field, start, end) {
  const pageSize = 100
  const queries = [Query.greaterThanEqual(field, start), Query.lessThanEqual(field, end), Query.orderAsc('$id'), Query.limit(pageSize)]
  const documents = []
  const cursors = new Set()
  let cursor
  while (true) {
    const result = await databases.listDocuments({
      databaseId, collectionId, total: false,
      queries: cursor ? [...queries, Query.cursorAfter(cursor)] : queries,
    })
    documents.push(...result.documents)
    if (result.documents.length < pageSize) return documents
    cursor = result.documents.at(-1)?.$id
    if (!cursor || cursors.has(cursor)) throw new ReservationApiError('CALENDAR_UNAVAILABLE', 503)
    cursors.add(cursor)
  }
}

export async function listCalendarEvents(databases, input, env = process.env, now = new Date(), injectedCustomCakeRepository) {
  const { secret } = calendarConfig(env)
  if (!verifyCalendarToken(input?.token, secret, now)) throw new ReservationApiError('CALENDAR_UNAUTHORIZED', 401)
  const month = typeof input?.month === 'string' ? input.month : ''
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) throw new ReservationApiError('INVALID_CALENDAR_MONTH')
  const year = Number(match[1])
  const monthNumber = Number(match[2])
  const startDate = `${month}-01`
  const endDate = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)

  const customCakePromise = env.CUSTOM_CAKE_PERSISTENCE_ENABLED === 'true'
    ? scanCustomCakeSnapshots(injectedCustomCakeRepository || createCustomCakeRepository(databases, resolveCustomCakePersistenceConfig(env)), { forCalendar: true })
    : Promise.resolve([])
  const [cakes, primaryClasses, advancedClasses, customCakeRows] = await Promise.all([
    listCalendarDocuments(databases, config.cakeDatabaseId, config.cakeReservationsId, 'pickupDate', startDate, endDate),
    listCalendarDocuments(databases, config.kidsDatabaseId, config.classReservationsId, 'classDate', startDate, endDate),
    listCalendarDocuments(databases, config.kidsDatabaseId, config.classReservationsId, 'advancedClassDate', startDate, endDate),
    customCakePromise,
  ])
  return projectCalendarMonth(month, cakes, [...primaryClasses, ...advancedClasses], customCakeRows)
}

/** Existing PIN token authorizes only this approved production projection. */
export async function getCalendarProductionDetail(databases, input, env = process.env, now = new Date(), injectedCustomCakeRepository) {
  const { secret } = calendarConfig(env)
  if (!verifyCalendarToken(input?.token, secret, now)) throw new ReservationApiError('CALENDAR_UNAUTHORIZED', 401)
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2
    || !Object.hasOwn(input, 'token') || typeof input.eventId !== 'string'
    || !/^custom-cake:[A-Za-z0-9_-]{1,64}$/.test(input.eventId)) throw new ReservationApiError('INVALID_CALENDAR_EVENT')
  if (env.CUSTOM_CAKE_PERSISTENCE_ENABLED !== 'true') throw new ReservationApiError('NOT_FOUND', 404)
  const requestNumber = input.eventId.slice('custom-cake:'.length)
  const repository = injectedCustomCakeRepository || createCustomCakeRepository(databases, resolveCustomCakePersistenceConfig(env))
  const rows = await repository.list('snapshots', { lookupKey: requestNumber, limit: 2 })
  if (rows.length !== 1 || rows[0].value.request?.contractVersion !== 'custom-cake.v1'
    || rows[0].value.lookupResponse?.requestNumber !== requestNumber) throw new ReservationApiError('NOT_FOUND', 404)
  return sanitizeCustomCakeProductionDetail(rows[0].value)
}

export { checkReservationReadiness } from './reservation-health.js'

export function createReservationHandler({ env = process.env, servicesForRequest, stripeHttpClient, now = () => new Date(), smoreWritesEnabled = SMORE_WRITES_ENABLED, chocolateWritesEnabled = CHOCOLATE_WRITES_ENABLED } = {}) {
return async ({ req, res, log, error }) => {
  if (req.path === '/stripe/webhook') {
    return stripeWebhook({
      req, res, env, now: now(), stripeHttpClient,
      services: () => ({
        config: resolveReservationConfig(env),
        db: servicesForRequest ? servicesForRequest(req).databases : new Databases(clientForRequest(req, env)),
      }),
    })
  }
  let action = 'unknown'
  // Capture the submission instant before auth, storage readiness or transaction retries.
  const familySubmittedAt = req.bodyJson?.data?.familyPromoVersion === 1
    && ['create-cake', 'create-custom-cake-request', 'create-cake-order-v2'].includes(req.bodyJson.action) ? now() : undefined
  if (isCakeWireAction(req.bodyJson?.action) || req.headers?.['x-appwrite-trigger'] === 'schedule') {
    const options = { env, now, smoreWritesEnabled, familySubmittedAt }
    try {
      options.runtimeConfig = resolveReservationConfig(env)
      options.services = servicesForRequest ? servicesForRequest(req) : (await import('./custom-cake-runtime.js')).cakeServicesForRequest(req, env)
    } catch {
      // Route-owned mapping retains the selected strict wire envelope.
      options.services = {}
      options.runtimeConfig = {}
    }
    return req.headers?.['x-appwrite-trigger'] === 'schedule'
      ? handleCakePhotoRecovery({ req, res }, options)
      : handleCakeWireRequest({ req, res }, options)
  }
  try {
    const body = requestBody(req)
    action = body.action
    const paymentAction = isCheckoutAction(action)
    if (Object.hasOwn(body, 'checkout') || (!paymentAction && Object.hasOwn(body, 'checkoutGuestToken') &&
        (action !== 'create-cake' || !body.data || !Object.hasOwn(body.data, 'checkout')))) {
      throw new ReservationApiError('INVALID_CHECKOUT')
    }
    if (isAdminCheckout(action)) {
      const services = servicesForRequest ? servicesForRequest(req) : {}
      const { userId } = await resolveCustomerIdentity({ headers: req.headers, env, accountForJwt: services.accountForJwt })
      let admins
      try { admins = customerAdminUserIds(env) } catch { admins = [] }
      if (!admins.includes(userId)) {
        throw new ReservationApiError('CHECKOUT_UNAUTHORIZED', 403)
      }
      const result = await adminCheckout({
        body, env, db: servicesForRequest ? services.databases : new Databases(clientForRequest(req, env)),
        config: resolveReservationConfig(env), now: now(), stripeHttpClient,
      })
      return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    }
    if (action === 'checkout-guest-access') {
      if (Object.keys(body).length !== 1) throw new ReservationApiError('INVALID_CHECKOUT')
      if (env.AU_RENEWAL_WRITES_ENABLED !== 'true' || activeAuClosureWindow(now())) throw new ReservationApiError('RENEWAL_WRITES_DISABLED', 503)
      const result = issueCheckoutGuestAccess(resolveReservationConfig(env))
      return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    }
    if (action === 'list-admin-members') {
      if (Object.keys(body).some(key => !['action', 'data'].includes(key))) throw new ReservationApiError('INVALID_ADMIN_MEMBERS_REQUEST', 400)
      const services = servicesForRequest ? servicesForRequest(req) : { users: new Users(clientForRequest(req, env)) }
      const result = await listAdminMembers({ headers: req.headers, env, users: services.users, accountForJwt: services.accountForJwt, data: body.data })
      return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    }
    const memberRequest = (action === 'create-cake' || paymentAction) && Object.hasOwn(body, 'customerAccount')
    if (memberRequest) {
      if (body.customerAccount !== 'link' || !body.data || Object.hasOwn(body.data, 'customerUserId') || Object.hasOwn(body, 'customerUserId')) throw new ReservationApiError('INVALID_CUSTOMER_REQUEST', 400)
      if (env.CUSTOMER_ACCOUNT_ENABLED !== 'true') throw new ReservationApiError('CUSTOMER_ACCOUNT_DISABLED', 503)
      if (!body.data.requestId) throw new ReservationApiError('INVALID_REQUEST_ID', 400)
      documentIdForInput(body.data)
    }
    if (action === 'customer-account-health') {
      let result = { enabled: env.CUSTOMER_ACCOUNT_ENABLED === 'true', ready: false }
      try {
        const databases = result.enabled
          ? (servicesForRequest ? servicesForRequest(req).databases : new Databases(clientForRequest(req, env))) : undefined
        result = await checkCustomerAccountReadiness(databases, env)
      } catch { /* Readiness never returns configuration details. */ }
      return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    }
    if (action === 'customer-orders' || action === 'customer-order') {
      if (env.CUSTOMER_ACCOUNT_ENABLED !== 'true') throw new ReservationApiError('CUSTOMER_ACCOUNT_DISABLED', 503)
      if (Object.keys(body).some(k => !['action', 'data'].includes(k))) throw new ReservationApiError('INVALID_CUSTOMER_REQUEST', 400)
      const input = validateCustomerOrderRequest(action, body.data)
      const services = servicesForRequest ? servicesForRequest(req) : { databases: new Databases(clientForRequest(req, env)) }
      const health = await checkCustomerAccountReadiness(services.databases, env)
      if (!health.ready) throw new ReservationApiError('CUSTOMER_ACCOUNT_NOT_READY', 503)
      const { userId } = await resolveCustomerIdentity({ headers: req.headers, env, accountForJwt: services.accountForJwt })
      const resources = resolveCustomerAccountResources(env)
      // Strict legacy detail projection still performs the ownership check.
      // Keep the two optional card fields from that same document read.
      let card
      const result = action === 'customer-orders'
        ? await listCustomerOrders(services.databases, { ...input, userId }, resources)
        : await getCustomerOrder({ async getDocument(args) {
          const row = await services.databases.getDocument(args)
          card = checkoutProjection(row)
          return row
        } }, { ...input, userId }, resources)
      if (card) Object.assign(result, card)
      return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    }
    const runtimeConfig = resolveReservationConfig(env)
    const databases = servicesForRequest ? servicesForRequest(req).databases : new Databases(clientForRequest(req, env))
    let verifiedCustomerUserId
    if (memberRequest) {
      const health = await checkCustomerAccountReadiness(databases, env)
      if (!health.ready) throw new ReservationApiError('CUSTOMER_ACCOUNT_NOT_READY', 503)
      const services = servicesForRequest ? servicesForRequest(req) : {}
      verifiedCustomerUserId = (await resolveCustomerIdentity({ headers: req.headers, env, accountForJwt: services.accountForJwt })).userId
    }

    if (paymentAction) {
      const result = await checkoutRequest({
        body, db: databases, config: runtimeConfig, env, userId: verifiedCustomerUserId, now: now(), stripeHttpClient,
      })
      // An authorized pending attempt may still be waiting for the creation
      // response. Do not advertise it as an open hosted session.
      if (action === 'checkout-status' && result.status === 'pending') {
        const attempt = await databases.getDocument({
          databaseId: runtimeConfig.cakeDatabaseId, collectionId: 'au_payments', documentId: body.data.attemptId,
        })
        if (attempt.creationStartedAt && !attempt.stripeSessionId) result.checkoutState = 'checking'
      }
      return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    }
    let result
    if (action === 'renewal-health') {
      const serverNow = now()
      const renewalEnabled = env.AU_RENEWAL_WRITES_ENABLED === 'true' && !activeAuClosureWindow(serverNow)
      result = {
        contractVersion: RENEWAL_CONTRACT,
        serverNow: serverNow.toISOString(),
        familyPromoReaderVersion: 1,
        familyPromoWritesEnabled: FAMILY_WRITES_ENABLED,
        enabled: renewalEnabled,
        preordersEnabled: env.AU_RENEWAL_PREORDERS_ENABLED === 'true',
        pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
        weekendApproved: true,
        stripeCheckoutEnabled: Boolean(runtimeConfig.checkout && renewalEnabled &&
          env.AU_STRIPE_RETURN_ORIGIN === 'https://au.verygood-chocolate.com' &&
          validStripeKey(runtimeConfig.checkout.environment, env.STRIPE_SECRET_KEY) &&
          validWebhookSecret(env.STRIPE_WEBHOOK_SECRET)),
        mochiFlavours: MOCHI_FLAVOURS.map(({ id, priceCents }) => ({ id, priceCents })),
      }
    }
    else if (action === 'health') result = await checkReservationReadiness(databases, runtimeConfig, { chocolateWritesEnabled })
    else if (action === 'create-cake') {
      const services = servicesForRequest ? servicesForRequest(req) : { databases, storage: new Storage(clientForRequest(req, env)) }
      const legacyGate = createLegacyCakeGate({ env, services })
      const orderNow = familySubmittedAt ?? now()
      result = await createCake(databases, body.data, {
        runtimeConfig, now: orderNow, smoreWritesEnabled, chocolateWritesEnabled, legacyGate,
        verifiedCustomerUserId, checkoutGuestToken: body.checkoutGuestToken,
        renewalPolicy: {
          enabled: env.AU_RENEWAL_WRITES_ENABLED === 'true' && !activeAuClosureWindow(orderNow),
          preordersEnabled: env.AU_RENEWAL_PREORDERS_ENABLED === 'true',
        },
      })
    }
    else if (action === 'create-class') result = await createClass(databases, body.data)
    else if (action === 'lookup-cake') result = await lookupCake(databases, body.data || {}, runtimeConfig)
    else if (action === 'calendar-login') result = calendarLogin(body.data || {})
    else if (action === 'calendar-production-detail') result = await getCalendarProductionDetail(databases, body.data || {}, env, now())
    else if (action === 'calendar-events') result = await listCalendarEvents(databases, body.data || {}, env, now())
    else throw new ReservationApiError('UNKNOWN_ACTION', 404)

    log(`reservation-api completed: ${safeReservationLogAction(action)}`)
    if (action === 'lookup-cake' || action.startsWith('calendar-') || (action === 'create-cake' && body.data?.checkout)) return res.json({ ok: true, result }, 200, { 'Cache-Control': 'no-store' })
    return res.json({ ok: true, result }, 200)
  } catch (caught) {
    if (isCheckoutAction(action) || isAdminCheckout(action)) return checkoutFailure(res, caught)
    if (action === 'list-admin-members') {
      const allowed = new Set(['CUSTOMER_UNAUTHORIZED', 'ADMIN_MEMBERS_FORBIDDEN', 'INVALID_ADMIN_MEMBERS_REQUEST', 'ADMIN_MEMBERS_UNAVAILABLE'])
      const known = caught instanceof ReservationApiError && allowed.has(caught.code)
      const code = known ? caught.code : 'ADMIN_MEMBERS_UNAVAILABLE'
      error(`reservation-api failed: list-admin-members ${code}`)
      return res.json({ ok: false, code }, known ? caught.status : 503, { 'Cache-Control': 'no-store' })
    }
    if (action === 'customer-orders' || action === 'customer-order') {
      const allowed = new Set(['CUSTOMER_ACCOUNT_DISABLED', 'CUSTOMER_ACCOUNT_NOT_READY', 'CUSTOMER_UNAUTHORIZED', 'INVALID_CUSTOMER_REQUEST', 'CUSTOMER_ORDER_NOT_FOUND', 'CUSTOMER_ORDERS_UNAVAILABLE'])
      const known = caught instanceof ReservationApiError && allowed.has(caught.code)
      const code = known ? caught.code : 'CUSTOMER_ORDERS_UNAVAILABLE'
      error(`reservation-api failed: ${safeReservationLogAction(action)} ${code}`)
      return res.json({ ok: false, code }, known ? caught.status : 503, { 'Cache-Control': 'no-store' })
    }
    const { code, status } = reservationFailureResponse(caught, action)
    const diagnostic = caught instanceof AppwriteException
      ? `appwrite=${caught.type || 'unknown'} http=${caught.code || 'unknown'}`
      : `error=${caught?.name || 'unknown'}`
    error(`reservation-api failed: ${safeReservationLogAction(action)} ${code} ${diagnostic}`)
    if (action.startsWith('calendar-')) return res.json({ ok: false, code }, status, { 'Cache-Control': 'no-store' })
    return res.json({ ok: false, code }, status)
  }
}
}

export default createReservationHandler()
