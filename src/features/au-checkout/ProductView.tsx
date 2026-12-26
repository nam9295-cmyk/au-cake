import { RoundFinishPicker } from './CakeStylePicker'
import { finishLabel } from './cake-options'
import { useState, type ReactNode } from 'react'
import type { RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import {
  RENEWAL_OFFERS, MOCHI_DISPLAY_FLAVOURS, priceRenewalOrder, renewalSizeName,
  type RenewalSelection,
} from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { Language } from '../../lib/i18n'
import { mochiPhotos, renewalPhoto } from '../../lib/renewal-photos'
import { formatCurrentCakeSizeLabel } from '../../lib/cake-serving'
import type { CakeSize } from '../../lib/types'
import { formatAudCents } from '../../lib/utils'
import { ChristmasGiftSetNotice } from '../../components/ChristmasGiftSet'
import { AuRenewalProductStory } from '../../components/AuRenewalProductStory'
import { OptionButton, ProductPhoto, PurchaseBar, QuantityStepper } from '../../components/ProductOptionControls'
import { ProductMedia, PackPhoto, FinishPhoto } from './ProductMedia'
import { defaultItem, extraImages, productLabel, productPath } from './products'
import { amount } from './model'

type Props = {
  card: RenewalCard
  language: Language
  fulfilment: ReactNode
  pickupDate?: string
  fulfilmentLabel: string
  editing?: RenewalSelection
  linked: RenewalSelection[]
  now: Date
  totalCents: number
  error?: string
  onSave: (items: RenewalSelection[]) => boolean
}

export function ProductView(props: Props) {
  if (props.card.id === 'christmas-gift-set') return <ChristmasGiftSetNotice language={props.language} preview />
  return <OrderableProduct {...props} />
}

function OrderableProduct({ card, language, now, editing, linked, totalCents, error, onSave, fulfilment, fulfilmentLabel, pickupDate }: Props) {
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
  const finishes = offer.sizes ? [] : offer.cream ? ['basic', 'vanilla-fresh-cream'] : Object.keys(offer.finishes ?? {})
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

  function choices(label: string, keys: string[], selected: string | undefined,
    content: (key: string) => ReactNode, select: (key: string) => void, grid = 'renewal-option-grid') {
    return <fieldset className="au-pave-fieldset">
      <legend>{label}</legend>
      <div className={grid}>
        {keys.map(key => <OptionButton key={key} active={key === selected} onClick={() => select(key)}>
          {content(key)}
        </OptionButton>)}
      </div>
    </fieldset>
  }

  const total = quote ? formatAudCents(quote.totalPriceCents) : '—'
  const saveLabel = quote ? editing ? (ko ? '변경 저장' : 'Save changes') : (ko ? '장바구니에 담기' : 'Add to bag')
    : gift ? (ko ? '4개를 선택해 주세요' : 'Choose four pieces') : (ko ? '맛을 선택해 주세요' : 'Choose a flavour')
  const viewBag = <>
    <div role="status">{ko ? '담기 완료' : 'Added to bag'}</div>
    <a className="au-pave-order-button" href="#/cart">{ko ? '장바구니 보기' : 'View bag'} · {amount(totalCents)}</a>
  </>
  return <>
    <div className="au-pave-hero">
      <div className="renewal-product-media">
        <ProductMedia card={card} item={item} fulfilmentLabel={fulfilmentLabel} />
      </div>
      <section className="renewal-options au-pave-purchase">
        <a href="#/cakes">{ko ? '상품 목록' : 'Back to collection'}</a>
        <header>
          <h1>{card[language]}</h1>
          <p>{ko ? '주문 제작 상품입니다. 신청 후 가능 여부를 확인해드립니다.'
            : 'Made to order. Availability is confirmed after your request.'}</p>
          {offer.provisional && <p>{ko ? '예시 가격입니다.' : 'Preview pricing only.'}</p>}
        </header>
        <div className="au-checkout">{fulfilment}</div>
        {card.offers.length > 1 && choices(ko ? '구성 선택' : 'Choose your pack', card.offers, offerId, id => <>
          <PackPhoto card={card} id={id} option />
          <strong>{productLabel(id, language)}</strong>
          <span className="au-pave-option-price">{formatAudCents(price([defaultItem(id, lineId)]).totalPriceCents)}</span>
        </>, id => patch({ ...defaultItem(id, lineId), quantity: item.quantity, chocolateIcingCount: undefined }))}
        {offer.sizes && choices(ko ? '사이즈 선택' : 'Choose your size', Object.keys(offer.sizes), item.size, size => {
          const serving = offerId === 'pave-cake' && formatCurrentCakeSizeLabel(offerId, size as CakeSize)?.split('|')[1]?.trim()
          return <>
            <strong>{renewalSizeName(size, language)}</strong>
            {serving && <span>{ko ? serving.replace('serves approx.', '약') + '인분' : serving}</span>}
            <span className="au-pave-option-price">{formatAudCents(offer.sizes![size])}</span>
          </>
        }, size => patch({ size }), 'au-pave-size-options')}
        {offer.sizes && <RoundFinishPicker id={offerId} size={item.size!} finish={item.finish ?? 'basic'} onChange={finish => patch({ finish })} />}
        {!!finishes.length && choices(ko ? '마감 선택' : 'Choose your finish', finishes, item.finish, finish => {
          const unit = (finish: string) => price([{ ...item, chocolateType: undefined, finish }]).lines[0].unitPriceCents
          const delta = unit(finish) - unit('basic')
          const label = finishLabel(offerId, finish, language)
          return <>
            {!offer.sizes && <FinishPhoto card={card} offerId={offerId} finish={finish} label={label} />}
            <strong>{label}</strong>
            <span className="au-pave-option-price">{delta
              ? '+ ' + formatAudCents(delta) + (offer.sizes ? (ko ? ' / 케이크 1개' : ' per cake') : '')
              : (ko ? '기본 구성' : 'Included')}</span>
          </>
        }, finish => patch({ finish, chocolateType: offer.chocolate || finish === 'extra-chocolate' ? 'dark' : undefined }))}
        {offer.chocolate && <p>{ko ? '다크 초콜릿으로 만듭니다.' : 'Made with dark chocolate.'}</p>}
        {item.finish === 'extra-chocolate' && choices(ko ? '초콜릿' : 'Chocolate', ['dark','milk'], item.chocolateType,
          key => <strong>{key === 'dark' ? (ko ? '다크' : 'Dark') : (ko ? '밀크' : 'Milk')}</strong>,
          chocolateType => patch({ chocolateType }))}
        {offer.family === 'lemon' && <QuantityStepper label={(ko ? '초콜릿 아이싱' : 'Chocolate icing') + ' +A$0.50'}
          value={item.chocolateIcingCount ?? 0} max={offer.pieces} onChange={chocolateIcingCount => patch({ chocolateIcingCount })} />}
        {flavourCounts && <>
          {choices(ko ? '구성 선택' : 'Choose your pack', ['singles','gift-four'], item.mode,
            key => <strong>{key === 'singles' ? (ko ? '단품' : 'Singles') : (ko ? '4구 선물 상자' : 'Gift box of four')}</strong>,
            mode => patch({ mode, quantity: 1, individualPackaging: false }))}
          <h2>{ko ? '맛 선택' : 'Flavours'} · {pieces}{gift && ' / 4'}</h2>
          <div className="mochi-flavours">
            {MOCHI_DISPLAY_FLAVOURS.map(f => <div className={'mochi-flavour' + (flavourCounts[f.id] ? ' is-selected' : '')} key={f.id}>
              <ProductPhoto option src={renewalPhoto(mochiPhotos[f.id])} label={f[language]} />
              <div><strong>{f[language]}</strong><div className="au-mobile-price">{formatAudCents(f.priceCents)}</div></div>
              <QuantityStepper label={f[language]} value={flavourCounts[f.id]}
                max={gift && pieces >= 4 ? flavourCounts[f.id] : undefined}
                onChange={n => patch({ flavourCounts: { ...flavourCounts, [f.id]: n } })} />
            </div>)}
          </div>
        </>}
        {item.mode !== 'singles' && <QuantityStepper label={ko ? '수량' : 'Quantity'} value={item.quantity} min={1}
          max={offer.bulkOrder || offer.newProduct || offer.family === 'smore' ? undefined : 5}
          onChange={quantity => patch({ quantity })} />}
        {offer.family === 'cake' && <details className="au-fold">
          <summary>{ko ? '추가 상품 · 5% 할인' : 'Extras · 5% off'}
            {quote?.lines.slice(1).map(line => <small key={line.productId}>{productLabel(line.productId, language)} × {line.quantity} +{amount(line.totalPriceCents)}</small>)}
          </summary>
          <div className="renewal-extras-grid">
            {Object.entries(extraImages).map(([id, src]) => {
              const extra = extras.find(e => e.offerId === id) ?? { lineId: lineId + '-' + id, parentLineId: lineId, quantity: 0, offerId: id }
              const name = productLabel(id, language)
              return <div key={id} className={'renewal-extra-card' + (extra.quantity ? ' is-selected' : '')}>
                <ProductPhoto option src={src} label={name} />
                <strong>{name}</strong>
                <span className="au-mobile-price">{formatAudCents(price([item, { ...extra, quantity: 1 }]).lines[1].totalPriceCents)}</span>
                <QuantityStepper label={name} value={extra.quantity} onChange={quantity => {
                  setSaved(false)
                  const rest = extras.filter(e => e.offerId !== id)
                  setExtras(quantity ? [...rest, { ...extra, quantity }] : rest)
                }} />
              </div>
            })}
          </div>
        </details>}
        <details className="au-fold">
          <summary>{ko ? '포장' : 'Packaging'}
            <small>{item.individualPackaging ? (ko ? '개별 포장' : 'Individually wrapped') : (ko ? '기본 포장 포함' : 'Standard packaging included')}
              {item.individualPackaging && quote && ' +' + amount(quote.individualPackagingFeeCents)}</small>
          </summary>
          {packable ? <label className="renewal-check">
            <input type="checkbox" checked={!!item.individualPackaging} onChange={event => patch({ individualPackaging: event.target.checked })} />
            {ko ? '개별 포장 · 개당 A$0.50' : 'Individual packaging · A$0.50 each'}
          </label> : <p>{ko ? '별도 포장 비용이 없습니다.' : 'No additional packaging charge.'}</p>}
        </details>
        {error && <p role="alert">{error}</p>}
        <div className="au-detail-purchase">
          {saved ? viewBag : <>
            <div className="renewal-total">{ko ? '주문 합계' : 'Order total'} <strong aria-live="polite">{total}</strong></div>
            <button type="button" className="au-pave-order-button" disabled={!quote} onClick={save}>{saveLabel}</button>
          </>}
        </div>
      </section>
    </div>
    <AuRenewalProductStory finish={item.finish} pickupDate={pickupDate} card={card} language={language} productHref={related => '#' + productPath(related)} />
    {saved ? <div className="au-pave-sticky-order">{viewBag}</div>
      : <PurchaseBar total={total} label={saveLabel} disabled={!quote} onAdd={save} />}
  </>
}
