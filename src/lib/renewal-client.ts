import { RENEWAL_PICKUP_POLICY_VERSION } from "../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import { executeReservationApi, type CustomerOrderTransport } from "./repository";
import { parseRenewalProjection } from "../../appwrite-functions/reservation-api/src/au-renewal-reader.js";
import { ALMOND_GIFT_BOX_ID, RENEWAL_CONTRACT, type RenewalLine } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { bookingPromoFields } from './booking-promo';
import type { CardState } from './types';
import { MARKET } from './market';
function pickupExceptions(row: Record<string, unknown>) {
  const dates = row.closedDates ?? []
  const intervals = row.closedIntervals ?? {}
  const day = (date: unknown) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
  const clock = (time: unknown) => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
  if (!Array.isArray(dates) || !dates.every(day) || typeof intervals !== 'object' || Array.isArray(intervals))
    throw Error('RENEWAL_UNAVAILABLE')
  const closedIntervals: Record<string, {start: string, end: string}[]> = {}
  for (const [date, ranges] of Object.entries(intervals)) {
    if (!day(date) || !Array.isArray(ranges) ||
        !ranges.every(range => clock(range?.start) && (clock(range.end) || range.end === '24:00') && range.start < range.end))
      throw Error('RENEWAL_UNAVAILABLE')
    closedIntervals[date] = ranges.map(({start, end}) => ({start, end}))
  }
  return { closedDates: dates as string[], closedIntervals }
}

export async function renewalCapabilities() {
  const check = executeReservationApi(
    "renewal-health",
    undefined,
    (value: unknown) => {
      const row = value as Record<string, unknown>;
      if (row && typeof row.contractVersion === "string" && row.contractVersion !== RENEWAL_CONTRACT)
        throw new Error("UNSUPPORTED_CONTRACT");
      if (
        !row ||
        row.contractVersion !== RENEWAL_CONTRACT ||
        row.pickupPolicyVersion !== RENEWAL_PICKUP_POLICY_VERSION ||
        ["enabled", "preordersEnabled", "weekendApproved"].some(
          (k) => typeof row[k] !== "boolean",
        )
      )
        throw new Error("RENEWAL_UNAVAILABLE");
      return {
        ...pickupExceptions(row),
        enabled: row.enabled as boolean,
        stripeCheckoutEnabled: row.stripeCheckoutEnabled === true,
        preordersEnabled: row.preordersEnabled as boolean,
        weekendApproved: row.weekendApproved as boolean,
        serverOffsetMs: typeof row.serverNow === "string" && Number.isFinite(Date.parse(row.serverNow))
          ? Date.parse(row.serverNow) - Date.now()
          : 0,
      };
    },
  );
  // Bound only the read-only check. Never time out or retry an order write here.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([check, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("RENEWAL_CHECK_FAILED")), 10_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}
type Receipt = { orderLines: RenewalLine[]; reservationNumber: string; pickupDate: string; pickupTime: string;
  subtotalCents: number; discountCents: number; individualPackagingFeeCents: number; totalPriceCents: number }
function parseReceipt(value: unknown): Receipt {
  const row = parseRenewalProjection(value); // validates the saved lines and all cent amounts
  if ([row.reservationNumber, row.pickupDate, row.pickupTime].some(v => typeof v !== 'string' || !v)) throw new Error("RESERVATION_API_INVALID_RESPONSE");
  return row as Receipt;
}
export async function createRenewalOrder<T extends {promoCode?: string; orderLines?: ReadonlyArray<{offerId: string}>}>(input: T, options?: CustomerOrderTransport) {
  const caps = await renewalCapabilities().catch(error => {
    if (error instanceof Error && /UNSUPPORTED_CONTRACT|RENEWAL_UNAVAILABLE/.test(error.message)) throw error;
    throw new Error("RENEWAL_CHECK_FAILED");
  });
  if (!caps.enabled) throw new Error("RENEWAL_UNAVAILABLE", { cause: "RENEWAL_REQUESTS_CLOSED" });
  const data = promotionData(input);
  return executeReservationApi("create-cake", data, parseReceipt, options);
}

type OrderInput = { promoCode?: string; orderLines?: ReadonlyArray<{offerId: string}> }
function promotionData<T extends OrderInput>(input: T) {
  const promo = input.promoCode === undefined ? undefined : bookingPromoFields(input.promoCode, MARKET);
  // A retry can return a saved sale receipt even after the bag shows the regular price.
  const readsGiftReceipt = promo?.familyPromoVersion === 1 && input.orderLines?.some(line => line.offerId === ALMOND_GIFT_BOX_ID);
  return promo ? { ...input, ...promo, ...(readsGiftReceipt ? { almondGiftCouponVersion: 1 } : {}) } : input;
}

export type CardReference = { requestId: string; attemptId: string; checkoutGuestToken?: string }
type CardAction = 'checkout-start' | 'checkout-status' | 'checkout-retry'
type CardResponse = { status: CardState | 'checking'; attemptId?: string; attemptNumber?: number; url?: string }
const attemptPattern = /^[a-f0-9]{32}$/
const requestPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/
function invalid(): never { throw Error('RESERVATION_API_INVALID_RESPONSE') }

function cardAuth(token?: string): CustomerOrderTransport {
  if (token === undefined) return { customerAccount: 'link' }
  if (!tokenPattern.test(token)) invalid()
  return { checkoutGuestToken: token }
}

export function requestGuestCheckout() {
  return executeReservationApi('checkout-guest-access', undefined, value => {
    const grant = value as { requestId: string; checkoutGuestToken: string }
    if (!requestPattern.test(grant?.requestId) || !tokenPattern.test(grant?.checkoutGuestToken)) invalid()
    return { requestId: grant.requestId, checkoutGuestToken: grant.checkoutGuestToken }
  })
}

export function createCardOrder<T extends OrderInput & { requestId: string }>(input: T, token?: string) {
  const data = { ...promotionData(input), checkout: { version: 1, method: 'stripe', fulfilment: 'pickup' } }
  return executeReservationApi('create-cake', data, value => {
    const row = value as { id: string; reservationNumber: string; totalPriceCents: number
      checkout: { method: string; version: number; fulfilment: string; currency: string; deliveryFeeCents: number
        payableCents: number; status: string; attemptId: string; attemptNumber: number } }
    const c = row?.checkout
    if (row?.id !== input.requestId || typeof row.reservationNumber !== 'string' ||
        !/^[a-z0-9-]{6,40}$/i.test(row.reservationNumber) || c?.version !== 1 || c.method !== 'stripe' ||
        c.fulfilment !== 'pickup' || c.currency !== 'AUD' || c.deliveryFeeCents !== 0 || c.status !== 'pending' ||
        !Number.isSafeInteger(c.payableCents) || c.payableCents <= 0 || c.payableCents !== row.totalPriceCents ||
        !attemptPattern.test(c.attemptId) || !Number.isSafeInteger(c.attemptNumber) || c.attemptNumber < 1) invalid()
    return { requestId: row.id, reservationNumber: row.reservationNumber, attemptId: c.attemptId,
      attemptNumber: c.attemptNumber, payableCents: c.payableCents }
  }, cardAuth(token))
}

export function cardAction(action: CardAction, reference: CardReference): Promise<CardResponse> {
  const { requestId, attemptId, checkoutGuestToken } = reference
  if (!requestPattern.test(requestId) || !attemptPattern.test(attemptId)) invalid()
  return executeReservationApi(action, { requestId, attemptId }, value => {
    const row = value as CardResponse & { checkoutState?: unknown; sessionId?: unknown }
    if (action === 'checkout-status' && row?.status === 'pending' && row.checkoutState === 'checking') {
      return { status: 'checking' as const }
    }
    if (!['pending', 'paid', 'expired', 'partially_refunded', 'refunded', 'needs_reconciliation'].includes(row?.status)) invalid()
    if (action === 'checkout-retry') {
      if (row.status !== 'pending' || !row.attemptId || !attemptPattern.test(row.attemptId) ||
          row.attemptId === attemptId || !Number.isSafeInteger(row.attemptNumber) || row.attemptNumber! < 2) invalid()
      return { status: row.status, attemptId: row.attemptId, attemptNumber: row.attemptNumber }
    }
    if (action === 'checkout-start' && row.status === 'pending') {
      if (typeof row.url !== 'string') invalid()
      const match = /^https:\/\/checkout\.stripe\.com\/[cg]\/pay\/(cs_(?:test|live)_[a-zA-Z0-9_]+)(?:[?#][^\s]*)?$/.exec(row.url)
      if (!match || match[1] !== row.sessionId) invalid()
      return { status: row.status, url: row.url }
    }
    return { status: row.status }
  }, cardAuth(checkoutGuestToken))
}

type CardReconciliation = { creation: 'unstarted' | 'unknown' | 'bound' | 'released'
  checkoutState: CardState; payableCents: number; refundedCents: number; balanceCents: number }

export function reconcileCardOrder(requestId: string, options: { releaseUnstarted?: true; sessionId?: string } = {}) {
  if (MARKET !== 'AU' || !requestPattern.test(requestId)) invalid()
  return executeReservationApi('admin-checkout-reconcile', { requestId, ...options }, value => {
    const row = value as CardReconciliation
    if (!['unstarted','unknown','bound','released'].includes(row?.creation) ||
        !['pending','expired','paid','partially_refunded','refunded','needs_reconciliation'].includes(row.checkoutState) ||
        ![row.payableCents,row.refundedCents,row.balanceCents].every(n => Number.isSafeInteger(n) && n >= 0) ||
        row.balanceCents !== Math.max(0, row.payableCents - row.refundedCents)) invalid()
    return row
  })
}
