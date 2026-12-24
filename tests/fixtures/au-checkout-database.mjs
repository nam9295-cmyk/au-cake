import { RENEWAL_CONTRACT } from '../../appwrite-functions/reservation-api/src/au-renewal.js'
import { randomBytes, randomUUID } from 'node:crypto'
import { accountEnv, metadataDb } from './customer-account/metadata.mjs'
import { AppwriteException } from '../reservation-sdk.mjs'
import { hashReviewCouponCode } from '../../appwrite-functions/reservation-api/src/business.js'
import { resolveReservationConfig } from '../../appwrite-functions/reservation-api/src/main.js'

export const env = {
  ...accountEnv,
  APPWRITE_FUNCTION_PROJECT_ID: 'checkout-test',
  REVIEW_COUPON_HMAC_SECRET: randomBytes(32).toString('base64url'),
  AU_RENEWAL_WRITES_ENABLED: 'true',
  AU_STRIPE_CHECKOUT_ENABLED: 'true',
  AU_STRIPE_ENVIRONMENT: 'sandbox',
  AU_STRIPE_SANDBOX_ACCOUNT_ID: 'acct_localFixture',
  AU_STRIPE_SANDBOX_PROJECT_ID: 'checkout-test',
  AU_STRIPE_SANDBOX_DATABASE_ID: 'cake-db',
}
export const options = {
  now: new Date('2026-12-15T00:00:00Z'),
  renewalPolicy: { enabled: true },
  chocolateWritesEnabled: true,
  verifiedCustomerUserId: 'member-a',
  runtimeConfig: resolveReservationConfig(env),
}
export const card = { version: 1, method: 'stripe', fulfilment: 'pickup' }
export function order(changes = {}) {
  return {
    contractVersion: RENEWAL_CONTRACT, requestId: randomUUID(),
    customerName: 'Checkout Fixture', customerPhone: '0491570006', customerEmail: 'checkout@example.invalid',
    pickupDate: '2026-12-18', pickupTime: '12:00', privacyConsent: true, checkout: card,
    orderLines: [{ lineId: 'a', offerId: 'almond-triangle-6pack', quantity: 1 }],
    ...changes,
  }
}

// Each transaction sees a snapshot. Conflicting creates and concurrent changes
// to the same coupon abort the entire write set, including any staged attempts.
export function checkoutDb({ transactions = true, failAt, publicPayments = false } = {}) {
  const rows = new Map()
  const staged = new Map()
  const writes = []
  const key = (collection, id) => collection + '/' + id
  const conflict = () => { throw new AppwriteException('conflict', 409) }
  const failOnce = step => {
    if (failAt !== step) return
    failAt = undefined
    throw new Error('injected ' + step)
  }
  function view(id) {
    if (!id) return rows
    if (!staged.has(id)) throw new Error('invalid transaction')
    return staged.get(id).view
  }
  function write({ collectionId, documentId, transactionId, data, permissions }, create) {
    const table = view(transactionId)
    const path = key(collectionId, documentId)
    const previous = table.get(path)
    if (create && previous) conflict()
    if (!create && !previous) throw new AppwriteException('missing', 404)
    failOnce((create ? 'create:' : 'update:') + collectionId)
    const row = { ...previous, ...structuredClone(data), $id: documentId }
    writes.push({ collectionId, transactionId, permissions, row })
    table.set(path, row)
    if (transactionId) staged.get(transactionId).dirty.add(path)
    return structuredClone(row)
  }
  const meta = metadataDb()
  const collections = ['au_payments', 'au_provider_events', 'au_payment_claims', 'au_checkout_outbox'].map($id => ({
    $id, enabled: true, documentSecurity: false, $permissions: publicPayments ? ['read("any")'] : [],
  }))
  return {
    ...meta, writes,
    async getCollection({ collectionId }) { return collections.find(c => c.$id === collectionId) },
    async listCollections(args) {
      const result = await meta.listCollections(args)
      if (args.databaseId === 'cake-db') result.collections.push(...collections)
      return { collections: result.collections, total: result.collections.length }
    },
    all(collectionId, transactionId) {
      return [...view(transactionId)].filter(([k]) => k.startsWith(collectionId + '/')).map(([, v]) => v)
    },
    seedCoupon(code = 'FOXKIWI7Q2MK') {
      const collection = code.startsWith('JENNIE') ? 'manual_coupons' : 'review_coupons'
      rows.set(key(collection, 'coupon'), {
        $id: 'coupon', codeHash: hashReviewCouponCode(code, options.runtimeConfig.reviewCouponHmacSecret),
        codeLast4: code.slice(-4), rewardPercent: 5, scope: 'cake', status: 'active', expiresAt: '2027-01-01T00:00:00Z',
      })
      return order({ promoCode: code, orderLines: [{ lineId: 'a', offerId: 'cupcake-half-dozen', quantity: 1 }] })
    },
    async getDocument({ collectionId, documentId, transactionId }) {
      const row = view(transactionId).get(key(collectionId, documentId))
      if (!row) throw new AppwriteException('missing', 404)
      return structuredClone(row)
    },
    async listDocuments({ collectionId, transactionId, queries }) {
      const { attribute, values } = JSON.parse(queries[0])
      const documents = this.all(collectionId, transactionId).filter(row => values.includes(row[attribute]))
      return { documents: structuredClone(documents), total: documents.length }
    },
    async createDocument(input) { return write(input, true) },
    async updateDocument(input) { return write(input, false) },
    ...(transactions && {
      async createTransaction() {
        failOnce('begin')
        const $id = randomUUID()
        staged.set($id, { snapshot: new Map(rows), view: new Map(rows), dirty: new Set() })
        return { $id }
      },
      async updateTransaction({ transactionId, commit, rollback }) {
        const tx = staged.get(transactionId)
        staged.delete(transactionId)
        if (rollback) return
        if (!commit || !tx) throw new Error('missing transaction')
        failOnce('beforeCommit')
        for (const k of tx.dirty) if (rows.get(k) !== tx.snapshot.get(k)) conflict()
        for (const k of tx.dirty) rows.set(k, tx.view.get(k))
        failOnce('afterCommit')
      },
    }),
  }
}
