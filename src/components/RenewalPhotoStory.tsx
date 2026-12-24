import { useState } from 'react'
import type { Language } from '../lib/i18n'
import { ProductPhoto } from './ProductOptionControls'
import { renewalPhoto, renewalPhotos } from "../lib/renewal-photos"
export function RenewalPhotoGallery({ id, title, initial = 0 }: { id: string; title: string; initial?: number }) {
  const [active, setActive] = useState(initial)
  const photos = renewalPhotos(id)
  return <div className="au-pave-gallery renewal-upload-gallery">
    <ProductPhoto src={renewalPhoto(photos[active])} label={`${title} · ${active + 1}`} />
    <div className="au-pave-thumbnails">{photos.map((photo, index) => <button key={photo} type="button" aria-label={`Photo ${index + 1}`} aria-pressed={active === index} onClick={() => setActive(index)}>
      <img src={renewalPhoto(photo)} alt="" width="100" height="100" />
    </button>)}</div>
  </div>
}
export function RenewalPhotoStory({ id, language }: { id: string; language: Language }) {
  const ko = language === 'ko'
  if (id === 'christmas-gift-set') return <section className="renewal-short-story" data-detail-section="product-introduction">
    <h2>{ko ? '실제 포장 사진' : 'Real packaging & batch photos'}</h2>
    <div className="renewal-short-story-grid">{[
      ['Two festive cupcakes and almond chocolate inside the gift box', '아몬드 초코볼과 컵케이크 두 개가 담긴 선물세트'],
      ['Mint and coral buttercream with Christmas toppers', '민트·코랄 버터크림과 크리스마스 장식'],
      ['A postcard and treats in a windowed kraft box', '엽서와 디저트를 담은 창문 크라프트 박스'],
      ['A batch of individually boxed Christmas gifts', '개별 포장한 크리스마스 선물세트 여러 상자'],
    ].map(([en, kr], index) => {
      const photo = `/products/christmas-gift-set/real-${index + 1}`
      return <figure key={photo}>
        <img src={photo + '-480.webp'} srcSet={`${photo}-480.webp 480w, ${photo}-960.webp 960w`}
          width="480" height="639" sizes="(max-width: 1440px) 50vw, 640px" loading="lazy" alt={ko ? kr : en} />
      </figure>
    })}</div>
  </section>
  if (id === 'smore-bouquet') return <section className="renewal-short-story" data-detail-section="product-introduction">
    <h2>{ko ? '손에 든 부케의 크기' : 'The bouquets in hand'}</h2>
    <div className="renewal-short-story-grid">{[1, 3].map(sticks => {
      const photo = `/products/smore-bouquet/real-${sticks}`
      const label = ko ? `${sticks}개입 부케` : `${sticks}-stick bouquet`
      return <figure key={sticks}>
        <img src={photo + '-480.webp'} srcSet={`${photo}-480.webp 480w, ${photo}-960.webp 960w`}
          width="480" height="639" sizes="(max-width: 1440px) 50vw, 640px" loading="lazy" alt={ko ? `손에 든 ${label}` : `A hand holding the ${label}`} />
        <figcaption>{label}</figcaption>
      </figure>
    })}</div>
  </section>
  const photos = renewalPhotos(id)
  if (!photos.length || !['brownie-loaf', 'brownie-cupcakes'].includes(id)) return null
  const loaf = id === 'brownie-loaf'
  return <section className="renewal-short-story au-pave-story" data-detail-section="product-introduction">
    <h2>{ko ? '브라우니와 바스크 치즈케이크를 함께' : 'Brownie meets Basque cheesecake'}</h2>
    <p>{ko ? (loaf ? '진한 브라우니 위에 부드러운 바스크 치즈케이크. 원하는 두께로 잘라 나누는 로프 케이크입니다.' : '브라우니와 바스크 치즈케이크를 하나씩 즐기는 컵케이크. 6개 또는 12개 박스로 선택하세요.') : (loaf ? 'A brownie base beneath smooth Basque cheesecake, in a loaf to slice and share.' : 'Brownie and Basque cheesecake in individual cupcakes. Choose a box of six or twelve.')}</p>
    <div className="renewal-short-story-grid">
      <figure><ProductPhoto src={renewalPhoto(photos[1])} label={ko ? '브라우니와 치즈케이크 단면' : 'Brownie and cheesecake layers'} /><figcaption>{ko ? '두 가지 층을 한 입에' : 'Two layers in every bite'}</figcaption></figure>
      <figure><ProductPhoto src={renewalPhoto(photos[2])} label={ko ? '바닐라 생크림 옵션' : 'Vanilla fresh cream finish'} /><figcaption>{ko ? '취향에 따라 바닐라 생크림을 더하세요.' : 'Choose vanilla fresh cream for a finishing touch.'}</figcaption></figure>
    </div>
  </section>
}

export function SixPackPhoto({ src, label }: { src: string; label: string }) {
  return <div className="renewal-option-photo renewal-six-pack" role="img" aria-label={label}>
    {Array.from({ length: 6 }, (_, index) => <img key={index} src={src} alt="" aria-hidden="true" className={`renewal-pack-copy renewal-pack-copy-${index}`} loading="lazy" />)}
  </div>
}
