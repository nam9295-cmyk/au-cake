import { auPickupLocation } from '../../lib/au-pickup-location'
import { useRef, type ReactNode } from 'react'
import { renewalPickupCopy } from '../../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import type { Language } from '../../lib/i18n'
import {
  dateLabel, timeLabel, type Fulfilment,
  type OrderAvailability, type PickupChoice, type SlotReason,
} from './model'
import { SlotPicker } from './SlotPicker'

type Props = {
  language: Language
  availability: OrderAvailability
  value: Fulfilment
  onChange: (value: Fulfilment) => void
  onRetry: () => void
  modes?: ReactNode
  editor?: ReactNode
  alternative?: { label: string, area: string, detail: string, fields: ReactNode }
  location?: ReturnType<typeof auPickupLocation>
  compact?: boolean
  editing: boolean
  setEditing: (open: boolean) => void
}

const warnings: Record<SlotReason, Record<Language, string>> = {
  'lead-time-24h': { en: 'This item needs 24 hours’ notice.', ko: '이 상품은 최소 24시간 전에 주문해야 합니다.' },
  'cut-off': { en: 'The cut-off for morning pickup has passed.', ko: '오전 픽업 주문이 마감되었습니다.' },
  'preorder': { en: 'Preorders aren’t open for this item.', ko: '이 상품은 아직 예약할 수 없습니다.' },
  'season-ended': { en: 'This seasonal item has ended.', ko: '시즌 판매가 끝난 상품입니다.' },
  'unavailable': { en: 'This pickup time is no longer available.', ko: '선택한 시간에 픽업할 수 없습니다.' },
}

export function FulfilmentBar(props: Props) {
  const { language, availability, value, onChange, onRetry, alternative, editing, setEditing } = props
  const ko = language === 'ko'
  const trigger = useRef<HTMLButtonElement>(null)
  const copy = renewalPickupCopy(language)
  const describe = (choice: PickupChoice) => dateLabel(choice.date, language) + ' · ' + timeLabel(choice.time, language)

  function dismiss() {
    setEditing(false)
    // Safari doesn't always focus the button on pointer activation.
    requestAnimationFrame(() => trigger.current?.focus())
  }

  if (availability.kind === 'closed') return <p className="au-notice" role="status">{availability.notice[language]}</p>
  if (availability.kind === 'failed') {
    return (
      <div className="au-notice" role="alert">
        <p>{ko ? '수령 가능 시간을 확인할 수 없습니다. 입력한 내용은 유지됩니다.'
          : 'Couldn’t check availability. Your bag and details are still here.'}</p>
        <button type="button" onClick={onRetry}>{ko ? '다시 시도' : 'Retry'}</button>
      </div>
    )
  }
  if (availability.kind !== 'open') return <p role="status">{ko ? '확인 중…' : 'Checking availability…'}</p>

  const { slot, dates } = availability
  const pickup = slot.kind === 'invalid' ? slot.previous : value.pickup
  const location = props.location ?? auPickupLocation(pickup?.date)
  const picker = editing && (props.editor ?? <SlotPicker language={language} availability={availability}
    onCancel={dismiss} onApply={choice => { onChange({ mode: 'pickup', pickup: choice }); dismiss() }} />)
  if (props.compact) {
    const label = alternative?.label ?? (ko ? '픽업' : 'Pickup')
    const detail = alternative ? alternative.detail : pickup && describe(pickup)
    return (
      <section className="au-compact" aria-label={ko ? '수령 방법' : 'Fulfilment'}>
        <div aria-live="polite">
          <strong>{[label, alternative?.area ?? location.area].filter(Boolean).join(' · ')}</strong>
          {!alternative && <small className="au-address">{location.address}</small>}
          {detail && <span>{detail}</span>}
          {!alternative && slot.kind === 'invalid' && <p className="au-slot-warning" role="alert">
            {warnings[slot.reason][language]} {slot.alternatives[0] && (ko ? '가능한 시간 · ' : 'Next available · ') + describe(slot.alternatives[0])}
          </p>}
        </div>
        {!dates.length ? <p>{ko ? '현재 이 구성으로는 픽업할 수 없습니다.' : 'No pickup times for this selection.'}</p> :
        <button type="button" ref={trigger} className="au-text" aria-haspopup="dialog" onClick={() => setEditing(true)}>
          {!alternative && !pickup ? (ko ? '픽업 시간 확인' : 'Check pickup times') : (ko ? '변경' : 'Change')}
        </button>}
        {dates.length > 0 && picker}
      </section>
    )
  }
  return (
    <section className="au-fulfilment" aria-label={ko ? '수령 방법' : 'Fulfilment'}>
      {props.modes}
      {alternative?.fields ?? <>
        <details className="au-location">
          <summary>
            <span><strong>{location.area}</strong>
              <small className="au-address">{location.address}</small>
              <small>{ko ? '무료 픽업 · 시드니 시간' : 'Free pickup · Sydney time'}</small>
            </span>
            <span>{ko ? '상세 안내' : 'Details'}</span>
          </summary>
          <a href={location.mapUrl} target="_blank" rel="noopener noreferrer">
            {ko ? '지도 보기' : 'Open in Google Maps'} ↗
          </a>
          <p>{copy.hours}</p>
          <strong>{ko ? '직접 기사를 보내시나요?' : 'Sending your own driver?'}</strong>
          <p>{copy.driver}</p>
        </details>
        <div className="au-selection">
          <div aria-live="polite">
            {pickup && <strong>{describe(pickup)}</strong>}
            {slot.kind === 'provisional' && <p>{ko ? '일반 상품 기준 예상 시간' : 'Estimated for general items'}</p>}
            {slot.kind === 'invalid' && <p className="au-slot-warning" role="alert">
              {warnings[slot.reason][language]} {slot.alternatives[0] && (ko ? '가능한 시간 · ' : 'Next available · ') + describe(slot.alternatives[0])}
            </p>}
            {!dates.length && <p>{ko ? '가능한 시간이 없습니다. 상품을 변경해 보세요.' : 'No times available. Try changing your items.'}</p>}
          </div>
          {dates.length > 0 && <button type="button" className="au-primary" aria-haspopup="dialog"
            ref={trigger} onClick={() => setEditing(true)}>
            {pickup ? (ko ? '시간 변경' : 'Change time') : (ko ? '픽업 시간 확인' : 'Check pickup times')}
          </button>}
        </div>
        {dates.length > 0 && picker}
      </>}
    </section>
  )
}
