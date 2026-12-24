import { mochiStartingPrice } from "./mochi-price";
import { getCustomCakeMenuCards } from './custom-cake-menu';
import { CAKE_FAMILIES, DISPLAY_GROUPS, GIFT_LINKS, MENU_NAV, type RenewalCard } from "../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import { ALMOND_GIFT_BOX_ID, almondGiftBoxPriceCents, christmasGiftSetPricing, RENEWAL_OFFERS } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { stylePrice } from "../features/au-checkout/cake-options";
import type { Language } from "./i18n";
export type HomeCollectionId = "whole" | "chocolates" | "keepsakes";
export interface HomeProduct {
  id: string;
  name: string;
  description: string;
  image: string;
  imageAlt: string;
  price: string;
  regularPrice?: string;
  href: string | null;
  comingSoon?: boolean;
}
const aud = (cents: number) => `AUD ${(cents / 100).toFixed(2)}`;

function homePrice(id: string, offer: string, language: Language, now: Date) {
  if (id === "mochi") return { price: mochiStartingPrice(language) };
  if (id === "christmas-gift-set") {
    const { cents, regular, saving } = christmasGiftSetPricing(offer, now);
    return { price: aud(cents), regularPrice: saving ? aud(regular) : undefined };
  }
  const { price, provisional } = RENEWAL_OFFERS[offer];
  return { price: price === null || provisional ? "" : aud(price) };
}

function homeProduct(card: RenewalCard, language: Language, now: Date): HomeProduct {
  const family = CAKE_FAMILIES.find(f => f.id === card.id);
  return {
    id: card.id, name: card[language], description: "",
    image: card.image, imageAlt: card[language], href: card.href,
    ...(family ? { price: stylePrice(family.styles[0], language) } : homePrice(card.id, card.offers[0], language, now)),
  };
}

export function getAuHomeCollections(language: Language, now = new Date()) {
  const groups = { "/cakes": "whole", "/chocolates": "chocolates", "/keepsakes": "keepsakes" } as const;
  return MENU_NAV.map(link => ({
    id: groups[link.href],
    label: link[language],
    products: DISPLAY_GROUPS[link.href.slice(1) as keyof typeof DISPLAY_GROUPS].map(card => homeProduct(card, language, now)),
  }));
}

export function getAuHomeBest(language: Language, now = new Date()): HomeProduct[] {
  const rounds = ["gateau", "basque"].map(id => {
    const family = CAKE_FAMILIES.find(f => f.id === id)!;
    const round = family.styles[0];
    const name = family[language] + " · " + round[language];
    return { ...homeProduct(round.card, language, now), name, imageAlt: name, price: stylePrice(round, language) };
  });
  const mochi = DISPLAY_GROUPS.chocolates.find(card => card.id === "mochi")!;
  const gift = GIFT_LINKS.find(link => link.id === ALMOND_GIFT_BOX_ID)!;
  return [...rounds, homeProduct(mochi, language, now), {
    id: gift.id, name: gift[language], description: "", href: gift.href, price: aud(almondGiftBoxPriceCents(now)),
    image: "/products/almond/gift-set-960.webp", imageAlt: gift[language],
  }];
}

export function getAuHomeCustomCollections(language: Language) {
  const products = getCustomCakeMenuCards(language);
  return (["custom-cake", "private-class"] as const).map(kind => ({
    id: kind,
    label: kind === "custom-cake"
      ? language === "ko" ? "커스텀 케이크" : "Custom Cakes"
      : language === "ko" ? "프라이빗 클래스" : "Private Classes",
    products: products.filter(product => product.kind === kind),
  }));
}
