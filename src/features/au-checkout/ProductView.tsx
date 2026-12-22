import { useState } from 'react'
import type { RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import {
  RENEWAL_OFFERS, MOCHI_DISPLAY_FLAVOURS, priceRenewalOrder, renewalFinishName, renewalSizeName,
  type RenewalSelection,
} from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { Language } from '../../lib/i18n'
import { mochiPhotos, renewalPhoto } from '../../lib/renewal-photos'
import { paveGallery, paveImageSource } from '../../lib/au-pave-presentation'
import { ActionBar, Stepper } from './Controls'
import { defaultItem, extraImages, productLabel } from './products'
import { amount } from './model'

type Props = {
  card: RenewalCard
  language: Language
  editing?: RenewalSelection
  linked: RenewalSelection[]
  now: Date
  totalCents: number
  error?: string
  onSave: (items: RenewalSelection[]) => boolean
}

function Gallery({ card, selection, language }: { card: RenewalCard, selection: RenewalSelection, language: Language }) {
  const [index, setIndex] = useState(0)
  const photos = card.id === 'pave' ? [
    ...(selection.finish === 'fresh-strawberries' ? [paveImageSource('strawberry').src]
      : selection.size === '4in' ? [paveImageSource('mini').src] : []),
    ...paveGallery.map(key => paveImageSource(key).src),
  ] : [card.image]
  return <div className="au-gallery">
    <img src={photos[index]} alt={card[language]} />
    {photos.length > 1 && <div>
      {photos.map((src, i) => <button key={src} type="button" aria-pressed={i === index}
        aria-label={(language === 'ko' ? '사진 ' : 'Photo ') + (i + 1)} onClick={() => setIndex(i)}>
        <img alt="" src={src.replace('-960.webp','-480.webp')} />
      </button>)}
    </div>}
  </div>
}

export function ProductView({ card, language, now, editing, linked, totalCents, error, onSave }: Props) {
  const [item, setItem] = useState(() => editing ?? defaultItem(card.offers[0], 'selection'))
  const [extras, setExtras] = useState(linked)
  const [saved, setSaved] = useState(false)
  const ko = language === 'ko'
  const { offerId, lineId, flavourCounts } = item
  const offer = RENEWAL_OFFERS[offerId]
  const gift = item.mode === 'gift-four'
  const pieces = Object.values(flavourCounts ?? {}).reduce((sum, n) => sum + n, 0)
  const valid = !flavourCounts || (gift ? pieces === 4 : pieces > 0)
  const selections = [item, ...extras]
  const price = (lines: RenewalSelection[]) => priceRenewalOrder(lines, { localPreview: true, now })
  const quote = valid ? price(selections) : null
  const finishes = offer.sizes ? (offerId === 'pave-cake' ? ['basic','fresh-strawberries']
    : ['basic','vanilla-fresh-cream','vanilla-fresh-cream-strawberries'])
    : offer.cream ? ['basic', 'vanilla-fresh-cream'] : Object.keys(offer.finishes ?? {})
  const packable = !gift && ['lemon','cupcake','mochi'].includes(offer.family ?? '')
  const patch = (changes: Partial<RenewalSelection>) => {
    setSaved(false)
    setItem({ ...item, ...changes })
  }
  function save() {
    if (editing) {
      setSaved(onSave(selections))
      return
    }
    // Repeated adds are new lines. Only an explicit bag edit reuses an existing id.
    const id = crypto.randomUUID()
    setSaved(onSave([{ ...item, lineId: id }, ...extras.map(extra => ({
      ...extra, lineId: id + '-' + extra.offerId, parentLineId: id,
    }))]))
  }
  function choices(label: string, keys: string[], selected: string | undefined, labelFor: (key: string) => string, select: (key: string) => void) {
    return <fieldset><legend>{label}</legend><div className="au-options">
      {keys.map(key => <label key={key}>
        <input type="radio" name={label} value={key} checked={key === selected} onChange={() => select(key)} />
        {labelFor(key)}
      </label>)}
    </div></fieldset>
  }
  return <>
    <div className="au-detail">
      <Gallery key={offerId + item.size + item.finish} card={card} selection={item} language={language} />
      <div className="au-config">
        <h1>{card[language]}</h1>
        {offer.chocolate && <p>{ko ? '다크 초콜릿으로 만듭니다.' : 'Made with dark chocolate.'}</p>}
        {offer.provisional && <p>{ko ? '예시 가격입니다.' : 'Preview pricing only.'}</p>}
        {card.offers.length > 1 && choices(ko ? '구성' : 'Pack', card.offers, offerId,
          id => productLabel(id, language) + ' · ' + amount(price([defaultItem(id, lineId)]).totalPriceCents),
          id => { setSaved(false); setItem({ ...defaultItem(id, lineId), quantity: item.quantity, individualPackaging: item.individualPackaging }) })}
        {offer.sizes && choices(ko ? '크기' : 'Size', Object.keys(offer.sizes), item.size,
          size => renewalSizeName(size, language)!.split(' (')[0] + ' · ' + amount(offer.sizes![size]), size => patch({ size }))}
        {!!finishes.length && choices(ko ? '마감' : 'Finish', finishes, item.finish, finish => {
          const unit = (finish: string) => price([{ ...item, chocolateType: undefined, finish }]).lines[0].unitPriceCents
          const delta = unit(finish) - unit('basic')
          return renewalFinishName(finish, language) + (delta ? ' +' + amount(delta) : '')
        }, finish => patch({ finish, chocolateType: offer.chocolate || finish === 'extra-chocolate' ? 'dark' : undefined }))}
        {item.finish === 'extra-chocolate' && choices(ko ? '초콜릿' : 'Chocolate', ['dark','milk'], item.chocolateType,
          key => key === 'dark' ? (ko ? '다크' : 'Dark') : (ko ? '밀크' : 'Milk'), chocolateType => patch({ chocolateType }))}
        {offer.family === 'lemon' && <div className="au-between">
          <span>{ko ? '초콜릿 아이싱' : 'Chocolate icing'} +A$0.50</span>
          <Stepper language={language} label={ko ? '초콜릿' : 'Chocolate'} value={item.chocolateIcingCount ?? 0}
            min={0} max={offer.pieces} onChange={chocolateIcingCount => patch({ chocolateIcingCount })} />
        </div>}
        {flavourCounts && <>
          {choices(ko ? '구성' : 'Pack', ['singles','gift-four'], item.mode,
            key => key === 'singles' ? (ko ? '단품' : 'Singles') : (ko ? '4구 선물 상자' : 'Gift box of four'),
            mode => patch({ mode, quantity: 1, individualPackaging: false }))}
          <h2>{ko ? '맛 선택' : 'Flavours'} · {pieces}{gift && ' / 4'}</h2>
          {MOCHI_DISPLAY_FLAVOURS.map(f => <div className="au-between" key={f.id}>
            <img width="48" height="48" src={renewalPhoto(mochiPhotos[f.id])} alt="" />
            <span>{f[language]}<small>{amount(f.priceCents)}</small></span>
            <Stepper label={f[language]} language={language} min={0} value={flavourCounts[f.id]}
              max={gift && pieces >= 4 ? flavourCounts[f.id] : undefined}
              onChange={n => patch({ flavourCounts: { ...flavourCounts, [f.id]: n } })} />
          </div>)}
        </>}
        {item.mode !== 'singles' && <div className="au-between"><strong>{ko ? '수량' : 'Quantity'}</strong>
          <Stepper label={ko ? '수량' : 'Quantity'} language={language} value={item.quantity}
            max={offer.bulkOrder || offer.newProduct || offer.family === 'smore' ? undefined : 5}
            onChange={quantity => patch({ quantity })} />
        </div>}
        {offer.family === 'cake' && <details className="au-fold">
          <summary>{ko ? '추가 상품 · 5% 할인' : 'Extras · 5% off'}
            {quote?.lines.slice(1).map(line => <small key={line.productId}>{productLabel(line.productId, language)} × {line.quantity} +{amount(line.totalPriceCents)}</small>)}
          </summary>
          {Object.entries(extraImages).map(([id, src]) => {
            const extra = extras.find(e => e.offerId === id) ?? { lineId: lineId + '-' + id, parentLineId: lineId, quantity: 0, offerId: id }
            const name = productLabel(id, language)
            return <div className="au-between" key={id}>
              <img width="48" height="48" alt="" src={src} />
              <span>{name}<small>+{amount(price([item, { ...extra, quantity: 1 }]).lines[1].totalPriceCents)}</small></span>
              <Stepper language={language} label={name} value={extra.quantity} min={0} onChange={quantity => {
                setSaved(false)
                const rest = extras.filter(e => e.offerId !== id)
                setExtras(quantity ? [...rest, { ...extra, quantity }] : rest)
              }} />
            </div>
          })}
        </details>}
        <details className="au-fold">
          <summary>{ko ? '포장' : 'Packaging'}
            <small>{item.individualPackaging ? (ko ? '개별 포장' : 'Individually wrapped') : (ko ? '기본 포장 포함' : 'Standard packaging included')}
              {item.individualPackaging && quote && ' +' + amount(quote.individualPackagingFeeCents)}</small>
          </summary>
          {packable ? <label className="au-check">
            <input type="checkbox" checked={!!item.individualPackaging} onChange={event => patch({ individualPackaging: event.target.checked })} />
            {ko ? '개별 포장 · 개당 A$0.50' : 'Individual packaging · A$0.50 each'}
          </label> : <p>{ko ? '별도 포장 비용이 없습니다.' : 'No additional packaging charge.'}</p>}
        </details>
        <a href="#/cakes">{ko ? '메뉴 보기' : 'Browse menu'}</a>
      </div>
    </div>
    <ActionBar>
      {saved ? <>
        <span role="status">{editing ? (ko ? '변경 완료' : 'Updated') : (ko ? '담기 완료' : 'Added to bag')}</span>
        <a className="au-primary" href="#/cart">{ko ? '장바구니 보기' : 'View bag'} · {amount(totalCents)}</a>
      </> : <>
        {error && <span role="alert">{error}</span>}
        <button className="au-primary" disabled={!quote} onClick={save}>
          {quote ? (editing ? (ko ? '변경 저장' : 'Save changes') : (ko ? '장바구니 담기' : 'Add to bag')) + ' · ' + amount(quote.totalPriceCents)
            : gift ? (ko ? '4개를 선택해 주세요' : 'Choose four pieces') : (ko ? '맛을 선택해 주세요' : 'Choose a flavour')}
        </button>
      </>}
    </ActionBar>
  </>
}
