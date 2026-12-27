// Current AU pricing; historical contracts keep their original sizes, options and prices.
import { ReservationApiError } from "./reservation-error.js";
export const ALMOND_GIFT_BOX_ID = 'almond-triangle-gift-4x60g';
export const ALMOND_SALE_START = '2026-11-28T20:46:43+11:00';
export const ALMOND_SALE_END = '2026-12-07T00:00:00+11:00';
export const ALMOND_GIFT_BOX_REGULAR_CENTS = 5000;
export const ALMOND_GIFT_BOX_SALE_CENTS = 4000;

const startsAt = Date.parse(ALMOND_SALE_START);
const endsAt = Date.parse(ALMOND_SALE_END);

export function isAlmondGiftSaleActive(now = new Date()) {
  const timestamp = now.getTime();
  return timestamp >= startsAt && timestamp < endsAt;
}

export function almondGiftBoxPriceCents(now = new Date()) {
  return isAlmondGiftSaleActive(now) ? ALMOND_GIFT_BOX_SALE_CENTS : ALMOND_GIFT_BOX_REGULAR_CENTS;
}

export const CHRISTMAS_GIFT_SET_SINGLE = "christmas-gift-set-1";
export const CHRISTMAS_GIFT_SET_START = "2026-12-13T00:00:00+11:00";
export const CHRISTMAS_GIFT_SET_END = "2026-12-21T00:00:00+11:00";
export const CHRISTMAS_GIFT_SET_PROMO_CENTS = 2200;

export function isChristmasGiftSetPromoActive(now = new Date()) {
  return now.getTime() >= Date.parse(CHRISTMAS_GIFT_SET_START) && now.getTime() < Date.parse(CHRISTMAS_GIFT_SET_END);
}

export const RENEWAL_CONTRACT = "au-renewal.2026-12.v4";
export const V3_CONTRACT = "au-renewal.2026-11.v3";
const OCTOBER_CONTRACT = "au-renewal.2026-10.v2";
const HISTORICAL_CONTRACT = "au-renewal.2026-10.v1";
export function isRenewalContract(value) {
  return value === RENEWAL_CONTRACT || value === V3_CONTRACT || value === OCTOBER_CONTRACT || value === HISTORICAL_CONTRACT;
}
export const RENEWAL_MAX_BYTES = 60000;
const fail = (code) => {
  throw new ReservationApiError(code, 400);
};
export function safeAmount(n) {
  if (!Number.isSafeInteger(n) || n < 0 || Object.is(n, -0))
    fail("ORDER_AMOUNT_OVERFLOW");
  return n;
}
// Node 16.0 lacks Object.hasOwn in the shared booking reminder code.
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const sum = (values) =>
  values.reduce((a, b) => safeAmount(a + safeAmount(b)), 0);
const offer = (name, price, pieces = 1, extra = {}) =>
  Object.freeze({ name, price, pieces, ...extra,
    ...(extra.sizes && { sizes: Object.freeze(extra.sizes) }),
    ...(extra.finishes && { finishes: Object.freeze(extra.finishes) }),
  });
// Keep the original product names, default dark chocolate and provisional
// cupcake options for byte-for-byte validation of November receipts.
const V3_OFFERS = Object.freeze({
  "fresh-lemon-cupcakes-6": offer("Lemon Cake · 6", 3600, 6, { family: "lemon" }),
  "fresh-lemon-cupcakes-8": offer("Lemon Cake · 8", 4500, 8, { family: "lemon" }),
  "fresh-lemon-cupcakes-12": offer("Lemon Cake · 12", 6500, 12, { family: "lemon" }),
  "fresh-lemon-cupcakes-16": offer("Lemon Cake · 16", 8500, 16, { family: "lemon" }),

  "halloween-meringue-3": offer("Halloween Meringue Pops · 3", 1200, 3, { family: "cookie" }),
  "halloween-meringue-6": offer("Halloween Meringue Pops · 6", 2300, 6, { family: "cookie" }),
  "halloween-meringue-12": offer("Halloween Meringue Pops · 12", 4500, 12, { family: "cookie" }),
  "halloween-meringue-24": offer("Halloween Meringue Pops · 24", 8500, 24, { family: "cookie" }),

  "pave-cake": offer("Pavé Whole Cake", 4500, 1, {
    family: "cake",
    sizes: { "4in": 4500, "6in": 7500, "8in": 10700, "10in": 15900 },
    chocolate: true,
  }),
  "pound-cake": offer("Signature Gâteau Loaf", 4500, 1, {
    family: "cake",
    finishes: {
      basic: 4500,
      "extra-chocolate": 5200,
      "vanilla-fresh-cream": 5500,
    },
  }),
  "brownie-whole": offer("Brownie Basque Whole Cake", 4900, 1, {
    family: "cake",
    sizes: { "4in": 4900, "6in": 8200, "8in": 11700, "10in": 16800 },
    cream: true,
  }),
  "brownie-loaf": offer("Brownie Basque Loaf", 5800, 1, {
    family: "cake",
    cream: true,
  }),
  "cookie-six": offer(
    "Levain Cookies · 3 Chocolate Chip + 3 Double Chocolate",
    null,
    6,
    { family: "cookie", newProduct: true },
  ),
  "cupcake-half-dozen": offer("Gâteau Cupcakes · 6", 3100, 6, {
    family: "cupcake",
    finishes: {
      basic: 3100,
      "vanilla-fresh-cream": 3600,
      "chocolate-buttercream": 4100,
    },
  }),
  "cupcake-dozen": offer("Gâteau Cupcakes · 12", 5500, 12, {
    family: "cupcake",
    finishes: {
      basic: 5500,
      "vanilla-fresh-cream": 6400,
      "chocolate-buttercream": 7300,
    },
  }),
  "brownie-cupcakes-6": offer("Brownie Basque Cupcakes · 6", 3600, 6, {
    family: "cupcake",
    provisional: true,
    finishes: { basic: 3600, "vanilla-fresh-cream": 4200 },
  }),
  "brownie-cupcakes-12": offer("Brownie Basque Cupcakes · 12", 6600, 12, {
    family: "cupcake",
    provisional: true,
    finishes: { basic: 6600, "vanilla-fresh-cream": 7800 },
  }),
  mochi: offer("Chocolate Mochi", null, 1, {
    family: "mochi",
    newProduct: true,
  }),
  "almond-chocoball-80g": offer("Almond Chocolate · 80g", 1200),
  "almond-triangle-60g": offer("Almond Chocolate · Triangle Box 60g", 1200, 1, { almondTriangle: true }),
  "almond-triangle-6pack": offer("Almond Chocolate · 6 Triangle Boxes × 60g (5+1)", 6000, 6, { almondTriangle: true, bundle: true }),
  [ALMOND_GIFT_BOX_ID]: offer("Almond Chocolate · Gift Box of 4 Triangle Boxes × 60g", ALMOND_GIFT_BOX_REGULAR_CENTS, 4, { almondTriangle: true }),
  "almond-chocoball-6pack": offer("Almond Chocolate · 80g × 6 (5+1)", 6000, 6, {
    bundle: true,
  }),
  "almond-chocoball-black-tub-2x80g": offer(
    "Almond Chocolate · Black Tub 2 × 80g",
    2500,
    2,
  ),
  "pave-chocolate-100g": offer("Pavé Chocolate · Heart Tin 100g", 1200),
  "pave-six-plus-one": offer("Pavé Chocolate · 100g × 6 (5+1)", 6000, 6, {
    bundle: true,
  }),
  "eiffel-tower-chocolate-6": offer(
    "Eiffel Tower Chocolate · 6 pieces",
    1000,
    6,
  ),
  "eiffel-six-plus-one": offer(
    "Eiffel Tower Chocolate · 6 packs / 36 pieces (5+1)",
    5000,
    36,
    { bundle: true },
  ),
  [CHRISTMAS_GIFT_SET_SINGLE]: offer("Christmas Gift Set · 1 Set", 2700, 1, { family: "christmas-gift-set", bulkOrder: true }),
  "christmas-gift-set-10": offer("Christmas Gift Set · 10 Sets", 20000, 10, { family: "christmas-gift-set", bulkOrder: true }),
  "christmas-gift-set-20": offer("Christmas Gift Set · 20 Sets", 40000, 20, { family: "christmas-gift-set", bulkOrder: true }),
  "christmas-gift-set-30": offer("Christmas Gift Set · 30 Sets", 60000, 30, { family: "christmas-gift-set", bulkOrder: true }),
  "smore-6": offer("S’more Sticks · 6", 2500, 6, { family: "smore" }),
  "smore-12": offer("S’more Sticks · 12", 4500, 12, { family: "smore" }),
  "hogirl-keyring": offer("Hogirl Lucky Keyring", 500, 1, { family: "keepsake", bulkOrder: true }),
  "cotton-pouch": offer("Very Good Cotton Pouch", 300, 1, { family: "keepsake", bulkOrder: true }),
  "dot-cake-1": offer("Dot Cake · Single", 650, 1, { family: "dot-cake", bulkOrder: true }),
  "dot-cake-6": offer("Dot Cake · Box of 6", 3600, 6, { family: "dot-cake", bulkOrder: true }),
  "dot-cake-12": offer("Dot Cake · Box of 12", 6900, 12, { family: "dot-cake", bulkOrder: true }),
  "smore-bouquet-1": offer("S’more Bouquet · 1 stick", 550, 1, { family: "smore-bouquet", bulkOrder: true }),
  "smore-bouquet-3": offer("S’more Bouquet · 3 sticks", 1500, 3, { family: "smore-bouquet", bulkOrder: true }),
  "smore-bouquet-5": offer("S’more Bouquet · 5 sticks", 2200, 5, { family: "smore-bouquet", bulkOrder: true }),
  "smore-bouquet-10": offer("S’more Bouquet · 10 sticks", 4000, 10, { family: "smore-bouquet", bulkOrder: true }),
  "addon-pave": offer("Pavé Chocolate · 100g", 1200, 1, { addon: true }),
  "addon-cream": offer("Separate Vanilla Cream · 100g box", 700, 1, {
    addon: true,
  }),
  "addon-almond": offer("Almond Chocolate · 80g", 1200, 1, { addon: true }),
  "addon-eiffel": offer("Eiffel Tower Chocolate · 6 pieces", 1000, 6, {
    addon: true,
  }),
});
export const RENEWAL_OFFERS = Object.freeze({
  ...V3_OFFERS,
  "pave-cake": offer("Signature Chocolate Gâteau · Round", 7500, 1, {
    family: "cake", sizes: { "6in": 7500, "8in": 10700 },
  }),
  "brownie-whole": offer("Brownie Basque Cheesecake · Round", 8200, 1, {
    family: "cake", sizes: { "6in": 8200, "8in": 11700 },
  }),
  // Keep the catalogue references for saved selections and discontinued links.
  "brownie-cupcakes-6": Object.freeze({ ...V3_OFFERS["brownie-cupcakes-6"], retired: true }),
  "brownie-cupcakes-12": Object.freeze({ ...V3_OFFERS["brownie-cupcakes-12"], retired: true }),
  [CHRISTMAS_GIFT_SET_SINGLE]: Object.freeze({ ...V3_OFFERS[CHRISTMAS_GIFT_SET_SINGLE], retired: true }),
  "christmas-gift-set-10": Object.freeze({ ...V3_OFFERS["christmas-gift-set-10"], retired: true }),
  "christmas-gift-set-20": Object.freeze({ ...V3_OFFERS["christmas-gift-set-20"], retired: true }),
  "christmas-gift-set-30": Object.freeze({ ...V3_OFFERS["christmas-gift-set-30"], retired: true }),
});
export function isKeepsake(id) {
  return RENEWAL_OFFERS[id]?.family === "keepsake";
}
export function isChristmasGiftSet(id) {
  return RENEWAL_OFFERS[id]?.family === "christmas-gift-set";
}

export function christmasGiftSetPriceCents(now = new Date()) {
  return isChristmasGiftSetPromoActive(now) ? CHRISTMAS_GIFT_SET_PROMO_CENTS : RENEWAL_OFFERS[CHRISTMAS_GIFT_SET_SINGLE].price;
}

// Bulk savings always compare to regular single sets, even during the launch.
export function christmasGiftSetPricing(id, now = new Date()) {
  if (!isChristmasGiftSet(id)) fail("INVALID_PRODUCT");
  const { pieces, price } = RENEWAL_OFFERS[id];
  const regular = pieces * RENEWAL_OFFERS[CHRISTMAS_GIFT_SET_SINGLE].price;
  const cents = id === CHRISTMAS_GIFT_SET_SINGLE ? christmasGiftSetPriceCents(now) : price;
  return { pieces, regular, cents, saving: regular - cents };
}

// Separate immutable whole-cake facts: never derive historical prices from active tables.
const HISTORICAL_WHOLE_SIZES = Object.freeze({
  "pave-cake": Object.freeze({ "6in": 7500, "8in": 10700, "10in": 15900 }),
  "brownie-whole": Object.freeze({ "6in": 8200, "8in": 11700, "10in": 16800 }),
});
function offerForPolicy(offerId, contractVersion) {
  if (contractVersion === RENEWAL_CONTRACT) {
    if (!hasOwn(RENEWAL_OFFERS, offerId)) return undefined;
    const offer = RENEWAL_OFFERS[offerId];
    return offer.retired ? undefined : offer;
  }
  if (!hasOwn(V3_OFFERS, offerId)) return undefined;
  const current = V3_OFFERS[offerId];
  if (contractVersion === V3_CONTRACT) return current;
  if (current.almondTriangle || ["smore-bouquet", "dot-cake", "christmas-gift-set", "keepsake"].includes(current.family)) return undefined;
  if (!hasOwn(HISTORICAL_WHOLE_SIZES, offerId)) return current;
  return {
    ...current,
    sizes: contractVersion === HISTORICAL_CONTRACT && offerId === "brownie-whole"
      ? { "6in": 8200, "8in": 11500, "10in": 15500 } : HISTORICAL_WHOLE_SIZES[offerId],
    ...(contractVersion === HISTORICAL_CONTRACT && offerId === "brownie-whole" ? { provisionalSizes: ["8in", "10in"] } : {}),
  };
}
const V3_TOPPINGS = Object.freeze({
  "pave-cake": Object.freeze({
    basic: Object.freeze({"4in":0,"6in":0,"8in":0,"10in":0}),
    "fresh-strawberries": Object.freeze({"4in":1000,"6in":1800,"8in":3000,"10in":4500}),
  }),
  "brownie-whole": Object.freeze({
    basic: Object.freeze({"4in":0,"6in":0,"8in":0,"10in":0}),
    "vanilla-fresh-cream": Object.freeze({"4in":500,"6in":1000,"8in":1500,"10in":2000}),
    "vanilla-fresh-cream-strawberries": Object.freeze({"4in":1500,"6in":2500,"8in":4000,"10in":6000}),
  }),
});
// The keys are the wire values. Both directions of the style picker and
// pricing use this same finite set. Each surcharge is the complete amount.
const plain = { "6in": 0, "8in": 0 };
const gateauBerries = { "6in": 1800, "8in": 3000 };
const WHOLE_TOPPINGS = {
  "pave-cake": {
    basic: plain,
    "fresh-strawberries": gateauBerries,
    "chocolate-buttercream": plain,
    "chocolate-buttercream-strawberries": gateauBerries,
    "chocolate-whipped-cream": plain,
    "chocolate-whipped-cream-strawberries": gateauBerries,
  },
  "brownie-whole": {
    basic: plain,
    "vanilla-fresh-cream": { "6in": 1000, "8in": 1500 },
    "vanilla-fresh-cream-strawberries": { "6in": 2500, "8in": 4000 },
  },
};
export function roundFinishes(offerId) {
  return hasOwn(WHOLE_TOPPINGS, offerId) ? Object.keys(WHOLE_TOPPINGS[offerId]) : [];
}
function toppingPrices(table, offerId, finish) {
  if (typeof offerId !== "string" || typeof finish !== "string" ||
      !hasOwn(table, offerId) || !hasOwn(table[offerId], finish)) fail("INVALID_FINISH");
  return table[offerId][finish];
}
export function wholeCakeToppingSurchargeCents(offerId, size, finish) {
  const prices = toppingPrices(WHOLE_TOPPINGS, offerId, finish);
  if (typeof size !== "string" || !hasOwn(prices, size)) fail("INVALID_SIZE");
  return prices[size];
}
export function decodeRoundFinish(offerId, finish) {
  toppingPrices(WHOLE_TOPPINGS, offerId, finish);
  const finishBase = finish === "fresh-strawberries" ? "basic" : finish.replace(/-strawberries$/, "");
  return { finishBase, strawberries: finishBase !== finish };
}
export function encodeRoundFinish(offerId, finishBase, strawberries) {
  if (typeof strawberries !== "boolean" || decodeRoundFinish(offerId, finishBase).strawberries)
    fail("INVALID_FINISH");
  if (!strawberries) return finishBase;
  const finish = finishBase === "basic" ? "fresh-strawberries" : finishBase + "-strawberries";
  toppingPrices(WHOLE_TOPPINGS, offerId, finish);
  return finish;
}
// Pavé and the other cakes have distinct stored IDs for the same vanilla finish.
const freshVanillaCream = ["Fresh Vanilla Cream", "프레쉬 바닐라 크림"];
const roundFinishLabels = {
  "chocolate-buttercream": ["Cacao Velvet Cream", "카카오 벨벳크림"],
  "chocolate-whipped-cream": freshVanillaCream,
  "vanilla-fresh-cream": freshVanillaCream,
};
const finishLabels = {
  ...roundFinishLabels,
  basic: ["Basic", "기본"],
  "fresh-strawberries": ["Fresh Strawberries", "딸기 추가"],
  "extra-chocolate": ["Extra Chocolate", "초콜릿 추가"],
};
export function renewalFinishName(finish, language = "en", offerId) {
  const ko = language === "ko";
  if (offerId && hasOwn(WHOLE_TOPPINGS, offerId)) {
    const { finishBase, strawberries } = decodeRoundFinish(offerId, finish);
    const base = finishBase === "basic"
      ? offerId === "pave-cake" ? ["Pavé Ganache", "파베 가나슈"] : ["Classic", "클래식"]
      : roundFinishLabels[finishBase];
    return base[ko ? 1 : 0] + (strawberries ? (ko ? " + 생딸기" : " + Fresh Strawberries") : "");
  }
  if (finish === "basic" && offerId && ["cake", "cupcake"].includes(RENEWAL_OFFERS[offerId]?.family))
    return ko ? "클래식" : "Classic";
  if (finish === "vanilla-fresh-cream-strawberries") return renewalFinishName(finish, language, "brownie-whole");
  if (finish === "chocolate-whipped-cream-strawberries" ||
      finish === "chocolate-buttercream-strawberries") return renewalFinishName(finish, language, "pave-cake");
  return finishLabels[finish]?.[ko ? 1 : 0] || finish;
}
export function renewalSizeName(size, language = "en") {
  if (size === "4in") return language === "ko" ? "미니 4인치 (약 10cm)" : "Mini 4 inch (approx. 10cm)";
  return size?.endsWith("in") ? `${size.slice(0,-2)}${language === "ko" ? "인치" : " inch"}` : size;
}
const AMANDE_FLAVOURS = Object.freeze([
  { id: "strawberry", en: "Strawberry", ko: "딸기", priceCents: 1000 },
  { id: "green_grape", en: "Green Grape", ko: "청포도", priceCents: 950 },
  { id: "mandarin", en: "Mandarin", ko: "귤", priceCents: 900 },
  { id: "amande", en: "Amande Chocolat", ko: "아망드", priceCents: 950 },
  { id: "butter_redbean", en: "Butter & Red Bean", ko: "앙버터", priceCents: 850 },
  { id: "nama_chocolate", en: "Nama Chocolate", ko: "생초콜릿", priceCents: 800 },
].map(Object.freeze));
// Receipts store flavourTotals positionally. Keep both six-flavour layouts
// intact, including zero-count keys, for exact historical replay.
const MANDARIN_FLAVOURS = Object.freeze(AMANDE_FLAVOURS.map(f =>
  f.id === "amande" ? Object.freeze({ id: "banana", en: "Banana", ko: "바나나", priceCents: 900 }) : f));
export const MOCHI_FLAVOURS = Object.freeze([
  ...MANDARIN_FLAVOURS.map(f => f.id === "mandarin"
    ? Object.freeze({ id: "mango", en: "Mango", ko: "망고", priceCents: 900 }) : f),
  Object.freeze({ id: "yakgwa", en: "Yakgwa", ko: "약과", priceCents: 850 }),
]);
function mochiFlavours(selection, storedOnly = false) {
  if (storedOnly) {
    const counts = selection.flavourCounts || {};
    if (hasOwn(counts, "amande")) return AMANDE_FLAVOURS;
    if (hasOwn(counts, "mandarin")) return MANDARIN_FLAVOURS;
  }
  return MOCHI_FLAVOURS;
}
// Presentation only. Never use this order for persisted flavourTotals or quote snapshots.
const MOCHI_PUBLIC_NAMES = Object.freeze({
  nama_chocolate: ["Original Pavé Chocolate", "오리지널 생초콜릿"],
  yakgwa: ["Yakgwa Pavé Chocolate", "약과 생초콜릿"],
  mango: ["Mango Pavé Chocolate", "망고 생초콜릿"],
  strawberry: ["Strawberry Pavé Chocolate", "딸기 생초콜릿"],
  green_grape: ["Green Grape Pavé Chocolate", "청포도 생초콜릿"],
  mandarin: ["Mandarin Pavé Chocolate", "만다린 생초콜릿"],
  banana: ["Banana Pavé Chocolate", "바나나 생초콜릿"],
  butter_redbean: ["Ang-Butter Pavé Chocolate", "앙버터 생초콜릿"],
  amande: ["Amande Chocolat", "아망드"],
});
export function mochiFlavourName(id, language = "en") {
  return MOCHI_PUBLIC_NAMES[id]?.[language === "ko" ? 1 : 0] || id;
}
export function renewalProductName(line, language = "en") {
  const product = RENEWAL_OFFERS[line.productId];
  if (line.policyVersion === RENEWAL_CONTRACT && line.productId === "addon-cream")
    return language === "ko" ? freshVanillaCream[1] + " 박스 · 100g" : freshVanillaCream[0] + " Box · 100g";
  if (line.policyVersion === RENEWAL_CONTRACT && language === "ko") {
    if (line.productId === "pave-cake") return "시그니처 초콜릿 갸또 · 원형";
    if (line.productId === "brownie-whole") return "브라우니 바스크 치즈케이크 · 원형";
  }
  if (isChristmasGiftSet(line.productId) && language === "ko") return `크리스마스 선물세트 · ${product.pieces}세트`;
  if (isKeepsake(line.productId) && language === "ko")
    return line.productId === "hogirl-keyring" ? "호걸이 키링" : "천연 광목 복주머니 파우치";
  if (product?.family === "dot-cake" && language === "ko") return `닷케이크 · ${product.pieces === 1 ? "1개" : product.pieces + "개 박스"}`;
  if (product?.family === "smore-bouquet" && language === "ko") return `스모어 부케 · ${product.pieces}개입`;
  if (line.productId === "almond-chocoball-6pack") return language === "ko" ? "아몬드 초콜릿 · 80g 파우치 5+1" : "Almond Chocolate · 6 Pouches × 80g (5+1)";
  return line.productId === "mochi" ? (language === "ko" ? "파베 모찌" : "Chocolate Mochi") : line.productName;
}
export const MOCHI_DISPLAY_FLAVOURS = Object.freeze([
  "nama_chocolate", "yakgwa", "strawberry", "green_grape", "mango", "banana", "butter_redbean",
].map(id => MOCHI_FLAVOURS.find(f => f.id === id)));
export const MOCHI_NAMES = Object.freeze(MOCHI_FLAVOURS.map((f) => f.en));
const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
const allowedFields = new Set([
  "lineId",
  "offerId",
  "quantity",
  "size",
  "finish",
  "chocolateType",
  "almondPackaging",
  "individualPackaging",
  "mode",
  "flavourCounts",
  "chocolateIcingCount",
  "parentLineId",
]);
export function normalizeRenewalLines(value, { storedOnly = false, contractVersion = RENEWAL_CONTRACT } = {}) {
  if (!isRenewalContract(contractVersion)) fail("UNSUPPORTED_CONTRACT");
  if (
    !Array.isArray(value) ||
    !value.length ||
    new TextEncoder().encode(JSON.stringify(value)).length > RENEWAL_MAX_BYTES
  )
    fail("INVALID_ORDER_LINE");
  const ids = new Set();
  const quantities = new Map();
  return value.map((input) => {
    if (
      !input ||
      Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).some((k) => !allowedFields.has(k))
    )
      fail("INVALID_ORDER_LINE");
    for (const field of [
      "lineId",
      "offerId",
      "size",
      "finish",
      "chocolateType",
      "almondPackaging",
      "mode",
      "parentLineId",
    ]) {
      if (
        (field === "lineId" ||
          field === "offerId" ||
          input[field] !== undefined) &&
        typeof input[field] !== "string"
      )
        fail("INVALID_ORDER_LINE");
    }
    if (!idPattern.test(input.lineId || "") || ids.has(input.lineId))
      fail("INVALID_LINE_ID");
    ids.add(input.lineId);
    const p = offerForPolicy(input.offerId, contractVersion);
    if (!p)
      fail("INVALID_PRODUCT");
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1)
      fail("INVALID_QUANTITY");
    const aggregate = safeAmount(
      (quantities.get(input.offerId) || 0) + input.quantity,
    );
    quantities.set(input.offerId, aggregate);
    if (!p.newProduct && !p.addon && p.family !== "smore" && !p.bulkOrder && aggregate > 5)
      fail("INVALID_QUANTITY");
    const line = {
      lineId: input.lineId,
      offerId: input.offerId,
      quantity: input.quantity,
    };
    const singleAlmond = input.offerId === "almond-chocoball-80g";
    const pouchAlmond = singleAlmond || input.offerId === "almond-chocoball-black-tub-2x80g";
    const legacyTriangle = storedOnly && singleAlmond && input.almondPackaging === "triangle-box";
    if (input.almondPackaging !== undefined && !(pouchAlmond && input.almondPackaging === "pouch") && !legacyTriangle) fail("INVALID_PACKAGING");
    if (pouchAlmond && (!storedOnly || input.almondPackaging !== undefined)) line.almondPackaging = input.almondPackaging ?? "pouch";
    if (p.sizes) {
      if (!hasOwn(p.sizes, input.size)) fail("INVALID_SIZE");
      line.size = input.size;
    } else if (input.size !== undefined) fail("INVALID_SIZE");
    const finish = input.finish ?? "basic";
    if (p.sizes && (contractVersion === RENEWAL_CONTRACT || contractVersion === V3_CONTRACT)) {
      toppingPrices(contractVersion === V3_CONTRACT ? V3_TOPPINGS : WHOLE_TOPPINGS, input.offerId, finish);
    } else if (
      p.finishes
        ? !hasOwn(p.finishes, finish)
        : p.cream
          ? !["basic", "vanilla-fresh-cream"].includes(finish)
          : finish !== "basic"
    )
      fail("INVALID_FINISH");
    line.finish = finish;
    if (p.family === "lemon") {
      const count = input.chocolateIcingCount === undefined ? 0 : input.chocolateIcingCount;
      if (!Number.isSafeInteger(count) || count < 0 || count > p.pieces) fail("INVALID_FINISH");
      line.chocolateIcingCount = count;
    } else if (input.chocolateIcingCount !== undefined) fail("INVALID_FINISH");
    if (contractVersion === V3_CONTRACT && input.offerId === "pave-cake" && input.chocolateType === "milk") fail("INVALID_CHOCOLATE_TYPE");
    if (
      input.chocolateType !== undefined &&
      (!["dark", "milk"].includes(input.chocolateType) ||
        !(
          p.chocolate ||
          (input.offerId === "pound-cake" && finish === "extra-chocolate")
        ))
    )
      fail("INVALID_CHOCOLATE_TYPE");
    if (
      p.chocolate ||
      (input.offerId === "pound-cake" && finish === "extra-chocolate")
    )
      line.chocolateType = input.chocolateType ?? "dark";
    if (
      input.individualPackaging !== undefined &&
      typeof input.individualPackaging !== "boolean"
    )
      fail("INVALID_PACKAGING");
    line.individualPackaging = input.individualPackaging === true;
    if (p.family === "mochi") {
      if (!["gift-four", "singles"].includes(input.mode))
        fail("INVALID_MOCHI_MODE");
      const counts = input.flavourCounts;
      const flavours = mochiFlavours(input, storedOnly);
      if (!counts || Object.getPrototypeOf(counts) !== Object.prototype ||
          Object.keys(counts).length !== flavours.length ||
          flavours.some(({ id }) => !hasOwn(counts, id) ||
            !Number.isSafeInteger(counts[id]) || counts[id] < 0))
        fail("INVALID_MOCHI_COUNTS");
      line.mode = input.mode;
      line.flavourCounts = Object.fromEntries(flavours.map(({ id }) => [id, counts[id]]));
      const count = sum(Object.values(line.flavourCounts));
      if ((input.mode === "gift-four" && count !== 4) || count === 0)
        fail("INVALID_MOCHI_COUNTS");
      if (input.mode === "singles" && input.quantity !== 1)
        fail("INVALID_QUANTITY");
      if (input.mode === "gift-four" && line.individualPackaging)
        fail("INVALID_PACKAGING");
    } else if (input.mode !== undefined || input.flavourCounts !== undefined)
      fail("INVALID_MOCHI_MODE");
    if (line.individualPackaging && !["mochi", "cupcake", "lemon"].includes(p.family))
      fail("INVALID_PACKAGING");
    if (p.addon) {
      const parent = value.find((l) => l.lineId === input.parentLineId);
      if (!parent || RENEWAL_OFFERS[parent.offerId]?.family !== "cake")
        fail("INVALID_ADDON_PARENT");
      line.parentLineId = input.parentLineId;
    } else if (input.parentLineId !== undefined) fail("INVALID_ADDON_PARENT");
    return line;
  });
}
function isSaleGift(line) {
  return line.productId === ALMOND_GIFT_BOX_ID && line.unitPriceCents === ALMOND_GIFT_BOX_SALE_CENTS;
}
export function priceRenewalOrder(
  value,
  { localPreview = false, reviewCoupon, familyDiscount, contractVersion = RENEWAL_CONTRACT, storedOnly = false, now = new Date(), storedGiftBoxPriceCents, storedChristmasGiftSetPriceCents, legacyStoredFamilyGift = false } = {},
) {
  if (!isRenewalContract(contractVersion)) fail("UNSUPPORTED_CONTRACT");
  const normalized = normalizeRenewalLines(value, { storedOnly, contractVersion });
  const base = normalized.map((selection) => {
    const p = offerForPolicy(selection.offerId, contractVersion);
    const provisional =
      p.provisional === true ||
      p.provisionalSizes?.includes(selection.size) === true;
    if (provisional && !localPreview) fail("PROVISIONAL_PRICE");
    let unitPriceCents = p.sizes
      ? p.sizes[selection.size]
      : p.finishes
        ? p.finishes[selection.finish]
        : p.price;
    if (p.sizes && contractVersion === RENEWAL_CONTRACT)
      unitPriceCents += wholeCakeToppingSurchargeCents(selection.offerId, selection.size, selection.finish);
    else if (p.sizes && contractVersion === V3_CONTRACT)
      unitPriceCents += V3_TOPPINGS[selection.offerId][selection.finish][selection.size];
    else if (p.cream && selection.finish === "vanilla-fresh-cream")
      unitPriceCents += 1000;
    if (selection.offerId === CHRISTMAS_GIFT_SET_SINGLE) {
      unitPriceCents = storedOnly ? storedChristmasGiftSetPriceCents : christmasGiftSetPriceCents(now);
      if (![p.price, CHRISTMAS_GIFT_SET_PROMO_CENTS].includes(unitPriceCents)) fail("INVALID_STORED_ORDER");
    }
    if (selection.offerId === ALMOND_GIFT_BOX_ID) {
      unitPriceCents = storedOnly ? storedGiftBoxPriceCents : almondGiftBoxPriceCents(now);
      if (![ALMOND_GIFT_BOX_REGULAR_CENTS, ALMOND_GIFT_BOX_SALE_CENTS].includes(unitPriceCents)) fail("INVALID_STORED_ORDER");
    }
    if (p.family === "lemon") unitPriceCents += selection.chocolateIcingCount * 50;
    let physicalQuantity = safeAmount(p.pieces * selection.quantity);
    let flavourTotals = [];
    if (p.family === "mochi") {
      const flavours = mochiFlavours(selection, storedOnly);
      unitPriceCents = sum(flavours.map(({ id, priceCents }) =>
        safeAmount(selection.flavourCounts[id] * priceCents)));
      flavourTotals = flavours.map(({ id }) =>
        safeAmount(selection.flavourCounts[id] * selection.quantity));
      physicalQuantity = sum(flavourTotals);
    }
    if (unitPriceCents === null) fail("PRICE_UNAVAILABLE");
    const subtotalCents = safeAmount(unitPriceCents * selection.quantity);
    return {
      selection,
      productId: selection.offerId,
      quantity: selection.quantity,
      productName: p.name,
      unitPriceCents,
      subtotalCents,
      physicalQuantity,
      flavourTotals,
      priceStatus: provisional ? "provisional" : "confirmed",
      policyVersion: contractVersion,
      individualPackaging: selection.individualPackaging,
      individualPackagingPieces: selection.individualPackaging
        ? physicalQuantity
        : 0,
      packagingUnitCents: selection.individualPackaging ? 50 : 0,
      packagingMode:
        p.family === "mochi" && selection.mode === "gift-four"
          ? "gift4"
          : selection.individualPackaging
            ? "individual"
            : "standard",
      giftBoxCount:
        p.family === "mochi" && selection.mode === "gift-four"
          ? selection.quantity
          : 0,
      discountPercent: p.addon ? 5 : 0,
      discountCents: p.addon ? safeAmount(subtotalCents / 20) : 0,
      individualPackagingFeeCents: 0,
      totalPriceCents: 0,
    };
  });
  // Free individual packaging at AUD 100 of selected cupcakes and lemon cakes combined, before discounts.
  const eligibleSubtotal = sum(
    base
      .filter(
        (l) =>
          l.individualPackaging &&
          ["cupcake", "lemon"].includes(offerForLine(l).family),
      )
      .map((l) => l.subtotalCents),
  );
  const alwaysExcluded = line => isChristmasGiftSet(line.productId) || isKeepsake(line.productId);
  // Existing review/manual coupons apply only to ordinary eligible products, never bundles/addons/mochi/smore.
  const eligible = base.filter((l) => {
    const p = offerForLine(l);
    return (
      !p.addon && !p.bundle && !["mochi", "smore", "cookie"].includes(p.family) &&
      !isSaleGift(l) && !alwaysExcluded(l)
    );
  });
  let discountBasisCents = 0;
  let excludesSaleGift = false;
  if (familyDiscount) {
    if (reviewCoupon || (contractVersion !== RENEWAL_CONTRACT && contractVersion !== V3_CONTRACT)) fail("PROMO_CODE_INVALID");
    // Start at each eligible food line’s net price (including any add-on
    // savings); packaging is calculated separately. Round once per order.
    const includeLegacyAlmond = storedOnly && legacyStoredFamilyGift;
    const eligibleFood = base.filter(line =>
      !alwaysExcluded(line) && (includeLegacyAlmond || !isSaleGift(line)));
    if (!eligibleFood.length) fail("PROMO_CODE_INVALID");
    // The historical reader flag is specific to the almond sale receipt.
    excludesSaleGift = !includeLegacyAlmond && base.some(isSaleGift);
    const ranked = eligibleFood.map(line => {
      const net = safeAmount(line.subtotalCents - line.discountCents);
      return { line, net, floor: Number(BigInt(net) / 10n), remainder: net % 10 };
    }).sort((a, b) => b.remainder - a.remainder || (a.line.selection.lineId < b.line.selection.lineId ? -1 : 1));
    discountBasisCents = sum(ranked.map(r => r.net));
    const left = familyDiscount(discountBasisCents) - sum(ranked.map(r => r.floor));
    ranked.forEach(({ line, floor }, i) => {
      line.discountPercent = 10;
      line.discountCents = safeAmount(line.discountCents + floor + (i < left ? 1 : 0));
    });
  } else if (reviewCoupon) {
    if (![5, 10].includes(reviewCoupon.rewardPercent) || !eligible.length)
      fail("PROMO_CODE_INVALID");
    discountBasisCents = sum(eligible.map((l) => l.subtotalCents));
    const totalDiscount = Math.round(
      safeAmount(discountBasisCents * reviewCoupon.rewardPercent) / 100,
    );
    let allocated = 0;
    const ranked = eligible
      .map((l) => {
        const numerator = safeAmount(
          l.subtotalCents * reviewCoupon.rewardPercent,
        );
        l.discountCents = Math.floor(numerator / 100);
        l.discountPercent = reviewCoupon.rewardPercent;
        allocated += l.discountCents;
        return { l, remainder: numerator % 100 };
      })
      .sort(
        (a, b) =>
          b.remainder - a.remainder ||
          a.l.selection.lineId.localeCompare(b.l.selection.lineId),
      );
    for (let i = 0; i < totalDiscount - allocated; i++)
      ranked[i].l.discountCents++;
  }
  const lines = base.map((l) => {
    const p = offerForLine(l);
    l.individualPackagingFeeCents =
      l.individualPackaging &&
      !(["cupcake", "lemon"].includes(p.family) && eligibleSubtotal >= 10000)
        ? safeAmount(l.physicalQuantity * 50)
        : 0;
    l.totalPriceCents = safeAmount(
      l.subtotalCents - l.discountCents + l.individualPackagingFeeCents,
    );
    return l;
  });
  const subtotalCents = sum(lines.map((l) => l.subtotalCents)),
    discountCents = sum(lines.map((l) => l.discountCents));
  const individualPackagingFeeCents = sum(
    lines.map((l) => l.individualPackagingFeeCents),
  );
  return {
    version: 2,
    ...(excludesSaleGift ? { almondGiftCouponVersion: 1 } : {}),
    policyVersion: contractVersion,
    lines,
    subtotalCents,
    discountCents,
    discountBasisCents,
    discountPercent: familyDiscount ? 10 : reviewCoupon?.rewardPercent ?? 0,
    individualPackagingFeeCents,
    individualPackagingPieces: sum(
      lines.map((l) => l.individualPackagingPieces),
    ),
    totalPriceCents: safeAmount(
      subtotalCents - discountCents + individualPackagingFeeCents,
    ),
    orderItemCount: sum(lines.map((l) => l.quantity)),
  };
}
function offerForLine(line) {
  return offerForPolicy(line.productId, line.policyVersion);
}
// Read-only presentation: never serialize these labels back into order snapshots.
export function renewalLineSummary(line, { lines = [], language = "en" } = {}) {
  const s = line.selection;
  const p = RENEWAL_OFFERS[s.offerId];
  const ko = language === "ko";
  const money = cents => `AUD ${(cents / 100).toFixed(2)}`;
  const details = [renewalProductName(line, language)];
  if (s.mode) {
    const gift = s.mode === "gift-four";
    details.push(gift
      ? `${ko ? "4구 선물박스" : "4-piece gift box"} ×${line.quantity}${line.quantity > 1 ? ` (${line.physicalQuantity}${ko ? "개" : " pieces"})` : ""}`
      : `${ko ? "단품" : "Singles"} · ${line.physicalQuantity}${ko ? "개" : " pieces"}`);
    const composition = mochiFlavours(s, true)
      .filter(({ id }) => s.flavourCounts[id] > 0)
      .map(({ id }) => `${mochiFlavourName(id, language).replace(ko ? " 생초콜릿" : " Pavé Chocolate", "")} ×${s.flavourCounts[id]}`)
      .join(" / ");
    details.push((gift && line.quantity > 1 ? (ko ? "박스당: " : "Each box: ") : "") + composition);
  } else {
    if (p.family === "lemon") details.push(ko
      ? `레몬 아이싱 ${p.pieces - s.chocolateIcingCount}개 / 다크 초콜릿 ${s.chocolateIcingCount}개 (박스당)`
      : `Lemon icing ${p.pieces - s.chocolateIcingCount} / Dark chocolate ${s.chocolateIcingCount} per box`);
    const currentCake = line.policyVersion === RENEWAL_CONTRACT && ["cake", "cupcake"].includes(p.family);
    const finish = currentCake ? renewalFinishName(s.finish, language, s.offerId)
      : s.finish === "basic" ? null : renewalFinishName(s.finish, language);
    details.push(renewalSizeName(s.size, language), finish,
      s.chocolateType ? (s.chocolateType === "milk" ? (ko ? "밀크" : "Milk") : (ko ? "다크" : "Dark")) : null,
      `×${line.quantity}`, line.physicalQuantity > line.quantity ? (isChristmasGiftSet(s.offerId) ? `${line.physicalQuantity}${ko ? "세트" : " sets"}` : `${line.physicalQuantity} pieces`) : null);
  }
  if (s.almondPackaging) details.push(almondPackagingName(s.almondPackaging, language));
  if (s.parentLineId) {
    const index = lines.findIndex(parent => parent.selection?.lineId === s.parentLineId);
    const parent = lines[index];
    details.push(parent ? `${ko ? "연결 상품" : "For item"} ${index + 1}: ${renewalProductName(parent, language)}${parent.selection.size ? `, ${renewalSizeName(parent.selection.size, language)}` : ""}` : (ko ? "케이크 추가상품" : "Cake add-on"));
  }
  if (line.individualPackaging) details.push(
    `${ko ? "개별포장" : "Individual packaging"}: ${line.individualPackagingPieces}${ko ? "개" : " pieces"} (${line.individualPackagingFeeCents === 0 ? (ko ? "무료" : "FREE") : money(line.individualPackagingFeeCents)})`,
  );
  details.push(money(line.totalPriceCents));
  return details.filter(Boolean).join(" · ");
}

export function almondPackagingName(value, language = "en") {
  return value === "triangle-box" ? (language === "ko" ? "삼각박스" : "Triangle box") : (language === "ko" ? "파우치" : "Pouch");
}
