import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createReservationHandler } from '../appwrite-functions/reservation-api/src/main.js'
import { completed, fixture } from './fixtures/au-stripe.mjs'

const Stripe = createRequire(new URL('../appwrite-functions/reservation-api/package.json', import.meta.url))('stripe')
const workerRoot = new URL('../ops/stripe-webhook-worker/', import.meta.url)
const loadWorker = () => import(new URL('src/index.mjs', workerRoot))
const route = '/stripe/webhook'
const endpoint = 'https://api.verygood-chocolate.com/v1'
const sandbox = {
  APPWRITE_ENDPOINT: endpoint, APPWRITE_PROJECT_ID: 'verygood-au-account-test', APPWRITE_FUNCTION_ID: 'ca-test-reservation-api',
}
const live = { APPWRITE_ENDPOINT: endpoint, APPWRITE_PROJECT_ID: 'verygood-au', APPWRITE_FUNCTION_ID: 'reservation-api' }

function request(body = '{}', signature = 't=1,v1=mock', path = route, method = 'POST') {
  return new Request('https://relay.invalid' + path, {
    method, body: method === 'GET' || method === 'HEAD' ? undefined : body,
    headers: {
      ...(signature === null ? {} : { 'Stripe-Signature': signature }),
      'Content-Type': 'text/plain', 'X-Appwrite-Project': 'untrusted', Authorization: 'untrusted', Cookie: 'private=value',
    },
  })
}

async function check(response, status) {
  assert.equal(response.status, status)
  assert.deepEqual(Object.fromEntries(response.headers), {
    'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8',
    ...(status === 405 ? { allow: 'POST' } : {}),
  })
  assert.deepEqual(await response.json(), { ok: status === 200 })
}

function execution(responseStatusCode = 200, status = 'completed', httpStatus = 201) {
  return Response.json({
    status, responseStatusCode, errors: 'internal error', logs: 'private logs', responseBody: 'private body',
    responseHeaders: { 'X-Internal': 'private header' },
  }, { status: httpStatus, headers: { 'X-Internal': 'private header', 'Set-Cookie': 'private=value' } })
}

async function relay(fetchImpl = () => execution()) {
  const { createStripeWebhookWorker } = await loadWorker()
  const calls = []
  const worker = createStripeWebhookWorker({ fetchImpl: (url, init) => {
    calls.push({ url, init })
    return fetchImpl(url, init)
  } })
  return { calls, send: (req, env) => worker.fetch(req, env) }
}

test('only POST on the exact webhook path can reach Appwrite', async () => {
  const { default: worker } = await loadWorker()
  assert.equal(typeof worker.fetch, 'function')
  await check(await worker.fetch(request(), {}), 503)
  const { send, calls } = await relay()
  for (const path of ['/', route + '/', '/Stripe/webhook', '/stripe%2Fwebhook', '/other' + route]) {
    await check(await send(request('{}', null, path), sandbox), 404)
  }
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']) {
    await check(await send(request('{}', null, route, method), sandbox), 405)
  }
  assert.equal(calls.length, 0)
})

test('rejects missing, invalid or oversized signatures before reading the body', async () => {
  const { send, calls } = await relay()
  await check(await send(request('{}', null), sandbox), 400)
  let reads = 0
  // Headers normally strips whitespace and refuses CR/LF during construction.
  for (const value of [undefined, 1, '', ' \t ', 'x\ry', 'x\ny', 's'.repeat(1025)]) {
    await check(await send({
      url: 'https://relay.invalid' + route, method: 'POST', headers: { get: () => value },
      arrayBuffer() { reads++; return new ArrayBuffer(1) },
    }, sandbox), 400)
  }
  assert.equal(reads, 0)
  assert.equal(calls.length, 0)
})

test('enforces the byte limit and rejects unreadable, empty or malformed UTF-8 bodies', async () => {
  const { send, calls } = await relay()
  for (const body of ['', new Uint8Array([0xc0, 0x80]), new Uint8Array([0xe2, 0x82])]) {
    await check(await send(request(body), sandbox), 400)
  }
  const consumed = request()
  await consumed.arrayBuffer()
  await check(await send(consumed, sandbox), 400)
  const limit = '🍰'.repeat(65536)
  const tooLarge = request(limit + 'a')
  tooLarge.headers.set('Content-Length', '1')
  await check(await send(tooLarge, sandbox), 413)
  assert.equal(calls.length, 0)
  const signature = 's'.repeat(1024)
  await check(await send(request(limit, signature), sandbox), 200)
  assert.equal(calls.length, 1)
  const envelope = JSON.parse(calls[0].init.body)
  assert.equal(envelope.body, limit)
  assert.equal(envelope.headers['stripe-signature'], signature)
})

test('rejects missing bindings, insecure or ambiguous endpoints and invalid Appwrite IDs', async () => {
  const { send, calls } = await relay()
  for (const env of [undefined, null, {}, { APPWRITE_ENDPOINT: endpoint }]) {
    await check(await send(request(), env), 503)
  }
  for (const value of [undefined, null, 5, '', 'https://', 'https:///host', 'http://host/v1', 'https:host',
    'https://user:pass@host', 'https://@host', 'https://host/v1?x=1', 'https://host/v1#x',
    'https://ho\nst', 'https://host\\v1', 'https://host:invalid']) {
    await check(await send(request(), { ...sandbox, APPWRITE_ENDPOINT: value }), 503)
  }
  for (const key of ['APPWRITE_PROJECT_ID', 'APPWRITE_FUNCTION_ID']) {
    for (const value of [undefined, null, 3, ['valid'], '', '.bad', '-bad', '_bad', 'a/b', 'a?b', 'a\n', 'x'.repeat(37)]) {
      await check(await send(request(), { ...sandbox, [key]: value }), 503)
    }
  }
  assert.equal(calls.length, 0)
})

test('forwards only the signed payload and signature in a synchronous scoped execution', async t => {
  const original = AbortSignal.timeout.bind(AbortSignal)
  const timeout = t.mock.method(AbortSignal, 'timeout', ms => original(ms))
  const { send, calls } = await relay()
  const payload = '\ufeff{\r\n  "note": "초콜릿 🍰 e\u0301 \\"cake\\""\r\n}\n'
  const signature = 't=123,v1=one, v1=two'
  const env = { APPWRITE_ENDPOINT: endpoint + '///', APPWRITE_PROJECT_ID: 'A', APPWRITE_FUNCTION_ID: 'a._-' + 'b'.repeat(32) }
  await check(await send(request(payload, signature, route + '?project=untrusted'), env), 200)
  assert.equal(calls.length, 1)
  const [{ url, init }] = calls
  assert.equal(url, endpoint + '/functions/' + env.APPWRITE_FUNCTION_ID + '/executions')
  assert.equal(init.method, 'POST')
  assert.equal(init.redirect, 'error')
  assert.equal(timeout.mock.calls.length, 1)
  assert.deepEqual(timeout.mock.calls[0].arguments, [25_000])
  assert.equal(init.signal, timeout.mock.calls[0].result)
  assert.deepEqual(init.headers, { 'Content-Type': 'application/json', 'X-Appwrite-Project': 'A' })
  assert.deepEqual(JSON.parse(init.body), {
    body: payload, async: false, path: route, method: 'POST',
    headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
  })
})

test('only completed executions with numeric 200, 400 or 405 pass through, without internals', async () => {
  for (const code of [200, 400, 405, 202, 204, 302, 401, 429, 500, 503, '200', null]) {
    const { send, calls } = await relay(() => execution(code))
    await check(await send(request(), sandbox), [200, 400, 405].includes(code) ? code : 503)
    assert.equal(calls.length, 1)
  }
})

test('upstream failure, redirect, malformed JSON, network errors and timeout yield a generic 503', async () => {
  for (const upstream of [
    () => execution(200, 'failed'), () => execution(200, 'processing'),
    () => execution(200, 'completed', 500), () => execution(200, 'completed', 503),
    () => execution(200, 'completed', 401), () => Response.redirect('https://other.invalid/'),
    () => ({ ok: true, redirected: true, json: async () => ({ status: 'completed', responseStatusCode: 200 }) }),
    () => new Response('private invalid JSON'), () => Response.json(null), () => Response.json({ status: 'completed' }),
    () => { throw new TypeError('private network error') },
    () => Promise.reject(new DOMException('private timeout', 'TimeoutError')),
  ]) {
    const { send, calls } = await relay(upstream)
    await check(await send(request(), sandbox), 503)
    assert.equal(calls.length, 1)
  }
})

for (const [mode, env] of [['sandbox', sandbox], ['live', live]]) {
  test(mode + ' preserves Stripe HMAC through JSON, rejects tampering and settles a replay once', async () => {
    const livemode = mode === 'live'
    const f = await fixture({ live: livemode })
    await f.start()
    f.pay()
    // Keep the SDK and reservation handler real. Only transport and storage are local doubles.
    const stripeHttpClient = {
      getClientName: () => 'offline',
      async makeRequest(_host, _port, path, method) {
        const result = path === '/v1/account' ? { id: f.account }
          : path === '/v1/checkout/sessions/' + f.session.id ? f.session : null
        if (method !== 'GET' || !result) throw new Error('unexpected Stripe request')
        return { getStatusCode: () => 200, getHeaders: () => ({}), toJSON: async () => structuredClone(result) }
      },
    }
    const stripe = new Stripe(f.config.STRIPE_SECRET_KEY, { httpClient: stripeHttpClient })
    const handler = createReservationHandler({
      env: f.config, stripeHttpClient, now: () => f.now, servicesForRequest: () => ({ databases: f.db }),
    })
    const statuses = []
    const { send, calls } = await relay(async (_url, init) => {
      const { path, method, headers, body } = JSON.parse(init.body)
      const result = await handler({
        req: { path, method, headers, bodyBinary: Buffer.from(body, 'utf8'),
          get bodyJson() { throw new Error('unexpected JSON read') } },
        res: { json: (_body, status) => ({ status }) }, log() {}, error() {},
      })
      statuses.push(result.status)
      return execution(result.status)
    })
    const payload = JSON.stringify({
      id: 'evt_relay', object: 'event', livemode, account: f.account, type: completed,
      data: { object: { id: f.session.id, object: 'checkout.session', livemode, note: '초콜릿 🍰 "AU"\n카페 e\u0301' } },
    }, null, 2) + '\n'
    const sign = body => stripe.webhooks.generateTestHeaderString({ payload: body, secret: f.config.STRIPE_WEBHOOK_SECRET })
    const signature = sign(payload)
    await check(await send(request(payload.trimEnd(), signature), env), 400)
    const otherMode = JSON.stringify({ ...JSON.parse(payload), livemode: !livemode })
    await check(await send(request(otherMode, sign(otherMode)), env), 400)
    assert.equal(f.events().length, 0)
    assert.equal(f.outbox().length, 0)
    await check(await send(request(payload, signature), env), 200)
    await check(await send(request(payload, signature), env), 200)
    assert.deepEqual(statuses, [400, 400, 200, 200])
    assert.equal(calls.length, 4)
    for (const { url, init } of calls) {
      assert.equal(url, endpoint + '/functions/' + env.APPWRITE_FUNCTION_ID + '/executions')
      assert.equal(init.headers['X-Appwrite-Project'], env.APPWRITE_PROJECT_ID)
    }
    assert.equal(f.row().checkoutState, 'paid')
    assert.deepEqual(f.events().map(event => event.status), ['processed'])
    assert.equal(f.outbox().length, 1)
  })
}

test('Wrangler config has only public per-environment targets and no default bindings', () => {
  const config = readFileSync(new URL('wrangler.toml', workerRoot), 'utf8')
  const source = readFileSync(new URL('src/index.mjs', workerRoot), 'utf8')
  assert.doesNotMatch(config + source, /STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|APPWRITE_API_KEY|(?:sk|rk)_(?:live|test)_|whsec_/i)
  const name = 'verygood-au-stripe-webhook'
  const expected = ['name = "' + name + '"', 'main = "src/index.mjs"', 'compatibility_date = "2026-10-01"',
    'compatibility_flags = ["fetch_redirect_error"]', 'workers_dev = true']
  for (const [mode, env] of [['test', sandbox], ['live', live]]) {
    expected.push('[env.' + mode + ']', 'name = "' + name + '-' + mode + '"', '[env.' + mode + '.vars]')
    for (const [key, value] of Object.entries(env)) expected.push(key + ' = "' + value + '"')
  }
  assert.deepEqual(config.split(/\r?\n/).map(line => line.trim()).filter(Boolean), expected)
})

// Running with Wrangler's node_modules on NODE_PATH also exercises the deployed
// config resolver and workerd without installing CLI dependencies in the app.
const requireWorkerTool = createRequire(import.meta.url)
function hasWorkerTool(name) {
  try {
    requireWorkerTool.resolve(name)
    return true
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
    return false
  }
}

function workerConfig(env) {
  const { unstable_readConfig } = requireWorkerTool('wrangler')
  return unstable_readConfig({ config: fileURLToPath(new URL('wrangler.toml', workerRoot)), env })
}

test('Wrangler resolves redirect rejection for both test and live', {
  skip: !hasWorkerTool('wrangler') && 'Wrangler unavailable',
}, () => {
  for (const [mode, vars] of [['test', sandbox], ['live', live]]) {
    const config = workerConfig(mode)
    assert.equal(config.name, 'verygood-au-stripe-webhook-' + mode)
    assert.deepEqual({ ...config.vars }, vars)
    assert.ok(config.compatibility_flags.includes('fetch_redirect_error'), mode)
  }
})

test('workerd reaches Appwrite and rejects redirects without following them', {
  skip: !(hasWorkerTool('wrangler') && hasWorkerTool('miniflare')) && 'Wrangler or Miniflare unavailable',
}, async () => {
  const config = workerConfig('test')
  const { Miniflare, convertV4MiniflareOptions } = requireWorkerTool('miniflare')
  const calls = []
  let redirect = false
  const options = {
    cf: false, host: '127.0.0.1', modules: true, bindings: config.vars,
    script: readFileSync(new URL('src/index.mjs', workerRoot), 'utf8'),
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    async outboundService(req) {
      calls.push(req.url)
      if (redirect) return Response.redirect('https://other.invalid/', 302)
      return execution(400)
    },
  }
  const mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options)
  const post = () => mf.dispatchFetch('https://relay.invalid' + route, {
    method: 'POST', headers: { 'stripe-signature': 'invalid' }, body: '{}',
  })
  try {
    const target = endpoint + '/functions/' + sandbox.APPWRITE_FUNCTION_ID + '/executions'
    const first = await post()
    assert.equal(first.status, 400)
    assert.deepEqual(calls, [target])
    redirect = true
    assert.equal((await post()).status, 503)
    assert.deepEqual(calls, [target, target])
  } finally {
    await mf.dispose()
  }
})
