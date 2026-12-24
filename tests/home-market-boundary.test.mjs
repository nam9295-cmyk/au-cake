import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { rolldown } from 'rolldown'
import postcss from 'postcss'

const baseline = '9510e77ff2d0d5dff29fe868a2c09d5dd6db90de'

async function renderHome(market, original = false, appShell = false) {
  const directory = await mkdtemp(join(tmpdir(), 'home-market-'))
  const bundle = await rolldown({
    input: 'home-render-test', platform: 'node',
    transform: { jsx: { runtime: 'automatic' }, define: { 'import.meta.env': JSON.stringify({ VITE_MARKET: market }) } },
    plugins: [{
      name: 'home-render-test',
      resolveId(id) { if (id === 'home-render-test') return resolve('home-render-test.ts') },
      load(id) {
        if (appShell && id.endsWith('/home-render-test.ts')) return `
          import React from 'react';
          import { renderToStaticMarkup } from 'react-dom/server';
          import App from './src/App';
          import { CartProvider } from './src/CartProvider';
          globalThis.window = { location: new URL('https://example.test/'), localStorage: { getItem() { return null } } };
          console.log(renderToStaticMarkup(React.createElement(CartProvider, null, React.createElement(App))));
        `
        if (id.endsWith('/home-render-test.ts')) return `
          import React from 'react';
          import { renderToStaticMarkup } from 'react-dom/server';
          import { HomePage } from './src/pages/HomePage';
          console.log(renderToStaticMarkup(React.createElement(HomePage, {
            navigate() {}, navigateToCake() {}, language: '${market === 'KR' ? 'ko' : 'en'}',
            setLanguage() {}, cartItemCount: 2
          })));
        `
        if (original && id.endsWith('/src/pages/HomePage.tsx')) {
          return execFileSync('git', ['show', `${baseline}:src/pages/HomePage.tsx`], { encoding: 'utf8' })
        }
        if (/\.(png|jpg|webp|svg)$/.test(id)) return 'export default "test-image"'
      },
    }],
  })
  try {
    const file = join(directory, 'render.mjs')
    await bundle.write({ dir: directory, entryFileNames: 'render.mjs', format: 'esm', codeSplitting: appShell })
    return execFileSync(process.execPath, [file], {
      encoding: 'utf8', env: { ...process.env, VITE_MARKET: market },
    }).trim()
  } finally {
    await bundle.close()
    await rm(directory, { recursive: true, force: true })
  }
}

test('AU renders the editorial home, product tabs and redesign navigation', async () => {
  const html = await renderHome('AU', false, true)
  assert.match(html, /class="home-redesign-wrap au-home-v02"/)
  assert.match(html, /class="au-v02-header rd-header"/)
  assert.match(html, />Cakes</)
  assert.match(html, /Chocolate &amp; Bites/)
  assert.match(html, /Gifts &amp; Extras/)
  assert.match(html, /class="rd-footer au-v02-footer"/)
  assert.doesNotMatch(html, /class="site-footer-tiger"|class="site-footer"|class="announcement-ticker"/)
})

test('KR still renders its illustrated footer in the home shell', async () => {
  const html = await renderHome('KR', false, true)
  assert.match(html, /class="site-footer-tiger"/)
  assert.doesNotMatch(html, /au-v02-footer/)
})

test('AU Hero provides responsive first-frame artwork before video playback is available', async () => {
  const html = await renderHome('AU')
  const hero = html.match(/<section class="rd-hero"[\s\S]*?<\/section>/)?.[0]
  assert.ok(hero)
  assert.match(hero, /<picture/)
  assert.match(hero, /media="\(max-width: 768px\)"[^>]*srcSet="\/redesign\/hero\/cake-mobile-8s.webp"/)
  assert.match(hero, /src="\/redesign\/hero\/cake-desktop.webp"/)
  assert.match(hero, /alt="Chocolate cake with a cut slice"/)
  assert.doesNotMatch(hero, /53935\.jpg|<video/)
  const kr = await renderHome('KR')
  assert.doesNotMatch(kr, /\/redesign\/hero\/|rd-hero-video/)
})

test('KR renders exactly the pre-redesign home, with carousel and no AU editorial DOM', async () => {
  const actual = await renderHome('KR')
  const previous = await renderHome('KR', true)
  assert.doesNotMatch(actual, /home-redesign-wrap|class="rd-/)
  assert.match(actual, /hero-carousel-arrow-next/)
  assert.match(actual, /home-brand-curtain/)
  assert.equal(actual, previous)
})

test('every AU redesign CSS selector requires an AU-only shell, including footer and announcement overrides', () => {
  const css = postcss.parse(readFileSync('src/styles/au-redesign.css', 'utf8'))
  let rules = 0
  css.walkRules((rule) => {
    for (const selector of rule.selectors) {
      assert.ok(selector.includes('.au-home-shell'), `Unscoped selector: ${selector}`)
      rules++
    }
  })
  assert.ok(rules > 0)
})
