// Local only. Builds archives with the repository packagers, never uploads or
// imports code from supplied sources. Run at the repository root:
// node scripts/verify-appwrite-packages.mjs --ref HEAD
// node scripts/verify-appwrite-packages.mjs --worktree  (before committing)
// node scripts/verify-appwrite-packages.mjs --function reservation-api --source /tmp/source.tar.gz --json
// --source also accepts an unpacked source directory. Differences exit 1.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createReservationApiArchive } from './reservation-api-deploy-rollout.mjs'
import { createNotificationArchive } from './reservation-notification-deploy-runtime.mjs'
import { createBookingReminderArchive } from './booking-reminder-deploy-runtime.mjs'
import { createReviewApiArchive } from './review-api-deploy-runtime.mjs'

const builders = {
  'reservation-api': createReservationApiArchive,
  'reservation-notification': createNotificationArchive,
  'booking-reminder': createBookingReminderArchive,
  'review-api': createReviewApiArchive,
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const git = (...args) => execFileSync('git', args)
const maxBytes = 16 * 1024 * 1024

function validatePath(name) {
  if (!name.split('/').every(part => /^[a-zA-Z0-9_.-]+$/.test(part) && !['.', '..'].includes(part))) {
    throw new Error('Unsafe package path')
  }
}

function runtimeFile(name) {
  return !basename(name).startsWith('._') && /\.(?:[cm]?js|json|node|wasm|sh)$/.test(name)
}

// Never extract an archive onto disk. Reject links, ambiguous filenames,
// duplicate members and special devices before reading individual file bytes.
export function sourceManifest(source) {
  const files = new Map()
  let bytes = 0
  function add(name, data) {
    if (files.has(name)) throw new Error('Duplicate package entry: ' + name)
    bytes += data.length
    if (bytes > maxBytes) throw new Error('Package source too large')
    files.set(name, digest(data))
  }
  function visit(dir) {
    for (const entry of readdirSync(join(source, dir), { withFileTypes: true })) {
      const name = dir + entry.name
      validatePath(name)
      if (entry.isDirectory()) visit(name + '/')
      else if (!entry.isFile()) throw new Error('Unsafe package entry: ' + name)
      else if (runtimeFile(name)) {
        const path = join(source, name)
        if (lstatSync(path).size > maxBytes) throw new Error('Package source too large')
        add(name, readFileSync(path))
      }
    }
  }
  const stat = lstatSync(source)
  if (stat.isDirectory()) visit('')
  else {
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid source archive')
    const archive = readFileSync(source)
    // GNU tar needs an explicit gzip flag when reading from a pipe.
    const flags = archive[0] === 0x1f && archive[1] === 0x8b ? 'zf' : 'f'
    const tar = (operation, ...args) => execFileSync('tar', [operation + flags, '-', ...args], {
      input: archive, maxBuffer: maxBytes, timeout: 10000,
      env: { PATH: process.env.PATH, COPYFILE_DISABLE: '1', LC_ALL: 'C' },
    })
    const names = tar('-t').toString().replace(/\n$/, '').split('\n')
    const details = tar('-tv').toString().replace(/\n$/, '').split('\n')
    if (names.length !== details.length || names.length > 1000) throw new Error('Invalid archive listing')
    const members = []
    for (const [i, raw] of names.entries()) {
      const type = details[i][0]
      if (!['d', '-'].includes(type)) throw new Error('Unsafe archive entry')
      if (type === 'd' && (raw === './' || raw === '.')) continue
      const name = raw.replace(/^\.\//, '').replace(/\/$/, '')
      validatePath(name)
      if (type === '-' && runtimeFile(name)) members.push([name, raw])
    }
    for (const [name, raw] of members) add(name, tar('-xO', '--', raw))
  }
  return Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b)))
}

export function differences(expected, actual) {
  const paths = new Set([...Object.keys(expected), ...Object.keys(actual)])
  return [...paths].sort().flatMap(path => {
    if (!Object.hasOwn(actual, path)) return [{ path, reason: 'missing' }]
    if (!Object.hasOwn(expected, path)) return [{ path, reason: 'extra' }]
    if (expected[path] !== actual[path]) return [{ path, reason: 'hash mismatch' }]
    return []
  })
}

// Shared copies in the archive come from canonical sources, not stale mirrors
// under each function. Generated full-release sales flags must match Git too.
function sourcePath(id, name) {
  if (name.startsWith('shared/reservation-api/')) return 'appwrite-functions/reservation-api/src/' + basename(name)
  if (name.startsWith('shared/')) return 'appwrite-functions/shared/' + basename(name)
  return 'appwrite-functions/' + id + '/' + name
}

export async function verifyPackage(id, ref, source, { worktree = false } = {}) {
  if (!Object.hasOwn(builders, id)) throw new Error('Unknown function')
  if (worktree && (ref || source)) throw new Error('Use --worktree only for local archives, without --ref or --source')
  const commit = worktree ? null : git('rev-parse', '--verify', '--end-of-options', (ref ?? 'HEAD') + '^{commit}').toString().trim()
  const archive = await builders[id]({ phase: 'full' })
  try {
    const local = sourceManifest(archive.path)
    const actual = source ? sourceManifest(resolve(source)) : local
    const expected = {}
    const paths = new Set(Object.keys(local))
    const prefix = 'appwrite-functions/' + id + '/'
    // Catch omissions from the runtime allowlist, including new Family modules.
    // au-renewal-seo.js is frontend-only and excluded by the API packager.
    const listing = worktree
      ? git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'appwrite-functions')
      : git('ls-tree', '-r', '--name-only', commit, 'appwrite-functions')
    const tracked = new Set(listing.toString().trim().split('\n'))
    if (id === 'booking-reminder' || id === 'reservation-notification') paths.add('shared/reservation-api/au-booking-location.js')
    if (id === 'booking-reminder') paths.add('src/node16-compat.js')
    for (const path of tracked) {
      if (path.startsWith(prefix + 'src/') && runtimeFile(path) && path !== 'appwrite-functions/reservation-api/src/au-renewal-seo.js') {
        paths.add(path.slice(prefix.length))
      }
    }
    for (const path of paths) {
      const original = sourcePath(id, path)
      if (tracked.has(original)) expected[path] = digest(worktree ? readFileSync(original) : git('cat-file', 'blob', commit + ':' + original))
    }
    return { id, commit, expected, actual, differences: differences(expected, actual) }
  } finally {
    await archive.cleanup()
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    function: { type: 'string' }, ref: { type: 'string' }, source: { type: 'string' }, json: { type: 'boolean' }, worktree: { type: 'boolean' },
  } })
  if (values.source && !values.function) throw new Error('Use --function with --source')
  const reports = []
  for (const id of values.function ? [values.function] : Object.keys(builders)) {
    const report = await verifyPackage(id, values.ref, values.source, { worktree: values.worktree })
    reports.push(report)
    if (report.differences.length) process.exitCode = 1
    if (!values.json) {
      console.log(id, Object.keys(report.actual).length, 'files against', report.commit ?? 'working tree', report.differences.length ? 'DIFF' : 'OK')
      for (const diff of report.differences) console.log(' ', diff.reason, diff.path)
    }
  }
  if (values.json) console.log(JSON.stringify(reports, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
