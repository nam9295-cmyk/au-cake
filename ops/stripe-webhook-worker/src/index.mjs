const webhookPath = '/stripe/webhook'
const maxBytes = 256 * 1024
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(value)

function reply(status) {
  return Response.json({ ok: status === 200 }, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      ...(status === 405 ? { Allow: 'POST' } : {}),
    },
  })
}

function executionUrl(endpoint, functionId) {
  // Reject ambiguous authorities, including empty userinfo, before URL normalization.
  if (typeof endpoint !== 'string' || !/^https:\/\/[^/@]+(?:\/.*)?$/i.test(endpoint) ||
      /[\s\\?#]/.test(endpoint) || !validId(functionId)) return null
  const url = new URL(endpoint)
  if (url.username || url.password) return null
  return url.href.replace(/\/+$/, '') + '/functions/' + functionId + '/executions'
}

export function createStripeWebhookWorker({ fetchImpl = fetch } = {}) {
  return {
    async fetch(request, env) {
      if (new URL(request.url).pathname !== webhookPath) return reply(404)
      if (request.method !== 'POST') return reply(405)
      const signature = request.headers.get('stripe-signature')
      if (typeof signature !== 'string' || !signature.trim() || signature.length > 1024 || /[\r\n]/.test(signature)) {
        return reply(400)
      }

      let body
      try {
        const bytes = await request.arrayBuffer()
        if (!bytes.byteLength) return reply(400)
        if (bytes.byteLength > maxBytes) return reply(413)
        // Preserve even a leading BOM. Stripe signs the original bytes, not reserialized JSON.
        body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
      } catch {
        return reply(400)
      }

      try {
        const projectId = env?.APPWRITE_PROJECT_ID
        const url = executionUrl(env?.APPWRITE_ENDPOINT, env?.APPWRITE_FUNCTION_ID)
        if (!url || !validId(projectId)) return reply(503)
        const upstream = await fetchImpl(url, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(25_000),
          headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': projectId },
          body: JSON.stringify({
            body, async: false, path: webhookPath, method: 'POST',
            headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
          }),
        })
        if (!upstream.ok || upstream.redirected) return reply(503)
        const execution = await upstream.json()
        if (execution?.status === 'completed' && [200, 400, 405].includes(execution.responseStatusCode)) {
          return reply(execution.responseStatusCode)
        }
        return reply(503)
      } catch {
        return reply(503)
      }
    },
  }
}

export default createStripeWebhookWorker()
