export const RENEWAL_PICKUP_POLICY_VERSION: "au-renewal-pickup.2026-10-14.v2";
export const RENEWAL_PICKUP_SCHEDULE: Readonly<{
  timezone: "Australia/Sydney";
  intervalMinutes: 15;
  specialWindows: readonly Readonly<{
    startDate: string;
    endDate: string;
    open: string;
    close: string;
    notice: Readonly<Record<"en" | "ko", string>>;
  }>[];
  closureWindows: readonly Readonly<{
    startDate: string;
    endDate: string;
    notice: Readonly<Record<"en" | "ko", string>>;
  }>[];
  weekdays: Readonly<Record<number, Readonly<{ open: string; close: string }>>>;
}>;
export function activeAuClosureWindow(dateOrNow?: Date | string): Readonly<{
  startDate: string;
  endDate: string;
  notice: Readonly<Record<"en" | "ko", string>>;
}> | null;
export interface RenewalServicePolicy {
  closedDates?: readonly string[];
  closedIntervals?: Readonly<
    Record<string, readonly { start: string; end: string }[]>
  >;
}
export function renewalServiceSlots(
  date: string,
  policy?: RenewalServicePolicy,
): string[];
export function isRenewalServiceTime(
  date: string,
  time: string,
  policy?: RenewalServicePolicy,
): boolean;
export function renewalPickupCopy(language?: "en" | "ko"): {
  hours: string;
  driver: string;
};
