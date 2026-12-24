// Rebuild each saved quote under its own immutable policy, including names and line order.
import {
  isRenewalContract,
  V3_CONTRACT,
  RENEWAL_MAX_BYTES,
  priceRenewalOrder,
  ALMOND_GIFT_BOX_ID,
  CHRISTMAS_GIFT_SET_SINGLE,
  ALMOND_GIFT_BOX_SALE_CENTS,
} from "./au-renewal.js";
import { ReservationApiError } from "./reservation-error.js";
function invalid() {
  throw new ReservationApiError("INVALID_STORED_ORDER", 500);
}
export function isRenewalDocument(document) {
  if (typeof document?.orderLinesJson !== "string") return false;
  try {
    return JSON.parse(document.orderLinesJson).version === 2;
  } catch {
    return false;
  }
}
export function readRenewalDocument(document) {
  try {
    if (
      typeof document.orderLinesJson !== "string" ||
      new TextEncoder().encode(document.orderLinesJson).length >
        RENEWAL_MAX_BYTES
    )
      invalid();
    const payload = JSON.parse(document.orderLinesJson);
    const marked = Object.hasOwn(payload, "almondGiftCouponVersion");
    if (marked && payload.almondGiftCouponVersion !== 1) invalid();
    if (
      payload.version !== 2 ||
      !isRenewalContract(payload.policyVersion) ||
      !Array.isArray(payload.lines) ||
      Object.keys(payload).sort().join(",") !==
        (marked ? "almondGiftCouponVersion,discountPercent,lines,policyVersion,version" : "discountPercent,lines,policyVersion,version")
    )
      invalid();
    if (![0, 5, 10].includes(payload.discountPercent)) invalid();
    const family = document.reviewCouponId == null && document.appliedPromoCodeLast4 === "MILY";
    if (family && payload.discountPercent !== 10) invalid();
    if (
      payload.discountPercent && !family &&
      (!document.reviewCouponId ||
        !/^[A-Z0-9]{4}$/.test(document.appliedPromoCodeLast4 || ""))
    )
      invalid();
    // Replay the accepted gift price even if the promotion later closes early.
    // The contract validates its two allowed amounts, all lines and totals.
    const giftBox = payload.lines.find(line => line.productId === ALMOND_GIFT_BOX_ID);
    // Only an unversioned family receipt at the accepted $40 unit price used the
    // original all-food allocation. Never try alternative policies to make totals fit.
    const legacyStoredFamilyGift = payload.policyVersion === V3_CONTRACT && !marked && family && giftBox?.unitPriceCents === ALMOND_GIFT_BOX_SALE_CENTS;
    const expected = priceRenewalOrder(
      payload.lines.map((l) => l.selection),
      {
        localPreview: true,
        storedOnly: true,
        legacyStoredFamilyGift,
        storedGiftBoxPriceCents: giftBox?.unitPriceCents,
        storedChristmasGiftSetPriceCents: payload.lines.find(line => line.productId === CHRISTMAS_GIFT_SET_SINGLE)?.unitPriceCents,
        contractVersion: payload.policyVersion,
        // Historical verification is browser-safe and independent of campaign activation.
        familyDiscount: family ? cents => Number((BigInt(cents) + 5n) / 10n) : undefined,
        reviewCoupon: !family && payload.discountPercent
          ? { rewardPercent: payload.discountPercent }
          : undefined,
      },
    );
    // Price facts and physical contents are checked against this frozen version only.
    if (expected.almondGiftCouponVersion !== payload.almondGiftCouponVersion) invalid();
    if (JSON.stringify(payload.lines) !== JSON.stringify(expected.lines))
      invalid();
    for (const key of [
      "subtotalCents",
      "discountCents",
      "discountBasisCents",
      "discountPercent",
      "individualPackagingFeeCents",
      "individualPackagingPieces",
      "totalPriceCents",
      "orderItemCount",
    ])
      if (document[key] !== expected[key]) invalid();
    if (
      document.orderLineCount !== expected.lines.length ||
      document.productId !== expected.lines[0].productId ||
      document.quantity !== expected.lines[0].quantity
    )
      invalid();
    return expected;
  } catch {
    invalid();
  }
}
export function renewalReservationProjection(
  document,
  { privateFields = false } = {},
) {
  const q = readRenewalDocument(document);
  return {
    contractVersion: q.policyVersion,
    ...(q.almondGiftCouponVersion === 1 ? { almondGiftCouponVersion: 1 } : {}),
    reservationNumber: document.reservationNumber,
    productId: document.productId,
    cakeSize: document.cakeSize,
    chocolateType: document.chocolateType,
    poundAddon: "none",
    cacaoPercent: document.cacaoPercent,
    quantity: document.quantity,
    pickupDate: document.pickupDate,
    pickupTime: document.pickupTime,
    status: document.status,
    paymentStatus: document.paymentStatus,
    totalPrice: q.totalPriceCents / 100,
    subtotalCents: q.subtotalCents,
    discountCents: q.discountCents,
    discountBasisCents: q.discountBasisCents,
    discountPercent: q.discountPercent,
    totalPriceCents: q.totalPriceCents,
    individualPackagingPieces: q.individualPackagingPieces,
    individualPackagingFeeCents: q.individualPackagingFeeCents,
    orderLines: q.lines,
    orderLineCount: q.lines.length,
    orderItemCount: q.orderItemCount,
    ...(document.appliedPromoCodeLast4 === "MILY" && document.reviewCouponId == null ? { appliedPromoCodeLast4: "MILY" } : {}),
    ...(document.reviewCouponId
      ? {
          reviewCouponId: document.reviewCouponId,
          appliedPromoCodeLast4: document.appliedPromoCodeLast4,
        }
      : {}),
    ...(privateFields
      ? {
          id: document.$id || document.id,
          customerName: document.customerName,
          customerPhone: document.customerPhone,
          customerEmail: document.customerEmail,
          requestNote: document.requestNote || "",
          adminMemo: document.adminMemo || "",
          createdAt: document.createdAt,
          updatedAt: document.updatedAt,
        }
      : {}),
  };
}
export function parseRenewalProjection(value) {
  if (
    !value ||
    !isRenewalContract(value.contractVersion) ||
    !Array.isArray(value.orderLines) ||
    (Object.hasOwn(value, "almondGiftCouponVersion") && value.almondGiftCouponVersion !== 1)
  )
    invalid();
  const document = {
    ...value,
    orderLinesJson: JSON.stringify({
      version: 2,
      policyVersion: value.contractVersion,
      ...(Object.hasOwn(value, "almondGiftCouponVersion") ? { almondGiftCouponVersion: value.almondGiftCouponVersion } : {}),
      lines: value.orderLines,
      discountPercent: value.discountPercent,
    }),
  };
  const quote = readRenewalDocument(document);
  // The storage dollar column may be rounded, but these two DTOs emit exact dollars.
  if (value.appliedPromoCodeLast4 === "MILY" && value.reviewCouponId == null &&
      quote.lines.some(l => l.productId === ALMOND_GIFT_BOX_ID) && value.totalPrice !== quote.totalPriceCents / 100) invalid();
  return value;
}
