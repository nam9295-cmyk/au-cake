import { amount, type OrderView } from './model'
import { BagLine, type BagActions } from './BagLine'
import { ActionBar } from './Controls'
import { productLabel } from './products'

type Props = OrderView & {
  actions: BagActions
  needsReview: boolean
  estimated?: boolean
  menuHref?: string
  extraRow?: React.ReactNode
  review?: React.ReactNode
  action?: { label: string, run: () => void }
  error?: string
}

export function BagView({ language, quote, totalCents, extraRow, estimated, feePending, review, menuHref = "/cakes", actions, needsReview, action, error }: Props) {
  const ko = language === 'ko'
  return (
    <section className="au-bag">
      {quote ? <>
        <ul>
          {quote.lines.map(line => <BagLine key={line.selection.lineId} language={language} line={line}
            linked={quote.lines.some(child => child.selection.parentLineId === line.selection.lineId)} actions={actions} />)}
        </ul>
        {estimated && (quote.individualPackagingPieces > 0 || quote.discountCents > 0) && <>
          <div className="au-between"><span>{ko ? '상품 소계' : 'Subtotal'}</span>{amount(quote.subtotalCents)}</div>
          {!!quote.individualPackagingPieces && <div className="au-between"><span>{ko ? '포장비' : 'Packaging'}</span>{amount(quote.individualPackagingFeeCents)}</div>}
          {!!quote.discountCents && <div className="au-between"><span>{ko ? '할인' : 'Discount'}</span>−{amount(quote.discountCents)}</div>}
        </>}
        {extraRow}
        <div className="au-between au-total" aria-live="polite">
          <strong>{estimated ? (ko ? '예상 금액' : 'Estimated total') : feePending ? (ko ? '상품 소계' : 'Subtotal') : (ko ? '합계' : 'Total')}</strong>
          <strong>{amount(totalCents)}</strong>
        </div>
      </> : <p>{ko ? '주문 가능한 상품이 없습니다.' : 'No items ready to order.'}</p>}
      {needsReview && <div className="au-notice">
        <h2>{ko ? '확인이 필요한 상품' : 'Needs your attention'}</h2>
        {review ?? <>
        <strong>{productLabel('pave-cake', language)}</strong>
        <p>{ko ? '밀크 초콜릿이 단종되어 합계에서 제외했습니다. 다시 선택하거나 삭제해 주세요.'
          : 'Milk chocolate is discontinued. This cake is excluded from the total. Choose again or remove it to continue.'}</p>
        <button onClick={() => actions.onEdit('changed')}>{ko ? '다시 선택' : 'Choose again'}</button>
        <button onClick={() => actions.onRemove('changed')}>{ko ? '삭제' : 'Remove'}</button>
        </>}
      </div>}
      <a href={menuHref}>{ko ? '메뉴 보기' : 'Browse menu'}</a>
      {error && <p role="alert">{error}</p>}
      {!needsReview && action && <ActionBar><button className="au-primary" onClick={action.run}>{action.label}</button></ActionBar>}
    </section>
  )
}
