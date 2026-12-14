import { RENEWAL_OFFERS } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { formatAudCents } from '../lib/utils'
import { OptionButton, ProductPhoto } from './ProductOptionControls'

const photoRoot = '/products/dot-cake/'

function packName(pieces: number, ko: boolean) {
  if (pieces === 1) return ko ? '1개' : 'Single'
  return ko ? `${pieces}개 박스` : `Box of ${pieces}`
}

export function DotCakePhoto({ id, ko, option = false }: { id: string; ko: boolean; option?: boolean }) {
  const { pieces } = RENEWAL_OFFERS[id]
  const src = photoRoot + 'studio-' + pieces
  return <ProductPhoto option={option} src={src + '-480.webp'}
    srcSet={option ? undefined : `${src}-480.webp 480w, ${src}-960.webp 960w`}
    sizes={option ? undefined : '(max-width: 1099px) 100vw, 50vw'}
    label={(ko ? '닷케이크 · ' : 'Dot Cake · ') + packName(pieces, ko)} />
}

type OptionsProps = {
  offers: string[]
  selected: string
  onSelect: (id: string) => void
  ko: boolean
}

export function DotCakeOptions({ offers, selected, onSelect, ko }: OptionsProps) {
  const single = RENEWAL_OFFERS['dot-cake-1'].price!
  return <fieldset className="au-pave-fieldset">
    <legend>{ko ? '구성 선택' : 'Choose your pack'}</legend>
    <div className="renewal-option-grid dot-cake-options">
      {offers.map(id => {
        const { pieces, price } = RENEWAL_OFFERS[id]
        if (price === null) return null
        const regular = single * pieces
        const saving = regular - price
        const percent = (100 * saving / regular).toFixed(1) + '%'
        return <OptionButton key={id} active={id === selected} onClick={() => onSelect(id)}>
          <DotCakePhoto id={id} ko={ko} option />
          <strong>{packName(pieces, ko)}</strong>
          <span className="au-pave-option-price">{formatAudCents(price)}</span>
          {pieces > 1 && <small>{ko ? '개당 ' : ''}{formatAudCents(price / pieces)}{ko ? '' : ' each'}</small>}
          {saving > 0 && <small className="dot-cake-saving">
            {ko ? `$${saving / 100} 할인 (${percent})` : `Save $${saving / 100} (${percent})`}
          </small>}
        </OptionButton>
      })}
    </div>
  </fieldset>
}

export function DotCakeStory({ ko }: { ko: boolean }) {
  return <section className="renewal-short-story dot-cake-story" data-detail-section="product-introduction">
    <h2>{ko ? '닷케이크 단면' : 'Inside a Dot Cake'}</h2>
    <div className="renewal-short-story-grid">
      {[
        { photo: 'inside', caption: ko
          ? '초콜릿 케이크 사이에 층층이 채운 초콜릿 버터크림과 딸기잼'
          : 'Chocolate buttercream and strawberry jam between layers of dark chocolate cake' },
        { photo: 'studio-box', caption: ko
          ? '레인보우 스프링클을 올린 닷케이크는 한 개씩 크라프트 컵에 담아 드려요.'
          : 'Each cake comes in its own kraft cup, finished with rainbow sprinkles.' },
      ].map(({ photo, caption }) => {
        const src = photoRoot + photo
        return <figure key={photo}>
          <img src={src + '-480.webp'} srcSet={`${src}-480.webp 480w, ${src}-960.webp 960w`}
            sizes="(max-width: 600px) 100vw, (max-width: 1440px) 50vw, 640px"
            width="960" height="823" alt={caption} loading="lazy" />
          <figcaption>{caption}</figcaption>
        </figure>
      })}
    </div>
  </section>
}
