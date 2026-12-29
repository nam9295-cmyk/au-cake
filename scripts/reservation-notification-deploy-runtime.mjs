import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { ARCHIVE_SHARED_SOURCE_PATHS } from './reservation-notification-deploy-config.mjs'

const execFileAsync = promisify(execFile)

const PARSER_SOURCE_PATHS = Object.freeze([
  'appwrite-functions/reservation-api/src/au-booking-location.js',
  'appwrite-functions/reservation-api/src/au-renewal-pickup-policy.js',
  'appwrite-functions/reservation-api/src/au-renewal.js',
  'appwrite-functions/reservation-api/src/au-renewal-reader.js',
  'appwrite-functions/reservation-api/src/manual-order.js',
  'appwrite-functions/reservation-api/src/family-campaign.js',
  'appwrite-functions/reservation-api/src/custom-cake-discount.js',
  'appwrite-functions/reservation-api/src/custom-cake-persistence.js',
  'appwrite-functions/reservation-api/src/custom-cake-readiness.js',
  'appwrite-functions/reservation-api/src/business.js',
  'appwrite-functions/reservation-api/src/cake-order-data.js',
  'appwrite-functions/reservation-api/src/cake-order-pricing.js',
  'appwrite-functions/reservation-api/src/cake-order-input.js',
  'appwrite-functions/reservation-api/src/cake-order-catalog.js',
  'appwrite-functions/reservation-api/src/reservation-input-policy.js',
  'appwrite-functions/reservation-api/src/stored-order-reader.js',
  'appwrite-functions/reservation-api/src/stored-order-policy.js',
  'appwrite-functions/reservation-api/src/chocolate-products.js',
  'appwrite-functions/reservation-api/src/reservation-error.js',
  'appwrite-functions/reservation-api/src/cake-lookup-response.js',
  'appwrite-functions/reservation-api/src/coupon-digest.js',
  'appwrite-functions/reservation-api/src/active-cake-products.js',
])

const FUNCTION_ARCHIVE_ENTRIES = [
  'package.json',
  'package-lock.json',
  'src/appwrite-endpoint.js',
  'src/au-order-payment-email.js',
  'src/custom-cake-notification-runtime.js',
  'src/custom-cake-notification.js',
  'src/main.js',
]

export async function createNotificationArchive({ repositoryRoot = process.cwd() } = {}) {
  const tempDir = await mkdtemp(join(tmpdir(), 'reservation-notification-'))
  const stagingDir = join(tempDir, 'source')
  const archivePath = join(tempDir, 'code.tar.gz')
  const functionDir = resolve(repositoryRoot, 'appwrite-functions/reservation-notification')
  try {
    await mkdir(join(stagingDir, 'src'), { recursive: true })
    await mkdir(join(stagingDir, 'shared'), { recursive: true })
    for (const entry of FUNCTION_ARCHIVE_ENTRIES) {
      await copyFile(join(functionDir, entry), join(stagingDir, entry))
    }
    await copyFile(resolve(repositoryRoot, 'appwrite-functions/shared/customer-email-contact.js'), join(stagingDir, 'shared/customer-email-contact.js'))
    const parserTargetDir = join(stagingDir, 'shared/reservation-api')
    await mkdir(parserTargetDir, { recursive: true })
    for (const sourcePath of PARSER_SOURCE_PATHS) {
      await copyFile(resolve(repositoryRoot, sourcePath), join(parserTargetDir, basename(sourcePath)))
    }
    const ledgerTargetDir = join(stagingDir, 'shared/email-delivery')
    await mkdir(ledgerTargetDir, { recursive: true })
    for (const sourcePath of ARCHIVE_SHARED_SOURCE_PATHS) {
      await copyFile(resolve(repositoryRoot, sourcePath), join(ledgerTargetDir, basename(sourcePath)))
    }
    await execFileAsync('tar', ['-czf', archivePath, '-C', stagingDir, '.'])
    return {
      path: archivePath,
      archive: await readFile(archivePath),
      cleanup: async () => rm(tempDir, { recursive: true, force: true }),
    }
  } catch (archiveError) {
    await rm(tempDir, { recursive: true, force: true })
    throw archiveError
  }
}
