import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkoutSchema, isPrivateCheckoutCollection } from '../appwrite-functions/reservation-api/src/au-checkout-storage.js'
import { resolveAppwriteControlConfig } from './appwrite-control-endpoint.mjs'
import { validateAttributeDefinition, validateIndexDefinition } from './review-schema.mjs'

const required = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_CAKE_DATABASE_ID', 'APPWRITE_API_KEY']
const methods = {
  string: 'createStringAttribute', integer: 'createIntegerAttribute',
  datetime: 'createDatetimeAttribute', boolean: 'createBooleanAttribute',
}
const reservationFields = {
  checkoutMethod: 'string(32)?', checkoutStage: 'string(32)?', checkoutQuoteHash: 'string(64)?',
  checkoutState: 'string(32)?', checkoutAttemptNumber: 'integer?', refundedCents: 'integer?',
}

class MigrationError extends Error {}
function fail(code) { throw new MigrationError('AU_CHECKOUT_SCHEMA_' + code) }

function attributes(fields) {
  return Object.entries(fields).map(([key, field]) => {
    const match = /^(string\((\d+)\)|integer|boolean|datetime)(\?)?$/.exec(field)
    if (!match) fail('INVALID_CONTRACT')
    const [, type, size, optional] = match
    return { key, required: !optional, ...(size ? { type: 'string', size: Number(size) } : { type }) }
  })
}

const definitions = [
  { collectionId: 'reservations', attributes: attributes(reservationFields) },
  ...Object.entries(checkoutSchema).map(([collectionId, schema]) => ({
    collectionId, attributes: attributes(schema.fields),
    indexes: schema.unique.map(columns => ({
      key: 'uq_' + columns.at(-1), type: 'unique', attributes: columns, orders: columns.map(() => 'asc'),
    })),
  })),
]

export function buildAuCheckoutSchemaTargets(env) {
  const databaseId = env.APPWRITE_CAKE_DATABASE_ID
  const projectId = env.APPWRITE_PROJECT_ID
  const mode = env.AU_STRIPE_ENVIRONMENT
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id)
  if (!validId(databaseId) || !validId(projectId) ||
      (env.MARKET !== undefined && env.MARKET !== 'AU') ||
      (env.APPWRITE_CAKE_RESERVATIONS_TABLE_ID ?? 'reservations') !== 'reservations' ||
      Object.entries(env).some(([key, id]) => key.endsWith('_TABLE_ID') && Object.hasOwn(checkoutSchema, id))) fail('INVALID_TARGET')

  // Never fall back to the legacy KR database. Additional AU targets must be explicitly pinned.
  const knownMode = databaseId === 'ca_test_cake_au' ? 'sandbox' : databaseId === 'verygood_cake_au' ? 'live' : null
  const active = mode ?? knownMode
  if (!['sandbox', 'live'].includes(active) || (knownMode && knownMode !== active) ||
      databaseId === 'verygood_cake' || /(^|[._-])kr($|[._-])/i.test(databaseId)) fail('INVALID_TARGET')
  const prefix = active === 'live' ? 'AU_STRIPE_LIVE_' : 'AU_STRIPE_SANDBOX_'
  const db = env[prefix + 'DATABASE_ID']
  const project = env[prefix + 'PROJECT_ID']
  if ((!knownMode && (!db || !project)) || (db !== undefined && db !== databaseId) ||
      (project !== undefined && project !== projectId) ||
      (active === 'live' && env.AU_STRIPE_SANDBOX_DATABASE_ID === databaseId)) fail('INVALID_TARGET')
  return { databaseId, projectId, ...resolveAppwriteControlConfig(env, env.APPWRITE_ENDPOINT) }
}

async function createAdapter(env, target) {
  const { Client, Databases } = await import('node-appwrite')
  const client = new Client().setEndpoint(target.controlEndpoint).setProject(target.projectId)
    .setKey(env.APPWRITE_API_KEY).setSelfSigned(target.controlSelfSigned)
  const db = new Databases(client)
  return {
    getDatabase: p => db.get(p), getCollection: p => db.getCollection(p),
    getAttribute: p => db.getAttribute(p), getIndex: p => db.getIndex(p),
    createCollection: p => db.createCollection(p), createIndex: p => db.createIndex(p),
    ...Object.fromEntries(Object.values(methods).map(name => [name, p => db[name](p)])),
  }
}

function validateItem(collectionId, kind, expected, current) {
  if (current?.key !== expected.key || current.status !== 'available') fail('DRIFT_' + collectionId + '_' + expected.key)
  try {
    if (kind === 'attribute') validateAttributeDefinition(collectionId, expected, current)
    else {
      // Older metadata uses ASC, while the Node SDK sends OrderBy.Asc as asc.
      const orders = current.orders?.map(order => order.toLowerCase())
      validateIndexDefinition(collectionId, expected, { ...current, orders })
      // A prefix-only unique index changes which provider IDs can be stored.
      if (current.lengths != null && (!Array.isArray(current.lengths) ||
          (current.lengths.length && current.lengths.length !== expected.attributes.length) ||
          current.lengths.some(length => length !== 0 && length !== null))) fail('INDEX_PREFIX')
    }
  } catch { fail('DRIFT_' + collectionId + '_' + expected.key) }
}

function validateTable(table, databaseId, collectionId) {
  if (table?.$id !== collectionId || table.databaseId !== databaseId || table.enabled !== true ||
      (collectionId !== 'reservations' && (table.name !== collectionId || !isPrivateCheckoutCollection(table)))) {
    fail('DRIFT_' + collectionId)
  }
}

// Read every collection before the first write, including the last event index.
async function inspect(adapter, databaseId) {
  const database = await adapter.getDatabase({ databaseId })
  if (database?.$id !== databaseId || database.enabled !== true) fail('DATABASE_DRIFT')
  const create = []
  for (const definition of definitions) {
    const { collectionId } = definition
    const privateStore = collectionId !== 'reservations'
    let table
    try {
      table = await adapter.getCollection({ databaseId, collectionId })
      validateTable(table, databaseId, collectionId)
    } catch (error) {
      if (!privateStore || error?.code !== 404 || (error.type && error.type !== 'collection_not_found')) throw error
      create.push({ kind: 'collection', collectionId })
    }

    for (const kind of privateStore ? ['attribute', 'index'] : ['attribute']) {
      const field = kind === 'attribute' ? 'attributes' : 'indexes'
      const expected = definition[field]
      const current = table ? table[field] : []
      if (!Array.isArray(current) || new Set(current.map(a => a.key)).size !== current.length ||
          (privateStore && current.some(a => !expected.some(e => e.key === a.key)))) fail('DRIFT_' + collectionId)
      for (const item of expected) {
        const actual = current.find(a => a.key === item.key)
        if (actual) validateItem(collectionId, kind, item, actual)
        else create.push({ kind, collectionId, item })
      }
    }
  }
  return create
}

async function applyChange(adapter, databaseId, change, { attempts = 30, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const { kind, collectionId, item } = change
  const target = { databaseId, collectionId }
  if (kind === 'collection') {
    await adapter.createCollection({ ...target, name: collectionId, enabled: true, documentSecurity: false, permissions: [] })
    validateTable(await adapter.getCollection(target), databaseId, collectionId)
    return
  }
  if (kind === 'attribute') {
    const { type, ...params } = item
    await adapter[methods[type]]({ ...target, ...params })
  } else {
    await adapter.createIndex({ ...target, ...item })
  }

  for (let n = 0; n < attempts; n++) {
    const params = { ...target, key: item.key }
    const current = kind === 'attribute' ? await adapter.getAttribute(params) : await adapter.getIndex(params)
    if (current.status === 'available') return validateItem(collectionId, kind, item, current)
    if (!['processing', 'pending'].includes(current.status)) fail('CREATE_FAILED_' + collectionId + '_' + item.key)
    if (n + 1 < attempts) await sleep(1000)
  }
  fail('TIMEOUT_' + collectionId + '_' + item.key)
}

export async function runAuCheckoutSchemaMigration({ env = process.env, mode = 'dry-run', adapter, waitOptions } = {}) {
  if (!['dry-run', 'apply'].includes(mode)) fail('INVALID_MODE')
  if (mode === 'apply' && env.MARKET !== 'AU') fail('APPLY_REQUIRES_AU')
  if (!adapter && required.some(key => !env[key]?.trim())) {
    if (mode === 'apply') fail('MISSING_CONFIGURATION')
    return { mode, network: false, safeToApply: false, required }
  }
  const target = buildAuCheckoutSchemaTargets(env)
  const db = adapter ?? await createAdapter(env, target)
  const { databaseId, projectId } = target
  const create = await inspect(db, databaseId)
  if (mode === 'apply') {
    for (const change of create) await applyChange(db, databaseId, change, waitOptions)
    if ((await inspect(db, databaseId)).length) fail('POSTCHECK_DRIFT')
  }
  return { mode, projectId, databaseId, safeToApply: true, applied: mode === 'apply', create }
}

export async function runAuCheckoutSchemaMigrationCommand({ args = process.argv.slice(2), env = process.env, adapter } = {}) {
  if (args.length > 1 || (args.length && !['--dry-run', '--apply'].includes(args[0]))) fail('INVALID_ARGUMENTS')
  return runAuCheckoutSchemaMigration({ env, adapter, mode: args[0] === '--apply' ? 'apply' : 'dry-run' })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(await runAuCheckoutSchemaMigrationCommand(), null, 2))
  } catch (error) {
    // Do not print SDK responses, request URLs, credentials or raw exception messages.
    console.error(error instanceof MigrationError ? error.message : 'AU_CHECKOUT_SCHEMA_MIGRATION_FAILED')
    process.exitCode = 1
  }
}
