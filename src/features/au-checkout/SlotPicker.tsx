import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { getBookingCalendarMonthDays, getClassCalendarMonthLabel, shiftClassCalendarMonth } from '../../lib/class-utils'
import type { Language } from '../../lib/i18n'
import { dateLabel, timeLabel, type PickupChoice, type PickupOptions } from './model'

type Props = {
  language: Language
  availability: PickupOptions
  modes?: ReactNode
  alternative?: { title: string, fields: ReactNode, ready: boolean, apply: () => void }
  onCancel: () => void
  onApply: (choice: PickupChoice) => void
}

const weekdays = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  ko: ['일', '월', '화', '수', '목', '금', '토'],
}

type CalendarProps = Pick<Props, 'language' | 'availability'> & {
  month: string
  onMonthChange: (month: string) => void
  value: PickupChoice
  onChange: (choice: PickupChoice) => void
  times: string[]
}

export function PickupCalendar({ language, availability, month, onMonthChange, value, onChange, times }: CalendarProps) {
  const ko = language === 'ko'
  const { minDate, hasSlots } = availability
  const days = getBookingCalendarMonthDays(month, minDate, false, { isDateDisabled: date => !hasSlots(date) })
  const previous = shiftClassCalendarMonth(month, -1)
  return <>
    <div className="renewal-pickup-date au-calendar" role="group" aria-label={ko ? '픽업 날짜' : 'Pickup date'}>
      <div className="weekend-calendar-header">
        <button type="button" className="weekend-calendar-nav" aria-label={ko ? '이전 달' : 'Previous month'}
          disabled={previous < minDate.slice(0, 7)} onClick={() => onMonthChange(previous)}>‹</button>
        <strong aria-live="polite">{getClassCalendarMonthLabel(month, ko ? 'ko-KR' : 'en-AU')}</strong>
        <button type="button" className="weekend-calendar-nav" aria-label={ko ? '다음 달' : 'Next month'}
          onClick={() => onMonthChange(shiftClassCalendarMonth(month, 1))}>›</button>
      </div>
      <div className="weekend-calendar-weekdays" aria-hidden="true">
        {weekdays[language].map(day => <span key={day}>{day}</span>)}
      </div>
      <div className="weekend-calendar-grid">
        {days.map(({ isoDate, dayNumber, inCurrentMonth, disabled }, index) => inCurrentMonth &&
          <button key={isoDate} type="button" className="weekend-calendar-day au-calendar-day"
            style={dayNumber === 1 ? { gridColumnStart: index + 1 } : undefined}
            disabled={disabled} aria-label={isoDate + (disabled ? (ko ? ', 예약 불가' : ', unavailable') : '')}
            aria-pressed={isoDate === value.date} onClick={() => {
              if (isoDate !== value.date) onChange({ date: isoDate, time: '' })
            }}>{dayNumber}</button>)}
      </div>
      <p className="weekend-calendar-note">{ko
        ? '선택할 수 없는 날짜는 회색으로 표시됩니다. 픽업 시간은 시드니 기준입니다.'
        : 'Unavailable dates are shown in grey. Pickup times are in Sydney time.'}</p>
    </div>
    <h3 id="pickup-times" aria-live="polite">{ko ? '가능한 시간' : 'Available times'}
      {times.length > 0 && ' · ' + dateLabel(value.date, language)}</h3>
    {times.length ? <div className="au-times" role="group" aria-labelledby="pickup-times">
      {times.map(time => <button type="button" key={time} aria-pressed={time === value.time}
        onClick={event => {
          onChange({ date: value.date, time })
          event.currentTarget.scrollIntoView({ block: 'nearest' })
        }}>{timeLabel(time, language)}</button>)}
    </div> : <p>{ko ? '픽업 날짜를 선택해 주세요.' : 'Choose a pickup date to see times.'}</p>}
  </>
}

export function SlotPicker({ language, availability, modes, alternative, onCancel, onApply }: Props) {
  const ko = language === 'ko'
  const { dates, slot, estimated, timesFor } = availability
  const current = slot.kind === 'valid' ? slot.selection : slot.kind === 'provisional' ? slot.preference : slot.kind === 'invalid' ? slot.alternatives[0] : undefined
  const [draft, setDraft] = useState(current ?? { date: dates[0] ?? '', time: '' })
  const [month, setMonth] = useState((draft.date || availability.minDate).slice(0, 7))
  const dialog = useRef<HTMLDialogElement>(null)
  // Browsing another month never applies or silently substitutes a hidden selection.
  const times = !alternative && draft.date.slice(0, 7) === month ? timesFor(draft.date) : []
  const ready = times.includes(draft.time)

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  return (
    <dialog className="au-picker" ref={dialog} aria-labelledby="pickup-title"
      onCancel={event => { event.preventDefault(); onCancel() }}>
      <header>
        <h2 id="pickup-title">{alternative ? alternative.title : (ko ? '픽업 시간' : 'Pickup time')}</h2>
        <button type="button" onClick={onCancel} aria-label={ko ? '닫기' : 'Close'}>×</button>
      </header>
      <div className="au-picker-body">
        {modes}
        {alternative ? alternative.fields : !draft.date ? <p>{ko ? '가능한 시간이 없습니다.' : 'No pickup times available.'}</p> : <>
          {estimated && <p>{ko
            ? '일반 상품 기준 예상 시간입니다. 상품을 담으면 다시 확인합니다.'
            : 'Estimated for general items. We’ll recheck when you add to your bag.'}</p>}
          <PickupCalendar language={language} availability={availability} month={month} onMonthChange={setMonth}
            value={draft} onChange={setDraft} times={times} />
        </>}
      </div>
      <footer>
        <p aria-live="polite">{ready && dateLabel(draft.date, language) + ' · ' + timeLabel(draft.time, language)}</p>
        <button type="button" onClick={onCancel}>{ko ? '취소' : 'Cancel'}</button>
        <button type="button" className="au-primary" disabled={alternative ? !alternative.ready : !ready}
          onClick={alternative ? alternative.apply : () => onApply(draft)}>{ko ? '적용' : 'Apply'}</button>
      </footer>
    </dialog>
  )
}
