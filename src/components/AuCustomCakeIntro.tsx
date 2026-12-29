import { AuBreadcrumb } from './AuRedesignChrome'
import { auEditorialImages } from '../lib/au-catalog'
import { useAuLanguage } from '../lib/au-language'

const steps = [
  {
    en: ['SEND 3 REFERENCES', 'Prepare three images that express the mood, colours and style you love. Share them with us after your request is received.'],
    ko: ['참고 이미지 3장 준비', '원하시는 분위기, 색감, 스타일이 담긴 사진 3장을 준비해 주세요. 요청 접수 후 공유해 주시면 됩니다.'],
  },
  {
    en: ['TELL US THE OCCASION', 'Tell us about the celebration, your preferred date and the number of guests.'],
    ko: ['기념일과 일정 안내', '어떤 자리인지, 원하시는 픽업 날짜와 예상 인원을 알려주세요.'],
  },
  {
    en: ['WE DESIGN FOR YOU', 'We interpret your inspirations to create an original cake for your occasion.'],
    ko: ['맞춤 디자인 구상', '보내주신 무드를 바탕으로 기념일에 어울리는 오리지널 케이크를 디자인합니다.'],
  },
  {
    en: ['RECEIVE YOUR QUOTE', 'We review your design and availability, then confirm the quote and pick-up details with you.'],
    ko: ['견적 및 픽업 확정', '디자인과 제작 가능 여부를 검토한 뒤 최종 견적과 픽업 안내를 드립니다.'],
  },
] as const

export function AuCustomCakeIntro() {
  const { language, t } = useAuLanguage()
  return <div className="au-redesign-custom-intro" data-au-template="custom">
    <AuBreadcrumb><span>{t('CUSTOM & BESPOKE CAKES', '커스텀 케이크')}</span></AuBreadcrumb>
    <section className="au-redesign-custom-hero">
      <img src={auEditorialImages.custom} alt={t('Custom celebration cakes', '커스텀 기념일 케이크')} width={2160} height={1012} />
      <div><p className="au-redesign-kicker">{t('BESPOKE ATELIER COMMISSIONS', '아틀리에 맞춤 제작')}</p><h1>{t('CUSTOM CAKES', '커스텀 케이크')}</h1>
        <p>{t("For life's most meaningful moments. Individually designed for your celebration's mood and purpose.", '가장 소중한 순간을 위해, 기념일의 분위기와 목적에 맞춰 하나뿐인 케이크를 디자인합니다.')}</p>
        <div className="au-redesign-design-principle"><h2>{t('OUR DESIGN PRINCIPLE', '디자인 원칙')}</h2><p>{t("We do not reproduce another designer's cake exactly. Your references help us understand the mood, colours and style you love, so we can create an original design for you.", '다른 디자이너의 케이크를 그대로 복제하지 않습니다. 보내주신 참고 이미지는 선호하시는 분위기와 색감을 이해하는 데 활용하며, 이를 바탕으로 베리굿만의 오리지널 디자인을 완성합니다.')}</p></div>
        <a className="au-redesign-primary-link" href="#custom-cake-options">{t('START CUSTOM CAKE ENQUIRY →', '커스텀 케이크 요청 시작하기 →')}</a>
        <p className="au-redesign-microcopy">{t('No payment is taken now. Final pricing and availability are confirmed after reviewing your request.', '지금 바로 결제되지 않습니다. 요청 내용을 검토한 뒤 최종 금액과 가능 여부를 안내드립니다.')}</p>
      </div>
    </section>
    <section className="au-redesign-process"><h2>{t('HOW OUR BESPOKE PROCESS WORKS', '맞춤 제작 진행 절차')}</h2><ol>{steps.map((step, index) => {
      const [title, body] = step[language]
      return <li key={step.en[0]}><span>0{index + 1}</span><h3>{title}</h3><p>{body}</p></li>
    })}</ol></section>
    <section className="au-redesign-occasions"><h2>{t('COMMISSIONS BY OCCASION', '기념일별 맞춤 제작')}</h2><div>{[
      [t('BIRTHDAY', '생일'), auEditorialImages.celebration], [t('MILESTONE CELEBRATIONS', '기념일 · 축하'), auEditorialImages.custom],
      [t('WEDDING', '웨딩'), '/products/fresh-strawberry-vanilla-cream-cake-sydney.webp'], [t('CORPORATE EVENT', '기업 행사'), auEditorialImages.craft],
    ].map(([title, image]) => <figure key={title}><img src={image} alt={`${title} — ${t('editorial reference', '참고 이미지')}`} loading="lazy" width={640} height={480} /><figcaption>{title}</figcaption></figure>)}</div></section>
  </div>
}
