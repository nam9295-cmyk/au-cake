import { AuPickupNotice } from './components/AuPickupNotice'
import { renewalServiceSlots } from '../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { useState } from 'react'
import { Clipboard } from 'lucide-react'
import { OrderDetailRows } from './components/ProductDetailRows'
import { ReviewInviteButton } from './ReviewInviteButton'
import { BookingConfirmationEmailButton } from './BookingConfirmationEmailButton'
import { reconcileCardOrder } from './lib/renewal-client'
import { cardPaymentSummary, canSetCardBooking, buildAdminReservationUpdate, isAdminPickupAllowed, isAppointment } from './lib/admin-reservation-edit'
import { formatAdminOrderQuantity } from './lib/order-lines'
import {
  CAKE_SIZE_OPTIONS,
  CACAO_OPTIONS,
  CHOCOLATE_TYPE_OPTIONS,
  CUPCAKE_PACK_SIZE,
  CUPCAKE_FINISH_OPTIONS,
  MAX_RESERVATION_QUANTITY,
  PAYMENT_STATUSES,
  POUND_ADDON_OPTIONS,
  PRODUCTS,
  RESERVATION_STATUSES,
  getFreshLemonCupcakePackSize,
  getProductById,
  isCupcakeProduct,
  isFreshLemonCupcakeProduct,
  usesReservationChocolateType,
} from './lib/constants'
import { isActiveCakeOrderProductId } from '../appwrite-functions/reservation-api/src/active-cake-products.js'
import { marketConfig } from './lib/market'
import { getOptionalReservationPricingAudit } from './lib/review-coupon-client'
import { updateReservation } from './lib/repository'
import type {
  CacaoPercent,
  CakeSize,
  ChocolateType,
  CupcakeFinish,
  PoundAddon,
  ProductId,
  Reservation,
  StoreSettings,
} from './lib/types'
import { buildSmsMessage, formatCurrency, timeOptionsForDate } from './lib/utils'

export function ReservationDrawer({
  reservation,
  onClose,
  onSave,
  onReconciled,
  onCopy,
  settings,
}: {
  reservation: Reservation
  onClose: () => void
  onReconciled?: () => Promise<void>
  onSave: (...args: Parameters<typeof updateReservation>) => Promise<void>
  onCopy: (reservation: Reservation) => Promise<void>
  settings: StoreSettings
}) {
  const [productId, setProductId] = useState<ProductId>(reservation.productId)
  const [cakeSize, setCakeSize] = useState<CakeSize>(reservation.cakeSize)
  const [chocolateType, setChocolateType] = useState<ChocolateType>(reservation.chocolateType)
  const [poundAddon, setPoundAddon] = useState<PoundAddon>(reservation.poundAddon)
  const [cupcakeFinish, setCupcakeFinish] = useState<CupcakeFinish>(reservation.cupcakeFinish || 'basic')
  const [chocolateIcingCount, setChocolateIcingCount] = useState(reservation.chocolateIcingCount || 0)
  const [vanillaCreamCount, setVanillaCreamCount] = useState(reservation.vanillaCreamCount || 0)
  const [partyDecorationCount, setPartyDecorationCount] = useState(reservation.partyDecorationCount || 0)
  const [quantity, setQuantity] = useState(reservation.quantity)
  const [pickupDate, setPickupDate] = useState(reservation.pickupDate)
  const [pickupTime, setPickupTime] = useState(reservation.pickupTime)
  const [manualTime, setManualTime] = useState(false)
  const [approved, setApproved] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [cacaoPercent, setCacaoPercent] = useState<CacaoPercent>(reservation.cacaoPercent)
  const [status, setStatus] = useState(reservation.status)
  const [paymentStatus, setPaymentStatus] = useState(reservation.paymentStatus)
  const [memo, setMemo] = useState(reservation.adminMemo)
  const card = reservation.checkoutMethod === 'stripe'
  const [checking, setChecking] = useState(false)
  const [creation, setCreation] = useState('')
  const [sessionId, setSessionId] = useState('')
  async function reconcile(releaseUnstarted = false) {
    if (checking) return
    setChecking(true)
    setSaveError('')
    try {
      const result = await reconcileCardOrder(reservation.id, releaseUnstarted ? { releaseUnstarted } :
        creation === 'unknown' && sessionId.trim() ? { sessionId: sessionId.trim() } : {})
      setCreation(result.creation)
      setSessionId('')
      await onReconciled?.()
    } catch {
      setSaveError('결제 내역을 대조할 수 없습니다. 주문과 결제 기록을 다시 확인해 주세요.')
    } finally { setChecking(false) }
  }
  const isManualOrder = Boolean(reservation.manualOrder)
  const hasOneTimeCoupon = Boolean(reservation.reviewCouponId)
  const isVersionedOrder = Array.isArray(reservation.orderLines)
  const isLegacyCupcake = reservation.productId === 'cupcake-dozen' && reservation.cupcakeFinish === undefined
  const reservationPricingAudit = getOptionalReservationPricingAudit(reservation)
  const bulkDiscountLines = reservationPricingAudit
    ? (reservation.orderLines || []).filter(line => line.productId === 'smore-stick' && line.discountCents > 0)
    : []
  const bulkDiscountCents = bulkDiscountLines.reduce((total, line) => total + line.discountCents, 0)
  const promoDiscountCents = (reservationPricingAudit?.discountCents || 0) - bulkDiscountCents
  const promoDiscountLabel = reservation.promotionKind === 'review-reward'
    ? '리뷰'
    : reservation.promotionKind === 'manual-coupon' ? '쿠폰' : '프로모션'

  const edits = card ? { ...(status !== reservation.status && canSetCardBooking(reservation, status) && { status }), adminMemo: memo }
    : isVersionedOrder ? { status, paymentStatus, adminMemo: memo } : {
    productId,
    cakeSize,
    chocolateType,
    poundAddon,
    cupcakeFinish,
    chocolateIcingCount,
    vanillaCreamCount,
    partyDecorationCount,
    quantity,
    cacaoPercent,
    status,
    paymentStatus,
    adminMemo: memo,
  }
  // Keep the price preview available while selecting a new appointment.
  const draftUpdate = buildAdminReservationUpdate(reservation, edits)
  const draftReservation: Reservation = { ...reservation, ...draftUpdate, pickupDate, pickupTime }
  const selectedProduct = getProductById(draftReservation.productId)
  const isAu = marketConfig.market === 'AU'
  const timeOptions = isAu ? renewalServiceSlots(pickupDate) : timeOptionsForDate(pickupDate, settings)
  const originalTime = !isAu ? pickupTime : pickupDate === reservation.pickupDate ? reservation.pickupTime : ''
  const needsApproval = manualTime && !isAdminPickupAllowed(reservation, draftReservation)
  const approval = needsApproval && approved ? { id: reservation.id, pickupDate, pickupTime } : undefined
  const canSave = card ? !checking && canSetCardBooking(reservation, status) : !isAu || (Boolean(pickupDate && pickupTime) && isAdminPickupAllowed(reservation, draftReservation, approval))

  function changeDate(date: string) {
    setPickupDate(date)
    setManualTime(false)
    setApproved(false)
    setSaveError('')
    if (!isAdminPickupAllowed(reservation, { pickupDate: date, pickupTime })) setPickupTime('')
  }

  function changeTime(time: string) {
    setPickupTime(time)
    setApproved(false)
    setSaveError('')
  }

  async function saveAll() {
    if (!canSave) return
    setSaveError('')
    try {
      const update = buildAdminReservationUpdate(reservation, card ? edits : { ...edits, pickupDate, pickupTime }, approval)
      await onSave(reservation.id, update, approval)
      setManualTime(false)
      setApproved(false)
    } catch (error) {
      setSaveError(error instanceof Error && error.message === 'PICKUP_TIME_UNAVAILABLE'
        ? '픽업 날짜와 시간을 다시 확인해 주세요.'
        : '예약을 저장하지 못했습니다. 새로고침 후 다시 시도해 주세요.')
    }
  }

  return (
    <div className="drawer-backdrop">
      <aside className="drawer">
        <div className="drawer-header">
          <h2>{reservation.reservationNumber}</h2>
          <button type="button" onClick={onClose}>
            닫기
          </button>
        </div>
        <dl className="detail-list">
          <div>
            <dt>예약자명</dt>
            <dd>{reservation.customerName}</dd>
          </div>
          <div>
            <dt>연락처</dt>
            <dd>{reservation.customerPhone}</dd>
          </div>
          <div>
            <dt>이메일</dt>
            <dd>{reservation.customerEmail || '-'}</dd>
          </div>
          <div>
            <dt>요청사항</dt>
            <dd>{reservation.requestNote || '-'}</dd>
          </div>
          {reservationPricingAudit && reservationPricingAudit.discountCents > 0 && (
            <div>
              <dt>할인 감사 정보</dt>
              <dd>
                {bulkDiscountLines.length > 0 ? (
                  <>
                    소계 {formatCurrency(reservationPricingAudit.subtotalCents / 100)}
                    {bulkDiscountLines.map((line, index) => (
                      <span key={index}>
                        <br />S’more {line.quantity}개 · {line.discountPercent}% 수량 할인 ·
                        {' '}- {formatCurrency(line.discountCents / 100)}
                      </span>
                    ))}
                    {promoDiscountCents > 0 && (
                      <span>
                        <br />{promoDiscountLabel} {reservationPricingAudit.discountPercent}% 할인 ·
                        {' '}- {formatCurrency(promoDiscountCents / 100)}
                      </span>
                    )}
                    <br />총 할인 · - {formatCurrency(reservationPricingAudit.discountCents / 100)}
                  </>
                ) : (
                  <>
                    소계 {formatCurrency(reservationPricingAudit.subtotalCents / 100)} ·
                    {' '}{reservationPricingAudit.discountPercent}% 할인 ·
                    {' '}- {formatCurrency(reservationPricingAudit.discountCents / 100)}
                  </>
                )}
                {reservationPricingAudit.appliedPromoCodeLast4
                  ? ` · 코드 끝 4자리 ${reservationPricingAudit.appliedPromoCodeLast4}`
                  : ''}
                {reservation.reviewCouponId
                  ? ` · 일회용 쿠폰 ID ${reservation.reviewCouponId}`
                  : ''}
              </dd>
            </div>
          )}
        </dl>

        {isVersionedOrder && (
          <section className="admin-order-summary" aria-label="서버 산출 주문 구성">
            <h3>주문 구성 · {formatAdminOrderQuantity(reservation)}</h3>
            <dl className="detail-list order-detail-list">
              <OrderDetailRows reservation={reservation} language="en" />
            </dl>
          </section>
        )}

        <section className="admin-edit-card" aria-label="예약 수정">
          <h3>예약 내용 수정</h3>
          {card && <>
            <p><strong>{cardPaymentSummary(reservation)}</strong></p>
            <p className="notice-line">예약 취소로 자동 환불되지 않습니다. 환불은 Stripe 대시보드에서 처리하세요.</p>
            {creation === 'unknown' && <label>발급 결과 불명 · 확인한 Checkout 세션 ID
              <input value={sessionId} autoComplete="off" onChange={event => setSessionId(event.target.value)} />
            </label>}
            <div className="button-row">
              <button className="secondary-button" type="button" disabled={checking} onClick={() => void reconcile()}>
                {checking ? '대조 중…' : '결제 내역 대조'}
              </button>
              {creation === 'unstarted' && <button className="secondary-button" type="button" disabled={checking}
                onClick={() => void reconcile(true)}>세션 미발급 예약 취소 및 점유 해제</button>}
            </div>
          </>}
          {!card && (hasOneTimeCoupon || isVersionedOrder) && (
            <p className="notice-line" role="status">
              {isManualOrder ? '관리자 수동 예약 · 고정 총액. 픽업·상태·입금·메모만 변경하세요. 자동 메시지와 리뷰 보상은 사용하지 않습니다.' : isVersionedOrder
                ? '서버 산출 주문은 제품·옵션·수량을 수정할 수 없습니다. 픽업·상태·입금·메모만 변경하세요.'
                : '일회용 쿠폰 예약은 서버 재가격 계산 기능이 준비될 때까지 제품·옵션·수량·카카오·금액을 수정할 수 없습니다.'}
            </p>
          )}
          <div className="admin-edit-grid">
            {!card && !isManualOrder && <fieldset disabled={hasOneTimeCoupon || isVersionedOrder} className="admin-repricing-fields">
            <label>
              제품
              <select value={productId} onChange={(event) => setProductId(event.target.value as ProductId)}>
                {Object.values(PRODUCTS).filter((product) => (
                  marketConfig.market !== 'AU' || isActiveCakeOrderProductId(product.id) || product.id === reservation.productId
                )).map((product) => (
                  <option value={product.id} key={product.id}>{product.name}</option>
                ))}
              </select>
            </label>
            {selectedProduct.usesSizeOptions && (
              <label>
                사이즈
                <select value={cakeSize} onChange={(event) => setCakeSize(event.target.value as CakeSize)}>
                  {CAKE_SIZE_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
            {selectedProduct.usesPoundAddonOptions && (
              <label>
                옵션
                <select value={poundAddon} onChange={(event) => setPoundAddon(event.target.value as PoundAddon)}>
                  {POUND_ADDON_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
            {usesReservationChocolateType(draftReservation.productId, draftUpdate.poundAddon) && (
              <label>
                초콜릿
                <select value={chocolateType} onChange={(event) => setChocolateType(event.target.value as ChocolateType)}>
                  {CHOCOLATE_TYPE_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
            {selectedProduct.usesCacaoOptions && (
              <label>
                카카오
                <select value={cacaoPercent} onChange={(event) => setCacaoPercent(event.target.value as CacaoPercent)}>
                  {CACAO_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
            {isFreshLemonCupcakeProduct(draftReservation.productId) && (
              <label>
                다크 커버춰 초콜릿 개수
                <input
                  type="number"
                  min="0"
                  max={getFreshLemonCupcakePackSize(draftReservation.productId) || 0}
                  value={draftUpdate.chocolateIcingCount}
                  onChange={(event) => setChocolateIcingCount(Number(event.target.value || 0))}
                />
              </label>
            )}
            {isCupcakeProduct(draftReservation.productId) && !isLegacyCupcake && (
              <label>
                컵케이크 마감
                <select value={cupcakeFinish} onChange={(event) => setCupcakeFinish(event.target.value as CupcakeFinish)}>
                  {CUPCAKE_FINISH_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
            {draftReservation.productId === 'cupcake-dozen' && isLegacyCupcake && (
              <>
                <label>
                  바닐라 크림 개수 (+AUD 0.50)
                  <input type="number" min="0" max={CUPCAKE_PACK_SIZE - (draftUpdate.partyDecorationCount || 0)} value={draftUpdate.vanillaCreamCount || 0} onChange={(event) => setVanillaCreamCount(Number(event.target.value || 0))} />
                </label>
                <label>
                  파티용 데코 개수 (+AUD 1.00)
                  <input type="number" min="0" max={CUPCAKE_PACK_SIZE - (draftUpdate.vanillaCreamCount || 0)} value={draftUpdate.partyDecorationCount || 0} onChange={(event) => setPartyDecorationCount(Number(event.target.value || 0))} />
                </label>
              </>
            )}
            {!isFreshLemonCupcakeProduct(draftReservation.productId) && (
              <label>
                수량
                <input type="number" min="1" max={MAX_RESERVATION_QUANTITY} value={quantity} onChange={(event) => setQuantity(Number(event.target.value || 1))} />
              </label>
            )}
            </fieldset>}
            <label>
              픽업 날짜
              {isAu && <AuPickupNotice language="ko" pickupDate={pickupDate} driver />}
              <input type="date" disabled={card} value={pickupDate} onChange={(event) => changeDate(event.target.value)} />
            </label>
            <label>
              픽업 시간
              <select disabled={card} value={manualTime ? 'exception' : pickupTime} onChange={(event) => {
                const exception = event.target.value === 'exception'
                setManualTime(exception)
                changeTime(exception ? '' : event.target.value)
              }}>
                {isAu && <option value="" disabled>{timeOptions.length ? '시간 선택' : '일반 픽업 불가'}</option>}
                {originalTime && !timeOptions.includes(originalTime) && (
                  <option value={originalTime}>{originalTime}{isAu ? ' (기존 승인 시각)' : ''}</option>
                )}
                {timeOptions.map((time) => <option value={time} key={time}>{time}</option>)}
                {isAu && isManualOrder && pickupDate && <option value="exception">예외 시각 직접 입력</option>}
              </select>
            </label>
            {manualTime && (
              <label>
                예외 픽업 시각
                <input type="time" value={pickupTime} onChange={(event) => changeTime(event.target.value)} />
              </label>
            )}
            {needsApproval && isAppointment(pickupDate, pickupTime) && (
              <label className="admin-pickup-approval">
                <input type="checkbox" checked={approved} onChange={(event) => setApproved(event.target.checked)} />
                {pickupDate} {pickupTime} 예외 픽업 승인
              </label>
            )}
            <label>
              예약상태
              <select value={status} onChange={(event) => setStatus(event.target.value as Reservation['status'])}>
                {RESERVATION_STATUSES.map((option) => <option disabled={!canSetCardBooking(reservation, option)} value={option} key={option}>{option}</option>)}
              </select>
            </label>
            {!card && <label>
              입금상태
              <select value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value as Reservation['paymentStatus'])}>
                {PAYMENT_STATUSES.map((option) => <option value={option} key={option}>{option}</option>)}
              </select>
            </label>}
          </div>
          {isAu && !pickupTime && <p role="status" className="notice-line">픽업 가능한 날짜와 시간을 선택해 주세요.</p>}
          {saveError && <p role="alert" className="notice-line">{saveError}</p>}
          <div className="admin-edit-price-row">
            <span>{card ? '주문 금액' : '수정 후 금액'}</span>
            <strong>{formatCurrency(draftReservation.totalPrice)}</strong>
          </div>
        </section>

        <label>
          관리자 메모
          <textarea value={memo} onChange={(event) => setMemo(event.target.value)} />
        </label>

        {!isManualOrder && <ReviewInviteButton key={`cake-review-invite-${reservation.id}`} sourceType="cake" sourceReservationId={reservation.id} status={reservation.status} />}
        {!isManualOrder && <BookingConfirmationEmailButton
          key={`cake-confirmation-${reservation.id}`}
          sourceType="cake"
          reservationId={reservation.id}
          status={reservation.status}
          paymentStatus={reservation.paymentStatus}
          checkoutMethod={reservation.checkoutMethod}
          checkoutState={reservation.checkoutState}
          recipientEmail={reservation.customerEmail}
        />}
        <div className="button-row">
          {!card && !isManualOrder && <button className="secondary-button" type="button" disabled={!canSave} onClick={() => onCopy(draftReservation)}>
            <Clipboard size={16} /> 확정 문자 복사
          </button>}
          <button className="primary-button" type="button" disabled={!canSave} onClick={saveAll}>
            예약 수정 저장
          </button>
        </div>
        {!card && !isManualOrder && canSave && <div className="sms-preview">
          <pre>{buildSmsMessage(draftReservation, settings)}</pre>
        </div>}
      </aside>
    </div>
  )
}
