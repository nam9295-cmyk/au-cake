export interface RenewalCard {
  id: string;
  en: string;
  ko: string;
  href: string;
  offers: string[];
  image: string;
}
export const RENEWAL_NAV: readonly { en: string; ko: string; href: string }[];
export const RENEWAL_CARDS: Readonly<
  Record<"cakes" | "chocolates" | "celebrate" | "keepsakes", RenewalCard[]>
>;
export function renewalCardForPath(
  path: string,
  search?: string,
): RenewalCard | null;

export const HALLOWEEN_MERINGUE_CARD: RenewalCard;
export const HALLOWEEN_LAST_PICKUP: string;
export const HALLOWEEN_ORDER_DEADLINE: string;
export function halloweenMeringueAvailable(now?: Date | string | number): boolean;
export function isHalloweenMeringue(offerId: string): boolean;

export interface CakeStyle { card: RenewalCard; en: string; ko: string; cents: number; pieces: number }
export interface CakeFamily { id: string; en: string; ko: string; styles: CakeStyle[] }
export const CAKE_FAMILIES: readonly CakeFamily[];
export function cakeFamilyFor(id: string): CakeFamily | undefined;

export const MENU_NAV: readonly { en: string; ko: string; href: "/cakes" | "/chocolates" | "/keepsakes" }[];
export const DISPLAY_GROUPS: typeof RENEWAL_CARDS;
export const SMORE_STYLES: readonly RenewalCard[];
export const GIFT_LINKS: readonly { id: string; en: string; ko: string; href: string }[];
export function collectionHref(id: string): string;
