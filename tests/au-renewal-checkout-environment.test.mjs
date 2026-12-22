import test from 'node:test'
import assert from 'node:assert/strict'
import { checkoutDb, env } from './fixtures/au-checkout-database.mjs'
import { fixture } from './fixtures/au-stripe.mjs'
import { resolveReservationConfig, createReservationHandler } from '../appwrite-functions/reservation-api/src/main.js'
import { assertCustomerResourceInventory, resolveCustomerAccountResources } from '../appwrite-functions/reservation-api/src/customer-account-readiness.js'
import * as storage from '../appwrite-functions/reservation-api/src/au-checkout-storage.js'

const liveEnv = { ...env, AU_STRIPE_ENVIRONMENT: 'live', AU_STRIPE_LIVE_ACCOUNT_ID: 'acct_liveFixture',
  AU_STRIPE_LIVE_PROJECT_ID: env.APPWRITE_FUNCTION_PROJECT_ID, AU_STRIPE_LIVE_DATABASE_ID: 'cake-db',
  AU_STRIPE_SANDBOX_DATABASE_ID: 'another' }
const checkout = input => resolveReservationConfig(input).checkout

test('AU mode, account, project and database are explicit and cannot cross environments', () => {
  for (const [input, live] of [[env, false], [liveEnv, true]]) {
    const prefix = live ? 'AU_STRIPE_LIVE_' : 'AU_STRIPE_SANDBOX_'
    const forbidden = live ? 'ca_test_cake_au' : 'verygood_cake_au'
    assert.deepEqual(checkout(input), { accountId: input[prefix + 'ACCOUNT_ID'], projectId: env.APPWRITE_FUNCTION_PROJECT_ID,
      databaseId: 'cake-db', environment: input.AU_STRIPE_ENVIRONMENT, livemode: live })
    for (const changes of [{ MARKET: 'KR' }, { AU_STRIPE_ENVIRONMENT: 'test' }, { [prefix + 'ACCOUNT_ID']: 'acct_bad_id' },
      { [prefix + 'DATABASE_ID']: 'other' }, { [prefix + 'PROJECT_ID']: 'other' }, { AU_STRIPE_CHECKOUT_ENABLED: 'false' },
      { [prefix + 'DATABASE_ID']: forbidden, APPWRITE_CAKE_DATABASE_ID: forbidden }, { OTHER_TABLE_ID: 'au_payments' }]) {
      assert.equal(checkout({ ...input, ...changes }), null)
    }
    for (const flag of [undefined, '', 'TRUE', true, '0']) {
      assert.equal(storage.checkoutConfig({ ...input, AU_STRIPE_CHECKOUT_ENABLED: flag }, true), null)
    }
    const disabled = { ...input, AU_STRIPE_CHECKOUT_ENABLED: 'false' }
    assert.equal(storage.checkoutConfig(disabled, 'true'), null)
    assert.deepEqual(storage.checkoutConfig(disabled, true), checkout(input))
  }
  assert.equal(checkout({ ...liveEnv, AU_STRIPE_SANDBOX_DATABASE_ID: 'cake-db' }), null)
  assert.equal(checkout({ ...liveEnv, AU_STRIPE_SANDBOX_ACCOUNT_ID: liveEnv.AU_STRIPE_LIVE_ACCOUNT_ID }), null)
})

test('member resource inventory only accepts private tables on the active DB, including when off', async () => {
  for (const input of [env, liveEnv]) {
    const config = { ...input, AU_STRIPE_CHECKOUT_ENABLED: 'false' }
    const resources = resolveCustomerAccountResources(config)
    await assertCustomerResourceInventory(checkoutDb(), config, resources)
    await assert.rejects(assertCustomerResourceInventory(checkoutDb({ publicPayments: true }), config, resources), /UNSAFE_ACL/)
    for (const mode of ['invalid', input === env ? 'live' : 'sandbox']) {
      await assert.rejects(assertCustomerResourceInventory(checkoutDb(), { ...config, AU_STRIPE_ENVIRONMENT: mode }, resources))
    }
  }
})

async function health(f, changes) {
  const handler = createReservationHandler({ now: () => f.now, env: { ...f.config, ...changes }, servicesForRequest: () => ({ databases: f.db }) })
  const response = await handler({ req: { headers: {}, bodyJson: { action: 'renewal-health' } }, res: { json: body => body }, log() {}, error() {} })
  return response.result.stripeCheckoutEnabled
}

for (const live of [false, true]) {
  const mode = live ? 'live' : 'sandbox'
  test(mode + ' health and starts fail closed on a wrong key, webhook secret or origin', async () => {
    const f = await fixture({ live })
    assert.equal(await health(f), true)
    for (const changes of [{ STRIPE_SECRET_KEY: (live ? 'sk_test_' : 'sk_live_') + 'wrong' },
      { STRIPE_WEBHOOK_SECRET: '' }, { AU_STRIPE_RETURN_ORIGIN: 'http://127.0.0.1:4242' },
      { AU_RENEWAL_WRITES_ENABLED: 'false' }]) {
      assert.equal(await health(f, changes), false)
      const original = { ...f.config }
      Object.assign(f.config, changes)
      assert.equal((await f.call('start')).status, 503)
      Object.assign(f.config, original)
    }
    assert.equal(f.calls.length, 0)
    f.account = 'acct_wrong'
    assert.equal((await f.call('start')).status, 503)
    assert.equal(f.posts.length, 0)
  })

  test(mode + ' signed envelopes, retrieved sessions and admin recovery reject the opposite mode', async () => {
    const f = await fixture({ live })
    await f.start()
    f.pay()
    const opposite = (live ? 'cs_test_' : 'cs_live_') + 'other'
    const event = object => ({ data: { object: { object: 'checkout.session', id: f.session.id, ...object } } })
    for (const change of [{ livemode: !live }, { livemode: undefined }, { account: 'acct_other' },
      event({ id: opposite }), event({ livemode: !live })]) {
      assert.equal((await f.webhook(change)).body.code, 'INVALID_CHECKOUT')
    }
    assert.equal(f.events().length, 0)
    f.session.livemode = !live
    assert.equal((await f.call('status')).status, 409)
    assert.equal(f.outbox().length, 0)
    f.user = 'admin-a'
    f.attempt().stripeSessionId = opposite
    assert.equal((await f.admin('reconcile')).status, 409)
    assert.ok(!f.calls.some(c => c.path.endsWith(opposite)))
  })

  test(mode + ' signed settlement, refund and admin reconciliation survive the kill switch', async () => {
    const f = await fixture({ live, guest: true })
    await f.start()
    assert.equal(f.attempt().environment, mode)
    assert.match(f.session.id, live ? /^cs_live_/ : /^cs_test_/)
    f.config.AU_STRIPE_CHECKOUT_ENABLED = 'false'
    f.pay()
    assert.equal((await f.call('start')).status, 503)
    assert.equal((await f.webhook()).status, 200)
    assert.equal((await f.call('status')).body.result.status, 'paid')
    const refund = { object: 'refund', id: 're_test', currency: 'aud', amount: 1500,
      payment_intent: 'pi_one', status: 'succeeded', livemode: live }
    const notify = object => f.webhook({ id: 'evt_refund', type: 'refund.updated', data: { object } })
    assert.equal((await notify({ ...refund, livemode: !live })).body.code, 'INVALID_CHECKOUT')
    assert.equal(f.events().length, 1)
    f.refunds = [{ ...refund, livemode: !live }]
    assert.equal((await notify(refund)).status, 409)
    assert.equal(f.row().refundedCents ?? 0, 0)
    f.refunds = [refund]
    assert.equal((await notify({ ...refund, livemode: undefined })).status, 200)
    f.user = 'admin-a'
    assert.equal((await f.admin('reconcile')).body.result.balanceCents, 4500)
    assert.equal(f.outbox().length, 1)
    assert.equal(f.posts.length, 1)
  })
}
