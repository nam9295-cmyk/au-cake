// Public presentation only: consumed by the AU frontend and static generator, never order validation.
import { activeAuClosureWindow, ARTARMON_ADDRESS, ARTARMON_FROM, auBookingLocation, RENEWAL_PICKUP_SCHEDULE, renewalPickupCopy } from "./au-renewal-pickup-policy.js";
import { ALMOND_GIFT_BOX_ID, ALMOND_GIFT_BOX_SALE_CENTS, ALMOND_SALE_START, ALMOND_SALE_END, RENEWAL_OFFERS, MOCHI_DISPLAY_FLAVOURS, mochiFlavourName, priceRenewalOrder, roundFinishes, renewalFinishName, renewalSizeName } from "./au-renewal.js";
import { CAKE_FAMILIES, DISPLAY_GROUPS, GIFT_LINKS, MENU_NAV, SMORE_STYLES, cakeFamilyFor, collectionHref, RENEWAL_NAV, RENEWAL_CARDS, HALLOWEEN_MERINGUE_CARD, HALLOWEEN_ORDER_DEADLINE, HALLOWEEN_LAST_PICKUP, halloweenMeringueAvailable } from "./au-renewal-catalog.js";
const escape = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = cents => (cents / 100).toFixed(2);

const cards = Object.values(RENEWAL_CARDS).flat();
const seasons = {
  [HALLOWEEN_MERINGUE_CARD.id]: {
    available: halloweenMeringueAvailable,
    deadline: HALLOWEEN_ORDER_DEADLINE,
    lastPickup: HALLOWEEN_LAST_PICKUP,
  },
};
const pickupDate = new Intl.DateTimeFormat('en-AU', { dateStyle: 'long', timeZone: 'Australia/Sydney' });
// Measured from the existing public assets; tests verify against decoded files.
const imageDimensions = {'hogirl-keyring':[960,960],'cotton-pouch':[960,960],lemon:[1080,1012],'halloween-meringue':[1080,1440],pave:[1080,1012],'gateau-loaf':[1080,1012],'brownie-whole':[1080,1012],'brownie-loaf':[1024,1024],cookies:[1216,864],mochi:[1080,1012],almond:[1080,1012],'pave-chocolate':[1080,1012],eiffel:[1080,1012],'gateau-cupcakes':[480,313],'brownie-cupcakes':[912,1152],smore:[480,320],'dot-cake':[960,823],'smore-bouquet':[960,960]};
export function seoRobots(config) {
  if (config.noindex) return 'noindex, nofollow';
  return config.robots || 'index, follow';
}
export const DOT_CAKE_INFORMATION = {
  en: {
    description: 'Layered dark chocolate cake in an individual kraft cup with smooth cacao velvet cream, sweet strawberry jam and a rainbow-sprinkle topping.',
    care: 'Keep refrigerated. Contains milk (dairy), eggs, wheat and soy. Made in a facility that also handles almonds, peanuts and sesame.',
  },
  ko: {
    description: '촉촉한 초콜릿 케이크 시트 사이사이에 부드러운 카카오 벨벳크림과 달콤한 딸기잼을 층층이 채우고 레인보우 스프링클을 가득 올린 컵케이크.',
    care: '냉장 보관해 주세요. 우유, 달걀, 밀, 대두를 함유하고 있습니다. 아몬드, 땅콩, 참깨도 취급하는 시설에서 만듭니다.',
  },
};
export const KEEPSAKE_INFORMATION = {
  'hogirl-keyring': {
    en: {
      description: 'A clear acrylic lucky tiger charm (4cm × 6cm) with a black ball chain, presented with a snowy Hanok greeting card.',
      story: 'This officially licensed collaboration with Korean artist Shin Soowon brings her 2025 painting “House of Good Fortune” (45 × 52.5cm, acrylic mixed media on canvas) to life in miniature. In Korean Minhwa folk painting, the tiger stands for protection, luck and hope. Clip Hogirl onto a tote, a set of keys or a gift bag.',
      care: 'Keep dry and wipe the acrylic with a soft cloth.',
    },
    ko: {
      description: '블랙 볼체인을 단 투명 아크릴 키링(4cm × 6cm)을 눈 내리는 한옥 일러스트 카드와 함께 담았습니다.',
      story: '대전 신수원 작가님과의 정식 협업으로 2025년 원화 〈행운의 집〉(45 × 52.5cm, 캔버스에 아크릴 혼합재료)을 작은 키링에 옮겼습니다. 전통 민화에서 보호와 행운, 희망을 상징하는 호랑이를 가방이나 열쇠, 선물 포장에 달아보세요.',
      care: '물기를 피해 보관하고 부드러운 천으로 닦아주세요.',
    },
  },
  'cotton-pouch': {
    en: {
      description: 'A reusable, unbleached natural cotton drawstring pouch (13cm × 18cm) printed with the LE CHOCOLAT very goût emblem.',
      story: 'Slightly larger than a smartphone, this pouch holds 3–4 thick cookies, Almond Chocolate pouches or Eiffel Tower packs. Once the treats are gone, pull the strings closed around your everyday essentials.',
      care: 'Store the pouch in a clean, dry place. Contents shown are sold separately.',
    },
    ko: {
      description: 'LE CHOCOLAT very goût 로고가 담긴 천연 무표백 광목 스트링 파우치입니다. 가로 13cm, 세로 18cm입니다.',
      story: '스마트폰보다 넉넉한 크기로 도톰한 쿠키 3~4개나 아몬드 초콜릿, 에펠탑 초콜릿을 담아 선물하기 좋습니다. 선물을 꺼낸 뒤에는 일상 소품을 담아 복주머니처럼 끈을 조여 사용해 보세요.',
      care: '깨끗하고 건조한 곳에 보관해 주세요. 사진 속 내용물은 별도 상품입니다.',
    },
  },
};
const summaries = {
  'dot-cake': DOT_CAKE_INFORMATION.en.description,
  'christmas-gift-set': 'The Christmas Gift Set season has ended. Existing reservations are unchanged.',
  'smore-bouquet': 'A gift bouquet of 1, 3, 5 or 10 couverture chocolate-dipped marshmallow sticks with a satin ribbon. Available year-round for pickup in Artarmon, Sydney. Bulk orders welcome.',
  lemon: "Fresh Lemon Cake in boxes of 6, 8, 12 or 16. Fresh lemon glaze with optional dark chocolate finishing for AUD 0.50 per piece. Pickup in Artarmon, Sydney.",
  'halloween-meringue': 'Halloween 2026 Meringue Pops: packs of 3, 6, 12 or 24. Melrose Park, Sydney pickup Wednesday, Friday, Saturday and Sunday, ending 1 November 2026. Order at least 24 hours ahead; final orders 31 October at 1pm (Sydney).',
  pave: 'Choose a 6-inch or 8-inch Signature Chocolate Gâteau with Pavé Ganache, Cacao Velvet Cream or Fresh Vanilla Cream. Add fresh strawberries to any finish.',
  'gateau-loaf': 'Signature Chocolate Gâteau loaf in Classic, Extra Chocolate (dark or milk) or Fresh Vanilla Cream. Pickup in Artarmon, Sydney.',
  'brownie-whole': 'Brownie Basque Cheesecake in 6-inch and 8-inch rounds or a loaf. Choose Classic or Fresh Vanilla Cream. Add strawberries to a cream-covered round.',
  'brownie-loaf': 'Brownie Basque cheesecake loaf with optional Fresh Vanilla Cream. Pickup in Artarmon, Sydney.',
  cookies: 'A six-cookie set: three Chocolate Chip and three Double Chocolate. Photos and product introduction; reservations await price approval.',
  mochi: 'Seven Chocolate Mochi flavours in Sydney: choose singles or build a four-piece gift box with free box packaging. Pickup in Artarmon, Sydney.',
  almond: 'Almond chocolate in 80g pouches or 60g triangle boxes. Choose singles, 5+1 bundles, a two-pouch black tub or a four-piece gift box for pickup in Sydney.',
  'pave-chocolate': 'Pavé Chocolate in a 100g heart tin, individually or as a six-tin 5+1 bundle. A chocolate gift for pickup in Artarmon, Sydney.',
  eiffel: 'Eiffel Tower Chocolate in six-piece packs or a 5+1 bundle of six packs. Chocolate gifts for pickup in Artarmon, Sydney.',
  'gateau-cupcakes': 'Gâteau Cupcakes in boxes of six or twelve. Choose Classic, Fresh Vanilla Cream or Cacao Velvet Cream for each box.',
  'brownie-cupcakes': 'Brownie Basque Cupcakes have been discontinued. Explore our round and loaf cheesecakes. Existing reservations are unchanged.',
};
export const INDIVIDUAL_PACKAGING_COPY = {
  en: 'Individual packaging is AUD 0.50 per piece. Free when individually packaged cupcakes and lemon cakes total AUD 100 or more before discounts.',
  ko: '개별포장은 개당 AUD 0.50입니다. 개별포장을 선택한 컵케이크와 레몬케이크의 할인 전 상품 금액 합계가 AUD 100 이상이면 포장비가 무료입니다.',
};
const mochiTerms = 'Choose exactly four pieces for each gift box: the price is the sum of the selected singles and box packaging is free. Order several identical boxes, different box selections, or mixed singles. Optional individual packaging for singles is AUD 0.50 per piece; no free gift box applies to singles.';
export const MOCHI_PUBLIC_INFORMATION = {
  en: ['Original: 80g. Fruit, butter & red bean, and Yakgwa: at least 85g each. Fruit weight varies.', 'Keep refrigerated. Best enjoyed on the day. Recommended refrigerated storage: up to 3 days.', 'Contains milk, soy and wheat (Yakgwa). Made in a facility that also handles almonds, eggs, sesame and peanuts.'],
  ko: ['오리지널 80g. 과일·앙버터·약과는 개당 85g 이상이며 과일 상태에 따라 중량이 달라집니다.', '냉장 보관해주세요. 당일 섭취를 권장하며, 냉장 보관은 최대 3일 권장합니다.', '우유, 대두, 밀(약과 모찌) 포함. 아몬드, 계란, 참깨, 땅콩을 함께 취급하는 시설에서 제조됩니다.'],
};
export const CLASS_ARCHIVE_COPY = {
  en: {title:'Kids Cake Classes · Archive & Enquiries',intro:'Our 26 September–12 October 2026 school holiday program has ended. Next school holiday dates and prices are not yet confirmed.',courses:'Explore Basic · 1-tier and Advanced · 2-tier cake classes through our Custom Cake hub. Enquiries are welcome; this is not an open booking offer.',link:'Class enquiries and Custom Cake',archive:'Past school holiday cake decorating'},
  ko: {title:'키즈 케이크 클래스 · 지난 프로그램 및 문의',intro:'2026년 9월 26일–10월 12일 방학 프로그램은 종료되었습니다. 다음 방학 일정과 가격은 아직 확정되지 않았습니다.',courses:'Custom Cake에서 Basic · 1단 및 Advanced · 2단 케이크 클래스를 살펴보고 문의해주세요. 현재 신규 예약 모집 중인 프로그램은 아닙니다.',link:'클래스 문의 및 Custom Cake',archive:'지난 방학 케이크 데코레이팅'},
};
export function classArchiveSeo(siteUrl) {
  const c=CLASS_ARCHIVE_COPY.en;
  return {title:c.title+' | verygood chocolate',description:c.intro,canonical:siteUrl+'/classes',robots:'index, follow',structuredData:[{'@type':'WebPage',name:c.title,description:c.intro,url:siteUrl+'/classes'}],fallbackHtml:`<main><h1>${escape(c.title)}</h1><p>${escape(c.intro)}</p><h2>${escape(c.archive)}</h2><p>${escape(c.courses)}</p><a href="/custom-cakes">${escape(c.link)}</a></main>`};
}
const giftStarts = new Date(ALMOND_SALE_START);
const giftEnds = new Date(ALMOND_SALE_END);
const lastGiftInstant = new Date(giftEnds.getTime() - 1);
const sydneyDay = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' });
const sydneyTime = new Intl.DateTimeFormat('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' });

const pickupDayKey = new Intl.DateTimeFormat('sv-SE', { timeZone: RENEWAL_PICKUP_SCHEDULE.timezone });
const pickupDayMonth = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', timeZone: RENEWAL_PICKUP_SCHEDULE.timezone });
function pickupClock(time) {
  const [hour, minute] = time.split(':').map(Number);
  return (hour % 12 || 12) + (minute ? time.slice(2) : '') + (hour >= 12 ? 'pm' : 'am');
}

function pickupMetadata(pickup) {
  return {
    address: {
      '@type': 'PostalAddress',
      streetAddress: pickup.streetAddress,
      addressLocality: pickup.suburb,
      addressRegion: 'NSW',
      postalCode: pickup.postalCode,
      addressCountry: 'AU',
    },
    hasMap: pickup.mapUrl,
  };
}

export function auOrganizationSchema(siteUrl, site) {
  // Always publish the Artarmon commercial studio address in public SEO schema;
  // never expose the retired Melrose Park home address in Organization JSON-LD.
  const pickup = auBookingLocation(ARTARMON_FROM);
  return {
    '@type': 'Organization', '@id': siteUrl + '/#organization', name: site.brand ?? 'verygood chocolate',
    url: siteUrl, logo: siteUrl + '/favicon.png',
    description: site.organizationDescription?.replace(ARTARMON_ADDRESS, pickup.address),
    sameAs: site.socialProfiles, areaServed: { '@type': 'City', name: 'Sydney' },
    ...pickupMetadata(pickup),
  };
}

function regularPickupHours() {
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const groups = [];
  // Use Sydney's regular week in Monday-first order, independent of holiday exceptions.
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const hours = RENEWAL_PICKUP_SCHEDULE.weekdays[day];
    if (!hours) continue;
    const group = groups.find(spec => spec.opens === hours.open && spec.closes === hours.close);
    if (group) group.dayOfWeek.push(names[day]);
    else groups.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: [names[day]], opens: hours.open, closes: hours.close });
  }
  return groups;
}

function auBakerySchema(organization, home) {
  const { url, name, sameAs, areaServed, address, hasMap } = organization;
  return {
    '@type': 'Bakery', '@id': url + '/#bakery', name, url,
    image: url + (home?.poster?.src ?? '/og-image.jpg'),
    description: `Made-to-order chocolate cakes and treats crafted with chocolatier-grade couverture chocolate for pre-arranged pickup at ${ARTARMON_ADDRESS}. Pre-order only; not a walk-in shop.`,
    parentOrganization: { '@id': organization['@id'] },
    sameAs, areaServed, address, hasMap,
    openingHoursSpecification: regularPickupHours(),
  };
}

function publicPickup(now) {
  const pickup = renewalPickupCopy('en');
  const today = pickupDayKey.format(now);
  const notices = [
    ...RENEWAL_PICKUP_SCHEDULE.specialWindows
      .filter(({ endDate }) => today <= endDate)
      .map(({ startDate, endDate, open, close }) => {
        const end = new Date(endDate);
        const range = pickupDate.formatRange(new Date(startDate), end).replace(/\s*–\s*/g, '–');
        end.setUTCDate(end.getUTCDate() + 1);
        const nextDate = end.toISOString().slice(0, 10);
        const suffix = activeAuClosureWindow(nextDate)
          ? ''
          : ` Regular pickup hours resume from ${pickupDayMonth.format(end)}.`;
        return `Holiday Extended Pickup Hours: ${range}, daily ${pickupClock(open)}–${pickupClock(close)} (Sydney time).${suffix}`;
      }),
    ...RENEWAL_PICKUP_SCHEDULE.closureWindows
      .filter(({ endDate }) => today <= endDate)
      .map(({ notice }) => notice.en),
  ];
  const reopening = activeAuClosureWindow(today)?.endDate === '2026-12-31';
  const location = auBookingLocation(ARTARMON_FROM);
  const collection = `Pickup${reopening ? ' from 1 January 2027' : ''} at ${location.address}.`;
  return { ...pickup, ...location, collection, hours: [...notices, pickup.hours].join(' ') };
}

function publicPrice(choice, now) {
  if (choice.id !== ALMOND_GIFT_BOX_ID || now >= giftEnds) return 'AUD ' + money(choice.price);
  return `Regular AUD ${money(choice.price)}. Early bird AUD ${money(ALMOND_GIFT_BOX_SALE_CENTS)} from ${sydneyDay.format(giftStarts)} at ${sydneyTime.format(giftStarts)} to ${sydneyDay.format(lastGiftInstant)} (Sydney), while promotional stock lasts`;
}

// Date-bound each price so the static output stays accurate across the campaign boundaries.
function structuredOffers(choice, siteUrl, season, now) {
  const offer = {'@type':'Offer', name:choice.name, price:money(choice.price), priceCurrency:'AUD', url:siteUrl+choice.url};
  if (season) return [{...offer, validThrough:season.deadline, priceValidUntil:season.deadline.slice(0,10)}];
  if (choice.id !== ALMOND_GIFT_BOX_ID || now >= giftEnds) return [offer];
  return [
    ...(now < giftStarts ? [{...offer, validThrough:new Date(giftStarts.getTime() - 1).toISOString()}] : []),
    {...offer, price:money(ALMOND_GIFT_BOX_SALE_CENTS), validFrom:ALMOND_SALE_START, validThrough:lastGiftInstant.toISOString()},
    {...offer, validFrom:ALMOND_SALE_END},
  ];
}

function selections(card) {
  if (KEEPSAKE_INFORMATION[card.id]) return [{name:card.en, price:RENEWAL_OFFERS[card.offers[0]].price, url:card.href}];
  if (['almond', 'smore-bouquet', 'dot-cake'].includes(card.id)) return card.offers.map(id => {
    const offer = RENEWAL_OFFERS[id];
    const pouch = id === 'almond-chocoball-80g' || id === 'almond-chocoball-6pack';
    const name = pouch ? offer.name.replace(' · ', ' · Pouch · ') : offer.name;
    return {id, name, price:offer.price, url:card.href+'?offer='+id};
  });
  if (card.id==='mochi') return MOCHI_DISPLAY_FLAVOURS.map(f=>({name:`${mochiFlavourName(f.id)} · 1 piece (single)`,price:f.priceCents,url:card.href}));
  return card.offers.flatMap(id=>{
    const p=RENEWAL_OFFERS[id];
    if(p.price===null || p.provisional || p.retired) return [];
    const finishes = p.sizes ? roundFinishes(id) : p.cream ? ['basic','vanilla-fresh-cream'] : Object.keys(p.finishes ?? { basic: 0 });
    return Object.keys(p.sizes ?? {'':0}).flatMap(size => finishes.flatMap(finish => {
      const chocolates = finish === 'extra-chocolate' ? ['dark', 'milk'] : [undefined];
      return chocolates.map(chocolateType => {
        const selection = {lineId:'seo',offerId:id,quantity:1,finish,...(size?{size}:{}),...(chocolateType?{chocolateType}:{})};
        const price = priceRenewalOrder([selection]).totalPriceCents;
        const url = new URL(card.href, 'https://local.invalid');
        if (p.sizes || p.finishes || p.cream) {
          url.searchParams.set('offer',id);
          if(size) url.searchParams.set('size',size);
          url.searchParams.set('finish',finish);
          if(chocolateType) url.searchParams.set('chocolateType',chocolateType);
        }
        const name = [p.name,renewalSizeName(size),renewalFinishName(finish,'en',id),chocolateType].filter(Boolean).join(' · ');
        return { name,price,url:url.pathname+url.search };
      });
    }));
  });
}
function description(card, pickup) {
  if (KEEPSAKE_INFORMATION[card.id]) return KEEPSAKE_INFORMATION[card.id].en.description;
  return card.id==='smore' ? `S’more Sticks: 6 for AUD ${money(RENEWAL_OFFERS['smore-6'].price)} or 12 for AUD ${money(RENEWAL_OFFERS['smore-12'].price)}. Chocolate-coated marshmallow treats for Sydney celebrations.` : summaries[card.id].replace('Artarmon, Sydney', pickup.suburb + ', Sydney');
}
function imageConfig(siteUrl, card) {
  return card ? {image:siteUrl+card.image,imageType:'image/webp',imageWidth:imageDimensions[card.id][0],imageHeight:imageDimensions[card.id][1],imageAlt:card.en} : {image:siteUrl+'/og-image.jpg',imageType:'image/jpeg',imageWidth:1200,imageHeight:630,imageAlt:'VERYGOOD Chocolate Atelier Sydney'};
}
function imageHtml(card, lazy) {
  const [width,height]=imageDimensions[card.id];
  return `<img src="${card.image}" alt="${escape(card.en)}" width="${width}" height="${height}"${lazy ? ' loading="lazy"' : ''} style="max-width:100%;height:auto" />`;
}
function cakeFamiliesHtml(lazy) {
  return CAKE_FAMILIES.map(family => {
    const round = family.styles[0].card;
    const links = family.styles.map(style => {
      const unit = style.pieces > 1 ? style.pieces + ' from' : 'From';
      return `<a href="${style.card.href}">${style.en} · ${unit} A$${style.cents / 100}</a>`;
    });
    return `<article>${imageHtml(round, lazy)}<h2><a href="${round.href}">${family.en}</a></h2>${links.join(' · ')}</article>`;
  }).join('');
}
function groupCards(key) {
  if (key === 'cakes') return CAKE_FAMILIES.flatMap(f => f.styles.map(s => s.card));
  return DISPLAY_GROUPS[key].flatMap(card => card.id === 'smore' ? SMORE_STYLES : [card]);
}
function groupFacts(key, lazy, now, pickup) {
  if (key === 'cakes') return cakeFamiliesHtml(lazy);
  const gifts = key === 'keepsakes'
    ? GIFT_LINKS.map(link => `<a href="${escape(link.href)}">${escape(link.en)}</a>`).join(' · ') : '';
  return groupCards(key).map(card => cardFacts(card, lazy, now, pickup)).join('') + gifts;
}
function cardFacts(card, lazy, now, pickup) {
  if (card.id === 'christmas-gift-set') return '<p><a href="/keepsakes">Browse Gifts &amp; Extras</a> · <a href="/cakes">Browse cakes</a></p>';
  if (card.id === 'brownie-cupcakes') return '<p><a href="/cakes/brownie-cheesecake?form=whole">Round cheesecake</a> · <a href="/cakes/brownie-cheesecake?form=loaf">Cheesecake loaf</a></p>';
  const choices=selections(card);
  const keepsake = KEEPSAKE_INFORMATION[card.id]?.en;
  const care = keepsake ? `<p>${escape(keepsake.story)}</p><p>${escape(keepsake.care)}</p><p>Coupons and Family discounts do not apply to keepsakes.</p>`
    : card.id === 'dot-cake'  ? `<p>${escape(DOT_CAKE_INFORMATION.en.care)}</p>` : '';
  return `${imageHtml(card, lazy)}<h2><a href="${card.href}">${escape(card.id === 'pave' ? cakeFamilyFor("pave").en + ' · Round' : card.en)}</a></h2><p>${escape(description(card, pickup))}</p>${care}${choices.length?`<ul>${choices.map(c=>`<li>${cakeFamilyFor(card.id) ? `<a href="${escape(c.url)}">${escape(c.name)}</a>` : escape(c.name)} — ${publicPrice(c, now)}</li>`).join('')}</ul>`:'<p>Reservations are not available until the sale price is approved.</p>'}${card.id==='mochi'?`<p>${mochiTerms}</p><p>Please allow at least 24 hours before pickup.</p>${MOCHI_PUBLIC_INFORMATION.en.map(s=>`<p>${escape(s)}</p>`).join('')}`:''}${card.id==='brownie-loaf'?'<p>Loaf: Fresh Vanilla Cream +AUD 10.00.</p>':''}${card.id==='lemon'||card.id.includes('cupcakes')?`<p>${escape(INDIVIDUAL_PACKAGING_COPY.en)}</p>`:''}`;
}
function renderHomeFeatures({ links, poster }) {
  const destinations = Object.values(links).map(({ label, href, description }) =>
    `<li><a href="${escape(href)}">${escape(label)}</a> — ${escape(description)}</li>`
  );
  return `<nav aria-label="Explore the atelier"><ul>${destinations.join('')}</ul></nav>
    <img id="poster-wall" src="${escape(poster.src)}" width="${poster.width}" height="${poster.height}" alt="${escape(poster.alt)}" loading="lazy" style="max-width:100%;height:auto" />`;
}

export function renewalSeoPages(siteUrl, content, home, at = new Date()) {
  const now = new Date(at);
  const pages={};
  const navLinks = RENEWAL_NAV.map(n => `<a href="${n.href}">${escape(n.en)}</a>`);
  if (home) navLinks.push(`<a href="${escape(home.links.journal.href)}">${escape(home.links.journal.label)}</a>`);
  const nav = navLinks.join(' · ');
  const pickup = publicPickup(now);
  const localCopy = text => text.replace(ARTARMON_ADDRESS, pickup.address).replaceAll('Artarmon, Sydney', pickup.suburb + ', Sydney');
  const categoryDescriptions={
    '/':home?.description ?? 'Made-to-order cakes and chocolate creations in Sydney. Explore our menu, custom cakes and business enquiries.',
    '/cakes':'Explore Signature Chocolate Gâteau and Brownie Basque Cheesecake. Choose a 6-inch or 8-inch round, a loaf or Gâteau cupcakes for pickup in Artarmon, Sydney.',
    '/chocolates':'Explore seven-flavour Chocolate Mochi, Almond Chocolate, Pavé heart tins, Eiffel Tower Chocolate, Dot Cake, Lemon Cake and S’mores in Artarmon, Sydney.',
    '/keepsakes':'Explore the Hogirl Lucky Keyring, Very Good Cotton Pouch and chocolate gift packs for pickup in Artarmon, Sydney.',
    '/celebrate':'Explore Dot Cake, Lemon Cake, S’more Sticks and S’more Bouquet. Choose your Small Bites for pickup in Artarmon, Sydney.',
    '/custom-cakes':'Explore single-tier and two-tier custom cakes and private cake class enquiries in Sydney. Class pricing and availability by enquiry.',
    '/business':'Cakes and chocolate gifts for corporate events, café supply enquiries and menu consulting in Sydney. Explore VERYGOOD business services.',
  };
  for(const item of [{href:'/',en:'VERYGOOD Sydney'},...RENEWAL_NAV,{href:'/celebrate',en:'Small Bites'},...cards,HALLOWEEN_MERINGUE_CARD]) {
    const path=item.href.split('?')[0];if(pages[path])continue;
    const siblings=[...cards,HALLOWEEN_MERINGUE_CARD].filter(c=>c.href.split('?')[0]===path);
    const list = path === '/' ? MENU_NAV.flatMap(link => DISPLAY_GROUPS[link.href.slice(1)]) : DISPLAY_GROUPS[path.slice(1)] || [];
    const product=siblings.length>0;
    const retired = product && siblings.every(card => card.offers.every(id => RENEWAL_OFFERS[id].retired));
    const name = item.id === 'pave' ? cakeFamilyFor("pave").en + ' · Round'
      : siblings.length > 1 ? 'Brownie Basque Cheesecake · Whole & Loaf' : item.en;
    const season = seasons[item.id];
    const closed = season && !season.available(now);
    const desc = closed
      ? `Orders for ${name} have closed. Final Sydney pickup date: ${pickupDate.format(new Date(season.lastPickup))}.`
      : localCopy(product ? description(item, pickup) : categoryDescriptions[path]);
    const canonical=siteUrl+(path==='/'?'':path);
    const title = retired ? name + ' · Discontinued' : name;
    const page={title:`${title}${item.id==='halloween-meringue'?' in Sydney':''} | verygood chocolate`,description:desc,canonical,robots:'index, follow',noindex:false,output:'directory',extensionlessAlias:path!=='/',...imageConfig(siteUrl,product && item.image ? item : null),structuredData:[],fallbackHtml:''};
    if (retired) Object.assign(page, { noindex:true, robots:'noindex, nofollow' });
    if (item.id === 'pave') page.imageAlt = name;
    if(product){
      const choices=closed || retired ? [] : siblings.flatMap(selections);
      page.ogType=choices.length?'product':'website';
      page.structuredData.push({'@type':choices.length?'Product':'WebPage',name,description:desc,url:canonical,image:siblings.map(c=>c.image ? siteUrl+c.image : page.image),...(choices.length?{brand:{'@type':'Brand',name:'verygood chocolate'},offers:choices.flatMap(c=>structuredOffers(c,siteUrl,season,now))}:{})});
      const parent = MENU_NAV.find(n => n.href === collectionHref(item.id));
      page.structuredData.push({'@type':'BreadcrumbList',itemListElement:[{name:'Home',item:siteUrl},{name:parent.en,item:siteUrl+parent.href},{name,item:canonical}].map((v,i)=>({'@type':'ListItem',position:i+1,...v}))});
    }else{
      page.structuredData.push({'@type':list.length?'CollectionPage':'WebPage',name,url:canonical,...(list.length?{mainEntity:{'@type':'ItemList',itemListElement:list.map((c,i)=>({'@type':'ListItem',position:i+1,name:c.en,url:siteUrl+c.href}))}}:{})});
    }
    const services=path==='/custom-cakes'?['single','double'].map(tier=>`<section><h2>Custom Cake · ${tier==='single'?'Single Tier':'Two Tiers'}</h2><a href="/cakes/custom-cake?tier=${tier}">Request a cake</a><h2>Private Cake Class · ${tier==='single'?'Single Tier':'Two Tiers'}</h2><p>Enquire for pricing. Details and availability confirmed by enquiry.</p><a href="/custom-cakes?service=private-class&amp;tier=${tier}#private-class-enquiry">Enquire about this class</a></section>`).join('')+'<p><a href="/classes">Past kids class archive</a></p>':path==='/business'?'<p><a href="/business/events">Corporate &amp; Events</a> · <a href="/business/cafe-supply">Café Supply / Wholesale · Coming Soon</a> · <a href="/business/consulting">Consulting</a></p>':'';
    const homeContent = path === '/' ? home : undefined;
    const facts = closed ? imageHtml(item, false) + '<p><a href="/cakes">Browse current cakes</a></p>'
      : product ? siblings.map(card => cardFacts(card, false, now, pickup)).join('')
      : path === '/' ? MENU_NAV.map(link => groupFacts(link.href.slice(1), true, now, pickup)).join('')
      : list.length ? groupFacts(path.slice(1), false, now, pickup) : '';
    const menu = homeContent ? `<section id="au-collection" aria-label="The AU collection">${facts}</section>` : facts;
    page.fallbackHtml = `<main><nav>${nav}</nav>
      <h1>${escape(homeContent?.headline ?? name)}</h1>${homeContent ? `<p>${escape(content?.site?.brand ?? 'verygood chocolate')} · Sydney</p>` : ''}<p>${escape(desc)}</p>
      ${homeContent ? renderHomeFeatures(homeContent) : ''}
      ${menu}${services}
      ${closed ? '' : `<p>${escape(pickup.collection)} <a href="${escape(pickup.mapUrl)}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a></p>`}
      <p>${escape(pickup.hours)}</p><p>${escape(pickup.driver)}</p>
      ${closed || retired ? '' : '<p>Reservation requests are confirmed by our team after availability and payment checks. Choose an available pickup date when ordering.</p>'}</main>`;
    pages[path]=page;
  }
  const homepage = pages['/'];
  if (content) {
    homepage.title = content.home.title;
    const organization = auOrganizationSchema(siteUrl, content.site);
    const bakery = auBakerySchema(organization, home);
    const website = {
      '@type': 'WebSite', '@id': siteUrl + '/#website', name: organization.name, url: siteUrl,
      inLanguage: 'en-AU', description: homepage.description, publisher: { '@id': organization['@id'] },
    };
    homepage.structuredData = [organization, bakery, website, homepage.structuredData[0].mainEntity];
    const faq = content.home.faq.map(f => `<h2>${escape(f.question)}</h2><p>${escape(localCopy(f.answer))}</p>`).join('');
    homepage.fallbackHtml = homepage.fallbackHtml.replace('</main>', faq + '</main>');
  }
  if (home) {
    const { src, width, height, alt } = home.poster;
    Object.assign(homepage, { image: siteUrl + src, imageType: 'image/webp', imageWidth: width, imageHeight: height, imageAlt: alt });
  }
  return pages;
}
export function renderRenewalLlms(siteUrl, additionalEntries=[], at = new Date()) {
  const now = new Date(at);
  const pickup = publicPickup(now);
  const directions = {
    '@context': 'https://schema.org', '@type': 'Place', ...pickupMetadata(pickup),
  };
  return ['# verygood chocolate Sydney','','Official Instagram: https://www.instagram.com/verygood_syd/',`Made-to-order cakes and treats with chocolatier-grade couverture chocolate. ${pickup.collection} ${pickup.hours} Requests are confirmed by our team after availability and payment checks.`,pickup.driver,
    '', '## Pickup location', '```json', JSON.stringify(directions, null, 2), '```',
    '', '## Menu', ...RENEWAL_NAV.map(n=>`- ${n.en}: ${siteUrl}${n.href}`),
    ...MENU_NAV.flatMap(({ href, en }) => [
      '', `## ${en}`,
      ...(href === '/keepsakes' ? ['Coupons and Family discounts do not apply to keepsakes.'] : []),
      ...(href === '/chocolates' ? [INDIVIDUAL_PACKAGING_COPY.en] : []),
      ...groupCards(href.slice(1)).flatMap(c => {
        const choices = selections(c);
        const name = c.id === 'pave' ? cakeFamilyFor("pave").en + ' · Round' : c.en;
        return [
          `- ${name}: ${description(c, pickup)} ${siteUrl}${c.href}`,
          ...choices.map(o => `  - ${o.name}: ${publicPrice(o, now)}.${cakeFamilyFor(c.id) ? " " + siteUrl + o.url : ""}`),
          ...(!choices.length ? ['  Reservations await price approval.'] : []),
          ...(c.id === 'mochi' ? [mochiTerms, 'Minimum 24 hours preparation.', ...MOCHI_PUBLIC_INFORMATION.en] : []),
          ...(c.id === 'brownie-loaf' ? ['  Loaf: Fresh Vanilla Cream +AUD 10.00.'] : []),
        ];
      }),
      ...(href === '/keepsakes' ? GIFT_LINKS.map(link => `- ${link.en}: ${siteUrl}${link.href}`) : []),
    ]),
    '', `Class archive and enquiries: ${siteUrl}/classes`,CLASS_ARCHIVE_COPY.en.intro,CLASS_ARCHIVE_COPY.en.courses,...additionalEntries,''].join('\n');
}
