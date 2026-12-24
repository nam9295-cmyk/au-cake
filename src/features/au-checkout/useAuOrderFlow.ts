import { useEffect, useRef, useState } from "react";
import { useCart } from "../../CartProvider";
import { useAuLanguage } from "../../lib/au-language";
import { useCustomerAccount } from "../../lib/customer-account-context";
import { offerCard, useCardCheckout, saveCheckoutDraft, acknowledgeCheckoutResume, saveCheckoutForRefresh, CUSTOMER_DRAFT_PREFIX, fillUntouchedContact } from "../../lib/customer-checkout-draft";
import { isAppwriteConfigured } from "../../lib/appwrite";
import { halloweenMeringueAvailable, isHalloweenMeringue } from "../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js";
import { useChristmasGiftSetPromo } from "../../lib/use-gift-promotions";
import { cardCakeLabels } from './products'
import { CHRISTMAS_GIFT_SET_SINGLE, isChristmasGiftSet, isKeepsake, christmasGiftSetPriceCents, ALMOND_GIFT_BOX_ID, ALMOND_GIFT_BOX_SALE_CENTS, almondGiftBoxPriceCents, RENEWAL_CONTRACT, RENEWAL_OFFERS, priceRenewalOrder } from "../../../appwrite-functions/reservation-api/src/au-renewal.js";
import { activeAuClosureWindow } from "../../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js";
import { renewalPickupSlots, sydneyDateValue } from "../../../appwrite-functions/reservation-api/src/au-renewal-pickup.js";
import * as renewalClient from "../../lib/renewal-client";
import { MARKET } from "../../lib/market";
import { createRenewalOrder } from "../../lib/renewal-client";
import { renewalSelectionHref } from "../../lib/renewal-cart";
import { promoErrorMessage, receiveReviewCoupon } from "../../lib/review-coupon-client";

import type { RenewalSelection } from "../../../appwrite-functions/reservation-api/src/au-renewal.js";
import { useAuPickup } from "./useAuPickup";
import { clearCompletedPickup, isPickupChoice, writePickup } from "./pickup-preference";
import type { TransferResult } from './TransferReceipt'
import type { Fulfilment } from "./model";

import type { CustomerCheckoutDraft } from '../../lib/customer-account-types'
import { clearResumeParameter, currentBagSignature, forgetOrder, loadOrderDraft, orderFields, rememberOrder, verifyOrderDraft } from './renewal-draft'

function currentOrderTime(serverOffsetMs: number) {
  return new Date(Date.now() + serverOffsetMs);
}

export type OrderFlowProps = {
  mode: 'bag' | 'checkout'
  onNavigate?: (page: 'cart' | 'reserve') => void
  settingsState?: 'checking' | 'failed' | 'ready'
  onRetrySettings?: () => void
  onResume?: () => void
  initialPromoCode?: string;
  onInitialPromoConsumed?: () => void;
};

export function useAuOrderFlow({ mode, settingsState = 'ready', onRetrySettings, onResume, initialPromoCode = '', onInitialPromoConsumed }: OrderFlowProps) {
  const customer = useCustomerAccount();
  const cart = useCart();
  const card = useCardCheckout(cart, renewalClient, isAppwriteConfigured);
  const [byCard, setByCard] = useState(false);
  const {registerCheckout} = customer;
  const owner = cart.checkoutOwner;
  const [resume, setResume] = useState(() => loadOrderDraft(owner));
  const restored = resume.status === 'restored' ? resume.draft : undefined;
  // The synchronous shop has no router callback to re-render after replaceState.
  const [standaloneResume, setStandaloneResume] = useState(false);
  const checkout = mode === 'checkout' || standaloneResume || !!(restored && typeof window !== 'undefined' &&
    new URLSearchParams(window.location?.search).has('customerResume'));
  const invalidResume = resume.status === 'owner-changed' || resume.status === 'invalid' || resume.status === 'cart-changed';
  const guestReturn = resume.status === 'cart-changed' && (resume.draft.cartOwner ?? 'guest') === 'guest' && owner !== 'guest';
  const { choice, select, editingTime, setEditingTime, localPickupPreview, caps, orderNow, today, pickupLocation,
    pickup: availability, refresh, retry: retryPickup, markClosed, markFailed } = useAuPickup(owner, cart.renewalLines,
      resume.status === 'restored' ? {date: String(resume.draft.form.date), time: String(resume.draft.form.time)} : undefined);
  const pickup = settingsState === 'ready' || availability.kind === 'closed' ? availability : {kind: settingsState};
  function retry() {
    if (settingsState === 'failed') onRetrySettings?.();
    retryPickup();
  }
  const date = choice?.date ?? '', time = choice?.time ?? '';
  const [contact, setContact] = useState(() => ({ customerName: String(restored?.form.name || ''), customerPhone: String(restored?.form.phone || ''), customerEmail: String(restored?.form.email || '') }));
  const [extras,setExtras]=useState(()=>({note:String(restored?.form.note||''),promo:String(restored?.form.promo||''),privacy:restored?.form.privacy===true}));
  const [guest, setGuest] = useState(false), [cartChanged, setCartChanged] = useState(false);
  const dirty = useRef(new Set(restored?.dirtyFields || [])), formElement = useRef<HTMLFormElement>(null);
  const { t, language } = useAuLanguage(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<TransferResult | null>(null),
    [priceReview, setPriceReview] = useState(false),
    [promoError, setPromoError] = useState(''),
    [editingMochi, setEditingMochi] = useState<string | null>(null);
  const lock = useRef(false),
    requestId = useRef<string>(restored?.requestId || crypto.randomUUID());
  // An unanswered write may already have succeeded. Persist only its opaque
  // reference in this tab so reloading cannot silently start a second order.
  const pendingKey = 'verygood-au-transfer-pending:' + owner;
  const [uncertain, setUncertain] = useState(() => {
    try { return !!sessionStorage.getItem(pendingKey); } catch { return false; }
  });
  function markPending(value: boolean) {
    try {
      if (value) sessionStorage.setItem(pendingKey, requestId.current);
      else sessionStorage.removeItem(pendingKey);
    } catch { /* The mounted form remains locked without storage. */ }
  }
  function releasePending() {
    if (!cart.isCurrent() || lock.current) return;
    markPending(false);
    setUncertain(false);
  }
  useChristmasGiftSetPromo(caps.serverOffsetMs);
  const paid = card.panel?.state === 'paid' ? card.panel.draft : undefined;
  useEffect(() => {
    if (paid && cart.isCurrent()) {
      if (paid.pickup) clearCompletedPickup(cart.checkoutOwner, paid.pickup);
      forgetOrder(cart.checkoutOwner);
    }
  }, [paid, cart]);
  const signature = JSON.stringify([cart.renewalLines, cart.cakeReselectionLines]);
  const [observed, setObserved] = useState(signature);
  if (cart.ready && observed !== signature) {
    setObserved(signature);
    if (restored) setResume({status: 'cart-changed', draft: restored});
    if (cart.changedInAnotherTab || restored) setCartChanged(true);
  }
  const previousBag = useRef(observed);
  useEffect(() => {
    if (observed === previousBag.current) return;
    previousBag.current = observed;
    if (!cartChanged && !lock.current && !result && !card.panel) requestId.current = crypto.randomUUID();
  }, [observed, cartChanged, card.panel, result]);
  useEffect(() => {
    if (guest || customer.state.status !== 'authenticated') return;
    const profile = customer.state.identity.profile;
    const modified = [...dirty.current].map(key => ({name:'customerName',phone:'customerPhone',email:'customerEmail'}[key] || key));
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setContact(current => fillUntouchedContact(current, modified, profile)); });
    return () => { cancelled = true; };
  }, [guest, customer.state, restored]);
  const lines = [...cart.renewalLines];
  const hasSavedSelections = cart.lines.length > 0 || cart.mochiReselectionRequired ||
    cart.almondReselectionLines.length > 0 || cart.paveReselectionLines.length > 0 || cart.cakeReselectionLines.length > 0;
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
  const seasonalClosed = lines.some(l => isHalloweenMeringue(l.offerId)) && !halloweenMeringueAvailable(orderNow);
  const needsReview = cartChanged || invalidResume;
  const showForm = checkout && !uncertain && !!quote && !hasSavedSelections && !seasonalClosed && pickup.kind === 'open'
    && !needsReview && cart.ready && !result && !card.panel;

  // React attaches the form before effects. Re-read the signature and check the
  // applied controls before consuming a one-time sign-in return.
  const acknowledged = useRef('');
  const loginFlow = useRef('');
  useEffect(() => {
    if (!showForm || !restored || acknowledged.current === restored.flowId || !formElement.current || !cart.isCurrent()) return;
    const current = verifyOrderDraft(owner, restored.flowId);
    if (current.status !== 'restored' || current.draft.requestId !== restored.requestId ||
        current.draft.cartSignature !== restored.cartSignature) {
      queueMicrotask(() => {
        setResume(current.status === 'cart-changed' ? current : {status: 'invalid'});
        setContact({customerName: '', customerPhone: '', customerEmail: ''});
        setExtras({note: '', promo: '', privacy: false});
        dirty.current.clear();
      });
      return;
    }
    const applied = orderFields(new FormData(formElement.current));
    if (Object.entries(applied).some(([key, value]) => {
      const saved = restored.form[key];
      return saved !== undefined && (saved !== '' || restored.dirtyFields.includes(key)) && value !== saved;
    })) return;
    acknowledged.current = restored.flowId;
    if (choice) writePickup(owner, choice);
    acknowledgeCheckoutResume(restored);
    forgetOrder(owner);
    if (mode === 'bag') {
      clearResumeParameter(true);
      onResume?.();
    }
    queueMicrotask(() => {
      if (mode === 'bag' && !onResume) setStandaloneResume(true);
      setResume({status:'missing'});
    });
  }, [showForm, restored, owner, cart, choice, mode, onResume]);

  useEffect(() => {
    if (!showForm || !formElement.current) return;
    return registerCheckout(() => {
      if (!formElement.current || lock.current || !cart.isCurrent()) throw Error('AUTH_DRAFT_UNAVAILABLE');
      loginFlow.current = crypto.randomUUID();
      return {
        version: 1, kind: 'renewal', cartOwner: owner, flowId: loginFlow.current, savedAt: Date.now(),
        returnTo: '/reserve', requestId: requestId.current, form: { ...orderFields(new FormData(formElement.current)), date, time },
        dirtyFields: [...dirty.current], checkoutContext: {}, cartSnapshot: [...cart.renewalLines],
        cartSignature: currentBagSignature(owner, cart.renewalLines),
      };
    }, () => setGuest(true));
  }, [registerCheckout, showForm, cart, owner, date, time]);

  // Browser back/forward within the order area retains the mounted hook. Save a
  // v1 draft on document departure as well, including refresh from the bag.
  const enteredCheckout = useRef(false);
  useEffect(() => {
    if (showForm) enteredCheckout.current = true;
    if (!cart.ready || needsReview || result || uncertain || card.panel || !enteredCheckout.current) return;
    const onLeave = () => {
      if (!cart.isCurrent() || lock.current || !cart.renewalLines.length || !dirty.current.size) return;
      try {
        // The sign-in return already owns this snapshot. Do not leave a
        // second guest copy behind when the member imports it.
        if (loginFlow.current && sessionStorage.getItem(CUSTOMER_DRAFT_PREFIX + loginFlow.current)) return;
        const values = formElement.current ? orderFields(new FormData(formElement.current)) : {
          name: contact.customerName, phone: contact.customerPhone, email: contact.customerEmail, ...extras,
        };
        rememberOrder({version: 1, kind: 'renewal', cartOwner: owner, flowId: crypto.randomUUID(), savedAt: Date.now(),
          returnTo: '/reserve', requestId: requestId.current, form: {...values, date, time},
          dirtyFields: [...dirty.current], checkoutContext: {}, cartSnapshot: [...cart.renewalLines],
          cartSignature: currentBagSignature(owner, cart.renewalLines)});
      } catch { /* Tab storage is optional. */ }
    };
    window.addEventListener('pagehide', onLeave);
    return () => window.removeEventListener('pagehide', onLeave);
  }, [showForm, needsReview, result, uncertain, card.panel, cart, owner, date, time, contact, extras]);

  const handoff = useRef('');
  useEffect(() => {
    const owner = cart.owner;
    if (!owner || !cart.ready || result || uncertain || card.panel || needsReview || restored) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || !cart.isCurrent()) return;
      const direct = initialPromoCode === handoff.current ? '' : initialPromoCode;
      if (!direct && !showForm) return;
      const pending = receiveReviewCoupon(owner, direct, showForm);
      if (pending.code && !extras.promo && !dirty.current.has('promo')) {
        dirty.current.add('promo');
        setExtras(current => current.promo ? current : { ...current, promo: pending.code });
        requestId.current = crypto.randomUUID();
      }
      if (direct && pending.consumed) {
        handoff.current = direct;
        onInitialPromoConsumed?.();
      }
    });
    return () => { cancelled = true; };
  }, [cart, initialPromoCode, extras.promo, result, card.panel, onInitialPromoConsumed, showForm, needsReview, restored, uncertain]);
  // A sale window may end on focus or while the checkout is still open.
  const [shown, setShown] = useState<{signature: string, cents: number} | null>(null);
  if (quote && pickup.kind === 'open' && (shown?.signature !== signature || shown.cents !== quote.totalPriceCents)) {
    if (shown?.signature === signature) setPriceReview(true);
    setShown({signature, cents: quote.totalPriceCents});
  }
  const slots = pickup.kind === 'open' ? pickup.timesFor(date) : [];
  const provisional = quote?.lines.some((l) => l.priceStatus !== "confirmed");
  const newProducts = lines.some((l) => RENEWAL_OFFERS[l.offerId].newProduct);
  const openForRequests = pickup.kind === 'open' && caps.enabled &&
    (!newProducts || caps.preordersEnabled) && !provisional;
  const offer = card.storageReady && openForRequests && !seasonalClosed &&
    offerCard(MARKET, import.meta.env.VITE_AU_STRIPE_CHECKOUT_ENABLED, caps.stripeCheckoutEnabled,
      !!quote && quote.totalPriceCents > 0 && quote.lines.every(line => line.priceStatus === 'confirmed'));
  function removePromo() {
    if (lock.current || !cart.isCurrent()) return;
    dirty.current.add('promo');
    setExtras(current => ({...current, promo: ''}));
    setPromoError('');
    requestId.current = crypto.randomUUID();
  }
  function confirmPrice() {
    if (!cart.isCurrent() || lock.current) return;
    requestId.current = crypto.randomUUID();
    setPriceReview(false);
    setError('');
  }
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!showForm || !canSubmit || !quote) return;
    if (!cart.isCurrent() || lock.current) return;
    const values = new FormData(event.currentTarget);
    if (values.get('payment') !== (byCard ? 'stripe' : 'transfer')) return;
    let signature: string;
    try { signature = currentBagSignature(owner, lines); }
    catch { setCartChanged(true); return; }
    lock.current = true;
    setBusy(true);
    let writingTransfer = false;
    setError("");
    try {
      const fresh = await refresh(true);
      if (!fresh?.enabled || !cart.isCurrent()) return;
      try {
        if (signature !== currentBagSignature(owner, lines)) { setCartChanged(true); return; }
      } catch { setCartChanged(true); return; }
      const submitNow = currentOrderTime(fresh.serverOffsetMs);
      if (activeAuClosureWindow(submitNow) || (newProducts && !fresh.preordersEnabled) ||
          (byCard && !fresh.stripeCheckoutEnabled)) return;
      if ((giftLine && giftLine.unitPriceCents !== almondGiftBoxPriceCents(submitNow)) ||
          (singleSet && singleSet.unitPriceCents !== christmasGiftSetPriceCents(submitNow))) {
        setPriceReview(true);
        return;
      }
      if (!renewalPickupSlots(lines, date, submitNow, fresh).includes(time)) {
        setError(t('Please select an available pickup date and time.', '픽업 가능한 날짜와 시간을 선택해주세요.'));
        return;
      }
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
        website: String(values.get("website") ?? ""),
        requestId: requestId.current,
        orderLines: lines,
        ...(singleSet && {expectedChristmasGiftSetPriceCents: singleSet.unitPriceCents}),
        ...(giftLine && {expectedAlmondGiftBoxPriceCents: giftLine.unitPriceCents}),
      };
      const member = customer.enabled && !guest && customer.state.status === 'authenticated';
      if (byCard) {
        await card.submit(input, quote.totalPriceCents, member, () => {
          try { return cart.isCurrent() && signature === currentBagSignature(owner, lines); }
          catch { return false; }
        }, cardCakeLabels(quote));
        return;
      }
      const receipt = await card.guardTransfer(async () => {
        if (!cart.isCurrent() || signature !== currentBagSignature(owner, lines)) { setCartChanged(true); return; }
        writingTransfer = true;
        markPending(true);
        return createRenewalOrder(input, member ? {customerAccount:'link'} : undefined);
      });
      if (!receipt) return;
      markPending(false);
      writingTransfer = false;
      if (!cart.isCurrent()) return;
      const submitted = {receipt, today: sydneyDateValue(submitNow), customerName: String(input.customerName).trim()};
      setResult({...submitted, cartSaved: false});
      forgetOrder(owner);
      clearCompletedPickup(owner, {date: receipt.pickupDate, time: receipt.pickupTime});
      select(undefined);
      try {
        const saved: unknown = cart.removeRenewalSubmitted(lines);
        if (saved !== false) setResult({...submitted, cartSaved: true});
      } catch { /* A failed cart update never hides the server receipt. */ }
    } catch (e) {
      if (!cart.isCurrent()) return;
      const code = e instanceof Error ? e.message : '';
      if (writingTransfer) {
        if (!/^(?:PROMO_CODE_|INVALID_(?!STORED)|CONSENT_REQUIRED|PICKUP_|RENEWAL_|UNSUPPORTED_CONTRACT|ALMOND_PRICE_CHANGED|CHRISTMAS_PRICE_CHANGED|PREORDER_NOT_OPEN|SEASONAL_PRODUCT_ENDED|CUSTOMER_UNAUTHORIZED)/.test(code)) {
          setUncertain(true);
          return;
        }
        markPending(false);
      }
      const promoMessage = promoErrorMessage(code, language);
      if (promoMessage) { setPromoError(promoMessage); return; }
      if (/^(PICKUP_|INVALID_PICKUP)/.test(code)) {
        retry();
        setEditingTime(true);
        setError(t('Please choose another pickup time.', '다른 픽업 시간을 선택해 주세요.'));
        return;
      }
      if (e instanceof Error && e.cause === "RENEWAL_REQUESTS_CLOSED") {
        markClosed();
        return;
      }
      if (e instanceof Error && e.message === 'RENEWAL_CHECK_FAILED') {
        markFailed();
        return;
      }
      if (e instanceof Error && ["ALMOND_PRICE_CHANGED", "CHRISTMAS_PRICE_CHANGED"].includes(e.message)) {
        retry();
        setPriceReview(true);
        return;
      }
      if (e instanceof Error && /UNSUPPORTED_CONTRACT|RENEWAL_UNAVAILABLE/.test(e.message)) {
        try {
          const href = saveCheckoutForRefresh(sessionStorage, {
            version: 1, kind: 'renewal', cartOwner: cart.owner || 'guest', flowId: crypto.randomUUID(), savedAt: new Date().getTime(),
            returnTo: '/reserve', requestId: requestId.current,
            form: { name: contact.customerName, phone: contact.customerPhone, email: contact.customerEmail, date, time,
              note: extras.note, promo: extras.promo, privacy: extras.privacy }, dirtyFields: [...dirty.current],
            checkoutContext: {}, cartSnapshot: lines, cartSignature: currentBagSignature(owner, cart.renewalLines),
          }, window.location.href);
          if (href) window.history.replaceState(null, '', href);
        } catch { /* Form entries remain on this page when session storage is unavailable. */ }
      }
      setError(
        e instanceof Error && /UNSUPPORTED_CONTRACT|RENEWAL_UNAVAILABLE/.test(e.message)
          ? t("The menu has been updated. Your bag is saved and your entries are kept on this page. Review the current options and refresh before trying again.", "메뉴가 업데이트되었습니다. 장바구니는 보관되며 입력 내용은 이 화면에 유지됩니다. 현재 구성을 확인하고 새로고침 후 다시 시도해주세요.")
          : t('Check your contact details and selections before trying again.', '연락처와 주문 항목을 확인한 뒤 다시 시도해 주세요.'),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const canSubmit = !hasSavedSelections && !priceReview && !promoError && !localPickupPreview && !busy && !card.working && (!byCard || offer) &&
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
    loginFlow.current = '';
    const target = event.target;
    if (target instanceof HTMLInputElement && target.name === 'promo') setPromoError('');
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)
      && ['name','phone','email','note','promo','privacy'].includes(target.name)) dirty.current.add(target.name);
    if (!lock.current && !cartChanged) requestId.current = crypto.randomUUID();
  }
  function onPickup({pickup}: Fulfilment) {
    if (!pickup || lock.current || !cart.isCurrent()) return;
    loginFlow.current = '';
    select(pickup);
    dirty.current.add('date');
    dirty.current.add('time');
    requestId.current = crypto.randomUUID();
    setError('');
  }
  function reviewBag(restoreGuest = false) {
    if (!cart.ready || !cart.isCurrent() || lock.current) return;
    const nextId = crypto.randomUUID();
    if (resume.status === 'cart-changed' && (!guestReturn || restoreGuest)) {
      // A guest may explicitly import into a member bag. Validate the original
      // guest cart too, then bind the reviewed form to the new owner and bag.
      const source = resume.draft;
      const from = source.cartOwner ?? 'guest';
      const current = verifyOrderDraft(from, source.flowId);
      if (from !== owner && !(guestReturn && cart.guestAlreadyImported)) return;
      if (!('draft' in current) || (current.draft.cartOwner ?? 'guest') !== from || (guestReturn && current.status !== 'restored')) {
        setResume({status:'invalid'});
        return;
      }
      try {
        const rebound: CustomerCheckoutDraft = { ...current.draft, cartOwner: owner,
          cartSnapshot: [...cart.renewalLines], cartSignature: currentBagSignature(owner, cart.renewalLines),
          requestId: nextId, returnTo: '/reserve' };
        if (!saveCheckoutDraft(sessionStorage, rebound).ok) throw Error();
        const {form} = rebound;
        setResume({status:'restored',draft:rebound});
        dirty.current = new Set(rebound.dirtyFields);
        setContact({customerName:String(form.name || ''), customerPhone:String(form.phone || ''), customerEmail:String(form.email || '')});
        setExtras({note:String(form.note || ''),promo:String(form.promo || ''),privacy:form.privacy === true});
        if (isPickupChoice(form)) select({date: form.date, time: form.time});
        setByCard(false);
      } catch { setResume({status:'invalid'}); return; }
    } else if (invalidResume) {
      clearResumeParameter();
      forgetOrder(owner);
      setResume({status:'missing'});
    }
    requestId.current = nextId;
    setCartChanged(false);
  }
  function dismiss() {
    setByCard(false);
    requestId.current = crypto.randomUUID();
    if (paid?.pickup && paid.pickup.date === date && paid.pickup.time === time) select(undefined);
    return card.dismiss();
  }
  return { cart, card, customer, t, language, checkout, showForm, result, dismiss, actions,
    priceReview, confirmPrice, promoError, removePromo, uncertain, releasePending,
    guest, setGuest, resume, lines, hasSavedSelections, seasonalClosed, hasKeepsake, hasChristmasSet,
    mustRemoveCode, giftLine, hasSaleGift, hasPromoField, onlyCouponExcluded, quote, busy, error,
    editingMochi, setEditingMochi, editingTime, setEditingTime, choice, pickup, onPickup,
    retry, pickupLocation, today, localPickupPreview, submit, canSubmit, onChange,
    contact, setContact, extras, setExtras, formElement, byCard, setByCard, offer, cartChanged: needsReview, guestReturn, reviewBag };
}
