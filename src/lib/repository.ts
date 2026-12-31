import { readPickupDirections } from './au-pickup-location'
import { parseCalendarProductionDetail } from './calendar-production'
import {publishCustomerAuthChange} from './customer-account-config'
import { AppwriteException, ExecutionMethod, ID, OAuthProvider, Query, type Models } from 'appwrite'
import { isChocolateProductId } from '../../appwrite-functions/reservation-api/src/chocolate-products.js'
import { marketConfig, RESERVATION_STATUSES } from './market'
import { account, appwriteConfig, databases, functions, isAppwriteConfigured } from './appwrite'
import { MARKET } from './market'
import { normalizeAuDailyLimitText } from './legacy-settings'
import { DEFAULT_CUPCAKE_FINISH, DEFAULT_PRODUCT_ID, DEFAULT_SETTINGS, MAX_RESERVATION_QUANTITY, applyPromoDiscount, getProductById, getValidPromoCode, toCurrencyCents, getReservationPrice, normalizeCakeSize, normalizeChocolateIcingCount, normalizeCupcakeFinish, normalizeCupcakeFinishCounts, normalizeVanillaCakeFlavor, normalizeVanillaCakePointColor, normalizeVanillaCakeSheet, normalizeReservationChocolateType, normalizePoundAddon } from './constants'
import { isBrownieCheesecakeProduct, normalizeBrownieCreamOption } from './brownie-cream'
import { CLASS_STATUS_OPTIONS, CLASS_TYPE_ID, calculateClassPricing, filterClassReservationsForAdmin, generateClassReservationNumber, getClassDurationMinutes, type CakePickupOpening, type ClassBookedSlot } from './class-utils'
import type { CakeOrderRequest, CakeOrderReservation, CacaoPercent, ClassPaymentStatus, ClassReservation, ClassReservationFilters, ClassReservationInput, ClassReservationStatus, PaymentStatus, ProductId, PublicReservation, Reservation, ReservationFilters, ReservationInput, ReservationStatus, StoreSettings } from './types'
import { generateReservationNumber, isCakePickupServiceTime, isPickupTimeAllowed, isValidPhone, normalizePhone, PICKUP_TIME_TOO_SOON_ERROR, PICKUP_TIME_UNAVAILABLE_ERROR, todayInputValue } from './utils'
import { buildCakeOrderRequest, buildCakeReservationRequest, normalizeReviewCouponCode, parseCakeOrderResult, parseCakeReservationResult, parseReservationApiCapabilities } from './review-coupon-client'
import { assertCardOperation, assertAdminPickupAllowed, assertReservationRepricingAllowed, isAppointment, type ManualPickupApproval } from './admin-reservation-edit'
import { toReservation, toPublicReservation, type AppwriteReservationDocument } from './stored-order-reader'
import { normalizeLocalStoredReservation as normalizeReservation } from './stored-order-reader'
export { toReservation } from './stored-order-reader'

const cardStates = ['pending', 'paid', 'expired', 'partially_refunded', 'refunded', 'needs_reconciliation']

function adminReservation(document: AppwriteReservationDocument): Reservation {
  const row = toReservation(document)
  if (document.checkoutMethod !== 'stripe') return row
  const state = document.checkoutState ?? 'pending'
  const valid = cardStates.includes(state) && (!['paid', 'partially_refunded', 'refunded'].includes(state) ||
    row.paymentStatus === '입금확인')
  return { ...row, checkoutMethod: 'stripe', checkoutState: valid ? state : 'needs_reconciliation',
    refundedCents: document.refundedCents ?? undefined }
}

const LOCAL_RESERVATIONS_KEY = `verygood-cake-reservations-${MARKET.toLowerCase()}`
const LOCAL_CLASS_RESERVATIONS_KEY = `verygood-class-reservations-${MARKET.toLowerCase()}`
const LOCAL_CLASS_BOOKED_DATES_KEY = `verygood-class-booked-dates-${MARKET.toLowerCase()}`
const LOCAL_CAKE_PICKUP_OPENINGS_KEY = `verygood-cake-pickup-openings-${MARKET.toLowerCase()}`
const LOCAL_SETTINGS_KEY = `verygood-cake-settings-${MARKET.toLowerCase()}`
const LOCAL_ADMIN_KEY = `verygood-cake-admin-${MARKET.toLowerCase()}`
const CUSTOMER_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const PICKUP_TIME_CLASS_CONFLICT_ERROR = 'PICKUP_TIME_CLASS_CONFLICT'
export const CAKE_ORDER_LINES_UNAVAILABLE_ERROR = 'CAKE_ORDER_LINES_UNAVAILABLE'


type AppwriteClassReservationDocument = Omit<ClassReservation, 'id'> & {
  $id: string
  $createdAt?: string
  $updatedAt?: string
}

type AppwriteClassBookedSlotDocument = {
  $id: string
  $createdAt?: string
  classDate: string
  classTime?: string
  durationMinutes?: number
  createdAt?: string
}

type AppwriteCakePickupOpeningDocument = {
  $id: string
  $createdAt?: string
  pickupDate: string
  pickupTime: string
}

type ReservationApiResponse<T> = {
  ok: boolean
  result?: T
  code?: string
}

export type ReadOnlyCalendarEvent = {
  id: string
  kind: 'cake' | 'class'
  date: string
  time: string
  label: string
  customCake?: { tier: 'single' | 'double'; size: string; quantity: number; flavour: string | null }
  coursePlan?: ClassReservation['coursePlan']
  durationMinutes?: number
  extensionMinutes?: ClassReservation['extensionMinutes']
  subtotalCents?: number
  discountPercent?: number
  discountCents?: number
  totalPriceCents?: number
  status: string
  isCancelled: boolean
}

export type ReadOnlyCalendarResult = {
  month: string
  events: ReadOnlyCalendarEvent[]
  reviewCount?: number
}

function shouldUseReservationApi(scope: 'lookup' | 'all') {
  if (!isAppwriteConfigured) return false
  if (scope === 'all') return appwriteConfig.reservationApiMode === 'all'
  return appwriteConfig.reservationApiMode === 'lookup' || appwriteConfig.reservationApiMode === 'all'
}

export type CustomerOrderTransport = { customerAccount?: 'link'; checkoutGuestToken?: never }
  | { customerAccount?: never; checkoutGuestToken: string }

function checkoutTransport(action: string, options?: CustomerOrderTransport) {
  if (!['create-cake', 'checkout-start', 'checkout-status', 'checkout-retry'].includes(action)) return {}
  if (options?.customerAccount === 'link') return { customerAccount: 'link' }
  return options?.checkoutGuestToken ? { checkoutGuestToken: options.checkoutGuestToken } : {}
}

// Strip only these validated extensions before invoking the existing strict
// customer detail / historical receipt readers. Keep their other checks intact.
function parseCardProjection<T>(value: unknown, parse: (value: unknown) => T): T {
  if (!value || typeof value !== 'object' || !('checkoutMethod' in value)) return parse(value)
  const { checkoutMethod, checkoutState, ...receipt } = value as Record<string, unknown>
  if (checkoutMethod !== 'stripe' || typeof checkoutState !== 'string' ||
    !cardStates.includes(checkoutState)) {
    throw Error('RESERVATION_API_INVALID_RESPONSE')
  }
  return { ...parse(receipt), checkoutMethod, checkoutState }
}
export async function executeReservationApi<T>(action: string, data?: unknown, parseResult?: (value: unknown) => T, options?: CustomerOrderTransport): Promise<T> {
  const execution = await functions.createExecution({
    functionId: appwriteConfig.reservationApiFunctionId,
    body: JSON.stringify({ action, data, ...checkoutTransport(action, options) }),
    async: false,
    xpath: '/',
    method: ExecutionMethod.POST,
  })

  let response: ReservationApiResponse<T>
  try {
    response = JSON.parse(execution.responseBody || '{}') as ReservationApiResponse<T>
  } catch {
    throw new Error('RESERVATION_API_INVALID_RESPONSE')
  }
  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300 || response.ok !== true) {
    throw new Error(response.code || 'RESERVATION_API_UNAVAILABLE')
  }
  if (action === 'customer-order' && parseResult) return parseCardProjection(response.result, parseResult)
  return parseResult ? parseResult(response.result) : response.result as T
}

let cakeOrderLinesCapability: Promise<boolean> | null = null

export const CHOCOLATE_ORDER_LINES_UNAVAILABLE_ERROR = 'CHOCOLATE_ORDER_LINES_UNAVAILABLE'
export async function supportsChocolateOrderLines(): Promise<boolean> {
  if (marketConfig.market !== 'AU' || !shouldUseReservationApi('all')) return false
  try {
    const capabilities = await executeReservationApi('health', undefined, parseReservationApiCapabilities)
    return capabilities.chocolateOrderLines === 1
  } catch {
    return false
  }
}

export async function requireChocolateOrderSupport(productIds: readonly string[]) {
  if (productIds.some(isChocolateProductId) && !await supportsChocolateOrderLines()) {
    throw new Error(CHOCOLATE_ORDER_LINES_UNAVAILABLE_ERROR)
  }
}

export function supportsCakeOrderLines(): Promise<boolean> {
  if (!shouldUseReservationApi('all')) return Promise.resolve(false)
  if (cakeOrderLinesCapability) return cakeOrderLinesCapability

  const capability = executeReservationApi('health', undefined, parseReservationApiCapabilities)
    .then(() => true)
    .catch(() => {
      // A transient or malformed health result must not permanently disable
      // multi-line orders for the rest of this browser module's lifetime.
      // Preserve a newer in-flight/successful check if one ever replaces this
      // promise before the failure handler settles.
      if (cakeOrderLinesCapability === capability) cakeOrderLinesCapability = null
      return false
    })
  cakeOrderLinesCapability = capability
  return capability
}

export async function loginReadOnlyCalendar(pin: string) {
  if (!isAppwriteConfigured) throw new Error('CALENDAR_UNAVAILABLE')
  return executeReservationApi<{ token: string; expiresInDays: number }>('calendar-login', { pin })
}

export async function getReadOnlyCalendarEvents(token: string, month: string) {
  if (!isAppwriteConfigured) throw new Error('CALENDAR_UNAVAILABLE')
  const result = await executeReservationApi<ReadOnlyCalendarResult>('calendar-events', { token, month })
  const reviewCount = result?.reviewCount ?? 0
  if (result?.month !== month || !Array.isArray(result.events) || !Number.isSafeInteger(reviewCount) || reviewCount < 0) {
    throw new Error('RESERVATION_API_INVALID_RESPONSE')
  }
  return { month, events: result.events, reviewCount }
}

export async function getCalendarProductionDetail(token: string, eventId: string) {
  if (!isAppwriteConfigured) throw new Error('CALENDAR_UNAVAILABLE')
  const result = await executeReservationApi('calendar-production-detail', { token, eventId }, parseCalendarProductionDetail)
  if (result.id !== eventId) throw new Error('RESERVATION_API_INVALID_RESPONSE')
  return result
}

async function listAllDocuments(databaseId: string, collectionId: string, queries: string[]) {
  const documents: Models.Document[] = []
  let cursor = ''

  for (let page = 0; page < 50; page += 1) {
    const result = await databases.listDocuments({
      databaseId,
      collectionId,
      queries: [...queries, Query.limit(100), ...(cursor ? [Query.cursorAfter(cursor)] : [])],
      total: false,
    })
    documents.push(...result.documents)
    if (result.documents.length < 100) return documents
    cursor = result.documents.at(-1)?.$id || ''
    if (!cursor) return documents
  }

  throw new Error('APPWRITE_RESULT_LIMIT_EXCEEDED')
}


function normalizeCustomerEmail(value: unknown): string {
  if (typeof value !== 'string') throw new Error('INVALID_EMAIL')
  const customerEmail = value.trim().toLowerCase()
  if (customerEmail.length === 0 || customerEmail.length > 120 || !CUSTOMER_EMAIL_PATTERN.test(customerEmail)) {
    throw new Error('INVALID_EMAIL')
  }
  return customerEmail
}












function matchesReservationPhone(storedPhone: string, suppliedPhone: string) {
  const suppliedDigits = normalizePhone(suppliedPhone)
  const storedDigits = normalizePhone(storedPhone)
  return isValidPhone(suppliedDigits) && storedDigits === suppliedDigits
}

function normalizeQuantity(quantity?: number, productId?: ProductId) {
  const value = Number(quantity || 1)
  if (productId === 'smore-stick') {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('INVALID_RESERVATION_RESPONSE')
    return value
  }
  if (!Number.isFinite(value)) return 1
  return Math.min(MAX_RESERVATION_QUANTITY, Math.max(1, Math.floor(value)))
}

function buildPromoRequestNote(requestNote: string, productId: ProductId, originalTotal: number, discountedTotal: number, code?: string) {
  const trimmedNote = requestNote.trim()
  const appliedPromoCode = getValidPromoCode(productId, code)
  if (!appliedPromoCode) return trimmedNote
  const promoLine = `[Promo ${appliedPromoCode}] 10% discount applied: ${originalTotal.toFixed(2)} -> ${discountedTotal.toFixed(2)}`
  return [promoLine, trimmedNote].filter(Boolean).join('\n')
}

function normalizeSettings(settings?: Partial<StoreSettings> | null): StoreSettings {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
  }

  if (MARKET === 'AU') {
    merged.dailyLimitText = normalizeAuDailyLimitText(merged.dailyLimitText)
    if (merged.bankName === 'Payment details TBC') merged.bankName = DEFAULT_SETTINGS.bankName
    if (merged.bankAccount === 'Confirm with Jenny') merged.bankAccount = DEFAULT_SETTINGS.bankAccount
    if (merged.accountHolder === 'Verygood Chocolate' || merged.accountHolder === 'verygood') {
      merged.accountHolder = DEFAULT_SETTINGS.accountHolder
    }
    if (
      merged.pickupNotice === 'For pick-up outside listed hours, leave a note and we will confirm what is possible.' ||
      /Melrose Park/i.test(merged.pickupNotice)
    ) {
      merged.pickupNotice = DEFAULT_SETTINGS.pickupNotice
    }
    if (/Melrose Park/i.test(merged.storeAddress) || ['Sydney pick-up address TBC', 'Sydney pickup address TBC'].includes(merged.storeAddress)) {
      merged.storeAddress = DEFAULT_SETTINGS.storeAddress
    }
    if (merged.storePhone === '+61 phone number TBC' || merged.storePhone === '+61 mobile number TBC') {
      merged.storePhone = DEFAULT_SETTINGS.storePhone
    }
    if (merged.weekdayClose === '17:00') merged.weekdayClose = DEFAULT_SETTINGS.weekdayClose
    if (merged.weekendClose === '16:00') merged.weekendClose = DEFAULT_SETTINGS.weekendClose
  }

  return merged
}





function readLocalReservations(): Reservation[] {
  const reservations = JSON.parse(localStorage.getItem(LOCAL_RESERVATIONS_KEY) || '[]') as Reservation[]
  return reservations.map(normalizeReservation)
}

function writeLocalReservations(reservations: Reservation[]) {
  localStorage.setItem(LOCAL_RESERVATIONS_KEY, JSON.stringify(reservations))
}

function isAllowedAdminEmail(email?: string) {
  if (!email) return false
  return appwriteConfig.adminEmails.includes(email.trim().toLowerCase())
}

function applyLocalFilters(reservations: Reservation[], filters?: ReservationFilters) {
  if (!filters) return reservations
  const search = filters.search.trim().toLowerCase()

  return reservations.filter((reservation) => {
    if (filters.pickupDate && reservation.pickupDate !== filters.pickupDate) return false
    if (filters.status && reservation.status !== filters.status) return false
    if (filters.paymentStatus && reservation.paymentStatus !== filters.paymentStatus) return false
    if (filters.cacaoPercent && reservation.cacaoPercent !== filters.cacaoPercent) return false
    if (!search) return true
    return (
      reservation.customerName.toLowerCase().includes(search) ||
      reservation.customerPhone.includes(search) ||
      (reservation.customerEmail || '').toLowerCase().includes(search) ||
      reservation.reservationNumber.toLowerCase().includes(search)
    )
  })
}

function toClassReservation(document: AppwriteClassReservationDocument): ClassReservation {
  const extensionMinutes = document.extensionMinutes === 30 ? 30 : 0
  const coursePlan = document.coursePlan || 'basic'
  const hasProgramFields = document.coursePlan !== undefined
  const totalPriceCents = document.totalPriceCents ?? Math.round(Number(document.totalPrice || 0) * 100)
  return {
    id: document.$id,
    reservationNumber: document.reservationNumber,
    classType: document.classType || CLASS_TYPE_ID,
    classDate: document.classDate,
    classTime: document.classTime,
    coursePlan,
    extensionMinutes,
    durationMinutes: Number(document.durationMinutes || (hasProgramFields ? (coursePlan === 'advanced' ? 120 : 90) + extensionMinutes : 120)),
    advancedClassDate: document.advancedClassDate || undefined,
    advancedClassTime: document.advancedClassTime || undefined,
    advancedExtensionMinutes: document.advancedExtensionMinutes === 30 ? 30 : 0,
    advancedDurationMinutes: document.advancedClassDate ? Number(document.advancedDurationMinutes || 120) : undefined,
    bookingType: document.bookingType,
    parentName: document.parentName,
    parentPhone: document.parentPhone,
    parentEmail: document.parentEmail,
    childName: document.childName,
    childAge: Number(document.childAge || 0),
    schoolYear: document.schoolYear || '',
    secondChildName: document.secondChildName || '',
    secondChildAge: document.secondChildAge === null || document.secondChildAge === undefined ? null : Number(document.secondChildAge),
    secondChildSchoolYear: document.secondChildSchoolYear || '',
    allergyNote: document.allergyNote || '',
    emergencyContact: document.emergencyContact || '',
    pickupPerson: document.pickupPerson || '',
    parentConsent: Boolean(document.parentConsent),
    cancellationAgreement: Boolean(document.cancellationAgreement),
    photoConsent: Boolean(document.photoConsent),
    status: document.status,
    paymentStatus: document.paymentStatus,
    totalPrice: totalPriceCents / 100,
    totalPriceCents,
    subtotalCents: document.subtotalCents ?? totalPriceCents,
    discountPercent: Number(document.discountPercent || 0),
    discountCents: Number(document.discountCents || 0),
    depositAmount: Number(document.depositAmount || 0),
    adminMemo: document.adminMemo || '',
    createdAt: document.createdAt || document.$createdAt || '',
    updatedAt: document.updatedAt || document.$updatedAt || '',
  }
}

function readLocalClassReservations(): ClassReservation[] {
  const rows = JSON.parse(localStorage.getItem(LOCAL_CLASS_RESERVATIONS_KEY) || '[]') as ClassReservation[]
  return rows.map((row) => toClassReservation({ ...row, $id: row.id } as AppwriteClassReservationDocument))
}

function writeLocalClassReservations(reservations: ClassReservation[]) {
  localStorage.setItem(LOCAL_CLASS_RESERVATIONS_KEY, JSON.stringify(reservations))
}

function classReservationSlots(reservation: Pick<ClassReservation,
  'classDate' | 'classTime' | 'durationMinutes' | 'coursePlan' | 'advancedClassDate' | 'advancedClassTime' | 'advancedDurationMinutes'
>): Exclude<ClassBookedSlot, string>[] {
  return [
    { classDate: reservation.classDate, classTime: reservation.classTime, durationMinutes: reservation.durationMinutes },
    ...(reservation.coursePlan === 'basic-advanced-package' && reservation.advancedClassDate && reservation.advancedClassTime
      ? [{
          classDate: reservation.advancedClassDate,
          classTime: reservation.advancedClassTime,
          durationMinutes: reservation.advancedDurationMinutes,
        }]
      : []),
  ]
}

function readLocalClassBookedSlots(): ClassBookedSlot[] {
  const storedSlots = JSON.parse(localStorage.getItem(LOCAL_CLASS_BOOKED_DATES_KEY) || '[]') as Array<ClassBookedSlot | { classDate?: string; classTime?: string; durationMinutes?: number }>
  const normalizedStoredSlots = storedSlots
    .map((slot) => (typeof slot === 'string' ? slot : slot.classDate ? {
      classDate: slot.classDate,
      classTime: slot.classTime || '',
      durationMinutes: slot.durationMinutes,
    } : null))
    .filter(Boolean) as ClassBookedSlot[]
  const activeReservationSlots = readLocalClassReservations()
    .filter((reservation) => reservation.status !== 'Cancelled')
    .flatMap(classReservationSlots)
  const uniqueSlots = new Map<string, ClassBookedSlot>()
  for (const slot of [...normalizedStoredSlots, ...activeReservationSlots]) {
    const key = typeof slot === 'string' ? slot : `${slot.classDate} ${slot.classTime}`
    uniqueSlots.set(key, slot)
  }
  return Array.from(uniqueSlots.values()).sort((a, b) => {
    const aKey = typeof a === 'string' ? a : `${a.classDate} ${a.classTime}`
    const bKey = typeof b === 'string' ? b : `${b.classDate} ${b.classTime}`
    return aKey.localeCompare(bKey)
  })
}

function writeLocalClassBookedSlots(classSlots: ClassBookedSlot[]) {
  const uniqueSlots = new Map<string, ClassBookedSlot>()
  for (const slot of classSlots) {
    const key = typeof slot === 'string' ? slot : `${slot.classDate} ${slot.classTime}`
    uniqueSlots.set(key, slot)
  }
  localStorage.setItem(LOCAL_CLASS_BOOKED_DATES_KEY, JSON.stringify(Array.from(uniqueSlots.values())))
}

function readLocalCakePickupOpenings(): CakePickupOpening[] {
  const serializedOpenings = localStorage.getItem(LOCAL_CAKE_PICKUP_OPENINGS_KEY) || '[]'
  let storedOpenings: unknown
  try {
    storedOpenings = JSON.parse(serializedOpenings)
  } catch {
    return []
  }
  if (!Array.isArray(storedOpenings)) return []

  return storedOpenings
    .map((opening): CakePickupOpening | null => {
      if (!opening || typeof opening !== 'object') return null
      const row = opening as Record<string, unknown>
      if (typeof row.pickupDate !== 'string' || typeof row.pickupTime !== 'string') return null
      return { pickupDate: row.pickupDate, pickupTime: row.pickupTime }
    })
    .filter((opening): opening is CakePickupOpening => opening !== null)
}

function isDuplicateAppwriteError(error: unknown) {
  return error instanceof AppwriteException && (error.code === 409 || /unique|duplicate|already exists/i.test(error.message))
}

function isMissingCakePickupOpeningsCollectionError(error: unknown) {
  return error instanceof AppwriteException && error.code === 404 && error.type === 'collection_not_found'
}

async function createClassBookedSlot(classDate: string, classTime: string, durationMinutes = 120) {
  if (!isAppwriteConfigured) {
    const bookedSlots = readLocalClassBookedSlots()
    const alreadyBooked = bookedSlots.some((slot) => {
      if (typeof slot === 'string') return slot === classDate
      return slot.classDate === classDate && slot.classTime === classTime
    })
    if (alreadyBooked) throw new Error('CLASS_SESSION_UNAVAILABLE')
    writeLocalClassBookedSlots([...bookedSlots, { classDate, classTime, durationMinutes }])
    return
  }

  try {
    await databases.createDocument(
      appwriteConfig.classReservationsDatabaseId,
      appwriteConfig.classBookedDatesCollectionId,
      ID.unique(),
      { classDate, classTime, durationMinutes, createdAt: new Date().toISOString() },
    )
  } catch (error) {
    if (isDuplicateAppwriteError(error)) throw new Error('CLASS_SESSION_UNAVAILABLE', { cause: error })
    throw error
  }
}

async function findClassBookedSlotDocument(classDate: string, classTime: string) {
  const result = await databases.listDocuments(
    appwriteConfig.classReservationsDatabaseId,
    appwriteConfig.classBookedDatesCollectionId,
    [Query.equal('classDate', classDate), Query.equal('classTime', classTime), Query.limit(1)],
  )
  return result.documents[0] as unknown as AppwriteClassBookedSlotDocument | undefined
}

async function deleteClassBookedSlot(classDate: string, classTime: string) {
  if (!isAppwriteConfigured) {
    writeLocalClassBookedSlots(readLocalClassBookedSlots().filter((slot) => {
      if (typeof slot === 'string') return slot !== classDate
      return !(slot.classDate === classDate && slot.classTime === classTime)
    }))
    return
  }

  const document = await findClassBookedSlotDocument(classDate, classTime)
  if (!document) return
  await databases.deleteDocument(
    appwriteConfig.classReservationsDatabaseId,
    appwriteConfig.classBookedDatesCollectionId,
    document.$id,
  )
}

export async function getSettings(options?: { requireResponse?: boolean }): Promise<StoreSettings> {
  if (!isAppwriteConfigured) {
    return normalizeSettings(JSON.parse(localStorage.getItem(LOCAL_SETTINGS_KEY) || '{}') as Partial<StoreSettings>)
  }

  try {
    const result = await databases.listDocuments(appwriteConfig.databaseId, appwriteConfig.settingsCollectionId, [
      Query.limit(1),
    ])
    return normalizeSettings(result.documents[0] as unknown as Partial<StoreSettings>)
  } catch (error) {
    if (options?.requireResponse) throw error
    return normalizeSettings()
  }
}

export async function createCakeOrder(input: CakeOrderRequest, options?: CustomerOrderTransport): Promise<CakeOrderReservation> {
  await requireChocolateOrderSupport(input.orderLines.map((line) => line.productId))
  if (!await supportsCakeOrderLines()) throw new Error(CAKE_ORDER_LINES_UNAVAILABLE_ERROR)
  if (!isCakePickupServiceTime(input.pickupDate, input.pickupTime)) {
    throw new Error(PICKUP_TIME_UNAVAILABLE_ERROR)
  }
  if (!isPickupTimeAllowed(input.pickupDate, input.pickupTime)) {
    throw new Error(PICKUP_TIME_TOO_SOON_ERROR)
  }
  if (options?.customerAccount === 'link') return executeReservationApi<CakeOrderReservation>('create-cake', buildCakeOrderRequest(input), parseCakeOrderResult, options)
  return executeReservationApi<CakeOrderReservation>('create-cake', buildCakeOrderRequest(input), parseCakeOrderResult)
}

export async function createReservation(input: ReservationInput, options?: CustomerOrderTransport): Promise<Reservation> {
  await requireChocolateOrderSupport([input.productId])
  const customerEmail = normalizeCustomerEmail(input.customerEmail)
  if (!isCakePickupServiceTime(input.pickupDate, input.pickupTime)) {
    throw new Error(PICKUP_TIME_UNAVAILABLE_ERROR)
  }
  if (!isPickupTimeAllowed(input.pickupDate, input.pickupTime)) {
    throw new Error(PICKUP_TIME_TOO_SOON_ERROR)
  }

  if (shouldUseReservationApi('all')) {
    const reservation = await executeReservationApi<Reservation>('create-cake', buildCakeReservationRequest(input), parseCakeReservationResult, options)
    return normalizeReservation(reservation)
  }

  if (options?.customerAccount === 'link') throw new Error('CUSTOMER_ACCOUNT_DISABLED')
  if (normalizeReviewCouponCode(input.promoCode)) throw new Error('PROMO_CODE_SERVER_REQUIRED')

  const now = new Date().toISOString()
  const reservationNumber = generateReservationNumber()
  const product = getProductById(input.productId || DEFAULT_PRODUCT_ID)
  if (isAppwriteConfigured && isBrownieCheesecakeProduct(product.id)) throw new Error('BROWNIE_CREAM_SERVER_REQUIRED')
  const brownieCreamOption = normalizeBrownieCreamOption(product.id, input.brownieCreamOption)
  const cacaoPercent = product.usesCacaoOptions ? input.cacaoPercent : '기본'
  const cakeSize = normalizeCakeSize(product.id, input.cakeSize)
  const poundAddon = normalizePoundAddon(product.id, input.poundAddon)
  const chocolateType = normalizeReservationChocolateType(product.id, input.chocolateType, poundAddon)
  const chocolateIcingCount = normalizeChocolateIcingCount(product.id, input.chocolateIcingCount)
  const cupcakeFinishCounts = normalizeCupcakeFinishCounts(product.id, 0, 0)
  const cupcakeFinish = normalizeCupcakeFinish(product.id, input.cupcakeFinish || DEFAULT_CUPCAKE_FINISH)
  const vanillaCakeSheet = normalizeVanillaCakeSheet(product.id, input.vanillaCakeSheet)
  const vanillaCakeFlavor = normalizeVanillaCakeFlavor(product.id, input.vanillaCakeFlavor)
  const vanillaCakePointColor = normalizeVanillaCakePointColor(product.id, input.vanillaCakePointColor)
  const quantity = normalizeQuantity(input.quantity)
  const originalTotalPrice = getReservationPrice(
    product.id,
    { cacaoPercent, cakeSize, chocolateType, poundAddon, cupcakeFinish, chocolateIcingCount, brownieCreamOption, ...cupcakeFinishCounts },
    quantity,
  )
  const totalPrice = applyPromoDiscount(originalTotalPrice, product.id, input.promoCode)
  const totalPriceCents = toCurrencyCents(totalPrice)
  const subtotalCents = toCurrencyCents(originalTotalPrice)
  const discountCents = Math.max(0, subtotalCents - totalPriceCents)
  const appliedStaticPromo = getValidPromoCode(product.id, input.promoCode)
  const data = {
    reservationNumber,
    customerName: input.customerName.trim(),
    customerPhone: input.customerPhone.trim(),
    customerEmail,
    productId: product.id,
    cakeSize,
    chocolateType,
    poundAddon,
    cupcakeFinish,
    ...(product.id === 'brownie-cheesecake' ? { brownieCreamOption } : {}),
    chocolateIcingCount,
    ...cupcakeFinishCounts,
    vanillaCakeSheet,
    vanillaCakeFlavor,
    vanillaCakePointColor,
    quantity,
    pickupDate: input.pickupDate,
    pickupTime: input.pickupTime,
    cacaoPercent,
    requestNote: buildPromoRequestNote(input.requestNote, product.id, originalTotalPrice, totalPrice, input.promoCode),
    status: '예약신청' as ReservationStatus,
    paymentStatus: '입금대기' as PaymentStatus,
    totalPrice,
    totalPriceCents,
    subtotalCents,
    discountPercent: discountCents > 0 ? 10 : 0,
    discountCents,
    ...(appliedStaticPromo ? { appliedPromoCodeLast4: appliedStaticPromo.slice(-4).toUpperCase() } : {}),
    adminMemo: '',
    createdAt: now,
    updatedAt: now,
  }

  if (!isAppwriteConfigured) {
    const reservation: Reservation = {
      id: crypto.randomUUID(),
      ...data,
      promotionKind: discountCents > 0 ? 'static' : 'none',
    }
    writeLocalReservations([reservation, ...readLocalReservations()])
    return reservation
  }

  const document = await databases.createDocument(
    appwriteConfig.databaseId,
    appwriteConfig.reservationsCollectionId,
    ID.unique(),
    {
      ...data,
      // Keep the legacy Appwrite integer field for older admin/export code,
      // while totalPriceCents stores the exact AUD cent amount.
      totalPrice: Math.round(totalPrice),
      totalPriceCents,
    },
  )
  const reservation = toReservation(document as unknown as AppwriteReservationDocument)
  return { ...reservation, promotionKind: discountCents > 0 ? 'static' : 'none' }
}

type ReportReviewCount = (count: number) => void

// Isolate rows only on admin list reads. Lookups and updates must still reject invalid stored data.
function readAdminRows<T, R>(documents: T[], read: (document: T) => R, report?: ReportReviewCount): R[] {
  const rows: R[] = []
  for (const document of documents) {
    try {
      rows.push(read(document))
    } catch {
      // A failed row contributes only to the review count below.
    }
  }
  report?.(documents.length - rows.length)
  return rows
}

function checkCakeRow(row: Reservation) {
  if (!row.id || !isAppointment(row.pickupDate, row.pickupTime) || (row.status && !RESERVATION_STATUSES.includes(row.status))
    || [row.customerName, row.customerPhone, row.reservationNumber, row.createdAt].some(field => typeof field !== 'string')) {
    throw new Error('INVALID_STORED_ORDER')
  }
  return row
}

export function toReservationList(documents: AppwriteReservationDocument[], report?: ReportReviewCount): Reservation[] {
  return readAdminRows(documents, document => checkCakeRow(adminReservation(document)), report)
}

export async function listReservations(filters?: ReservationFilters, report?: ReportReviewCount): Promise<Reservation[]> {
  if (!isAppwriteConfigured) {
    const documents = JSON.parse(localStorage.getItem(LOCAL_RESERVATIONS_KEY) || '[]') as Reservation[]
    const rows = readAdminRows(documents, row => checkCakeRow(normalizeReservation(row)), report)
    return applyLocalFilters(rows, filters).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  const queries = [Query.orderAsc('$id')]
  if (filters?.pickupDate) queries.push(Query.equal('pickupDate', filters.pickupDate))
  if (filters?.status) queries.push(Query.equal('status', filters.status))
  if (filters?.paymentStatus) queries.push(Query.equal('paymentStatus', filters.paymentStatus))
  if (filters?.cacaoPercent) queries.push(Query.equal('cacaoPercent', filters.cacaoPercent as CacaoPercent))

  const documents = await listAllDocuments(
    appwriteConfig.databaseId,
    appwriteConfig.reservationsCollectionId,
    queries,
  )
  return applyLocalFilters(toReservationList(documents as unknown as AppwriteReservationDocument[], report), {
    pickupDate: '',
    status: '',
    paymentStatus: '',
    cacaoPercent: '',
    search: filters?.search || '',
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function getReservationByNumber(reservationNumber: string, phone: string): Promise<PublicReservation | null> {
  if (shouldUseReservationApi('lookup')) {
    const reservation = await executeReservationApi<PublicReservation | null>('lookup-cake', {
      reservationNumber,
      phone,
    })
    if (!reservation) return null
    // Only this verified lookup can supply booking-specific directions. Keep
    // them separate from public defaults and the strict stored order reader.
    const { pickupAddress, pickupMapUrl, ...receipt } = reservation
    const parsed = parseCardProjection(receipt, row => toPublicReservation(row as PublicReservation))
    return MARKET === 'AU' ? { ...parsed, ...readPickupDirections({ pickupAddress, pickupMapUrl }) } : parsed
  }

  if (!isAppwriteConfigured) {
    const reservation = readLocalReservations().find((item) => {
      return item.reservationNumber === reservationNumber && matchesReservationPhone(item.customerPhone, phone)
    })
    return reservation ? toPublicReservation(reservation) : null
  }

  const result = await databases.listDocuments(appwriteConfig.databaseId, appwriteConfig.reservationsCollectionId, [
    Query.equal('reservationNumber', reservationNumber),
    Query.limit(1),
  ])
  const reservation = result.documents[0]
    ? toReservation(result.documents[0] as unknown as AppwriteReservationDocument)
    : null
  if (!reservation) return null
  return matchesReservationPhone(reservation.customerPhone, phone) ? toPublicReservation(reservation) : null
}

type ReservationUpdate = Partial<Pick<Reservation,
  | 'status'
  | 'paymentStatus'
  | 'adminMemo'
  | 'productId'
  | 'cakeSize'
  | 'chocolateType'
  | 'poundAddon'
  | 'cupcakeFinish'
  | 'chocolateIcingCount'
  | 'vanillaCreamCount'
  | 'partyDecorationCount'
  | 'quantity'
  | 'pickupDate'
  | 'pickupTime'
  | 'cacaoPercent'
  | 'totalPrice'
  | 'totalPriceCents'
>>

const RESERVATION_UPDATE_KEYS = new Set<string>([
  'status', 'paymentStatus', 'adminMemo', 'productId', 'cakeSize', 'chocolateType', 'poundAddon', 'cupcakeFinish',
  'chocolateIcingCount', 'vanillaCreamCount', 'partyDecorationCount', 'quantity', 'pickupDate',
  'pickupTime', 'cacaoPercent', 'totalPrice', 'totalPriceCents',
])

function snapshotReservationUpdate(updates: ReservationUpdate): ReservationUpdate {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw new Error('INVALID_RESERVATION_UPDATE')
  }
  const snapshot: Record<string, unknown> = {}
  for (const key of Reflect.ownKeys(updates)) {
    if (typeof key !== 'string' || !RESERVATION_UPDATE_KEYS.has(key)) {
      throw new Error('INVALID_RESERVATION_UPDATE')
    }
    const descriptor = Reflect.getOwnPropertyDescriptor(updates, key)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new Error('INVALID_RESERVATION_UPDATE')
    }
    snapshot[key] = descriptor.value
  }
  return snapshot as ReservationUpdate
}

export async function updateReservation(
  id: string,
  updates: ReservationUpdate,
  approval?: ManualPickupApproval,
): Promise<Reservation> {
  const updateSnapshot = snapshotReservationUpdate(updates)
  const approvalSnapshot = approval && { ...approval }
  const nextUpdates = { ...updateSnapshot, updatedAt: new Date().toISOString() }

  if (!isAppwriteConfigured) {
    const reservations = readLocalReservations()
    const index = reservations.findIndex((reservation) => reservation.id === id)
    if (index < 0) throw new Error('예약을 찾을 수 없습니다.')
    assertCardOperation(reservations[index], updateSnapshot)
    assertReservationRepricingAllowed(reservations[index], updateSnapshot)
    assertAdminPickupAllowed(reservations[index], updateSnapshot, approvalSnapshot)
    reservations[index] = { ...reservations[index], ...nextUpdates }
    writeLocalReservations(reservations)
    return reservations[index]
  }

  const currentDocument = await databases.getDocument(
    appwriteConfig.databaseId,
    appwriteConfig.reservationsCollectionId,
    id,
  )
  const current = adminReservation(currentDocument as unknown as AppwriteReservationDocument)
  if (current.checkoutMethod === 'stripe') {
    assertCardOperation(current, updateSnapshot)
    await executeReservationApi('admin-checkout-update', { requestId: id, changes: updateSnapshot }, value => {
      if ((value as { updated?: unknown })?.updated !== true) throw Error('INVALID_RESERVATION_UPDATE')
    })
    const saved = await databases.getDocument(appwriteConfig.databaseId, appwriteConfig.reservationsCollectionId, id)
    return adminReservation(saved as unknown as AppwriteReservationDocument)
  }
  assertReservationRepricingAllowed(current, updateSnapshot)
  assertAdminPickupAllowed(current, updateSnapshot, approvalSnapshot)

  const document = await databases.updateDocument(
    appwriteConfig.databaseId,
    appwriteConfig.reservationsCollectionId,
    id,
    nextUpdates,
  )
  return toReservation(document as unknown as AppwriteReservationDocument)
}

export async function listCakePickupOpenings(pickupDate?: string): Promise<CakePickupOpening[]> {
  if (!isAppwriteConfigured) {
    const openings = readLocalCakePickupOpenings()
    return pickupDate === undefined ? openings : openings.filter((opening) => opening.pickupDate === pickupDate)
  }

  try {
    const queries = pickupDate === undefined
      ? [Query.greaterThanEqual('pickupDate', todayInputValue()), Query.orderAsc('pickupDate')]
      : [Query.equal('pickupDate', pickupDate)]
    const documents = await listAllDocuments(
      appwriteConfig.databaseId,
      appwriteConfig.cakePickupOpeningsCollectionId,
      queries,
    )
    return documents
      .map((doc) => {
        const opening = doc as unknown as AppwriteCakePickupOpeningDocument
        if (typeof opening.pickupDate !== 'string' || typeof opening.pickupTime !== 'string') return null
        return { pickupDate: opening.pickupDate, pickupTime: opening.pickupTime }
      })
      .filter((opening): opening is CakePickupOpening => opening !== null)
  } catch (error) {
    if (isMissingCakePickupOpeningsCollectionError(error)) return []
    throw error
  }
}

export async function listClassBookedSlots(classDate?: string): Promise<ClassBookedSlot[]> {
  if (!isAppwriteConfigured) {
    const bookedSlots = readLocalClassBookedSlots()
    if (classDate === undefined) return bookedSlots
    return bookedSlots.filter((slot) => (typeof slot === 'string' ? slot === classDate : slot.classDate === classDate))
  }

  const queries = classDate === undefined
    ? [Query.greaterThanEqual('classDate', todayInputValue()), Query.orderAsc('classDate')]
    : [Query.equal('classDate', classDate)]

  const documents = await listAllDocuments(
    appwriteConfig.classReservationsDatabaseId,
    appwriteConfig.classBookedDatesCollectionId,
    queries,
  )
  return documents
    .map((doc) => {
      const slot = doc as unknown as AppwriteClassBookedSlotDocument
      if (!slot.classDate) return null
      return { classDate: slot.classDate, classTime: slot.classTime || '', durationMinutes: slot.durationMinutes }
    })
    .filter(Boolean) as ClassBookedSlot[]
}

export async function createClassReservation(input: ClassReservationInput): Promise<ClassReservation> {
  // Configured deployments must always use the authoritative Function for kids classes.
  // The direct/local path below exists only for an unconfigured local preview.
  if (isAppwriteConfigured) {
    return executeReservationApi<ClassReservation>('create-class', input)
  }

  const now = new Date().toISOString()
  const coursePlan = input.coursePlan || 'basic'
  const extensionMinutes: ClassReservation['extensionMinutes'] = input.extensionMinutes === 30 ? 30 : 0
  const advancedExtensionMinutes: ClassReservation['advancedExtensionMinutes'] = input.advancedExtensionMinutes === 30 ? 30 : 0
  const pricing = calculateClassPricing({ coursePlan, bookingType: input.bookingType, extensionMinutes, advancedExtensionMinutes })
  const data = {
    reservationNumber: generateClassReservationNumber(),
    classType: input.classType,
    classDate: input.classDate,
    classTime: input.classTime,
    coursePlan,
    extensionMinutes,
    durationMinutes: getClassDurationMinutes(coursePlan === 'advanced' ? 'advanced' : 'basic', extensionMinutes),
    ...(coursePlan === 'basic-advanced-package' ? {
      advancedClassDate: input.advancedClassDate,
      advancedClassTime: input.advancedClassTime,
      advancedExtensionMinutes,
      advancedDurationMinutes: getClassDurationMinutes('advanced', advancedExtensionMinutes),
    } : {}),
    bookingType: input.bookingType,
    parentName: input.parentName.trim(),
    parentPhone: input.parentPhone.trim(),
    parentEmail: input.parentEmail.trim(),
    childName: input.childName.trim(),
    childAge: Number(input.childAge || 0),
    schoolYear: input.schoolYear.trim(),
    secondChildName: input.bookingType === '2-friends' ? input.secondChildName.trim() : '',
    secondChildAge: input.bookingType === '2-friends' && input.secondChildAge ? Number(input.secondChildAge) : null,
    secondChildSchoolYear: input.bookingType === '2-friends' ? input.secondChildSchoolYear.trim() : '',
    allergyNote: input.allergyNote.trim(),
    emergencyContact: input.emergencyContact.trim(),
    pickupPerson: input.pickupPerson.trim(),
    parentConsent: input.parentConsent,
    cancellationAgreement: input.cancellationAgreement,
    photoConsent: input.photoConsent,
    status: 'Requested' as ClassReservationStatus,
    paymentStatus: 'Payment pending' as ClassPaymentStatus,
    totalPrice: pricing.totalPriceCents / 100,
    ...pricing,
    depositAmount: 0,
    adminMemo: '',
    createdAt: now,
    updatedAt: now,
  }

  const previousSlots = readLocalClassBookedSlots()
  try {
    for (const slot of classReservationSlots(data)) {
      await createClassBookedSlot(slot.classDate, slot.classTime, slot.durationMinutes)
    }
    const reservation: ClassReservation = { id: crypto.randomUUID(), ...data }
    writeLocalClassReservations([reservation, ...readLocalClassReservations()])
    return reservation
  } catch (error) {
    writeLocalClassBookedSlots(previousSlots)
    throw error
  }
}

function readAdminClassRow(document: AppwriteClassReservationDocument) {
  const row = toClassReservation(document)
  const hasAdvanced = row.coursePlan === 'basic-advanced-package' || row.advancedClassDate || row.advancedClassTime
  if (!row.id || !isAppointment(row.classDate, row.classTime)
    || (row.status && !CLASS_STATUS_OPTIONS.includes(row.status))
    || (row.coursePlan && !['basic', 'advanced', 'basic-advanced-package'].includes(row.coursePlan))
    || (hasAdvanced && !isAppointment(row.advancedClassDate || '', row.advancedClassTime || ''))
    || [row.parentName, row.parentPhone, row.childName, row.reservationNumber, row.createdAt].some(field => typeof field !== 'string')) {
    throw new Error('INVALID_STORED_CLASS')
  }
  return row
}

export async function listClassReservations(filters?: ClassReservationFilters, report?: ReportReviewCount): Promise<ClassReservation[]> {
  if (!isAppwriteConfigured) {
    const documents = JSON.parse(localStorage.getItem(LOCAL_CLASS_RESERVATIONS_KEY) || '[]') as ClassReservation[]
    const rows = readAdminRows(documents, row => readAdminClassRow({ ...row, $id: row.id }), report)
    return filterClassReservationsForAdmin(rows, filters).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  const baseQueries = [Query.orderAsc('$id')]
  if (filters?.status) baseQueries.push(Query.equal('status', filters.status))
  if (filters?.paymentStatus) baseQueries.push(Query.equal('paymentStatus', filters.paymentStatus))

  const documentGroups = filters?.classDate
    ? await Promise.all([
      listAllDocuments(
        appwriteConfig.classReservationsDatabaseId,
        appwriteConfig.classReservationsCollectionId,
        [...baseQueries, Query.equal('classDate', filters.classDate)],
      ),
      listAllDocuments(
        appwriteConfig.classReservationsDatabaseId,
        appwriteConfig.classReservationsCollectionId,
        [...baseQueries, Query.equal('advancedClassDate', filters.classDate)],
      ),
    ])
    : [await listAllDocuments(
      appwriteConfig.classReservationsDatabaseId,
      appwriteConfig.classReservationsCollectionId,
      baseQueries,
    )]
  // Deduplicate a package's two sessions, but count each unreadable row without an ID.
  const documents = Array.from(new Map(
    documentGroups.flat().map((document, index) => [(document && document.$id) || index, document]),
  ).values())
  return filterClassReservationsForAdmin(
    readAdminRows(documents as unknown as AppwriteClassReservationDocument[], readAdminClassRow, report),
    filters,
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function updateClassReservation(
  id: string,
  updates: Partial<Pick<ClassReservation, 'status' | 'paymentStatus' | 'adminMemo'>>,
): Promise<ClassReservation> {
  const nextUpdates = { ...updates, updatedAt: new Date().toISOString() }

  if (!isAppwriteConfigured) {
    const reservations = readLocalClassReservations()
    const index = reservations.findIndex((reservation) => reservation.id === id)
    if (index < 0) throw new Error('클래스 예약을 찾을 수 없습니다.')
    const previous = reservations[index]
    const nextStatus = updates.status ?? previous.status
    if (previous.status === 'Cancelled' && nextStatus !== 'Cancelled') {
      const previousSlots = readLocalClassBookedSlots()
      try {
        for (const slot of classReservationSlots(previous)) {
          await createClassBookedSlot(slot.classDate, slot.classTime, slot.durationMinutes)
        }
      } catch (error) {
        writeLocalClassBookedSlots(previousSlots)
        throw error
      }
    }
    reservations[index] = { ...reservations[index], ...nextUpdates }
    writeLocalClassReservations(reservations)
    if (previous.status !== 'Cancelled' && nextStatus === 'Cancelled') {
      for (const slot of classReservationSlots(previous)) await deleteClassBookedSlot(slot.classDate, slot.classTime)
    }
    return reservations[index]
  }

  const current = (await databases.getDocument(
    appwriteConfig.classReservationsDatabaseId,
    appwriteConfig.classReservationsCollectionId,
    id,
  )) as unknown as AppwriteClassReservationDocument
  const nextStatus = updates.status ?? current.status
  const isCancelling = current.status !== 'Cancelled' && nextStatus === 'Cancelled'
  const isReactivating = current.status === 'Cancelled' && nextStatus !== 'Cancelled'

  if (!isCancelling && !isReactivating) {
    const document = await databases.updateDocument(
      appwriteConfig.classReservationsDatabaseId,
      appwriteConfig.classReservationsCollectionId,
      id,
      nextUpdates,
    )
    return toClassReservation(document as unknown as AppwriteClassReservationDocument)
  }

  const currentReservation = toClassReservation(current)
  const slots = classReservationSlots(currentReservation)
  const slotDocuments = isCancelling
    ? await Promise.all(slots.map((slot) => findClassBookedSlotDocument(slot.classDate, slot.classTime)))
    : []
  const transaction = await databases.createTransaction()
  try {
    if (isReactivating) {
      for (const slot of slots) {
        await databases.createDocument({
          databaseId: appwriteConfig.classReservationsDatabaseId,
          collectionId: appwriteConfig.classBookedDatesCollectionId,
          documentId: ID.unique(),
          data: { ...slot, createdAt: new Date().toISOString() },
          transactionId: transaction.$id,
        })
      }
    }
    await databases.updateDocument({
      databaseId: appwriteConfig.classReservationsDatabaseId,
      collectionId: appwriteConfig.classReservationsCollectionId,
      documentId: id,
      data: nextUpdates,
      transactionId: transaction.$id,
    })
    if (isCancelling) {
      for (const slotDocument of slotDocuments.filter(Boolean)) {
        await databases.deleteDocument({
          databaseId: appwriteConfig.classReservationsDatabaseId,
          collectionId: appwriteConfig.classBookedDatesCollectionId,
          documentId: slotDocument!.$id,
          transactionId: transaction.$id,
        })
      }
    }
    await databases.updateTransaction({ transactionId: transaction.$id, commit: true })
  } catch (error) {
    try {
      await databases.updateTransaction({ transactionId: transaction.$id, rollback: true })
    } catch {
      // Appwrite may already have rolled back a failed transaction.
    }
    if (isDuplicateAppwriteError(error)) throw new Error('CLASS_SESSION_UNAVAILABLE', { cause: error })
    throw error
  }

  const saved = await databases.getDocument(
    appwriteConfig.classReservationsDatabaseId,
    appwriteConfig.classReservationsCollectionId,
    id,
  )
  return toClassReservation(saved as unknown as AppwriteClassReservationDocument)
}

async function existingAdminAccount() {
  try { return await account.get() }
  catch(error) { if((error as {code?:number})?.code===401)return null;throw new Error('ADMIN_AUTH_UNAVAILABLE',{cause:error}) }
}
export async function loginAdmin(email: string, password: string) {
  if (!isAllowedAdminEmail(email)) {
    throw new Error('허용된 관리자 이메일이 아닙니다.')
  }

  if (!isAppwriteConfigured) {
    localStorage.setItem(LOCAL_ADMIN_KEY, email || 'demo-admin')
    return
  }

  const current=await existingAdminAccount()
  if(current) {
    if(current.status===false||!isAllowedAdminEmail(current.email)||current.email.trim().toLowerCase()!==email.trim().toLowerCase())throw new Error('ACCOUNT_SWITCH_REQUIRED')
    return
  }
  await account.createEmailPasswordSession(email, password)
  const user = await account.get()
  if (user.status===false||!isAllowedAdminEmail(user.email)) {
    throw new Error('허용된 관리자 이메일이 아닙니다.')
  }
  publishCustomerAuthChange()
}

export async function loginAdminWithGoogle():Promise<boolean> {
  if (!isAppwriteConfigured) {
    localStorage.setItem(LOCAL_ADMIN_KEY, appwriteConfig.adminEmails[0] || 'demo-admin')
    window.location.assign('/admin')
    return false
  }

  const current=await existingAdminAccount()
  if(current) {
    if(current.status===false||!isAllowedAdminEmail(current.email))throw new Error('ACCOUNT_SWITCH_REQUIRED')
    return true
  }
  const origin = window.location.origin
  account.createOAuth2Session({
    provider: OAuthProvider.Google,
    success: `${origin}/admin/login?oauth=success`,
    failure: `${origin}/admin/login?oauth=failed`,
  })
  return false
}

export async function logoutAdmin() {
  if (!isAppwriteConfigured) {
    localStorage.removeItem(LOCAL_ADMIN_KEY)
    publishCustomerAuthChange()
    return
  }

  await account.deleteSession('current')
  publishCustomerAuthChange()
}

export async function isAdminLoggedIn() {
  if (!isAppwriteConfigured) return Boolean(localStorage.getItem(LOCAL_ADMIN_KEY))

  try {
    const user = await account.get()
    if (user.status!==false&&isAllowedAdminEmail(user.email)) return true
    return false
  } catch {
    return false
  }
}
