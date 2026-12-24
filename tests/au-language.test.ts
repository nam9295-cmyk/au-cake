import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuLanguageProvider } from '../src/components/AuLanguage'
import { AuRedesignHeader } from '../src/components/AuRedesignChrome'
import AuBusinessServicePage from '../src/pages/AuBusinessServicePage'
import KoreaCustomerStoriesPage from '../src/pages/KoreaCustomerStoriesPage'
import { HomeCustomerStories } from '../src/components/CustomerStories'
import { RenewalCollection } from '../src/pages/AuRenewalCatalog'
import type { Language } from '../src/lib/i18n'

function render(language: Language, child: ReactNode) {
  return renderToStaticMarkup(createElement(AuLanguageProvider, {
    language, setLanguage() {}, children: child,
  }))
}
test('shared header exposes the selected language and an accessible compact alternative', () => {
  for (const language of ['en', 'ko'] as const) {
    const html = render(language, createElement(AuRedesignHeader, { cartItemCount: 2 }))
    assert.match(html, new RegExp(`lang="${language}" aria-pressed="true"`))
    assert.match(html, /aria-label="Language \/ 언어"/)
    assert.match(html, language === 'en' ? /한국어로 보기/ : /영어로 보기/)
    assert.match(html, language === 'en' ? /aria-label="Cart with 2 items"/ : /aria-label="장바구니 2개"/)
    assert.match(html, /href="\/business"/)
    assert.match(html, /href="https:\/\/www\.instagram\.com\/verygood_syd\/"/)
  }
})
test('service language changes copy without changing photographs, contact or destination links', () => {
  for (const [slug, headline] of [
    ['events', '함께 나누는 자리를 위한 디저트.'],
    ['cafe-supply', '카페를 위한 디저트 컬렉션.'],
    ['consulting', '메뉴에서 시작되는 고객 경험.'],
  ]) {
    const en = render('en', createElement(AuBusinessServicePage, { slug }))
    const ko = render('ko', createElement(AuBusinessServicePage, { slug }))
    assert.ok(ko.includes(headline), `${slug} has a Korean heading`)
    assert.deepEqual([...ko.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]),
      [...en.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]))
  }
})
test('Korean customer stories display preserved original reviews and localized archive controls', () => {
  const en = render('en', createElement(HomeCustomerStories))
  const ko = render('ko', createElement(HomeCustomerStories))
  assert.match(en, /GOOD WORDS, SHARED\./)
  assert.match(ko, /고객이 전하는 이야기/)
  assert.match(ko, /후기 전체 보기/)
  assert.match(ko, /Baemin · Korea/)
  assert.doesNotMatch(ko, /au-story-mobile-excerpt/)
  assert.match(render('ko', createElement(KoreaCustomerStoriesPage)), /후기 검색/)
})
test('AU category follows the existing language while keeping actual catalogue prices and routes', () => {
  const en = render('en', createElement(RenewalCollection, { category: 'cakes' }))
  const ko = render('ko', createElement(RenewalCollection, { category: 'cakes' }))
  assert.match(en, /Signature Chocolate Gâteau/)
  assert.match(ko, /시그니처 초콜릿 갸또/)
  assert.equal(en.match(/data-au-product=/g)?.length, 2)
  assert.match(en, /6 from A\$31/)
  const prices = ['A$75', 'A$45', 'A$31', 'A$82', 'A$58']
  for (const html of [en, ko]) assert.deepEqual(html.match(/A\$\d+/g), prices)
  assert.deepEqual([...en.matchAll(/href="([^"]+)"/g)].map(m => m[1]),
    [...ko.matchAll(/href="([^"]+)"/g)].map(m => m[1]))
})
