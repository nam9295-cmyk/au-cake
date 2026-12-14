import { useEffect, useState } from 'react'
import { RENEWAL_CARDS, type RenewalCard } from '../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { RENEWAL_OFFERS, type RenewalSelection } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { KEEPSAKE_INFORMATION } from '../../appwrite-functions/reservation-api/src/au-renewal-seo.js'
import { useCart } from '../CartProvider'
import { useAuLanguage } from '../lib/au-language'
import { keepsakeSrcSet } from '../lib/renewal-photos'
import { formatAudCents } from '../lib/utils'

export function KeepsakeCouponNote({ removeCode = false }: { removeCode?: boolean }) {
  const { t } = useAuLanguage()
  return <p id="keepsake-coupon-note" className="renewal-seasonal-note">
    {t('Review coupons, promo codes and Family discounts apply only to eligible items in your bag. Keepsakes are excluded.',
      '굿즈 · 소품은 리뷰 쿠폰, 프로모션 코드, Family 할인에서 제외됩니다. 함께 담은 할인 대상 상품에만 적용됩니다.')}
    {removeCode && <strong>{t(' Please remove the code to continue.', ' 코드를 지워주세요.')}</strong>}
  </p>
}

function KeyringFilm() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(preference.matches)
    preference?.addEventListener?.('change', change)
    return () => preference?.removeEventListener?.('change', change)
  }, [])
  const { t } = useAuLanguage()
  return <video key={String(reduced)} width="720" height="720" muted playsInline loop={!reduced}
    autoPlay={!reduced} controls preload="metadata" aria-label={t('Hogirl keyring in motion', '호걸이 키링 영상')}
    poster="/products/keepsakes/hogirl-keyring/video-poster-480.webp"
    src="/products/keepsakes/hogirl-keyring/loop.mp4" />
}

export function KeepsakeStory({ card }: { card: RenewalCard }) {
  const { language, t } = useAuLanguage()
  const info = KEEPSAKE_INFORMATION[card.id]![language]
  const keyring = card.id === 'hogirl-keyring'
  const photos = keyring ? [
    ['bag', t('Hogirl clipped to a leather bag', '가죽 가방에 단 호걸이 키링')],
    ['studio-pack', t('The Hanok greeting card and keyring in their sleeve', '한옥 일러스트 카드와 키링 포장')],
  ] : [
    ['gift-use', t('Cookies and wrapped chocolate in the pouch', '쿠키와 초콜릿을 담은 선물 포장 예시')],
    ['daily-use', t('Cotton pouch for everyday essentials', '일상 소품을 담은 광목 파우치')],
    ['studio-pack', t('The cotton pouch in its sleeve', '광목 파우치 기본 포장')],
  ]
  return <section className="keepsake-story">
    <h2>{keyring ? t('House of Good Fortune', '행운의 집') : t('A pouch to use again', '선물한 뒤에도 오래 쓰는 파우치')}</h2>
    <p>{info.story}</p>
    <div className={keyring ? 'keepsake-gallery' : 'keepsake-gallery keepsake-pouch'}>
      {photos.map(([name, alt]) => {
        const image = `/products/keepsakes/${card.id}/${name}-960.webp`
        return <img key={name} src={image} srcSet={keepsakeSrcSet(image)} sizes="(max-width: 760px) 100vw, 400px"
          width="960" height={keyring || name === 'studio-pack' ? 960 : 640} alt={alt} loading="lazy" />
      })}
      {keyring && <KeyringFilm />}
    </div>
    <p>{info.care}</p>
  </section>
}

function KeepsakeCard({ card }: { card: RenewalCard }) {
  const { language, t } = useAuLanguage()
  const cart = useCart()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<readonly RenewalSelection[] | null>()
  const offerId = card.offers[0]
  async function add() {
    setSaving(true)
    setSaved(undefined)
    try {
      setSaved(await cart.addRenewal([{ offerId, lineId: crypto.randomUUID(), quantity: 1 }]))
    } catch {
      setSaved(null)
    } finally {
      setSaving(false)
    }
  }
  return <article className="keepsake-card">
    <img src={card.image.replace('-960.webp', '-480.webp')} alt="" width="480" height="480" loading="lazy" />
    <div>
      <h3><a href={card.href}>{card[language]}</a></h3>
      <span>{formatAudCents(RENEWAL_OFFERS[offerId].price!)}</span>
      <button type="button" disabled={saving} onClick={add}>
        {saving ? t('Saving…', '저장 중…') : t('+ Add to bag', '+ 담기')}
      </button>
      <div role="status">
        {saved === null && t('Could not save. Please try again.', '저장하지 못했습니다. 다시 시도해 주세요.')}
        {saved && saved === cart.renewalLines && <a href="/cart">{t('Added · View bag', '담았습니다 · 장바구니 보기')} ↗</a>}
      </div>
    </div>
  </article>
}

export function KeepsakeStrip() {
  const { t } = useAuLanguage()
  return <section className="keepsake-strip" aria-labelledby="keepsake-heading">
    <h2 id="keepsake-heading">{t('Complete your gift · Keepsakes', '선물에 더하는 작은 소품 · Keepsakes')}</h2>
    <p>{t('Add a lucky charm or reusable cotton gift pouch to your pickup.', '케이크·초콜릿 픽업 시 행운 키링이나 광목 파우치를 함께 담아보세요.')}</p>
    <div className="keepsake-pair">{RENEWAL_CARDS.keepsakes.map(card => <KeepsakeCard key={card.id} card={card} />)}</div>
  </section>
}
