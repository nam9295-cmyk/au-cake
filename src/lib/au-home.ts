import { mochiStartingPrice } from "./mochi-price";
import { getCustomCakeMenuCards } from './custom-cake-menu';
import { RENEWAL_CARDS } from "../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import { christmasGiftSetPricing, RENEWAL_OFFERS } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import type { Language } from "./i18n";
export type HomeCollectionId = "whole" | "sharing" | "chocolates" | "keepsakes";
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

export function getAuHomeCollections(language: Language, now = new Date()) {
  return (["cakes", "chocolates", "celebrate", "keepsakes"] as const).map((category) => ({
    id: (
      {
        cakes: "whole",
        chocolates: "chocolates",
        celebrate: "sharing",
        keepsakes: "keepsakes",
      } as const
    )[category],
    label: {
      cakes: "Cake & Bake",
      chocolates: "Chocolate",
      celebrate: "Small Bites",
      keepsakes: language === "ko" ? "굿즈 · 소품" : "Keepsakes",
    }[category],
    products: RENEWAL_CARDS[category].map((card) => ({
      id: card.id,
      name: language === "ko" ? card.ko : card.en,
      description: "",
      image: card.image,
      imageAlt: language === "ko" ? card.ko : card.en,
      href: card.href,
      ...homePrice(card.id, card.offers[0], language, now),
    })),
  }));
}
export function getAuHomeBest(language: Language, now = new Date()): HomeProduct[] {
  const collections = getAuHomeCollections(language, now);
  const gift = collections[2].products.find(product => product.id === "christmas-gift-set")!;
  const mochi = collections[1].products.find((product) => product.id === "mochi")!;
  return [gift, mochi, ...collections[0].products.slice(0, 2)];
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
