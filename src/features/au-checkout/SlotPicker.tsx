import { useRef, useState, type ReactNode } from 'react'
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
}

export function PickupCalendar({ language, availability, month, onMonthChange, value, onChange }: CalendarProps) {
  const ko = language === 'ko'
  const { minDate, hasSlots } = availability
  const days = getBookingCalendarMonthDays(month, minDate, false, { isDateDisabled: date => !hasSlots(date) })
  const previous = shiftClassCalendarMonth(month, -1)
  return (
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
  )
}

function openPicker(dialog: HTMLDialogElement | null) {
  if (!dialog) return
  dialog.showModal()
  return () => dialog.close()
}

export function SlotPicker({ language, availability, modes, alternative, onCancel, onApply }: Props) {
  const ko = language === 'ko'
  const { dates, slot, estimated, timesFor } = availability
  const current = slot.kind === 'valid' ? slot.selection : slot.kind === 'provisional' ? slot.preference : slot.kind === 'invalid' ? slot.alternatives[0] : undefined
  const [draft, setDraft] = useState(current ?? { date: dates[0] ?? '', time: '' })
  const [month, setMonth] = useState((draft.date || availability.minDate).slice(0, 7))
  const [step, setStep] = useState<'date' | 'time'>('date')
  const body = useRef<HTMLDivElement>(null)
  const dateStep = useRef<HTMLButtonElement>(null)
  const timeStep = useRef<HTMLButtonElement>(null)

  // Browsing another month never applies or silently substitutes a hidden selection.
  const times = !alternative && draft.date.slice(0, 7) === month ? timesFor(draft.date) : []
  const hasDate = times.length > 0
  const showingTimes = step === 'time' && hasDate
  const ready = times.includes(draft.time)
  const date = hasDate ? dateLabel(draft.date, language) : ''
  const status = showingTimes
    ? ready ? date + ' · ' + timeLabel(draft.time, language) : (ko ? '픽업 시간을 선택해 주세요' : 'Select a pickup time')
    : date || (ko ? '날짜를 선택해 주세요' : 'Select a date')

  function goToStep(next: 'date' | 'time') {
    setStep(next)
    if (body.current) body.current.scrollTop = 0
    const target = next === 'date' ? dateStep : timeStep
    target.current?.focus({ preventScroll: true })
  }

  return (
    <dialog className="au-picker" ref={openPicker} aria-labelledby="pickup-title"
      onCancel={event => { event.preventDefault(); onCancel() }}>
      <header>
        <h2 id="pickup-title">{alternative ? alternative.title : (ko ? '픽업 날짜 및 시간' : 'Pickup date & time')}</h2>
        <button type="button" onClick={onCancel} aria-label={ko ? '닫기' : 'Close'}>×</button>
      </header>
      <div className="au-picker-body" ref={body}>
        {modes}
        {alternative ? alternative.fields : !draft.date ? <p>{ko ? '가능한 시간이 없습니다.' : 'No pickup times available.'}</p> : <>
          <div className="au-picker-steps" role="group" aria-label={ko ? '픽업 선택 단계' : 'Pickup selection steps'}>
            <button type="button" ref={dateStep} aria-current={!showingTimes ? 'step' : undefined} onClick={() => goToStep('date')}>
              <small>STEP 01{showingTimes && <span aria-hidden="true"> ✓</span>}</small>
              {ko ? '날짜 선택' : 'Date'}
            </button>
            <button type="button" ref={timeStep} aria-current={showingTimes ? 'step' : undefined}
              disabled={!hasDate} onClick={() => goToStep('time')}>
              <small>STEP 02</small>
              {ko ? '시간 선택' : 'Time'}
            </button>
          </div>
          {showingTimes ? <>
            <div className="au-picker-date">
              <strong>{date}</strong>
              <button type="button" className="au-text" onClick={() => goToStep('date')}>{ko ? '날짜 변경' : 'Change date'}</button>
            </div>
            <div className="au-picker-times-heading">
              <h3 id="pickup-times" aria-live="polite">{ko ? '가능한 시간' : 'Available times'}</h3>
              <small>{ko ? '시드니 시간 기준' : 'Sydney time'}</small>
            </div>
            <div className="au-times" role="group" aria-labelledby="pickup-times">
              {times.map(time => <button type="button" key={time} aria-pressed={time === draft.time}
                onClick={() => setDraft({ date: draft.date, time })}>{timeLabel(time, language)}</button>)}
            </div>
          </> : <>
            {estimated && <p className="au-picker-estimate">{ko
              ? '일반 상품 기준 예상 시간입니다. 상품을 담으면 다시 확인합니다.'
              : 'Estimated for general items. We’ll recheck when you add to your bag.'}</p>}
            <PickupCalendar language={language} availability={availability} month={month} onMonthChange={setMonth}
              value={draft} onChange={setDraft} />
          </>}
        </>}
      </div>
      <footer>
        <p aria-live="polite">{!alternative && status}</p>
        {showingTimes ? <>
          <button type="button" onClick={() => goToStep('date')}>{ko ? '이전' : 'Back'}</button>
          <button type="button" className="au-primary" disabled={!ready} onClick={() => onApply(draft)}>{ko ? '적용' : 'Apply'}</button>
        </> : <>
          <button type="button" onClick={onCancel}>{ko ? '취소' : 'Cancel'}</button>
          {alternative
            ? <button type="button" className="au-primary" disabled={!alternative.ready} onClick={alternative.apply}>{ko ? '적용' : 'Apply'}</button>
            : <button type="button" className="au-primary" disabled={!hasDate} onClick={() => goToStep('time')}>{ko ? '다음' : 'Next'}</button>}
        </>}
      </footer>
    </dialog>
  )
}
