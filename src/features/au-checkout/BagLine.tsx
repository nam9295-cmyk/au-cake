import { useState } from 'react'
import { MOCHI_DISPLAY_FLAVOURS, renewalProductName, type RenewalLine, type RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { Language } from '../../lib/i18n'
import { amount } from './model'
import { options, photo } from './products'
import { Stepper } from './Controls'

export type BagActions = {
  onQuantity: (item: RenewalSelection) => void
  onRemove: (id: string) => void
  onEdit: (id: string) => void
}

export function BagLine({ language, line, linked, actions }: {
  language: Language, line: RenewalLine, linked: boolean, actions: BagActions
}) {
  const [confirm, setConfirm] = useState(false)
  const { selection: item } = line
  const name = renewalProductName(line, language)
  const ko = language === 'ko'
  const edit = () => actions.onEdit(item.parentLineId ?? item.lineId)
  const remove = () => actions.onRemove(item.lineId)
  return <li className={'au-line' + (item.parentLineId ? ' au-linked' : '')}>
    <img alt="" src={photo(item)} />
    <div>
      <div className="au-between"><strong>{name}</strong><strong>{amount(line.totalPriceCents)}</strong></div>
      {item.mode !== 'singles' && <small>{options(line, language)}</small>}
      {item.mode === 'singles' && item.individualPackaging && <small>{ko ? '개별 포장' : 'Individually wrapped'}</small>}
      {item.mode === 'singles' && MOCHI_DISPLAY_FLAVOURS.map(f => {
        const counts = item.flavourCounts
        if (!counts?.[f.id]) return null
        return <div key={f.id} className="au-between au-flavour">
          <span>{f[language]}</span>
          <Stepper label={f[language]} value={counts[f.id]} language={language}
            onChange={n => actions.onQuantity({ ...item, flavourCounts: { ...counts, [f.id]: n } })} />
        </div>
      })}
      <div className="au-tools">
        {item.mode !== 'singles' && <Stepper label={name} value={line.quantity} language={language}
          onChange={quantity => actions.onQuantity({ ...item, quantity })} />}
        <button className="au-text" onClick={edit}>{ko ? '수정' : 'Edit'}</button>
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
