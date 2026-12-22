import { useRef, useState } from 'react'
import { renewalPickupCopy } from '../../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import type { Language } from '../../lib/i18n'
import { checkDelivery, pendingDelivery, switchMode } from './availability'
import {
  amount, dateLabel, timeLabel, type DeliveryDemoPolicy, type DeliveryDemoState, type Fulfilment,
  type OrderAvailability, type PickupOptions, type PickupChoice, type SlotReason,
} from './model'
import { SlotPicker } from './SlotPicker'

type Props = {
  language: Language
  availability: OrderAvailability
  value: Fulfilment
  onChange: (value: Fulfilment) => void
  onRetry: () => void
  deliveryDemo?: DeliveryDemoPolicy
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

function DeliveryFields({ language, delivery, policy, onEdit, onPickup }: {
  language: Language
  delivery: DeliveryDemoState
  policy: DeliveryDemoPolicy
  onEdit: (value: DeliveryDemoState) => void
  onPickup: () => void
}) {
  const ko = language === 'ko'
  const { suburb, postcode, feeCents } = delivery
  return (
    <div className="au-delivery">
      <label>{ko ? '지역' : 'Suburb'}
        <input autoComplete="off" value={suburb} onChange={event => onEdit(pendingDelivery({ suburb: event.target.value, postcode }))} />
      </label>
      <label>{ko ? '우편번호' : 'Postcode'}
        <input autoComplete="off" inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={postcode}
          onChange={event => onEdit(pendingDelivery({ suburb, postcode: event.target.value }))} />
      </label>
      {delivery.status !== 'eligible' && <button type="button" disabled={!suburb.trim() || !/^[0-9]{4}$/.test(postcode)}
        onClick={() => onEdit(checkDelivery(delivery, policy))}>{ko ? '지역 확인' : 'Check area'}</button>}
      <p role="status">
        {feeCents === null ? (ko ? '배송비 미정' : 'Delivery fee pending') :
          feeCents === 0 ? (ko ? '무료 배송' : 'Free delivery') :
            (ko ? '예시 배송비 · ' : 'Sample delivery fee · ') + amount(feeCents)}
      </p>
      {delivery.status === 'ineligible' && (
        <div role="alert">
          <p>{ko ? '이 지역은 배송이 불가능합니다.' : 'Delivery is unavailable in this area.'}</p>
          <button type="button" onClick={onPickup}>{ko ? '픽업으로 전환' : 'Switch to pickup'}</button>
        </div>
      )}
      {delivery.status === 'eligible' && <>
        <label>{ko ? '배송 주소 (가상 주소만 입력)' : 'Address (fictional only)'}
          <input autoComplete="off" value={delivery.address} onChange={event => onEdit({ ...delivery, address: event.target.value })} />
        </label>
        <label>{ko ? '배송 시간대 (시드니 시간)' : 'Delivery window (Sydney time)'}
          <select value={delivery.window} onChange={event => onEdit({ ...delivery, window: event.target.value })}>
            <option value="">{ko ? '시간대 선택' : 'Choose a window'}</option>
            {delivery.windows.map(window => <option key={window}>{window}</option>)}
          </select>
        </label>
      </>}
    </div>
  )
}

function Modes({ value, language, onChange }: Pick<Props, 'value' | 'language' | 'onChange'>) {
  const ko = language === 'ko'
  return (
        <div className="au-modes" role="radiogroup" aria-label={ko ? '수령 방법' : 'Order method'}>
          <label><input type="radio" name="fulfilment" checked={value.mode === 'pickup'} onChange={() => onChange(switchMode(value, 'pickup'))} />
            {ko ? '픽업' : 'Pickup'}</label>
          <label><input type="radio" name="fulfilment" checked={value.mode === 'delivery'}
            onChange={() => onChange(switchMode(value, 'delivery'))} />
            {ko ? '배송' : 'Delivery'}</label>
        </div>
  )
}

function EditFulfilment({ value, language, availability, onChange, deliveryDemo, setEditing }: Props & { availability: PickupOptions }) {
  const [draft, setDraft] = useState(value)
  function commit(next: Fulfilment) {
    onChange(next)
    setEditing(false)
  }
  const delivery = draft.mode === 'delivery' ? draft.delivery : null
  return <SlotPicker language={language} availability={availability}
    modes={deliveryDemo && <Modes language={language} value={draft} onChange={setDraft} />}
    delivery={delivery && deliveryDemo ? {
      fields: <DeliveryFields language={language} policy={deliveryDemo} delivery={delivery}
        onEdit={next => setDraft({ mode: 'delivery', delivery: next, pickup: value.pickup })}
        onPickup={() => setDraft(switchMode(draft, 'pickup'))} />,
      ready: delivery.status === 'eligible' && !!delivery.address.trim() && !!delivery.window,
      apply: () => commit(draft),
    } : undefined}
    onCancel={() => setEditing(false)} onApply={pickup => commit({ mode: 'pickup', pickup })} />
}

export function FulfilmentBar(props: Props) {
  const { language, availability, value, onChange, onRetry, deliveryDemo, editing, setEditing } = props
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
  const pickupMode = () => onChange(switchMode(value, 'pickup'))
  if (props.compact) {
    const delivery = value.mode === 'delivery' ? value.delivery : null
    const label = delivery ? (ko ? '배송' : 'Delivery') : (ko ? '픽업' : 'Pickup')
    const area = delivery ? [delivery.suburb, delivery.postcode].filter(Boolean).join(' ') : 'Artarmon, NSW'
    const detail = delivery
      ? delivery.status === 'eligible' ? [delivery.window, amount(delivery.feeCents)].filter(Boolean).join(' · ')
        : (ko ? '배송비 미정' : 'Delivery fee pending')
      : pickup && describe(pickup)
    return (
      <section className="au-compact" aria-label={ko ? '수령 방법' : 'Fulfilment'}>
        <div aria-live="polite">
          <strong>{[label, area].filter(Boolean).join(' · ')}</strong>
          {detail && <span>{detail}</span>}
          {!delivery && slot.kind === 'invalid' && <p className="au-slot-warning" role="alert">
            {warnings[slot.reason][language]} {slot.alternatives[0] && (ko ? '가능한 시간 · ' : 'Next available · ') + describe(slot.alternatives[0])}
          </p>}
        </div>
        <button type="button" className="au-text" aria-haspopup="dialog" onClick={() => setEditing(true)}>
          {!delivery && !pickup ? (ko ? '픽업 시간 확인' : 'Check pickup times') : (ko ? '변경' : 'Change')}
        </button>
        {editing && <EditFulfilment {...props} availability={availability} />}
      </section>
    )
  }
  return (
    <section className="au-fulfilment" aria-label={ko ? '수령 방법' : 'Fulfilment'}>
      {deliveryDemo && <Modes value={value} language={language} onChange={onChange} />}
      {value.mode === 'delivery' && deliveryDemo ? (
        <DeliveryFields language={language} policy={deliveryDemo} delivery={value.delivery}
          onEdit={delivery => onChange({ ...value, delivery })} onPickup={pickupMode} />
      ) : <>
        <details className="au-location">
          <summary>
            <span><strong>Artarmon, NSW</strong>
              <small>{ko ? '무료 픽업 · 시드니 시간' : 'Free pickup · Sydney time'}</small>
            </span>
            <span>{ko ? '상세 안내' : 'Details'}</span>
          </summary>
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
        {editing && dates.length > 0 && <SlotPicker language={language} availability={availability}
          onCancel={dismiss} onApply={choice => { onChange({ mode: 'pickup', pickup: choice }); dismiss() }} />}
      </>}
    </section>
  )
}
