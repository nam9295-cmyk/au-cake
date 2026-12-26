import { ARTARMON_ADDRESS } from '../appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js'
import { renderRenewalLlms } from '../appwrite-functions/reservation-api/src/au-renewal-seo.js'
import home from '../src/content/au-home-v02.json' with { type: 'json' }

export function renderAuLlms({ site }, hogirlEntries = [], { stories = [], services = {}, now = new Date() } = {}) {
  const serviceLinks = Object.entries(services).map(([path, page]) =>
    `- ${page.title.split('|')[0].trim()}: ${page.description} ${site.url}${path}`,
  )
  return renderRenewalLlms(site.url, [
    '', '## Cake formats',
    'Signature Chocolate Gâteau comes in rounds, loaves and cupcakes. Brownie Basque Cheesecake comes in rounds and loaves. Round cakes are available in 6 and 8 inches.',
    '', '## Explore the atelier',
    ...Object.values(home.links).map(link => `- ${link.label}: ${link.description} ${new URL(link.href, site.url).href}`),
    `- Journal RSS: ${site.url}${home.links.journal.href}/feed.xml`,
    ...(stories.length ? ['', `Older Journal articles may mention our former studio. For pickup from 1 January 2027 use ${ARTARMON_ADDRESS}.`, '', '## Journal articles', ...[...stories]
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
      .map(story => {
        // Keep the published guide discoverable without advertising its expired bulk prices.
        const summary = story.id === 'draft-31'
          ? 'December 2026 archive. This seasonal gift set is no longer available.'
          : story.excerpt
        return `- ${story.title} — ${summary} ${site.url}/journal/${story.slug}`
      })] : []),
    '', '## Services & enquiries', ...serviceLinks,
    ...(hogirlEntries.length ? ['', '## HOGIRL', ...hogirlEntries] : []),
  ], now)
}
