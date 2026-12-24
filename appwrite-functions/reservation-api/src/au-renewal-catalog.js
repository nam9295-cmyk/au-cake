import { ALMOND_GIFT_BOX_ID, RENEWAL_OFFERS } from "./au-renewal.js";
const card = (id, en, ko, href, offers, image = "") => ({
  id,
  en,
  ko,
  href,
  offers,
  image,
});
export const MENU_NAV = Object.freeze([
  { en: "Cakes", ko: "케이크", href: "/cakes" },
  { en: "Chocolate & Bites", ko: "초콜릿과 디저트", href: "/chocolates" },
  { en: "Gifts & Extras", ko: "선물과 소품", href: "/keepsakes" },
]);
export const RENEWAL_NAV = Object.freeze([
  ...MENU_NAV,
  { en: "Custom Cake", ko: "Custom Cake", href: "/custom-cakes" },
  { en: "Business", ko: "Business", href: "/business" },
]);
export const RENEWAL_CARDS = Object.freeze({
  cakes: [
    card(
      "pave",
      "Pavé Whole Cake",
      "파베 홀케이크",
      "/cakes/pave-chocolate-cake",
      ["pave-cake"],
      "/products/pave-chocolate-cake-sydney.webp",
    ),
    card(
      "gateau-loaf",
      "Signature Gâteau Loaf",
      "시그니처 갸또 로프 파운드",
      "/cakes/signature-gateau-au-chocolat",
      ["pound-cake"],
      "/products/signature-gateau-au-chocolat-sydney.webp",
    ),
    card(
      "brownie-whole",
      "Brownie Basque Whole Cake",
      "브라우니 바스크 홀케이크",
      "/cakes/brownie-cheesecake?form=whole",
      ["brownie-whole"],
      "/products/details/brownie-cheesecake/hero-1080.webp",
    ),
    card(
      "brownie-loaf",
      "Brownie Basque Loaf",
      "브라우니 바스크 로프 파운드",
      "/cakes/brownie-cheesecake?form=loaf",
      ["brownie-loaf"],
      "/products/renewal-photos/cheese-pound-hero.webp",
    ),
  ],
  chocolates: [
    card(
      "mochi",
      "Chocolate Mochi",
      "파베 모찌",
      "/chocolates/chocolate-mochi",
      ["mochi"],
      "/products/renewal-photos/mochi-hero-v2.webp",
    ),
    card(
      "almond",
      "Almond Chocolate",
      "아몬드초콜릿",
      "/chocolates/almond-chocoball",
      [
        "almond-chocoball-80g",
        "almond-triangle-60g",
        "almond-chocoball-6pack",
        "almond-triangle-6pack",
        "almond-chocoball-black-tub-2x80g",
        ALMOND_GIFT_BOX_ID,
      ],
      "/products/chocolates/almond-chocoball.webp",
    ),
    card(
      "pave-chocolate",
      "Pavé Chocolate · Heart Tin 100g",
      "파베초콜릿 · 하트 통 100g",
      "/chocolates/pave-chocolate",
      ["pave-chocolate-100g", "pave-six-plus-one"],
      "/products/renewal-photos/pave-heart-cutout.webp",
    ),
    card(
      "eiffel",
      "Eiffel Tower Chocolate",
      "에펠탑초콜릿",
      "/chocolates/eiffel-tower-chocolate",
      ["eiffel-tower-chocolate-6", "eiffel-six-plus-one"],
      "/products/chocolates/eiffel-tower-chocolate.webp",
    ),
  ],
  celebrate: [
    card(
      "christmas-gift-set",
      "Christmas Gift Set",
      "크리스마스 선물세트",
      "/cakes/christmas-gift-set",
      ["christmas-gift-set-1", "christmas-gift-set-10", "christmas-gift-set-20", "christmas-gift-set-30"],
      "/products/christmas-gift-set/studio-1-960.webp",
    ),
    card(
      "dot-cake",
      "Dot Cake",
      "닷케이크",
      "/cakes/dot-cake",
      ["dot-cake-1", "dot-cake-6", "dot-cake-12"],
      "/products/dot-cake/studio-1-960.webp",
    ),
    card(
      "lemon",
      "Lemon Cake",
      "레몬 케이크",
      "/cakes/lemon-cake",
      ["fresh-lemon-cupcakes-6", "fresh-lemon-cupcakes-8", "fresh-lemon-cupcakes-12", "fresh-lemon-cupcakes-16"],
      "/products/details/lemon/hero-1080.webp",
    ),
    card(
      "gateau-cupcakes",
      "Gâteau Cupcakes",
      "갸또쇼콜라컵케이크",
      "/cakes/chocolate-cupcakes",
      ["cupcake-half-dozen", "cupcake-dozen"],
      "/products/details/cupcakes/packaging-480.webp",
    ),
    card(
      "brownie-cupcakes",
      "Brownie Basque Cupcakes",
      "브라우니 바스크 컵케이크",
      "/cakes/brownie-cupcakes",
      ["brownie-cupcakes-6", "brownie-cupcakes-12"],
      "/products/renewal-photos/cheese-cupcake-hero.webp",
    ),
    card(
      "smore",
      "S’more Sticks",
      "스모어스틱",
      "/cakes/smore-stick",
      ["smore-6", "smore-12"],
      "/products/details/smore/packaging-480.webp",
    ),
    card(
      "smore-bouquet",
      "S’more Bouquet",
      "스모어 부케",
      "/cakes/smore-bouquet",
      ["smore-bouquet-1", "smore-bouquet-3", "smore-bouquet-5", "smore-bouquet-10"],
      "/products/smore-bouquet/studio-3-960.webp",
    ),
  ],
  keepsakes: [
    card("hogirl-keyring", "Hogirl Lucky Keyring", "호걸이 키링", "/keepsakes/hogirl-keyring",
      ["hogirl-keyring"], "/products/keepsakes/hogirl-keyring/studio-1-960.webp"),
    card("cotton-pouch", "Very Good Cotton Pouch", "천연 광목 복주머니 파우치", "/keepsakes/cotton-pouch",
      ["cotton-pouch"], "/products/keepsakes/cotton-pouch/studio-1-960.webp"),
  ],
});
// A style is a link to an existing card, never a second sales catalogue.
const cardById = new Map(Object.values(RENEWAL_CARDS).flat().map(c => [c.id, c]));
function style(id, en, ko) {
  const card = cardById.get(id);
  const offer = RENEWAL_OFFERS[card.offers[0]];
  return { card, en, ko, cents: offer.price, pieces: offer.pieces };
}
export const CAKE_FAMILIES = [
  { id: 'gateau', en: 'Signature Chocolate Gâteau', ko: '시그니처 초콜릿 갸또',
    styles: [style('pave', 'Round', '원형'), style('gateau-loaf', 'Loaf', '파운드'), style('gateau-cupcakes', 'Cupcakes', '컵케이크')] },
  { id: 'basque', en: 'Brownie Basque Cheesecake', ko: '브라우니 바스크 치즈케이크',
    styles: [style('brownie-whole', 'Round', '원형'), style('brownie-loaf', 'Loaf', '파운드')] },
];
export const cakeFamilyFor = id => CAKE_FAMILIES.find(f => f.styles.some(s => s.card.id === id));

// Merchandising only. Resolve saved lines and direct links against the original cards.
export const SMORE_STYLES = [cardById.get('smore'), cardById.get('smore-bouquet')];
const bites = [cardById.get('dot-cake'), cardById.get('lemon'), { ...SMORE_STYLES[0], en: 'S’mores', ko: '스모어' }];
export const DISPLAY_GROUPS = Object.freeze({
  cakes: CAKE_FAMILIES.map(({ id, en, ko, styles }) => ({ ...styles[0].card, id, en, ko })),
  chocolates: [...RENEWAL_CARDS.chocolates, ...bites],
  celebrate: bites,
  keepsakes: [cardById.get('christmas-gift-set'), ...RENEWAL_CARDS.keepsakes],
});
export function collectionHref(id) {
  if (cakeFamilyFor(id) || id === 'halloween-meringue' || id === 'brownie-cupcakes') return '/cakes';
  return DISPLAY_GROUPS.keepsakes.some(card => card.id === id) ? '/keepsakes' : '/chocolates';
}
function giftLink(id, en, ko) {
  const card = RENEWAL_CARDS.chocolates.find(c => c.offers.includes(id));
  return { id, en, ko, href: card.href + '?offer=' + id };
}
export const GIFT_LINKS = [
  giftLink(ALMOND_GIFT_BOX_ID, 'Almond Gift Box · 4 × 60g', '아몬드 선물박스 · 60g 4개'),
  giftLink('pave-six-plus-one', 'Pavé Chocolate · 5+1', '파베초콜릿 · 5+1'),
  giftLink('eiffel-six-plus-one', 'Eiffel Tower Chocolate · 5+1', '에펠탑초콜릿 · 5+1'),
];

// Retained after expiry so stored carts and order descriptions remain readable.
export const HALLOWEEN_MERINGUE_CARD = Object.freeze(card(
  "halloween-meringue", "Halloween Meringue Pops", "할로윈 머랭쿠키",
  "/cakes/halloween-meringue",
  ["halloween-meringue-3", "halloween-meringue-6", "halloween-meringue-12", "halloween-meringue-24"],
  "/products/halloween-meringue/1.webp",
));
export const HALLOWEEN_LAST_PICKUP = "2026-11-01";
// Final Sunday slot is 13:00 Sydney (UTC+11); exactly 24 hours before it.
export const HALLOWEEN_ORDER_DEADLINE = "2026-10-31T13:00:00+11:00";
export function halloweenMeringueAvailable(now = new Date()) {
  const timestamp = new Date(now).getTime();
  return Number.isFinite(timestamp) && timestamp <= Date.parse(HALLOWEEN_ORDER_DEADLINE);
}
export function isHalloweenMeringue(offerId) {
  return HALLOWEEN_MERINGUE_CARD.offers.includes(offerId);
}
export function renewalCardForPath(path, search = "") {
  path = path.replace(/\/+$/, "") || "/";
  const form = new URLSearchParams(search).get("form");
  return (
    [...Object.values(RENEWAL_CARDS).flat(), HALLOWEEN_MERINGUE_CARD]
      .find(
        (c) =>
          c.href.split("?")[0] === path &&
          (c.id === "brownie-loaf"
            ? form === "loaf"
            : c.id === "brownie-whole"
              ? form !== "loaf"
              : true),
      ) || null
  );
}
