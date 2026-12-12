import { isHalloweenMeringue, halloweenMeringueAvailable, HALLOWEEN_LAST_PICKUP } from "./au-renewal-catalog.js";
import {
  isRenewalServiceTime,
  renewalServiceSlots,
} from "./au-renewal-pickup-policy.js";
import {
  fail,
  isValidDateValue,
  zonedTimestamp,
  sydneyDateValue,
  zonedDateParts,
  addDaysToDateValue,
} from "./reservation-input-policy.js";
export const RENEWAL_PREORDER_DATE = "2026-10-16";
export { sydneyDateValue };
// D02 resolved: approved hours are fixed; activation flags do not redefine the schedule.
function validatePickupTiming(
  lines,
  date,
  time,
  now,
  { preordersEnabled = false } = {},
) {
  if (
    !isValidDateValue(date) ||
    typeof time !== "string" ||
    !/^\d{2}:\d{2}$/.test(time)
  )
    fail("INVALID_PICKUP_DATE");
  const instant = zonedTimestamp(date, time),
    timestamp = new Date(now).getTime();
  if (instant === null || !Number.isFinite(timestamp))
    fail("INVALID_PICKUP_DATE");
  const seasonal = lines.some((l) => isHalloweenMeringue(l.offerId));
  if (seasonal && (!halloweenMeringueAvailable(now) || date > HALLOWEEN_LAST_PICKUP))
    fail("SEASONAL_PRODUCT_ENDED");
  if (seasonal && instant - timestamp < 86400000) fail("PICKUP_TIME_TOO_SOON");
  const fresh = lines.some((l) => ["mochi", "cookie-six"].includes(l.offerId));
  if (
    fresh &&
    (!preordersEnabled || sydneyDateValue(now) < RENEWAL_PREORDER_DATE)
  )
    fail("PREORDER_NOT_OPEN");
  if (fresh && instant - timestamp < 86400000) fail("PICKUP_TIME_TOO_SOON");
  const existing = lines.some(
    (l) => !["mochi", "cookie-six"].includes(l.offerId) && !isHalloweenMeringue(l.offerId),
  );
  if (existing) {
    const today = sydneyDateValue(now);
    if (
      date <= today ||
      (date === addDaysToDateValue(today, 1) &&
        zonedDateParts(now).hour >= 20 &&
        time < "12:00")
    )
      fail("PICKUP_TIME_TOO_SOON");
  }
  return instant;
}
export function validateRenewalPickup(lines, date, time, now, policy = {}) {
  const instant = validatePickupTiming(lines, date, time, now, policy);
  if (!isRenewalServiceTime(date, time, policy))
    fail("PICKUP_TIME_UNAVAILABLE");
  return instant;
}

// Candidates already obey the schedule and closures. Do not rebuild the
// entire day for each slot. Direct order submissions still check both rules.
function meetsPickupTiming(lines, date, now, policy) {
  return (time) => {
    try {
      validatePickupTiming(lines, date, time, now, policy);
      return true;
    } catch {
      return false;
    }
  };
}
export function hasRenewalPickupSlot(lines, date, now, policy = {}) {
  return renewalServiceSlots(date, policy).some(meetsPickupTiming(lines, date, now, policy));
}
export function renewalPickupSlots(lines, date, now, policy = {}) {
  return renewalServiceSlots(date, policy).filter(meetsPickupTiming(lines, date, now, policy));
}
