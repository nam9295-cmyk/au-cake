import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { gateauFinishes, paveGallery, paveImageSource, type PaveImageKey } from '../lib/au-pave-presentation'
import { DetailPhoto } from './AuDetailGallery'

export function PavePhoto({ image, sizes, priority = false }: { image: PaveImageKey; sizes: string; priority?: boolean }) {
  const source = paveImageSource(image)
  return <DetailPhoto image={{ ...source, variants: [480, 960].map((width) => ({ src: source.src.replace('-960.webp', `-${width}.webp`), width, bytes: 0 })) }}
    alt={source.alt} sizes={sizes} priority={priority} />
}

export function AuPaveGallery({ mini = false, strawberries = false, finish, referenceLabel = 'Reference image', fulfilmentLabel = 'SYDNEY PICKUP' }: {
  finish?: string
  referenceLabel?: string
  mini?: boolean
  strawberries?: boolean
  fulfilmentLabel?: string
}) {
  const lead = finish && Object.hasOwn(gateauFinishes, finish) ? gateauFinishes[finish] : strawberries ? 'strawberry' : 'hero'
  const reference = lead !== 'hero' && lead !== 'strawberry'
  const gallery: readonly PaveImageKey[] = reference ? [lead] : lead === 'strawberry' ? [lead, ...paveGallery] : mini ? ['mini', ...paveGallery] : paveGallery
  const [active, setActive] = useState(0)
  const touchStart = useRef<number | null>(null)
  const rotate = (step: number) => setActive((index) => (index + step + gallery.length) % gallery.length)
  return <div className="au-pave-gallery" aria-label="Signature Gâteau">
    <div className="au-pave-gallery-main"
      onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null }}
      onTouchCancel={() => { touchStart.current = null }}
      onTouchEnd={(event) => {
        if (touchStart.current !== null) {
          const distance = touchStart.current - event.changedTouches[0].clientX
          if (Math.abs(distance) > 45) rotate(distance > 0 ? 1 : -1)
        }
        touchStart.current = null
      }}>
      <PavePhoto image={gallery[active]} sizes="(max-width: 767px) 100vw, (max-width: 1099px) calc(100vw - 64px), 50vw" priority />
      <div className="au-pave-photo-labels"><span>SIGNATURE GÂTEAU</span><span>{fulfilmentLabel}</span></div>
      {!reference && <><button className="au-pave-prev" type="button" aria-label="Previous product photo" onClick={() => rotate(-1)}><ChevronLeft size={18} /></button>
      <button className="au-pave-next" type="button" aria-label="Next product photo" onClick={() => rotate(1)}><ChevronRight size={18} /></button></>}
    </div>
    {reference ? <small className="cake-reference">{referenceLabel}</small> : <div className="au-pave-thumbnails" aria-label="Choose a product photo">
      {gallery.map((image, index) => <button key={image} type="button" aria-label={`Photo ${index + 1}`} aria-pressed={index === active} onClick={() => setActive(index)}>
        <PavePhoto image={image} sizes="120px" />
      </button>)}
    </div>}
    <span className="au-pave-image-status" aria-live="polite">Photo {active + 1} of {gallery.length}</span>
  </div>
}
