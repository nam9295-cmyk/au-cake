export const RENEWAL_CONTRACT: "au-renewal.2026-12.v4";
export const V3_CONTRACT: "au-renewal.2026-11.v3";
export function isRenewalContract(value: unknown): boolean;
export const RENEWAL_MAX_BYTES: number;
export interface RenewalSelection {
  lineId: string;
  offerId: string;
  quantity: number;
  size?: string;
  finish?: string;
  chocolateType?: string;
  almondPackaging?: "pouch" | "triangle-box";
  individualPackaging?: boolean;
  mode?: string;
  flavourCounts?: MochiCounts;
  chocolateIcingCount?: number;
  parentLineId?: string;
}
export interface RenewalOffer {
  name: string;
  price: number | null;
  pieces: number;
  family?: string;
  sizes?: Record<string, number>;
  finishes?: Record<string, number>;
  cream?: boolean;
  chocolate?: boolean;
  newProduct?: boolean;
  provisional?: boolean;
  retired?: boolean;
  provisionalSizes?: string[];
  addon?: boolean;
  bundle?: boolean;
  bulkOrder?: boolean;
  almondTriangle?: boolean;
}
export interface RenewalLine {
  selection: RenewalSelection;
  productId: string;
  quantity: number;
  productName: string;
  unitPriceCents: number;
  subtotalCents: number;
  physicalQuantity: number;
  flavourTotals: number[];
  priceStatus: string;
  policyVersion: string;
  individualPackaging: boolean;
  individualPackagingPieces: number;
  individualPackagingFeeCents: number;
  packagingUnitCents: number;
  packagingMode: string;
  giftBoxCount: number;
  discountPercent: number;
  discountCents: number;
  totalPriceCents: number;
}
export interface RenewalQuote {
  version: 2;
  almondGiftCouponVersion?: 1;
  policyVersion: string;
  lines: RenewalLine[];
  subtotalCents: number;
  discountCents: number;
  discountBasisCents: number;
  discountPercent: number;
  individualPackagingFeeCents: number;
  individualPackagingPieces: number;
  totalPriceCents: number;
  orderItemCount: number;
}
export const RENEWAL_OFFERS: Readonly<Record<string, RenewalOffer>>;
export type MochiFlavourId = "strawberry" | "green_grape" | "mango" | "yakgwa" | "banana" | "butter_redbean" | "nama_chocolate";
export type MochiCounts = Record<MochiFlavourId, number>;
export const MOCHI_FLAVOURS: readonly Readonly<{ id: MochiFlavourId; en: string; ko: string; priceCents: number }>[];
export const MOCHI_NAMES: readonly string[];
export function safeAmount(n: number): number;
export function normalizeRenewalLines(value: unknown, options?: { storedOnly?: boolean; contractVersion?: string }): RenewalSelection[];
export function priceRenewalOrder(
  value: unknown,
  options?: {
    localPreview?: boolean;
    storedOnly?: boolean;
    now?: Date;
    storedGiftBoxPriceCents?: number;
    storedChristmasGiftSetPriceCents?: number;
    /** Historical reader only; ignored unless storedOnly is true. */
    legacyStoredFamilyGift?: boolean;
    reviewCoupon?: { rewardPercent: number };
    familyDiscount?: (eligibleCents: number) => number;
    contractVersion?: string;
  },
): RenewalQuote;
export function renewalLineSummary(line: RenewalLine, options?: { lines?: RenewalLine[]; language?: string }): string;

export const MOCHI_DISPLAY_FLAVOURS: typeof MOCHI_FLAVOURS;
export function mochiFlavourName(id: string, language?: string): string;
export function renewalProductName(line: { productId: string; productName: string; policyVersion?: string }, language?: string): string;

export function wholeCakeToppingSurchargeCents(offerId: string, size: string, finish: string): number;
export function encodeRoundFinish(offerId: string, finishBase: string, strawberries: boolean): string;
export function decodeRoundFinish(offerId: string, finish: string): { finishBase: string; strawberries: boolean };
export function renewalFinishName(finish: string, language?: string, offerId?: string): string;
export function renewalSizeName(size: string | undefined, language?: string): string | undefined;

export function almondPackagingName(value: string, language?: string): string;

export const CHRISTMAS_GIFT_SET_SINGLE: 'christmas-gift-set-1';
export const CHRISTMAS_GIFT_SET_START: string;
export const CHRISTMAS_GIFT_SET_END: string;
export const CHRISTMAS_GIFT_SET_PROMO_CENTS: number;
export function isKeepsake(id: string): boolean;
export function isChristmasGiftSet(id: string): boolean;
export function isChristmasGiftSetPromoActive(now?: Date): boolean;
export function christmasGiftSetPriceCents(now?: Date): number;
export function christmasGiftSetPricing(id: string, now?: Date): { pieces: number; regular: number; cents: number; saving: number };

export const ALMOND_GIFT_BOX_ID: 'almond-triangle-gift-4x60g';
export const ALMOND_SALE_START: string;
export const ALMOND_SALE_END: string;
export const ALMOND_GIFT_BOX_REGULAR_CENTS: number;
export const ALMOND_GIFT_BOX_SALE_CENTS: number;
export function isAlmondGiftSaleActive(now?: Date): boolean;
export function almondGiftBoxPriceCents(now?: Date): number;
export function roundFinishes(offerId: string): string[];
