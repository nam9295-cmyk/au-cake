import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Language } from '../../lib/i18n'
import { dateLabel, timeLabel, type PickupChoice, type PickupOptions } from './model'

type Props = {
  language: Language
  availability: PickupOptions
  modes?: ReactNode
  delivery?: { fields: ReactNode, ready: boolean, apply: () => void }
  onCancel: () => void
  onApply: (choice: PickupChoice) => void
}

export function SlotPicker({ language, availability, modes, delivery, onCancel, onApply }: Props) {
  const ko = language === 'ko'
  const { dates, slot, estimated, timesFor } = availability
  const current = slot.kind === 'valid' ? slot.selection : slot.kind === 'provisional' ? slot.preference : slot.kind === 'invalid' ? slot.alternatives[0] : undefined
  const [date, setDate] = useState(current?.date ?? dates[0])
  const [time, setTime] = useState(current?.time ?? '')
  const [more, setMore] = useState(dates.indexOf(date) >= 3)
  const dialog = useRef<HTMLDialogElement>(null)
  const times = date ? timesFor(date) : []

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  return (
    <dialog className="au-picker" ref={dialog} aria-labelledby="pickup-title"
      onCancel={event => { event.preventDefault(); onCancel() }}>
      <header>
        <h2 id="pickup-title">{delivery ? (ko ? '배송 정보' : 'Delivery details') : (ko ? '픽업 시간' : 'Pickup time')}</h2>
        <button type="button" onClick={onCancel} aria-label={ko ? '닫기' : 'Close'}>×</button>
      </header>
      <div className="au-picker-body">
        {modes}
        {delivery ? delivery.fields : !date ? <p>{ko ? '가능한 시간이 없습니다.' : 'No pickup times available.'}</p> : <>
        <p>{ko ? '시드니 시간 기준' : 'Sydney time'}</p>
        {estimated && <p>{ko
          ? '일반 상품 기준 예상 시간입니다. 상품을 담으면 다시 확인합니다.'
          : 'Estimated for general items. We’ll recheck when you add to your bag.'}</p>}
        <h3 id="pickup-date">{ko ? '날짜 선택' : 'Choose a date'}</h3>
        <div className="au-dates" role="group" aria-labelledby="pickup-date">
          {(more ? dates : dates.slice(0, 3)).map(day => (
            <button type="button" key={day} aria-pressed={date === day} onClick={() => {
              if (date !== day) {
                setDate(day)
                setTime('')
              }
            }}>{dateLabel(day, language)}</button>
          ))}
        </div>
        {dates.length > 3 && (
          <button type="button" className="au-more" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? (ko ? '날짜 접기' : 'Fewer dates') : (ko ? '다른 날짜 보기' : 'More dates')}
          </button>
        )}
        <h3 id="pickup-times">{ko ? '가능한 시간' : 'Available times'} · {dateLabel(date, language)}</h3>
        <div className="au-times" role="group" aria-labelledby="pickup-times">
          {times.map(value => (
            <button type="button" key={value} aria-pressed={time === value}
              onClick={() => setTime(value)}>{timeLabel(value, language)}</button>
          ))}
        </div>
        </>}
      </div>
      <footer>
        <p aria-live="polite">{!delivery && time && dateLabel(date, language) + ' · ' + timeLabel(time, language)}</p>
        <button type="button" onClick={onCancel}>{ko ? '취소' : 'Cancel'}</button>
        <button type="button" className="au-primary" disabled={delivery ? !delivery.ready : !times.includes(time)}
          onClick={delivery ? delivery.apply : () => onApply({ date, time })}>{ko ? '적용' : 'Apply'}</button>
      </footer>
    </dialog>
  )
}
