import { loadEnv } from 'vite'
import au from '../src/content/au-public-pages.json' with { type: 'json' }
import kr from '../src/content/kr-seo.json' with { type: 'json' }

// Match the storefront default. Process variables take precedence over Vite's .env files.
export function seoMarket(mode = 'production', root = process.cwd()) {
  const env = loadEnv(mode, root, 'VITE_')
  const market = (env.VITE_MARKET || 'KR').toUpperCase() === 'AU' ? 'AU' : 'KR'
  if (market === 'AU') return { market, siteUrl: au.site.url, brand: au.site.brand }
  const origin = new URL(env.VITE_KR_SITE_URL || kr.url)
  if (origin.protocol !== 'https:' || origin.hostname.replace(/\.$/, '') === new URL(au.site.url).hostname || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('VITE_KR_SITE_URL must be a dedicated HTTPS origin for KR')
  }
  return { market, siteUrl: origin.origin, brand: kr.brand }
}
