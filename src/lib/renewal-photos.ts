import type { MochiFlavourId } from '../../appwrite-functions/reservation-api/src/au-renewal.js'

export const renewalPhoto = (name: string) => name.startsWith("/") ? name : `/products/renewal-photos/${name}.webp`
export const mochiPhotos: Record<MochiFlavourId, string> = {
  strawberry: 'mochi-straw', green_grape: 'mochi-grape', mango: 'mochi-mango', yakgwa: 'mochi-yakgwa',
  banana: 'mochi-banana', butter_redbean: 'mochi-butter', nama_chocolate: 'mochi-chocolate',
}
export function renewalPhotos(id: string) {
  if (id === "halloween-meringue") return ["/products/halloween-meringue/1.webp", "/products/halloween-meringue/2.webp"]
  if (id === 'pave-chocolate') return ['pave-heart-cutout', '/products/chocolates/pave-heart-100g.png']
  if (id === 'cookies') return ['cookies-hero_v2', 'cookies-lineup1', 'cookies-lineup2']
  if (id === 'brownie-loaf') return ['cheese-pound-hero', 'cheese-pound-cross-section-01', 'cheese-pound-cheese-pound-in-vanilla']
  if (id === 'brownie-cupcakes') return ['cheese-cupcake-hero', 'cheese-cupcake-cheese-cross-section01', 'cheese-cupcake-cheese-cup-on-vanilla']
  if (id === 'mochi') return ['mochi-hero-v2', 'mochi-mochi-7']
  return []
}

export function keepsakeSrcSet(image: string) {
  return `${image.replace('-960.webp', '-480.webp')} 480w, ${image} 960w`
}
