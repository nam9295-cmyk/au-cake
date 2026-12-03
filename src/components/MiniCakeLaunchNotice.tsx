import { useEffect, useRef, useState } from 'react'
import type { Language } from '../lib/i18n'
import { ALMOND_GIFT_BOX_ID, ALMOND_GIFT_BOX_REGULAR_CENTS, ALMOND_GIFT_BOX_SALE_CENTS, ALMOND_SALE_END } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { smoreBouquetPacks } from '../lib/smore-bouquet-packs'
import { useAlmondGiftSale } from '../lib/use-almond-gift-sale'

const storageKeys = {
  bouquet: { session: 'au-smore-bouquet-launch-seen-v1', day: 'au-smore-bouquet-launch-hidden-day' },
  almonds: { session: 'au-almond-gift-2026-seen', day: 'au-almond-gift-2026-hidden-day' },
}
type Campaign = keyof typeof storageKeys
type NoticeProps = { language: Language; onVisibilityChange?: (visible: boolean) => void }
const seenDays = new Map<Campaign, string>()
const cardSizes = '(max-width: 600px) calc(50vw - 32px), (max-width: 724px) calc(50vw - 41px), 321px'
const sydneyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
function firstVisit(campaign: Campaign) {
  const { session, day } = storageKeys[campaign]
  const today = sydneyDay()
  if (typeof window === 'undefined' || seenDays.get(campaign) === today) return false
  try { if (localStorage.getItem(day) === today) return false } catch { /* storage unavailable */ }
  try { return sessionStorage.getItem(session) !== today } catch { return true }
}

export function MiniCakeLaunchNotice({ language, onVisibilityChange }: NoticeProps) {
  const sale = useAlmondGiftSale()
  const [showBouquet, setShowBouquet] = useState(() => firstVisit('bouquet'))
  const [almondPending, setAlmondPending] = useState(() => firstVisit('almonds'))
  const showAlmonds = sale && almondPending
  const visible = showAlmonds || showBouquet
  useEffect(() => { onVisibilityChange?.(visible) }, [visible, onVisibilityChange])
  useEffect(() => {
    if (!visible) return
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      if (document.activeElement === document.body) document.getElementById('au-home-title')?.focus({ preventScroll: true })
    }
  }, [visible])
  // Native dialogs enter the top layer in opening order. The bouquet stays underneath.
  return <>
    {showBouquet && <LaunchDialog campaign="bouquet" language={language} foreground={!showAlmonds} onClose={() => setShowBouquet(false)} />}
    {showAlmonds && <LaunchDialog campaign="almonds" language={language} foreground stacked={showBouquet} onClose={() => setAlmondPending(false)} />}
  </>
}

function LaunchDialog({ campaign, language, foreground, stacked, onClose }: {
  campaign: Campaign; language: Language; foreground: boolean; stacked?: boolean; onClose: () => void
}) {
  const { session, day } = storageKeys[campaign]
  const notice = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = notice.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  useEffect(() => {
    if (!foreground) return
    const today = sydneyDay()
    seenDays.set(campaign, today)
    try { sessionStorage.setItem(session, today) } catch { /* tab-memory fallback */ }
    const dialog = notice.current
    if (dialog && !dialog.contains(document.activeElement)) dialog.querySelector('button')?.focus({ preventScroll: true })
  }, [campaign, foreground, session])
  function close(forToday = false) {
    if (forToday) {
      try { localStorage.setItem(day, sydneyDay()) } catch { /* session dismissal still works */ }
    }
    onClose()
  }
  const ko = language === 'ko'
  const prefix = campaign === 'bouquet' ? 'smore-bouquet-launch' : 'almond-gift-launch'
  return <dialog ref={notice} className="mini-cake-launch-notice" data-campaign={campaign} data-stacked={stacked || undefined}
    inert={!foreground} aria-hidden={foreground ? undefined : true} aria-labelledby={`${prefix}-title`} aria-describedby={`${prefix}-description`}
    onCancel={event => { event.preventDefault(); close() }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a[href]')]
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }}>
    <div className="mini-cake-launch-content">
      <button type="button" className="mini-cake-launch-close" aria-label={ko ? '공지 닫기' : 'Dismiss announcement'} onClick={() => close()}>×</button>
      {campaign === 'almonds' ? <AlmondOffer ko={ko} /> : <BouquetOffer ko={ko} />}
      <div className="mini-cake-launch-actions">
        <button type="button" onClick={() => close(true)}>{ko ? '오늘 하루 안 보기' : "Don't show again today"}</button>
        <button type="button" onClick={() => close()}>{ko ? '닫기' : 'Close'}</button>
      </div>
    </div>
  </dialog>
}

function BouquetOffer({ ko }: { ko: boolean }) {
  return <>
    <h2 id="smore-bouquet-launch-title">{ko ? '신메뉴: 스모어 부케' : 'New: S’more Bouquet'}</h2>
    <p id="smore-bouquet-launch-description">{ko ? '꽃다발처럼 정성껏 포장한 수제 초콜릿 스모어 스틱.' : 'Handmade chocolate s’more sticks, wrapped like a bouquet.'}</p>
    <div className="mini-cake-launch-grid">
      {[
        { count: 3, price: 15, alt: ko ? '레드 리본으로 묶은 수제 초콜릿 스모어 부케 3개입' : 'Three chocolate-dipped s’more sticks wrapped as a bouquet with a red ribbon',
          description: ko ? '가벼운 선물이나 파티 답례품으로 딱 좋아요' : 'Sweet gift for birthdays, thank-yous & parties' },
        { count: 5, price: 22, alt: ko ? '레드 리본으로 묶은 수제 초콜릿 스모어 부케 5개입' : 'Five chocolate-dipped s’more sticks arranged in a bouquet with a red ribbon',
          description: ko ? '선물과 나눔에 풍성하게 어울리는 부케 구성' : 'Fuller bouquet made for gifting & sharing' },
      ].map(({ count, price, alt, description }) => {
        const offer = `smore-bouquet-${count}`
        const photo = smoreBouquetPacks[offer].photo
        return <article key={offer} className="mini-cake-launch-card">
          <img className="mini-cake-launch-photo" src={`${photo}-960.webp`} srcSet={`${photo}-480.webp 480w, ${photo}-960.webp 960w`} sizes={cardSizes} width="960" height="960" alt={alt} />
          <h3>{ko ? `스모어 부케 ${count}개입` : `${count}-Stick Bouquet`}</h3>
          <p>{description}</p>
          <p className="mini-cake-launch-price"><strong>AUD {price}</strong></p>
          <a className="mini-cake-launch-order" href={`/cakes/smore-bouquet?offer=${offer}`}>{ko ? `${count}개입 보기` : `Shop ${count} Sticks`}</a>
        </article>
      })}
    </div>
    <div className="mini-cake-launch-footer">
      <p><strong>{ko ? '1·3·5·10개입 구성 · AUD 5.50부터' : '1, 3, 5 & 10 sticks available · From AUD 5.50'}</strong></p>
      <p>{ko ? '가벼운 선물부터 파티·단체 주문까지 가능' : 'Easy for gifting, parties & group orders'}</p>
      <p>{ko ? '시드니 픽업' : 'Pickup in Sydney'}</p>
    </div>
  </>
}

function AlmondOffer({ ko }: { ko: boolean }) {
  const lastDay = new Intl.DateTimeFormat(ko ? 'ko-KR' : 'en-AU', {
    timeZone: 'Australia/Sydney', month: 'long', day: 'numeric', weekday: ko ? 'short' : 'long',
  }).format(Date.parse(ALMOND_SALE_END) - 1)
  const discount = 100 * (ALMOND_GIFT_BOX_REGULAR_CENTS - ALMOND_GIFT_BOX_SALE_CENTS) / ALMOND_GIFT_BOX_REGULAR_CENTS
  return <>
    <div>
      <h2 id="almond-gift-launch-title">{ko ? '아몬드 초콜릿 4박스' : '4 Boxes of Almond Chocolates'}</h2>
      <p>{ko ? '블랙프라이데이 × 연말 얼리버드' : 'Black Friday × Holiday Early Bird'}</p>
    </div>
    <img className="almond-launch-photo" src="/products/almond/gift-unboxing-480.webp"
      srcSet="/products/almond/gift-unboxing-480.webp 480w, /products/almond/gift-unboxing-960.webp 960w"
      sizes="min(27.2dvh, 240px)" width="960" height="1200"
      alt={ko ? '손으로 크림색 선물 상자의 뚜껑을 열자 보이는 아몬드 초콜릿 삼각박스' : 'A hand lifts the cream gift box lid to reveal the almond chocolate triangle boxes'} />
    <p id="almond-gift-launch-description">
      {ko ? '60g 삼각박스 네 개를 담은 수제 아몬드 초콜릿 선물 세트' : 'Handmade almond chocolates in four 60g triangle boxes, packed in one gift box.'}
    </p>
    <p className="almond-launch-price">
      <s>AUD {ALMOND_GIFT_BOX_REGULAR_CENTS / 100}</s>{' '}
      <strong>AUD {ALMOND_GIFT_BOX_SALE_CENTS / 100}</strong>{' '}
      <span>{discount}% {ko ? '할인' : 'off'}</span>
    </p>
    <p>{ko ? `시드니 시간 ${lastDay}까지. 준비 수량 소진 시 조기 종료됩니다.` : `Ends ${lastDay}, Sydney time, while supplies last.`}</p>
    <a className="mini-cake-launch-order" href={`/chocolates/almond-chocoball?offer=${ALMOND_GIFT_BOX_ID}`}>{ko ? '선물 세트 보기' : 'Shop the gift set'}</a>
  </>
}
