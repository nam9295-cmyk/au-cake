import { useCart } from "../CartProvider";
import { useAuLanguage } from "../lib/au-language";
import { CheckoutAccountPrompt } from "../components/CheckoutAccountPrompt";
import { GuestCartImport } from "../components/GuestCartImport";
import { MochiBuilder, MochiReselectionNotice } from "../components/MochiBuilder";
import { AuPickupNotice } from "../components/AuPickupNotice";
import { CardStatus, RenewalPaymentNotice } from "../components/RenewalPaymentNotice";
import type { StoreSettings } from "../lib/types";
import { formatAudCents } from "../lib/utils";
import { RENEWAL_CARDS, HALLOWEEN_MERINGUE_CARD } from "../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import { KeepsakeCouponNote } from "../components/Keepsakes";
import { GiftSetCouponNote } from "../components/ChristmasGiftSet";
import { isChristmasGiftSet, isKeepsake, RENEWAL_OFFERS, MOCHI_DISPLAY_FLAVOURS, mochiFlavourName, renewalLineSummary, renewalProductName, renewalFinishName, renewalSizeName, priceRenewalOrder } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { smoreBouquetPacks } from "../lib/smore-bouquet-packs";
import { almondPacks } from "../lib/almond-packs";
import { AlmondGiftCouponNotice } from "../components/AlmondGiftCouponNotice";
import { renewalSelectionHref } from "../lib/renewal-cart";

import { useAuOrderFlow, type OrderFlowProps } from "../features/au-checkout/useAuOrderFlow";
import { BagView } from "../features/au-checkout/BagView";
import { CheckoutView } from "../features/au-checkout/CheckoutView";
import { FulfilmentBar } from "../features/au-checkout/FulfilmentBar";
import { amount } from "../features/au-checkout/model";

function displaySummary(
  line: ReturnType<typeof priceRenewalOrder>["lines"][number],
  lines: ReturnType<typeof priceRenewalOrder>["lines"],
  ko: boolean,
) {
  if (isChristmasGiftSet(line.productId) || isKeepsake(line.productId)) {
    return highlightPrice(renewalLineSummary(line, { language: ko ? "ko" : "en" }));
  }
  const card = [...Object.values(RENEWAL_CARDS).flat(), HALLOWEEN_MERINGUE_CARD]
    .find((c) => c.offers.includes(line.productId));
  const parent = lines.find(
    (l) => l.selection.lineId === line.selection.parentLineId,
  );
  const pack = almondPacks[line.productId] || smoreBouquetPacks[line.productId];
  const isDotCake = card?.id === "dot-cake";
  // The historical six-slot totals have a different layout. Count by flavour ID.
  const counts = line.selection.flavourCounts;
  const composition = (multiplier: number) => {
    if (!counts) return "";
    const ids = Object.hasOwn(counts, "mandarin")
      ? Object.keys(counts) : MOCHI_DISPLAY_FLAVOURS.map(f => f.id);
    const quantities: Record<string, number> = counts;
    return ids.filter(id => quantities[id]).map(id =>
      `${mochiFlavourName(id, ko ? "ko" : "en")} ${quantities[id] * multiplier}`,
    ).join(", ");
  };
  return highlightPrice([
    isDotCake ? renewalProductName(line, ko ? "ko" : "en") :
      card && pack ? `${ko ? card.ko : card.en} · ${pack[ko ? "ko" : "en"]}` :
      ko ? card?.ko || renewalProductName(line, "ko") : renewalProductName(line),
    renewalSizeName(line.selection.size, ko ? "ko" : "en"),
    line.selection.chocolateType ? (line.selection.chocolateType === "milk" ? (ko ? "밀크" : "Milk") : (ko ? "다크" : "Dark")) : null,
    isDotCake || line.selection.mode ? null : renewalFinishName(line.selection.finish || "basic", ko ? "ko" : "en"),
    `${line.quantity}${ko ? "팩" : " pack(s)"} / ${line.physicalQuantity}${ko ? "개" : " pieces"}`,
    line.selection.mode
      ? `${
          line.selection.mode === "gift-four"
            ? (ko ? "박스당 구성: " : "Per box: ") +
              composition(1)
            : ko ? "단품" : "Singles"
        } · ${ko ? "맛별 총수량: " : "Flavour totals: "}${composition(line.quantity)}`
      : null,
    parent ? `${ko ? "추가상품:" : "Extra for:"} ${parent.productName}` : null,
    line.giftBoxCount
      ? `${ko ? "무료 4구박스" : "Free gift box"} ${line.giftBoxCount}`
      : null,
    line.individualPackaging
      ? `${ko ? "개별포장" : "Individual packaging"} ${line.individualPackagingPieces} · ${formatAudCents(line.individualPackagingFeeCents)}`
      : null,
    formatAudCents(line.totalPriceCents),
  ]
    .filter(Boolean)
    .join(" · "));
}

function highlightPrice(summary: string) {
  return summary.split(/(AUD \d+\.\d{2})/).map((part, index) =>
      part.startsWith("AUD ") ? <span className="au-mobile-price" key={index}>{part}</span> : part);
}

type BagProps = OrderFlowProps & { settings: StoreSettings };

function Bag(props: BagProps) {
  const { settings, onNavigate } = props;
  const { cart, card, customer, t, language, checkout, showForm, result, dismiss, actions,
    guest, setGuest, resume, lines, hasSavedSelections, seasonalClosed, hasKeepsake, hasChristmasSet,
    mustRemoveCode, giftLine, hasSaleGift, hasPromoField, onlyCouponExcluded, quote, busy, error,
    editingMochi, setEditingMochi, editingTime, setEditingTime, choice, pickup, onPickup,
    retry, localPickupPreview, submit, canSubmit, onChange, contact, setContact, extras, setExtras,
    formElement, byCard, setByCard, offer, cartChanged, reviewBag } = useAuOrderFlow(props);
  if(!cart.ready)return <main className="renewal-page" role="status">{t('Checking your account…','계정을 확인하고 있습니다…')}</main>;
  if (card.panel) {
    const { state, draft } = card.panel;
    const checking = state === 'checking', review = state === 'review';
    const canStart = state === 'pending' || state === 'expired' || review;
    return <main className="renewal-page renewal-cart">
      <h1>{review ? t('Review your total', '결제 금액 확인') : t('Card payment', '카드 결제')}</h1>
      <section className="renewal-checkout">
        {draft && <dl className="detail-list">
          <div><dt>{t('Booking number', '예약 번호')}</dt><dd>{draft.reservationNumber}</dd></div>
          {review && <div><dt>{t('Displayed total', '표시 금액')}</dt><dd>{formatAudCents(draft.displayedCents)}</dd></div>}
          <div><dt>{t('Final total', '최종 금액')}</dt><dd>{formatAudCents(draft.payableCents)}</dd></div>
        </dl>}
        <div className="renewal-payment-notice" role="status">
          <p>{checking ? t('Checking your payment. Please do not pay again.', '결제 상태를 확인하고 있어요. 다시 결제하지 마세요.')
            : review ? t('The total has changed. Please confirm the new amount before continuing to Stripe.', '주문 금액이 변경됐어요. Stripe로 이동하기 전에 최종 금액을 확인해 주세요.')
            : <CardStatus state={state} booking="예약신청" language={language} />}</p>
        </div>
        {canStart && <button type="button" disabled={card.working} onClick={() => void card.resume()}>
          {review ? t('Confirm total and pay', '금액 확인 후 결제') : state === 'expired'
            ? t('Try payment again', '다시 결제하기') : t('Resume payment', '이어서 결제하기')}
        </button>}
        {(checking || state === 'pending') && <button type="button" disabled={card.working} onClick={() => void card.check()}>
          {t('Check payment status', '결제 상태 확인')}
        </button>}
        {(['paid', 'expired', 'partially_refunded', 'refunded'].includes(state) || (checking && !draft && card.storageReady)) && <button type="button" disabled={card.working} onClick={() => {
          void dismiss();
        }}>{t('Back to your bag', '장바구니로 돌아가기')}</button>}
        <a href="/lookup">{t('Order lookup', '주문 조회')}</a>
      </section>
    </main>
  }
  if (result)
    return (
      <main className="renewal-page">
        <h1>{t("Request received", "예약 요청 접수")}</h1>
        <p>{result.reservationNumber}</p>
        <p>{result.pickupDate} {result.pickupTime} (Australia/Sydney)</p>
        <dl className="detail-list">
          <div><dt>{t("Subtotal", "상품 소계")}</dt><dd>{formatAudCents(result.subtotalCents)}</dd></div>
          {result.discountCents > 0 && <div><dt>{t("Discount", "할인")}</dt><dd>−{formatAudCents(result.discountCents)}</dd></div>}
          {result.individualPackagingFeeCents > 0 && <div><dt>{t("Individual packaging", "개별포장")}</dt><dd>{formatAudCents(result.individualPackagingFeeCents)}</dd></div>}
          <div><dt>{t("Order total", "주문 합계")}</dt><dd>{formatAudCents(result.totalPriceCents)}</dd></div>
        </dl>
        <AuPickupNotice language={language} />
        <RenewalPaymentNotice settings={settings} language={language} reservationNumber={result.reservationNumber} />
        <a href="/lookup">{t("Order lookup", "주문 조회")}</a>
      </main>
    );

  const fulfilment = <FulfilmentBar language={language} compact availability={pickup} value={{mode: 'pickup', pickup: choice}}
    onChange={onPickup} onRetry={retry} editing={editingTime} setEditing={setEditingTime} />;
  const choose = t('Choose pickup time', '픽업 시간 선택');
  const ready = pickup.kind === 'open' && pickup.slot.kind === 'valid';
  const order = { language, quote, totalCents: quote?.totalPriceCents ?? 0 };
  const editing = lines.find(line => line.lineId === editingMochi);
  const review = <>
      <MochiReselectionNotice />
      {cart.almondReselectionLines.map(line => (
        <section key={line.lineId} className="renewal-seasonal-note">
          <p>{t("Your saved 80g triangle box is no longer offered. The current triangle box contains 60g. Review the new pack before adding it to this order.", "담아두신 80g 삼각박스는 판매가 종료되었습니다. 현재 삼각박스는 60g입니다. 새 구성을 확인한 뒤 장바구니에 담아주세요.")} ×{line.quantity}</p>
          <a href={renewalSelectionHref(line, line.lineId)!}>{t("Review almond packs", "아몬드 구성 확인")}</a>{" "}
          <button type="button" onClick={() => cart.removeRenewal(line.lineId)}>{t("Remove saved selection", "이전 구성 삭제")}</button>
        </section>
      ))}
      {cart.paveReselectionLines.length > 0 && <section className="renewal-seasonal-note" aria-label={t("Saved Milk selections", "보관된 밀크 선택")}>
        <p role="alert">{t("Milk chocolate Pavé is no longer available. These selections are saved separately; re-select or remove them. Other items in your bag are kept.", "파베 밀크 초콜릿 판매가 종료되었습니다. 해당 선택은 별도 보관되어 있으니 다시 선택하거나 삭제해주세요. 다른 장바구니 상품은 유지됩니다.")}</p>
        {cart.paveReselectionLines.map((line, index) => <p key={index}><span>{renewalSizeName(line.size, language)} · {t("Milk", "밀크")} ×{line.quantity} </span><a href={renewalSelectionHref(line) || "/cakes/pave-chocolate-cake"}>{t("Re-select Pavé", "파베 다시 선택")}</a></p>)}
        <button type="button" onClick={cart.acknowledgePaveReselection}>{t("Remove saved Milk selections", "보관된 밀크 선택 삭제")}</button>
      </section>}
      {seasonalClosed && <p className="renewal-seasonal-note" role="alert">{t("Halloween orders have closed. Your selections are saved; remove the meringue packs to order other products. Existing reservations are unchanged.", "할로윈 주문이 마감되었습니다. 담긴 상품은 보존되어 있습니다. 다른 상품을 주문하려면 머랭쿠키를 삭제해주세요. 기존 예약은 유지됩니다.")}</p>}
      {cart.lines.length > 0 && (
        <p role="status">
          {t(
            "Your previous selections are saved. Prices and packs have changed; please select them again from the current menu.",
            "이전 선택은 보관되어 있습니다. 가격·구성이 변경되어 현재 메뉴에서 다시 선택해주세요.",
          )}
        </p>
      )}
  </>;
  const notices = <>
          {hasKeepsake && <KeepsakeCouponNote removeCode={mustRemoveCode} />}
          {hasChristmasSet && <GiftSetCouponNote ko={language === "ko"} removeCode={mustRemoveCode} />}
          {giftLine && cart.giftBoxAddedOnSale && !hasSaleGift && <p role="status" className="renewal-seasonal-note">{t("The almond gift box offer has ended. Your bag now shows the regular price of AUD 50 per box.", "아몬드 선물 박스 행사가 종료되어 장바구니에 박스당 정상가 AUD 50이 적용되었습니다.")}</p>}

    {hasSaleGift && <AlmondGiftCouponNotice id="almond-gift-coupon-note" removeCode={mustRemoveCode} />}
    {localPickupPreview && pickup.kind === 'open' && <p role="status">{t(
      'Local preview: you can select a pickup date and time. Reservations cannot be sent.',
      '미리보기에서는 날짜와 시간만 선택할 수 있으며, 예약은 전송되지 않습니다.',
    )}</p>}
  </>;
  const needsReview = hasSavedSelections || seasonalClosed || !quote;
  return (
    <main className={showForm ? 'au-checkout' : 'au-checkout au-cart-page'}>
      <h1>{checkout ? t("Checkout", "주문서") : t("Your bag", "장바구니")}</h1>
      {customer.enabled && <p>{customer.state.status === "authenticated" ? `${t("Account bag", "회원 장바구니")} · ${customer.state.identity.loginEmail}` : t("Guest bag", "비회원 장바구니")}</p>}
      {customer.state.status !== "guest" && <GuestCartImport language={language}/>}
      {resume.status==='owner-changed'&&<p role="status">{t('The saved checkout belongs to another account. Sign back in to that account to restore it.','저장된 주문서는 다른 회원의 주문서입니다. 해당 계정으로 다시 로그인하면 복원할 수 있습니다.')}</p>}

      {cartChanged && <div className="au-notice" role="status">
        <p>{t('Your bag changed. Your form is saved. Review the current items before sending.','장바구니의 상품이 변경되었습니다. 주문서는 보관했습니다. 현재 상품을 확인한 뒤 보내주세요.')}</p>
        <button type="button" onClick={reviewBag}>{t('I have reviewed the current bag','현재 장바구니 확인 완료')}</button>
      </div>}
      {!lines.length ? <>
        {review}
        {!hasSavedSelections && <p>{t("Your bag is empty. Choose something you would like to enjoy.", "장바구니가 비어 있습니다. 원하는 상품을 골라 담아주세요.")}</p>}
        <a href="/cakes">{t("Explore the menu", "메뉴 보기")}</a>
      </> : showForm ? (
        <CheckoutView {...order} bagHref="/cart" onBag={onNavigate && (() => onNavigate('cart'))}
          values={{name: contact.customerName, phone: contact.customerPhone, email: contact.customerEmail, ...extras}}
          onUpdate={patch => {
            setContact(current => ({customerName: patch.name ?? current.customerName, customerPhone: patch.phone ?? current.customerPhone, customerEmail: patch.email ?? current.customerEmail}));
            setExtras(current => ({note: patch.note ?? current.note, promo: patch.promo ?? current.promo, privacy: patch.privacy ?? current.privacy}));
          }}
          account={<CheckoutAccountPrompt language={language} guest={guest} onGuest={setGuest} />}
          formRef={formElement} onSubmit={submit} onChange={onChange} busy={busy}
          fulfilment={<>{fulfilment}<AuPickupNotice language={language} driver />{notices}</>}
          hidePromo={!hasPromoField} promoProps={{
            'aria-describedby': [hasSaleGift && 'almond-gift-coupon-note', hasChristmasSet && 'christmas-gift-coupon-note', hasKeepsake && 'keepsake-coupon-note'].filter(Boolean).join(' ') || undefined,
            'aria-invalid': mustRemoveCode || undefined, pattern: mustRemoveCode ? '' : undefined,
          }}
          promoHint={!onlyCouponExcluded && <p>{t("Shown total is before any coupon. Valid discounts are checked by the server.", "표시 합계는 쿠폰 적용 전입니다. 유효 할인은 서버에서 확인합니다.")}</p>}
          offerCard={offer} method={byCard ? 'card' : 'transfer'} onMethod={method => setByCard(method === 'card')}
          paymentNotice={<RenewalPaymentNotice settings={settings} language={language} checkoutMethod={byCard ? 'stripe' : undefined} />}
          canSubmit={canSubmit} choose={ready || localPickupPreview ? undefined : choose} onChoose={() => setEditingTime(true)} />
      ) : <>
        {fulfilment}
        {notices}
        {editing && <MochiBuilder key={editing.lineId} initial={editing} disabled={busy}
          onCancel={() => setEditingMochi(null)} onSave={next => {
            if (!cart.isCurrent() || !cart.replaceRenewal(editing.lineId, next)) return false;
            setEditingMochi(null);
            return true;
          }} />}
        <BagView {...order} needsReview={needsReview} review={<>{review}
          {!quote && lines.map(line => <p key={line.lineId}>{RENEWAL_OFFERS[line.offerId]?.name}
            <button type="button" onClick={() => actions.onRemove(line.lineId)}>{t('Remove (including attached extras)', '삭제 (연결 추가상품 포함)')}</button></p>)}
        </>}
          actions={{...actions, details: line => displaySummary(line, quote!.lines, language === 'ko')}}
          action={!editing && pickup.kind === 'open' ? {
            label: ready ? t('Checkout', '주문서') + ' · ' + amount(order.totalCents) : choose,
            run: () => {
              if (!cart.isCurrent()) return;
              if (!ready) setEditingTime(true);
              else if (onNavigate) onNavigate('reserve');
              else window.location.assign('/reserve');
            },
          } : undefined} />
      </>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
export default function AuRenewalBag(props: BagProps) {
  const cart = useCart();
  if (!cart.ready) return <LoadingOrder />;
  return <Bag key={cart.checkoutOwner} {...props} />;
}

function LoadingOrder() {
  const { t } = useAuLanguage();
  return <main className="renewal-page" role="status">{t('Checking your account…','계정을 확인하고 있습니다…')}</main>;
}
