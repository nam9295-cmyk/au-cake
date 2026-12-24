import { FulfilmentBar } from '../features/au-checkout/FulfilmentBar'
import { useAuPickup } from '../features/au-checkout/useAuPickup'
import { amount, dateLabel, timeLabel } from '../features/au-checkout/model'
import { productLabel } from '../features/au-checkout/products'
import { formatAudCents } from "../lib/utils";
import { useHalloweenAvailability } from '../lib/use-halloween-availability';
import { KeepsakeCouponNote, KeepsakeStory, KeepsakeStrip } from "../components/Keepsakes";
import { DotCakeOptions, DotCakePhoto } from "../components/DotCake";
import { KEEPSAKE_INFORMATION, DOT_CAKE_INFORMATION, INDIVIDUAL_PACKAGING_COPY, MOCHI_PUBLIC_INFORMATION } from '../../appwrite-functions/reservation-api/src/au-renewal-seo.js';
import { keepsakeSrcSet, renewalPhoto, renewalPhotos } from "../lib/renewal-photos";
import { RenewalPhotoGallery, SixPackPhoto } from "../components/RenewalPhotoStory";
import {
  OptionButton,
  QuantityStepper,
  ProductPhoto,
  PurchaseBar,
  ViewBag,
} from "../components/ProductOptionControls";
import { AuPaveGallery } from "../components/AuPaveGallery";
import { AuDetailGallery } from "../components/AuDetailGallery";
import { AuRenewalProductStory } from "../components/AuRenewalProductStory";
import { renewalDetailPresentation } from "../lib/renewal-detail-presentation";
import { formatCurrentCakeSizeLabel } from "../lib/cake-serving";
import gateauBasic from "../assets/options/gateau-basic.webp";
import gateauChocolate from "../assets/options/gateau-onchocolate.webp";
import gateauVanilla from "../assets/options/gateau-vanilla.webp";
import cup6Basic from "../assets/options/cupcake-6-basic.webp";
import cup6Vanilla from "../assets/options/cupcake-6-vanilla.webp";
import cup6Chocolate from "../assets/options/cupcake-6-chocolate.webp";
import cup12Basic from "../assets/options/cupcake-12-basic.webp";
import cup12Vanilla from "../assets/options/cupcake-12-vanilla.webp";
import cup12Chocolate from "../assets/options/cupcake-12-chocolate.webp";
import {
  MochiBuilder,
  MochiReselectionNotice,
} from "../components/MochiBuilder";
import { AuPickupNotice } from "../components/AuPickupNotice";
import { AuServiceLandingPage } from './AuServiceLandingPage';
import { getCakeEditorialBySlug } from "../lib/cake-editorial";
import { useEffect, useState } from "react";
import { useCart, useOptionalCart } from "../CartProvider";
import { useAuLanguage } from "../lib/au-language";
import {
  RENEWAL_CARDS,
  HALLOWEEN_MERINGUE_CARD,
  halloweenMeringueAvailable,
  isHalloweenMeringue,
  RENEWAL_NAV,
  renewalCardForPath,
  type RenewalCard,
} from "../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import {
  ALMOND_GIFT_BOX_ID,
  almondGiftBoxPriceCents,
  RENEWAL_OFFERS,
  renewalFinishName,
  renewalSizeName,
  wholeCakeToppingSurchargeCents,
  priceRenewalOrder,
  type RenewalSelection,
} from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { AlmondGiftCouponNotice } from "../components/AlmondGiftCouponNotice";
import { RelatedJournal } from "../components/AuRedesignChrome";
import { mochiStartingPrice } from "../lib/mochi-price";
import { useAlmondGiftSale, useChristmasGiftSetPromo } from "../lib/use-gift-promotions";
import { GiftSetPhoto, GiftSetPrice, GiftSetPromo, GiftSetCouponNote } from "../components/ChristmasGiftSet";
import { giftSetLabel } from "../lib/christmas-gift-set";
import { smoreBouquetPacks } from "../lib/smore-bouquet-packs";
import { almondPacks } from "../lib/almond-packs";
const localPreview = import.meta.env.DEV;
const labelFinish = (f: string, ko: boolean) => renewalFinishName(f, ko ? "ko" : "en");

function cardPrice(card: RenewalCard, ko = false) {
  if (card.id === "christmas-gift-set") return <GiftSetPrice id={card.offers[0]} ko={ko} decimals />;
  if (card.id === "mochi")
    return mochiStartingPrice(ko ? "ko" : "en");
  const p = RENEWAL_OFFERS[card.offers[0]];
  return p.price === null || (p.provisional && !localPreview)
    ? ""
    : `${p.sizes ? (ko ? "기본가 " : "From ") : ""}${formatAudCents(p.price)}`;
}
function useCatalogPickup(offerId?: string, editId?: string | null) {
  const cart = useOptionalCart();
  const { language, t } = useAuLanguage();
  const lines = (cart?.renewalLines ?? []).filter(item => !editId || (item.lineId !== editId && item.parentLineId !== editId));
  if (offerId) lines.push({lineId: 'detail', offerId, quantity: 1});
  const { pickup, choice, select, retry, editingTime, setEditingTime, pickupLocation, today } = useAuPickup(cart?.owner ?? null, lines);
  const label = pickup.kind === 'closed' ? t('Temporarily closed', '임시 휴무')
    : pickup.kind !== 'open' ? t('Check availability', '수령 시간 확인 필요')
    : choice && pickup.slot.kind !== 'invalid' ? dateLabel(choice.date, language) + ' · ' + timeLabel(choice.time, language)
    : t('Check pickup times', '픽업 시간 확인');
  const pickupDate = choice?.date ?? today;
  return { label, pickupDate,
    summary: <div className="au-checkout"><FulfilmentBar language={language} compact={!!offerId} location={pickupLocation}
      value={{mode: 'pickup', pickup: choice}} availability={pickup} editing={editingTime} setEditing={setEditingTime}
      onChange={value => { if (cart?.isCurrent()) select(value.pickup); }} onRetry={retry} /></div>,
    notice: pickup.kind === 'open' && <AuPickupNotice language={language} driver showAddress={false} today={today} pickupDate={pickupDate} />,
  };
}

export function RenewalCollection({
  category,
}: {
  category: keyof typeof RENEWAL_CARDS;
}) {
  const { language, t } = useAuLanguage();
  const seasonalAvailable = useHalloweenAvailability();
  useChristmasGiftSetPromo();
  const pickup = useCatalogPickup();
  const cards = category === "cakes" && seasonalAvailable
    ? [HALLOWEEN_MERINGUE_CARD, ...RENEWAL_CARDS[category]] : RENEWAL_CARDS[category];
  return (
    <main className="renewal-page renewal-collection">
      <h1>{category === "keepsakes" ? t("Keepsakes", "굿즈 · 소품") : RENEWAL_NAV.find((n) => n.href === `/${category}`)?.en}</h1>
      {pickup.summary}
      <div className="renewal-grid">
        {cards.map((card) => (
          <article key={card.id} data-au-product={card.id}>
            <a href={card.href}>
              {card.image ? (
                <img
                  src={card.image}
                  srcSet={category === "keepsakes" ? keepsakeSrcSet(card.image) : undefined}
                  sizes={category === "keepsakes" ? "(max-width: 340px) 100vw, (max-width: 1120px) 50vw, 532px" : undefined}
                  alt={language === "ko" ? card.ko : card.en}
                  width="600"
                  height="600"
                />
              ) : (
                <ProductPhoto label={language === "ko" ? card.ko : card.en} />
              )}
              <h2>{language === "ko" ? card.ko : card.en}</h2>
              <p className="au-mobile-price">{cardPrice(card, language === "ko")}</p>
              {card.id === "halloween-meringue" && <p className="renewal-card-note">{t("Halloween special · Final pickup 1 November · 24 hours notice", "할로윈 한정 · 11월 1일까지 픽업 · 최소 24시간 전 주문")}</p>}
              {card.id === "brownie-cupcakes" && <p className="renewal-card-note">{t("Reservations awaiting price approval", "가격 승인 후 예약 안내")}</p>}
              {["mochi", "cookies"].includes(card.id) && (
                <p className="renewal-card-note">
                  {t(
                    card.id === "mochi" ? "Please allow at least 24 hours before pickup" : "Reservations awaiting price approval",
                    card.id === "mochi" ? "픽업까지 최소 24시간이 필요합니다" : "가격 확정 후 예약 안내",
                  )}
                </p>
              )}
            </a>
          </article>
        ))}
      </div>
      <RelatedJournal path={`/${category}`} />
    </main>
  );
}
function AlmondPackPhoto({ id, language, option = false }: { id: string; language: "en" | "ko"; option?: boolean }) {
  const pack = almondPacks[id];
  if (pack.sixPack) return <SixPackPhoto src={pack.image} label={pack[language]} />;
  const src = pack.thumbnail ?? pack.image;
  return <ProductPhoto src={src} label={pack[language]} option={option}
    srcSet={pack.thumbnail && !option ? `${src} 480w, ${pack.image} 960w` : undefined}
    sizes={pack.thumbnail && !option ? "(max-width: 767px) 100vw, (max-width: 1099px) calc(100vw - 64px), 50vw" : undefined} />;
}

function BouquetPhoto({ id, language, option = false }: { id: string; language: "en" | "ko"; option?: boolean }) {
  const pack = smoreBouquetPacks[id];
  return <ProductPhoto option={option} src={pack.photo + "-480.webp"}
    srcSet={option ? undefined : `${pack.photo}-480.webp 480w, ${pack.photo}-960.webp 960w`}
    sizes={option ? undefined : "(max-width: 1099px) 100vw, 50vw"}
    label={language === "ko" ? `스모어 부케 · ${pack.ko}` : `S’more Bouquet · ${pack.en}`} />;
}

function restoreQuantity(id: string, raw: string | number) {
  const quantity = Number(raw);
  return Number.isSafeInteger(quantity) && quantity > 0 && (quantity <= 5 || RENEWAL_OFFERS[id].bulkOrder) ? quantity : 1;
}

function packFromUrl(card: RenewalCard, query: URLSearchParams, fallback = card.offers[0]) {
  const requested = query.get("offer") || fallback;
  if (requested === "almond-chocoball-80g" && query.get("almondPackaging") === "triangle-box" && card.id === "almond")
    return "almond-triangle-60g";
  return card.offers.includes(requested) ? requested : card.offers[0];
}

function cupcakePacks(card: RenewalCard, query: URLSearchParams, edit?: RenewalSelection) {
  const selected = edit?.offerId || packFromUrl(card, query);
  const finishes = RENEWAL_OFFERS[selected].finishes;
  const finish = query.get("finish") || edit?.finish || "basic";
  const quantity = restoreQuantity(selected, query.get("quantity") || edit?.quantity || 1);
  return Object.fromEntries(card.offers.map(id => [id, {
    quantity: id === selected ? quantity : 0,
    finish: id === selected && finishes && Object.hasOwn(finishes, finish) ? finish : "basic",
    packaging: id === selected && edit?.individualPackaging === true,
  }]));
}

function Product({ card }: { card: RenewalCard }) {
  const { language, t } = useAuLanguage(),
    ko = language === "ko";
  const seasonalAvailable = useHalloweenAvailability();
  const almondSale = useAlmondGiftSale();
  const christmasSale = useChristmasGiftSetPromo();
  const isGiftSet = card.id === "christmas-gift-set";
  const isDotCake = card.id === "dot-cake";
  const keepsake = KEEPSAKE_INFORMATION[card.id]?.[language];
  const packOnly = isGiftSet || isDotCake || !!keepsake;
  const seasonal = card.id === "halloween-meringue";
  const seasonalClosed = seasonal && !seasonalAvailable;
  const cart = useCart(),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState<{key:string; lines:readonly RenewalSelection[]} | null>(null);
  const params = new URLSearchParams(window.location.search);
  const editId = params.get("edit");
  const retiredAlmond = card.id === "almond" && cart.almondReselectionLines.find(line => line.lineId === editId);
  // The saved parent and extras are authoritative while reselecting a retired
  // size. A query parameter alone must never resolve the selection.
  const savedCake = cart.cakeReselectionLines?.find(line =>
    line.lineId === editId && !line.parentLineId && card.offers.includes(line.offerId));
  const editLine = savedCake || cart.renewalLines.find(line => line.lineId === editId && card.offers.includes(line.offerId));
  const initialOffer = editLine?.offerId || packFromUrl(card, params, retiredAlmond ? "almond-triangle-60g" : card.offers[0]);
  const [offerId, setOffer] = useState(initialOffer),
    [size, setSize] = useState(savedCake?.size || params.get("size") || editLine?.size || (RENEWAL_OFFERS[initialOffer].sizes ? Object.keys(RENEWAL_OFFERS[initialOffer].sizes!)[0] : "6in")),
    [finish, setFinish] = useState(savedCake?.finish || params.get("finish") || editLine?.finish || "basic"),
    [chocolateType, setChocolate] = useState(savedCake?.chocolateType || params.get("chocolateType") || editLine?.chocolateType || "dark");
  const pickup = useCatalogPickup(offerId, editId);
  const [quantity, setQuantity] = useState(() => restoreQuantity(initialOffer, savedCake?.quantity || params.get("quantity") || editLine?.quantity || 1));
  const [chocolateIcingCount, setChocolateIcingCount] = useState(0);
  const [lemonPackaging, setLemonPackaging] = useState(false);
  const [packs, setPacks] = useState(() => cupcakePacks(card, params, editLine));
  const [addons, setAddons] = useState<Record<string, number>>(() => Object.fromEntries((savedCake ? cart.cakeReselectionLines : cart.renewalLines).filter(line => line.parentLineId === editId).map(line => [line.offerId, line.quantity])));
  const editorial = getCakeEditorialBySlug(
    card.href.split("?")[0].split("/").at(-1)!,
    language,
  );
  const presentation = renewalDetailPresentation(card, size, finish);
  const p = RENEWAL_OFFERS[offerId],
    isCup = p.family === "cupcake";
  const wholeCake = ["pave-cake", "brownie-whole"].includes(offerId);
  const needsSize = !!p.sizes && !Object.hasOwn(p.sizes, size);
  const needsDark = offerId === "pave-cake" && chocolateType === "milk";
  useEffect(() => {
    const url = new URL(window.location.href);
    // A single-offer URL cannot describe a mix of two different cupcake boxes.
    const selected = isCup ? Object.keys(packs).filter(id => packs[id].quantity > 0) : [offerId];
    if (selected.length === 1) {
      const id = selected[0];
      url.searchParams.set("offer", id);
      if (packOnly) url.searchParams.delete("finish");
      else url.searchParams.set("finish", isCup ? packs[id].finish : finish);
      url.searchParams.set("quantity", String(isCup ? packs[id].quantity : quantity));
    } else {
      for (const key of ["offer", "finish", "quantity"]) url.searchParams.delete(key);
    }
    if (p.sizes) url.searchParams.set("size", size);
    else url.searchParams.delete("size");
    if (needsDark || p.chocolate || (offerId === "pound-cake" && finish === "extra-chocolate")) url.searchParams.set("chocolateType", chocolateType);
    else url.searchParams.delete("chocolateType");
    url.searchParams.delete("almondPackaging");
    window.history.replaceState(window.history.state, "", url);
  }, [offerId, size, finish, p.sizes, p.chocolate, needsDark, chocolateType, quantity, isCup, packOnly, packs]);
  useEffect(() => {
    const restore = () => {
      const query = new URLSearchParams(window.location.search);
      const id = packFromUrl(card, query, isCup ? card.offers[0] : initialOffer);
      if (isCup) setPacks(cupcakePacks(card, query));
      setOffer(id);
      setSize(query.get("size") || Object.keys(RENEWAL_OFFERS[id].sizes || {})[0] || "6in");
      setFinish(query.get("finish") || "basic");
      setChocolate(query.get("chocolateType") || "dark");
      setQuantity(restoreQuantity(id, query.get("quantity") || 1));
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [card, initialOffer, isCup]);
  let selection: RenewalSelection[] = [];
  if (isCup)
    selection = card.offers
      .filter((id) => packs[id].quantity > 0)
      .map((id, i) => ({
        lineId: `preview-${i}`,
        offerId: id,
        quantity: packs[id].quantity,
        finish: packs[id].finish,
        individualPackaging: packs[id].packaging,
      }));
  else
    selection = [
      {
        lineId: "preview-0",
        offerId,
        quantity,
        ...(!packOnly && { finish }),
        individualPackaging: p.family === "lemon" && lemonPackaging,
        ...(p.family === "lemon" ? { chocolateIcingCount } : {}),
        ...(p.sizes ? { size } : {}),
        ...(p.chocolate ||
        (offerId === "pound-cake" && finish === "extra-chocolate")
          ? { chocolateType }
          : {}),
      },
    ];
  if (p.family === "cake")
    for (const [id, n] of Object.entries(addons))
      if (n > 0)
        selection.push({
          lineId: `preview-${id}`,
          offerId: id,
          quantity: n,
          parentLineId: "preview-0",
        });
  let quote: ReturnType<typeof priceRenewalOrder> | null = null,
    reason = "";
  try {
    if (!needsDark) quote = priceRenewalOrder(selection, { localPreview });
  } catch (e) {
    reason = e instanceof Error ? e.message : "INVALID_SELECTION";
  }
  const selectionKey = JSON.stringify(selection);
  const added = saved?.key === selectionKey && saved.lines === cart.renewalLines;
  const viewBag = added ? <ViewBag lines={cart.renewalLines} /> : null;
  const saveLabel = saving ? t("Saving…", "저장 중…") : editId ? t("Update bag", "장바구니 수정") : t("Add to bag", "장바구니에 담기");
  function finishImage(id: string, f: string) {
    const photos = renewalPhotos(id === "brownie-loaf" ? id : id.startsWith("brownie-cupcakes-") ? "brownie-cupcakes" : "");
    if (photos.length) return renewalPhoto(photos[f === "basic" ? 0 : 2]);
    const images: Record<string, Record<string, string>> = {
      "pound-cake": {
        basic: gateauBasic,
        "extra-chocolate": gateauChocolate,
        "vanilla-fresh-cream": gateauVanilla,
      },
      "cupcake-half-dozen": {
        basic: cup6Basic,
        "vanilla-fresh-cream": cup6Vanilla,
        "chocolate-buttercream": cup6Chocolate,
      },
      "cupcake-dozen": {
        basic: cup12Basic,
        "vanilla-fresh-cream": cup12Vanilla,
        "chocolate-buttercream": cup12Chocolate,
      },
    };
    return images[id]?.[f];
  }
  const extras = [
    {
      id: "addon-pave",
      en: "Pavé Chocolate · 100g",
      ko: "파베 초콜릿 · 100g",
      image: renewalPhoto("extra-pave"),
    },
    {
      id: "addon-cream",
      en: "Vanilla Cream Box · 100g",
      ko: "생크림 박스 · 100g",
      image: renewalPhoto("extra-cream"),
    },
    {
      id: "addon-almond",
      en: "Almond Chocolate · 80g",
      ko: "아몬드 초콜릿 · 80g",
      image: "/products/chocolates/almond-chocoball.webp",
    },
    {
      id: "addon-eiffel",
      en: "Eiffel Tower · 6 pieces",
      ko: "에펠탑 · 6피스",
      image: "/products/chocolates/eiffel-tower-chocolate.webp",
    },
  ];
  const packLabel = (id: string) => {
    const o = RENEWAL_OFFERS[id];
    if (isGiftSet) return giftSetLabel(id, ko);
    if (smoreBouquetPacks[id]) return smoreBouquetPacks[id][language];
    if (almondPacks[id]) return almondPacks[id][language];
    if (isHalloweenMeringue(id)) return ({3: t("Taster · 3 pieces", "맛보기 · 3개"), 6: t("Half dozen · 6 pieces", "하프더즌 · 6개"), 12: t("Dozen · 12 pieces", "더즌 · 12개"), 24: t("Double dozen · 24 pieces", "더블더즌 · 24개")} as Record<number, string>)[o.pieces];
    if (o.bundle) return t("5 + 1 packs", "5 + 1팩");
    if (id.includes("100g")) return t("Heart tin · 100g", "하트 통 · 100g");
    return `${o.pieces}${t(" pieces", "개")}`;
  };
  async function add() {
    if (saving || !quote) return;
    setSaved(null);
    if (seasonal && !halloweenMeringueAvailable()) {
      setError(t("Seasonal orders have closed. Existing reservations are unchanged.", "시즌 주문이 마감되었습니다. 기존 예약은 유지됩니다."));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const ids = new Map(
        selection.map((l) => [l.lineId, crypto.randomUUID()]),
      );
      const next = selection.map((l) => ({
        ...l,
        lineId: ids.get(l.lineId)!,
        ...(l.parentLineId ? { parentLineId: ids.get(l.parentLineId)! } : {}),
      }));
      priceRenewalOrder(next, { localPreview });
      const failed = t("Your bag could not be updated. Please try again.", "장바구니에 저장하지 못했습니다. 다시 시도해 주세요.");
      if (editId) {
        if (!editLine && !retiredAlmond) throw new Error("CART_ITEM_CHANGED");
        if (!cart.replaceRenewal(editId, next)) return setError(failed);
        window.location.replace("/cart");
      } else {
        const lines = await cart.addRenewal(next);
        if (!lines) return setError(failed);
        setSaved({key:selectionKey, lines});
      }
    } catch {
      setError(
        t(
          "Please check your selections and quantities.",
          "선택과 수량을 확인해주세요.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <main className="renewal-page renewal-detail au-product-detail">
      <div className="au-pave-hero">
        <div className="renewal-product-media">
          {card.id === "pave" ? (
            <AuPaveGallery fulfilmentLabel={pickup.label} key={`${size}-${finish}`} mini={size === "4in"} strawberries={finish === "fresh-strawberries"} />
          ) : isDotCake ? (
            <DotCakePhoto id={offerId} ko={ko} />
          ) : isGiftSet ? (
            <GiftSetPhoto id={offerId} ko={ko} />
          ) : card.id === "smore-bouquet" ? (
            <BouquetPhoto id={offerId} language={language} />
          ) : renewalPhotos(card.id).length ? (
            <RenewalPhotoGallery id={card.id} title={ko ? card.ko : card.en} />
          ) : presentation ? (
            <AuDetailGallery key={`${card.id}-${offerId}-${size}-${finish}`} presentation={presentation}
              coverRole={offerId === ALMOND_GIFT_BOX_ID ? "gift-set" : undefined}
              cover={card.id === "almond" && <AlmondPackPhoto id={offerId} language={language} />} />
          ) : (
            <ProductPhoto src={card.image} label={ko ? card.ko : card.en}
              srcSet={keepsake ? keepsakeSrcSet(card.image) : undefined}
              sizes={keepsake ? "(max-width: 768px) 100vw, 540px" : undefined} />
          )}
        </div>
        <section className="renewal-options au-pave-purchase">
          <a
            href={
              keepsake ? "/keepsakes" : RENEWAL_CARDS.celebrate.some(item => item.id === card.id)
                ? "/celebrate"
                : !p.family
                  ? "/chocolates"
                  : "/cakes"
            }
          >
            {t("Back to collection", "상품 목록")}
          </a>
          <header>
            <h1>{ko ? card.ko : card.en}</h1>
            {isDotCake && <p>{DOT_CAKE_INFORMATION[language].description}</p>}
            {isGiftSet && <p>{t(
              "1 × Almond Chocolate Triangle Box (60g) + 2 × Christmas Gâteau Cupcakes (festive buttercream & toppers) + brand postcard, packed in a clear-window kraft gift box.",
              "아몬드 초코볼 삼각박스(60g) 1개 + 크리스마스 갸또 컵케이크 2개(민트·코랄 버터크림 데코) + 브랜드 엽서, 창문 크라프트 기프트 박스 포장.",
            )}</p>}
            {keepsake ? <>
              <p>{keepsake.description}</p>
              <strong>{cardPrice(card, ko)}{t(" each", " / 개")}</strong>
            </> : <p>
              {t(
                "Made to order. Availability is confirmed after your request.",
                "주문 제작 상품입니다. 신청 후 가능 여부를 확인해드립니다.",
              )}
            </p>}
          </header>
          {pickup.summary}
          {isGiftSet && christmasSale && <GiftSetPromo ko={ko} />}
          {seasonal && <div className="renewal-seasonal-note" role="status">
            <p>{seasonalClosed ? t("Seasonal orders have closed. Existing reservations are unchanged.", "시즌 주문이 마감되었습니다. 기존 예약은 유지됩니다.") : t("Halloween special · Final pickup Sunday 1 November 2026", "할로윈 한정 · 마지막 픽업 2026년 11월 1일 일요일")}</p>
            <p>{t("Order at least 24 hours before pickup. Final orders: Saturday 31 October, 1pm (Sydney).", "픽업 최소 24시간 전에 주문해주세요. 최종 마감: 10월 31일 토요일 오후 1시 (시드니).")}</p>
          </div>}
          {card.id.startsWith("brownie-") && p.family === "cake" && (
            <nav className="renewal-inline">
              <a href="/cakes/brownie-cheesecake?form=whole">
                {t("Whole Cake", "홀케이크")}
              </a>
              <a href="/cakes/brownie-cheesecake?form=loaf">
                {t("Loaf", "로프")}
              </a>
            </nav>
          )}
          {isDotCake ? (
            <DotCakeOptions offers={card.offers} selected={offerId} onSelect={setOffer} ko={ko} />
          ) : !isCup && card.offers.length > 1 && (
            <fieldset className="au-pave-fieldset">
              <legend>{t("Choose your pack", "구성 선택")}</legend>
              <div className={`renewal-option-grid${seasonal ? " renewal-meringue-options" : ""}`}>
                {card.offers.map((id) => (
                  <OptionButton
                    key={id}
                    active={offerId === id}
                    onClick={() => {
                      setOffer(id);
                      setFinish("basic");
                      setChocolateIcingCount(0);
                    }}
                  >
                    {isGiftSet ? <GiftSetPhoto id={id} ko={ko} option /> : card.id === "almond" ? <AlmondPackPhoto id={id} language={language} option /> : card.id === "smore-bouquet" ? <BouquetPhoto id={id} language={language} option /> : seasonal ? null : ["pave-six-plus-one", "eiffel-six-plus-one"].includes(id) ? (
                      <SixPackPhoto src={card.image} label={packLabel(id)} />
                    ) : (
                      <ProductPhoto option src={p.family === "lemon" || id === card.offers[0] || id === "smore-12" ? card.image : undefined} label={packLabel(id)} />
                    )}
                    <strong>{packLabel(id)}</strong>
                    {isGiftSet ? <GiftSetPrice id={id} ko={ko} /> : <span className="au-pave-option-price">
                      {id === ALMOND_GIFT_BOX_ID && almondSale && <del>{formatAudCents(RENEWAL_OFFERS[id].price!)}</del>}
                      {formatAudCents(id === ALMOND_GIFT_BOX_ID ? almondGiftBoxPriceCents() : RENEWAL_OFFERS[id].price!)}
                    </span>}
                    {id === ALMOND_GIFT_BOX_ID && almondSale && <span className="renewal-almond-sale">{t("20% off through 6 Dec", "12월 6일까지 20% 할인")}</span>}
                    {seasonal && <span className="renewal-per-piece">{formatAudCents(RENEWAL_OFFERS[id].price! / RENEWAL_OFFERS[id].pieces)}{t(" each", " / 개")}</span>}
                  </OptionButton>
                ))}
              </div>
              {isGiftSet && <>
                <GiftSetCouponNote ko={ko} />
                <p>{t("Keep refrigerated for the fresh buttercream cupcakes. Contains milk, soy, eggs, wheat and almonds.", "버터크림 컵케이크의 신선도를 위해 냉장 보관해 주세요. 우유, 대두, 달걀, 밀, 아몬드 함유.")}</p>
              </>}
              {offerId === ALMOND_GIFT_BOX_ID && almondSale && <AlmondGiftCouponNotice />}
            </fieldset>
          )}
          {p.sizes && (
            <fieldset className="au-pave-fieldset">
              <legend>{t("Choose your size", "사이즈 선택")}</legend>
              {needsSize && <p role="alert">{t("Choose a new size. Your previous size is no longer available.", "이전 사이즈는 판매가 종료되었습니다. 사이즈를 다시 선택해 주세요.")}</p>}
              {savedCake && <a href="/cart">{t("Cancel", "취소")}</a>}
              <div className="au-pave-size-options">
                {Object.keys(p.sizes).map((s) => {
                  const serving =
                    offerId === "pave-cake"
                      ? formatCurrentCakeSizeLabel("pave-cake", s as "6in")
                          ?.split("|")[1]
                          ?.trim()
                      : null;
                  return (
                    <OptionButton
                      key={s}
                      active={size === s}
                      onClick={() => setSize(s)}
                    >
                      <strong>{renewalSizeName(s, language)}</strong>
                      {serving && (
                        <span>
                          {ko
                            ? serving.replace("serves approx.", "약") + "인분"
                            : serving}
                        </span>
                      )}
                      <span className="au-pave-option-price">
                        {formatAudCents(p.sizes![s])}
                      </span>
                    </OptionButton>
                  );
                })}
              </div>
            </fieldset>
          )}
          {isCup ? (
            card.offers.map((id) => {
              const offer = RENEWAL_OFFERS[id],
                pack = packs[id];
              return (
                <fieldset
                  key={id}
                  className={`au-pave-fieldset renewal-cup-pack${pack.quantity ? " is-selected" : ""}`}
                >
                  <legend>
                    {offer.pieces}
                    {t(" cupcakes per box", "개 / 박스")}
                  </legend>
                  <div className="renewal-option-grid">
                    {Object.entries(offer.finishes!).map(([f, cents]) => (
                      <OptionButton
                        key={f}
                        active={pack.finish === f}
                        onClick={() =>
                          setPacks({ ...packs, [id]: { ...pack, finish: f } })
                        }
                      >
                        <ProductPhoto
                          option
                          src={finishImage(id, f)}
                          label={labelFinish(f, ko)}
                        />
                        <strong>{labelFinish(f, ko)}</strong>
                        <span className="au-pave-option-price">
                          {!offer.provisional || localPreview
                            ? formatAudCents(cents)
                            : t("Price awaiting approval", "가격 승인 대기")}
                        </span>
                        <span>
                          {f !== "basic" && (!offer.provisional || localPreview)
                            ? `+ ${formatAudCents(cents - offer.finishes!.basic)}`
                            : t("Included", "기본 구성")}
                        </span>
                      </OptionButton>
                    ))}
                  </div>
                  <QuantityStepper
                    label={`${offer.pieces}${t("-piece boxes", "개 박스 수")}`}
                    value={pack.quantity}
                    onChange={(n) =>
                      setPacks({ ...packs, [id]: { ...pack, quantity: n } })
                    }
                  />
                  <p>
                    {pack.quantity}
                    {t(" boxes", "박스")} · {pack.quantity * offer.pieces}
                    {t(" cupcakes", "개")}
                  </p>
                </fieldset>
              );
            })
          ) : (
            <>
              {p.family === "lemon" && <fieldset className="au-pave-fieldset">
                <legend>{t("Choose your finish", "마감 선택")}</legend>
                <p>{t("Fresh lemon zest icing included. Dark couverture chocolate: +AUD 0.50 per piece.", "생레몬 제스트 아이싱 기본 포함 · 다크 커버춰 초콜릿 개당 AUD 0.50 추가")}</p>
                <QuantityStepper label={t("Dark chocolate pieces per box", "박스당 초콜릿 마감 개수")} value={chocolateIcingCount} min={0} max={p.pieces} onChange={setChocolateIcingCount} />
                <p>{t("Lemon icing", "레몬 아이싱")} {p.pieces-chocolateIcingCount} · {t("Dark chocolate", "다크 초콜릿")} {chocolateIcingCount}</p>
              </fieldset>}
              {(wholeCake || p.finishes || p.cream) && (
                <fieldset className="au-pave-fieldset">
                  <legend>{t("Choose your finish", "토핑 선택")}</legend>
                  <div className="renewal-option-grid">
                    {Object.keys(
                      wholeCake ? (offerId === "pave-cake" ? { basic: 0, "fresh-strawberries": 0 } : { basic: 0, "vanilla-fresh-cream": 0, "vanilla-fresh-cream-strawberries": 0 }) : p.finishes || { basic: 0, "vanilla-fresh-cream": 1000 },
                    ).map((f) => {
                      const delta = wholeCake ? (needsSize ? null : wholeCakeToppingSurchargeCents(offerId, size, f)) : p.cream
                        ? f === "basic"
                          ? 0
                          : 1000
                        : p.finishes![f] - p.finishes!.basic;
                      return (
                        <OptionButton
                          key={f}
                          active={finish === f}
                          onClick={() => setFinish(f)}
                        >
                          {!wholeCake && <ProductPhoto
                            option
                            src={finishImage(offerId, f)}
                            label={labelFinish(f, ko)}
                          />}
                          <strong>{labelFinish(f, ko)}</strong>
                          {delta !== null && <span className="au-pave-option-price">
                            {delta
                              ? `+ ${formatAudCents(delta)}${wholeCake ? t(" per cake", " / 케이크 1개") : ""}`
                              : t("Included", "기본 구성")}
                          </span>}
                        </OptionButton>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {offerId === "pave-cake" && <div className="renewal-dark-chocolate-note">
                <p>{t("Made with dark chocolate.", "다크 초콜릿으로 만듭니다.")}</p>
                {chocolateType === "milk" && <>
                  <p role="alert">{t("Milk chocolate is no longer available. Choose Dark to confirm a new selection.", "밀크 초콜릿 판매가 종료되었습니다. 다크를 직접 선택해 새 구성을 확인해주세요.")}</p>
                  <button type="button" onClick={() => setChocolate("dark")}>{t("Choose Dark", "다크 선택")}</button>
                </>}
              </div>}
              {((p.chocolate && offerId !== "pave-cake") ||
                (offerId === "pound-cake" && finish === "extra-chocolate")) && (
                <fieldset className="au-pave-fieldset">
                  <legend>{t("Chocolate", "초콜릿")}</legend>
                  <div className="renewal-option-grid">
                    {["dark", "milk"].map((c) => (
                      <OptionButton
                        key={c}
                        active={chocolateType === c}
                        onClick={() => setChocolate(c)}
                      >
                        <strong>
                          {c === "dark" ? t("Dark", "다크") : t("Milk", "밀크")}
                        </strong>
                      </OptionButton>
                    ))}
                  </div>
                </fieldset>
              )}
              {card.id === "cookies" && (
                <p>
                  {t(
                    "6 cookies per box · 3 Chocolate Chip + 3 Double Chocolate.",
                    "6개 세트 · 초코칩 3개 + 더블초코 3개.",
                  )}
                </p>
              )}
              <QuantityStepper
                label={t("Quantity", "수량")}
                min={1}
                value={quantity}
                onChange={setQuantity}
              />
            </>
          )}
          {p.family === "cake" && (
            <details className="au-fold">
              <summary>{t('Extras · 5% off', '추가 상품 · 5% 할인')}
                {quote?.lines.filter(line => line.selection.parentLineId).map(line =>
                  <small key={line.productId}>{productLabel(line.productId, language)} × {line.quantity} +{amount(line.totalPriceCents)}</small>)}
              </summary>
              <div className="renewal-extras-grid">
                {extras.map((extra) => {
                  const n = addons[extra.id] || 0,
                    name = ko ? extra.ko : extra.en;
                  const extraQuote = priceRenewalOrder(
                    [
                      {
                        lineId: "preview-0",
                        offerId,
                        quantity: 1,
                        ...(p.sizes ? { size: Object.keys(p.sizes)[0] } : {}),
                      },
                      {
                        lineId: "extra-price",
                        offerId: extra.id,
                        quantity: 1,
                        parentLineId: "preview-0",
                      },
                    ],
                    { localPreview },
                  );
                  const cents = extraQuote.lines[1].totalPriceCents;
                  return (
                    <div
                      key={extra.id}
                      data-extra={extra.id}
                      className={`renewal-extra-card${n ? " is-selected" : ""}`}
                    >
                      <ProductPhoto option src={extra.image} label={name} />
                      <strong>{name}</strong>
                      <span className="au-mobile-price">{formatAudCents(cents)}</span>
                      <QuantityStepper
                        label={name}
                        value={n}
                        onChange={(v) =>
                          setAddons({ ...addons, [extra.id]: v })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </details>
          )}
          {!isDotCake && !keepsake && <details className="au-fold">
            <summary>{t('Packaging', '포장')}
              {quote?.individualPackagingFeeCents ? <small>{t('Individually wrapped', '개별 포장')} · {quote.individualPackagingPieces} +{amount(quote.individualPackagingFeeCents)}</small>
                : <small>{t('Standard packaging included', '기본 포장 포함')}</small>}
            </summary>
            {isCup ? <>
              <p>{INDIVIDUAL_PACKAGING_COPY[language]}</p>
              {card.offers.map(id => {
                const pack = packs[id];
                return <OptionButton key={id} active={pack.packaging}
                  onClick={() => setPacks({...packs, [id]: {...pack, packaging: !pack.packaging}})}>
                  <strong>{RENEWAL_OFFERS[id].pieces} · {t("Individual packaging", "개별포장")}</strong>
                  <span>{t("AUD 0.50 per cupcake", "컵케이크 개당 AUD 0.50")}</span>
                </OptionButton>;
              })}
            </> : p.family === 'lemon' ? (
              <OptionButton active={lemonPackaging} onClick={() => setLemonPackaging(!lemonPackaging)}>
                <strong>{t("Individual packaging", "개별포장")}</strong>
                <span>{INDIVIDUAL_PACKAGING_COPY[language]}</span>
              </OptionButton>
            ) : <p>{t('No additional packaging charge.', '별도 포장 비용이 없습니다.')}</p>}
          </details>}
          {quote && (
            <div className="renewal-total" aria-live="polite">
              <p>
                {t("Product subtotal", "상품 소계")}{" "}
                <span className="au-mobile-price">{formatAudCents(quote.subtotalCents)}</span>
              </p>
              {quote.discountCents > 0 && (
                <p>
                  {t("Extra savings", "추가상품 할인")} −
                  <span className="au-mobile-price">{formatAudCents(quote.discountCents)}</span>
                </p>
              )}
              {!isDotCake && !keepsake && <p>
                {t("Packaging", "포장비")}{" "}
                <span className="au-mobile-price">{formatAudCents(quote.individualPackagingFeeCents)}</span>
              </p>}
              <strong><span className="au-mobile-price">{formatAudCents(quote.totalPriceCents)}</span></strong>
              {localPreview &&
                quote.lines.some((l) => l.priceStatus === "provisional") && (
                  <p>
                    {t(
                      "Local preview price — approval pending",
                      "로컬 검수용 잠정가 · 운영 승인 대기",
                    )}
                  </p>
                )}
            </div>
          )}
          {!quote && !needsDark && !needsSize && (
            <p role="status">
              {reason === "PRICE_UNAVAILABLE" || reason === "PROVISIONAL_PRICE"
                ? t(
                    "Please contact us to enquire about this selection.",
                    "이 구성은 문의해주세요.",
                  )
                : t(
                    "Please check your quantities and selections.",
                    "수량과 구성을 확인해주세요.",
                  )}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="au-detail-purchase">
            {viewBag ?? <button className="au-pave-order-button" type="button"
              disabled={saving || !quote || seasonalClosed} onClick={add}>{saveLabel}</button>}
          </div>
          {pickup.notice}
          {p.newProduct && (
            <p>
              {t(
                "Reservations will open after the sale price is approved. Please allow at least 24 hours before collection.",
                "판매가 확정 후 예약 접수를 엽니다. 픽업까지 최소 24시간이 필요합니다.",
              )}
            </p>
          )}
          {!keepsake && editorial && (
            <p>
              {"ingredientsAndAllergens" in editorial
                ? editorial.ingredientsAndAllergens.allergens
                : editorial.ingredients.allergens}
            </p>
          )}
          {keepsake ? <KeepsakeCouponNote /> : <p>
            {t(
              "Please contact us about ingredients and allergies before ordering.",
              "원재료와 알레르기는 주문 전 문의해주세요.",
            )}
          </p>}
        </section>
      </div>
      {viewBag ? <div className="au-pave-sticky-order">{viewBag}</div> : <PurchaseBar
        label={saveLabel}
        total={
          quote ? formatAudCents(quote.totalPriceCents)
            : needsSize ? t("Choose a size", "사이즈 다시 선택")
            : needsDark ? t("Choose Dark", "다크 선택") : t("Enquire", "문의해주세요")
        }
        disabled={saving || !quote || seasonalClosed}
        onAdd={add}
      />}
      {keepsake ? <KeepsakeStory card={card} /> : <>
        <AuRenewalProductStory card={card} language={language} pickupDate={pickup.pickupDate} />
        <RelatedJournal path={card.href.split("?")[0]} />
        {!seasonal && <KeepsakeStrip />}
      </>}
    </main>
  );
}

function MochiProduct({ card }: { card: RenewalCard }) {
  const { t, language } = useAuLanguage(),
    cart = useCart();
  const pickup = useCatalogPickup("mochi");
  return (
    <main className="renewal-page renewal-detail au-product-detail">
      <a href="/chocolates">{t("Back to collection", "상품 목록")}</a>
      <MochiReselectionNotice />
      <div className="au-pave-hero">
        <div className="renewal-product-media mochi-media">
          <RenewalPhotoGallery id="mochi" title={language === "ko" ? card.ko : card.en} />
        </div>
        <section className="au-pave-purchase">
          <h1>{language === "ko" ? card.ko : card.en}</h1>
          <p>
            {t("Choose from seven flavours", "7가지 맛 선택")} · {mochiStartingPrice(language)}
          </p>
          <p>
            {t(
              "Pre-orders from 16 October 2026. Please allow at least 24 hours before collection.",
              "2026년 10월 16일부터 사전예약을 받습니다. 픽업까지 최소 24시간이 필요합니다.",
            )}
          </p>
          <div className="mochi-product-information">
            {MOCHI_PUBLIC_INFORMATION[language].map(text => <p key={text}>{text}</p>)}
          </div>
          {pickup.summary}
          <MochiBuilder
            sticky
            onSave={(lines) => {
              const next = lines.map((l) => ({
                ...l,
                lineId: crypto.randomUUID(),
              }));
              return cart.addRenewal(next);
            }}
          />
          {pickup.notice}
          <p>
            {t(
              "Please contact us about ingredients and allergies before ordering.",
              "원재료와 알레르기는 주문 전 문의해주세요.",
            )}
          </p>
        </section>
      </div>
      <AuRenewalProductStory card={card} language={language} pickupDate={pickup.pickupDate} />
      <RelatedJournal path={card.href} />
      <KeepsakeStrip />
    </main>
  );
}
function ScopedProduct({card}:{card:RenewalCard}) {
  const cart=useCart(),{t}=useAuLanguage();
  const editId=new URLSearchParams(window.location.search).get('edit');
  if(editId&&!cart.ready)return <main className="renewal-page" role="status">{t('Checking your account…','계정을 확인하고 있습니다…')}</main>;
  return <Product key={editId?`${cart.owner}:${card.id}:${editId}`:card.id} card={card}/>;
}
export default function AuRenewalCatalog({ path }: { path: string }) {
  const { t } = useAuLanguage();
  const category = path.slice(1) as keyof typeof RENEWAL_CARDS;
  if (Object.hasOwn(RENEWAL_CARDS, category))
    return <RenewalCollection category={category} />;
  if (path === '/business' || path === '/custom-cakes')
    return <AuServiceLandingPage kind={path === '/business' ? 'business' : 'custom-cakes'} />;
  const card = renewalCardForPath(path, window.location.search);
  if (card?.id === "mochi") return <MochiProduct card={card} />;
  return card ? (
    <ScopedProduct key={card.id} card={card} />
  ) : (
    <main className="renewal-page">
      <h1>{t("Explore our current menu", "현재 메뉴를 확인해주세요")}</h1>
      <p>
        {t(
          "This product is no longer available for new orders. Existing reservations are unchanged.",
          "이 상품은 신규 주문이 종료되었습니다. 기존 예약은 유지됩니다.",
        )}
      </p>
      <a href="/cakes">Cake & Bake</a>
    </main>
  );
}
