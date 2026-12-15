import { isManualOrderDocument, assertManualOrderEditAllowed } from '../../appwrite-functions/reservation-api/src/manual-order.js'
import { isRenewalServiceTime } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { MARKET } from './market.js'
import {
  DEFAULT_CAKE_SIZE,
  DEFAULT_CHOCOLATE_TYPE,
  DEFAULT_CUPCAKE_FINISH,
  DEFAULT_POUND_ADDON,
  MAX_RESERVATION_QUANTITY,
  LEMON_PROMO_CODE,
  PROMO_CODE,
  getReservationPrice,
  getCupcakeFinishSurcharge,
  isFreshLemonCupcakeProduct,
  normalizeCakeSize,
  normalizeChocolateIcingCount,
  normalizeCupcakeFinish,
  normalizeCupcakeFinishCounts,
  normalizePoundAddon,
  normalizeReservationChocolateType,
  toCurrencyCents,
} from './constants.js'
import { getHistoricalWholeCakeUnitPrice, isHistoricalWholeCakeSize } from './cake-serving.js'
import type {
  CacaoPercent,
  CakeSize,
  ChocolateType,
  PaymentStatus,
  PoundAddon,
  ProductId,
  Reservation,
  ReservationStatus,
} from './types.js'

export type AdminReservationEditInput = Partial<Pick<Reservation,
  | 'productId'
  | 'cakeSize'
  | 'chocolateType'
  | 'poundAddon'
  | 'cupcakeFinish'
  | 'brownieCreamOption'
  | 'chocolateIcingCount'
  | 'vanillaCreamCount'
  | 'partyDecorationCount'
  | 'quantity'
  | 'pickupDate'
  | 'pickupTime'
  | 'cacaoPercent'
  | 'status'
  | 'paymentStatus'
  | 'adminMemo'
>>

export type AdminReservationUpdate = Partial<Pick<Reservation,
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
  | 'status'
  | 'paymentStatus'
  | 'adminMemo'
>> & Partial<Pick<Reservation, 'totalPrice' | 'totalPriceCents'>>

// This approval is scoped to one manual appointment and never stored with the order.
export type ManualPickupApproval = Readonly<Pick<Reservation, 'id' | 'pickupDate' | 'pickupTime'>>

export function isAppointment(date: string, time: string) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
    && typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
}

export function isAdminPickupAllowed(
  reservation: Reservation,
  { pickupDate, pickupTime }: Pick<Reservation, 'pickupDate' | 'pickupTime'>,
  approval?: ManualPickupApproval,
) {
  if (MARKET !== 'AU') return true
  if (pickupDate === reservation.pickupDate && pickupTime === reservation.pickupTime) return true
  return isRenewalServiceTime(pickupDate, pickupTime)
    || (approval !== undefined && approval.id === reservation.id && approval.pickupDate === pickupDate
      && approval.pickupTime === pickupTime && isManualOrderDocument(reservation) && isAppointment(pickupDate, pickupTime))
}

export function assertAdminPickupAllowed(reservation: Reservation, edits: AdminReservationEditInput, approval?: ManualPickupApproval) {
  const appointment = { pickupDate: reservation.pickupDate, pickupTime: reservation.pickupTime, ...edits }
  if (!isAdminPickupAllowed(reservation, appointment, approval)) throw new Error('PICKUP_TIME_UNAVAILABLE')
}

const REVIEW_COUPON_PRICE_FIELDS = [
  'productId',
  'cakeSize',
  'chocolateType',
  'poundAddon',
  'cupcakeFinish',
  'brownieCreamOption',
  'chocolateIcingCount',
  'vanillaCreamCount',
  'partyDecorationCount',
  'quantity',
  'cacaoPercent',
  'totalPrice',
  'totalPriceCents',
] as const

export function assertReviewCouponRepricingAllowed(
  reservation: Reservation,
  edits: Partial<Reservation>,
): void {
  if (!reservation.reviewCouponId) return
  const changesPrice = REVIEW_COUPON_PRICE_FIELDS.some((field) => (
    Object.hasOwn(edits, field) && edits[field] !== reservation[field]
  ))
  if (changesPrice) {
    throw new Error('일회용 쿠폰 예약은 서버 재가격 계산 기능이 필요합니다. 제품·옵션·수량·카카오·금액은 수정할 수 없습니다.')
  }
}

export function assertReservationRepricingAllowed(
  reservation: Reservation,
  edits: Partial<Reservation>,
): void {
  if (isManualOrderDocument(reservation)) return assertManualOrderEditAllowed(edits)
  assertReviewCouponRepricingAllowed(reservation, edits)
  const hasVersionedOrder = Array.isArray(reservation.orderLines)
  if (!hasVersionedOrder && Number(reservation.orderLineCount || 1) <= 1) return
  const changesPrice = REVIEW_COUPON_PRICE_FIELDS.some((field) => (
    Object.hasOwn(edits, field) && edits[field] !== reservation[field]
  ))
  if (changesPrice) throw new Error('MULTI_LINE_EDIT_UNAVAILABLE')
}

function normalizeQuantity(quantity: number) {
  const value = Number(quantity || 1)
  if (!Number.isFinite(value)) return 1
  return Math.min(MAX_RESERVATION_QUANTITY, Math.max(1, Math.floor(value)))
}

type ReservationPromoKind = typeof PROMO_CODE | typeof LEMON_PROMO_CODE | 'legacy'

const LEGACY_PROMO_UNIT_PRICE_CENTS: Partial<Record<ProductId, Partial<Record<CakeSize, number>>>> = {
  'pave-cake': { '15cm': 7500, '19cm': 9500, '22cm': 11500 },
  'vanilla-fresh-cream-cake': { '15cm': 7500, '19cm': 9800, '22cm': 13900 },
  'buttercream-cake': { '15cm': 7500, '19cm': 9800, '22cm': 13900 },
}

function discountedByTenPercent(total: number) {
  return Math.round(toCurrencyCents(total) * 0.9) / 100
}

function promoAppliesToProduct(kind: ReservationPromoKind, productId: ProductId) {
  if (kind === PROMO_CODE) {
    return [
      'choco-basque-cheesecake',
      'pave-choco-basque-cheesecake',
      'eiffel-tower-basque-cheesecake',
    ].includes(productId)
  }
  if (kind === LEMON_PROMO_CODE) return isFreshLemonCupcakeProduct(productId)
  return true
}

function reservationPromoKind(reservation: Reservation): ReservationPromoKind | null {
  const auditMatch = /^\[Promo ([^\]]+)\] 10% discount applied: \d+(?:\.\d{2})? -> \d+(?:\.\d{2})?(?:\n|$)/i
    .exec(reservation.requestNote || '')
  if (!auditMatch) return null

  const code = auditMatch[1].trim().toLowerCase()
  const kind: ReservationPromoKind | null = code === PROMO_CODE
    ? PROMO_CODE
    : code === LEMON_PROMO_CODE
      ? LEMON_PROMO_CODE
      : code === 'verygoodsyd'
        ? 'legacy'
        : null
  if (!kind || !promoAppliesToProduct(kind, reservation.productId)) return null

  const originalTotal = getReservationPrice(
    reservation.productId,
    {
      cacaoPercent: reservation.cacaoPercent,
      cakeSize: reservation.cakeSize,
      chocolateType: reservation.chocolateType,
      poundAddon: reservation.poundAddon,
      ...(reservation.cupcakeFinish === undefined ? {} : { cupcakeFinish: reservation.cupcakeFinish }),
      brownieCreamOption: reservation.brownieCreamOption,
      chocolateIcingCount: reservation.chocolateIcingCount || 0,
      vanillaCreamCount: reservation.vanillaCreamCount || 0,
      partyDecorationCount: reservation.partyDecorationCount || 0,
    },
    normalizeQuantity(reservation.quantity),
  )
  const storedCents = reservation.totalPriceCents ?? toCurrencyCents(reservation.totalPrice)
  const expectedTotal = discountedByTenPercent(originalTotal)
  if (storedCents === toCurrencyCents(expectedTotal)) return kind
  const historicalUnitPriceCents = kind === 'legacy'
    ? LEGACY_PROMO_UNIT_PRICE_CENTS[reservation.productId]?.[reservation.cakeSize]
    : undefined
  const historicalTotal = historicalUnitPriceCents === undefined
    ? null
    : discountedByTenPercent(historicalUnitPriceCents * normalizeQuantity(reservation.quantity) / 100)
  return historicalTotal !== null && storedCents === toCurrencyCents(historicalTotal) ? kind : null
}

export function cardPaymentSummary(row: Reservation) {
  const state = row.checkoutState ?? 'pending'
  const label = { pending: '결제 대기', paid: '결제 완료', expired: '만료', partially_refunded: '부분 환불',
    refunded: '전액 환불', needs_reconciliation: '대조 필요' }[state]
  if (row.paymentStatus !== '입금확인') return '카드 · ' + label
  const total = row.totalPriceCents
  const refunded = row.refundedCents ?? (state === 'paid' ? 0 : undefined)
  if (total == null || refunded == null || !Number.isSafeInteger(total) || !Number.isSafeInteger(refunded) ||
      refunded < 0 || refunded > total) return '카드 · ' + label
  return '카드 · ' + label + ' · 누적 환불 AUD ' + (refunded / 100).toFixed(2) +
    ' · 잔액 AUD ' + ((total - refunded) / 100).toFixed(2)
}

export function canSetCardBooking(row: Reservation, status: string) {
  return row.checkoutMethod !== 'stripe' || status === row.status || status === '취소' ||
    (row.checkoutState === 'paid' && row.paymentStatus === '입금확인')
}

export function assertCardOperation(row: Reservation, edits: AdminReservationEditInput) {
  if (row.checkoutMethod !== 'stripe') return
  if (Reflect.ownKeys(edits).some(key => key !== 'status' && key !== 'adminMemo') ||
      (Object.hasOwn(edits, 'status') && (!edits.status ||
        !['예약신청','예약확정','픽업완료','취소'].includes(edits.status) || !canSetCardBooking(row, edits.status))) ||
      (Object.hasOwn(edits, 'adminMemo') && typeof edits.adminMemo !== 'string')) {
    throw new Error('CARD_RESERVATION_EDIT_UNAVAILABLE')
  }
}

export function buildAdminReservationUpdate(
  reservation: Reservation,
  edits: AdminReservationEditInput,
  approval?: ManualPickupApproval,
): AdminReservationUpdate {
  if (reservation.checkoutMethod === 'stripe') {
    assertCardOperation(reservation, edits)
    return { ...edits }
  }
  assertReservationRepricingAllowed(reservation, edits)
  assertAdminPickupAllowed(reservation, edits, approval)
  if (isManualOrderDocument(reservation)) return { ...edits }
  const orderLineCount = Number((reservation as Reservation & { orderLineCount?: number }).orderLineCount || 1)
  const hasVersionedOrder = Array.isArray(reservation.orderLines)
  if (hasVersionedOrder || orderLineCount > 1) {
    const changesPrice = REVIEW_COUPON_PRICE_FIELDS
      .filter((field) => field !== 'totalPrice' && field !== 'totalPriceCents')
      .some((field) => Object.hasOwn(edits, field) && edits[field] !== reservation[field])
    if (changesPrice) throw new Error('MULTI_LINE_EDIT_UNAVAILABLE')
    return {
      productId: reservation.productId,
      cakeSize: reservation.cakeSize,
      chocolateType: reservation.chocolateType,
      poundAddon: reservation.poundAddon,
      ...(reservation.chocolateIcingCount === undefined ? {} : { chocolateIcingCount: reservation.chocolateIcingCount }),
      ...(reservation.vanillaCreamCount === undefined ? {} : { vanillaCreamCount: reservation.vanillaCreamCount }),
      ...(reservation.partyDecorationCount === undefined ? {} : { partyDecorationCount: reservation.partyDecorationCount }),
      quantity: reservation.quantity,
      pickupDate: edits.pickupDate || reservation.pickupDate,
      pickupTime: edits.pickupTime || reservation.pickupTime,
      cacaoPercent: reservation.cacaoPercent,
      status: (edits.status || reservation.status) as ReservationStatus,
      paymentStatus: (edits.paymentStatus || reservation.paymentStatus) as PaymentStatus,
      adminMemo: edits.adminMemo ?? reservation.adminMemo,
    }
  }
  const productId = (edits.productId || reservation.productId) as ProductId
  const poundAddon = normalizePoundAddon(productId, (edits.poundAddon || reservation.poundAddon || DEFAULT_POUND_ADDON) as PoundAddon)
  const requestedCakeSize = (edits.cakeSize || reservation.cakeSize || DEFAULT_CAKE_SIZE) as CakeSize
  const preservesHistoricalWholeCakeSize = productId === reservation.productId
    && isHistoricalWholeCakeSize(reservation.productId, reservation.cakeSize)
    && isHistoricalWholeCakeSize(productId, requestedCakeSize)
  const cakeSize = preservesHistoricalWholeCakeSize ? requestedCakeSize : normalizeCakeSize(productId, requestedCakeSize)
  const chocolateType = normalizeReservationChocolateType(
    productId,
    (edits.chocolateType || reservation.chocolateType || DEFAULT_CHOCOLATE_TYPE) as ChocolateType,
    poundAddon,
  )
  const quantity = isFreshLemonCupcakeProduct(productId)
    ? 1
    : normalizeQuantity(edits.quantity ?? reservation.quantity)
  const chocolateIcingCount = normalizeChocolateIcingCount(
    productId,
    edits.chocolateIcingCount ?? reservation.chocolateIcingCount ?? 0,
  )
  const isLegacyCupcake = productId === reservation.productId
    && productId === 'cupcake-dozen'
    && reservation.cupcakeFinish === undefined
  const cupcakeFinishCounts = normalizeCupcakeFinishCounts(
    productId,
    isLegacyCupcake ? edits.vanillaCreamCount ?? reservation.vanillaCreamCount ?? 0 : 0,
    isLegacyCupcake ? edits.partyDecorationCount ?? reservation.partyDecorationCount ?? 0 : 0,
  )
  const cupcakeFinish = normalizeCupcakeFinish(
    productId,
    edits.cupcakeFinish ?? reservation.cupcakeFinish ?? DEFAULT_CUPCAKE_FINISH,
  )
  const cacaoPercent = (edits.cacaoPercent || reservation.cacaoPercent || '기본') as CacaoPercent
  const historicalUnitPrice = getHistoricalWholeCakeUnitPrice(productId, cakeSize)
  const originalTotalPrice = (historicalUnitPrice === null ? getReservationPrice(productId, { cacaoPercent, cakeSize, chocolateType, poundAddon, cupcakeFinish, brownieCreamOption: reservation.brownieCreamOption, chocolateIcingCount, ...cupcakeFinishCounts }, quantity) : historicalUnitPrice / 100 * quantity) + (isLegacyCupcake ? getCupcakeFinishSurcharge(productId, cupcakeFinishCounts.vanillaCreamCount, cupcakeFinishCounts.partyDecorationCount) * quantity : 0)
  const promoKind = reservationPromoKind(reservation)
  const hasPriceAffectingEdit = REVIEW_COUPON_PRICE_FIELDS
    .filter((field) => field !== 'totalPrice' && field !== 'totalPriceCents')
    .some((field) => Object.hasOwn(edits, field) && (edits as Partial<Reservation>)[field] !== reservation[field])
  const totalPrice = !hasPriceAffectingEdit || reservation.reviewCouponId
    ? reservation.totalPrice
    : promoKind && promoAppliesToProduct(promoKind, productId)
      ? discountedByTenPercent(originalTotalPrice)
      : originalTotalPrice

  return {
    productId,
    cakeSize,
    chocolateType,
    poundAddon,
    ...(isLegacyCupcake ? {} : { cupcakeFinish }),
    chocolateIcingCount,
    ...cupcakeFinishCounts,
    quantity,
    pickupDate: edits.pickupDate || reservation.pickupDate,
    pickupTime: edits.pickupTime || reservation.pickupTime,
    cacaoPercent,
    status: (edits.status || reservation.status) as ReservationStatus,
    paymentStatus: (edits.paymentStatus || reservation.paymentStatus) as PaymentStatus,
    totalPrice,
    totalPriceCents: toCurrencyCents(totalPrice),
    adminMemo: edits.adminMemo ?? reservation.adminMemo,
  }
}
