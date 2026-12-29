import { RENEWAL_CARDS, type RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import {
  MOCHI_DISPLAY_FLAVOURS, RENEWAL_CONTRACT, RENEWAL_OFFERS, renewalFinishName, renewalSizeName, renewalProductName,
  type MochiCounts, type RenewalQuote, type RenewalLine, type RenewalSelection,
} from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { almondPacks } from '../../lib/almond-packs'
import type { Language } from '../../lib/i18n'
import { cakeImage } from './cake-options'
import { amount, type Fulfilment } from './model'

export const cards = Object.values(RENEWAL_CARDS).flat()
export const cardFor = (id: string) => cards.find(card => card.offers.includes(id))
export const productPath = (card: RenewalCard) => card.id === 'mochi' ? '/cakes/chocolate-mochi' : card.href
export const extraImages: Record<string, string> = {
  'addon-pave': '/products/renewal-photos/extra-pave.webp',
  'addon-cream': '/products/renewal-photos/extra-cream.webp',
  'addon-almond': '/products/chocolates/almond-chocoball.webp',
  'addon-eiffel': '/products/chocolates/eiffel-tower-chocolate.webp',
}

export function photo(item: RenewalSelection) {
  const image = cakeImage(item.offerId, item.finish)
  if (image) return image
  return extraImages[item.offerId] ?? cardFor(item.offerId)?.image
}

export function options(line: RenewalLine, language: Language) {
  const s = line.selection
  const ko = language === 'ko'
  const details = [renewalSizeName(s.size, language)]
  if (s.chocolateType) details.push(s.chocolateType === 'dark' ? (ko ? '다크' : 'Dark') : (ko ? '밀크' : 'Milk'))
  const currentCake = line.policyVersion === RENEWAL_CONTRACT && ['cake','cupcake'].includes(RENEWAL_OFFERS[s.offerId]?.family ?? '')
  if (s.finish && (currentCake || s.finish !== 'basic' || s.size))
    details.push(renewalFinishName(s.finish, language, currentCake ? s.offerId : undefined))
  if (s.chocolateIcingCount) details.push((ko ? '초콜릿 아이싱 ' : 'Chocolate icing × ') + s.chocolateIcingCount)
  if (s.mode === 'gift-four') details.push(ko ? '무료 4구 선물 상자 · 박스당 구성' : 'Free gift box of four · Per box')
  if (s.flavourCounts) for (const f of MOCHI_DISPLAY_FLAVOURS) {
    if (s.flavourCounts[f.id]) details.push(f[language] + ' × ' + s.flavourCounts[f.id])
  }
  if (line.physicalQuantity > line.quantity && !s.mode)
    details.push(ko
      ? `${line.quantity}팩 / ${line.physicalQuantity}개`
      : `${line.quantity} ${line.quantity === 1 ? 'pack' : 'packs'} · ${line.physicalQuantity} ${line.physicalQuantity === 1 ? 'piece' : 'pieces'}`)
  if (s.individualPackaging) details.push((ko ? '개별 포장' : 'Individually wrapped') + ' · ' + amount(line.individualPackagingFeeCents))
  if (s.parentLineId) details.push(ko ? '연결된 추가 상품' : 'Linked extra')
  if (line.discountPercent) details.push(line.discountPercent + (ko ? '% 할인' : '% off'))
  return details.filter(Boolean).join(' · ')
}

const koreanExtras: Record<string, string> = {
  'addon-pave': '파베 초콜릿 · 100g',
  'addon-cream': '생크림 박스 · 100g',
  'addon-almond': '아몬드 초콜릿 · 80g',
  'addon-eiffel': '에펠탑 초콜릿 · 6개입',
}

export function productLabel(item: string | RenewalLine, language: Language) {
  const productId = typeof item === 'string' ? item : item.productId
  const offer = RENEWAL_OFFERS[productId]
  const line = typeof item === 'string' ? { productId, productName: offer.name, policyVersion: RENEWAL_CONTRACT } : item
  const name = renewalProductName(line, language)
  if (offer.sizes) return name
  if (language === 'en') return name
  const card = cardFor(productId)
  if (!card) return name !== offer.name ? name : koreanExtras[productId] ?? name
  if (card.id === 'almond') return card.ko + ' · ' + almondPacks[productId].ko
  if (name !== offer.name) return name
  if (offer.bundle) return card.ko + ' · 5+1'
  if (card.id === 'pave-chocolate' || card.offers.length === 1) return card.ko
  return card.ko + ' · ' + offer.pieces + '개입'
}

// The card API returns the final amount without item details. Keep only
// display labels from the submitted quote when the cart snapshot is cleared.
export function cardCakeLabels(quote: RenewalQuote) {
  const cakes = quote.lines.filter(line => ['cake', 'cupcake'].includes(RENEWAL_OFFERS[line.productId]?.family ?? ''))
  const labels = (language: Language) => cakes.map(line => {
    const { size, finish, chocolateType } = line.selection
    const chocolate = chocolateType === 'dark' ? (language === 'ko' ? '다크' : 'Dark')
      : chocolateType === 'milk' ? (language === 'ko' ? '밀크' : 'Milk') : undefined
    return [productLabel(line, language), renewalSizeName(size, language),
      renewalFinishName(finish ?? 'basic', language, line.productId), chocolate]
      .filter(Boolean).join(' · ') + ' × ' + line.quantity
  })
  return { en: labels('en'), ko: labels('ko') }
}

export function defaultItem(offerId: string, lineId: string): RenewalSelection {
  const offer = RENEWAL_OFFERS[offerId]
  const base = { offerId, lineId, quantity: 1 }
  if (offerId === 'mochi') {
    const flavourCounts = Object.fromEntries(MOCHI_DISPLAY_FLAVOURS.map(f => [f.id, 0])) as MochiCounts
    flavourCounts.nama_chocolate = 1
    return { ...base, mode: 'singles', flavourCounts }
  }
  return { ...base, size: Object.keys(offer.sizes ?? {})[0], finish: 'basic', chocolateType: offer.chocolate ? 'dark' : undefined }
}

export function orderTotal(quote: RenewalQuote | null, state: Fulfilment) {
  const fee = state.mode === 'delivery' ? state.delivery.feeCents : 0
  return (quote?.totalPriceCents ?? 0) + (fee ?? 0)
}

export function removeGroup(lines: RenewalSelection[], id: string) {
  return lines.filter(line => line.lineId !== id && line.parentLineId !== id)
}

export function replaceGroup(lines: RenewalSelection[], group: RenewalSelection[]) {
  const id = group[0].lineId
  const index = lines.findIndex(line => line.lineId === id)
  if (index < 0) return [...lines, ...group]
  const result = removeGroup(lines, id)
  result.splice(index, 0, ...group)
  return result
}
