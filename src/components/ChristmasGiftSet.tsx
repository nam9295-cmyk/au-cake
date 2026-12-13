import { CHRISTMAS_GIFT_SET_SINGLE, christmasGiftSetPricing } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { giftSetLabel, giftSetPhoto } from '../lib/christmas-gift-set'
import { ProductPhoto } from './ProductOptionControls'

type GiftProps = { id: string; ko: boolean }

export function GiftSetPhoto({ id, ko, option = false }: GiftProps & { option?: boolean }) {
  const src = giftSetPhoto(id)
  return <ProductPhoto option={option} src={src + '-480.webp'}
    srcSet={option ? undefined : `${src}-480.webp 480w, ${src}-960.webp 960w`}
    sizes={option ? undefined : '(max-width: 1099px) 100vw, 50vw'}
    label={(ko ? '크리스마스 선물세트 · ' : 'Christmas Gift Set · ') + giftSetLabel(id, ko)} />
}

export function GiftSetPrice({ id, ko, decimals = false }: GiftProps & { decimals?: boolean }) {
  const { cents, regular, saving } = christmasGiftSetPricing(id)
  return <span className="christmas-price">
    {saving > 0 && <del>AUD {regular / 100}</del>}
    <strong>AUD {(cents / 100).toFixed(decimals ? 2 : 0)}</strong>
    {saving > 0 && <small>{ko ? `AUD ${saving / 100} 할인` : `Save AUD ${saving / 100}`}</small>}
  </span>
}

export function GiftSetPromo({ ko }: { ko: boolean }) {
  const single = christmasGiftSetPricing(CHRISTMAS_GIFT_SET_SINGLE).saving / 100
  const bulk = christmasGiftSetPricing('christmas-gift-set-30').saving / 100
  return <p className="christmas-promo">{ko
    ? `1주일 출시 프로모션 (12/13–12/20) · 단품 AUD ${single} 할인 · 10개 단위 최대 AUD ${bulk} 할인`
    : `1-Week Launch Promo (13–20 Dec) · Save AUD ${single} on single sets, up to AUD ${bulk} on bulk orders`}</p>
}

export function GiftSetCouponNote({ ko, removeCode = false }: { ko: boolean; removeCode?: boolean }) {
  return <p id="christmas-gift-coupon-note" className="renewal-seasonal-note">
    {ko ? '크리스마스 선물세트는 모든 구성에 리뷰 쿠폰, 프로모션 코드, Family 할인이 적용되지 않습니다. 함께 담은 할인 대상 상품에만 적용됩니다.'
      : 'Review coupons, promo codes and Family discounts do not apply to any Christmas Gift Set. Only other eligible items in your bag can be discounted.'}
    {removeCode && <strong>{ko ? ' 코드를 지워주세요.' : ' Please remove the code to continue.'}</strong>}
  </p>
}
