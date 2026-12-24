import type { RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { ALMOND_GIFT_BOX_ID, type RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { AuDetailGallery } from '../../components/AuDetailGallery'
import { AuPaveGallery } from '../../components/AuPaveGallery'
import { GiftSetPhoto } from '../../components/ChristmasGiftSet'
import { DotCakePhoto } from '../../components/DotCake'
import { ProductPhoto } from '../../components/ProductOptionControls'
import { RenewalPhotoGallery, SixPackPhoto } from '../../components/RenewalPhotoStory'
import { almondPacks } from '../../lib/almond-packs'
import { useAuLanguage } from '../../lib/au-language'
import { renewalDetailPresentation } from '../../lib/renewal-detail-presentation'
import { renewalPhotos } from '../../lib/renewal-photos'
import { smoreBouquetPacks } from '../../lib/smore-bouquet-packs'
import { cakeImage } from './cake-options'

export function FinishPhoto({ card, offerId, finish, label }: {
  card: RenewalCard, offerId: string, finish: string, label: string
}) {
  const src = cakeImage(offerId, finish) || card.image
  return <ProductPhoto option src={src} label={label} />
}

export function PackPhoto({ card, id, option = false }: { card: RenewalCard, id: string, option?: boolean }) {
  const { language } = useAuLanguage()
  const ko = language === 'ko'
  if (card.id === 'dot-cake') return <DotCakePhoto id={id} ko={ko} option={option} />
  if (card.id === 'christmas-gift-set') return <GiftSetPhoto id={id} ko={ko} option={option} />
  const almond = almondPacks[id]
  const bouquet = smoreBouquetPacks[id]
  const label = (almond ?? bouquet ?? card)[language]
  if (almond?.sixPack || id === 'pave-six-plus-one' || id === 'eiffel-six-plus-one') {
    return <SixPackPhoto src={almond?.image ?? card.image} label={label} />
  }
  const src = bouquet ? bouquet.photo + (option ? '-480.webp' : '-960.webp')
    : (option && almond?.thumbnail) || almond?.image || card.image
  return <ProductPhoto src={src} label={label} option={option} />
}

export function ProductMedia({ card, item, fulfilmentLabel }: {
  card: RenewalCard, item: RenewalSelection, fulfilmentLabel: string
}) {
  const { language } = useAuLanguage()
  const { offerId, size, finish } = item
  if (card.id === 'pave') return <AuPaveGallery key={`${size}-${finish}`} mini={size === '4in'}
    finish={finish} referenceLabel={language === 'ko' ? '참고 이미지' : 'Reference image'} fulfilmentLabel={fulfilmentLabel} />
  if (renewalPhotos(card.id).length) return <RenewalPhotoGallery key={finish} initial={finish === 'vanilla-fresh-cream' ? 2 : 0} id={card.id} title={card[language]} />
  const presentation = renewalDetailPresentation(card, size, finish)
  if (presentation) return <AuDetailGallery key={`${offerId}-${size}-${finish}`} presentation={presentation}
    coverRole={offerId === ALMOND_GIFT_BOX_ID ? 'gift-set' : undefined}
    cover={card.id === 'almond' ? <PackPhoto card={card} id={offerId} />
      : ['gateau-loaf', 'gateau-cupcakes'].includes(card.id) && <ProductPhoto src={cakeImage(offerId, finish)} label={card[language]} />} />
  return <PackPhoto card={card} id={offerId} />
}
