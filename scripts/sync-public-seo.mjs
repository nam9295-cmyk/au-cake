// Refresh the two checked-in AU baselines only on an explicit request.
// Journal URLs are appended to the production sitemap by journal-build, as before.
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { seoMarket } from './seo-market.mjs'

if (seoMarket().market !== 'AU') throw new Error('Only AU has checked-in SEO baselines')
const work = await mkdtemp(join(tmpdir(), 'au-seo-public-'))
try {
  const dist = join(work, 'dist')
  await mkdir(dist)
  await copyFile('index.html', join(dist, 'index.html'))
  execFileSync(process.execPath, [fileURLToPath(new URL('./generate-seo-pages.mjs', import.meta.url))], {
    cwd: work, env: { ...process.env, VITE_MARKET: 'AU' }, stdio: 'inherit',
  })
  for (const name of ['sitemap.xml', 'llms.txt']) await copyFile(join(dist, name), join('public', name))
} finally {
  await rm(work, { recursive: true, force: true })
}
