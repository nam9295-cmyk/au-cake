import test from "node:test";
import assert from "node:assert/strict";
import {
  hasRenewalPickupSlot,
  renewalPickupSlots,
  validateRenewalPickup,
} from "../appwrite-functions/reservation-api/src/au-renewal-pickup.js";
const p =
  await import("../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js").catch(
    () => ({}),
  );
const cake = [{ offerId: "pave-cake" }],
  mochi = [{ offerId: "mochi" }],
  open = { preordersEnabled: true };
const now = new Date("2026-10-18T23:00:00Z"); // Monday10:00 Sydney

test("calendar and full time list agree with individual order validation at cutoffs and closures", () => {
  const seasonal = [{ offerId: "halloween-meringue-3" }];
  const mixed = [...cake, ...mochi];
  for (const [date, instant, lines, policy = open] of [
    ["2026-12-12", "2026-12-12T01:00Z", cake],
    ["2026-12-13", "2026-12-12T08:59:59Z", cake],
    ["2026-12-13", "2026-12-12T09:00Z", cake],
    ["2026-12-14", "2026-12-13T10:00Z", mixed],
    ["2026-12-14", "2026-12-13T10:00:00.001Z", mixed],
    ["2026-12-23", "2026-12-12T01:00Z", cake, { closedDates: ["2026-12-23"] }],
    ["2026-12-24", "2026-12-12T01:00Z", cake],
    ["2026-12-25", "2026-12-12T01:00Z", cake, {
      closedIntervals: { "2026-12-25": [{ start: "09:00", end: "20:00" }] },
    }],
    ["2026-10-17", "2026-10-16T00:00Z", mochi, { preordersEnabled: false }],
    ["2026-11-01", "2026-10-31T02:00Z", seasonal],
    ["2026-11-01", "2026-10-31T02:00:00.001Z", seasonal],
    ["2027-04-04", "2027-04-02T23:00Z", mochi],
    ["2027-10-03", "2027-10-01T23:00Z", [{ offerId: "cookie-six" }]],
  ]) {
    const at = new Date(instant);
    const accepted = p.renewalServiceSlots(date).filter((time) => {
      try {
        validateRenewalPickup(lines, date, time, at, policy);
        return true;
      } catch (error) {
        assert.match(error.message, /PICKUP_TIME_|PREORDER_NOT_OPEN|SEASONAL_PRODUCT_ENDED/);
        return false;
      }
    });
    assert.deepEqual(renewalPickupSlots(lines, date, at, policy), accepted, date);
    assert.equal(hasRenewalPickupSlot(lines, date, at, policy), accepted.length > 0, date);
  }
});

test("cached service windows keep closures and mutable results isolated between calls", () => {
  const date = "2026-12-20";
  const intervals = [{ start: "09:00", end: "21:00" }];
  const policy = { closedIntervals: { [date]: intervals } };
  p.renewalServiceSlots(date).splice(0);
  assert.deepEqual(p.renewalServiceSlots(date, policy), ["21:00"]);
  intervals[0].end = "21:15";
  assert.equal(hasRenewalPickupSlot(cake, date, now, policy), false);
  assert.equal(p.renewalServiceSlots(date).length, 49);
  assert.equal(hasRenewalPickupSlot(cake, date, now), true);
});

for (const [date, close, count] of [
  ["2026-10-21", "20:00", 45],
  ["2026-10-23", "20:00", 45],
  ["2026-10-24", "13:00", 17],
  ["2026-10-25", "13:00", 17],
]) {
  test(`${date} opens09:00 through inclusive${close} in15-minute steps`, () => {
    const slots = renewalPickupSlots(cake, date, now);
    assert.equal(slots[0], "09:00");
    assert.equal(slots.at(-1), close);
    assert.equal(slots.length, count);
    for (const slot of slots)
      assert.doesNotThrow(() => validateRenewalPickup(cake, date, slot, now));
    for (const time of [
      "08:45",
      "09:01",
      close === "20:00" ? "20:15" : "13:15",
      "20:01",
    ])
      assert.throws(
        () => validateRenewalPickup(cake, date, time, now),
        /PICKUP_TIME_UNAVAILABLE/,
      );
  });
}
test("Monday Tuesday Thursday reject general pickup; technical date/time and closure checks remain", () => {
  for (const date of ["2026-10-26", "2026-10-20", "2026-10-22"]) {
    assert.deepEqual(renewalPickupSlots(cake, date, now), []);
    assert.throws(
      () => validateRenewalPickup(cake, date, "09:00", now),
      /PICKUP_TIME_UNAVAILABLE/,
    );
  }
  for (const [date, time] of [
    ["2026-02-30", "09:00"],
    ["2026-10-24", "09:60"],
    ["2026-10-24", 900],
  ])
    assert.throws(() => validateRenewalPickup(cake, date, time, now));
  assert.deepEqual(
    renewalPickupSlots(cake, "2026-10-24", now, {
      closedDates: ["2026-10-24"],
    }),
    [],
  );
  assert.ok(
    !renewalPickupSlots(cake, "2026-10-24", now, {
      closedIntervals: { "2026-10-24": [{ start: "09:00", end: "10:00" }] },
    }).includes("09:45"),
  );
});
test("D02 is fixed independently of obsolete weekend approval flag and does not open preorder writes", () => {
  assert.equal(
    p.RENEWAL_PICKUP_POLICY_VERSION,
    "au-renewal-pickup.2026-10-14.v2",
  );
  assert.equal(
    renewalPickupSlots(cake, "2026-10-24", now, { weekendApproved: false }).at(
      -1,
    ),
    "13:00",
  );
  assert.throws(
    () => validateRenewalPickup(mochi, "2026-10-24", "09:00", now, {}),
    /PREORDER_NOT_OPEN/,
  );
  assert.throws(
    () =>
      validateRenewalPickup(
        mochi,
        "2026-10-24",
        "09:00",
        new Date("2026-10-15T12:59:59Z"),
        open,
      ),
    /PREORDER_NOT_OPEN/,
  );
});
test("24-hour real-time boundary and first approved pickup slot are independent from opening date", () => {
  assert.throws(
    () =>
      validateRenewalPickup(
        mochi,
        "2026-10-24",
        "09:00",
        new Date("2026-10-22T22:00:01Z"),
        open,
      ),
    /PICKUP_TIME_TOO_SOON/,
  );
  assert.doesNotThrow(() =>
    validateRenewalPickup(
      mochi,
      "2026-10-24",
      "09:00",
      new Date("2026-10-22T22:00:00Z"),
      open,
    ),
  );
  assert.equal(renewalPickupSlots(mochi, "2026-10-21", now, open)[0], "09:00");
  assert.deepEqual(renewalPickupSlots(mochi, "2026-10-20", now, open), []);
  assert.throws(
    () =>
      validateRenewalPickup(
        [...cake, ...mochi],
        "2026-10-24",
        "09:00",
        new Date("2026-10-23T00:00:00Z"),
        open,
      ),
    /PICKUP_TIME_TOO_SOON/,
  );
  // Ordinary product prep policy stays intact: next-day before noon after20:00 remains blocked.
  assert.throws(
    () =>
      validateRenewalPickup(
        cake,
        "2026-10-24",
        "09:00",
        new Date("2026-10-23T10:00:00Z"),
      ),
    /PICKUP_TIME_TOO_SOON/,
  );
});
test("Sydney DST uses actual elapsed hours across daylight-saving start and end", () => {
  // Oct4 2026 Sunday09:00 AEDT = Oct3 22:00Z. Apr4 2027 Sunday09:00 AEST = Apr3 23:00Z.
  for (const [date, at, before] of [
    ["2026-10-04", "2026-10-03T22:00:00Z", "2026-10-02T22:00:00Z"],
    ["2027-04-04", "2027-04-03T23:00:00Z", "2027-04-02T23:00:00Z"],
  ]) {
    assert.equal(
      validateRenewalPickup(cake, date, "09:00", new Date(before)),
      Date.parse(at),
    );
  }
  // Future DST starts Oct3 2027 after preorders are open; same local clock on prior date is only23h.
  assert.throws(
    () =>
      validateRenewalPickup(
        mochi,
        "2027-10-03",
        "09:00",
        new Date("2027-10-01T23:00:00Z"),
        open,
      ),
    /PICKUP_TIME_TOO_SOON/,
  );
  assert.doesNotThrow(() =>
    validateRenewalPickup(
      mochi,
      "2027-10-03",
      "09:00",
      new Date("2027-10-01T22:00:00Z"),
      open,
    ),
  );
  assert.doesNotThrow(() =>
    validateRenewalPickup(
      mochi,
      "2027-04-04",
      "09:00",
      new Date("2027-04-02T23:00:00Z"),
      open,
    ),
  );
});
test("public copy and service slots derive from the same approved week", () => {
  assert.equal(typeof p.renewalPickupCopy, "function");
  const english = p.renewalPickupCopy("en"),
    korean = p.renewalPickupCopy("ko");
  assert.match(
    english.hours,
    /Wednesday.*Friday.*09:00–20:00.*Saturday.*Sunday.*09:00–13:00/,
  );
  assert.match(korean.hours, /수·금.*09:00–20:00.*토·일.*09:00–13:00/);
  assert.match(english.driver, /prior.*approval|approval.*prior/i);
  for (let day = 0; day < 7; day++) {
    const date = `2026-10-${String(25 + day).padStart(2, "0")}`;
    assert.deepEqual(
      p.renewalServiceSlots(date),
      renewalPickupSlots(cake, date, now),
    );
  }
});

test("Oct16 launch remains manual and intersects actual24h with approved pickup slots", () => {
  const receipt = new Date("2026-10-15T23:20:00Z"); // Friday Oct16 10:20 Sydney
  assert.throws(() => validateRenewalPickup(mochi, "2026-10-17", "10:30", receipt), /PREORDER_NOT_OPEN/);
  assert.doesNotThrow(() => validateRenewalPickup(mochi, "2026-10-17", "10:30", receipt, open));
  assert.throws(() => validateRenewalPickup(mochi, "2026-10-17", "10:15", receipt, open), /PICKUP_TIME_TOO_SOON/);
  assert.throws(() => validateRenewalPickup(mochi, "2026-10-16", "16:00", receipt, open), /PICKUP_TIME_TOO_SOON/);
  assert.deepEqual(renewalPickupSlots(mochi,"2026-10-17",receipt,open),["10:30","10:45","11:00","11:15","11:30","11:45","12:00","12:15","12:30","12:45","13:00"]);
});

// Operator-approved appointments do not become public customer slots.
test("weekend extension admits the final hour but keeps 15-minute customer slots", () => {
  for (const date of ["2026-10-24", "2026-10-25"]) {
    for (const time of ["12:15", "12:30", "12:45", "13:00"])
      assert.doesNotThrow(() => validateRenewalPickup(mochi, date, time, now, open));
    for (const time of ["12:40", "13:01", "13:15"])
      assert.throws(() => validateRenewalPickup(mochi, date, time, now, open), /PICKUP_TIME_UNAVAILABLE/);
  }
});

// Extending Wednesday/Friday must still respect operator closures and preparation time.
test("evening weekday slots respect closures and Mochi's 24-hour lead time", () => {
  for (const date of ["2026-10-21", "2026-10-23"]) {
    const policy = { ...open, closedIntervals: { [date]: [{ start: "19:00", end: "20:00" }] } };
    assert.doesNotThrow(() => validateRenewalPickup(mochi, date, "20:00", now, policy));
    assert.throws(() => validateRenewalPickup(mochi, date, "19:45", now, policy), /PICKUP_TIME_UNAVAILABLE/);
    assert.deepEqual(renewalPickupSlots(cake, date, now, { closedDates: [date] }), []);
  }
  const exactly24HoursBefore = new Date("2026-10-20T09:00:00Z");
  assert.doesNotThrow(() => validateRenewalPickup(mochi, "2026-10-21", "20:00", exactly24HoursBefore, open));
  assert.throws(() => validateRenewalPickup(mochi, "2026-10-21", "20:00", new Date(exactly24HoursBefore.getTime() + 1), open), /PICKUP_TIME_TOO_SOON/);
});

test("December extended hours cover 13–20 Dec, 21–31 Dec is closed, and 1 Jan 2027 reopens", () => {
  const before = new Date("2026-12-11T00:00:00Z");
  const expected = Array.from({ length: 49 }, (_, index) =>
    String(9 + Math.floor(index / 4)).padStart(2, "0") + ":" + ["00", "15", "30", "45"][index % 4]);
  for (let day = 13; day <= 20; day++) {
    const date = `2026-12-${day}`;
    assert.deepEqual(renewalPickupSlots(cake, date, before), expected);
    assert.doesNotThrow(() => validateRenewalPickup(cake, date, "21:00", before));
    assert.throws(() => validateRenewalPickup(cake, date, "21:15", before), /PICKUP_TIME_UNAVAILABLE/);
  }
  for (let day = 21; day <= 31; day++) {
    const date = `2026-12-${day}`;
    assert.deepEqual(renewalPickupSlots(cake, date, before), []);
    assert.throws(() => validateRenewalPickup(cake, date, "12:00", before), /PICKUP_TIME_UNAVAILABLE/);
    assert.ok(p.activeAuClosureWindow(date));
  }
  assert.equal(renewalPickupSlots(cake, "2026-12-12", before).at(-1), "13:00");
  assert.equal(renewalPickupSlots(cake, "2027-01-01", before).at(-1), "20:00");
  assert.equal(p.activeAuClosureWindow("2026-12-20"), null);
  assert.equal(p.activeAuClosureWindow("2027-01-01"), null);
  assert.equal(p.activeAuClosureWindow(new Date("2026-12-20T12:59:59Z")), null);
  assert.ok(p.activeAuClosureWindow(new Date("2026-12-20T13:00:00Z")));
  assert.ok(p.activeAuClosureWindow(new Date("2026-12-31T12:59:59Z")));
  assert.equal(p.activeAuClosureWindow(new Date("2026-12-31T13:00:00Z")), null);
});

test("holiday hours respect operator closures and preparation time", () => {
  const date = "2026-12-14";
  const before = new Date("2026-12-11T00:00:00Z");
  assert.deepEqual(renewalPickupSlots(cake, date, before, { closedDates: [date] }), []);
  const policy = { closedIntervals: { [date]: [{ start: "20:30", end: "21:00" }] } };
  assert.deepEqual(renewalPickupSlots(cake, date, before, policy).slice(-2), ["20:15", "21:00"]);
  const cutoff = new Date("2026-12-13T09:00:00Z"); // 20:00 in Sydney
  assert.deepEqual(renewalPickupSlots(cake, "2026-12-13", cutoff), []);
  assert.equal(renewalPickupSlots(cake, date, cutoff)[0], "12:00");
  assert.equal(renewalPickupSlots(mochi, date, cutoff, open)[0], "20:00");
});
