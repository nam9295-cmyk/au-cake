import { ALMOND_GIFT_BOX_SALE_CENTS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { useAuLanguage } from '../lib/au-language'

export function AlmondGiftCouponNotice({ id, removeCode = false }: { id?: string; removeCode?: boolean }) {
  const { t } = useAuLanguage()
  const price = `$${ALMOND_GIFT_BOX_SALE_CENTS / 100}`
  return <p id={id}>
    {t(`Discount codes don’t apply to the ${price} almond gift box.`, `${price} 아몬드 선물 박스에는 쿠폰이 적용되지 않습니다.`)}{' '}
    {removeCode
      ? t('Remove the code to order just the gift box.', '선물 박스만 주문하려면 입력한 쿠폰 코드를 지워주세요.')
      : t('You can still use a code on other eligible items.', '다른 상품은 쿠폰 사용 조건에 맞으면 할인받을 수 있습니다.')}
  </p>
}
