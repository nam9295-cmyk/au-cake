import { RENEWAL_PICKUP_POLICY_VERSION } from "../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import { executeReservationApi, type CustomerOrderTransport } from "./repository";
import { parseRenewalProjection } from "../../appwrite-functions/reservation-api/src/au-renewal-reader.js";
import { RENEWAL_CONTRACT } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { bookingPromoFields } from './booking-promo';
import { MARKET } from './market';
export async function renewalCapabilities() {
  return executeReservationApi(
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
}
type Receipt = { reservationNumber: string; pickupDate: string; pickupTime: string;
  subtotalCents: number; discountCents: number; individualPackagingFeeCents: number; totalPriceCents: number }
function parseReceipt(value: unknown): Receipt {
  const row = parseRenewalProjection(value); // validates the saved lines and all cent amounts
  if ([row.reservationNumber, row.pickupDate, row.pickupTime].some(v => typeof v !== 'string' || !v)) throw new Error("RESERVATION_API_INVALID_RESPONSE");
  return row as Receipt;
}
export async function createRenewalOrder<T extends {promoCode?: string}>(input: T, options?: CustomerOrderTransport) {
  const caps = await renewalCapabilities();
  if (!caps.enabled) throw new Error("RENEWAL_UNAVAILABLE");
  const data = input.promoCode !== undefined ? { ...input, ...bookingPromoFields(input.promoCode, MARKET) } : input;
  return executeReservationApi("create-cake", data, parseReceipt, options);
}
