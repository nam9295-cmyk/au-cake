// Offline old/new browser builds. Only the Appwrite SDK execution crosses into
// the in-memory handler; both sides still encode/decode the real JSON envelope.
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { harness } from './custom-cake-actions.test.mjs'
import { customCakeDocumentId } from '../appwrite-functions/reservation-api/src/custom-cake-persistence.js'

const release = '2b1be2c7bd18d490552959063c69d43250c8c3f1'
const parser = 'src/lib/custom-cake-client.ts'
assert.equal(execFileSync('git', ['rev-parse', `${release}:${parser}`], { encoding: 'utf8' }).trim(), 'a036f05d3317c6589d77345ea8d7181828593493')
const admin = { 'x-appwrite-user-id': 'admin-1', 'x-appwrite-user-jwt': 'valid-admin-jwt' }
const list = 'admin-list-custom-cake-requests'
const fixture = JSON.parse(readFileSync(new URL('./fixtures/custom-cake-contract/custom-v1.json', import.meta.url)))
const env = { VITE_MARKET: 'AU', VITE_APPWRITE_ENDPOINT: 'https://example.invalid/v1', VITE_APPWRITE_PROJECT_ID: 'test', VITE_APPWRITE_CAKE_DATABASE_ID: 'test', VITE_RESERVATION_API_MODE: 'all' }
globalThis.fetch = () => { throw Error('Network forbidden') }

async function browser(released) {
  const sources = released ? new Map(execFileSync('git', ['ls-tree', '-r', '--format=%(path) %(objectname)', release, 'src', 'appwrite-functions/reservation-api/src'], { encoding: 'utf8' }).trim().split('\n').map(line => [line.slice(0, -41), line.slice(-40)])) : null
  const { outputFiles } = await build({ stdin: { contents: `
    export { AdminCustomCakesSection as Page } from './src/components/AdminCustomCakesSection'
    export { functions } from './src/lib/appwrite'
    export { getCakeWireRepository as repo } from './src/lib/custom-cake-repository'
    export { parseCustomCakeAdminListResponse as parseList } from './src/lib/custom-cake-client'
    export { mount } from './tests/family-client-mount.jsx'
  `, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', define: { 'import.meta.env': JSON.stringify(env) },
    plugins: !sources ? [] : [{ name: 'released-browser', setup(b) {
      b.onResolve({ filter: /^\./ }, args => {
        if (args.path.startsWith('./tests/')) return
        const path = join(dirname(args.importer), args.path)
        const file = [path, `${path}.ts`, `${path}.tsx`, path.replace(/\.js$/, '.ts')].find(p => sources.has(p))
        if (!file) throw Error(`Missing release blob: ${path}`)
        return { path: file, namespace: 'release' }
      })
      b.onLoad({ filter: /.*/, namespace: 'release' }, ({ path }) => ({ contents: execFileSync('git', ['cat-file', 'blob', sources.get(path)]), loader: path.split('.').at(-1) }))
      b.onResolve({ filter: /^[^.]/, namespace: 'release' }, ({ path }) => ({ path, external: true }))
    } }],
  })
  const mod = { exports: {} }
  new Function('require', 'module', outputFiles[0].text)(createRequire(import.meta.url), mod)
  return mod.exports
}
const [old, current] = await Promise.all([browser(true), browser(false)])
async function shop({ familyOnly = false } = {}) {
  const h = await harness()
  h.env.MARKET = 'AU'; h.env.CUSTOM_CAKE_MANUAL_DISCOUNT_WRITES_ENABLED = 'true'
  const request = structuredClone(fixture.request)
  request.pickup.pickupDate = '2027-02-03'; request.lines[0].photoRefs = []
  h.clock('2026-11-30T13:00:00.000Z')
  async function create(data) {
    const reply = await h.call('create-custom-cake-request', data)
    assert.equal(reply.status, 200, JSON.stringify(reply.body)); return reply.body.result.requestNumber
  }
  const historical = familyOnly ? null : await create(request)
  request.requestId = '33333333-3333-4333-8333-333333333333'
  const family = await create({ ...request, promoCode: '1sFamily', familyPromoVersion: 1 })
  const event = async (type, version) => (await h.repository.get('outbox', customCakeDocumentId('custom-cake-event-v1', `${request.requestId}/custom-cake.${type}/${version}`))).snapshot
  const calls = []
  for (const client of [current, old]) client.functions.createExecution = async ({ body, headers }) => {
    const sent = JSON.parse(body); calls.push(sent)
    const reply = await h.handler({ req: { bodyJson: sent, bodyText: body, headers: { 'x-appwrite-client-ip': '192.0.2.1', ...headers, ...admin } }, res: { json: (payload, status) => ({ responseBody: JSON.stringify(payload), responseStatusCode: status }) }, log() {}, error() {} })
    return reply
  }
  return { h, family, historical, event, calls }
}
const lookup = number => ({ contractVersion: 'custom-cake.v1', requestNumber: number, customerPhone: fixture.request.customer.customerPhone })
const quote = (number, version = 1) => ({ contractVersion: 'custom-cake.v1', requestNumber: number, expectedQuoteVersion: version, designExtraCents: 200001, figurineExtraCents: 3004, explanation: 'Agreed extras' })
const html = page => renderToStaticMarkup(page.render())
const control = (page, label) => page.find(n => n.props?.['aria-label'] === label)
function open(page, number) {
  page.find(n => n.type === 'tr' && n.props.onClick && renderToStaticMarkup(n).includes(number)).props.onClick(); page.render()
}
async function load(client) { const page = client.mount(client.Page); await page.flush(); return page }
const decimal = cents => `${BigInt(cents) / 100n}.${String(BigInt(cents) % 100n).padStart(2, '0')}`
const currency = cents => `AUD $${decimal(cents)}`
const writeCount = h => h.sdk.calls.filter(([op]) => op === 'create' || op === 'update').length

test('family admin: released mixed list keeps the historical row editable; reopening the page recovers all rows', async () => {
  const { historical, family, event } = await shop(), before = await event('received', 1)
  const legacy = await old.repo(), historicalLookup = await legacy.getCustomCakeRequest(lookup(historical))
  assert.throws(() => old.parseList({ requests: [historicalLookup, before] }), /CAKE_WIRE_INVALID_RESPONSE/)
  await assert.rejects(legacy.getCustomCakeRequest(lookup(family)), /CAKE_WIRE_INVALID_RESPONSE/)
  const legacyPage = await load(old)
  assert.ok(html(legacyPage).includes(historical), 'historical booking was lost in the released tab')
  assert.deepEqual((await legacy.listCustomCakeRequests()).requests, [historicalLookup])
  open(legacyPage, historical)
  await legacyPage.find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await legacyPage.flush()
  assert.equal((await legacy.getCustomCakeRequest(lookup(historical))).quote.quoteVersion, 2)
  await control(legacyPage, 'Refresh custom cake requests').props.onClick(); await legacyPage.flush()
  assert.ok(!html(legacyPage).includes(family), 'in-page refresh does not replace the old bundle')
  const loaded = await load(current), content = html(loaded)
  assert.ok(content.includes('가족 할인 포함')); assert.ok(content.includes(family)); assert.ok(content.includes(historical))
  const rows = (await (await current.repo()).listCustomCakeRequests()).requests
  assert.deepEqual(rows.find(x => x.requestNumber === family), before)
  open(loaded, family); assert.ok(html(loaded).includes(currency(before.quote.knownTotalCents)))
})

test('family admin: released writes cannot touch a family booking even with its number and matching version', async () => {
  const { h, family, event } = await shop(), legacy = await old.repo(), modern = await current.repo()
  const snapshot = await event('received', 1), ref = { contractVersion: 'custom-cake.v1', requestNumber: family }
  async function blocked(attempt) {
    const count = writeCount(h)
    const error = await attempt.then(() => null, e => e)
    assert.equal(writeCount(h), count, 'no snapshot, audit, outbox or commit writes')
    assert.equal(error?.message, 'CAPABILITY_UNAVAILABLE')
  }
  await blocked(legacy.updateCustomCakeQuote({ ...quote(family), manualDiscount: null }))
  await blocked(legacy.updateCustomCakeQuote(quote(family)))
  await blocked(legacy.cancelCustomCakeRequest({ ...ref, expectedStatus: 'requested', expectedQuoteVersion: 1 }))
  assert.deepEqual(await modern.getCustomCakeRequest(lookup(family)), snapshot)
  await modern.updateCustomCakeQuote(quote(family))
  const consent = { ...ref, customerConsent: true, quoteVersion: 2 }, confirm = { ...ref, expectedQuoteVersion: 2 }
  await blocked(legacy.recordCustomCakeAcceptance(consent)); await modern.recordCustomCakeAcceptance(consent)
  await blocked(legacy.confirmCustomCakeRequest(confirm)); await modern.confirmCustomCakeRequest(confirm)
  await blocked(legacy.completeCustomCakeRequest({ ...confirm, expectedStatus: 'confirmed' }))
})

test('family admin: saved provisional and final savings reconcile; stale manual controls never enter the family update', async () => {
  const { family, historical, event, calls } = await shop(), page = await load(current)
  const initial = await event('received', 1)
  open(page, historical)
  const change = (node, value) => { node.props.onChange({ target: { value } }); page.render() }
  const selector = control(page, 'Discount mode'); change(selector, 'fixed')
  const value = control(page, 'Discount value'), reason = control(page, 'Discount reason')
  open(page, family)
  assert.ok(html(page).includes('가족 할인 (10%)')); assert.ok(html(page).includes(`-${currency(initial.quote.familyDiscountCents)}`))
  assert.ok(!html(page).includes('Discount mode'))
  change(selector, 'fixed'); change(value, '12.34'); change(reason, 'stale')
  change(control(page, 'Design extra AUD'), '2000.01'); change(control(page, 'Figurine extra AUD'), '30.04')
  const submit = async () => { await page.find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await page.flush() }
  await submit()
  const payload = calls.find(c => c.action === 'admin-update-custom-cake-quote').data
  assert.equal(Object.hasOwn(payload, 'manualDiscount'), false); assert.equal(payload.figurineExtraCents, 3004)
  const final = (await event('quoted', 2)).quote
  assert.ok(final.familyDiscountCents > final.baseCents, 'old cake-only discount cannot encode this revision')
  for (const amount of [`-${currency(final.familyDiscountCents)}`, currency(final.finalTotalCents)]) assert.ok(html(page).includes(amount), amount)
  assert.ok(!html(page).includes('Special discount'))
  open(page, historical); change(control(page, 'Discount mode'), 'fixed')
  for (const [label, text] of [['Discount value','12.34'], ['Discount reason','Agreed'], ['Design extra AUD','2'], ['Figurine extra AUD','0']]) change(control(page, label), text)
  await submit(); assert.deepEqual(calls.filter(c => c.action === 'admin-update-custom-cake-quote').at(-1).data.manualDiscount, { type:'fixed', value:1234, reason:'Agreed' })
  assert.ok(html(page).includes('Special discount')); assert.ok(!html(page).includes('가족 할인 (10%)'))
  const archived = (await (await old.repo()).listCustomCakeRequests()).requests
  assert.equal(archived.length, 1); assert.equal(archived[0].quote.manualDiscount.reason, 'Agreed')
})

test('family admin: an old list cannot report success with zero bookings when only family bookings exist', async () => {
  const { family } = await shop({ familyOnly: true })
  await assert.rejects((await old.repo()).listCustomCakeRequests(), /CAPABILITY_UNAVAILABLE/)
  const legacyPage = await load(old)
  assert.ok(html(legacyPage).includes('접수 목록을 불러오지 못했습니다.'))
  const recovered = await load(current)
  assert.ok(html(recovered).includes(family)); assert.ok(html(recovered).includes('가족 할인 포함'))
})

test('family admin: large saved cents round-trip through the list, breakdown and unchanged extra inputs', async () => {
  const { family, event } = await shop(), repo = await current.repo()
  await repo.updateCustomCakeQuote({ ...quote(family), designExtraCents: 9007199254721354 })
  const { quote: q } = await event('quoted', 2), page = await load(current)
  assert.ok(html(page).includes(currency(q.finalTotalCents)), `list payable ${currency(q.finalTotalCents)}`)
  open(page, family)
  for (const amount of [q.familyDiscountCents, q.designExtraCents, q.knownTotalCents]) assert.ok(html(page).includes(currency(amount)), currency(amount))
  assert.equal(control(page, 'Design extra AUD').props.value, decimal(q.designExtraCents))
})

test('family admin: version is not authorization; reject unknown versions, manual selections and outdated quote versions', async () => {
  const { h, family } = await shop(), repo = await current.repo()
  for (const [data, headers, code] of [[{ adminQuoteView: 2 }, {}, 'FORBIDDEN'], [{ adminQuoteView: 3 }, admin, 'INVALID_REQUEST'], [{ adminQuoteView: 2, extra: true }, admin, 'INVALID_REQUEST']]) {
    assert.equal((await h.call(list, data, headers)).body.code, code)
  }
  const request = quote(family), before = writeCount(h)
  for (const selection of [null, { type: 'fixed', value: 1234, reason: 'manual' }]) {
    await assert.rejects(repo.updateCustomCakeQuote({ ...request, manualDiscount: selection }), /INVALID_REQUEST/)
  }
  assert.equal(writeCount(h), before)
  await repo.updateCustomCakeQuote(request); const after = writeCount(h)
  await assert.rejects(repo.updateCustomCakeQuote(request), /QUOTE_VERSION_CONFLICT/)
  assert.equal(writeCount(h), after)
})
