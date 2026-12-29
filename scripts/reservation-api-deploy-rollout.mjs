import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
// Runtime sources only. The two phase-specific policy modules are generated below.
const API_MODULES = [
  'active-cake-products.js',
  'admin-members.js',
  'appwrite-endpoint.js',
  'au-checkout.js',
  'au-checkout-storage.js',
  'au-checkout-settlement.js',
  'au-checkout-stripe.js',
  'au-renewal-catalog.js',
  'au-booking-location.js',
  'au-renewal-pickup-policy.js',
  'au-renewal-pickup.js',
  'au-renewal-reader.js',
  'au-renewal-storage.js',
  'au-renewal.js',
  'business.js',
  'cake-create-response.js',
  'cake-lookup-response.js',
  'cake-order-catalog.js',
  'cake-order-data.js',
  'cake-order-input.js',
  'cake-order-pricing.js',
  'calendar-access.js',
  'chocolate-products.js',
  'coupon-digest.js',
  'custom-cake-coupons.js',
  'custom-cake-discount.js',
  'custom-cake-family.js',
  'custom-cake-legacy-gate.js',
  'custom-cake-list.js',
  'custom-cake-persistence.js',
  'custom-cake-photo-codec.js',
  'custom-cake-photo-recovery.js',
  'custom-cake-photo-service.js',
  'custom-cake-photo-storage.js',
  'custom-cake-readiness.js',
  'custom-cake-routes.js',
  'custom-cake-runtime.js',
  'custom-cake-security.js',
  'custom-cake-workflow.js',
  'customer-account-readiness.js',
  'customer-identity.js',
  'customer-orders.js',
  'family-campaign.js',
  'family-order-input.js',
  'main.js',
  'manual-order.js',
  'reservation-error.js',
  'reservation-health.js',
  'reservation-input-policy.js',
  'stored-order-policy.js',
  'stored-order-reader.js',
]
const PHASES = new Set(['checkpoint', 'full'])

function assertPhase(phase) {
  if (!PHASES.has(phase)) throw new Error('Unknown Reservation API deployment phase')
}

export async function createReservationApiArchive({ repositoryRoot = process.cwd(), phase }) {
  assertPhase(phase)
  const tempDir = await mkdtemp(join(tmpdir(), 'reservation-api-'))
  const stagingDir = join(tempDir, 'source')
  const archivePath = join(tempDir, 'code.tar.gz')
  const functionDir = resolve(repositoryRoot, 'appwrite-functions/reservation-api')
  try {
    await mkdir(join(stagingDir, 'src'), { recursive: true })
    for (const path of ['package.json', 'package-lock.json', ...API_MODULES.map(name => `src/${name}`)]) {
      await copyFile(join(functionDir, path), join(stagingDir, path))
    }
    await writeFile(
      join(stagingDir, 'src/smore-write-policy.js'),
      'export const SMORE_WRITES_ENABLED = true\n',
    )
    await writeFile(
      join(stagingDir, 'src/chocolate-write-policy.js'),
      `export const CHOCOLATE_WRITES_ENABLED = ${phase === 'full'}\n`,
    )
    await execFileAsync('tar', ['-czf', archivePath, '-C', stagingDir, 'package.json', 'package-lock.json', 'src'])
    return {
      path: archivePath,
      archive: await readFile(archivePath),
      cleanup: async () => rm(tempDir, { recursive: true, force: true }),
    }
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true })
    throw error
  }
}

async function confirmHealthyDeployment(waitForActivation, verifyHealth, deploymentId, phase) {
  await waitForActivation(deploymentId)
  await verifyHealth(phase)
  await waitForActivation(deploymentId)
}

async function restore({ activateDeployment, waitForActivation, verifyHealth }, deploymentId, phase, originalError) {
  if (!deploymentId) throw originalError
  try {
    await activateDeployment(deploymentId)
    await confirmHealthyDeployment(waitForActivation, verifyHealth, deploymentId, phase)
  } catch (rollbackError) {
    throw new AggregateError([originalError, rollbackError], `Reservation API rollout failed and deployment ${deploymentId} could not be restored`, { cause: rollbackError })
  }
  throw originalError
}

export async function runReservationApiRollout({
  previousDeploymentId,
  createDeployment,
  waitForDeployment,
  activateDeployment,
  waitForActivation,
  verifyHealth,
}) {
  const rollback = { activateDeployment, waitForActivation, verifyHealth }
  let checkpoint
  try {
    checkpoint = await createDeployment('checkpoint')
    await waitForDeployment(checkpoint.$id)
    await activateDeployment(checkpoint.$id)
    await confirmHealthyDeployment(waitForActivation, verifyHealth, checkpoint.$id, 'checkpoint')
  } catch (error) {
    return restore(rollback, previousDeploymentId, 'previous', error)
  }

  let full
  try {
    full = await createDeployment('full')
    await waitForDeployment(full.$id)
    await activateDeployment(full.$id)
    await confirmHealthyDeployment(waitForActivation, verifyHealth, full.$id, 'full')
  } catch (error) {
    return restore(rollback, checkpoint.$id, 'checkpoint', error)
  }

  return {
    checkpointDeploymentId: checkpoint.$id,
    fullDeploymentId: full.$id,
  }
}
