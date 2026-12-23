import { MOCHI_DISPLAY_FLAVOURS, mochiFlavourName, type MochiFlavourId } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { MOCHI_PUBLIC_INFORMATION } from '../../appwrite-functions/reservation-api/src/au-renewal-seo.js'
import type { Language } from '../lib/i18n'
import { mochiPhotos, renewalPhoto } from '../lib/renewal-photos'
import { formatAudCents } from '../lib/utils'
import { renewalPickupCopy } from '../../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'

const tastingNotes: Record<MochiFlavourId, Record<Language, string>> = {
  nama_chocolate: {
    en: 'Soft handmade mochi gives way to pure, velvety dark couverture ganache.',
    ko: '쫀득한 찹쌀떡 속에 다크 커버춰 가나슈의 깊은 맛을 그대로 담았어요.',
  },
  yakgwa: {
    en: 'A honey-glazed Korean yakgwa pastry crowns a cocoa-dusted pavé mochi.',
    ko: '코코아를 입힌 생초콜릿 모찌 위에 꿀을 머금은 약과를 올렸어요.',
  },
  strawberry: {
    en: 'A whole fresh strawberry brings a bright, juicy centre to the dark ganache.',
    ko: '진한 다크 가나슈 속에 신선한 딸기 한 알을 통째로 넣었어요.',
  },
  green_grape: {
    en: 'Crisp green grapes burst with juice against the dense dark chocolate.',
    ko: '아삭한 청포도의 과즙이 진한 다크 초콜릿과 어우러져요.',
  },
  mango: {
    en: 'Sweet Australian summer mango lends its fragrance to silky dark pavé.',
    ko: '부드러운 다크 파베 속에서 호주 여름 망고의 달콤한 향이 퍼져요.',
  },
  banana: {
    en: 'A slice of fresh banana adds a creamy sweetness to the smooth ganache.',
    ko: '신선한 바나나 한 조각이 부드러운 가나슈에 달콤함을 더해요.',
  },
  butter_redbean: {
    en: 'Sweet red bean paste with whole beans surrounds a cool centre of cultured butter.',
    ko: '알갱이가 살아 있는 달콤한 통팥앙금에 차가운 발효버터를 곁들였어요.',
  },
}

function StoryPhoto({ photo, alt }: { photo: 'flavours' | 'giftbox'; alt: string }) {
  const path = '/products/mochi-detail/' + photo
  return <img src={path + '-480.webp'} srcSet={`${path}-480.webp 480w, ${path}-960.webp 960w`}
    sizes="(max-width: 800px) 100vw, (max-width: 1440px) 50vw, 680px"
    width="960" height="720" alt={alt} loading="lazy" decoding="async" />
}

export function MochiProductStory({ language, pickupArea = "Sydney", pickupAddress }: { language: Language, pickupArea?: string, pickupAddress?: string }) {
  const ko = language === 'ko'
  const [, storage, allergens] = MOCHI_PUBLIC_INFORMATION[language]
  return <div className="mochi-story" lang={language} data-detail-section="product-introduction">
    <section className="mochi-pair">
      <StoryPhoto photo="flavours" alt={ko ? '약과와 망고 생초콜릿 모찌 단면' : 'Yakgwa and mango mochi cut open to show the dark pavé filling'} />
      <div>
        <p className="mochi-eyebrow">{ko ? '아이스크림이 아닌 수제 생초콜릿 모찌' : 'NOT ICE CREAM · HANDMADE PAVÉ MOCHI'}</p>
        <h2>{ko ? '쫀득한 찹쌀떡 속 쇼콜라티에급 다크 파베 생초콜릿' : 'Soft rice cake wrapped around chocolatier-grade dark pavé ganache'}</h2>
        <p>{ko
          ? '시드니 공방에서 직접 만든 찹쌀떡으로 다크 커버춰 초콜릿 가나슈를 감싸요. 냉장 상태에서도 부드럽게 녹는 생초콜릿에 제철 과일과 꿀을 입힌 약과, 고소한 앙버터를 각각 곁들였어요.'
          : 'In our Sydney atelier, we wrap chewy handmade mochi around velvety dark couverture chocolate ganache. The centre melts softly straight from the fridge. Try it with fresh seasonal fruit, honey-glazed Korean yakgwa or sweet red bean and butter.'}</p>
      </div>
    </section>

    <section className="mochi-guide">
      <h2>{ko ? '단면으로 만나는 일곱 가지 맛' : 'Seven flavours, from the inside'}</h2>
      <ul>{MOCHI_DISPLAY_FLAVOURS.map(({ id, priceCents }) => {
        const name = mochiFlavourName(id, language)
        return <li key={id}>
          <img src={renewalPhoto(mochiPhotos[id])} width="1080" height="1012" loading="lazy" decoding="async"
            alt={ko ? name + ' 모찌 단면' : name + ' mochi cross-section'} />
          <h3>{name}</h3>
          <p className="mochi-spec">{formatAudCents(priceCents)} · {id === 'nama_chocolate' ? '80g' : '85g+'}</p>
          <p>{tastingNotes[id][language]}</p>
        </li>
      })}</ul>
    </section>

    <section className="mochi-pair mochi-gifting">
      <StoryPhoto photo="giftbox" alt={ko ? '리본을 두른 4구 선물박스와 오리지널, 딸기 모찌 단면' : 'Four-piece gift box with a burgundy ribbon beside Original and Strawberry mochi'} />
      <div>
        <p className="mochi-eyebrow">{ko ? '단품과 4구 선물박스' : 'SINGLES & FOUR-PIECE GIFT BOXES'}</p>
        <h2>{ko ? '좋아하는 맛 네 개를 한 상자에' : 'Choose four for a gift box'}</h2>
        <p>{ko
          ? '같은 맛을 여러 개 골라도 좋아요. 선택한 네 개의 가격만 결제하시면 선물박스 포장은 무료예요. 단품은 원하는 수량만큼 주문하고 개당 AUD 0.50에 개별포장을 추가할 수 있어요.'
          : 'Mix four flavours or repeat a favourite. You pay only for the four pieces and we include the gift box for free. Order as many singles as you like, with optional individual wrapping at AUD 0.50 each.'}</p>
        <h3>{pickupArea} {ko ? '픽업' : 'pickup'}</h3>
        {pickupAddress && <p>{pickupAddress}</p>}
        <p>{ko ? '준비에 최소 24시간이 필요해요.' : 'Please allow at least 24 hours for preparation.'}</p>
        <p>{renewalPickupCopy(language).hours}</p>
      </div>
    </section>

    <section className="mochi-care">
      <div>
        <h3>{ko ? '보관과 맛있게 드시는 법' : 'Storage & serving'}</h3>
        <p>{storage}</p>
        <p>{ko ? '드시기 전 서늘한 실온에 5분 정도 두면 생초콜릿이 한층 부드럽게 녹아요.' : 'For a silkier melt, leave the mochi at cool room temperature for about 5 minutes before serving.'}</p>
      </div>
      <div>
        <h3>{ko ? '알레르기 안내' : 'Allergens'}</h3>
        <p>{allergens}</p>
      </div>
    </section>
  </div>
}
