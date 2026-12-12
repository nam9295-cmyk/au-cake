import { mochiStartingPrice } from "./mochi-price";
import { getCustomCakeMenuCards } from './custom-cake-menu';
import { RENEWAL_CARDS } from "../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import { RENEWAL_OFFERS } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import type { Language } from "./i18n";
export type HomeCollectionId = "whole" | "sharing" | "chocolates";
export interface HomeProduct {
  id: string;
  name: string;
  description: string;
  image: string;
  imageAlt: string;
  price: string;
  href: string | null;
  comingSoon?: boolean;
}
export function getAuHomeCollections(language: Language) {
  return (["cakes", "chocolates", "celebrate"] as const).map((category) => ({
    id: (
      {
        cakes: "whole",
        chocolates: "chocolates",
        celebrate: "sharing",
      } as const
    )[category],
    label: {
      cakes: "Cake & Bake",
      chocolates: "Chocolate",
      celebrate: "Small Bites",
    }[category],
    products: RENEWAL_CARDS[category].map((card) => ({
      id: card.id,
      name: language === "ko" ? card.ko : card.en,
      description: "",
      image: card.image,
      imageAlt: language === "ko" ? card.ko : card.en,
      href: card.href,
      price:
        card.id === "mochi"
          ? mochiStartingPrice(language)
          : RENEWAL_OFFERS[card.offers[0]].price === null ||
              RENEWAL_OFFERS[card.offers[0]].provisional
            ? ""
            : `AUD ${(RENEWAL_OFFERS[card.offers[0]].price! / 100).toFixed(2)}`,
    })),
  }));
}
export function getAuHomeBest(language: Language) {
  const collections = getAuHomeCollections(language);
  const mochi = collections[1].products.find((product) => product.id === "mochi")!;
  return [mochi, ...collections[0].products.slice(0, 3)];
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
