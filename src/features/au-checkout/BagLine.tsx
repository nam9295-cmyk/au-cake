import { useState } from 'react'
import { MOCHI_DISPLAY_FLAVOURS, type RenewalLine, type RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { Language } from '../../lib/i18n'
import { amount } from './model'
import { options, photo, productLabel } from './products'
import { Stepper } from './Controls'

export type BagActions = {
  onQuantity: (item: RenewalSelection) => void
  onRemove: (id: string) => void
  onEdit: (id: string) => void
  editHref?: (id: string) => string | null
  details?: (line: RenewalLine) => React.ReactNode
}

export function BagLine({ language, line, linked, actions }: {
  language: Language, line: RenewalLine, linked: boolean, actions: BagActions
}) {
  const [confirm, setConfirm] = useState(false)
  const { selection: item } = line
  const name = productLabel(line.productId, language)
  const ko = language === 'ko'
  const counts = item.mode === 'singles' ? item.flavourCounts : undefined
  const flavours = counts ? MOCHI_DISPLAY_FLAVOURS.filter(f => counts[f.id]) : []
  function flavourStepper(f: typeof MOCHI_DISPLAY_FLAVOURS[number]) {
    if (!counts) return null
    return <Stepper label={f[language]} value={counts[f.id]} language={language}
      onChange={n => actions.onQuantity({ ...item, flavourCounts: { ...counts, [f.id]: n } })} />
  }
  const href = actions.editHref?.(item.parentLineId ?? item.lineId)
  const edit = () => actions.onEdit(item.parentLineId ?? item.lineId)
  const remove = () => actions.onRemove(item.lineId)
  return <li className={'au-line' + (item.parentLineId ? ' au-linked' : '')}>
    <img alt="" src={photo(item)} />
    <div>
      <div className="au-between"><strong>{name}</strong><strong>{amount(line.totalPriceCents)}</strong></div>
      {actions.details ? <small>{actions.details(line)}</small> : item.mode !== 'singles' && <small>{options(line, language)}</small>}
      {item.mode === 'singles' && item.individualPackaging && <small>{ko ? '개별 포장' : 'Individually wrapped'}</small>}
      {flavours.length === 1 && <small>{flavours[0][language]}</small>}
      {flavours.length > 1 && flavours.map(f => <div key={f.id} className="au-between au-flavour">
        <span>{f[language]}</span>
        {flavourStepper(f)}
      </div>)}
      <div className="au-tools">
        {flavours.length === 1 && flavourStepper(flavours[0])}
        {!counts && <Stepper label={name} value={line.quantity} language={language}
          onChange={quantity => actions.onQuantity({ ...item, quantity })} />}
        {href ? <a className="au-text" href={href}>{ko ? '수정' : 'Edit'}</a> :
          (!actions.editHref || item.offerId === 'mochi') && <button className="au-text" onClick={edit}>{ko ? '수정' : 'Edit'}</button>}
        <button className="au-text" onClick={() => linked ? setConfirm(true) : remove()}>{ko ? '삭제' : 'Remove'}</button>
      </div>
      {confirm && <div className="au-confirm" role="alert">
        <p>{ko ? '연결된 추가 상품도 함께 삭제됩니다.' : 'This will also remove the linked extras.'}</p>
        <button onClick={() => setConfirm(false)}>{ko ? '취소' : 'Cancel'}</button>
        <button onClick={remove}>{ko ? '모두 삭제' : 'Remove with extras'}</button>
      </div>}
    </div>
  </li>
}
