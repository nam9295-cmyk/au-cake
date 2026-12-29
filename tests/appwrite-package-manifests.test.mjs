import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { differences, sourceManifest, verifyPackage } from '../scripts/verify-appwrite-packages.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'verify-appwrite-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'source')
  mkdirSync(join(root, 'src'), { recursive: true })
  const archive = join(dir, 'source.tar.gz')
  const pack = (...entries) => execFileSync('tar', ['-czf', archive, '-C', root, ...entries], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  return { dir, root, archive, pack }
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

test('all four real local packagers include Git dependencies, Family and canonical shared sources', async () => {
  for (const id of ['reservation-api', 'reservation-notification', 'booking-reminder', 'review-api']) {
    const { commit, expected, actual } = await verifyPackage(id)
    const gitHash = path => sha(execFileSync('git', ['cat-file', 'blob', commit + ':appwrite-functions/' + path]))
    for (const name of ['package.json', 'package-lock.json', 'src/main.js']) {
      assert.equal(expected[name], gitHash(id + '/' + name))
      assert.match(actual[name], /^[0-9a-f]{64}$/)
    }
    if (id === 'reservation-api') {
      for (const name of ['family-campaign', 'family-order-input', 'custom-cake-family', 'chocolate-write-policy', 'smore-write-policy']) {
        assert.equal(expected['src/' + name + '.js'], gitHash(id + '/src/' + name + '.js'))
        assert.ok(actual['src/' + name + '.js'])
      }
    } else {
      assert.equal(expected['shared/customer-email-contact.js'], gitHash('shared/customer-email-contact.js'))
      assert.equal(expected['shared/reservation-api/manual-order.js'], gitHash('reservation-api/src/manual-order.js'))
      assert.equal(expected['shared/email-delivery/email-delivery.js'], gitHash('shared/email-delivery.js'))
      const shared = 'shared/reservation-api/reservation-input-policy.js'
      if (id === 'review-api') assert.equal(actual[shared], undefined)
      else {
        assert.equal(expected[shared], gitHash('reservation-api/src/reservation-input-policy.js'))
        const policy = 'shared/reservation-api/au-renewal-pickup-policy.js'
        assert.equal(expected[policy], gitHash('reservation-api/src/au-renewal-pickup-policy.js'))
        for (const name of ['au-renewal-pickup-policy.js', 'au-booking-location.js']) {
          assert.equal(actual['shared/reservation-api/' + name], sha(readFileSync('appwrite-functions/reservation-api/src/' + name)))
        }
      }
    }
  }
})

test('pre-commit verification checks local runtime files and keeps Git verification separate', async () => {
  for (const id of ['reservation-api', 'reservation-notification', 'booking-reminder', 'review-api']) {
    const { commit, actual, differences } = await verifyPackage(id, undefined, undefined, { worktree: true })
    assert.equal(commit, null)
    assert.deepEqual(differences, [], id)
    if (id === 'booking-reminder') assert.ok(actual['src/node16-compat.js'])
  }
  await assert.rejects(verifyPackage('booking-reminder', 'HEAD', undefined, { worktree: true }), /without --ref/)
})

test('external source directories and archives report changed, extra and missing files without running them', async t => {
  const { root, pack, archive, dir } = fixture(t)
  const sentinel = join(dir, 'executed')
  const code = `require("node:fs").writeFileSync(${JSON.stringify(sentinel)}, "executed")`
  writeFileSync(join(root, 'src/main.js'), code)
  writeFileSync(join(root, 'src/unknown.mjs'), 'extra')
  writeFileSync(join(root, 'src/main.d.ts'), 'type only')
  writeFileSync(join(root, 'src/._main.js'), 'Mac metadata')
  pack('.')
  const actual = sourceManifest(archive)
  assert.deepEqual(actual, sourceManifest(root))
  assert.deepEqual(actual, { 'src/main.js': sha(code), 'src/unknown.mjs': sha('extra') })
  assert.deepEqual(differences({ 'src/main.js': sha('old'), 'src/missing.js': sha('') }, actual), [
    { path: 'src/main.js', reason: 'hash mismatch' },
    { path: 'src/missing.js', reason: 'missing' },
    { path: 'src/unknown.mjs', reason: 'extra' },
  ])
  const result = await verifyPackage('reservation-api', 'HEAD', archive)
  assert.ok(result.differences.some(item => item.path === 'src/family-order-input.js' && item.reason === 'missing'))
  assert.ok(result.differences.some(item => item.path === 'src/main.js' && item.reason === 'hash mismatch'))
  assert.equal(existsSync(sentinel), false)
})

test('reject links, duplicate archive entries and unsupported functions', async t => {
  const { root, pack, archive } = fixture(t)
  writeFileSync(join(root, 'src/main.js'), 'test')
  pack('src/main.js', 'src/main.js')
  assert.throws(() => sourceManifest(archive), /Duplicate|Unsafe/)
  symlinkSync('main.js', join(root, 'src/alias.js'))
  pack('.')
  assert.throws(() => sourceManifest(root), /Unsafe/)
  assert.throws(() => sourceManifest(archive), /Unsafe/)
  await assert.rejects(verifyPackage('unknown'), /Unknown function/)
})
