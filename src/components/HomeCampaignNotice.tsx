import { useEffect, useRef, useState } from 'react'
import type { Language } from '../lib/i18n'
import { RENEWAL_OFFERS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { activeAuClosureWindow } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { smoreBouquetPacks } from '../lib/smore-bouquet-packs'
import { useChristmasGiftSetPromo } from '../lib/use-gift-promotions'
import { GiftSetPrice } from './ChristmasGiftSet'
import { giftSetLabel, giftSetPhoto } from '../lib/christmas-gift-set'

const ARTARMON_START_DAY = '2026-12-19'
const ARTARMON_END_DAY = '2026-12-31'

const campaigns = {
  artarmon: { session: 'au-artarmon-reopening-2027-seen-v1', day: 'au-artarmon-reopening-2027-hidden-day', id: 'artarmon-reopening-2027' },
  christmas: { session: 'au-christmas-gift-set-promo-seen-v1', day: 'au-christmas-gift-set-promo-hidden-day', id: 'christmas-gift-set-promo' },
  bouquet: { session: 'au-smore-bouquet-launch-seen-v1', day: 'au-smore-bouquet-launch-hidden-day', id: 'smore-bouquet-launch' },
}
type Campaign = keyof typeof campaigns
const seenDay: Partial<Record<Campaign, string>> = {}
const bouquetPrice = (id: string) => {
  const cents = RENEWAL_OFFERS[id].price!
  return 'AUD ' + (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
}
type NoticeProps = { language: Language; onVisibilityChange?: (visible: boolean) => void }
const cardSizes = '(max-width: 600px) calc(50vw - 32px), (max-width: 724px) calc(50vw - 41px), 321px'
const editorialSizes = '(max-width: 600px) calc(100vw - 52px), 315px'
const sydneyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const isArtarmonActive = (today: string) => today >= ARTARMON_START_DAY && today <= ARTARMON_END_DAY
function firstVisit(campaign: Campaign) {
  const { session, day } = campaigns[campaign]
  const today = sydneyDay()
  if (typeof window === 'undefined' || seenDay[campaign] === today) return false
  try { if (localStorage.getItem(day) === today) return false } catch { /* storage unavailable */ }
  try { return sessionStorage.getItem(session) !== today } catch { return true }
}

export function HomeCampaignNotice(props: NoticeProps) {
  const promo = useChristmasGiftSetPromo()
  const today = sydneyDay()
  const closed = Boolean(activeAuClosureWindow(today))
  const artarmon = isArtarmonActive(today)
  const queueKey = `${closed ? 'closed' : artarmon ? 'relocation' : 'open'}-${promo ? 'launch' : 'regular'}`
  return <CampaignQueue key={queueKey} {...props} promo={promo} artarmon={artarmon} closed={closed} />
}

function CampaignQueue({ language, onVisibilityChange, promo, artarmon, closed }: NoticeProps & { promo: boolean; artarmon: boolean; closed: boolean }) {
  const [queue, setQueue] = useState(() => {
    const order: Campaign[] = closed
      ? (artarmon ? ['artarmon'] : [])
      : [
          ...(artarmon ? (['artarmon'] as Campaign[]) : []),
          ...(promo ? (['christmas', 'bouquet'] as Campaign[]) : (['bouquet'] as Campaign[])),
        ]
    return order.filter(firstVisit)
  })
  const campaign = queue[0]
  const visible = Boolean(campaign)
  const notice = useRef<HTMLDialogElement>(null)
  useEffect(() => { onVisibilityChange?.(visible) }, [visible, onVisibilityChange])
  useEffect(() => {
    if (!visible) return
    const dialog = notice.current
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog?.showModal()
    return () => {
      dialog?.close()
      document.body.style.overflow = overflow
      if (document.activeElement === document.body) document.getElementById('au-home-title')?.focus({ preventScroll: true })
    }
  }, [visible])
  useEffect(() => {
    if (!campaign) return
    const today = sydneyDay()
    seenDay[campaign] = today
    try { sessionStorage.setItem(campaigns[campaign].session, today) } catch { /* tab-memory fallback */ }
    notice.current?.querySelector('button')?.focus({ preventScroll: true })
    if (notice.current) notice.current.scrollTop = 0
  }, [campaign])
  if (!visible) return null
  const { day, id } = campaigns[campaign]
  function close(forToday = false) {
    if (forToday) {
      try { localStorage.setItem(day, sydneyDay()) } catch { /* session dismissal still works */ }
    }
    setQueue(queue.slice(1))
  }
  const ko = language === 'ko'
  return <dialog ref={notice} className="home-campaign-notice" data-campaign={campaign}
    aria-labelledby={id + '-title'} aria-describedby={id + '-description'}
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
      {campaign === 'artarmon'
        ? <ArtarmonReopeningNotice ko={ko} />
        : campaign === 'christmas'
          ? <ChristmasOffer ko={ko} />
          : <BouquetOffer ko={ko} />}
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
          <dd>{ko ? '2027년 1월 1일부터 · 시드니 아타몬 (Artarmon, Sydney)' : 'From 1 January 2027 · Artarmon, Sydney'}</dd>
        </div>
      </dl>
      <p className="home-campaign-note">
        {ko ? '자세한 픽업 주소와 오시는 길은 확정되는 대로 안내드리겠습니다.' : 'Exact pickup address and directions will be shared once confirmed.'}
      </p>
    </div>
  </div>
}

function ChristmasOffer({ ko }: { ko: boolean }) {
  return <>
    <h2 id="christmas-gift-set-promo-title">{ko ? '1주일 특가: 크리스마스 선물세트' : '1-Week Promo: Christmas Gift Set'}</h2>
    <p id="christmas-gift-set-promo-description">{ko ? '아몬드 삼각박스(60g) 1개 + 크리스마스 갸또 컵케이크 2개 · 12/20까지 특가' : 'Almond Triangle Box (60g) + 2 Christmas Gâteau Cupcakes · Promo ends 20 Dec (Sydney)'}</p>
    <div className="home-campaign-grid">
      {[1, 10].map(count => {
        const offer = `christmas-gift-set-${count}`
        const photo = giftSetPhoto(offer)
        const label = giftSetLabel(offer, ko)
        return <article key={offer} className="home-campaign-card">
          <img className="home-campaign-photo" src={photo + '-960.webp'} srcSet={`${photo}-480.webp 480w, ${photo}-960.webp 960w`} sizes={cardSizes} width="960" height="960" alt={ko ? '크리스마스 선물세트 · ' + label : 'Christmas Gift Set · ' + label} />
          <h3>{label}</h3>
          <GiftSetPrice id={offer} ko={ko} />
          <a className="home-campaign-order" href={`/cakes/christmas-gift-set?offer=${offer}`}>{ko ? label + ' 보기' : 'Shop ' + label}</a>
        </article>
      })}
    </div>
    <div className="home-campaign-footer">
      <p>{ko ? '20·30세트 가능 · 시드니 픽업' : '20/30 sets available · Pickup in Sydney'}</p>
    </div>
  </>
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
