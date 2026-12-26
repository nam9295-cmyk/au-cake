import { auPickupLocation } from '../lib/au-pickup-location'
import { useState } from "react";
import { useCart } from "../CartProvider";
import { useAuLanguage } from "../lib/au-language";
import { CheckoutAccountPrompt } from "../components/CheckoutAccountPrompt";
import { GuestCartImport } from "../components/GuestCartImport";
import { MochiBuilder, MochiReselectionNotice } from "../components/MochiBuilder";
import { AuPickupNotice } from "../components/AuPickupNotice";
import { CardStatus, RenewalPaymentNotice } from "../components/RenewalPaymentNotice";
import type { StoreSettings } from "../lib/types";
import { formatAudCents } from "../lib/utils";
import { KeepsakeCouponNote } from "../components/Keepsakes";
import { RENEWAL_OFFERS, isChristmasGiftSet, renewalFinishName, renewalSizeName, type RenewalSelection } from "../../appwrite-functions/reservation-api/src/au-renewal.js";
import { AlmondGiftCouponNotice } from "../components/AlmondGiftCouponNotice";
import { productLabel } from "../features/au-checkout/products";
import { renewalSelectionHref } from "../lib/renewal-cart";

import { useAuOrderFlow, type OrderFlowProps } from "../features/au-checkout/useAuOrderFlow";
import { TransferReceipt } from '../features/au-checkout/TransferReceipt'
import { BagView } from "../features/au-checkout/BagView";
import { CheckoutView } from "../features/au-checkout/CheckoutView";
import { FulfilmentBar } from "../features/au-checkout/FulfilmentBar";
import { amount } from "../features/au-checkout/model";

type BagProps = OrderFlowProps & { settings: StoreSettings };

function SavedCakes({ lines, onRemove }: {
  lines: readonly RenewalSelection[];
  onRemove: (id: string) => void;
}) {
  const { t, language } = useAuLanguage();
  return lines.filter(line => !line.parentLineId).map(line => {
    const discontinued = RENEWAL_OFFERS[line.offerId].retired;
    const name = line.offerId === "pave-cake"
      ? t("Pavé Whole Cake", "파베 홀케이크")
      : productLabel(line.offerId, language);
    if (isChristmasGiftSet(line.offerId)) return <section key={line.lineId} className="au-saved-cake">
      <strong>{name} ×{line.quantity}</strong>
      <p>{t("This seasonal set has been discontinued and is excluded from your total. Remove it to continue.",
        "시즌 판매가 종료되어 합계에서 제외했습니다. 주문을 계속하려면 이 선물세트를 삭제해 주세요.")}</p>
      <div><button type="button" onClick={() => onRemove(line.lineId)}>{t("Remove", "삭제")}</button></div>
    </section>;
    const details = [
      renewalSizeName(line.size, language),
      renewalFinishName(line.finish ?? "basic", language),
      line.chocolateType === "milk" && t("Milk", "밀크"),
      line.chocolateType === "dark" && t("Dark", "다크"),
      line.individualPackaging && t("Individual packaging", "개별 포장"),
    ].filter(Boolean).join(" · ");
    return <section key={line.lineId} className="au-saved-cake">
      <strong>{name} ×{line.quantity}</strong>
      <p>{details}</p>
      {lines.filter(extra => extra.parentLineId === line.lineId).map(extra =>
        <p key={extra.lineId}>+ {productLabel(extra.offerId, language)} ×{extra.quantity}</p>)}
      <p>{discontinued
        ? t("Brownie Basque cupcakes have been discontinued. Remove this box to continue.", "브라우니 바스크 컵케이크는 판매가 종료되었습니다. 이 박스를 삭제해 주세요.")
        : t("This size is no longer available. Choose a new size to keep this cake and its extras.", "이 사이즈는 판매가 종료되었습니다. 케이크와 추가 상품을 유지하려면 사이즈를 다시 선택해 주세요.")}</p>
      <div>
        {discontinued ? <>
          <a href="/cakes/brownie-cheesecake?form=whole">{t("View round cake", "원형 케이크 보기")}</a>
          <a href="/cakes/brownie-cheesecake?form=loaf">{t("View loaf", "파운드 보기")}</a>
        </> : <a href={renewalSelectionHref(line, line.lineId)!}>{t("Choose a size", "사이즈 다시 선택")}</a>}
        <button type="button" onClick={() => onRemove(line.lineId)}>{t("Remove", "삭제")}</button>
      </div>
    </section>;
  });
}

function Bag(props: BagProps) {
  const { settings, onNavigate } = props;
  const { cart, card, customer, t, language, checkout, showForm, result, dismiss, actions,
    priceReview, confirmPrice, promoError, removePromo, uncertain, releasePending,
    guest, setGuest, resume, lines, hasSavedSelections, seasonalClosed, hasKeepsake,
    mustRemoveCode, giftLine, hasSaleGift, hasPromoField, onlyCouponExcluded, quote, busy, error,
    editingMochi, setEditingMochi, editingTime, setEditingTime, choice, pickup, onPickup,
    retry, pickupLocation, today, localPickupPreview, submit, canSubmit, onChange, contact, setContact, extras, setExtras,
    formElement, byCard, setByCard, offer, cartChanged, guestReturn, reviewBag } = useAuOrderFlow(props);
  if(!cart.ready)return <main className="renewal-page" role="status">{t('Checking your account…','계정을 확인하고 있습니다…')}</main>;
  if (card.panel) {
    const { state, draft, unanswered } = card.panel;
    const checking = state === 'checking', review = state === 'review';
    const canStart = state === 'pending' || state === 'expired' || review;
    return <main className="au-checkout au-receipt">
      <h1>{review ? t('Review your total', '결제 금액 확인') : t('Card payment', '카드 결제')}</h1>
      <section className="au-card-status">
        {draft && <dl className="detail-list">
          <div><dt>{t('Booking number', '예약 번호')}</dt><dd>{draft.reservationNumber}</dd></div>
          {Array.isArray(draft.cakeLabels?.[language]) && draft.cakeLabels[language].map((label, index) =>
            typeof label === 'string' && <div key={index}><dt>{t('Cake', '케이크')}</dt><dd>{label}</dd></div>)}
          {review && <div><dt>{t('Displayed total', '표시 금액')}</dt><dd>{formatAudCents(draft.displayedCents)}</dd></div>}
          {review && <div><dt>{t('Difference', '차액')}</dt><dd>{draft.payableCents < draft.displayedCents ? '−' : '+'}{formatAudCents(Math.abs(draft.payableCents - draft.displayedCents))}</dd></div>}
          {draft.pickup && <div><dt>{t('Pickup', '픽업')}</dt><dd>{draft.pickup.date} · {draft.pickup.time}<small className="au-address">{auPickupLocation(draft.pickup.date).address}</small></dd></div>}
          <div><dt>{t('Final total', '최종 금액')}</dt><dd>{formatAudCents(draft.payableCents)}</dd></div>
        </dl>}
        <div className="renewal-payment-notice" role="status">
          <p>{unanswered ? t('We could not confirm whether your order was received. Please check your email or contact the store before trying again.', '접수 여부를 확인할 수 없습니다. 다시 시도하기 전에 이메일을 확인하거나 매장에 문의해 주세요.')
            : checking ? t('Checking your payment. Please do not pay again.', '결제 상태를 확인하고 있어요. 다시 결제하지 마세요.')
            : review ? t('The total has changed. Please confirm the new amount before continuing to Stripe.', '주문 금액이 변경됐어요. Stripe로 이동하기 전에 최종 금액을 확인해 주세요.')
            : <CardStatus state={state} booking="예약신청" language={language} />}</p>
        </div>
        {checking && !draft && !unanswered && !card.working && <p>{t('No verified payment was found on this device. Use order lookup or contact the store.', '이 기기에서 확인된 결제 정보가 없습니다. 주문을 조회하거나 매장에 문의해 주세요.')}</p>}
        {canStart && <button type="button" className="au-primary" disabled={card.working} onClick={() => void card.resume()}>
          {review ? t('Confirm total and pay', '금액 확인 후 결제') : state === 'expired'
            ? t('Try payment again', '다시 결제하기') : t('Resume payment', '이어서 결제하기')}
        </button>}
        {card.supported && (checking || state === 'pending') && <button type="button" disabled={card.working} onClick={() => void card.check()}>
          {t('Check payment status', '결제 상태 확인')}
        </button>}
        {(['paid', 'expired', 'partially_refunded', 'refunded'].includes(state) || (checking && !draft && card.storageReady)) && <button type="button" disabled={card.working} onClick={() => {
          void dismiss();
          if (checkout) onNavigate?.('cart');
        }}>{unanswered ? t('I’ve confirmed no order was received', '주문이 접수되지 않았음을 확인했습니다') : t('Back to your bag', '장바구니로 돌아가기')}</button>}
        <a href="/lookup">{t('Order lookup', '주문 조회')}</a>
      </section>
    </main>
  }
  if (result) return <TransferReceipt settings={settings} language={language} result={result} />;
  if (uncertain) return <main className="au-checkout au-receipt">
    <h1>{t('Check your order', '주문 확인')}</h1>
    <p role="alert">{t('We could not confirm the response. Your request may have been received. Check your email or contact the store before placing another order.', '접수 결과를 확인할 수 없습니다. 중복 주문을 피하려면 이메일을 확인하거나 매장에 문의해 주세요.')}</p>
    <a href="/lookup">{t('Order lookup', '주문 조회')}</a>
    <button type="button" onClick={releasePending}>{t('I’ve confirmed no order was received', '주문이 접수되지 않았음을 확인했습니다')}</button>
  </main>;

  const fulfilment = <FulfilmentBar language={language} location={pickupLocation} compact availability={pickup} value={{mode: 'pickup', pickup: choice}}
    onChange={onPickup} onRetry={retry} editing={editingTime} setEditing={setEditingTime} />;
  const choose = t('Choose pickup time', '픽업 시간 선택');
  const ready = pickup.kind === 'open' && pickup.slot.kind === 'valid';
  const order = { language, quote, estimated: true, totalCents: quote?.totalPriceCents ?? 0 };
  const editing = lines.find(line => line.lineId === editingMochi);
  const review = <>
      <SavedCakes lines={cart.cakeReselectionLines} onRemove={actions.onRemove} />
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
          <button type="button" onClick={() => { if (cart.isCurrent()) cart.clear(); }}>
            {t("Remove previous selections", "이전 선택 삭제")}
          </button>
        </p>
      )}
  </>;
  const notices = <>
          {hasKeepsake && <KeepsakeCouponNote removeCode={mustRemoveCode} />}
          {giftLine && cart.giftBoxAddedOnSale && !hasSaleGift && <p role="status" className="renewal-seasonal-note">{t("The almond gift box offer has ended. Your bag now shows the regular price of AUD 50 per box.", "아몬드 선물 박스 행사가 종료되어 장바구니에 박스당 정상가 AUD 50이 적용되었습니다.")}</p>}

    {hasSaleGift && <AlmondGiftCouponNotice id="almond-gift-coupon-note" removeCode={mustRemoveCode} />}
    {(mustRemoveCode || promoError) && <div className="au-notice" role="alert">
      <p>{promoError || t('This code does not apply to the items in your bag.', '장바구니 상품에 이 코드를 적용할 수 없습니다.')}</p>
      <button type="button" onClick={removePromo}>{t('Remove code', '코드 삭제')}</button>
    </div>}
    {priceReview && quote && <div className="au-notice" role="alert">
      <p>{t('The price has changed. Review the updated estimate before continuing.', '가격이 변경되었습니다. 예상 금액을 다시 확인해 주세요.')}</p>
      <button type="button" onClick={confirmPrice}>{t('Accept updated total', '변경 금액 동의')} · {amount(quote.totalPriceCents)}</button>
    </div>}
    {localPickupPreview && pickup.kind === 'open' && <p role="status">{t(
      'Local preview: you can select a pickup date and time. Reservations cannot be sent.',
      '미리보기에서는 날짜와 시간만 선택할 수 있으며, 예약은 전송되지 않습니다.',
    )}</p>}
  </>;
  const needsReview = hasSavedSelections || seasonalClosed || !quote;
  return (
    <main className={showForm ? 'au-checkout' : 'au-checkout au-cart-page'}>
      <h1>{checkout ? t("Checkout", "주문서") : t("Your bag", "장바구니")}</h1>
      {customer.enabled && !showForm && <p>{customer.state.status === "authenticated" ? `${t("Account bag", "회원 장바구니")} · ${customer.state.identity.loginEmail}` : t("Guest bag", "비회원 장바구니")}</p>}
      <GuestCartImport language={language} hideSignIn />
      {resume.status==='owner-changed'&&<p role="status">{t('The saved checkout belongs to another account. Sign back in to that account to restore it.','저장된 주문서는 다른 회원의 주문서입니다. 해당 계정으로 다시 로그인하면 복원할 수 있습니다.')}</p>}

      {cartChanged && <div className="au-notice" role="status">
        {resume.status === 'invalid' || resume.status === 'owner-changed' ?
          <p>{t('The saved checkout could not be verified. Review your bag before starting again.', '저장된 주문서를 확인할 수 없습니다. 장바구니를 검토하고 다시 시작해 주세요.')}</p> :
        <p>{t('Your bag changed. Your form is saved. Review the current items before sending.','장바구니의 상품이 변경되었습니다. 주문서는 보관했습니다. 현재 상품을 확인한 뒤 보내주세요.')}</p>
        }
        {guestReturn && cart.guestAlreadyImported && !!lines.length &&
          <button type="button" onClick={() => reviewBag(true)}>{t('Use guest details with this bag', '이 장바구니에 비회원 입력 내용 복원')}</button>}
        <button type="button" onClick={() => reviewBag()}>{guestReturn
          ? t('Continue without guest details', '비회원 입력 내용 없이 계속')
          : t('I have reviewed the current bag','현재 장바구니 확인 완료')}</button>
      </div>}
      {!lines.length ? <>
        {hasSavedSelections && <div className="au-notice"><h2>{t("Needs your attention", "다시 선택할 상품")}</h2>{review}</div>}
        {!hasSavedSelections && <p>{t("Your bag is empty. Choose something you would like to enjoy.", "장바구니가 비어 있습니다. 원하는 상품을 골라 담아주세요.")}</p>}
        <a href="/cakes">{t("Explore the menu", "메뉴 보기")}</a>
      </> : showForm ? (
        <CheckoutView {...order} bagHref="/cart" onBag={onNavigate && (() => onNavigate('cart'))}
          values={{name: contact.customerName, phone: contact.customerPhone, email: contact.customerEmail, ...extras}}
          onUpdate={patch => {
            setContact(current => ({customerName: patch.name ?? current.customerName, customerPhone: patch.phone ?? current.customerPhone, customerEmail: patch.email ?? current.customerEmail}));
            setExtras(current => ({note: patch.note ?? current.note, promo: patch.promo ?? current.promo, privacy: patch.privacy ?? current.privacy}));
          }}
          account={<CheckoutAccountPrompt inline language={language} guest={guest} onGuest={setGuest} />}
          otherFields={<input name="website" type="text" tabIndex={-1} hidden autoComplete="off" aria-hidden="true" />}
          formRef={formElement} onSubmit={submit} onChange={onChange} busy={busy}
          fulfilment={<>{fulfilment}<AuPickupNotice language={language} today={today} pickupDate={choice?.date} driver showAddress={false} />{notices}</>}
          hidePromo={!hasPromoField} promoProps={{
            'aria-describedby': [hasSaleGift && 'almond-gift-coupon-note', hasKeepsake && 'keepsake-coupon-note'].filter(Boolean).join(' ') || undefined,
            'aria-invalid': mustRemoveCode || !!promoError || undefined, pattern: mustRemoveCode ? '' : undefined,
          }}
          promoHint={!onlyCouponExcluded && <p>{t("Discounts are confirmed on submission.", "접수 시 할인을 확인합니다.")}</p>}
          offerCard={offer} method={byCard ? 'card' : 'transfer'} onMethod={method => setByCard(method === 'card')}
          transferLabel={t('Bank transfer', '계좌 이체')}
          paymentNotice={!offer ? <p role="status">{!card.storageReady
            ? t('Secure card storage is unavailable in this browser.', '이 브라우저에서 안전한 카드 결제 저장소를 사용할 수 없습니다.')
            : t('Card payment is currently unavailable.', '현재 카드 결제를 이용할 수 없습니다.')}
            {' '}{byCard ? t('Choose bank transfer to continue.', '계속하려면 계좌 이체를 선택해 주세요.')
              : t('No payment is taken now. Transfer instructions follow submission.', '지금은 결제되지 않습니다. 요청을 보낸 후 입금 방법을 안내합니다.')}</p>
            : byCard ? <RenewalPaymentNotice settings={settings} language={language} checkoutMethod="stripe" />
            : <p>{t('No payment is taken now. After submission, transfer once and wait for the store to confirm your booking.', '지금은 결제되지 않습니다. 요청 접수 후 한 번만 입금하고 매장의 예약 확정을 기다려 주세요.')}</p>}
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
          actions={actions}
          action={!editing && !cartChanged && pickup.kind === 'open' ? {
            label: ready ? t('Checkout', '주문서') + ' · ' + amount(order.totalCents) : choose,
            run: () => {
              if (!cart.isCurrent()) return;
              if (!ready) setEditingTime(true);
              else if (onNavigate) onNavigate('reserve');
              else window.location.assign('/reserve');
            },
          } : undefined} />
      </>}
      {error && !priceReview && <p role="alert">{error}</p>}
    </main>
  );
}
export default function AuRenewalBag(props: BagProps) {
  const cart = useCart();
  // Keep the same owner's order mounted while the provider refreshes on focus.
  const [mountedOwner, setMountedOwner] = useState(cart.ready ? cart.checkoutOwner : null);
  if (cart.ready && mountedOwner !== cart.checkoutOwner) setMountedOwner(cart.checkoutOwner);
  if (!cart.ready && mountedOwner !== cart.checkoutOwner) return <LoadingOrder />;
  return <Bag key={cart.checkoutOwner} {...props} />;
}

function LoadingOrder() {
  const { t } = useAuLanguage();
  return <main className="renewal-page" role="status">{t('Checking your account…','계정을 확인하고 있습니다…')}</main>;
}
