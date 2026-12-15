import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import * as api from '../scripts/reservation-api-deploy-config.mjs'
import * as mail from '../scripts/reservation-notification-deploy-config.mjs'
import { checkoutConfig } from '../appwrite-functions/reservation-api/src/au-checkout-storage.js'

const nonce = () => randomBytes(32).toString('hex')
function settings(live = false) {
  const database = live ? 'verygood_cake_au' : 'ca_test_cake_au'
  const project = live ? 'fixture-live' : 'fixture-test'
  const prefix = live ? 'AU_STRIPE_LIVE_' : 'AU_STRIPE_SANDBOX_'
  return {
    MARKET: 'AU', APPWRITE_ENDPOINT: 'https://fixture.invalid/v1', APPWRITE_PROJECT_ID: project,
    APPWRITE_API_KEY: nonce(), APPWRITE_CAKE_DATABASE_ID: database, APPWRITE_KIDS_DATABASE_ID: 'kids',
    REVIEW_COUPON_HMAC_SECRET: randomBytes(32).toString('base64url'), CALENDAR_TOKEN_SECRET: nonce(),
    CALENDAR_VIEW_PIN: '123456', REVIEW_ADMIN_USER_IDS: 'admin', RESEND_API_KEY: nonce(),
    RESEND_FROM_EMAIL: 'from@example.invalid', RESEND_TO_EMAILS: 'operator@example.invalid',
    APPWRITE_RESERVATION_API_RUNTIME: 'node-22', APPWRITE_RESERVATION_NOTIFY_RUNTIME: 'node-22',
    AU_STRIPE_BACKEND_DEPLOY_ENABLED: 'true', AU_STRIPE_ENVIRONMENT: live ? 'live' : 'sandbox',
    AU_STRIPE_RETURN_ORIGIN: 'https://au.verygood-chocolate.com',
    STRIPE_SECRET_KEY: (live ? 'sk_live_' : 'sk_test_') + nonce(), STRIPE_WEBHOOK_SECRET: 'whsec_' + nonce(),
    [prefix + 'ACCOUNT_ID']: live ? 'acct_live' : 'acct_sandbox',
    [prefix + 'PROJECT_ID']: project, [prefix + 'DATABASE_ID']: database,
  }
}
for (const live of [false, true]) {
  const mode = live ? 'live' : 'sandbox'
  const prefix = live ? 'AU_STRIPE_LIVE_' : 'AU_STRIPE_SANDBOX_'
  test(mode + ' API opt-in pins Node 22 and propagates only active settings, initially off', () => {
    const input = settings(live)
    const { runtime, runtimeVariables: variables } = api.resolveDeployConfig(input)
    assert.equal(runtime, 'node-22')
    assert.equal(variables.AU_STRIPE_CHECKOUT_ENABLED, 'false')
    assert.ok(!Object.hasOwn(variables, 'AU_RENEWAL_WRITES_ENABLED'))
    assert.ok(!Object.hasOwn(variables, 'AU_RENEWAL_PREORDERS_ENABLED'))
    assert.ok(!Object.hasOwn(variables, 'AU_STRIPE_BACKEND_DEPLOY_ENABLED'))
    const enabled = api.resolveDeployConfig({ ...input, AU_STRIPE_CHECKOUT_ENABLED: 'true',
      AU_RENEWAL_WRITES_ENABLED: 'true', AU_RENEWAL_PREORDERS_ENABLED: 'false',
      [live ? 'AU_STRIPE_SANDBOX_DATABASE_ID' : 'AU_STRIPE_LIVE_DATABASE_ID']: 'other' }).runtimeVariables
    assert.equal(enabled.AU_RENEWAL_WRITES_ENABLED, 'true')
    assert.equal(enabled.AU_RENEWAL_PREORDERS_ENABLED, 'false')
    assert.equal(enabled.AU_STRIPE_RETURN_ORIGIN, input.AU_STRIPE_RETURN_ORIGIN)
    assert.equal(checkoutConfig({ ...enabled, APPWRITE_FUNCTION_PROJECT_ID: input.APPWRITE_PROJECT_ID }).livemode, live)
    assert.ok(!Object.values(enabled).includes('other'))
    const plan = api.buildDryRunPlan(input)
    assert.equal(plan.wouldFailApply, false)
    for (const key of ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET']) {
      assert.equal(api.isSecretFunctionVariable(key), true)
      assert.ok(enabled[key] === input[key])
      assert.ok(plan.function.variableNames.includes(key))
      assert.ok(plan.function.maskedVariables[key])
      assert.ok(!JSON.stringify(plan).includes(input[key]))
      assert.ok(!api.redactReservationDeploymentDiagnostic('Error ' + input[key]).includes(input[key]))
    }
  })

  test(mode + ' deploy blocks wrong credentials, origin, flags, market, DB and project', () => {
    const input = settings(live)
    const forbidden = live ? 'ca_test_cake_au' : 'verygood_cake_au'
    for (const changes of [{ MARKET: 'KR' }, { AU_STRIPE_ENVIRONMENT: 'bad' }, { AU_STRIPE_CHECKOUT_ENABLED: 'yes' },
      { APPWRITE_RESERVATION_API_RUNTIME: undefined }, { APPWRITE_RESERVATION_API_RUNTIME: 'node-16.0' },
      { STRIPE_SECRET_KEY: settings(!live).STRIPE_SECRET_KEY }, { STRIPE_WEBHOOK_SECRET: 'x' },
      { AU_STRIPE_RETURN_ORIGIN: input.AU_STRIPE_RETURN_ORIGIN + '/' }, { AU_RENEWAL_PREORDERS_ENABLED: 'no' },
      { AU_RENEWAL_WRITES_ENABLED: 'TRUE' }, { [prefix + 'PROJECT_ID']: 'other' }, { [prefix + 'DATABASE_ID']: 'other' },
      { [prefix + 'ACCOUNT_ID']: 'bad' }, { APPWRITE_SETTINGS_TABLE_ID: 'au_payments' },
      { [prefix + 'DATABASE_ID']: forbidden, APPWRITE_CAKE_DATABASE_ID: forbidden },
      ...(live ? [{ AU_STRIPE_SANDBOX_ACCOUNT_ID: input.AU_STRIPE_LIVE_ACCOUNT_ID },
        { AU_STRIPE_SANDBOX_DATABASE_ID: input.AU_STRIPE_LIVE_DATABASE_ID }] : [])]) {
      assert.throws(() => api.resolveDeployConfig({ ...input, ...changes }))
    }
  })
}

test('secrets are always classified and redacted, including quoted diagnostics and disabled deployment', () => {
  const input = settings()
  for (const key of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']) {
    assert.equal(api.isSecretFunctionVariable(key), true)
    for (const value of [key + '=sensitive', JSON.stringify({ [key]: 'sensitive' }), key + ': sensitive']) {
      assert.doesNotMatch(api.redactReservationDeploymentDiagnostic(value), /sensitive/)
    }
  }
  const off = { ...input, AU_STRIPE_BACKEND_DEPLOY_ENABLED: 'false',
    APPWRITE_RESERVATION_API_RUNTIME: undefined, APPWRITE_RESERVATION_NOTIFY_RUNTIME: undefined }
  assert.equal(api.resolveDeployConfig(off).runtime, 'node-16.0')
  assert.ok(!Object.keys(api.resolveDeployConfig(off).runtimeVariables).some(k => k.includes('STRIPE')))
  const notify = mail.resolveDeployConfig(off)
  assert.equal(notify.runtime, 'node-16.0')
  assert.deepEqual(mail.buildReservationCreateEventGroups(notify.eventResources, off).map(g => g.length), [2, 2])
})

test('notification deployment adds one matching create trigger per event family and preserves overrides', () => {
  const input = settings()
  for (const changes of [{ MARKET: 'KR' }, { APPWRITE_RESERVATION_NOTIFY_RUNTIME: 'node-16.0' },
    { APPWRITE_RESERVATION_NOTIFY_RUNTIME: undefined }]) {
    assert.throws(() => mail.resolveDeployConfig({ ...input, ...changes }))
  }
  const { runtime, eventResources, runtimeVariables } = mail.resolveDeployConfig(input)
  assert.equal(runtime, 'node-22')
  assert.ok(!Object.keys(runtimeVariables).some(k => k.includes('STRIPE')))
  const groups = mail.buildReservationCreateEventGroups(eventResources, input)
  const old = mail.buildReservationCreateEventGroups(eventResources)
  const triggers = ['tablesdb.ca_test_cake_au.tables.au_checkout_outbox.rows.*.create',
    'databases.ca_test_cake_au.collections.au_checkout_outbox.documents.*.create']
  assert.deepEqual(groups, old.map((group, i) => [...group, triggers[i]]))
  for (const i of [0, 1]) {
    for (const override of [{ APPWRITE_RESERVATION_CREATE_EVENTS: old[i].join(',') },
      { APPWRITE_RESERVATION_CREATE_EVENTS: groups[i].join(',') }]) {
      assert.deepEqual(mail.buildReservationCreateEventGroups(eventResources, { ...input, ...override }), [groups[i]])
    }
    assert.deepEqual(mail.buildReservationCreateEventGroups(eventResources, {
      ...input, APPWRITE_RESERVATION_CREATE_EVENT: old[i][0],
    }), [[old[i][0], triggers[i]]])
  }
})
