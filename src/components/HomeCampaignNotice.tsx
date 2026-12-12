import { useEffect, useRef, useState } from 'react'
import type { Language } from '../lib/i18n'
import { RENEWAL_OFFERS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { smoreBouquetPacks } from '../lib/smore-bouquet-packs'

const session = 'au-smore-bouquet-launch-seen-v1'
const day = 'au-smore-bouquet-launch-hidden-day'
let seenDay: string | undefined
const bouquetPrice = (id: string) => {
  const cents = RENEWAL_OFFERS[id].price!
  return 'AUD ' + (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
}
type NoticeProps = { language: Language; onVisibilityChange?: (visible: boolean) => void }
const cardSizes = '(max-width: 600px) calc(50vw - 32px), (max-width: 724px) calc(50vw - 41px), 321px'
const sydneyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
function firstVisit() {
  const today = sydneyDay()
  if (typeof window === 'undefined' || seenDay === today) return false
  try { if (localStorage.getItem(day) === today) return false } catch { /* storage unavailable */ }
  try { return sessionStorage.getItem(session) !== today } catch { return true }
}

export function HomeCampaignNotice({ language, onVisibilityChange }: NoticeProps) {
  const [visible, setVisible] = useState(firstVisit)
  const notice = useRef<HTMLDialogElement>(null)
  useEffect(() => { onVisibilityChange?.(visible) }, [visible, onVisibilityChange])
  useEffect(() => {
    if (!visible) return
    const dialog = notice.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog?.showModal()
    const today = sydneyDay()
    seenDay = today
    try { sessionStorage.setItem(session, today) } catch { /* tab-memory fallback */ }
    return () => {
      dialog?.close()
      document.body.style.overflow = overflow
      if (document.activeElement === document.body) document.getElementById('au-home-title')?.focus({ preventScroll: true })
    }
  }, [visible])
  if (!visible) return null
  function close(forToday = false) {
    if (forToday) {
      try { localStorage.setItem(day, sydneyDay()) } catch { /* session dismissal still works */ }
    }
    setVisible(false)
  }
  const ko = language === 'ko'
  return <dialog ref={notice} className="home-campaign-notice" data-campaign="bouquet"
    aria-labelledby="smore-bouquet-launch-title" aria-describedby="smore-bouquet-launch-description"
    onCancel={event => { event.preventDefault(); close() }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a[href]')]
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }}>
    <div className="home-campaign-content">
      <button type="button" className="home-campaign-close" aria-label={ko ? '공지 닫기' : 'Dismiss announcement'} onClick={() => close()}>×</button>
      <BouquetOffer ko={ko} />
      <div className="home-campaign-actions">
        <button type="button" onClick={() => close(true)}>{ko ? '오늘 하루 안 보기' : "Don't show again today"}</button>
        <button type="button" onClick={() => close()}>{ko ? '닫기' : 'Close'}</button>
      </div>
    </div>
  </dialog>
}

function BouquetOffer({ ko }: { ko: boolean }) {
  const from = bouquetPrice('smore-bouquet-1')
  return <>
    <h2 id="smore-bouquet-launch-title">{ko ? '신메뉴: 스모어 부케' : 'New: S’more Bouquet'}</h2>
    <p id="smore-bouquet-launch-description">{ko ? '꽃다발처럼 정성껏 포장한 수제 초콜릿 스모어 스틱.' : 'Handmade chocolate s’more sticks, wrapped like a bouquet.'}</p>
    <div className="home-campaign-grid">
      {[
        { count: 3, alt: ko ? '레드 리본으로 묶은 수제 초콜릿 스모어 부케 3개입' : 'Three chocolate-dipped s’more sticks wrapped as a bouquet with a red ribbon',
          description: ko ? '가벼운 선물이나 파티 답례품으로 딱 좋아요' : 'Sweet gift for birthdays, thank-yous & parties' },
        { count: 5, alt: ko ? '레드 리본으로 묶은 수제 초콜릿 스모어 부케 5개입' : 'Five chocolate-dipped s’more sticks arranged in a bouquet with a red ribbon',
          description: ko ? '선물과 나눔에 풍성하게 어울리는 부케 구성' : 'Fuller bouquet made for gifting & sharing' },
      ].map(({ count, alt, description }) => {
        const offer = `smore-bouquet-${count}`
        const photo = smoreBouquetPacks[offer].photo
        return <article key={offer} className="home-campaign-card">
          <img className="home-campaign-photo" src={`${photo}-960.webp`} srcSet={`${photo}-480.webp 480w, ${photo}-960.webp 960w`} sizes={cardSizes} width="960" height="960" alt={alt} />
          <h3>{ko ? `스모어 부케 ${count}개입` : `${count}-Stick Bouquet`}</h3>
          <p>{description}</p>
          <p className="home-campaign-price"><strong>{bouquetPrice(offer)}</strong></p>
          <a className="home-campaign-order" href={`/cakes/smore-bouquet?offer=${offer}`}>{ko ? `${count}개입 보기` : `Shop ${count} Sticks`}</a>
        </article>
      })}
    </div>
    <div className="home-campaign-footer">
      <p><strong>{ko ? `1·3·5·10개입 구성 · ${from}부터` : `1, 3, 5 & 10 sticks available · From ${from}`}</strong></p>
      <p>{ko ? '가벼운 선물부터 파티·단체 주문까지 가능' : 'Easy for gifting, parties & group orders'}</p>
      <p>{ko ? '시드니 픽업' : 'Pickup in Sydney'}</p>
    </div>
  </>
}
