import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createReservationApiArchive } from '../scripts/reservation-api-deploy-rollout.mjs'
import { createNotificationArchive } from '../scripts/reservation-notification-deploy-runtime.mjs'
import { createBookingReminderArchive } from '../scripts/booking-reminder-deploy-runtime.mjs'

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
const functions = join(repositoryRoot, 'appwrite-functions')
const json = async file => JSON.parse(await readFile(file, 'utf8'))

// Restore only the packages named in this tar's lock. No npm, workspace symlinks,
// or inherited NODE_PATH: e.g. sharp needs the API's own locked native binary.
async function copyLockedPackages(dir, name) {
  const { packages } = await json(join(dir, 'package-lock.json'))
  let source = join(functions, name)
  let installed
  try {
    installed = await json(join(source, 'node_modules/.package-lock.json'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    source = repositoryRoot
    installed = await json(join(source, 'node_modules/.package-lock.json'))
  }
  for (const [path, pkg] of Object.entries(packages)) {
    if (!path || (pkg.optional && !installed.packages[path])) continue
    const local = installed.packages[path]
    assert.ok(local && pkg.integrity && local.integrity === pkg.integrity && local.version === pkg.version,
      `Missing matching offline dependency for ${name}: ${path}@${pkg.version}`)
    const dest = join(dir, path)
    await mkdir(dirname(dest), { recursive: true })
    assert.equal((await json(join(source, path, 'package.json'))).version, pkg.version, path)
    await cp(join(source, path), dest, { recursive: true, filter: async file => {
      if (['node_modules', '.git', '.npmrc'].includes(basename(file)) || basename(file).startsWith('.env')) return false
      assert.ok(!(await lstat(file)).isSymbolicLink(), `Offline dependencies must not link outside the artifact: ${file}`)
      return true
    } })
  }
}

// Run in the extracted package, not in the test runner's module graph. No
// credentials or live handlers. The SDK and lazy custom runtime are real.
function probe(dir, script, input = '') {
  return execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import fs from 'node:fs'
    import net from 'node:net'
    net.Socket.prototype.connect = globalThis.fetch = () => { throw Error('offline archive probe') }
    const main = await import('./' + JSON.parse(fs.readFileSync('package.json')).main)
    assert.equal(typeof main.default, 'function')
    ${script}
  `], { cwd: dir, env: { MARKET: 'AU', TZ: 'UTC' }, input, encoding: 'utf8' })
}

async function unpack(t, name, create, phase) {
  const archive = await create({ repositoryRoot, phase })
  t.after(archive.cleanup)
  const dir = await mkdtemp(join(tmpdir(), `family-${name}-`))
  t.after(() => rm(dir, { recursive: true, force: true }))
  execFileSync('tar', ['-xzf', archive.path, '-C', dir])
  const files = execFileSync('tar', ['-tzf', archive.path], { encoding: 'utf8' }).split('\n')
    .map(path => path.replace(/^\.\//, '')).filter(path => path && !path.endsWith('/'))
  // A second build from a disposable source layout catches accidental recursive
  // copies even when the real checkout happens not to contain any stray files.
  const fixture = await mkdtemp(join(tmpdir(), 'family-archive-scope-'))
  t.after(() => rm(fixture, { recursive: true, force: true }))
  for (const path of files) {
    assert.match(path, /^(?:package(?:-lock)?\.json|(?:src|shared(?:\/(?:email-delivery|reservation-api))?)\/[a-z0-9-]+\.js)$/)
    let source
    if (path.startsWith('shared/reservation-api/')) source = join(functions, 'reservation-api/src', path.split('/').pop())
    else if (path.startsWith('shared/')) source = join(functions, 'shared', path.split('/').pop())
    else source = join(functions, name, path)
    const fixtureSource = join(fixture, relative(repositoryRoot, source))
    await mkdir(dirname(fixtureSource), { recursive: true })
    await writeFile(fixtureSource, '// fixture')
    if (!phase || !['src/chocolate-write-policy.js', 'src/smore-write-policy.js'].includes(path)) {
      assert.deepEqual(await readFile(join(dir, path)), await readFile(source), `${name}: ${path} is not canonical`)
    }
  }
  for (const subtree of ['src', 'shared/reservation-api']) {
    const folder = join(fixture, 'appwrite-functions', name, subtree)
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'operator-scratch.js'), '// must not ship')
  }
  const rebuilt = await create({ repositoryRoot: fixture, phase })
  t.after(rebuilt.cleanup)
  assert.doesNotMatch(execFileSync('tar', ['-tzf', rebuilt.path], { encoding: 'utf8' }), /operator-scratch/)
  await copyLockedPackages(dir, name)
  return dir
}

const priceAssertions = `
  assert.deepEqual([row.subtotalCents, row.discountCents, row.individualPackagingFeeCents, row.totalPriceCents],
    [3100, 310, 300, 3090])
  assert.equal(row.appliedPromoCodeLast4, 'MILY')
  assert.equal(row.reviewCouponId, undefined)
`

test('offline family order: extracted writers and both independent readers agree on the payable cents', async t => {
  let saved
  for (const phase of ['checkpoint', 'full']) {
    await t.test(`reservation-api (${phase})`, async t => {
      const dir = await unpack(t, 'reservation-api', createReservationApiArchive, phase)
      const output = probe(dir, `
        await import('./src/custom-cake-runtime.js')
        const { buildRenewalOrderData } = await import('./src/au-renewal-storage.js')
        const { normalizeFamilyCustomRequest, buildFamilyCustomData } = await import('./src/custom-cake-family.js')
        const { RENEWAL_CONTRACT } = await import('./src/au-renewal.js')
        const { CHOCOLATE_WRITES_ENABLED } = await import('./src/chocolate-write-policy.js')
        assert.equal(CHOCOLATE_WRITES_ENABLED, ${phase === 'full'})
        const request = { contractVersion: RENEWAL_CONTRACT, familyPromoVersion: 1, promoCode: ' 1sFamily ',
          customerName: 'Archive Test', customerEmail: 'archive@example.invalid', customerPhone: '0412345678',
          pickupDate: '2027-02-03', pickupTime: '12:00', privacyConsent: true,
          orderLines: [{ lineId: 'pack', offerId: 'cupcake-half-dozen', quantity: 1, individualPackaging: true }] }
        const price = at => buildRenewalOrderData(request, { now: new Date(at), reservationNumber: 'TEST-ARCHIVE' })
        for (const at of ['2026-11-30T12:59:59.999Z', '2027-01-31T13:00:00.000Z'])
          assert.throws(() => price(at), { code: 'PROMO_CODE_INVALID' })
        const row = price('2026-11-30T13:00:00.000Z')
        ${priceAssertions}
        assert.equal(price('2027-01-31T12:59:59.999Z').totalPriceCents, row.totalPriceCents)
        const wire = JSON.parse(fs.readFileSync(0, 'utf8')).request
        wire.pickup.pickupDate = request.pickupDate
        const custom = buildFamilyCustomData(normalizeFamilyCustomRequest({ ...wire, promoCode: request.promoCode,
          familyPromoVersion: 1 }), { now: new Date(row.createdAt), requestNumber: 'CUSTOM-ARCHIVE' })
        const q = custom.creationResponse.quote
        assert.deepEqual([q.baseCents, q.paidSmoreTotalCents, q.familyDiscountCents, q.knownTotalCents, q.finalTotalCents],
          [15900, 630, 1653, 14877, null])
        process.stdout.write(JSON.stringify({ row, custom }))
      `, await readFile(new URL('./fixtures/custom-cake-contract/custom-v1.json', import.meta.url), 'utf8'))
      if (saved) assert.deepEqual(JSON.parse(output), JSON.parse(saved))
      saved = output
    })
  }
  assert.ok(saved, 'No verified reservation-api artifact produced the synthetic product order')
  for (const [name, create] of [['reservation-notification', createNotificationArchive], ['booking-reminder', createBookingReminderArchive]]) {
    await t.test(name, async t => {
      const dir = await unpack(t, name, create)
      probe(dir, `
        ${name === 'reservation-notification' ? "await import('./src/custom-cake-notification-runtime.js')" : ''}
        const { parseStoredOrderLines } = await import('./shared/reservation-api/business.js')
        const { familyDiscountCents } = await import('./shared/reservation-api/family-campaign.js')
        const { row, custom } = JSON.parse(fs.readFileSync(0, 'utf8'))
        ${priceAssertions}
        const quote = parseStoredOrderLines(row)
        const { priceRenewalOrder } = await import('./shared/reservation-api/au-renewal.js')
        const repriced = priceRenewalOrder(quote.lines.map(l => l.selection), {
          now: new Date(row.createdAt), familyDiscount: familyDiscountCents,
        })
        assert.deepEqual(repriced, quote)
        assert.equal(quote.totalPriceCents, 3090)
        const reservation = { ...row, $id: 'archive-test' }
        const text = ${name === 'reservation-notification' ? 'main.buildNotificationText(reservation)' :
          "(await import('./src/reminder-templates.js')).buildCakeReminderPayload({ reservation, from: 'shop@example.invalid' }).text"}
        assert.match(text, /30[.]90/)
        ${name === 'reservation-notification' ? `
          const { buildCustomCakeEmailPayload } = await import('./src/custom-cake-notification.js')
          const { customCakeDocumentId } = await import('./shared/reservation-api/custom-cake-persistence.js')
          const { requestId, requestNumber } = custom.creationResponse
          const eventType = 'custom-cake.received'
          const id = customCakeDocumentId('custom-cake-event-v1', [requestId, eventType, 1].join('/'))
          const event = { schemaVersion: 1, requestId, requestNumber, eventType, quoteVersion: 1, state: 'pending',
            occurredAt: row.createdAt, dueAt: row.createdAt, snapshot: custom.lookupResponse, explanation: '' }
          const mail = buildCustomCakeEmailPayload({ id, event, original: custom, from: 'shop@example.invalid' })
          for (const amount of ['16.53', '148.77']) assert.ok(mail.text.includes(amount), amount)
        ` : ''}
        assert.throws(() => parseStoredOrderLines({ ...row, totalPriceCents: 3091 }), { code: 'INVALID_STORED_ORDER' })
      `, saved)
    })
  }
})
