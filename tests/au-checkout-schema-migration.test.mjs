import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { checkoutSchema } from '../appwrite-functions/reservation-api/src/au-checkout-storage.js'

const env = {
  MARKET: 'AU', APPWRITE_CAKE_DATABASE_ID: 'ca_test_cake_au', APPWRITE_PROJECT_ID: 'fixture',
  APPWRITE_ENDPOINT: 'https://service.invalid/v1', APPWRITE_CONTROL_ENDPOINT: 'https://localhost:8081/v1',
  APPWRITE_CONTROL_SELF_SIGNED: 'true', APPWRITE_API_KEY: 'never-print-this',
}
const migration = () => import('../scripts/migrate-au-checkout-schema.mjs')
const databaseId = env.APPWRITE_CAKE_DATABASE_ID
const waitOptions = { attempts: 3, sleep: async () => {} }
const options = { env, waitOptions, mode: 'apply' }

// The adapter exposes no update/delete or document operations.
function fake() {
  const tables = new Map(), writes = [], reads = []
  const table = id => ({ $id: id, name: id, databaseId, enabled: true, $permissions: [],
    documentSecurity: false, attributes: [], indexes: [] })
  const reservations = table('reservations')
  reservations.$permissions.push('read("user:operator")')
  reservations.attributes.push({ key: 'unrelated', type: 'string' })
  tables.set('reservations', reservations)
  function record(params) {
    assert.equal(params.databaseId, databaseId)
    for (const t of tables.values()) {
      assert.ok([...t.attributes, ...t.indexes].every(a => !a.status || a.status === 'available'))
    }
    writes.push(params)
  }
  function add(type) {
    return async ({ databaseId, collectionId, ...attribute }) => {
      record({ databaseId, collectionId, ...attribute })
      const bounds = type === 'integer' ? { min: -(2n ** 63n), max: 2n ** 63n - 1n } : {}
      tables.get(collectionId).attributes.push({ ...attribute, ...bounds, type, status: 'processing' })
    }
  }
  function poll(field) {
    return async ({ collectionId, key }) => {
      reads.push(field)
      const a = tables.get(collectionId)[field].find(item => item.key === key)
      if (a.status === 'processing') { a.status = 'available'; return { ...a, status: 'processing' } }
      return a
    }
  }
  const adapter = {
    async getDatabase(p) { reads.push('db'); return { $id: p.databaseId, enabled: true } },
    async getCollection(p) {
      reads.push(p.collectionId)
      assert.equal(p.databaseId, databaseId)
      if (!tables.has(p.collectionId)) throw Object.assign(Error('absent'), { code: 404, type: 'collection_not_found' })
      return structuredClone(tables.get(p.collectionId))
    },
    async createCollection(p) {
      record(p)
      assert.deepEqual(p.permissions, [])
      assert.equal(p.documentSecurity, false)
      assert.equal(p.enabled, true)
      assert.ok(!tables.has(p.collectionId))
      tables.set(p.collectionId, { ...table(p.collectionId), name: p.name })
    },
    createStringAttribute: add('string'), createIntegerAttribute: add('integer'),
    createBooleanAttribute: add('boolean'), createDatetimeAttribute: add('datetime'),
    async createIndex({ databaseId, collectionId, ...index }) {
      record({ databaseId, collectionId, ...index })
      const target = tables.get(collectionId)
      assert.ok(index.attributes.every(key => target.attributes.some(a => a.key === key)))
      target.indexes.push({ ...index, status: 'processing' })
    },
    getAttribute: poll('attributes'), getIndex: poll('indexes'),
  }
  return { adapter, tables, writes, reads, reservations }
}

test('CLI offline plan is the default, rejects malformed commands and never prints secrets', () => {
  const run = (...args) => spawnSync(process.execPath, ['scripts/migrate-au-checkout-schema.mjs', ...args],
    { encoding: 'utf8', env: { PATH: process.env.PATH, APPWRITE_API_KEY: env.APPWRITE_API_KEY } })
  const plan = run()
  assert.equal(plan.status, 0)
  assert.deepEqual(JSON.parse(plan.stdout), JSON.parse(run('--dry-run').stdout))
  assert.equal(JSON.parse(plan.stdout).network, false)
  for (const args of [['--apply'], ['--apply', '--dry-run'], ['--apply=true'], ['--force']]) {
    const r = run(...args)
    assert.notEqual(r.status, 0)
    assert.doesNotMatch(r.stderr + r.stdout, /never-print-this|Error:|at file:/)
  }
  assert.doesNotMatch(plan.stdout, /never-print-this/)
})

test('self-hosted control endpoint is validated, wrong targets fail before any reads or writes', async () => {
  const { buildAuCheckoutSchemaTargets, runAuCheckoutSchemaMigration: run } = await migration()
  const target = buildAuCheckoutSchemaTargets(env)
  assert.equal(target.controlEndpoint, env.APPWRITE_CONTROL_ENDPOINT)
  assert.equal(target.controlSelfSigned, true)
  assert.ok(!JSON.stringify(target).includes(env.APPWRITE_API_KEY))
  const { adapter, reads } = fake()
  for (const patch of [{ MARKET: 'KR' }, { MARKET: undefined }, { APPWRITE_CAKE_DATABASE_ID: 'verygood_cake' },
    { APPWRITE_CAKE_DATABASE_ID: 'verygood_cake_kr' }, { APPWRITE_CAKE_RESERVATIONS_TABLE_ID: 'class_reservations' },
    { APPWRITE_CONTROL_ENDPOINT: 'https://outside.invalid/v1' }, { APPWRITE_CAKE_DATABASE_ID: '' },
    { AU_STRIPE_ENVIRONMENT: 'live' }, { AU_STRIPE_SANDBOX_DATABASE_ID: 'other' },
    { AU_STRIPE_SANDBOX_PROJECT_ID: 'other' }, { APPWRITE_SETTINGS_TABLE_ID: 'au_payments' }]) {
    await assert.rejects(run({ ...options, adapter, env: { ...env, ...patch } }))
  }
  assert.equal(reads.length, 0)
})

test('dry-run reads all targets without writing, apply waits for every definition and repeats as a no-op', async () => {
  const { runAuCheckoutSchemaMigration: run } = await migration()
  const { adapter, tables, writes, reads, reservations } = fake()
  const acl = structuredClone(reservations.$permissions)
  const dry = await run({ adapter, env })
  assert.equal(dry.mode, 'dry-run')
  assert.equal(dry.safeToApply, true)
  assert.equal(writes.length, 0)
  assert.ok(Object.keys(checkoutSchema).every(id => reads.includes(id)))
  assert.ok(!JSON.stringify(dry).includes(env.APPWRITE_API_KEY))
  const result = await run({ ...options, adapter })
  assert.equal(result.applied, true)
  assert.equal(writes.length, 62)
  assert.deepEqual(reservations.$permissions, acl)
  const shape = a => [a.key, a.type, a.size, a.required]
  assert.deepEqual(reservations.attributes.slice(1).map(shape).sort(), [
    ['checkoutMethod', 'string', 32, false], ['checkoutStage', 'string', 32, false],
    ['checkoutQuoteHash', 'string', 64, false], ['checkoutState', 'string', 32, false],
    ['checkoutAttemptNumber', 'integer', undefined, false], ['refundedCents', 'integer', undefined, false],
  ].sort())
  for (const [name, def] of Object.entries(checkoutSchema)) {
    const t = tables.get(name)
    assert.deepEqual(t.attributes.map(shape), Object.entries(def.fields).map(([key, spec]) =>
      [key, spec.match(/^[a-z]+/)[0], spec.includes('(') ? Number(spec.match(/[0-9]+/)[0]) : undefined, !spec.endsWith('?')]))
    assert.deepEqual(t.indexes.map(i => i.attributes), def.unique)
    assert.ok(t.indexes.every(i => i.type === 'unique'))
  }
  assert.equal(reads.filter(k => k === 'attributes').length, 106)
  assert.equal(reads.filter(k => k === 'indexes').length, 10)
  writes.length = 0
  assert.equal((await run({ ...options, adapter })).create.length, 0)
  assert.equal(writes.length, 0)
  tables.get('au_provider_events').indexes.pop()
  tables.get('au_payments').attributes.pop()
  await run({ ...options, adapter })
  assert.equal(writes.length, 2)
})

test('a missing, disabled or mismatched existing target cannot bootstrap a new database or reservations', async () => {
  const { runAuCheckoutSchemaMigration: run } = await migration()
  for (const mutate of [
    f => { f.adapter.getDatabase = async () => ({ $id: 'other', enabled: true }) },
    f => { f.adapter.getDatabase = async () => ({ $id: databaseId, enabled: false }) },
    f => f.tables.delete('reservations'), f => { f.reservations.databaseId = 'other' },
    f => { f.reservations.enabled = false },
    f => { f.adapter.getCollection = async () => { throw Object.assign(Error('denied'), { code: 403 }) } },
  ]) {
    const f = fake()
    mutate(f)
    await assert.rejects(run({ ...options, adapter: f.adapter }))
    assert.equal(f.writes.length, 0)
  }
})

test('preflight blocks all writes on late ACL, field, scope or unique-index drift', async () => {
  const { runAuCheckoutSchemaMigration: run } = await migration()
  const f = fake()
  await run({ ...options, adapter: f.adapter })
  f.writes.length = 0
  f.reservations.attributes.pop()
  const good = structuredClone(f.tables.get('au_provider_events'))
  for (const mutate of [
    t => t.$permissions.push('read("any")'), t => { t.documentSecurity = true }, t => { t.enabled = false },
    t => { t.$id = 'wrong' }, t => { t.attributes[0].required = false },
    t => { t.attributes[0].size++ }, t => { t.attributes[0].default = 'x' }, t => { t.attributes[0].array = true },
    t => { t.attributes[0].status = 'processing' }, t => t.attributes.push({ key: 'extra' }),
    t => { t.indexes[0].type = 'key' }, t => t.indexes[0].attributes.reverse(),
    t => { t.indexes[0].lengths = [0, 1, 0] }, t => { t.indexes[0].status = 'failed' },
    t => t.indexes.push({ ...t.indexes[0] }),
  ]) {
    const table = structuredClone(good)
    mutate(table)
    f.tables.set('au_provider_events', table)
    await assert.rejects(run({ ...options, adapter: f.adapter }), /DRIFT/)
    assert.equal(f.writes.length, 0)
  }
  f.tables.set('au_provider_events', good)
  f.reservations.attributes[1].required = true
  await assert.rejects(run({ ...options, adapter: f.adapter }), /DRIFT/)
  assert.equal(f.writes.length, 0)
})

test('creation aborts on timeout, failed status or inconsistent read-back', async () => {
  const { runAuCheckoutSchemaMigration: run } = await migration()
  for (const status of ['failed', 'stuck', 'processing', 'available']) {
    const f = fake()
    f.adapter.getAttribute = async () => ({ key: 'wrong', status })
    await assert.rejects(run({ ...options, adapter: f.adapter }))
    assert.equal(f.writes.length, 1)
  }
})

test('installed Appwrite SDK uses the control endpoint, reads only in dry-run and serializes a valid unique index', async t => {
  const { Client, OrderBy } = await import('node-appwrite')
  const { runAuCheckoutSchemaMigration: run } = await migration()
  const f = fake()
  await run({ ...options, adapter: f.adapter })
  const table = f.tables.get('au_provider_events')
  table.indexes.pop()
  f.writes.length = 0
  t.mock.method(Client.prototype, 'call', async function (method, url, _headers, params) {
    assert.equal(this.config.project, env.APPWRITE_PROJECT_ID)
    assert.ok(url.href.startsWith(env.APPWRITE_CONTROL_ENDPOINT + '/databases/' + databaseId))
    const [, , , db, , collectionId, kind, key] = url.pathname.split('/')
    const target = { databaseId: db, collectionId }
    if (method === 'get') {
      if (!collectionId) return f.adapter.getDatabase(target)
      if (!kind) return f.adapter.getCollection(target)
      assert.equal(kind, 'indexes')
      return f.adapter.getIndex({ ...target, key })
    }
    assert.equal(method, 'post')
    assert.equal(kind, 'indexes')
    assert.equal(collectionId, 'au_provider_events')
    assert.equal(params.type, 'unique')
    assert.ok((params.orders ?? []).every(value => value === OrderBy.Asc))
    await f.adapter.createIndex({ ...target, ...params, orders: params.attributes.map(() => OrderBy.Asc) })
  })
  assert.equal((await run({ env })).create.length, 1)
  assert.equal(f.writes.length, 0)
  assert.equal((await run(options)).applied, true)
  assert.equal(f.writes.length, 1)
  table.indexes[0].orders = table.indexes[0].orders.map(order => order.toUpperCase())
  assert.equal((await run({ env })).create.length, 0)
  table.indexes[0].orders[0] = 'DESC'
  await assert.rejects(run(options), /DRIFT/)
  assert.equal(f.writes.length, 1)
})
