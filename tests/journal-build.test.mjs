import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, cp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import postcss from 'postcss'
import { parse } from 'parse5'
import { fixture } from './helpers/journal-fixture.mjs'
import { prepareImport } from '../scripts/journal-import.mjs'
import { buildJournal } from '../scripts/journal-build.mjs'

const approval = { approved: true, approvedBy: 'Test fixture only', approvedAt: '2026-01-01T00:00:00Z' }

test('visible dates use first publication in Sydney, matching the original timestamp in SEO and RSS', async t => {
  const publishedAt = '2026-10-30T15:26:03.221Z', updatedAt = '2026-11-01T07:00:00Z'
  const f = await fixture(t, { status: 'published', publishedAt, updatedAt, publication: approval })
  const outputDirectory = join(f.root, 'output'), sourceDirectory = join(f.root, 'source')
  await mkdir(sourceDirectory)
  await cp(f.inputDirectory, join(sourceDirectory, 'one'), { recursive: true })
  await buildJournal({ outputDirectory, sourceDirectory, market: 'AU', siteUrl: 'https://example.com' })
  function times(html) {
    const found = []
    function walk(node) {
      if (node.tagName === 'time') found.push(node)
      for (const child of node.childNodes || []) walk(child)
    }
    walk(parse(html)); return found
  }
  const text = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('')
  const article = await readFile(join(outputDirectory, 'journal/sample-story.html'), 'utf8')
  for (const html of [article, await readFile(join(outputDirectory, 'journal.html'), 'utf8')]) {
    const dates = times(html)
    assert.equal(dates.length, 1, 'readers can see the publication date on both views')
    assert.equal(dates[0].attrs.find(a => a.name === 'datetime').value, publishedAt)
    assert.equal(text(dates[0].parentNode).trim(), 'Published 31 October 2026')
  }
  assert.match(article, /"datePublished":"2026-10-30T15:26:03.221Z"/)
  assert.match(article, /"dateModified":"2026-11-01T07:00:00Z"/)
  assert.match(await readFile(join(outputDirectory, 'journal/feed.xml'), 'utf8'), /<pubDate>Fri, 30 Oct 2026 15:26:03 GMT<\/pubDate>/)
  assert.equal(JSON.parse(await readFile(join(sourceDirectory, 'one/article.json'), 'utf8')).publishedAt, publishedAt)
})

test('production build emits complete article HTML, index, responsive cover, SEO, RSS and sitemap', async t => {
  const f = await fixture(t, { status: 'published', publishedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', publication: approval })
  const outputDirectory = join(f.root, 'output'), sourceDirectory = join(f.root, 'source')
  await mkdir(outputDirectory)
  await mkdir(sourceDirectory)
  await cp(f.inputDirectory, join(sourceDirectory, 'one'), { recursive: true })
  await writeFile(join(outputDirectory, 'sitemap.xml'), '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/cakes</loc></url></urlset>')
  const result = await buildJournal({ outputDirectory, sourceDirectory, market: 'AU', siteUrl: 'https://example.com' })
  assert.equal(result.entries.length, 1)
  const html = await readFile(join(outputDirectory, 'journal/sample-story.html'), 'utf8')
  assert.match(html, /<h1>Sample story<\/h1>/)
  assert.match(html, /Actual readable text/)
  assert.match(html, /canonical" href="https:\/\/example.com\/journal\/sample-story"/)
  assert.match(html, /og:type" content="article"/)
  assert.match(html, /og:image" content="https:\/\/example.com\/journal-assets\//)
  assert.match(html, /"@type":"BlogPosting"/)
  assert.doesNotMatch(html, /type="module"|\/src\/main|id="root"/)
  assert.match(html, /<details[^>]+journal-mobile-menu/)
  assert.match(html, /au-redesign-footer/)
  const index = await readFile(join(outputDirectory, 'journal.html'), 'utf8')
  assert.match(index, /href="\/journal\/sample-story"/)
  assert.match(index, /srcset=/)
  const jsonLd = markup => JSON.parse(markup.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1])
  const collection = jsonLd(index), post = jsonLd(html)
  assert.deepEqual(collection.mainEntity.itemListElement, [
    { '@type': 'ListItem', position: 1, name: post.headline, url: post.url },
  ])
  assert.equal(collection['@id'], post.isPartOf['@id'])
  assert.equal(collection.publisher['@id'], 'https://example.com/#organization')
  assert.equal(post.publisher['@id'], collection.publisher['@id'])
  assert.equal(post.author['@id'], post.publisher['@id'])
  assert.equal(post.author.url, 'https://example.com/portfolio')
  assert.match(html, /Written and edited by <a href="\/portfolio">verygood chocolate<\/a>/)
  assert.equal(post.reviewedBy, undefined)
  assert.ok(index.includes(`property="og:image" content="${post.image[0]}"`))
  assert.match(await readFile(join(outputDirectory, 'journal/feed.xml'), 'utf8'), /<guid isPermaLink="true">https:\/\/example.com\/journal\/sample-story<\/guid>/)
  const sitemap = await readFile(join(outputDirectory, 'sitemap.xml'), 'utf8')
  assert.match(sitemap, /https:\/\/example.com\/cakes/)
  assert.match(sitemap, /https:\/\/example.com\/journal\/sample-story/)
  assert.equal(await readFile(join(outputDirectory, 'journal/sample-story/index.html'), 'utf8'), html)
  const shellFile = (await readdir(join(outputDirectory, 'journal-assets'))).find(name => name.startsWith('shell-'))
  const shellCss = postcss.parse(await readFile(join(outputDirectory, 'journal-assets', shellFile), 'utf8'))
  shellCss.walkRules(rule => assert.doesNotMatch(rule.selector, /(^|,)\s*h[1-6]\b/, 'shared shell must not uppercase or restyle imported headings'))
})

test('default production ignores private workspace and draft assets; unapproved published packages fail before changing output', async t => {
  const f = await fixture(t)
  await prepareImport({ ...f, expectedRevision: 0 })
  const outputDirectory = join(f.root, 'output'), sourceDirectory = join(f.root, 'source')
  await mkdir(outputDirectory)
  await mkdir(sourceDirectory)
  await cp(f.inputDirectory, join(sourceDirectory, 'draft'), { recursive: true })
  await buildJournal({ outputDirectory, sourceDirectory, workspace: f.workspace, market: 'AU', siteUrl: 'https://example.com' })
  assert.doesNotMatch(await readFile(join(outputDirectory, 'journal.html'), 'utf8'), /Sample story/)
  assert.ok((await readdir(join(outputDirectory, 'journal-assets'))).every(name => /^(?:shell-[a-f0-9]{12}\.css|analytics-[a-f0-9]{12}\.js)$/.test(name)))
  const before = await readFile(join(outputDirectory, 'journal.html'))
  await writeFile(join(sourceDirectory, 'draft/article.json'), JSON.stringify({ ...f.entry, status: 'published', publishedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }))
  await assert.rejects(buildJournal({ outputDirectory, sourceDirectory, market: 'AU', siteUrl: 'https://example.com' }), /approv/i)
  assert.deepEqual(await readFile(join(outputDirectory, 'journal.html')), before)
})

test('private preview is noindex, labels unapproved content and excludes drafts from RSS/sitemap', async t => {
  const f = await fixture(t, { cover: null, source: { tool: 'content-review', version: 'markdown-review' } })
  await prepareImport({ ...f, expectedRevision: 0 })
  const outputDirectory = join(f.root, 'preview')
  await buildJournal({ outputDirectory, workspace: f.workspace, preview: true, market: 'AU', siteUrl: 'https://example.com' })
  const html = await readFile(join(outputDirectory, 'journal/sample-story.html'), 'utf8')
  assert.match(html, /noindex, nofollow/)
  assert.match(html, /Content review/)
  assert.match(html, /Pencil/)
  assert.doesNotMatch(await readFile(join(outputDirectory, 'journal/feed.xml'), 'utf8'), /<item>/)
  assert.doesNotMatch(await readFile(join(outputDirectory, 'sitemap.xml'), 'utf8'), /sample-story/)
})

test('KR build creates no Journal page, image, feed or sitemap entry', async t => {
  const f = await fixture(t)
  const outputDirectory = join(f.root, 'kr')
  await mkdir(outputDirectory)
  const result = await buildJournal({ outputDirectory, sourceDirectory: f.inputDirectory, market: 'KR' })
  assert.equal(result.entries.length, 0)
  assert.deepEqual(await readdir(outputDirectory), [])
})

test('output write obstruction preserves the previous article and assets for recovery', async t => {
  const f = await fixture(t, { status: 'published', publishedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', publication: approval })
  const outputDirectory = join(f.root, 'output'), sourceDirectory = join(f.root, 'source')
  await mkdir(sourceDirectory)
  await cp(f.inputDirectory, join(sourceDirectory, 'one'), { recursive: true })
  await buildJournal({ outputDirectory, sourceDirectory, market: 'AU' })
  const before = await readFile(join(outputDirectory, 'journal/sample-story.html'))
  const oldAssets = await readdir(join(outputDirectory, 'journal-assets/sample-story'))
  await rm(join(outputDirectory, 'journal.html'))
  await mkdir(join(outputDirectory, 'journal.html'))
  await writeFile(join(sourceDirectory, 'one/article.json'), JSON.stringify({ ...f.entry, status: 'archived' }))
  await assert.rejects(buildJournal({ outputDirectory, sourceDirectory, market: 'AU' }))
  assert.deepEqual(await readFile(join(outputDirectory, 'journal/sample-story.html')), before)
  assert.deepEqual(await readdir(join(outputDirectory, 'journal-assets/sample-story')), oldAssets)
  await rm(join(outputDirectory, 'journal.html'), { recursive: true })
  await buildJournal({ outputDirectory, sourceDirectory, market: 'AU' })
  assert.doesNotMatch(await readFile(join(outputDirectory, 'journal.html'), 'utf8'), /Sample story/)
})

test('static index partitions stories, preserves global positions and emits enhancement only for a multi-page directory', async t => {
  const f = await fixture(t, { status: 'published', publishedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', publication: approval })
  const outputDirectory = join(f.root, 'output'), sourceDirectory = join(f.root, 'source')
  await mkdir(sourceDirectory)
  const build = () => buildJournal({ outputDirectory, sourceDirectory, market: 'AU', siteUrl: 'https://example.com' })
  const read = path => readFile(join(outputDirectory, path), 'utf8')
  for (let count = 0; count <= 14; count++) {
    if (count) {
      const slug = 'story-' + count
      const directory = join(sourceDirectory, slug)
      await cp(f.inputDirectory, directory, { recursive: true })
      await writeFile(join(directory, 'article.json'), JSON.stringify({ ...f.entry, id: slug, slug }))
    }
    if ([0, 7].includes(count)) {
      await build()
      assert.doesNotMatch(await read('journal.html'), /class="journal-pagination"|index-[a-f0-9]+\.js/)
      assert.equal((await readdir(join(outputDirectory, 'journal-assets'))).some(f => /^index-.*\.js$/.test(f)), false)
      await assert.rejects(read('journal/page/2.html'), { code: 'ENOENT' })
    }
  }
  const { entries } = await build()
  const descriptions = new Set()
  for (const [page, offset, count] of [[1, 0, 7], [2, 7, 6], [3, 13, 1]]) {
    const path = page === 1 ? '/journal' : '/journal/page/' + page
    const html = await read(path + '.html')
    assert.equal(html, await read(path + '/index.html'))
    assert.ok(html.includes(`rel="canonical" href="https://example.com${path}"`))
    assert.equal(html.includes('rel="prev"'), page > 1)
    assert.equal(html.includes('rel="next"'), page < 3)
    assert.equal(html.includes('fetchpriority="high"'), page === 1)
    assert.equal(/<script defer src="\/journal-assets\/index-/.test(html), page === 1)
    const cards = [...html.matchAll(/<article class="journal-card[^"]*"><a href="\/journal\/([^"]+)"/g)]
    assert.deepEqual(cards.map(c => c[1]), entries.slice(offset, offset + count).map(e => e.slug))
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)/)[1])
    const range = count === 1 ? '14' : `${offset + 1}–${offset + count}`
    assert.ok(schema.description.includes(`${range} of 14`))
    assert.ok(schema.description.includes(entries[offset].title))
    assert.ok(html.includes(`name="description" content="${schema.description}"`))
    assert.ok(html.includes(`property="og:description" content="${schema.description}"`))
    descriptions.add(schema.description)
    assert.deepEqual(schema.mainEntity.itemListElement.map(item => item.position), Array.from({ length: page === 1 ? 14 : count }, (_, i) => offset + i + 1))
  }
  assert.equal(descriptions.size, 3)
  assert.doesNotMatch(await read('sitemap.xml'), /\/journal\/page\//)
  assert.doesNotMatch(await read('journal/story-1.html'), /journal-assets\/index-/)
})
