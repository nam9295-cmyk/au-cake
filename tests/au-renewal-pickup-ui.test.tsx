import { RENEWAL_CONTRACT } from '../appwrite-functions/reservation-api/src/au-renewal.js'
import { readFileSync } from "node:fs";
import { ReservationDrawer } from "../src/ReservationDrawer";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuPickupNotice } from "../src/components/AuPickupNotice";
import { OrderDetailRows } from "../src/components/ProductDetailRows";
import { cakeCopy } from "../src/lib/i18n";
import { buildRenewalOrderData } from "../appwrite-functions/reservation-api/src/au-renewal-storage.js";
import { toReservation } from "../src/lib/stored-order-reader";
import {
  renewalPickupCopy,
  RENEWAL_PICKUP_POLICY_VERSION,
} from "../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import { createRenewalOrder, renewalCapabilities } from "../src/lib/renewal-client";
import { functions } from "../src/lib/appwrite";

test("AU public copy and common notice match the approved calendar in both languages", () => {
  for (const language of ["en", "ko"] as const) {
    const copy = renewalPickupCopy(language),
      html = renderToStaticMarkup(
        <AuPickupNotice language={language} driver />,
      );
    assert.ok(html.includes("09:00–20:00"));
    assert.ok(html.includes("09:00–13:00"));
    assert.equal(cakeCopy(language).pickupHours[0], copy.hours);
    assert.doesNotMatch(html, /08:00|09:00–16:00|09:00–18:00/);
  }
});
test("new order detail rendering retains actual product and size without altering a stored pickup appointment", () => {
  const doc = buildRenewalOrderData(
    {
      contractVersion: RENEWAL_CONTRACT,
      customerName: "Test Buyer",
      customerPhone: "0412345678",
      customerEmail: "buyer@example.com",
      pickupDate: "2026-10-24",
      pickupTime: "12:00",
      privacyConsent: true,
      orderLines: [
        { lineId: "b", offerId: "brownie-whole", size: "6in", quantity: 1 },
      ],
    },
    { now: new Date("2026-10-20T00:00:00Z"), reservationNumber: "TEST" },
  );
  // The read path must preserve previously approved/operator-arranged appointments too.
  doc.pickupDate = "2026-10-26";
  doc.pickupTime = "18:30";
  const original = JSON.stringify(doc),
    reservation = toReservation({ ...doc, $id: "test" } as never);
  const html = renderToStaticMarkup(
    <dl>
      <OrderDetailRows reservation={reservation} language="en" />
    </dl>,
  );
  const drawer = renderToStaticMarkup(
    <ReservationDrawer
      reservation={reservation}
      settings={DEFAULT_SETTINGS}
      onClose={() => {}}
      onSave={async () => {}}
      onCopy={async () => {}}
    />,
  );
  assert.match(drawer, /18:30/);
  assert.match(drawer, /09:00–13:00/);
  assert.match(html, /Brownie Basque Cheesecake · Round/);
  assert.match(html, /6 inch/);
  assert.doesNotMatch(html, /Pave Chocolate Cake/);
  assert.equal(reservation.pickupDate, "2026-10-26");
  assert.equal(reservation.pickupTime, "18:30");
  assert.equal(JSON.stringify(doc), original);
});
test("frontend refuses capabilities from a server with a different pickup policy; no request is submitted", async () => {
  const original = functions.createExecution;
  try {
    functions.createExecution = (async () => ({
      responseStatusCode: 200,
      responseBody: JSON.stringify({
        ok: true,
        result: {
          contractVersion: RENEWAL_CONTRACT,
          enabled: true,
          preordersEnabled: false,
          weekendApproved: true,
        },
      }),
    })) as never;
    await assert.rejects(renewalCapabilities(), /RENEWAL_UNAVAILABLE/);
    functions.createExecution = (async () => ({
      responseStatusCode: 200,
      responseBody: JSON.stringify({
        ok: true,
        result: {
          contractVersion: RENEWAL_CONTRACT,
          pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
          enabled: false,
          preordersEnabled: false,
          weekendApproved: true,
        },
      }),
    })) as never;
    assert.equal((await renewalCapabilities()).enabled, false);
  } finally {
    functions.createExecution = original;
  }
});

test("checkout distinguishes a timed-out health check, an API failure and a confirmed closure without writing", async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  let mode = 'timeout';
  t.mock.method(functions, 'createExecution', async ({ body }: { body: string }) => {
    calls.push(JSON.parse(body).action);
    if (mode === 'timeout') return new Promise(() => {});
    if (mode === 'offline') throw Error('connection failed');
    return {
      responseStatusCode: 200,
      responseBody: JSON.stringify({ ok: true, result: {
        contractVersion: RENEWAL_CONTRACT, pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
        enabled: false, preordersEnabled: false, weekendApproved: true,
      } }),
    };
  });
  const timedOut = assert.rejects(createRenewalOrder({}), /RENEWAL_CHECK_FAILED/);
  t.mock.timers.tick(10_000);
  await timedOut;
  mode = 'offline';
  await assert.rejects(createRenewalOrder({}), /RENEWAL_CHECK_FAILED/);
  mode = 'closed';
  await assert.rejects(createRenewalOrder({}), { message: "RENEWAL_UNAVAILABLE", cause: "RENEWAL_REQUESTS_CLOSED" });
  assert.deepEqual(calls, ['renewal-health', 'renewal-health', 'renewal-health']);
});

test('Mochi lookup details show per-box contents separately from total pieces without irrelevant finish', () => {
 const doc=buildRenewalOrderData({contractVersion:RENEWAL_CONTRACT,customerName:'Test Buyer',customerPhone:'0412345678',customerEmail:'buyer@example.com',pickupDate:'2026-10-23',pickupTime:'09:00',privacyConsent:true,orderLines:[{lineId:'private-line-id',offerId:'mochi',mode:'gift-four',quantity:2,flavourCounts:{strawberry:2,green_grape:0,mango:0,yakgwa:0,banana:0,butter_redbean:0,nama_chocolate:2}}]},{now:new Date('2026-10-20T00:00:00Z'),reservationNumber:'VG-TEST',renewalPolicy:{preordersEnabled:true}})
 const reservation=toReservation({...doc,$id:'fixture'} as never)
 const html=renderToStaticMarkup(<OrderDetailRows reservation={reservation} language="en" />)
 assert.match(html,/Each box/);assert.match(html,/Strawberry ×2, Original ×2/)
 assert.match(html,/four-piece gift box/);assert.match(html,/8/)
 assert.doesNotMatch(html,/private-line-id|gift-four|Green Grape|<dt>Finish<\/dt>/)
})


test("admin drawer keeps the stored Mandarin and Amande labels alongside the current seven-flavour schema", () => {
  const base = buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: "Test Buyer",
    customerPhone: "0412345678", customerEmail: "buyer@example.com",
    pickupDate: "2026-12-18", pickupTime: "12:00", privacyConsent: true,
    orderLines: [{ lineId: "current", offerId: "mochi", mode: "gift-four", quantity: 2,
      flavourCounts: { strawberry: 0, green_grape: 0, mango: 2, banana: 0, butter_redbean: 0, nama_chocolate: 0, yakgwa: 2 } }],
  }, { now: new Date("2026-12-14T00:00:00Z"), reservationNumber: "TEST", renewalPolicy: { preordersEnabled: true } });
  const drawer = (doc: typeof base) => {
    const reservation = toReservation({ ...doc, $id: "fixture" } as never);
    return renderToStaticMarkup(<ReservationDrawer reservation={reservation} settings={DEFAULT_SETTINGS}
      onClose={() => {}} onSave={async () => {}} onCopy={async () => {}} />);
  };
  assert.match(drawer(base), /Mango ×2, Yakgwa ×2/);
  for (const [id, label] of [["mandarin", "Mandarin ×2, Banana ×1"], ["amande", "Amande Chocolat ×1"]]) {
    const quote = JSON.parse(readFileSync(`tests/fixtures/au-renewal-${id}-quote.json`, "utf8"));
    const { version, policyVersion, lines, discountPercent } = quote;
    const html = drawer({ ...base, ...quote, orderLinesJson: JSON.stringify({ version, policyVersion, lines, discountPercent }) });
    assert.ok(html.includes(label), label);
    assert.doesNotMatch(html, /Mango ×|Yakgwa ×/);
  }
});

test("admin retains an approved 12:40 appointment alongside weekend slots through 13:00", () => {
  const doc = buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: "Test Buyer",
    customerPhone: "0412345678", customerEmail: "buyer@example.com",
    pickupDate: "2026-10-24", pickupTime: "12:00", privacyConsent: true,
    orderLines: [{ lineId: "fixture", offerId: "brownie-whole", size: "6in", quantity: 1 }],
  }, { now: new Date("2026-10-20T00:00:00Z"), reservationNumber: "TEST" });
  doc.pickupTime = "12:40";
  const original = JSON.stringify(doc);
  const reservation = toReservation({ ...doc, $id: "fixture" } as never);
  const html = renderToStaticMarkup(<ReservationDrawer reservation={reservation} settings={DEFAULT_SETTINGS}
    onClose={() => {}} onSave={async () => {}} onCopy={async () => {}} />);
  assert.match(html, /12:40 \(기존 승인 시각\)/);
  assert.match(html, /<option value="13:00"/);
  assert.doesNotMatch(html, /<option value="13:15"/);
  assert.equal(JSON.stringify(doc), original);
});

test("holiday and temporary closure notices appear before and through each window and expire at Sydney midnight", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-11T00:00:00Z") });
  const holidayNotices = {
    en: "Holiday extended pickup (13–20 Dec 2026): Daily 09:00–21:00 (Sydney time).",
    ko: "연말 특별 픽업(12월 13~20일): 매일 09:00–21:00 (시드니 시간).",
  };
  const closureNotices = {
    en: "Temporary closure (21–31 Dec 2026): Online ordering and pickup are paused while we prepare to reopen in Artarmon, Sydney from 1 Jan 2027.",
    ko: "임시 휴무 안내 (12월 21~31일): 2027년 1월 1일부터 시드니 아타몬(Artarmon)에서 새롭게 시작합니다. 휴무 기간 동안 온라인 주문 및 픽업이 일시 중단됩니다.",
  };
  for (const [instant, showHoliday, showClosure] of [
    ["2026-12-11T00:00:00Z", true, true],
    ["2026-12-20T12:59:59Z", true, true],
    ["2026-12-20T13:00:00Z", false, true],
    ["2026-12-31T12:59:59Z", false, true],
    ["2026-12-31T13:00:00Z", false, false],
  ] as const) {
    t.mock.timers.setTime(Date.parse(instant));
    for (const language of ["en", "ko"] as const) {
      const html = renderToStaticMarkup(<AuPickupNotice language={language} />);
      assert.equal(html.includes(holidayNotices[language]), showHoliday);
      assert.equal(html.includes(closureNotices[language]), showClosure);
    }
  }
});

test('health preserves date and interval exceptions and rejects malformed policy data', async t => {
  const health = { contractVersion: RENEWAL_CONTRACT, pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
    enabled: true, preordersEnabled: true, weekendApproved: true, closedDates: ['2027-01-09'],
    closedIntervals: { '2027-01-08': [{start: '09:00', end: '11:30'}] } }
  t.mock.method(functions, 'createExecution', async () => ({responseStatusCode: 200, responseBody: JSON.stringify({ok:true,result:health})}))
  const caps = await renewalCapabilities()
  assert.deepEqual(caps.closedDates, health.closedDates)
  assert.deepEqual(caps.closedIntervals, health.closedIntervals)
  health.closedIntervals['2027-01-08'][0].end = 'bad'
  await assert.rejects(renewalCapabilities(), /RENEWAL_UNAVAILABLE/)
})

test('only the latest health check changes the calendar, retry and focus recheck the saved time', async t => {
  const { mount } = await import('./family-client-mount.jsx')
  const { useAuPickup } = await import('../src/features/au-checkout/useAuPickup')
  const old = {window:globalThis.window, document:globalThis.document}
  const events = new EventTarget()
  Object.assign(globalThis, {window:Object.assign(events,{setInterval() {},clearInterval() {}}),document:events})
  t.after(() => Object.assign(globalThis, old))
  const pending = []
  t.mock.method(functions, 'createExecution', () => new Promise((resolve, reject) => pending.push({resolve,reject})))
  const complete = (enabled: boolean) => ({responseStatusCode: 200, responseBody: JSON.stringify({ok:true,result:{
    contractVersion:RENEWAL_CONTRACT, pickupPolicyVersion:RENEWAL_PICKUP_POLICY_VERSION,
    serverNow:'2027-01-07T00:00:00Z', enabled, preordersEnabled:true, weekendApproved:true,
  }})})
  const choice = {date:'2027-01-08',time:'12:00'}
  const page = mount(() => useAuPickup('guest',[{offerId:'smore-6',lineId:'one',quantity:1}],choice),{})
  assert.equal(page.render().pickup.kind,'checking')
  await page.flush()
  events.dispatchEvent(new Event('focus'))
  pending[1].resolve(complete(true))
  await page.flush()
  pending[0].resolve(complete(false))
  await page.flush()
  assert.equal(page.render().pickup.slot.kind,'valid')
  events.dispatchEvent(new Event('focus'))
  pending[2].reject(Error('offline'))
  await page.flush()
  assert.equal(page.render().pickup.kind,'failed')
  page.render().retry()
  assert.equal(page.render().pickup.kind,'checking')
  pending[3].resolve(complete(true))
  await page.flush()
  assert.deepEqual(page.render().pickup.slot.selection,choice)
})

test('a stale November server preserves the checkout by refusing the write at the health check', async t => {
  const calls: string[] = []
  t.mock.method(functions, 'createExecution', async ({ body }: { body: string }) => {
    calls.push(JSON.parse(body).action)
    return { responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result: {
      contractVersion: 'au-renewal.2026-11.v3', pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
      enabled: true, preordersEnabled: true, weekendApproved: true,
    } }) }
  })
  await assert.rejects(createRenewalOrder({}), /UNSUPPORTED_CONTRACT/)
  assert.deepEqual(calls, ['renewal-health'])
})

test('only a verified lookup can override the suburb-only historical pickup notice', async t => {
  const { getReservationByNumber } = await import('../src/lib/repository')
  const { renewalReservationProjection } = await import('../appwrite-functions/reservation-api/src/au-renewal-reader.js')
  const saved = buildRenewalOrderData({
    contractVersion: RENEWAL_CONTRACT, customerName: 'Test Buyer', customerPhone: '0412345678',
    customerEmail: 'buyer@example.com', pickupDate: '2026-10-24', pickupTime: '12:00', privacyConsent: true,
    orderLines: [{ lineId: 'b', offerId: 'brownie-whole', size: '6in', quantity: 1 }],
  }, { now: new Date('2026-10-20T00:00:00Z'), reservationNumber: 'TEST' })
  const result = { ...renewalReservationProjection(saved), pickupAddress: 'Specific meeting point' }
  t.mock.method(functions, 'createExecution', async () => ({
    responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result }),
  }))
  const row = await getReservationByNumber('TEST', '0412345678')
  assert.equal(row?.pickupAddress, result.pickupAddress)
  const notice = (address?: string) => renderToStaticMarkup(
    <AuPickupNotice language="en" today="2027-01-01" pickupDate={row?.pickupDate} pickupAddress={address} />,
  )
  assert.match(notice(row?.pickupAddress), /Specific meeting point/)
  assert.match(notice(), /Melrose Park, NSW/)
  assert.doesNotMatch(notice(), /Specific meeting point|Bundil|Pulse|bSVbF8/)

  const pickupAddress = '14/108 Reserve Road, Artarmon NSW 2064'
  const pickupMapUrl = 'https://www.google.com/maps/search/?api=1&query=14%2F108+Reserve+Road%2C+Artarmon+NSW+2064'
  Object.assign(result, { pickupDate: '2027-01-01', status: '예약확정', paymentStatus: '입금확인', pickupAddress, pickupMapUrl })
  const confirmed = await getReservationByNumber('TEST', '0412345678')
  const html = renderToStaticMarkup(<AuPickupNotice language="en" {...confirmed} />)
  assert.ok(html.includes(pickupAddress))
  assert.ok(html.includes(pickupMapUrl.replace('&', '&amp;')))
  const fallback = renderToStaticMarkup(<AuPickupNotice language="en" pickupDate="2027-01-01" />)
  assert.match(fallback, /query=108\+Reserve/)
  assert.doesNotMatch(fallback, /14(?:\/|%2F)108/)
  Object.assign(result, { pickupMapUrl: 'https://invalid.example/maps' })
  await assert.rejects(getReservationByNumber('TEST', '0412345678'), /INVALID_CUSTOMER_RESPONSE/)
})

test('a paused picker rechecks once at server-adjusted Sydney midnight, then reopens', async t => {
  const { mount } = await import('./family-client-mount.jsx')
  const { useAuPickup } = await import('../src/features/au-checkout/useAuPickup')
  const previous = { window: globalThis.window, document: globalThis.document }
  const events = new EventTarget()
  let tick: () => void
  const clockSkew = 60 * 60 * 1000
  let serverNow = Date.parse('2026-12-31T12:59:50Z')
  t.mock.method(Date, 'now', () => serverNow - clockSkew)
  Object.assign(globalThis, { document: events, window: Object.assign(events, {
    setInterval(callback: () => void, delay: number) { assert.equal(delay, 30000); tick = callback },
    clearInterval() {},
  }) })
  t.after(() => Object.assign(globalThis, previous))
  const pending = []
  t.mock.method(functions, 'createExecution', () => new Promise(resolve => pending.push(resolve)))
  const answer = (enabled: boolean) => ({ responseStatusCode: 200, responseBody: JSON.stringify({ ok: true, result: {
    contractVersion: RENEWAL_CONTRACT, pickupPolicyVersion: RENEWAL_PICKUP_POLICY_VERSION,
    serverNow: new Date(serverNow).toISOString(), enabled, preordersEnabled: true, weekendApproved: true,
  } }) })
  const page = mount(() => useAuPickup('guest', [{ lineId: 'test', offerId: 'smore-6', quantity: 1 }],
    { date: '2027-01-02', time: '09:00' }), {})
  await page.flush()
  pending[0](answer(false))
  await page.flush()
  assert.equal(page.render().pickup.kind, 'closed')
  serverNow = Date.parse('2026-12-31T13:00:20Z')
  tick()
  assert.equal(page.render().pickup.kind, 'checking')
  assert.equal(page.render().caps.enabled, false)
  tick()
  assert.equal(pending.length, 2)
  pending[1](answer(true))
  await page.flush()
  assert.equal(page.render().today, '2027-01-01')
  assert.equal(page.render().pickup.kind, 'open')
  assert.equal(page.render().pickup.slot.kind, 'valid')
  tick()
  assert.equal(pending.length, 2)
})
