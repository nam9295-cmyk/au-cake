import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuRenewalShop } from "../src/pages/AuRenewalShop";
import { CartProvider } from "../src/CartProvider";
import { AuLanguageContext } from "../src/lib/au-language";
import { createCustomerCartStore } from "../src/lib/customer-cart-storage";
import { renewalSelectionHref } from "../src/lib/renewal-cart";
import { RENEWAL_CARDS } from "../appwrite-functions/reservation-api/src/au-renewal-catalog.js";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}
function render(href: string, language: "en" | "ko" = "en", store = memoryStorage()) {
  const url = new URL(href, "http://localhost");
  Object.assign(globalThis, {
    window: { location: url, localStorage: store },
    localStorage: store,
  });
  return renderToStaticMarkup(
    <AuLanguageContext.Provider value={{ language, setLanguage() {} }}>
      <CartProvider>
        <AuRenewalShop path={url.pathname} />
      </CartProvider>
    </AuLanguageContext.Provider>,
  );
}
test("all AU product details expose click options, output steppers and a mobile purchase bar in both languages", () => {
  for (const card of Object.values(RENEWAL_CARDS).flat())
    for (const language of ["en", "ko"] as const) {
      const html = render(card.href, language);
      assert.doesNotMatch(html, /<select|type="number"/, card.id);
      if (card.id === 'brownie-cupcakes') {
        assert.match(html, /discontinued|판매가 종료/)
        assert.match(html, /form=whole/)
        assert.match(html, /form=loaf/)
        assert.doesNotMatch(html, /au-pave-sticky-order|Add to bag|장바구니에 담기/)
        continue
      }
      assert.match(html, /<output/, card.id);
      assert.match(html, /au-pave-sticky-order/, card.id);
      assert.doesNotMatch(html, /Chocolate Extra Set|Signature 4.*35/);
    }
});
test("size tiles use current prices, approved servings and only eligible cakes have four independent extras", () => {
  const pave = render("/cakes/pave-chocolate-cake");
  for (const price of ["75.00", "107.00", "11.40", "6.65", "9.50"])
    assert.ok(pave.includes(price), price);
  assert.match(pave, /8–10/);
  assert.ok(pave.indexOf('Choose your style') < pave.indexOf('Choose your size'));
  assert.ok(pave.indexOf('Choose your size') < pave.indexOf('Choose your finish'));
  assert.match(pave, /Chocolate Whipped Cream/);
  assert.match(pave, /Fresh Strawberries/);
  assert.doesNotMatch(pave, /AUD 159\.00/);
  const brownie = render("/cakes/brownie-cheesecake");
  for (const price of ["82.00", "117.00"])
    assert.ok(brownie.includes(price), price);
  assert.doesNotMatch(brownie, /serves approx|AUD 168\.00/);
  for (const card of Object.values(RENEWAL_CARDS).flat()) {
    const html = render(card.href);
    assert.equal(
      html.includes('data-extra="addon-cream"'),
      ["pave", "gateau-loaf", "brownie-whole", "brownie-loaf"].includes(
        card.id,
      ),
      card.id,
    );
  }
});
test("cupcake finish cards are product specific and unavailable prices cannot be ordered", () => {
  assert.match(render("/cakes/chocolate-cupcakes"), /Chocolate Buttercream/);
  assert.doesNotMatch(
    render("/cakes/brownie-cupcakes"),
    /Chocolate Buttercream/,
  );
  const cookie = render("/cakes/levain-cookies");
  assert.match(cookie, /no longer available for new orders/);
  assert.doesNotMatch(cookie, /Add to bag/);
  assert.doesNotMatch(cookie, /AUD 0\.00/);
});

test("pack choices reserve a separate photo area for each sales configuration", () => {
  for (const card of [...RENEWAL_CARDS.chocolates.filter(c => c.id !== 'mochi'), RENEWAL_CARDS.celebrate.find(c => c.id === "smore")!]) {
    const html = render(card.href);
    assert.equal((html.match(/class="renewal-option-photo(?: [^"]*)?"/g) || []).length, card.offers.length, card.id);
  }
});

test("Oct16 product information distinguishes missing photos from unavailable offers", () => {
 const mochi=render('/chocolates/chocolate-mochi');
 assert.match(mochi,/16 October 2026/);
 assert.doesNotMatch(mochi,/19 October 2026/);
 assert.match(mochi,/mochi-hero-v2.webp/);
 assert.match(mochi,/mochi-banana.webp/);
 assert.match(mochi,/80g/);
 assert.match(mochi,/refrigerated/i);
 assert.match(mochi,/3 days/);
 assert.match(mochi,/Contains milk, soy and wheat \(Yakgwa\)/);
 assert.match(mochi,/almonds, eggs, sesame and peanuts/);
 const korean=render('/chocolates/chocolate-mochi','ko');
 assert.match(korean,/80g/);
 assert.match(korean,/최대 3일/);
 const cookies=render('/cakes/levain-cookies');
 assert.match(cookies,/no longer available for new orders/);
 assert.doesNotMatch(cookies,/19 October 2026/);
});

test("existing product details retain their photograph stories below the current purchase controls", () => {
  for (const id of ["pave", "gateau-loaf", "brownie-whole", "gateau-cupcakes", "almond", "smore"]) {
    const card = Object.values(RENEWAL_CARDS).flat().find(c => c.id === id)!;
    for (const language of ["en", "ko"] as const) {
      const html = render(card.href, language);
      assert.match(html, /class="au-pave-story"/, `${id}: missing detailed product story`);
      for (const section of ["au-pave-inside", "au-pave-texture", "au-pave-packaging", "au-pave-practical", "au-pave-related"])
        assert.ok(html.includes(section), `${id}: missing ${section}`);
      assert.match(html, /au-pave-sticky-order/);
    }
  }
});

test("restored stories use the current menu and do not revive discontinued brownie finishes", () => {
  for (const language of ["en", "ko"] as const) {
    const brownie = render("/cakes/brownie-cheesecake", language);
    assert.doesNotMatch(brownie, /Pavé Brownie Cheesecake|Pave chocolate on top|파베 초콜릿 on top|brownie-cheesecake\/edition-03/);
    const loaf = render("/cakes/brownie-cheesecake?form=loaf", language);
    // The alternate Round shortcut has its own preview, separate from the selected loaf.
    const loafContent = loaf.slice(loaf.indexOf("<main"), loaf.indexOf('class="au-pave-related"')).replace(/<fieldset id="cake-style"[\s\S]*?<\/fieldset>/, '')
    assert.match(loafContent, /cheese-pound-hero/)
    assert.doesNotMatch(loafContent, /src="\/products\/details\/brownie-cheesecake\//, "whole-cake photographs must not stand in for the loaf");
    for (const card of Object.values(RENEWAL_CARDS).flat().filter(c => !["mochi", "brownie-cupcakes"].includes(c.id) && !RENEWAL_CARDS.keepsakes.includes(c))) {
      const html = render(card.href, language);
      const related = html.slice(html.indexOf('class="au-pave-related"'));
      assert.match(related, /AUD 75\.00|AUD 45\.00|AUD 82\.00/);
      assert.doesNotMatch(related, /fresh-strawberry|buttercream-cake|AUD 79\.00|AUD 109\.00/);
      assert.doesNotMatch(html, /src="\/products\/details\/(?:signature-gateau|brownie-cheesecake)\/packaging-/, "Pavé packaging reference must not substitute for another product");
      assert.doesNotMatch(html, /Atelier packaging reference, shown with a Pavé cake/);
    }
  }
});

test('Chocolate Mochi selector uses the approved bilingual display order and never shows the home notice', () => {
  const expected = {
    en: ['Original Pavé Chocolate', 'Yakgwa Pavé Chocolate', 'Strawberry Pavé Chocolate', 'Green Grape Pavé Chocolate', 'Mango Pavé Chocolate', 'Banana Pavé Chocolate', 'Ang-Butter Pavé Chocolate'],
    ko: ['오리지널 생초콜릿', '약과 생초콜릿', '딸기 생초콜릿', '청포도 생초콜릿', '망고 생초콜릿', '바나나 생초콜릿', '앙버터 생초콜릿'],
  }
  for (const language of ['en', 'ko'] as const) {
    const html = render('/chocolates/chocolate-mochi', language)
    assert.match(html, language === 'ko' ? /<h1>파베 모찌<\/h1>/ : /<h1>Chocolate Mochi<\/h1>/)
    let previous = -1
    for (const name of expected[language]) {
      const index = html.indexOf(`<strong>${name}</strong>`)
      assert.ok(index > previous, name)
      previous = index
    }
    assert.doesNotMatch(html, /mochi-launch-notice|mochi-mandarin|mochi-mochi-6|만다린 생초콜릿|Mandarin Pavé/)
    assert.match(html, /mochi-mochi-7.webp/)
    const story = html.slice(html.indexOf('class="mochi-story"'), html.indexOf('class="keepsake-strip"'))
    assert.ok(story.startsWith('class="mochi-story"'))
    for (const name of expected[language]) assert.ok(story.includes(`<h3>${name}</h3>`))
    for (const photo of ['chocolate', 'yakgwa', 'straw', 'grape', 'mango', 'banana', 'butter']) {
      assert.ok(story.includes(`mochi-${photo}.webp`))
    }
    for (const photo of ['flavours', 'giftbox']) for (const width of [480, 960]) {
      assert.ok(story.includes(`mochi-detail/${photo}-${width}.webp`))
    }
    assert.match(story, language === 'ko' ? /밀\(약과 모찌\) 포함/ : /wheat \(Yakgwa\)/)
    assert.match(story, language === 'ko' ? /5분/ : /5 minutes/)
  }
})

test("One S’mores card links to both styles and each bouquet option restores its cover, price and bulk quantity", () => {
  const path = "/cakes/smore-bouquet";
  for (const [route,count] of [['/celebrate',3],['/chocolates',7]] as const) {
    const grid = render(route);
    assert.equal(grid.match(/data-au-product=/g)?.length,count)
    const section=grid.split('data-au-product="smore"')[1].split('</article>')[0]
    assert.match(section,/href="\/cakes\/smore-stick"/)
    assert.match(section,/href="\/cakes\/smore-bouquet"/)
    assert.doesNotMatch(grid,/brownie-cupcakes|christmas-gift-set/)
  }
  for (const [sticks, unit] of [[1, "5.50"], [3, "15.00"], [5, "22.00"], [10, "40.00"]] as const) {
    for (const language of ["en", "ko"] as const) {
      const page = render(path + "?offer=smore-bouquet-" + sticks + "&quantity=7", language);
      const label = language === "ko" ? sticks + "개입" : sticks + (sticks === 1 ? " stick" : " sticks");
      const selected = page.match(/class="cake-detail-option is-selected"[^]*?<\/button>/)?.[0] || "";
      assert.ok(selected.includes("<strong>" + label + "</strong>"));
      assert.ok(selected.includes("AUD " + unit));
      const media = page.split('class="renewal-product-media"')[1].split("<section")[0];
      assert.ok(media.includes(`studio-${sticks}-960.webp 960w`));
      assert.ok(selected.includes(`studio-${sticks}-480.webp`));
      assert.match(page, /<a href="\/chocolates">/);
      assert.match(page, /<output[^>]*>7<\/output>/);
      assert.ok(page.includes("AUD " + (Number(unit) * 7).toFixed(2)));
      const story = page.split('data-detail-section="product-introduction"')[1].split("</section>")[0];
      assert.deepEqual([...story.matchAll(/src="[^"]*\/real-(\d+)-480.webp"/g)].map(match => match[1]), ["1", "3"]);
      assert.ok(page.includes(language === "ko" ? "포장지와 리본 디자인은 시즌에 따라 변경될 수 있습니다" : "Wrapping paper and ribbon styles may vary by season"));
    }
  }
});

test("bulk bouquets can be added, merged, increased and edited in the saved bag", () => {
  const storage = memoryStorage();
  const cart = createCustomerCartStore({ storage, owner: "guest", authFence: false });
  const bouquet = { lineId: "bouquets", offerId: "smore-bouquet-5", quantity: 4 };
  cart.mutate(cart.ticket(), { type: "renewal-add", lines: [bouquet] });
  cart.mutate(cart.ticket(), { type: "renewal-add", lines: [{ ...bouquet, lineId: "more" }] });
  assert.equal(cart.getSnapshot().renewalLines[0].quantity, 8);
  cart.mutate(cart.ticket(), { type: "renewal-update", id: bouquet.lineId, quantity: 9 });
  const line = cart.getSnapshot().renewalLines[0];
  const href = renewalSelectionHref(line, line.lineId)!;
  const bag = render("/cart", "ko", storage);
  assert.ok(bag.includes("스모어 부케 · 5개입"));
  assert.ok(bag.includes("9팩 / 45개"));
  assert.ok(bag.includes("A$198.00"));
  assert.ok(bag.includes(href.replaceAll("&", "&amp;")));
  assert.match(render(href, "en", storage), /<output[^>]*>9<\/output>/);
  cart.mutate(cart.ticket(), { type: "renewal-replace", id: line.lineId, lines: [{ ...line, offerId: "smore-bouquet-10" }] });
  const edited = render("/cart", "en", storage);
  assert.ok(edited.includes("S’more Bouquet · 10 sticks"));
  assert.ok(edited.includes("9 pack(s) / 90 pieces"));
  assert.ok(edited.includes("A$360.00"));
  assert.doesNotMatch(edited, /name="promo"/);
});

test("Christmas gift sets show real gallery photos, bulk savings and year-round coupon exclusions", t => {
  const path = "/cakes/christmas-gift-set";
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-20T23:59:59+11:00") });
  for (const language of ["en", "ko"] as const) {
    const ko = language === "ko";
    const single = render(path, language);
    assert.match(single, ko ? /1주일 출시 프로모션/ : /1-Week Launch Promo/);
    assert.match(single, /<del>AUD 27<\/del><strong>AUD 22<\/strong>/);
    assert.match(single, ko ? /우유, 대두, 달걀, 밀, 아몬드/ : /milk, soy, eggs, wheat and almonds/);
    assert.match(single, ko ? /실제 포장 사진/ : /Real packaging &amp; batch photos/);
    for (let i = 1; i <= 4; i++) assert.ok(single.includes(`real-${i}-960.webp 960w`));
    for (const [n, price, saving] of [[1,22,5],[10,200,70],[20,400,140],[30,600,210]]) {
      const offerId = 'christmas-gift-set-' + n;
      const url = path + '?offer=' + offerId;
      const html = render(url, language);
      assert.ok(html.includes(`studio-${n === 1 ? '1' : 'bulk'}-960.webp 960w`));
      assert.ok(html.includes(`<strong>AUD ${price}</strong>`));
      assert.ok(html.includes(ko ? `AUD ${saving} 할인` : `Save AUD ${saving}`));
      assert.ok(renewalSelectionHref({lineId:"set",offerId,quantity:1}, "set")?.startsWith(url));
    }
  }
  t.mock.timers.setTime(Date.parse("2026-12-21T00:00:00+11:00"));
  const after = render(path);
  assert.doesNotMatch(after, /1-Week Launch Promo|Save AUD 5\b/);
  assert.match(after, /<strong>AUD 27<\/strong>/);
  assert.match(after, /Save AUD 210/);
  assert.match(after, /Family discounts do not apply/);
});

test("Dot Cake restores each pack, unit saving, photo and quantity without packaging or finish controls", () => {
  const path = "/cakes/dot-cake";
  assert.ok(render("/celebrate").includes('href="/cakes/dot-cake"'));
  assert.ok(!render("/cakes").includes('href="/cakes/dot-cake"'));
  for (const [n, price, each, saving] of [[1, "6.50", "", ""], [6, "36.00", "6.00", "7.7%"], [12, "69.00", "5.75", "11.5%"]] as const) {
    const offerId = "dot-cake-" + n;
    const url = renewalSelectionHref({ lineId: "dot", offerId, quantity: 7 });
    assert.equal(url, path + "?offer=" + offerId + "&quantity=7");
    for (const language of ["en", "ko"] as const) {
      const page = render(url!, language);
      const selected = page.match(/class="cake-detail-option is-selected"[^]*?<\/button>/)?.[0] || "";
      const picture = "studio-" + n;
      assert.ok(selected.includes(picture + "-480.webp"));
      assert.ok(page.split('class="renewal-product-media"')[1].split("<section")[0].includes(picture + "-960.webp"));
      assert.ok(selected.includes("AUD " + price));
      if (n > 1) assert.ok(selected.includes("AUD " + each) && selected.includes(saving));
      assert.match(page, /<output[^>]*>7<\/output>/);
      assert.ok(page.includes("AUD " + (Number(price) * 7).toFixed(2)));
      const story = page.split('class="renewal-short-story dot-cake-story"')[1].split("</section>")[0];
      assert.match(story, /inside-960\.webp/);
      assert.match(story, /studio-box-960\.webp/);
      assert.ok(page.includes(language === "ko" ? "딸기잼" : "strawberry jam"));
      assert.ok(page.includes(language === "ko" ? "냉장 보관" : "Keep refrigerated"));
      assert.doesNotMatch(page, /individual packaging|개별포장|Choose your finish|PHOTO COMING SOON/i);
    }
  }
});

test("Dot Cake bag names the selected pack and edits it without adding another line", () => {
  const storage = memoryStorage();
  const cart = createCustomerCartStore({ storage, owner: "guest", authFence: false });
  const line = { lineId: "dot", offerId: "dot-cake-6", quantity: 7 };
  cart.mutate(cart.ticket(), { type: "renewal-add", lines: [line] });
  const bag = render("/cart", "ko", storage);
  assert.ok(bag.includes("닷케이크 · 6개 박스"));
  assert.ok(bag.includes("7팩 / 42개"));
  const href = "/cakes/dot-cake?offer=dot-cake-6&quantity=7&edit=dot";
  assert.ok(bag.includes(href.replaceAll("&", "&amp;")));
  assert.match(render(href, "en", storage), /Update bag/);
  cart.mutate(cart.ticket(), { type: "renewal-replace", id: line.lineId, lines: [{ ...line, offerId: "dot-cake-12" }] });
  assert.equal(cart.getSnapshot().renewalLines.length, 1);
  const updated = render("/cart", "en", storage);
  assert.ok(updated.includes("Dot Cake · Box of 12"));
  assert.ok(updated.includes("7 pack(s) / 84 pieces"));
  assert.ok(updated.includes("A$483.00"));
  assert.doesNotMatch(updated, /name="promo"/);
});

test("only food product details show two standalone keepsake actions below the order controls", () => {
  for (const card of [...RENEWAL_CARDS.cakes, ...RENEWAL_CARDS.celebrate, ...RENEWAL_CARDS.chocolates]) {
    const html = render(card.href)
    if (card.id === 'brownie-cupcakes') { assert.doesNotMatch(html,/keepsake-strip/); continue }
    const strip = html.slice(html.indexOf('class="keepsake-strip"'))
    assert.ok(html.indexOf('class="keepsake-strip"') > html.indexOf('au-pave-sticky-order'), card.id)
    assert.ok(strip.includes("Complete your gift · Keepsakes"))
    assert.equal(strip.split("+ Add to bag").length - 1, 2)
    for (const item of RENEWAL_CARDS.keepsakes) {
      assert.ok(strip.includes('href="' + item.href + '"'))
      assert.ok(strip.includes(item.image.replace("-960", "-480")))
    }
  }
  assert.ok(render("/cakes/dot-cake", "ko").includes("선물에 더하는 작은 소품 · Keepsakes"))
  assert.doesNotMatch(render("/cakes/halloween-meringue"), /keepsake-strip/)
})

test("keepsakes use bilingual non-food stories, dedicated photos and quantity-only ordering", () => {
  for (const card of RENEWAL_CARDS.keepsakes) {
    for (const language of ["ko", "en"] as const) {
      const html = render(card.href + "?quantity=8", language)
      assert.ok(html.includes(card[language]))
      assert.ok(html.includes(card.id === "hogirl-keyring" ? "AUD 40.00" : "AUD 24.00"))
      assert.ok(html.includes("studio-pack-480.webp"))
      assert.match(html, /keepsake-coupon-note/)
      assert.doesNotMatch(html, /keepsake-strip|au-pave-related|allerg|refrigerat|냉장|알레르기|개별포장|Individual packaging|Choose your finish/i)
      if (card.id === "hogirl-keyring") {
        assert.match(html, /Shin Soowon|신수원/)
        assert.match(html, /video-poster-480.webp/)
        assert.match(html, /loop.mp4/)
      } else {
        assert.match(html, /daily-use-480.webp/)
        assert.match(html, /gift-use-480.webp/)
        assert.doesNotMatch(html, /<video/)
      }
    }
  }
})

test('storefront pickup waits for capabilities before offering any times', t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2027-01-07T00:00:00Z')})
  for (const path of ['/cakes', '/cakes/pave-chocolate-cake']) {
    const html = render(path)
    assert.match(html, /Checking availability|Check pickup times/)
    assert.doesNotMatch(html, /Delivery|Recipient|Postcode/)
  }
})
