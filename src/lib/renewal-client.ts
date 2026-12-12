import { RENEWAL_PICKUP_POLICY_VERSION } from "../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import { executeReservationApi, type CustomerOrderTransport } from "./repository";
import { parseRenewalProjection } from "../../appwrite-functions/reservation-api/src/au-renewal-reader.js";
import { ALMOND_GIFT_BOX_ID, RENEWAL_CONTRACT } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { bookingPromoFields } from './booking-promo';
import { MARKET } from './market';
export async function renewalCapabilities() {
  const check = executeReservationApi(
    "renewal-health",
    undefined,
    (value: unknown) => {
      const row = value as Record<string, unknown>;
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
        enabled: row.enabled as boolean,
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
type Receipt = { reservationNumber: string; pickupDate: string; pickupTime: string;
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
  const promo = input.promoCode === undefined ? undefined : bookingPromoFields(input.promoCode, MARKET);
  // A retry can return a saved sale receipt even after the bag shows the regular price.
  const readsGiftReceipt = promo?.familyPromoVersion === 1 && input.orderLines?.some(line => line.offerId === ALMOND_GIFT_BOX_ID);
  const data = promo ? { ...input, ...promo, ...(readsGiftReceipt ? { almondGiftCouponVersion: 1 } : {}) } : input;
  return executeReservationApi("create-cake", data, parseReceipt, options);
}
