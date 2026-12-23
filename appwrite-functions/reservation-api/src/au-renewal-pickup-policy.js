// Approved general AU pickup hours. Wednesday/Friday closing extended to 20:00 on 2026-10-21.
// This additive extension remains compatible with v2 clients; activation is independent.
export const RENEWAL_PICKUP_POLICY_VERSION = "au-renewal-pickup.2026-10-14.v2";
export const RENEWAL_PICKUP_SCHEDULE = Object.freeze({
  timezone: "Australia/Sydney",
  intervalMinutes: 15,
  specialWindows: Object.freeze([
    Object.freeze({
      startDate: "2026-12-13",
      endDate: "2026-12-20",
      open: "09:00",
      close: "21:00",
      notice: Object.freeze({
        en: "Holiday extended pickup (13–20 Dec 2026): Daily 09:00–21:00 (Sydney time).",
        ko: "연말 특별 픽업(12월 13~20일): 매일 09:00–21:00 (시드니 시간).",
      }),
    }),
  ]),
  closureWindows: Object.freeze([
    Object.freeze({
      startDate: "2026-12-21",
      endDate: "2026-12-31",
      notice: Object.freeze({
        en: "Temporary closure (21–31 Dec 2026): Online ordering and pickup are paused while we prepare to reopen in Artarmon, Sydney from 1 Jan 2027.",
        ko: "임시 휴무 안내 (12월 21~31일): 2027년 1월 1일부터 시드니 아타몬(Artarmon)에서 새롭게 시작합니다. 휴무 기간 동안 온라인 주문 및 픽업이 일시 중단됩니다.",
      }),
    }),
  ]),
  weekdays: Object.freeze({
    0: Object.freeze({ open: "09:00", close: "13:00" }),
    3: Object.freeze({ open: "09:00", close: "20:00" }),
    5: Object.freeze({ open: "09:00", close: "20:00" }),
    6: Object.freeze({ open: "09:00", close: "13:00" }),
  }),
});

// Only the frozen weekly and holiday windows are cached. Date-specific
// closures and the cart's lead times can change between two requests.
const slotsByWindow = new WeakMap();
function windowSlots(hours) {
  const cached = slotsByWindow.get(hours);
  if (cached) return cached;
  const minutes = (time) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const slots = [];
  for (
    let n = minutes(hours.open);
    n <= minutes(hours.close);
    n += RENEWAL_PICKUP_SCHEDULE.intervalMinutes
  ) {
    slots.push(`${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`);
  }
  slotsByWindow.set(hours, slots);
  return slots;
}
const sydneyDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: RENEWAL_PICKUP_SCHEDULE.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Shared by the storefront, order notifications and D-1 reminders. Use the
// scheduled Sydney day, even when the message is sent across the move.
export const ARTARMON_FROM = "2027-01-01";
function pickupSite(streetAddress, suburb, postalCode) {
  return { streetAddress, suburb, postalCode, address: `${streetAddress}, ${suburb} NSW ${postalCode}` };
}
const artarmon = pickupSite("14/108 Reserve Road", "Artarmon", "2064");
const melrosePark = pickupSite("1 Bundil Blvd", "Melrose Park", "2114");
export const ARTARMON_ADDRESS = artarmon.address;
const artarmonQuery = encodeURIComponent(ARTARMON_ADDRESS).replaceAll("%20", "+");
export const ARTARMON_MAP_URL = "https://www.google.com/maps/search/?api=1&query=" + artarmonQuery;
export const ARTARMON_MAP_EMBED_URL = "https://www.google.com/maps?q=" + artarmonQuery + "&output=embed";

export function auBookingLocation(date) {
  const day = date || sydneyDateFormatter.format(new Date());
  return day >= ARTARMON_FROM
    ? { ...artarmon, mapUrl: ARTARMON_MAP_URL }
    : { ...melrosePark, mapUrl: "https://maps.app.goo.gl/bSVbF8M5BCdxJeDRA?g_st=iw" };
}

export function activeAuClosureWindow(dateOrNow = new Date()) {
  const date = typeof dateOrNow === "string"
    ? dateOrNow
    : Number.isFinite(new Date(dateOrNow).getTime())
      ? sydneyDateFormatter.format(new Date(dateOrNow))
      : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return RENEWAL_PICKUP_SCHEDULE.closureWindows.find(
    ({ startDate, endDate }) => date >= startDate && date <= endDate,
  ) ?? null;
}

export function renewalServiceSlots(
  date,
  { closedDates = [], closedIntervals = {} } = {},
) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const value = new Date(`${date}T00:00:00Z`);
  if (
    !Number.isFinite(value.getTime()) ||
    value.toISOString().slice(0, 10) !== date ||
    closedDates.includes(date) ||
    Boolean(activeAuClosureWindow(date))
  )
    return [];
  const hours = RENEWAL_PICKUP_SCHEDULE.specialWindows.find(
    ({ startDate, endDate }) => date >= startDate && date <= endDate,
  ) ?? RENEWAL_PICKUP_SCHEDULE.weekdays[value.getUTCDay()];
  if (!hours) return [];
  const slots = windowSlots(hours);
  const closed = closedIntervals[date] || [];
  return closed.length
    ? slots.filter((time) => !closed.some((i) => time >= i.start && time < i.end))
    : slots.slice();
}
export function isRenewalServiceTime(date, time, policy = {}) {
  return (
    typeof time === "string" && renewalServiceSlots(date, policy).includes(time)
  );
}
export function renewalPickupCopy(language = "en") {
  const days = Object.keys(RENEWAL_PICKUP_SCHEDULE.weekdays).map(Number);
  const names =
    language === "ko"
      ? ["일", "월", "화", "수", "목", "금", "토"]
      : [
          "Sunday",
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
        ];
  const group = (selected) =>
    selected
      .filter((day) => days.includes(day))
      .map((day) => names[day])
      .join(language === "ko" ? "·" : " & ");
  const weekday = RENEWAL_PICKUP_SCHEDULE.weekdays[3],
    weekend = RENEWAL_PICKUP_SCHEDULE.weekdays[6];
  return language === "ko"
    ? {
        hours: `시드니 시간 ${group([3, 5])} ${weekday.open}–${weekday.close} · ${group([6, 0])} ${weekend.open}–${weekend.close}. 월·화·목은 일반 픽업이 없습니다.`,
        driver:
          "Uber·DiDi 등 고객이 준비한 차량으로 수령할 수 있습니다. 미리 연락해 인계 시간을 조율해주세요. 일반 픽업 시간 외 인계는 운영자의 사전 승인이 필요하며 온라인에서 임의로 선택할 수 없습니다. 배차와 비용은 고객님이 준비합니다.",
      }
    : {
        hours: `Sydney time: ${group([3, 5])} ${weekday.open}–${weekday.close} · ${group([6, 0])} ${weekend.open}–${weekend.close}. No general pickup on Monday, Tuesday or Thursday.`,
        driver:
          "You may arrange an Uber, DiDi or another driver to collect your order. Please contact us in advance to agree on the handover time. Handover outside general pickup hours requires prior operator approval and cannot be selected online. You arrange and pay for the driver.",
      };
}
