import { storefrontPickupLocation } from './au-pickup-location.js'
import {
  DEFAULT_CAKE_SIZE,
  DEFAULT_CHOCOLATE_TYPE,
  DEFAULT_CUPCAKE_FINISH,
  DEFAULT_POUND_ADDON,
  DEFAULT_VANILLA_CAKE_FLAVOR,
  DEFAULT_VANILLA_CAKE_POINT_COLOR,
  DEFAULT_VANILLA_CAKE_SHEET,
  VANILLA_CAKE_POINT_COLOR_OPTIONS,
  getFreshLemonCupcakePackSize,
  getProductById,
  getReservationPrice,
  normalizeCakeSize,
  normalizeChocolateIcingCount,
  normalizeCupcakeFinish,
  normalizeCupcakeFinishCounts,
  normalizePoundAddon,
  normalizeReservationChocolateType,
  normalizeVanillaCakeFlavor,
  normalizeVanillaCakePointColor,
  normalizeVanillaCakeSheet,
  isCakePointColorProduct,
  isCupcakeProduct,
} from './constants.js'
import {
  getAuCakeCatalogCards,
  getCakeCatalogEntryBySlug,
  type CakeCatalogId,
} from './cake-catalog.js'
import type { Language } from './i18n.js'
import { getPublicCakePage } from './public-content.js'
import {
  calculateIndividualPackagingFeeCents,
  getIndividualPackagingPieceCount,
  isIndividualPackagingEligibleProduct,
} from './individual-packaging.js'
import { DEFAULT_CHOCOLATE_EXTRA, getChocolateExtraPrice, normalizeChocolateExtra } from './chocolate-extras.js'
import { DEFAULT_BROWNIE_CREAM_OPTION, normalizeBrownieCreamOption } from './brownie-cream.js'
import { calculateSmorePricing } from './smore.js'
import { isValidSmoreQuantity } from './smore-quantity.js'
import { CHOCOLATE_OPTIONS_V1, getChocolateProduct } from '../../appwrite-functions/reservation-api/src/chocolate-products.js'
import { marketConfig } from './market.js'
import type {
  BrownieCreamOption,
  CakeSize,
  ChocolateType,
  ChocolateExtra,
  CupcakeFinish,
  PoundAddon,
  ProductId,
  VanillaCakeFlavor,
  VanillaCakePointColor,
  VanillaCakeSheet,
} from './types.js'

export type CakeSizePreviewKey =
  | 'pave'
  | 'buttercream'
  | 'strawberry-vanilla'
  | 'strawberry-chocolate'

export type CupcakePreviewKey =
  | '6-basic'
  | '6-vanilla'
  | '6-chocolate'
  | '12-basic'
  | '12-vanilla'
  | '12-chocolate'

export function getLemonFinishPreviewCounts(
  productId: ProductId,
  chocolateIcingCount: number,
) {
  const packSize = getFreshLemonCupcakePackSize(productId) || 0
  const chocolate = normalizeChocolateIcingCount(productId, chocolateIcingCount)

  return {
    lemon: packSize - chocolate,
    chocolate,
  }
}

export function getCupcakePreviewKey(
  productId: ProductId,
  finish: CupcakeFinish,
): CupcakePreviewKey | null {
  const packSize = productId === 'cupcake-half-dozen'
    ? '6'
    : productId === 'cupcake-dozen'
      ? '12'
      : null
  if (!packSize) return null

  const finishKey = finish === 'vanilla-fresh-cream'
    ? 'vanilla'
    : finish === 'chocolate-buttercream'
      ? 'chocolate'
      : 'basic'
  return `${packSize}-${finishKey}`
}

export function getCakeSizePreviewKey(productId: ProductId): CakeSizePreviewKey | null {
  switch (productId) {
    case 'pave-cake':
      return 'pave'
    case 'buttercream-cake':
      return 'buttercream'
    case 'fresh-strawberry-vanilla-cream-cake':
      return 'strawberry-vanilla'
    case 'fresh-strawberry-chocolate-cream-cake':
      return 'strawberry-chocolate'
    default:
      return null
  }
}

export function getCakeSizePreviewScale(cakeSize: CakeSize | string): number {
  if (cakeSize === '8in') return 1.15
  if (cakeSize === '10in') return 1.3
  return 1
}

export function getCakeSizePreviewTransformOrigin(
  previewKey: CakeSizePreviewKey | null,
): 'center center' | 'center bottom' {
  return previewKey === 'pave' ? 'center center' : 'center bottom'
}

export function getCakePointColorPreviewBackground(
  pointColor: VanillaCakePointColor | string | undefined,
): string {
  const option = VANILLA_CAKE_POINT_COLOR_OPTIONS.find((candidate) => candidate.value === pointColor)
    || VANILLA_CAKE_POINT_COLOR_OPTIONS[0]
  return `color-mix(in srgb, ${option.hex} 30%, var(--cream) 70%)`
}

export type CakeDetailImageKey =
  | 'pound-side'
  | 'pound-quick-view'
  | 'pound-previous'
  | 'pound-hero'
  | 'cupcake-side'
  | 'cupcake-detail'
  | 'cupcake-hero'
  | 'pave-side'
  | 'pave-quick-view'
  | 'pave-previous'
  | 'pave-hero'
  | 'pave-card'
  | 'pave-slice'
  | 'pave-slices'
  | 'cheesecake-hero'
  | 'cheesecake-side'
  | 'cheesecake-quick-view'
  | 'cheesecake-previous'
  | 'lemon-hero'
  | 'lemon-side'
  | 'lemon-quick-view'
  | 'lemon-previous'
  | 'vanilla-side'
  | 'vanilla-quick-view'
  | 'buttercream-side'
  | 'buttercream-detail'
  | 'buttercream-quick-view'
  | 'signature-gateau-side'
  | 'signature-gateau-detail'
  | 'signature-gateau-quick-view'
  | 'signature-gateau-previous'
  | 'signature-gateau-hero'
  | 'brownie-side'
  | 'brownie-detail'
  | 'brownie-quick-view'
  | 'fresh-strawberry-vanilla-cream-side'
  | 'fresh-strawberry-vanilla-cream-detail'
  | 'fresh-strawberry-chocolate-cream-side'
  | 'fresh-strawberry-chocolate-cream-detail'
  | 'bento-cake-side'
  | 'smore-stick-side'

export type CakeDetailSelection = {
  productId: ProductId
  cakeSize: CakeSize
  chocolateType: ChocolateType
  chocolateExtra: ChocolateExtra
  brownieCreamOption: BrownieCreamOption
  poundAddon: PoundAddon
  cupcakeFinish: CupcakeFinish
  chocolateIcingCount: number
  vanillaCreamCount: number
  partyDecorationCount: number
  vanillaCakeSheet: VanillaCakeSheet
  vanillaCakeFlavor: VanillaCakeFlavor
  vanillaCakePointColor?: VanillaCakePointColor
  individualPackaging: boolean
  quantity: number
}

export type CakeDetailData = {
  id: CakeCatalogId
  slug: string
  name: string
  description: string
  features: readonly string[]
  optionLabel: string
  priceLabel: string
  productIds: readonly ProductId[]
  defaultProductId: ProductId
  gallery: readonly CakeDetailImageKey[]
  isPhotoComingSoon: boolean
  isComingSoon?: boolean
  isLegacy?: boolean
  legacyLinks?: readonly { slug: string; name: string }[]
  trustPoints: readonly string[]
  accordions: readonly { title: string; body: string }[]
}

const DETAIL_GALLERIES: Record<CakeCatalogId, readonly CakeDetailImageKey[]> = {
  'pound-cupcake': ['pound-side', 'pound-quick-view', 'pound-previous', 'pound-hero', 'cupcake-side', 'cupcake-hero'],
  pave: ['pave-side', 'pave-quick-view', 'pave-previous', 'pave-hero', 'pave-card', 'pave-slice', 'pave-slices'],
  cheesecake: ['cheesecake-side', 'cheesecake-quick-view', 'cheesecake-previous', 'cheesecake-hero'],
  'fresh-lemon-cupcakes': ['lemon-side', 'lemon-quick-view', 'lemon-previous', 'lemon-hero'],
  'vanilla-fresh-cream': ['vanilla-side', 'vanilla-quick-view'],
  buttercream: ['buttercream-side', 'buttercream-detail', 'buttercream-quick-view'],
  'fresh-strawberry-vanilla-cream': ['fresh-strawberry-vanilla-cream-side', 'fresh-strawberry-vanilla-cream-detail'],
  'fresh-strawberry-chocolate-cream': ['fresh-strawberry-chocolate-cream-side', 'fresh-strawberry-chocolate-cream-detail'],
  cupcake: ['cupcake-side', 'cupcake-detail', 'cupcake-hero'],
  'signature-gateau': ['signature-gateau-side', 'signature-gateau-detail', 'signature-gateau-quick-view', 'signature-gateau-previous', 'signature-gateau-hero'],
  'brownie-cheesecake': ['brownie-side', 'brownie-detail', 'brownie-quick-view'],
  'bento-cake': ['bento-cake-side'],
  'smore-stick': ['smore-stick-side'],
}

const LEGACY_CAKE_DETAILS = {
  'chocolate-pound-cake-and-cupcakes': {
    id: 'pound-cupcake' as const,
    links: {
      en: [
        { slug: 'signature-gateau-au-chocolat', name: 'Signature Gâteau au Chocolat' },
        { slug: 'chocolate-cupcakes', name: 'Chocolate Cupcakes' },
      ],
      ko: [
        { slug: 'signature-gateau-au-chocolat', name: '시그니처 갸또 쇼콜라' },
        { slug: 'chocolate-cupcakes', name: '초콜릿 컵케이크' },
      ],
    },
  },
  'chocolatiers-basque-cheesecake': {
    id: 'cheesecake' as const,
    links: {
      en: [{ slug: 'brownie-cheesecake', name: 'Brownie Cheesecake' }],
      ko: [{ slug: 'brownie-cheesecake', name: '브라우니 치즈케이크' }],
    },
  },
  'vanilla-fresh-cream-cake': {
    id: 'vanilla-fresh-cream' as const,
    links: {
      en: [],
      ko: [],
    },
  },
  'buttercream-cake': {
    id: 'buttercream' as const,
    links: {
      en: [{ slug: 'pave-chocolate-cake', name: 'Pavé Chocolate Gâteau' }],
      ko: [{ slug: 'pave-chocolate-cake', name: '파베 초콜릿 갸또' }],
    },
  },
  'fresh-strawberry-chocolate-cream-cake': {
    id: 'fresh-strawberry-chocolate-cream' as const,
    links: {
      en: [{ slug: 'fresh-strawberry-vanilla-cream-cake', name: 'Vanilla Fresh Cream Cake' }],
      ko: [{ slug: 'fresh-strawberry-vanilla-cream-cake', name: '바닐라 생크림 케이크' }],
    },
  },
} as const

const DETAIL_OPERATION_COPY: Record<Language, {
  trustPoints: readonly string[]
  accordions: readonly { title: string; body: string }[]
}> = {
  en: {
    trustPoints: ['Chocolatier-grade couverture', 'Made to order', `${storefrontPickupLocation().suburb} pick-up`],
    accordions: [
      {
        title: 'How ordering works',
        body: 'Choose your cake and options, then send a request. Our team checks availability before sending payment details.',
      },
      {
        title: 'Pick-up',
        body: `Pre-arranged pick-up at ${storefrontPickupLocation().address}. Please confirm a time before visiting.`,
      },
      {
        title: 'Order confirmation',
        body: 'Submitting a request does not confirm the order. Your order is confirmed after availability is checked and payment is received.',
      },
    ],
  },
  ko: {
    trustPoints: ['쇼콜라티에용 커버춰 초콜릿', '주문 후 제작', `${storefrontPickupLocation().suburb} 픽업`],
    accordions: [
      {
        title: '주문 방법',
        body: '케이크와 옵션을 선택해 요청을 보내면 베리굿 팀이 제작 가능 여부를 확인한 뒤 결제 정보를 안내합니다.',
      },
      {
        title: '픽업',
        body: `사전 예약 픽업 · ${storefrontPickupLocation().address}. 방문 전 픽업 시간을 확인해 주세요.`,
      },
      {
        title: '주문 확정',
        body: '요청서를 보내는 것만으로 주문이 확정되지는 않습니다. 제작 가능 여부 확인과 결제가 끝난 뒤 최종 확정됩니다.',
      },
    ],
  },
}

function normalizeQuantity(value: number, productId?: ProductId) {
  if (productId === 'smore-stick') return isValidSmoreQuantity(value) ? value : 1
  if (!Number.isFinite(value)) return 1
  return Math.min(5, Math.max(1, Math.floor(value)))
}

export function getCakeDetailBySlug(slug: string, language: Language): CakeDetailData | null {
  const entry = getCakeCatalogEntryBySlug(slug)
  if (!entry) {
    const legacy = LEGACY_CAKE_DETAILS[slug as keyof typeof LEGACY_CAKE_DETAILS]
    const publicPage = getPublicCakePage(slug)
    if (!legacy || !publicPage) return null
    const isGroupedCollection = legacy.id === 'pound-cupcake'
    const isVanillaLegacy = legacy.id === 'vanilla-fresh-cream'
    const operations = DETAIL_OPERATION_COPY[language]
    return {
      id: legacy.id,
      slug,
      name: language === 'ko'
        ? isGroupedCollection ? '초코 파운드케이크 & 컵케이크' : isVanillaLegacy ? '바닐라 생크림 케이크' : '쇼콜라티에 바스크 치즈케이크'
        : publicPage.name,
      description: language === 'ko'
        ? isGroupedCollection
          ? '이 상품은 두 개의 독립 상품으로 나뉘었습니다.'
          : isVanillaLegacy ? '이 상품은 이전 주문과 경로 호환을 위해 유지되며 현재 케이크 카탈로그에서는 판매하지 않습니다.' : '이 상품은 현재 케이크 카탈로그에서 판매하지 않습니다.'
        : publicPage.description,
      features: [],
      optionLabel: '',
      priceLabel: '',
      productIds: [],
      defaultProductId: isGroupedCollection ? 'pound-cake' : isVanillaLegacy ? 'vanilla-fresh-cream-cake' : 'choco-basque-cheesecake',
      gallery: DETAIL_GALLERIES[legacy.id],
      isPhotoComingSoon: false,
      isLegacy: true,
      legacyLinks: legacy.links[language],
      trustPoints: operations.trustPoints,
      accordions: operations.accordions,
    }
  }
  const card = getAuCakeCatalogCards(language).find((candidate) => candidate.slug === slug)
  if (!card) return null
  const operations = DETAIL_OPERATION_COPY[language]

  if (entry.isComingSoonOnly) {
    return {
      id: entry.id,
      slug: entry.slug,
      name: card.name,
      description: card.description,
      features: card.features,
      optionLabel: card.optionLabel,
      priceLabel: card.priceLabel,
      productIds: [],
      defaultProductId: '' as unknown as ProductId,
      gallery: DETAIL_GALLERIES[entry.id] || [],
      isPhotoComingSoon: entry.isPhotoComingSoon,
      isComingSoon: true,
      trustPoints: card.features,
      accordions: operations.accordions,
    }
  }

  return {
    id: entry.id,
    slug: entry.slug,
    name: card.name,
    description: card.description,
    features: card.features,
    optionLabel: card.optionLabel,
    priceLabel: card.priceLabel,
    productIds: entry.productIds,
    defaultProductId: entry.defaultProductId || (entry.productIds[0] as ProductId),
    gallery: DETAIL_GALLERIES[entry.id],
    isPhotoComingSoon: entry.isPhotoComingSoon,
    trustPoints: card.features.slice(0, 3),
    accordions: operations.accordions,
  }
}

export function createCakeDetailSelection(slug: string): CakeDetailSelection | null {
  const entry = getCakeCatalogEntryBySlug(slug)
  if (!entry || !entry.defaultProductId || entry.isComingSoonOnly) return null
  return selectCakeDetailProduct({
    productId: entry.defaultProductId,
    cakeSize: DEFAULT_CAKE_SIZE,
    chocolateExtra: DEFAULT_CHOCOLATE_EXTRA,
    brownieCreamOption: DEFAULT_BROWNIE_CREAM_OPTION,
    chocolateType: DEFAULT_CHOCOLATE_TYPE,
    poundAddon: DEFAULT_POUND_ADDON,
    cupcakeFinish: DEFAULT_CUPCAKE_FINISH,
    chocolateIcingCount: 0,
    vanillaCreamCount: 0,
    partyDecorationCount: 0,
    vanillaCakeSheet: DEFAULT_VANILLA_CAKE_SHEET,
    vanillaCakeFlavor: DEFAULT_VANILLA_CAKE_FLAVOR,
    vanillaCakePointColor: DEFAULT_VANILLA_CAKE_POINT_COLOR,
    individualPackaging: false,
    quantity: 1,
  }, entry.defaultProductId)
}

export function selectCakeDetailProduct(
  selection: CakeDetailSelection,
  productId: ProductId,
): CakeDetailSelection {
  if (marketConfig.market === 'AU' && getChocolateProduct(productId)) {
    return { ...CHOCOLATE_OPTIONS_V1, productId, quantity: normalizeQuantity(selection.quantity) }
  }
  const product = getProductById(productId)
  const poundAddon = normalizePoundAddon(product.id, selection.poundAddon)
  const cupcakeCounts = normalizeCupcakeFinishCounts(
    product.id,
    selection.vanillaCreamCount,
    selection.partyDecorationCount,
  )

  return {
    productId: product.id,
    cakeSize: normalizeCakeSize(product.id, selection.cakeSize),
    chocolateExtra: normalizeChocolateExtra(product.id, selection.chocolateExtra),
    brownieCreamOption: normalizeBrownieCreamOption(product.id, selection.brownieCreamOption),
    poundAddon,
    chocolateType: normalizeReservationChocolateType(product.id, selection.chocolateType, poundAddon),
    chocolateIcingCount: normalizeChocolateIcingCount(product.id, selection.chocolateIcingCount),
    ...(isCupcakeProduct(product.id)
      ? { vanillaCreamCount: 0, partyDecorationCount: 0 }
      : cupcakeCounts),
    cupcakeFinish: normalizeCupcakeFinish(product.id, selection.cupcakeFinish),
    vanillaCakeSheet: normalizeVanillaCakeSheet(product.id, selection.vanillaCakeSheet),
    vanillaCakeFlavor: normalizeVanillaCakeFlavor(product.id, selection.vanillaCakeFlavor),
    ...(isCakePointColorProduct(product.id)
      ? { vanillaCakePointColor: normalizeVanillaCakePointColor(product.id, selection.vanillaCakePointColor) }
      : {}),
    individualPackaging: isIndividualPackagingEligibleProduct(product.id) && selection.individualPackaging === true,
    quantity: normalizeQuantity(selection.quantity, product.id),
  }
}

export type BrownieFinish = 'basic' | 'vanilla-cream' | 'pave-chocolate'

export function selectBrownieFinish(
  selection: CakeDetailSelection,
  finish: BrownieFinish,
): CakeDetailSelection {
  if (finish === 'pave-chocolate') {
    return selectCakeDetailProduct(
      { ...selection, brownieCreamOption: DEFAULT_BROWNIE_CREAM_OPTION },
      'pave-brownie-cheesecake',
    )
  }

  const base = selectCakeDetailProduct(selection, 'brownie-cheesecake')
  return {
    ...base,
    brownieCreamOption: finish === 'vanilla-cream' ? 'fresh-cream' : DEFAULT_BROWNIE_CREAM_OPTION,
  }
}

export function getCakeDetailSelectionTotal(selection: CakeDetailSelection) {
  const chocolate = marketConfig.market === 'AU' && getChocolateProduct(selection.productId)
  if (chocolate) return chocolate.unitPriceCents * normalizeQuantity(selection.quantity) / 100
  if (selection.productId === 'smore-stick') {
    const pricing = calculateSmorePricing(selection.quantity)
    return pricing.finalTotalCents / 100
  }
  const cakeTotal = getReservationPrice(selection.productId, {
    cakeSize: selection.cakeSize,
    chocolateType: selection.chocolateType,
    poundAddon: selection.poundAddon,
    cupcakeFinish: selection.cupcakeFinish,
    brownieCreamOption: selection.brownieCreamOption,
    chocolateIcingCount: selection.chocolateIcingCount,
    vanillaCreamCount: selection.vanillaCreamCount,
    partyDecorationCount: selection.partyDecorationCount,
  }, normalizeQuantity(selection.quantity))
  return cakeTotal + getChocolateExtraPrice(normalizeChocolateExtra(selection.productId, selection.chocolateExtra))
}

export function getCakeDetailSelectionEstimatedTotal(selection: CakeDetailSelection) {
  const productTotal = getCakeDetailSelectionTotal(selection)
  if (!selection.individualPackaging) return productTotal
  const pieces = getIndividualPackagingPieceCount(selection.productId, normalizeQuantity(selection.quantity))
  return productTotal + calculateIndividualPackagingFeeCents(pieces, Math.round(productTotal * 100)) / 100
}
