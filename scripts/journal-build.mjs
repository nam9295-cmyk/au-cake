import { readFile, writeFile, mkdir, readdir, mkdtemp, rm, lstat, rename } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { rolldown } from 'rolldown'
import postcss from 'postcss'
import { loadEnv } from 'vite'
import { seoMarket } from './seo-market.mjs'
import { journalReading, readingHtml } from './journal-relations.mjs'
import { inspectPackage, readPrepared, packageFile } from './journal-import.mjs'
import content from '../src/content/au-public-pages.json' with { type: 'json' }
import home from '../src/content/au-home-v02.json' with { type: 'json' }

const editorialTeam = { name: content.site.brand, path: '/portfolio' }
const project = fileURLToPath(new URL('../', import.meta.url))
const escape = text => String(text ?? '').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll("'",'&#39;')
let chromePromise
const analyticsPromises = new Map()
async function analyticsAsset() {
  const measurementId = loadEnv('production', project, 'VITE_GA_').VITE_GA_MEASUREMENT_ID || ''
  if (!analyticsPromises.has(measurementId)) analyticsPromises.set(measurementId, (async () => {
    const bundle = await rolldown({
      input: join(project, 'src/journal/analytics.ts'),
      platform: 'browser',
      transform: { define: { 'import.meta.env.VITE_GA_MEASUREMENT_ID': JSON.stringify(measurementId) } },
    })
    try {
      const { output } = await bundle.generate({ format: 'iife', codeSplitting: false })
      if (output.length !== 1 || output[0].type !== 'chunk') throw new Error('Unexpected Journal analytics bundle')
      return output[0].code
    } finally { await bundle.close() }
  })())
  return analyticsPromises.get(measurementId)
}
async function chromeRenderer() {
  if (!chromePromise) chromePromise = (async () => {
    const directory = await mkdtemp(join(tmpdir(), 'au-journal-shell-'))
    try {
      const bundle = await rolldown({ input: join(project, 'scripts/journal-shell.tsx'), platform: 'node', transform: { jsx: { runtime: 'automatic' } } })
      const file = join(directory, 'shell.mjs')
      try { await bundle.write({ file, format: 'esm', codeSplitting: false }) } finally { await bundle.close() }
      return (await import(pathToFileURL(file).href)).renderJournalChrome
    } finally { await rm(directory, { recursive: true, force: true }) }
  })()
  return chromePromise
}
function publicEntry(entry) {
  return Object.fromEntries(['id','slug','title','excerpt','locale','publishedAt','updatedAt','cover'].filter(k => entry[k] !== undefined).map(k => [k, entry[k]]))
}
async function shellStyles(preview) {
  const tokens = postcss.parse(await readFile(join(project, 'src/styles/tokens.css'), 'utf8'))
  // A standalone private proof can be viewed before the storefront assets are built.
  const fonts = preview
    ? tokens.nodes.filter(node => node.type === 'atrule' && node.name === 'import').map(node => `${node};`).join('\n')
    : await readFile(join(project, 'src/styles/au-fonts.css'), 'utf8')
  tokens.nodes.filter(node => !(node.type === 'rule' && node.selector === ':root')).forEach(node => node.remove())
  const chrome = postcss.parse(await readFile(join(project, 'src/styles/au-phase1.css'), 'utf8'))
  // Reuse actual AU shell/footer rules, without importing product or global typography into articles.
  chrome.walkRules(rule => { if (!rule.selector.includes('.au-redesign-footer') && rule.selector !== '.app-shell.au-redesign-shell') rule.remove() })
  chrome.walkAtRules(at => { if (!at.nodes?.length) at.remove() })
  chrome.walkComments(node => node.remove())
  return [fonts, tokens.toString(), chrome.toString(), ...await Promise.all(['src/styles/au-navigation.css','src/journal/journal.css','src/styles/au-related-reading.css'].map(path => readFile(join(project, path), 'utf8')))].join('\n')
}

async function commitOutput(stage, outputDirectory) {
  const names = ['journal', 'journal-assets', 'journal.html', 'sitemap.xml']
  const previous = [], installed = []
  await mkdir(outputDirectory, { recursive: true })
  // Refuse unexpected output shapes before moving any known-good files.
  for (const name of names) {
    try {
      const info = await lstat(join(outputDirectory, name))
      if (info.isSymbolicLink() || (name.includes('.') ? !info.isFile() : !info.isDirectory())) throw new Error(`Journal output obstructed: ${name}`)
      previous.push(name)
    } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  const backup = join(stage, '.previous')
  await mkdir(backup)
  const saved = []
  try {
    for (const name of previous) { await rename(join(outputDirectory, name), join(backup, name)); saved.push(name) }
    for (const name of names) { await rename(join(stage, name), join(outputDirectory, name)); installed.push(name) }
  } catch (error) {
    try {
      for (const name of installed) await rm(join(outputDirectory, name), { recursive: true, force: true })
      for (const name of saved) await rename(join(backup, name), join(outputDirectory, name))
    } catch (recoveryError) {
      const failure = new Error(`Journal output restore failed. Previous files retained at ${backup}: ${recoveryError.message}`, { cause: error })
      failure.recoveryPath = stage
      throw failure
    }
    throw error
  }
}
function cover(entry, first = false) {
  if (!entry.cover) return ''
  const c = entry.cover
  return `<img src="${escape(c.src)}" srcset="${c.variants.map(v => `${escape(v.src)} ${v.width}w`).join(', ')}" sizes="${first ? '(max-width: 899px) 100vw, 580px' : '(max-width: 600px) 100vw, (max-width: 959px) 50vw, 380px'}" width="${c.width}" height="${c.height}" alt="${escape(c.alt)}" ${first ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
}
function publicationDate(entry, article = false) {
  if (!entry.publishedAt) return ''
  const date = new Date(entry.publishedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Sydney' })
  return `<p class="journal-publication${article ? ' journal-article-publication' : ''}">${entry.locale === 'ko' ? '발행일' : 'Published'} <time datetime="${escape(entry.publishedAt)}">${escape(date)}</time></p>`
}
const pageSize = 6
const firstPageSize = 1 + pageSize
const indexPath = number => number === 1 ? '/journal' : `/journal/page/${number}`
function indexDescription(stories, offset, total) {
  if (total <= firstPageSize) return home.links.journal.description
  if (stories.length === 1) return `Read “${stories[0].title}”, story ${offset + 1} of ${total} in the verygood Journal.`
  return `Browse stories ${offset + 1}–${offset + stories.length} of ${total}, starting with “${stories[0].title}”.`
}
function storyCard(entry, featured = false) {
  const copy = `<h2>${escape(entry.title)}</h2>${publicationDate(entry)}<p>${escape(entry.excerpt)}</p>`
  return `<article class="journal-card${featured ? ' journal-featured' : ''}"><a href="/journal/${entry.slug}">${cover(entry, featured)}${featured ? '<div>' + copy + '</div>' : copy}</a></article>`
}
function pagination(number, pages) {
  if (pages === 1) return ''
  const links = Array.from({ length: pages }, (_, i) => `<a href="${indexPath(i + 1)}"${i + 1 === number ? ' aria-current="page"' : ''}>${i + 1}</a>`)
  if (number > 1) links.unshift(`<a rel="prev" href="${indexPath(number - 1)}">← Newer stories</a>`)
  if (number < pages) links.push(`<a rel="next" href="${indexPath(number + 1)}">Older stories →</a>`)
  return `<nav class="journal-pagination" aria-label="Journal pages">${links.join(' ')}</nav>`
}
function analyticsConsent(locale) {
  const ko = locale === 'ko'
  return `<aside hidden class="journal-analytics-consent" data-journal-analytics-consent aria-label="${ko ? '분석 쿠키 설정' : 'Analytics preferences'}"><div><strong>${ko ? '사이트 이용 분석' : 'Help us improve the website'}</strong><p>${ko ? '동의하면 Google Analytics로 페이지 방문과 예약 완료 여부만 측정합니다. 이름, 전화번호, 이메일은 전송하지 않습니다.' : 'With your permission, Google Analytics measures page visits and booking completions. We do not send names, phone numbers, or email addresses.'}</p></div><div class="journal-analytics-actions"><button type="button" data-analytics-choice="denied">${ko ? '필수 기능만' : 'Essential only'}</button><button type="button" data-analytics-choice="granted">${ko ? '분석 허용' : 'Allow analytics'}</button></div></aside>`
}
function documentHtml({ entry, listedEntries = [], number = 1, pages = 1, offset = 0, indexScript, title, description, body, shell, shellCss, articleCss, analyticsPath, siteUrl, preview, isArticle }) {
  const journalUrl = siteUrl + home.links.journal.href
  const path = isArticle ? `/journal/${entry.slug}` : indexPath(number)
  const canonical = `${siteUrl}${path}`
  const socialCover = isArticle ? entry.cover : listedEntries.find(article => article.cover)?.cover
  const image = socialCover ? siteUrl + socialCover.src : null
  const schema = {
    '@context': 'https://schema.org',
    description,
    url: canonical,
    inLanguage: entry?.locale || 'en-AU',
    publisher: { '@type': 'Organization', '@id': siteUrl + '/#organization', name: content.site.brand, url: siteUrl },
    ...(image ? { image: [image] } : {}),
    ...(isArticle ? {
      author: { '@type': 'Organization', '@id': siteUrl + '/#organization', name: editorialTeam.name, url: siteUrl + editorialTeam.path },
      '@type': 'BlogPosting', headline: entry.title, mainEntityOfPage: canonical,
      isPartOf: { '@id': journalUrl },
      ...(entry.publishedAt ? { datePublished: entry.publishedAt, dateModified: entry.updatedAt } : {}),
    } : {
      '@type': 'CollectionPage', '@id': canonical, name: 'Journal', isPartOf: { '@id': siteUrl + '/#website' },
    }),
  }
  if (listedEntries.length) {
    schema.mainEntity = {
      '@type': 'ItemList',
      itemListElement: listedEntries.map((article, index) => ({
        '@type': 'ListItem', position: offset + index + 1, name: article.title, url: journalUrl + '/' + article.slug,
      })),
    }
  }
  return `<!doctype html>
<html lang="${escape(entry?.locale || 'en-AU')}"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/png" href="/favicon.png">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}">
<meta name="robots" content="${preview ? 'noindex, nofollow' : 'index, follow'}">
<link rel="canonical" href="${escape(canonical)}">${number > 1 ? `
<link rel="prev" href="${escape(siteUrl + indexPath(number - 1))}">` : ''}${number < pages ? `
<link rel="next" href="${escape(siteUrl + indexPath(number + 1))}">` : ''}
<meta property="og:site_name" content="${escape(content.site.brand)}"><meta property="og:type" content="${isArticle ? 'article' : 'website'}">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:url" content="${escape(canonical)}">
<meta property="og:locale" content="${entry?.locale === 'ko' ? 'ko_KR' : 'en_AU'}">
${image ? `<meta property="og:image" content="${escape(image)}"><meta property="og:image:type" content="image/webp"><meta property="og:image:alt" content="${escape(socialCover.alt)}"><meta property="og:image:width" content="${socialCover.width}"><meta property="og:image:height" content="${socialCover.height}"><meta name="twitter:image" content="${escape(image)}">` : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">
<link rel="alternate" type="application/rss+xml" title="verygood Journal" href="${escape(siteUrl)}/journal/feed.xml">
<link rel="stylesheet" href="${shellCss}">${articleCss ? `<link rel="stylesheet" href="${articleCss}">` : ''}
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<','\\u003c')}</script>
${indexScript ? `<script defer src="${indexScript}"></script>\n` : ''}${analyticsPath ? `<script defer src="${analyticsPath}"></script>` : ''}
</head><body class="journal-site"><div class="app-shell au-redesign-shell">
${shell.header}
${preview ? `<aside class="journal-preview-notice" aria-label="Preview status"><strong>${entry?.source.tool === 'content-review' ? 'Content review' : 'Publication preview'}</strong><p>Local preview. ${entry?.source.tool === 'content-review' ? 'Design, photographs and publication require review. Pencil export compatibility has not been verified.' : 'Source design and web publication are checked separately.'}</p></aside>` : ''}
${body}
${shell.footer}${analyticsPath ? analyticsConsent(entry?.locale) : ''}</div></body></html>`
}

/** Production never reads private workspace. Validate everything before writing output. */
export async function buildJournal({ outputDirectory, sourceDirectory = join(project, 'journal-source'), workspace = join(project, '.journal-workspace'), preview = false, market = seoMarket().market, siteUrl = content.site.url }) {
  if (String(market).toUpperCase() !== 'AU') return { entries: [] }
  if (preview && resolve(outputDirectory).split('/').at(-1) === 'dist') throw new Error('Private previews must not be written to dist')
  const packages = []
  if (preview) packages.push(...await readPrepared(workspace))
  else {
    let directories
    try { directories = await readdir(sourceDirectory, { withFileTypes: true }) } catch (error) { if (error.code !== 'ENOENT') throw error; directories = [] }
    for (const directory of directories.filter(d => d.isDirectory())) {
      const inputDirectory = join(sourceDirectory, directory.name)
      const entry = JSON.parse(await readFile(await packageFile(inputDirectory, 'article.json'), 'utf8'))
      if (entry.status === 'published') packages.push(await inspectPackage({ inputDirectory, publicMode: true }))
      else if (!['draft','archived'].includes(entry.status)) throw new Error('Invalid article status')
    }
  }
  for (const key of ['id','slug']) {
    const values = packages.map(p => p.entry[key])
    if (new Set(values).size !== values.length) throw new Error(`Duplicate article ${key}`)
  }
  packages.sort((a,b) => (Date.parse(b.entry.publishedAt) || 0) - (Date.parse(a.entry.publishedAt) || 0))
  const entries = packages.map(p => p.entry)
  const renderChrome = await chromeRenderer()
  const css = await shellStyles(preview)
  const cssPath = `/journal-assets/shell-${createHash('sha256').update(css).digest('hex').slice(0,12)}.css`
  const analytics = preview ? null : await analyticsAsset()
  const analyticsPath = analytics ? `/journal-assets/analytics-${createHash('sha256').update(analytics).digest('hex').slice(0,12)}.js` : null
  await mkdir(dirname(resolve(outputDirectory)), { recursive: true })
  const stage = await mkdtemp(join(dirname(resolve(outputDirectory)), '.au-journal-build-'))
  let retainStage = false
  async function put(path, data) { const file = join(stage, path); await mkdir(dirname(file), { recursive: true }); await writeFile(file, data) }
  async function page(path, html) {
    await put(`${path}.html`, html)
    await put(`${path}/index.html`, html)
  }
  try {
    await put(cssPath, css)
    if (analyticsPath) await put(analyticsPath, analytics)
    const publicEntries = preview ? [] : entries
    const pages = 1 + Math.max(0, Math.ceil((entries.length - firstPageSize) / pageSize))
    let indexScript
    if (!preview && pages > 1) {
      const bundle = await rolldown({ input: join(project, 'src/journal/index.ts'), platform: 'browser' })
      try {
        const { output } = await bundle.generate({ format: 'iife', minify: true })
        const code = output[0].code
        indexScript = `/journal-assets/index-${createHash('sha256').update(code).digest('hex').slice(0,12)}.js`
        await put(indexScript, code)
      } finally { await bundle.close() }
    }
    let indexCss
    if (entries.length) {
      const styles = await readFile(join(project, 'src/journal/index.css'), 'utf8')
      indexCss = `/journal-assets/index-${createHash('sha256').update(styles).digest('hex').slice(0,12)}.css`
      await put(indexCss, styles)
    }
    for (let number = 1; number <= pages; number++) {
      const first = number === 1
      const offset = first ? 0 : firstPageSize + (number - 2) * pageSize
      const stories = entries.slice(offset, offset + (first ? firstPageSize : pageSize))
      const grid = first ? stories.slice(1) : stories
      const cards = entries.length
        ? `${first ? storyCard(stories[0], true) : ''}<div class="journal-list">${grid.map(entry => storyCard(entry)).join('')}</div>`
        : '<p class="journal-empty">Stories from verygood are on their way.</p><a href="/cakes">Explore our cakes</a>'
      const body = `<main id="journal-main" class="journal-index" data-total="${entries.length}" data-page-size="${pageSize}"><h1>Journal</h1>${cards}${pagination(number, pages)}</main>`
      await page(indexPath(number), documentHtml({
        number, pages, offset, listedEntries: preview ? [] : first ? publicEntries : stories,
        title: first ? 'Chocolate & Cake Journal | verygood chocolate' : `Journal — Page ${number} | verygood chocolate`,
        description: indexDescription(stories, offset, entries.length), body, shell: renderChrome('en-AU'), shellCss: cssPath,
        articleCss: indexCss, indexScript: first ? indexScript : undefined, analyticsPath, siteUrl, preview, isArticle: false,
      }))
    }
    for (const pkg of packages) {
      const { entry } = pkg
      for (const file of pkg.files) await put(file.path, file.data)
      const articleCss = `/journal-assets/${entry.id}/article-${createHash('sha256').update(pkg.css).digest('hex').slice(0,12)}.css`
      await put(articleCss, pkg.css)
      const body = `<nav class="journal-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/journal">Journal</a></nav><main id="journal-main">${publicationDate(entry, true)}<p class="journal-publication journal-article-publication">${entry.locale === 'ko' ? '작성·편집' : 'Written and edited by'} <a href="${editorialTeam.path}">${escape(editorialTeam.name)}</a></p>${pkg.html}${readingHtml('Related Stories & Collections', journalReading(entry.id, publicEntries), escape)}</main><nav class="journal-back" aria-label="Back to Journal"><a href="/journal">← ${entry.locale === 'ko' ? '저널로 돌아가기' : 'Back to Journal'}</a></nav>`
      await page(`/journal/${entry.slug}`, documentHtml({ entry, title: entry.seoTitle || `${entry.title} | verygood chocolate`, description: entry.excerpt, body, shell: renderChrome(entry.locale), shellCss: cssPath, articleCss, analyticsPath, siteUrl, preview, isArticle: true }))
    }
    await put('/journal/catalog.json', JSON.stringify(publicEntries.map(publicEntry), null, 2))
    await put('/journal/feed.xml', `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>verygood Journal</title><link>${escape(siteUrl)}/journal</link><description>Chocolate, cake and gatherings.</description><language>en-AU</language>${publicEntries.map(entry => `<item><title>${escape(entry.title)}</title><link>${escape(siteUrl)}/journal/${entry.slug}</link><guid isPermaLink="true">${escape(siteUrl)}/journal/${entry.slug}</guid><description>${escape(entry.excerpt)}</description><pubDate>${new Date(entry.publishedAt).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`)
    let sitemap
    try { sitemap = await readFile(join(outputDirectory, 'sitemap.xml'), 'utf8') } catch (error) { if (error.code !== 'ENOENT') throw error; sitemap = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>' }
    sitemap = sitemap.replace(/\s*<url>\s*<loc>[^<]*\/journal(?:\/[^<]*)?<\/loc>[\s\S]*?<\/url>/g, '')
    const indexModified = publicEntries.reduce((latest, entry) => Date.parse(entry.updatedAt || entry.publishedAt) > (Date.parse(latest) || 0) ? entry.updatedAt || entry.publishedAt : latest, '')
    const journalUrls = [{ url: `${siteUrl}/journal`, modified: indexModified }, ...publicEntries.map(entry => ({ url: `${siteUrl}/journal/${entry.slug}`, modified: entry.updatedAt || entry.publishedAt }))]
    await put('/sitemap.xml', sitemap.replace('</urlset>', `${preview ? '' : journalUrls.map(({url,modified}) => `<url><loc>${escape(url)}</loc>${modified ? `<lastmod>${escape(modified)}</lastmod>` : ''}</url>`).join('')}</urlset>`))
    await commitOutput(stage, outputDirectory)
    return { entries: entries.map(publicEntry), preview }
  } catch (error) { retainStage = Boolean(error.recoveryPath); throw error }
  finally { if (!retainStage) await rm(stage, { recursive: true, force: true }) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const preview = process.argv.includes('--preview')
  try {
    const { market, siteUrl } = seoMarket()
    const result = await buildJournal({ outputDirectory: resolve(preview ? '.journal-workspace/preview' : 'dist'), preview, market, siteUrl })
    console.log(`Journal: ${result.entries.length} ${preview ? 'private preview' : 'approved published'} articles; market ${market}.`)
  } catch (error) { console.error(`Journal build failed: ${error.message}`); process.exitCode = 1 }
}
