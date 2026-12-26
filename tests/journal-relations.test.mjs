import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { publishedJournalEntries, storefrontReading, journalReading } from '../scripts/journal-relations.mjs'
import { getServiceSeoDefinitions } from '../scripts/services-seo.mjs'

test('storefront references follow the approved article slug and exclude unavailable articles', async t => {
  const root = await mkdtemp(join(tmpdir(), 'journal-reading-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const [id, status, approved] of [['draft-09', 'archived', true], ['draft-15', 'published', false], ['draft-18', 'published', true]]) {
    await mkdir(join(root, id))
    await writeFile(join(root, id, 'article.json'), JSON.stringify({
      id, status, publication: { approved }, slug: 'story-' + id, title: id,
    }))
  }
  const entries = publishedJournalEntries(pathToFileURL(root + '/'))
  assert.deepEqual(entries.map(entry => entry.id), ['draft-18'])
  const links = storefrontReading(entries)
  assert.deepEqual(links['/cakes/pave-chocolate-cake'], [{ href: '/journal/story-draft-18', label: 'draft-18' }])
  assert.deepEqual(links['/chocolates/chocolate-mochi'], [])
})

test('stories link to relevant live siblings once and never to themselves', () => {
  const entries = ['draft-15', 'draft-18'].map(id => ({ id, title: id, slug: id }))
  const links = journalReading('draft-18', entries).map(link => link.href)
  assert.deepEqual(links, ['/journal/draft-15', '/cakes/pave-chocolate-cake', '/cakes/brownie-cheesecake'])
  assert.deepEqual(journalReading('unmapped', entries), [])
})

test('recent guides retain links to AU collections, services and retired season pages', async () => {
  const entries = publishedJournalEntries()
  const links = storefrontReading(entries)
  const services = await getServiceSeoDefinitions('https://example.test')
  for (const [path, numbers] of Object.entries({
    '/cakes/smore-bouquet': [25, 26, 31],
    '/cakes/christmas-gift-set': [31],
    '/cakes/lemon-cake': [25, 28],
    '/cakes/chocolate-cupcakes': [23, 27],
    '/cakes/brownie-cupcakes': [27],
    '/cakes/signature-gateau-au-chocolat': [24],
    '/custom-cakes': [21, 29],
    '/business/events': [23, 29],
  })) {
    for (const number of numbers) {
      const entry = entries.find(e => e.id === 'draft-' + number)
      const href = '/journal/' + entry.slug
      assert.equal(links[path]?.filter(link => link.href === href).length, 1, path + ' → ' + entry.id)
      assert.ok(journalReading(entry.id, entries).some(link => link.href === path), entry.id + ' → ' + path)
      if (!path.startsWith('/cakes/')) {
        const html = services[path].fallbackHtml
        assert.equal(html.split(`href="${href}"`).length - 1, 1, 'static service page ' + path)
      }
    }
  }
  assert.doesNotMatch(services['/business/consulting'].fallbackHtml, /au-related-reading/)
})
