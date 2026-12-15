import { checkoutConfig, validStripeKey, validWebhookSecret } from '../appwrite-functions/reservation-api/src/au-checkout-storage.js'
import { assertCustomerAccountTestTarget } from './customer-account-test-target.mjs'
import { resolveAppwriteControlConfig } from './appwrite-control-endpoint.mjs'
import { customCakeDeployment } from './custom-cake-deploy-config.mjs'
const RESOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/

export const FUNCTION_SCOPES = Object.freeze([
  'databases.read',
  'databases.write',
  'collections.read',
  'attributes.read',
  'indexes.read',
  'documents.read',
  'documents.write',
])

const ID_VARIABLES = Object.freeze({
  APPWRITE_REVIEW_INVITES_TABLE_ID: 'review_invites',
  APPWRITE_REVIEWS_TABLE_ID: 'reviews',
  APPWRITE_REVIEW_PHOTO_CLEANUP_TABLE_ID: 'review_photo_cleanup',
  APPWRITE_EMAIL_DELIVERIES_TABLE_ID: 'email_deliveries',
  APPWRITE_EMAIL_DELIVERY_RETRY_CLAIMS_TABLE_ID: 'email_delivery_retry_claims',
  APPWRITE_CAKE_RESERVATIONS_TABLE_ID: 'reservations',
  APPWRITE_SETTINGS_TABLE_ID: 'settings',
  APPWRITE_KIDS_RESERVATIONS_TABLE_ID: 'class_reservations',
  APPWRITE_KIDS_BOOKED_DATES_TABLE_ID: 'class_booked_dates',
  APPWRITE_CAKE_PICKUP_OPENINGS_TABLE_ID: 'cake_pickup_openings',
  APPWRITE_REVIEW_COUPONS_TABLE_ID: 'review_coupons',
  APPWRITE_MANUAL_COUPONS_TABLE_ID: 'manual_coupons',
})

export const REQUIRED_APPLY_ENVIRONMENT = Object.freeze([
  'APPWRITE_ENDPOINT',
  'APPWRITE_PROJECT_ID',
  'APPWRITE_API_KEY',
  'APPWRITE_CAKE_DATABASE_ID',
  'APPWRITE_KIDS_DATABASE_ID',
  'CALENDAR_VIEW_PIN',
  'CALENDAR_TOKEN_SECRET',
  'REVIEW_COUPON_HMAC_SECRET',
])

function required(env, key) {
  const value = String(env[key] ?? '').trim()
  if (!value) throw new Error(`${key} is required.`)
  return value
}

function resourceId(env, key, fallback) {
  const value = String(env[key] ?? fallback ?? '').trim()
  if (!value || !RESOURCE_ID.test(value)) throw new Error(`${key} must be a valid Appwrite resource ID.`)
  return value
}

function endpoint(env) {
  const value = required(env, 'APPWRITE_ENDPOINT')
  const parsed = new URL(value)
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('APPWRITE_ENDPOINT must be a valid HTTP(S) URL without userinfo.')
  }
  return value
}

function transactionCompatibleRuntime(env, customerAccountTest) {
  if (customerAccountTest) {
    assertCustomerAccountTestTarget({endpoint:env.APPWRITE_ENDPOINT,projectId:env.APPWRITE_PROJECT_ID,resources:{databaseIds:[env.APPWRITE_CAKE_DATABASE_ID,env.APPWRITE_KIDS_DATABASE_ID],functionIds:[env.APPWRITE_RESERVATION_API_FUNCTION_ID]}})
    if (env.APPWRITE_RESERVATION_API_RUNTIME !== 'node-22' || env.CUSTOMER_ACCOUNT_ENABLED === 'true' || Object.entries(env).some(([key,value]) => key.startsWith('CUSTOM_CAKE_') && key.endsWith('_ENABLED') && value === 'true')) throw new Error('Customer account test runtime/flags rejected.')
    return 'node-22'
  }
  if (env.AU_STRIPE_BACKEND_DEPLOY_ENABLED === 'true') {
    if (env.APPWRITE_RESERVATION_API_RUNTIME !== 'node-22') throw new Error('APPWRITE_RESERVATION_API_RUNTIME must be node-22 for Stripe.')
    return 'node-22'
  }
  const value = String(env.APPWRITE_RESERVATION_API_RUNTIME || 'node-16.0').trim()
  if (env.CUSTOM_CAKE_BACKEND_DEPLOY_ENABLED === 'true') {
    if (value !== 'node-22') throw new Error('APPWRITE_RESERVATION_API_RUNTIME must explicitly be node-22 for custom backend deployment.')
    return value
  }
  if (value !== 'node-16.0') {
    throw new Error('APPWRITE_RESERVATION_API_RUNTIME must be node-16.0 for this self-hosted Appwrite deployment.')
  }
  return value
}

function cakeCustomerEmailMode(env) {
  const value = String(env.CAKE_CUSTOMER_EMAIL_MODE ?? '').trim()
  if (!value) return 'required'
  if (value === 'required' || value === 'compat') return value
  throw new Error('CAKE_CUSTOMER_EMAIL_MODE must be required or compat.')
}

function cakeCatalogMode(env) {
  const value = String(env.CAKE_CATALOG_MODE ?? '').trim()
  if (!value) return 'required'
  if (value === 'required' || value === 'compat') return value
  throw new Error('CAKE_CATALOG_MODE must be required or compat.')
}

function couponHmacSecret(env) {
  const encoded = typeof env.REVIEW_COUPON_HMAC_SECRET === 'string' ? env.REVIEW_COUPON_HMAC_SECRET : ''
  let decoded
  try {
    decoded = /^[A-Za-z0-9_-]{43,}$/.test(encoded) ? Buffer.from(encoded, 'base64url') : null
  } catch {
    decoded = null
  }
  if (!decoded || decoded.length < 32 || decoded.toString('base64url') !== encoded) {
    throw new Error('REVIEW_COUPON_HMAC_SECRET must be canonical base64url encoding of at least 32 bytes.')
  }
  return encoded
}

const stripeSecrets = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']
const renewalFlags = ['AU_RENEWAL_WRITES_ENABLED', 'AU_RENEWAL_PREORDERS_ENABLED']

function stripeRequired(env) {
  const prefix = env.AU_STRIPE_ENVIRONMENT === 'live' ? 'AU_STRIPE_LIVE_' : 'AU_STRIPE_SANDBOX_'
  return ['AU_STRIPE_ENVIRONMENT', 'AU_STRIPE_RETURN_ORIGIN', ...stripeSecrets,
    prefix + 'ACCOUNT_ID', prefix + 'PROJECT_ID', prefix + 'DATABASE_ID']
}

function stripeVariables(env) {
  if (env.AU_STRIPE_BACKEND_DEPLOY_ENABLED !== 'true') return {}
  const keys = [...stripeRequired(env), ...renewalFlags.filter(key => env[key] !== undefined)]
  return {
    AU_STRIPE_CHECKOUT_ENABLED: env.AU_STRIPE_CHECKOUT_ENABLED ?? 'false',
    ...Object.fromEntries(keys.map(key => [key, env[key]])),
  }
}

function validateStripeDeployment(env, variables) {
  if (env.AU_STRIPE_BACKEND_DEPLOY_ENABLED !== 'true') return
  // Validate the entire input for collisions, then only forward the selected mode.
  const scope = checkoutConfig({ ...env, ...variables, MARKET: env.MARKET ?? 'AU',
    APPWRITE_FUNCTION_PROJECT_ID: env.APPWRITE_PROJECT_ID }, true)
  if (!scope) throw new Error('Invalid Stripe checkout environment, account, project, database or enable flag.')
  if (!validStripeKey(scope.environment, variables.STRIPE_SECRET_KEY)) throw new Error('Invalid STRIPE_SECRET_KEY for this environment.')
  if (!validWebhookSecret(variables.STRIPE_WEBHOOK_SECRET)) throw new Error('Invalid STRIPE_WEBHOOK_SECRET.')
  if (variables.AU_STRIPE_RETURN_ORIGIN !== 'https://au.verygood-chocolate.com') throw new Error('Invalid AU_STRIPE_RETURN_ORIGIN.')
  for (const key of renewalFlags) {
    if (key in variables && !['true', 'false'].includes(variables[key])) throw new Error(key + ' must be true or false.')
  }
}

export function isSecretFunctionVariable(key) {
  if (stripeSecrets.includes(key)) return true
  return key === 'CALENDAR_VIEW_PIN' || key === 'CALENDAR_TOKEN_SECRET' || key === 'REVIEW_COUPON_HMAC_SECRET' || key === 'CUSTOM_CAKE_PHOTO_TOKEN_HMAC_SECRET' || key === 'REVIEW_ADMIN_USER_IDS' || key === 'APPWRITE_ADMIN_USER_IDS'
}

export function resolveDeployConfig(env = {}, { customerAccountTest = false } = {}) {
  const publicEndpoint = endpoint(env)
  const control = resolveAppwriteControlConfig(env, publicEndpoint)
  const custom = customCakeDeployment(env, 'api', FUNCTION_SCOPES)
  const cakeDatabaseId = resourceId(env, 'APPWRITE_CAKE_DATABASE_ID')
  const kidsDatabaseId = resourceId(env, 'APPWRITE_KIDS_DATABASE_ID')
  const stripe = stripeVariables(env)
  validateStripeDeployment(env, stripe)
  const pin = required(env, 'CALENDAR_VIEW_PIN')
  const tokenSecret = required(env, 'CALENDAR_TOKEN_SECRET')
  if (!/^\d{6}$/.test(pin)) throw new Error('CALENDAR_VIEW_PIN must contain exactly 6 digits.')
  if (tokenSecret.length < 32) throw new Error('CALENDAR_TOKEN_SECRET must be at least 32 characters.')

  return {
    endpoint: publicEndpoint,
    ...control,
    projectId: resourceId(env, 'APPWRITE_PROJECT_ID'),
    apiKey: required(env, 'APPWRITE_API_KEY'),
    functionId: resourceId(env, 'APPWRITE_RESERVATION_API_FUNCTION_ID', 'reservation-api'),
    runtime: transactionCompatibleRuntime(env, customerAccountTest),
    ...(env.CUSTOM_CAKE_BACKEND_DEPLOY_ENABLED === 'true' ? { customCakeFunctionOptions: custom.functionOptions } : {}),
    runtimeVariables: {
      ...custom.runtimeVariables,
      ...stripe,
      CUSTOMER_ACCOUNT_ENABLED: env.CUSTOMER_ACCOUNT_ENABLED === 'true' ? 'true' : 'false',
      APPWRITE_ADMIN_USER_IDS: String(env.APPWRITE_ADMIN_USER_IDS || ''),
      MARKET: String(env.MARKET || 'AU').trim(),
      APPWRITE_CAKE_DATABASE_ID: cakeDatabaseId,
      APPWRITE_KIDS_DATABASE_ID: kidsDatabaseId,
      ...Object.fromEntries(Object.entries(ID_VARIABLES).map(([key, fallback]) => [key, resourceId(env, key, fallback)])),
      CAKE_CATALOG_MODE: cakeCatalogMode(env),
      CAKE_CUSTOMER_EMAIL_MODE: cakeCustomerEmailMode(env),
      CALENDAR_VIEW_PIN: pin,
      CALENDAR_TOKEN_SECRET: tokenSecret,
      REVIEW_COUPON_HMAC_SECRET: couponHmacSecret(env),
    },
  }
}

export function buildRuntimeCandidates(configuredRuntime, runtimes = {}) {
  void runtimes
  return [configuredRuntime]
}

function maskValue(value) {
  const text = String(value ?? '').trim()
  if (!text) return '(missing)'
  if (text.length <= 4) return '••••'
  return `${text.slice(0, 2)}…${text.slice(-2)}`
}

export function redactReservationDeploymentDiagnostic(value, secrets = []) {
  const stripControls = (text) => text.replace(/[\u0000-\u000d\u000e-\u001f\u007f]/g, '')
  let output = stripControls(String(value ?? ''))
  const orderedSecrets = [...new Set(secrets
    .map((secret) => stripControls(String(secret ?? '')))
    .filter((secret) => secret.length >= 4))]
    .sort((left, right) => right.length - left.length)
  for (const secret of orderedSecrets) output = output.split(secret).join('[REDACTED]')
  output = stripControls(output
    .replace(/(REVIEW_COUPON_HMAC_SECRET|APPWRITE_API_KEY|CALENDAR_TOKEN_SECRET|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET)["']?\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s]+)/gi, '$1=[REDACTED]')
    .replace(/(?:sk_(?:test|live)_|whsec_)[A-Za-z0-9_-]+/g, '[REDACTED]'))
  return output.slice(0, 1200)
}

export function isReadyCakeOrderLinesHealth(responseStatusCode, response) {
  return responseStatusCode === 200 &&
    response?.ok === true &&
    response.result?.status === 'ready' &&
    response.result?.capabilities?.cakeOrderLines === 1
}

export function isReadyReservationRolloutHealth(responseStatusCode, response, phase, market = 'AU') {
  const capabilities = response?.result?.capabilities
  return ['previous', 'checkpoint', 'full'].includes(phase) &&
    ['AU', 'KR'].includes(market) &&
    isReadyCakeOrderLinesHealth(responseStatusCode, response) &&
    capabilities.smoreStoredOrders === 1 &&
    capabilities.smoreWrites === 1 &&
    (market === 'KR' || phase === 'previous' ||
      (phase === 'checkpoint'
        ? !Object.hasOwn(capabilities, 'chocolateOrderLines')
        : capabilities.chocolateOrderLines === 1))
}

export function buildHealthFailureDiagnostic(execution = {}, secrets = []) {
  return redactReservationDeploymentDiagnostic([
    `status=${String(execution.status || 'unknown')}`,
    `http=${String(execution.responseStatusCode ?? 'unknown')}`,
    `errors=${String(execution.errors || '')}`,
    `logs=${String(execution.logs || '')}`,
    `body=${String(execution.responseBody || '')}`,
  ].join('\n'), secrets)
}

export function buildDryRunPlan(env = {}) {
  const custom = customCakeDeployment(env, 'api', FUNCTION_SCOPES)
  const stripe = stripeVariables(env)
  const requiredKeys = [...REQUIRED_APPLY_ENVIRONMENT]
  let invalidStripe = false
  if (env.AU_STRIPE_BACKEND_DEPLOY_ENABLED === 'true') {
    requiredKeys.push('APPWRITE_RESERVATION_API_RUNTIME', ...stripeRequired(env))
    try {
      transactionCompatibleRuntime(env, false)
      validateStripeDeployment(env, stripe)
    } catch { invalidStripe = true }
  }
  const variableValues = {
    ...custom.runtimeVariables,
    ...stripe,
      CUSTOMER_ACCOUNT_ENABLED: env.CUSTOMER_ACCOUNT_ENABLED === 'true' ? 'true' : 'false',
      APPWRITE_ADMIN_USER_IDS: String(env.APPWRITE_ADMIN_USER_IDS || ''),
    MARKET: env.MARKET || 'AU',
    APPWRITE_CAKE_DATABASE_ID: env.APPWRITE_CAKE_DATABASE_ID,
    APPWRITE_KIDS_DATABASE_ID: env.APPWRITE_KIDS_DATABASE_ID,
    ...Object.fromEntries(Object.entries(ID_VARIABLES).map(([key, fallback]) => [key, env[key] || fallback])),
    CAKE_CATALOG_MODE: cakeCatalogMode(env),
    CAKE_CUSTOMER_EMAIL_MODE: cakeCustomerEmailMode(env),
    CALENDAR_VIEW_PIN: env.CALENDAR_VIEW_PIN,
    CALENDAR_TOKEN_SECRET: env.CALENDAR_TOKEN_SECRET,
    REVIEW_COUPON_HMAC_SECRET: env.REVIEW_COUPON_HMAC_SECRET,
  }
  return {
    mode: 'dry-run',
    network: false,
    dotenvLoaded: false,
    collectionPermissionChanges: false,
    requiredApplyEnvironment: requiredKeys,
    wouldFailApply: invalidStripe || requiredKeys.some((key) => !String(env[key] || '').trim()),
    function: {
      id: maskValue(env.APPWRITE_RESERVATION_API_FUNCTION_ID || 'reservation-api'),
      runtime: env.APPWRITE_RESERVATION_API_RUNTIME || 'node-16.0',
      source: 'appwrite-functions/reservation-api/{package.json,package-lock.json,src/**}',
      scopes: custom.functionOptions.scopes || [...FUNCTION_SCOPES],
      ...(custom.functionOptions.schedule ? { schedule: custom.functionOptions.schedule, customRuntimePrerequisite: 'Operator must verify self-hosted node-22 availability before deployment.' } : {}),
      variableNames: Object.keys(variableValues),
      maskedVariables: Object.fromEntries(Object.entries(variableValues).map(([key, value]) => [key, stripeSecrets.includes(key) && value ? '••••' : maskValue(value)])),
    },
    notes: [
      'No Appwrite client or network operation is created in dry-run mode.',
      'Review coupons remain private; this deploy never changes collection permissions.',
    ],
  }
}
