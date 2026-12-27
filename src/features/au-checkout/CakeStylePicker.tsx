import { useState } from 'react'
import { CAKE_FAMILIES, type CakeFamily, type CakeStyle } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { encodeRoundFinish, RENEWAL_OFFERS, wholeCakeToppingSurchargeCents } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { OptionButton, ProductPhoto } from '../../components/ProductOptionControls'
import { useAuLanguage } from '../../lib/au-language'
import { cakeImage, finishLabel, roundChoice, stylePrice } from './cake-options'

function StyleTile({ style, active, href }: { style: CakeStyle; active?: boolean; href: string }) {
  const { language } = useAuLanguage()
  return <a className={'cake-detail-option' + (active ? ' is-selected' : '')}
    aria-current={active ? 'page' : undefined} href={href}>
    <img src={style.card.id === 'gateau-cupcakes' ? '/products/details/cupcakes/hero-480.webp' : style.card.image} alt="" width="144" height="108" />
    <strong>{style[language]}</strong>
    <span>{stylePrice(style, language)}</span>
  </a>
}

export function CakeFamilies({ home = false }: { home?: boolean }) {
  const { language } = useAuLanguage()
  return <div className="cake-families">{CAKE_FAMILIES.map(family => {
    const round = family.styles[0].card
    return <article key={family.id} data-au-product={family.id} data-home-product={home ? family.id : undefined}>
      <a href={round.href}><img src={round.image} width="660" height="460" alt="" />
        <h2>{family[language]}</h2></a>
      <div className="cake-styles">{family.styles.map(style =>
        <StyleTile key={style.card.id} style={style} href={style.card.href} />)}</div>
    </article>
  })}</div>
}

export function CakeStylePicker({ family, current, edit, from, paid, extras }: {
  family: CakeFamily; current: string; edit?: string | null; from?: string; paid: boolean; extras: boolean
}) {
  const { t, language } = useAuLanguage()
  function link(style: CakeStyle) {
    if (style.card.id === current) return '#cake-style'
    const url = new URL(style.card.href, window.location.href)
    if (language === 'ko') url.searchParams.set('lang','ko')
    if (edit) {
      url.searchParams.set('edit', edit)
      url.searchParams.set('from', from ?? current)
    }
    if (paid || (extras && (!edit || style.card.id === 'gateau-cupcakes'))) url.searchParams.set('reset','options')
    return url.pathname + url.search + '#cake-style'
  }
  return <fieldset id="cake-style" className="au-pave-fieldset">
    <legend>{t('Choose your style', '모양 선택')}</legend>
    <div className="cake-styles">{family.styles.map(style =>
      <StyleTile key={style.card.id} style={style} active={current === style.card.id} href={link(style)} />)}</div>
  </fieldset>
}

export function RoundFinishPicker({ id, size, finish, onChange }: {
  id: string; size: string; finish: string; onChange: (value: string) => void
}) {
  const { language, t } = useAuLanguage()
  const [removed, setRemoved] = useState(false)
  const choice = roundChoice(id, finish)
  const gateau = id === 'pave-cake'
  const bases = gateau ? ['basic', 'chocolate-buttercream', 'chocolate-whipped-cream'] : ['basic', 'vanilla-fresh-cream']
  const validSize = Object.hasOwn(RENEWAL_OFFERS[id].sizes!, size)
  const price = (wire: string) => wholeCakeToppingSurchargeCents(id, size, wire)
  const withBerries = choice && (gateau || choice.finishBase === 'vanilla-fresh-cream')
    ? encodeRoundFinish(id, choice.finishBase, true) : null
  const berryCost = withBerries && choice && validSize ? price(withBerries) - price(choice.finishBase) : null
  function chooseBase(base: string) {
    const clear = !gateau && base === 'basic' && !!choice?.strawberries
    setRemoved(clear)
    onChange(encodeRoundFinish(id, base, !!choice?.strawberries && !clear))
  }
  return <fieldset className="au-pave-fieldset cake-finishes">
    <legend>{t('Choose your finish', '마감 선택')}</legend>
    <div className="renewal-option-grid">
      {bases.map(base => {
        const delta = validSize ? price(base) : null
        const label = finishLabel(id, base, language)
        return <OptionButton key={base} active={choice?.finishBase === base} onClick={() => chooseBase(base)}>
          <ProductPhoto option src={cakeImage(id, base)} label={label} />
          <strong>{label}</strong>
          {!!delta && <span className="au-pave-option-price">+A${delta / 100}{t(' per cake',' / 케이크 1개')}</span>}
        </OptionButton>
      })}
    </div>
    {!choice ? <p role="alert">{t('This finish is unavailable. Choose another finish.', '선택할 수 없는 마감입니다. 다시 선택해 주세요.')}</p>
      : withBerries ? <label className={'cake-detail-option cake-berries' + (choice.strawberries ? ' is-selected' : '')}>
        <input type="checkbox" checked={choice.strawberries} onChange={event => {
          setRemoved(false)
          onChange(encodeRoundFinish(id, choice.finishBase, event.target.checked))
        }} />
        <img src={cakeImage(id, withBerries)} width="64" height="48" alt="" />
        <strong>{t('Fresh Strawberries', '생딸기 추가')}</strong>
        {berryCost !== null && <span>+A${berryCost / 100}{t(' per cake',' / 케이크 1개')}</span>}
      </label> : <p>{t('Add Fresh Vanilla Cream to include fresh strawberries', '프레쉬 바닐라 크림을 선택하면 딸기를 추가할 수 있어요')}</p>}
    <div role="status">{removed && t('Fresh strawberries and their surcharge have been removed.', '생딸기와 추가 금액을 제외했어요.')}</div>
  </fieldset>
}
