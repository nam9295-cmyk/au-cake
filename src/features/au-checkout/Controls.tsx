import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Language } from '../../lib/i18n'

export function Stepper({ label, value, onChange, language, min = 1, max }: {
  label: string, value: number, onChange: (n: number) => void, language: Language, min?: number, max?: number
}) {
  const ko = language === 'ko'
  return <div className="au-stepper" role="group" aria-label={label}>
    <button type="button" disabled={value <= min} aria-label={ko ? label + ' 줄이기' : 'Decrease ' + label}
      onClick={() => onChange(value - 1)}>−</button>
    <strong aria-live="polite">{value}</strong>
    <button type="button" disabled={max !== undefined && value >= max} aria-label={ko ? label + ' 늘리기' : 'Increase ' + label}
      onClick={() => onChange(value + 1)}>+</button>
  </div>
}

export function ActionBar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = ref.current!
    const scope = bar.closest<HTMLElement>('.app-shell') ?? bar.closest<HTMLElement>('.au-checkout')
    const resize = new ResizeObserver(() => {
      const height = bar.offsetHeight + 'px'
      if (bar.parentElement) bar.parentElement.style.height = height
      scope?.style.setProperty('--action-height', height)
    })
    resize.observe(bar)
    return () => {
      resize.disconnect()
      scope?.style.removeProperty('--action-height')
    }
  }, [])
  return <div className="au-action-space"><div ref={ref} className="au-action">
    <div>{children}</div>
  </div></div>
}
