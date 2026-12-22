import { useEffect, useRef, useState } from "react";
import { useCart } from "../../CartProvider";
import { useAuLanguage } from "../../lib/au-language";
import { useCustomerAccount } from "../../lib/customer-account-context";
import { offerCard, useCardCheckout, readCheckoutResume, acknowledgeCheckoutResume, saveCheckoutForRefresh, checkoutCartSignature, fillUntouchedContact } from "../../lib/customer-checkout-draft";
import { isAppwriteConfigured } from "../../lib/appwrite";
import { halloweenMeringueAvailable, isHalloweenMeringue } from "../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import { useChristmasGiftSetPromo } from "../../lib/use-gift-promotions";
import { CHRISTMAS_GIFT_SET_SINGLE, isChristmasGiftSet, isKeepsake, christmasGiftSetPriceCents, ALMOND_GIFT_BOX_ID, ALMOND_GIFT_BOX_SALE_CENTS, almondGiftBoxPriceCents, RENEWAL_CONTRACT, RENEWAL_OFFERS, priceRenewalOrder } from "../../../appwrite-functions/reservation-api/src/au-renewal.js";
import { activeAuClosureWindow } from "../../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import { renewalPickupSlots } from "../../../appwrite-functions/reservation-api/src/au-renewal-pickup.js";
import * as renewalClient from "../../lib/renewal-client";
import { MARKET } from "../../lib/market";
import { createRenewalOrder, renewalCapabilities } from "../../lib/renewal-client";
import { renewalSelectionHref } from "../../lib/renewal-cart";
import { receiveReviewCoupon } from "../../lib/review-coupon-client";

import type { RenewalSelection } from "../../../appwrite-functions/reservation-api/src/au-renewal.js";
import { pickupAvailability } from "./availability";
import type { Fulfilment } from "./model";

function currentOrderTime(serverOffsetMs: number) {
  return new Date(Date.now() + serverOffsetMs);
}

export type OrderFlowProps = {
  mode: 'bag' | 'checkout'
  onNavigate?: (page: 'cart' | 'reserve') => void
  initialPromoCode?: string;
  onInitialPromoConsumed?: () => void;
};

export function useAuOrderFlow({ mode, initialPromoCode = '', onInitialPromoConsumed }: OrderFlowProps) {
  const customer = useCustomerAccount();
  const cart = useCart();
  const card = useCardCheckout(cart, renewalClient, isAppwriteConfigured);
  const [byCard, setByCard] = useState(false);
  const localPickupPreview = !isAppwriteConfigured && typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location?.hostname ?? '');
  const {registerCheckout} = customer;
  const [resume] = useState(() => readCheckoutResume('renewal',cart.checkoutOwner));
  const restored = 'draft' in resume ? resume.draft : undefined;
  const checkout = mode === 'checkout' || resume.status === 'restored';
  const [editingTime, setEditingTime] = useState(false);
  const [contact, setContact] = useState(() => ({ customerName: String(restored?.form.name || ''), customerPhone: String(restored?.form.phone || ''), customerEmail: String(restored?.form.email || '') }));
  const [extras,setExtras]=useState(()=>({note:String(restored?.form.note||''),promo:String(restored?.form.promo||''),privacy:restored?.form.privacy===true}));
  const [guest, setGuest] = useState(false), [cartChanged, setCartChanged] = useState(resume.status === 'cart-changed');
  const dirty = useRef(new Set(restored?.dirtyFields || [])), formElement = useRef<HTMLFormElement>(null);
  const { t, language } = useAuLanguage(),
    [error, setError] = useState(""),
    [date, setDate] = useState(String(restored?.form.date || '')),
    [time, setTime] = useState(String(restored?.form.time || '')),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<Awaited<ReturnType<typeof createRenewalOrder>> | null>(null),
    [editingMochi, setEditingMochi] = useState<string | null>(null);
  const [caps, setCaps] = useState({
    enabled: false,
    stripeCheckoutEnabled: false,
    preordersEnabled: false,
    weekendApproved: true,
    serverOffsetMs: 0,
  });
  const [availability, setAvailability] = useState<'checking' | 'failed' | 'checked'>(
    isAppwriteConfigured ? 'checking' : 'checked',
  );
  // Read one clock per render, including a retry across a price or pickup cutoff.
  useChristmasGiftSetPromo(caps.serverOffsetMs);
  const orderNow = currentOrderTime(caps.serverOffsetMs);
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const refresh = () => setClockTick(tick => tick + 1);
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const lock = useRef(false),
    requestId = useRef<string>(restored?.requestId || crypto.randomUUID());
  const observedCart=useRef<string|null>(null);
  useEffect(()=>{
    if(!cart.ready)return;
    const current=JSON.stringify(cart.renewalLines),previous=observedCart.current,changed=previous!==null&&previous!==current;
    observedCart.current=current;
    if(!changed)return;
    if(cart.changedInAnotherTab){let cancelled=false,applied=false;queueMicrotask(()=>{if(!cancelled){applied=true;setCartChanged(true)}});return ()=>{cancelled=true;if(!applied)observedCart.current=previous}}
    if(!cartChanged&&!lock.current)requestId.current=crypto.randomUUID();
  },[cart.ready,cart.renewalLines,cart.changedInAnotherTab,cartChanged]);
  useEffect(() => { if (checkout && restored && cart.ready && !cartChanged && formElement.current && cart.isCurrent()) acknowledgeCheckoutResume(restored); }, [checkout,restored,cart,cartChanged]);
  useEffect(() => {
    if (guest || customer.state.status !== 'authenticated') return;
    const profile = customer.state.identity.profile;
    const modified = [...dirty.current].map(key => ({name:'customerName',phone:'customerPhone',email:'customerEmail'}[key] || key));
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setContact(current => fillUntouchedContact(current, modified, profile)); });
    return () => { cancelled = true; };
  }, [guest, customer.state]);
  useEffect(() => {
    if (!checkout || !cart.renewalLines.length || result || card.panel || !formElement.current) return;
    return registerCheckout(() => {
    if (!formElement.current || lock.current || !cart.isCurrent()) throw Error('AUTH_DRAFT_UNAVAILABLE');
    const values = new FormData(formElement.current);
    return {version:1,kind:'renewal',cartOwner:cart.owner||'guest',flowId:crypto.randomUUID(),savedAt:Date.now(),returnTo:'/reserve',requestId:requestId.current,
      form:{name:String(values.get('name')||''),phone:String(values.get('phone')||''),email:String(values.get('email')||''),date,time:renewalPickupSlots([...cart.renewalLines],date,currentOrderTime(caps.serverOffsetMs),caps).includes(time)?time:'',note:String(values.get('note')||''),promo:String(values.get('promo')||''),privacy:values.get('privacy')==='on'},
      dirtyFields:[...dirty.current],checkoutContext:{},cartSnapshot:[...cart.renewalLines],cartSignature:checkoutCartSignature('renewal',cart.owner||'guest')};
    }, () => setGuest(true));
  }, [checkout, registerCheckout, cart, date, time, result, caps, card.panel]);
  useEffect(() => {
    if (availability === 'failed') {
      const retry = () => setAvailability('checking');
      const onVisible = () => { if (document.visibilityState === 'visible') retry(); };
      window.addEventListener('focus', retry);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        window.removeEventListener('focus', retry);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }
    if (availability !== 'checking') return;
    let cancelled = false;
    renewalCapabilities().then(next => {
      if (cancelled) return;
      setCaps(next);
      setAvailability('checked');
    }).catch(() => { if (!cancelled) setAvailability('failed'); });
    return () => { cancelled = true; };
  }, [availability]);
  const lines = [...cart.renewalLines];
  const hasSavedSelections = cart.lines.length > 0 || cart.mochiReselectionRequired ||
    cart.almondReselectionLines.length > 0 || cart.paveReselectionLines.length > 0;
  let quote: ReturnType<typeof priceRenewalOrder> | null = null;
  try {
    if (lines.length) quote = priceRenewalOrder(lines, { localPreview: true, now: orderNow });
  } catch {
    /* keep invalid cart visible for correction */
  }
  const giftLine = quote?.lines.find(line => line.productId === ALMOND_GIFT_BOX_ID);
  const hasSaleGift = giftLine?.unitPriceCents === ALMOND_GIFT_BOX_SALE_CENTS;
  const singleSet = quote?.lines.find(line => line.productId === CHRISTMAS_GIFT_SET_SINGLE);
  const hasChristmasSet = lines.some(line => isChristmasGiftSet(line.offerId));
  const hasKeepsake = lines.some(line => isKeepsake(line.offerId));
  const onlyCouponExcluded = lines.length > 0 && lines.every(line =>
    isChristmasGiftSet(line.offerId) || isKeepsake(line.offerId) || (hasSaleGift && line.offerId === ALMOND_GIFT_BOX_ID));
  const mustRemoveCode = onlyCouponExcluded && extras.promo !== '';
  const hasPromoField = lines.length > 0 && (!onlyCouponExcluded || mustRemoveCode);
  useEffect(() => {
    const owner = cart.owner;
    if (!owner || !cart.ready || result || card.panel) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || !cart.isCurrent()) return;
      const pending = receiveReviewCoupon(owner, initialPromoCode, hasPromoField);
      if (pending.code && !extras.promo && !dirty.current.has('promo')) {
        setExtras(current => current.promo ? current : { ...current, promo: pending.code });
        requestId.current = crypto.randomUUID();
      }
      if (initialPromoCode && pending.consumed) onInitialPromoConsumed?.();
    });
    return () => { cancelled = true; };
  }, [cart, initialPromoCode, hasPromoField, extras.promo, result, card.panel, onInitialPromoConsumed]);
  const giftPriceChanged = t("The gift box price has changed. Review your updated total before sending your request.", "선물 박스 가격이 변경되었습니다. 새 주문 합계를 확인한 뒤 예약 요청을 보내주세요.");
  const activeClosure = activeAuClosureWindow(orderNow);
  // A disconnected loopback preview can demonstrate the existing pickup rules,
  // but never grants reservation capability or reaches the submission transport.
  const pickupPolicy = localPickupPreview
    ? { ...caps, enabled: !activeClosure, preordersEnabled: true }
    : { ...caps, enabled: caps.enabled && !activeClosure };
  const slots = renewalPickupSlots(lines, date, orderNow, pickupPolicy);
  const seasonalClosed = lines.some(l => isHalloweenMeringue(l.offerId)) && !halloweenMeringueAvailable(orderNow);
  const choice = date && time ? {date, time} : undefined;
  const pickup = pickupAvailability(lines, orderNow, availability === 'checked' ? pickupPolicy : availability, choice);
  const showForm = checkout && !!quote && !hasSavedSelections && !seasonalClosed && pickup.kind === 'open';
  const provisional = quote?.lines.some((l) => l.priceStatus === "provisional");
  const newProducts = lines.some((l) => RENEWAL_OFFERS[l.offerId].newProduct);
  const openForRequests = availability === 'checked' && caps.enabled && !activeClosure &&
    (!newProducts || caps.preordersEnabled) && !provisional;
  const offer = card.storageReady && openForRequests && !seasonalClosed &&
    offerCard(MARKET, import.meta.env.VITE_AU_STRIPE_CHECKOUT_ENABLED, caps.stripeCheckoutEnabled,
      !!quote && quote.totalPriceCents > 0 && quote.lines.every(line => line.priceStatus === 'confirmed'));
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!showForm || card.panel || card.working || (byCard && !offer) || localPickupPreview || !openForRequests || !quote || mustRemoveCode) return;
    if (!cart.isCurrent() || lock.current || editingMochi !== null || cartChanged || (customer.enabled && !guest && customer.state.status === 'checking')) return;
    const submitNow = currentOrderTime(caps.serverOffsetMs);
    if ((giftLine && giftLine.unitPriceCents !== almondGiftBoxPriceCents(submitNow)) ||
        (singleSet && singleSet.unitPriceCents !== christmasGiftSetPriceCents(submitNow))) {
      setClockTick(tick => tick + 1);
      setError(giftPriceChanged);
      return;
    }
    if (!renewalPickupSlots(lines, date, submitNow, caps).includes(time)) {
      setClockTick(tick => tick + 1);
      setError(t('Please select an available pickup date and time.', '픽업 가능한 날짜와 시간을 선택해주세요.'));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const values = new FormData(event.currentTarget);
      const input = {
        contractVersion: RENEWAL_CONTRACT,
        customerName: values.get("name"),
        customerPhone: values.get("phone"),
        customerEmail: values.get("email"),
        pickupDate: date,
        pickupTime: time,
        requestNote: values.get("note"),
        promoCode: String(values.get("promo") ?? ""),
        privacyConsent: values.get("privacy") === "on",
        website: "",
        requestId: requestId.current,
        orderLines: lines,
        ...(singleSet && {expectedChristmasGiftSetPriceCents: singleSet.unitPriceCents}),
        ...(giftLine && {expectedAlmondGiftBoxPriceCents: giftLine.unitPriceCents}),
      };
      const member = customer.enabled && !guest && customer.state.status === 'authenticated';
      if (byCard) {
        await card.submit(input, quote.totalPriceCents, member);
        return;
      }
      const response = await createRenewalOrder(input, member ? {customerAccount:'link'} : undefined);
      if(!cart.isCurrent())return;
      setResult(response);
      cart.removeRenewalSubmitted(lines);
    } catch (e) {
      if (byCard) {
        setError(t('We could not start your card payment. Check your details and try again.', '카드 결제를 시작하지 못했어요. 입력 내용을 확인한 뒤 다시 시도해 주세요.'));
        return;
      }
      if (e instanceof Error && e.cause === "RENEWAL_REQUESTS_CLOSED") {
        setCaps(current => ({ ...current, enabled: false }));
        return;
      }
      if (e instanceof Error && e.message === 'RENEWAL_CHECK_FAILED') {
        setAvailability('failed');
        return;
      }
      if (e instanceof Error && ["ALMOND_PRICE_CHANGED", "CHRISTMAS_PRICE_CHANGED"].includes(e.message)) {
        setAvailability('checking');
        setClockTick(tick => tick + 1);
        setError(giftPriceChanged);
        return;
      }
      if (e instanceof Error && /UNSUPPORTED_CONTRACT|RENEWAL_UNAVAILABLE/.test(e.message)) {
        try {
          const href = saveCheckoutForRefresh(sessionStorage, {
            version: 1, kind: 'renewal', cartOwner: cart.owner || 'guest', flowId: crypto.randomUUID(), savedAt: new Date().getTime(),
            returnTo: '/reserve', requestId: requestId.current,
            form: { name: contact.customerName, phone: contact.customerPhone, email: contact.customerEmail, date, time,
              note: extras.note, promo: extras.promo, privacy: extras.privacy }, dirtyFields: [...dirty.current],
            checkoutContext: {}, cartSnapshot: lines, cartSignature: checkoutCartSignature('renewal', cart.owner || 'guest'),
          }, window.location.href);
          if (href) window.history.replaceState(null, '', href);
        } catch { /* Form entries remain on this page when session storage is unavailable. */ }
      }
      setError(
        e instanceof Error && /UNSUPPORTED_CONTRACT|RENEWAL_UNAVAILABLE/.test(e.message)
          ? t("The menu has been updated. Your bag is saved and your entries are kept on this page. Review the current options and refresh before trying again.", "메뉴가 업데이트되었습니다. 장바구니는 보관되며 입력 내용은 이 화면에 유지됩니다. 현재 구성을 확인하고 새로고침 후 다시 시도해주세요.")
          : e instanceof Error ? e.message : t("Please try again.", "다시 시도해주세요."),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const canSubmit = !localPickupPreview && !busy && !card.working && (!byCard || offer) &&
    !cartChanged && !(customer.enabled && !guest && customer.state.status === 'checking') &&
    openForRequests && editingMochi === null && !mustRemoveCode && !!quote && slots.includes(time) && !editingTime;
  const actions = {
    onEdit: setEditingMochi,
    editHref(id: string) {
      const item = lines.find(line => line.lineId === id);
      return item ? renewalSelectionHref(item, id) : null;
    },
    onQuantity(item: RenewalSelection) {
      if (lock.current || !cart.isCurrent()) return;
      try {
        priceRenewalOrder(lines.map(line => line.lineId === item.lineId ? item : line),
          { localPreview: true, now: currentOrderTime(caps.serverOffsetMs) });
        if (item.mode === 'singles') cart.replaceRenewal(item.lineId, [item]);
        else cart.updateRenewal(item.lineId, item.quantity);
        setError('');
      } catch {
        setError(t('Please check the quantity.', '수량을 확인해주세요.'));
      }
    },
    onRemove(id: string) {
      if (lock.current || !cart.isCurrent()) return;
      cart.removeRenewal(id);
      if (editingMochi === id) setEditingMochi(null);
    },
  };
  function onChange(event: React.ChangeEvent<HTMLFormElement>) {
    const target = event.target;
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)
      && target.name && target.name !== 'payment') dirty.current.add(target.name);
    if (!lock.current && !cartChanged) requestId.current = crypto.randomUUID();
  }
  function onPickup({pickup}: Fulfilment) {
    if (!pickup || lock.current || !cart.isCurrent()) return;
    setDate(pickup.date);
    setTime(pickup.time);
    dirty.current.add('date');
    dirty.current.add('time');
    requestId.current = crypto.randomUUID();
    setError('');
  }
  function reviewBag() {
    requestId.current = crypto.randomUUID();
    setCartChanged(false);
  }
  function dismiss() {
    setByCard(false);
    requestId.current = crypto.randomUUID();
    return card.dismiss();
  }
  return { cart, card, customer, t, language, checkout, showForm, result, dismiss, actions,
    guest, setGuest, resume, lines, hasSavedSelections, seasonalClosed, hasKeepsake, hasChristmasSet,
    mustRemoveCode, giftLine, hasSaleGift, hasPromoField, onlyCouponExcluded, quote, busy, error,
    editingMochi, setEditingMochi, editingTime, setEditingTime, choice, pickup, onPickup,
    retry: () => setAvailability('checking'), localPickupPreview, submit, canSubmit, onChange,
    contact, setContact, extras, setExtras, formElement, byCard, setByCard, offer, cartChanged, reviewBag };
}
