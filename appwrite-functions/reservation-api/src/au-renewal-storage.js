import { canonicalCheckout } from './au-checkout.js';
import {
  RENEWAL_CONTRACT,
  V3_CONTRACT,
  isRenewalContract,
  ALMOND_GIFT_BOX_ID,
  almondGiftBoxPriceCents,
  CHRISTMAS_GIFT_SET_SINGLE,
  christmasGiftSetPriceCents,
  RENEWAL_MAX_BYTES,
  normalizeRenewalLines,
  priceRenewalOrder,
} from "./au-renewal.js";
import {
  fail,
  requiredText,
  optionalText,
  validateAustralianMobile,
  validateEmail,
} from "./reservation-input-policy.js";
import { familyOrderInput } from './family-order-input.js';
import { assertFamilyEligible, familyDiscountCents } from './family-campaign.js';
import { validateRenewalPickup } from "./au-renewal-pickup.js";
const requestKeys = new Set([
  "contractVersion",
  "checkout",
  "customerName",
  "customerPhone",
  "customerEmail",
  "pickupDate",
  "pickupTime",
  "requestNote",
  "promoCode",
  "familyPromoVersion",
  "privacyConsent",
  "requestId",
  "website",
  "orderLines",
  "expectedAlmondGiftBoxPriceCents",
  "expectedChristmasGiftSetPriceCents",
  "almondGiftCouponVersion",
]);
export function canonicalRenewalRequest(input, { allowHistorical = false } = {}) {
  if (
    !input ||
    (allowHistorical ? !isRenewalContract(input.contractVersion) : input.contractVersion !== RENEWAL_CONTRACT) ||
    Object.keys(input).some((k) => !requestKeys.has(k)) ||
    new TextEncoder().encode(JSON.stringify(input)).length > RENEWAL_MAX_BYTES
  )
    fail("INVALID_REQUEST");
  if (input.privacyConsent !== true || input.website) fail("CONSENT_REQUIRED");
  const hasCheckout = Object.hasOwn(input, "checkout");
  if (hasCheckout && ![RENEWAL_CONTRACT, V3_CONTRACT].includes(input.contractVersion)) fail("INVALID_CHECKOUT");
  const family = familyOrderInput(input);
  const promoCode = optionalText(input.promoCode, {
    max: 80,
    code: "PROMO_CODE_INVALID",
  }).toUpperCase();
  if (promoCode && !family && !/^(?:VG|JENNIE|[A-Z]+)[A-Z0-9]+$/.test(promoCode))
    fail("PROMO_CODE_INVALID");
  const request = {
    contractVersion: input.contractVersion,
    ...(hasCheckout ? { checkout: canonicalCheckout(input.checkout) } : {}),
    customerName: requiredText(input.customerName, {
      min: 2,
      max: 80,
      code: "INVALID_NAME",
    }),
    customerPhone: validateAustralianMobile(input.customerPhone),
    customerEmail: validateEmail(input.customerEmail),
    pickupDate: input.pickupDate,
    pickupTime: input.pickupTime,
    requestNote: optionalText(input.requestNote, {
      max: 1000,
      code: "REQUEST_NOTE_TOO_LONG",
    }),
    promoCode,
    ...(family ? { familyPromoVersion: 1 } : {}),
    // The v3 card fingerprint used normal checkout defaults, unlike the
    // bank transfer fingerprint which also accepts legacy stored selections.
    orderLines: normalizeRenewalLines(input.orderLines, { storedOnly: allowHistorical && !hasCheckout, contractVersion: input.contractVersion }).sort((a, b) =>
      a.lineId.localeCompare(b.lineId),
    ),
  };
  // Reader capability, not purchase intent: leave it out of the request fingerprint.
  if (Object.hasOwn(input, "almondGiftCouponVersion") &&
      (input.almondGiftCouponVersion !== 1 || !family || !request.orderLines.some(l => l.offerId === ALMOND_GIFT_BOX_ID)))
    fail("UNSUPPORTED_CONTRACT", 409);
  return request;
}
// An already-open checkout cannot decode the new mixed receipt. Fail before persistence;
// apply the same check when returning a saved receipt without changing its identity.
export function requireGiftCouponReader(input, quote) {
  if (quote.almondGiftCouponVersion === 1 && (!Object.hasOwn(input, "almondGiftCouponVersion") || input.almondGiftCouponVersion !== 1))
    fail("UNSUPPORTED_CONTRACT", 409);
  return quote;
}
export function buildRenewalOrderData(input, options) {
  return buildOrder(input, canonicalRenewalRequest(input), options);
}

// Called only after authenticating a saved, unfinished card reservation.
// Revalidate time-sensitive rules under its original policy, never write a
// replacement reservation or return historical data to a new-order writer.
export function assertStagedRenewalOrder(input, row, options) {
  const request = canonicalRenewalRequest(input, { allowHistorical: true });
  const checked = buildOrder(input, request, { ...options, reservationNumber: row.reservationNumber });
  if (checked.totalPriceCents !== row.totalPriceCents || checked.orderLinesJson !== row.orderLinesJson)
    fail("REQUEST_ID_CONFLICT", 409);
}

function buildOrder(input, request, { now, reservationNumber, reviewCoupon, renewalPolicy = {} }) {
  validateRenewalPickup(
    request.orderLines,
    request.pickupDate,
    request.pickupTime,
    now,
    renewalPolicy,
  );
  const family = request.familyPromoVersion === 1;
  if (family) {
    if (reviewCoupon) fail("PROMO_CODE_INVALID");
    assertFamilyEligible(request.promoCode, now);
  } else if (request.promoCode && !reviewCoupon) fail("PROMO_CODE_INVALID");
  // Price acknowledgment gates a new submission. Retries keep the identity and price of an already accepted order.
  if (request.orderLines.some(line => line.offerId === ALMOND_GIFT_BOX_ID)) {
    if (input.expectedAlmondGiftBoxPriceCents !== almondGiftBoxPriceCents(now)) fail("ALMOND_PRICE_CHANGED", 409);
  } else if (input.expectedAlmondGiftBoxPriceCents !== undefined) {
    fail("INVALID_REQUEST");
  }
  if (request.orderLines.some(line => line.offerId === CHRISTMAS_GIFT_SET_SINGLE)) {
    if (input.expectedChristmasGiftSetPriceCents !== christmasGiftSetPriceCents(now)) fail("CHRISTMAS_PRICE_CHANGED", 409);
  } else if (input.expectedChristmasGiftSetPriceCents !== undefined) {
    fail("INVALID_REQUEST");
  }
  const quote = priceRenewalOrder(request.orderLines, { contractVersion: request.contractVersion, reviewCoupon, now, familyDiscount: family ? familyDiscountCents : undefined });
  requireGiftCouponReader(input, quote);
  const first = quote.lines[0];
  const { lines, version, policyVersion, almondGiftCouponVersion, ...totals } = quote;
  const orderLinesJson = JSON.stringify({
    version,
    policyVersion,
    ...(almondGiftCouponVersion === 1 ? { almondGiftCouponVersion } : {}),
    lines,
    discountPercent: quote.discountPercent,
  });
  if (new TextEncoder().encode(orderLinesJson).length > RENEWAL_MAX_BYTES)
    fail("ORDER_TOO_LARGE");
  return {
    reservationNumber,
    customerName: request.customerName,
    customerPhone: request.customerPhone,
    customerEmail: request.customerEmail,
    productId: first.productId,
    cakeSize: first.selection.size || "15cm",
    chocolateType: first.selection.chocolateType || "dark",
    poundAddon: "none",
    cupcakeFinish: "basic",
    chocolateIcingCount: 0,
    vanillaCreamCount: 0,
    partyDecorationCount: 0,
    vanillaCakeSheet: "vanilla",
    vanillaCakeFlavor: "triple-berry",
    quantity: first.quantity,
    pickupDate: request.pickupDate,
    pickupTime: request.pickupTime,
    cacaoPercent: "기본",
    requestNote: request.requestNote,
    status: "예약신청",
    paymentStatus: "입금대기",
    ...(request.checkout ? { checkoutMethod: request.checkout.method } : {}),
    ...totals,
    totalPrice: quote.totalPriceCents / 100,
    orderLineCount: lines.length,
    orderLinesJson,
    adminMemo: "",
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...(family ? { appliedPromoCodeLast4: "MILY" } : {}),
    ...(reviewCoupon
      ? {
          reviewCouponId: reviewCoupon.id,
          appliedPromoCodeLast4: reviewCoupon.codeLast4,
        }
      : {}),
  };
}
