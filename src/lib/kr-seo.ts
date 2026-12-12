import kr from '../content/kr-seo.json' with { type: 'json' }

// Vite injects the same validated origin as the static build.
declare const __KR_SITE_URL__: string
export function getKrSeoConfig(pathname: string) {
  const origin = typeof __KR_SITE_URL__ === 'string' ? __KR_SITE_URL__ : kr.url
  const path = pathname.split('?')[0].replace(/\.html$/, '').replace(/\/+$/, '') || '/'
  const key = path === '/custom-cake' ? '/cakes/custom-cake' : path
  const page = Object.hasOwn(kr.pages, key) ? kr.pages[key as keyof typeof kr.pages] : null
  const known = page || kr.privatePaths.includes(key) || kr.legacyPaths.includes(key)
  return {
    title: page?.title ?? (known ? kr.brand : 'Page Not Found | ' + kr.brand),
    description: page?.description ?? kr.brand,
    canonical: origin + (key === '/' ? '' : key),
    omitImage: true,
    noindex: !page,
  }
}
