import { auPickupLocation, ARTARMON_FROM } from '../../lib/au-pickup-location'
import { useState } from 'react'
import { FulfilmentBar } from '../../features/au-checkout/FulfilmentBar'
import type { Language } from '../../lib/i18n'
import { checkDelivery, pendingDelivery, switchMode } from '../../features/au-checkout/availability'
import {
  amount, type DeliveryDemoPolicy, type DeliveryDemoState, type Fulfilment,
  type OrderAvailability, type PickupOptions,
} from '../../features/au-checkout/model'
import { SlotPicker } from '../../features/au-checkout/SlotPicker'

type Props = {
  language: Language
  availability: OrderAvailability
  value: Fulfilment
  onChange: (value: Fulfilment) => void
  onRetry: () => void
  deliveryDemo: DeliveryDemoPolicy
  compact?: boolean
  editing: boolean
  setEditing: (open: boolean) => void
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
    modes={<Modes language={language} value={draft} onChange={setDraft} />}
    alternative={delivery && deliveryDemo ? {
      title: language === 'ko' ? '배송 정보' : 'Delivery details',
      fields: <DeliveryFields language={language} policy={deliveryDemo} delivery={delivery}
        onEdit={next => setDraft({ mode: 'delivery', delivery: next, pickup: value.pickup })}
        onPickup={() => setDraft(switchMode(draft, 'pickup'))} />,
      ready: delivery.status === 'eligible' && !!delivery.address.trim() && !!delivery.window,
      apply: () => commit(draft),
    } : undefined}
    onCancel={() => setEditing(false)} onApply={pickup => commit({ mode: 'pickup', pickup })} />
}

export function PreviewFulfilment(props: Props) {
  const { language, availability, value, onChange, deliveryDemo, compact } = props
  const ko = language === 'ko'
  const delivery = value.mode === 'delivery' ? value.delivery : null
  return <FulfilmentBar {...props} location={auPickupLocation(value.pickup?.date ?? ARTARMON_FROM)}
    modes={<Modes value={value} language={language} onChange={onChange} />}
    editor={compact && availability.kind === 'open' ? <EditFulfilment {...props} availability={availability} /> : undefined}
    alternative={delivery ? {
      label: ko ? '배송' : 'Delivery',
      area: [delivery.suburb, delivery.postcode].filter(Boolean).join(' '),
      detail: delivery.status === 'eligible' ? [delivery.window, amount(delivery.feeCents)].filter(Boolean).join(' · ')
        : (ko ? '배송비 미정' : 'Delivery fee pending'),
      fields: <DeliveryFields language={language} policy={deliveryDemo} delivery={delivery}
        onEdit={delivery => onChange({ ...value, mode: 'delivery', delivery })} onPickup={() => onChange(switchMode(value, 'pickup'))} />,
    } : undefined} />
}
