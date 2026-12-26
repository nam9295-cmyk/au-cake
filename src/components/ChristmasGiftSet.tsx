import { Gift } from 'lucide-react'
import type { Language } from '../lib/i18n'

export function ChristmasGiftSetNotice({ language, preview = false }: { language: Language; preview?: boolean }) {
  const ko = language === 'ko'
  const prefix = preview ? '#' : ''
  return <section className="renewal-gift-ended" aria-labelledby="gift-ended-title">
    <Gift size={36} strokeWidth={1.4} aria-hidden="true" />
    <h1 id="gift-ended-title">{ko ? '크리스마스 선물세트' : 'Christmas Gift Set'}</h1>
    <p>{ko ? '이번 시즌 판매가 종료되었습니다. 기존 예약은 그대로 유지됩니다.'
      : 'Orders have closed for the season. Existing reservations are unchanged.'}</p>
    <nav aria-label={ko ? '현재 메뉴' : 'Current menu'}>
      <a href={prefix + '/keepsakes'}>{ko ? '선물과 소품 보기' : 'Browse gifts & extras'}</a>
      <a href={prefix + '/cakes'}>{ko ? '케이크 보기' : 'Browse cakes'}</a>
    </nav>
  </section>
}
