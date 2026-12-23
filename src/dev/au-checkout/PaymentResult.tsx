import { useState } from 'react'
import { amount } from '../../features/au-checkout/model'
import type { Language } from '../../lib/i18n'
import type { PaymentState } from './payment'

export function PaymentResult({ language, state, totalCents, onChange, pickupAddress }: {
  pickupAddress?: string
  language: Language, state: Exclude<PaymentState, 'form'>, totalCents: number, onChange: (state: PaymentState) => void
}) {
  const ko = language === 'ko'
  const [copy, setCopy] = useState<'idle' | 'copied' | 'manual'>('idle')
  const reference = 'VG-DEMO-001'
  const titles = {
    handoff: ko ? 'Stripe 결제 시뮬레이션' : 'Simulated Stripe checkout',
    checking: ko ? '결제 확인 중…' : 'Checking payment…',
    cancelled: ko ? '결제가 취소되었습니다' : 'Payment cancelled',
    expired: ko ? '결제 시간이 만료되었습니다' : 'Payment expired',
    paid: ko ? '결제 완료' : 'Payment received',
    transfer: ko ? '송금 요청 접수' : 'Transfer request received',
  }
  return <section className="au-result" aria-live="polite">
    <h2>{titles[state]}</h2>
    <strong>{ko ? '합계' : 'Total'} · {amount(totalCents)}</strong>
    {state === 'handoff' && <>
      <p>{ko ? '시연용 화면입니다. 실제 결제는 진행되지 않습니다.' : 'Preview only. No card details or money will be taken.'}</p>
      <button className="au-primary" onClick={() => onChange('paid')}>{ko ? '결제 완료 시연' : 'Simulate payment'}</button>
      <button onClick={() => onChange('checking')}>{ko ? '연결 중단 시연' : 'Simulate interruption'}</button>
      <button onClick={() => onChange('cancelled')}>{ko ? '취소' : 'Cancel'}</button>
    </>}
    {state === 'checking' && <>
      <p>{ko ? '다시 결제하지 말고 상태를 확인해 주세요.' : 'Please check the status before making another payment.'}</p>
      <button className="au-primary" onClick={() => onChange('paid')}>{ko ? '다시 확인' : 'Check status again'}</button>
    </>}
    {(state === 'expired' || state === 'cancelled') && <>
      <p>{ko ? '입력한 정보와 장바구니가 유지됩니다.' : 'Your details and bag are still here.'}</p>
      <button className="au-primary" onClick={() => onChange('form')}>{ko ? '주문서로 돌아가기' : 'Return to checkout'}</button>
    </>}
    {pickupAddress && (state === 'paid' || state === 'transfer') && <p>{pickupAddress}</p>}
    {state === 'paid' && <p>{ko ? '매장 예약 확정 대기 중' : 'Awaiting store confirmation'}</p>}
    {state === 'transfer' && <>
      <p>{ko ? '입금 확인 전 · 예약 미확정' : 'Awaiting payment · Booking unconfirmed'}</p>
      <p>{ko ? '가상 예시입니다. 송금하지 마세요.' : 'Fictional instructions only. Do not send money.'}</p>
      <p>PayID · transfer@example.invalid<br />{ko ? '송금 메모' : 'Transfer reference'} · {reference}</p>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(reference); setCopy('copied') }
        catch { setCopy('manual') }
      }}>{ko ? '참조 번호 복사' : 'Copy reference'}</button>
      {copy === 'copied' && <p>{ko ? '복사 완료' : 'Reference copied'}</p>}
      {copy === 'manual' && <p>{ko ? '위 번호를 직접 복사해 주세요.' : 'Select and copy the reference above.'}</p>}
    </>}
    {(state === 'paid' || state === 'transfer') && <a href="#/cakes">{ko ? '메뉴 보기' : 'Browse menu'}</a>}
  </section>
}
