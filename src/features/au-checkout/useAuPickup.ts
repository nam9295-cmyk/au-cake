import { useEffect, useState } from 'react'
import type { RenewalSelection } from '../../../appwrite-functions/reservation-api/src/au-renewal.js'
import { sydneyDateValue } from '../../../appwrite-functions/reservation-api/src/au-renewal-pickup.js'
import { isAppwriteConfigured } from '../../lib/appwrite'
import { renewalCapabilities } from '../../lib/renewal-client'
import type { CartOwner } from '../../lib/customer-cart-storage'
import { auPickupLocation } from '../../lib/au-pickup-location'
import { pickupAvailability } from './availability'
import { isPickupChoice, readPickup, writePickup } from './pickup-preference'
import type { PickupChoice } from './model'

type Caps = Awaited<ReturnType<typeof renewalCapabilities>>
const unavailable: Caps = { enabled: false, stripeCheckoutEnabled: false, preordersEnabled: false,
  weekendApproved: true, serverOffsetMs: 0, closedDates: [], closedIntervals: {} }

function serverTime(offset: number) {
  return new Date(Date.now() + offset)
}

export function useAuPickup(owner: CartOwner | null, lines: readonly RenewalSelection[], restored?: PickupChoice) {
  const localPickupPreview = !isAppwriteConfigured && typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location?.hostname ?? '')
  const [selection, setSelection] = useState(() => ({ owner, choice: isPickupChoice(restored) ? restored : owner ? readPickup(owner) : undefined }))
  const [editingTime, setEditingTime] = useState(false)
  if (owner !== selection.owner) {
    setSelection({ owner, choice: owner ? readPickup(owner) : undefined })
    setEditingTime(false)
  }
  const choice = owner && selection.owner === owner ? selection.choice : undefined
  const [caps, setCaps] = useState(unavailable)
  const [state, setState] = useState<'checking' | 'checked' | 'failed'>(isAppwriteConfigured ? 'checking' : 'checked')
  const [, tick] = useState(0)
  const [epoch] = useState(() => ({
    sequence: 0, day: sydneyDateValue(serverTime(0)), offset: 0, rollingOver: false,
  }))
  const [refresh] = useState(() => async (background = false) => {
    if (!isAppwriteConfigured) return
    const sequence = ++epoch.sequence
    if (!background) setState('checking')
    try {
      const fresh = await renewalCapabilities()
      if (sequence !== epoch.sequence) return
      epoch.offset = fresh.serverOffsetMs
      epoch.day = sydneyDateValue(serverTime(epoch.offset))
      setCaps(fresh)
      setState('checked')
      return fresh
    } catch {
      if (sequence === epoch.sequence) setState('failed')
    } finally {
      if (sequence === epoch.sequence) epoch.rollingOver = false
    }
  })
  useEffect(() => {
    const update = (force: boolean) => {
      tick(n => n + 1)
      if (!isAppwriteConfigured || epoch.rollingOver) return
      const day = sydneyDateValue(serverTime(epoch.offset))
      if (day !== epoch.day) {
        // Claim this day before the request. Even a failed check waits for
        // retry/focus instead of polling every 30 seconds.
        epoch.day = day
        epoch.rollingOver = true
        void refresh()
      } else if (force) void refresh(true)
    }
    const check = () => update(true)
    const visible = () => { if (document.visibilityState === 'visible') check() }
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      if (owner) setSelection({ owner, choice: readPickup(owner) })
      check()
    }
    let cancelled = false
    queueMicrotask(() => { if (!cancelled) void refresh(true) })
    const timer = window.setInterval(() => update(false), 30_000)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', visible)
    return () => {
      cancelled = true
      epoch.sequence++
      epoch.rollingOver = false
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [owner, refresh, epoch])

  const orderNow = serverTime(caps.serverOffsetMs)
  const today = sydneyDateValue(orderNow)
  // The existing disconnected loopback calendar is display-only. caps stays disabled.
  const policy = localPickupPreview ? { ...caps, enabled: true, preordersEnabled: true } : caps
  const pickup = pickupAvailability([...lines], orderNow, !owner ? 'checking' : state === 'checked' ? policy : state, choice)
  function select(next: PickupChoice | undefined) {
    if (!owner) return
    setSelection({ owner, choice: next })
    if (next) writePickup(owner, next)
  }
  return { choice, select, editingTime, setEditingTime, localPickupPreview, caps, orderNow, today, pickup,
    pickupLocation: auPickupLocation(choice?.date ?? today), refresh, retry: () => void refresh(),
    markClosed: () => setCaps(current => ({ ...current, enabled: false })), markFailed: () => setState('failed') }
}
