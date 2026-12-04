type Story = {
  slug: string
  title: string
  excerpt: string
  locale: string
  publishedAt: string
  cover?: { src: string; variants: { src: string; width: number }[]; width: number; height: number; alt: string }
}

const dates = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Sydney' })

function card(story: Story) {
  const article = document.createElement('article')
  article.className = 'journal-card'
  const link = document.createElement('a')
  link.href = '/journal/' + encodeURIComponent(story.slug)
  if (story.cover) {
    const cover = story.cover
    const image = document.createElement('img')
    image.loading = 'lazy'
    image.decoding = 'async'
    image.sizes = '(max-width: 600px) 100vw, (max-width: 959px) 50vw, 380px'
    image.srcset = cover.variants.map(v => v.src + ' ' + v.width + 'w').join(', ')
    image.src = cover.src
    image.width = cover.width
    image.height = cover.height
    image.alt = cover.alt
    link.append(image)
  }
  const heading = document.createElement('h2')
  heading.textContent = story.title
  const date = document.createElement('p')
  date.className = 'journal-publication'
  const time = document.createElement('time')
  time.dateTime = story.publishedAt
  time.textContent = dates.format(new Date(story.publishedAt))
  date.append(story.locale === 'ko' ? '발행일 ' : 'Published ', time)
  const excerpt = document.createElement('p')
  excerpt.textContent = story.excerpt
  link.append(heading, date, excerpt)
  article.append(link)
  return article
}

function enhance() {
  const index = document.querySelector<HTMLElement>('.journal-index')
  const grid = index?.querySelector('.journal-list')
  const nav = index?.querySelector<HTMLElement>('.journal-pagination')
  if (!index || !grid || !nav) return
  const initial = [...index.querySelectorAll<HTMLAnchorElement>('.journal-card > a')]
  const total = Number(index.dataset.total)
  const batch = Number(index.dataset.pageSize)
  let shown = initial.length
  let catalog: Story[] | undefined
  const controls = document.createElement('div')
  controls.className = 'journal-load'
  const status = document.createElement('p')
  status.setAttribute('aria-live', 'polite')
  const button = document.createElement('button')
  button.type = 'button'
  function update() {
    status.textContent = shown === total ? `Showing all ${total} stories` : `Showing ${shown} of ${total} stories`
    button.hidden = shown === total
    button.textContent = `Load more stories (${total - shown} remaining)`
  }
  button.addEventListener('click', async () => {
    button.disabled = true
    try {
      if (!catalog) {
        const response = await fetch('/journal/catalog.json')
        if (!response.ok) throw new Error('Catalog unavailable')
        const entries: Story[] = await response.json()
        if (entries.length !== total || initial.some((a, i) => a.pathname !== '/journal/' + entries[i].slug)) throw new Error('Catalog changed')
        catalog = entries
      }
      const additions = catalog.slice(shown, shown + batch).map(card)
      grid.append(...additions)
      shown += additions.length
      update()
      additions[0].querySelector('a')?.focus({ preventScroll: true })
    } catch {
      controls.remove()
      nav.hidden = false
      nav.querySelector<HTMLAnchorElement>('[rel="next"]')?.focus()
    } finally { button.disabled = false }
  })
  update()
  controls.append(status, button)
  nav.before(controls)
  nav.hidden = true
}

enhance()
