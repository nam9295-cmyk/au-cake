import type { Language } from '../lib/i18n'

export function BookingPromoField({ value, onChange, language, disabled }: {
  value: string; onChange: (code: string) => void; language: Language; disabled: boolean
}) {
  const ko = language === 'ko'
  return <div className="custom-cake-field">
    <label>{ko ? '프로모션 코드 (선택)' : 'Promo code (optional)'}
      <input name="promoCode" value={value} onChange={event => onChange(event.target.value)}
        maxLength={80} autoComplete="off" spellCheck={false} disabled={disabled} />
    </label>
    {value.trim() && <p role="status">{ko ? '할인 적용 여부는 요청을 보내면 확인됩니다.' : 'We’ll check this code when you submit your request.'}</p>}
  </div>
}
