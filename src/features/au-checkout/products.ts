import { RENEWAL_CARDS, type RenewalCard } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import {
  MOCHI_DISPLAY_FLAVOURS, RENEWAL_OFFERS, renewalFinishName, renewalSizeName, renewalProductName,
  type MochiCounts, type RenewalQuote, type RenewalLine, type RenewalSelection,
} from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { Language } from '../../lib/i18n'
import type { Fulfilment } from './model'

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
  if (item.offerId === 'pave-cake' && item.finish === 'fresh-strawberries') return '/products/pave-strawberry-960.webp'
  return extraImages[item.offerId] ?? cardFor(item.offerId)?.image
}

export function options(line: RenewalLine, language: Language) {
  const s = line.selection
  const ko = language === 'ko'
  const details = [renewalSizeName(s.size, language)]
  if (s.chocolateType) details.push(s.chocolateType === 'dark' ? (ko ? '다크' : 'Dark') : (ko ? '밀크' : 'Milk'))
  if (s.finish && (s.finish !== 'basic' || s.size)) details.push(renewalFinishName(s.finish, language))
  if (s.chocolateIcingCount) details.push((ko ? '초콜릿 아이싱 ' : 'Chocolate icing × ') + s.chocolateIcingCount)
  if (s.mode === 'gift-four') details.push(ko ? '4구 선물 상자' : 'Gift box of four')
  if (s.flavourCounts) for (const f of MOCHI_DISPLAY_FLAVOURS) {
    if (s.flavourCounts[f.id]) details.push(f[language] + ' × ' + s.flavourCounts[f.id])
  }
  if (s.individualPackaging) details.push(ko ? '개별 포장' : 'Individually wrapped')
  if (line.discountPercent) details.push(line.discountPercent + (ko ? '% 할인' : '% off'))
  return details.filter(Boolean).join(' · ')
}

export const productLabel = (productId: string, language: Language) =>
  renewalProductName({ productId, productName: RENEWAL_OFFERS[productId].name }, language)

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
