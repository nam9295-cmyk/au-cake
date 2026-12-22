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
import { renewalPhoto, renewalPhotos } from '../../lib/renewal-photos'
import { smoreBouquetPacks } from '../../lib/smore-bouquet-packs'
import gateauBasic from '../../assets/options/gateau-basic.webp'
import gateauChocolate from '../../assets/options/gateau-onchocolate.webp'
import gateauVanilla from '../../assets/options/gateau-vanilla.webp'
import cup6Basic from '../../assets/options/cupcake-6-basic.webp'
import cup6Vanilla from '../../assets/options/cupcake-6-vanilla.webp'
import cup6Chocolate from '../../assets/options/cupcake-6-chocolate.webp'
import cup12Basic from '../../assets/options/cupcake-12-basic.webp'
import cup12Vanilla from '../../assets/options/cupcake-12-vanilla.webp'
import cup12Chocolate from '../../assets/options/cupcake-12-chocolate.webp'

const finishPhotos: Record<string, Record<string, string>> = {
  'pound-cake': { basic: gateauBasic, 'extra-chocolate': gateauChocolate, 'vanilla-fresh-cream': gateauVanilla },
  'cupcake-half-dozen': { basic: cup6Basic, 'vanilla-fresh-cream': cup6Vanilla, 'chocolate-buttercream': cup6Chocolate },
  'cupcake-dozen': { basic: cup12Basic, 'vanilla-fresh-cream': cup12Vanilla, 'chocolate-buttercream': cup12Chocolate },
}

export function FinishPhoto({ card, offerId, finish, label }: {
  card: RenewalCard, offerId: string, finish: string, label: string
}) {
  const photos = renewalPhotos(card.id)
  const src = photos.length ? renewalPhoto(photos[finish === 'basic' ? 0 : 2]) : finishPhotos[offerId]?.[finish]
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
    strawberries={finish === 'fresh-strawberries'} fulfilmentLabel={fulfilmentLabel} />
  if (renewalPhotos(card.id).length) return <RenewalPhotoGallery id={card.id} title={card[language]} />
  const presentation = renewalDetailPresentation(card, size, finish)
  if (presentation) return <AuDetailGallery key={`${offerId}-${size}-${finish}`} presentation={presentation}
    coverRole={offerId === ALMOND_GIFT_BOX_ID ? 'gift-set' : undefined}
    cover={card.id === 'almond' && <PackPhoto card={card} id={offerId} />} />
  return <PackPhoto card={card} id={offerId} />
}
