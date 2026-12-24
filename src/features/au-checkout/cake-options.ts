import { RENEWAL_OFFERS, decodeRoundFinish, renewalFinishName } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import type { CakeStyle } from '../../../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import { gateauFinishes, paveImageSource } from '../../lib/au-pave-presentation'
import { renewalPhotos, renewalPhoto } from '../../lib/renewal-photos'
import strawberryImages from '../../lib/strawberry-cake-images.json'
import type { Language } from '../../lib/i18n'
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

export function cakeImage(id: string, finish = 'basic'): string | undefined {
  if (id === 'pave-cake' && Object.hasOwn(gateauFinishes, finish)) return paveImageSource(gateauFinishes[finish]).src
  if (id === 'brownie-whole') {
    if (finish === 'vanilla-fresh-cream-strawberries') return strawberryImages['basque-cream-strawberry'].src
    return '/products/details/brownie-cheesecake/' + (finish === 'vanilla-fresh-cream' ? 'edition-02-880' : 'hero-1080') + '.webp'
  }
  if (id === 'brownie-loaf') return renewalPhoto(renewalPhotos(id)[finish === 'basic' ? 0 : 2])
  return Object.hasOwn(finishPhotos, id) && Object.hasOwn(finishPhotos[id], finish) ? finishPhotos[id][finish] : undefined
}

export function stylePrice(style: CakeStyle, language: Language) {
  const price = 'A$' + style.cents / 100
  if (language === 'ko') return (style.pieces > 1 ? style.pieces + '개입 ' : '') + price + '부터'
  return (style.pieces > 1 ? style.pieces + ' from ' : 'From ') + price
}

export function finishLabel(id: string, finish: string, language: Language) {
  if (RENEWAL_OFFERS[id]?.sizes) return renewalFinishName(finish, language, id)
  if (finish === 'basic') return language === 'ko' ? '클래식' : 'Classic'
  if (finish === 'vanilla-fresh-cream') return language === 'ko' ? '바닐라 생크림' : 'Vanilla Whipped Cream'
  return renewalFinishName(finish, language)
}

export function roundChoice(id: string, finish: string) {
  try { return decodeRoundFinish(id, finish) } catch { return null }
}

export type BoxChoices = Record<string, { quantity: number; finish: string; packaging: boolean }>

// Two separately priced boxes must not appear as a single-offer link.
export function mixedBoxes(ids: string[], query: URLSearchParams): BoxChoices | null {
  const values = query.getAll('box')
  if (values.length !== 2) return null
  const boxes: BoxChoices = {}
  for (const value of values) {
    const fields = value.split(':')
    const [pieces, finish, count, wrap] = fields
    const id = ids.find(id => String(RENEWAL_OFFERS[id].pieces) === pieces)
    if (fields.length !== 4 || !id || boxes[id] || !/^[1-5]$/.test(count) || !/^[01]$/.test(wrap)
      || !Object.hasOwn(RENEWAL_OFFERS[id].finishes ?? {}, finish)) return null
    boxes[id] = { quantity: Number(count), finish, packaging: wrap === '1' }
  }
  return boxes
}
