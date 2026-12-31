import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { seoMarket } from '../scripts/seo-market.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))

function publicSnapshot(dir) {
  const snapshot = {}
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    snapshot[file.slice(dir.length)] = createHash('sha256').update(readFileSync(file)).digest('hex')
  }
  return snapshot
}

test('AU and KR production builds isolate static SEO and leave public files alone', { timeout: 240_000 }, async t => {
  // Build in the same temporary directory twice to detect leftover routes from the first market.
  const root = await mkdtemp(join(tmpdir(), 'market-seo-build-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const path of ['package.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', 'vite.config.ts', 'index.html']) {
    await copyFile(join(project, path), join(root, path))
  }
  for (const path of ['src', 'scripts', 'public']) await cp(join(project, path), join(root, path), { recursive: true })
  for (const path of ['appwrite-functions', 'journal-source']) await symlink(join(project, path), join(root, path), 'dir')
  // Keep TypeScript and Vite caches inside the temporary build, even during parallel runs.
  await mkdir(join(root, 'node_modules'))
  for (const dep of readdirSync(join(project, 'node_modules'))) {
    if (dep === '.bin' || !dep.startsWith('.')) await symlink(join(project, 'node_modules', dep), join(root, 'node_modules', dep))
  }

  const dist = join(root, 'dist')
  const get = path => readFileSync(join(dist, path), 'utf8')
  const env = { ...process.env, VITE_KR_SITE_URL: 'https://kr-cake.test' }
  delete env.NODE_TEST_CONTEXT // A nested node --test otherwise skips the account checks.
  const run = (cmd, args, market) => execFileSync(cmd, args, {
    cwd: root, encoding: 'utf8', env: { ...env, VITE_MARKET: market }, stdio: 'pipe',
  })
  const directory = join(root, 'public')
  // Catch attempted writes even when the generated baselines already match git.
  for (const name of ['sitemap.xml', 'llms.txt']) await writeFile(join(directory, name), 'source file sentinel')
  const initial = publicSnapshot(directory)
  for (const market of ['AU', 'KR']) {
    run('npm', ['run', 'build'], market)
    assert.deepEqual(publicSnapshot(directory), initial, market + ' build changed public files')
    const accountTests = run(process.execPath, ['--test', '--test-reporter=tap', join(project, 'tests/customer-account-static.test.mjs')], market)
    assert.match(accountTests, /# pass [1-9]\d*\b/)
    const sitemap = get('sitemap.xml')
    const llms = get('llms.txt')
    assert.equal(get('cakes/custom-cake.html'), get('cakes/custom-cake/index.html'))
    for (const photo of ['mochi-yakgwa', 'mochi-mango', 'mochi-mochi-7']) {
      assert.equal(existsSync(join(dist, 'products/renewal-photos', photo + '.webp')), market === 'AU', photo)
    }
    if (market === 'AU') {
      const files = readdirSync(dist, { recursive: true }).filter(file => /\.(html|js|json|xml|txt)$/i.test(file))
      assert.ok(files.some(file => file.endsWith('.js')) && files.includes('llms.txt'))
      const retired = /14(?:\/|%2F|%252F)108|Bundil|Pulse(?:\s|\+|%20)*-(?:\s|\+|%20)*Melrose|bSVbF8M5BCdxJeDRA|11kq00n62q/i
      assert.deepEqual(files.filter(file => retired.test(get(file))), [], 'private pickup directions in public AU build')
      assert.deepEqual(readdirSync(join(dist, 'products/mochi-detail')).sort(),
        ['flavours-480.webp', 'flavours-960.webp', 'giftbox-480.webp', 'giftbox-960.webp'])
      assert.match(get('chocolates/chocolate-mochi.html'), /Seven Chocolate Mochi flavours/)
      for (const file of ['complete.html', 'class-complete.html']) {
        assert.match(get(file), /Booking Summary/)
        assert.doesNotMatch(get(file), /request (?:has been )?received/i)
      }
      assert.match(get('index.html'), /"@type":"PostalAddress"/)
      assert.match(get('index.html'), /"streetAddress":"108 Reserve Road"/)
      assert.match(llms, /108 Reserve Road, Artarmon NSW 2064/)
      assert.match(get('index.html'), /"hasMap":"https:\/\//)
      assert.match(llms, /https:\/\/www\.google\.com\/maps|https:\/\/maps\.app\.goo\.gl/)
      assert.match(llms, /Yakgwa Pavé Chocolate.*8\.50/)
      assert.match(llms, /Mango Pavé Chocolate.*9\.00/)
      assert.match(get('cakes/custom-cake.html'), /rel="canonical" href="https:\/\/au\.verygood-chocolate\.com\/cakes\/custom-cake"/)
      assert.match(sitemap, /\/journal\//)
      assert.match(llms, /\/journal\/feed\.xml/)
      assert.match(get('journal.html'), /<article/)
      assert.match(get('cakes/halloween-meringue.html'), /Halloween Meringue Pops/)
      for (const path of ['keepsakes', 'keepsakes/hogirl-keyring', 'keepsakes/cotton-pouch']) {
        assert.ok(get(path + '.html').includes('rel="canonical" href="https://au.verygood-chocolate.com/' + path + '"'))
        assert.ok(sitemap.includes('/' + path + '</loc>'))
        assert.ok(llms.includes('https://au.verygood-chocolate.com/' + path))
      }
      for (const id of ['cotton-pouch', 'hogirl-keyring']) {
        const assets = readdirSync(join(dist, 'products/keepsakes', id))
        assert.equal(assets.filter(name => name.endsWith('.webp')).length, 8)
        assert.equal(assets.includes('loop.mp4'), id === 'hogirl-keyring')
      }
      assert.match(get('cakes/dot-cake.html'), /Dot Cake · Box of 12/)
      assert.match(sitemap, /\/cakes\/dot-cake<\/loc>/)
      assert.match(llms, /Dot Cake · Single: AUD 6\.50/)
      assert.deepEqual(readdirSync(join(dist, 'products/dot-cake')).sort(),
        ['inside', 'studio-1', 'studio-6', 'studio-12', 'studio-box']
          .flatMap(name => [480, 960].map(width => `${name}-${width}.webp`)).sort())
      const ended = get('cakes/christmas-gift-set.html')
      assert.equal(ended, get('cakes/christmas-gift-set/index.html'))
      assert.match(ended, /Christmas Gift Set/)
      assert.match(ended, /name="robots" content="noindex, nofollow"/)
      assert.match(ended, /season.*ended/i)
      assert.doesNotMatch(ended, /"offers"|"Product"|InStock|Add to bag|\/products\/christmas-gift-set/i)
      assert.doesNotMatch(sitemap, /\/cakes\/christmas-gift-set/)
      assert.doesNotMatch(llms.split('## Journal articles')[0], /christmas-gift-set|Christmas Gift Set/i)
      assert.equal(existsSync(join(dist, 'products/christmas-gift-set')), false)
      continue
    }
    const html = readdirSync(dist, { recursive: true }).filter(path => path.endsWith('.html'))
    assert.ok(html.includes('index.html') && html.includes('reserve.html') && html.includes('404.html'))
    for (const file of [...html, 'robots.txt', 'sitemap.xml', 'llms.txt']) {
      assert.doesNotMatch(get(file), /au\.verygood-chocolate\.com|Sydney|\bAUD\b|Melrose Park|Artarmon|Reserve Road|PostalAddress|streetAddress|hasMap|\bJournal\b|en-AU|christmas-gift-set|Christmas Gift Set|크리스마스 선물세트|dot-cake|Dot Cake|닷케이크|keepsakes|hogirl-keyring|cotton-pouch|chocolate-mochi|mochi-detail|Yakgwa Pavé|Mango Pavé/i, file)
    }
    for (const name of ['journal', 'journal-assets', 'journal.html', 'chocolates.html', 'portfolio.html', 'cakes/christmas-gift-set.html', 'products/christmas-gift-set', 'cakes/dot-cake.html', 'products/dot-cake', 'keepsakes', 'keepsakes.html', 'products/keepsakes', 'products/mochi-detail', 'chocolates/chocolate-mochi.html']) {
      assert.equal(existsSync(join(dist, name)), false, name)
    }
    assert.match(sitemap, /<loc>https:\/\/kr-cake\.test<\/loc>/)
    assert.match(llms, /https:\/\/kr-cake\.test\/cakes/)
    assert.match(get('robots.txt'), /Sitemap: https:\/\/kr-cake\.test\/sitemap\.xml/)
    assert.match(get('index.html'), /<html lang="ko-KR">/)
    assert.match(get('reserve.html'), /noindex, nofollow/)
  }

  // The opt-in command refreshes only the AU source copies, even after a KR build.
  run('npm', ['run', 'seo:sync-public'], 'AU')
  assert.match(readFileSync(join(directory, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/au\.verygood-chocolate\.com<\/loc>/)
  assert.match(readFileSync(join(directory, 'llms.txt'), 'utf8'), /\/journal\/feed\.xml/)
  assert.match(get('sitemap.xml'), /https:\/\/kr-cake\.test/)
})

test('market resolution reads Vite mode files and respects explicit overrides', async t => {
  const root = await mkdtemp(join(tmpdir(), 'market-seo-env-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, '.env.production'), 'VITE_MARKET=au\n')
  const previous = { ...process.env }
  t.after(() => {
    for (const key of ['VITE_MARKET', 'VITE_KR_SITE_URL']) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  })
  delete process.env.VITE_MARKET
  assert.equal(seoMarket('production', root).market, 'AU')
  process.env.VITE_MARKET = 'kr'
  process.env.VITE_KR_SITE_URL = 'https://au.verygood-chocolate.com'
  assert.throws(() => seoMarket('production', root), /dedicated HTTPS origin/)
})
