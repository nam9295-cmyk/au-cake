import { ARTARMON_ADDRESS, ARTARMON_MAP_URL } from '../lib/au-pickup-location'
import { getSydneyDateValue } from '../lib/class-campaign'
import { useEffect, useRef, useState } from 'react'
import type { Language } from '../lib/i18n'

const ARTARMON_START_DAY = '2026-12-19'
const ARTARMON_END_DAY = '2026-12-31'
const sessionKey = 'au-artarmon-reopening-2027-seen-v1'
const hiddenDayKey = 'au-artarmon-reopening-2027-hidden-day'
const editorialSizes = '(max-width: 600px) calc(100vw - 52px), 315px'
let seenDay: string | undefined
type NoticeProps = { language: Language; onVisibilityChange?: (visible: boolean) => void }

function firstVisit(today: string) {
  if (today < ARTARMON_START_DAY || today > ARTARMON_END_DAY) return false
  if (typeof window === 'undefined' || seenDay === today) return false
  try { if (localStorage.getItem(hiddenDayKey) === today) return false } catch { /* storage unavailable */ }
  try { return sessionStorage.getItem(sessionKey) !== today } catch { return true }
}

export function HomeCampaignNotice(props: NoticeProps) {
  const today = getSydneyDateValue()
  return <ReopeningDialog key={today} today={today} {...props} />
}

function ReopeningDialog({ language, onVisibilityChange, today }: NoticeProps & { today: string }) {
  const [visible, setVisible] = useState(() => firstVisit(today))
  const notice = useRef<HTMLDialogElement>(null)
  useEffect(() => { onVisibilityChange?.(visible) }, [visible, onVisibilityChange])
  useEffect(() => {
    if (!visible) return
    const dialog = notice.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog?.showModal()
    seenDay = today
    try { sessionStorage.setItem(sessionKey, today) } catch { /* tab-memory fallback */ }
    dialog?.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      dialog?.close()
      document.body.style.overflow = overflow
      if (document.activeElement === document.body) document.getElementById('au-home-title')?.focus({ preventScroll: true })
    }
  }, [visible, today])
  if (!visible) return null
  function close(forToday = false) {
    if (forToday) {
      try { localStorage.setItem(hiddenDayKey, today) } catch { /* session dismissal still works */ }
    }
    setVisible(false)
  }
  const ko = language === 'ko'
  return <dialog ref={notice} className="home-campaign-notice" data-campaign="artarmon"
    aria-labelledby="artarmon-reopening-2027-title" aria-describedby="artarmon-reopening-2027-description"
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
      <ArtarmonReopeningNotice ko={ko} />
      <div className="home-campaign-actions">
        <button type="button" onClick={() => close(true)}>{ko ? '오늘 하루 안 보기' : "Don't show again today"}</button>
        <button type="button" onClick={() => close()}>{ko ? '닫기' : 'Close'}</button>
      </div>
    </div>
  </dialog>
}

function ArtarmonReopeningNotice({ ko }: { ko: boolean }) {
  return <div className="home-campaign-editorial">
    <div className="home-campaign-editorial-media">
      <img
        className="home-campaign-editorial-photo"
        src="/products/artarmon-reopening/artarmon-2027-960.webp"
        srcSet="/products/artarmon-reopening/artarmon-2027-480.webp 480w, /products/artarmon-reopening/artarmon-2027-960.webp 960w"
        sizes={editorialSizes}
        width="960"
        height="1200"
        alt={ko ? 'See you in Artarmon 2027 카드가 꽂힌 베리굿 파베 초콜릿 케이크와 연말 초대 봉투' : 'verygood Pavé chocolate cake topped with a See you in Artarmon 2027 card beside a ribboned cream envelope and pine sprig'}
      />
    </div>
    <div className="home-campaign-editorial-copy">
      <p className="home-campaign-eyebrow">{ko ? '2027년 1월 1일 아타몬 오픈' : 'REOPENING 1 JAN 2027'}</p>
      <h2 id="artarmon-reopening-2027-title">{ko ? '2027년 1월 1일, 아타몬에서 만나요' : 'See you in Artarmon, 2027'}</h2>
      <p id="artarmon-reopening-2027-description">
        {ko
          ? '12월 21일부터 31일까지 임시 휴무 기간 동안 온라인 주문 및 픽업이 잠시 중단되며, 2027년 1월 1일부터 시드니 아타몬(Artarmon)에서 새롭게 시작합니다.'
          : 'Online ordering and pickup will be paused from 21–31 December 2026 while we prepare to reopen in Artarmon, Sydney from 1 January 2027.'}
      </p>
      <dl className="home-campaign-meta">
        <div>
          <dt>{ko ? '임시 휴무' : 'Temporary Closure'}</dt>
          <dd>{ko ? '2026년 12월 21일 – 12월 31일' : '21 – 31 December 2026'}</dd>
        </div>
        <div>
          <dt>{ko ? '새로 시작하는 곳' : 'Reopening'}</dt>
          <dd>{ko ? '2027년 1월 1일부터 · 시드니 아타몬 (Artarmon, Sydney)' : 'From 1 January 2027 · Artarmon, Sydney'}<br />{ARTARMON_ADDRESS}</dd>
        </div>
      </dl>
      <p className="home-campaign-note">
        <a href={ARTARMON_MAP_URL} target="_blank" rel="noopener noreferrer">
          {ko ? 'Google 지도에서 아타몬 매장 오시는 길 보기' : 'View Artarmon pickup directions on Google Maps'}
        </a>
      </p>
    </div>
  </div>
}
