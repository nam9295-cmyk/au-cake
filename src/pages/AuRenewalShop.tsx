import { isRenewalBagPath, renewalOrderMode, normalizeAuShopPath } from '../lib/app-routes'
import { DEFAULT_SETTINGS } from '../lib/constants'
import type { StoreSettings } from '../lib/types'
import AuRenewalBag from './AuRenewalBag'
import AuRenewalCatalog from './AuRenewalCatalog'

// Synchronous entry for the isolated account tools and server-rendered UI tests.
export function AuRenewalShop({ path, settings = DEFAULT_SETTINGS }: { path: string; settings?: StoreSettings }) {
  const route = normalizeAuShopPath(path)
  return isRenewalBagPath(route)
    ? <AuRenewalBag mode={renewalOrderMode(route)} settings={settings} />
    : <AuRenewalCatalog path={route} />
}
