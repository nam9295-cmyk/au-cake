import type { CartOwner } from '../../lib/customer-cart-storage'
import type { PickupChoice } from './model'

const key = (owner: CartOwner) => 'verygood-au-pickup-v1:' + owner

export function isPickupChoice(value: unknown): value is PickupChoice {
  if (!value || typeof value !== 'object') return false
  const { date, time } = value as PickupChoice
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return false
  const day = new Date(date + 'T00:00:00Z')
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === date
}

export function readPickup(owner: CartOwner): PickupChoice | undefined {
  try {
    const data = JSON.parse(sessionStorage.getItem(key(owner)) ?? 'null')
    if (data?.version === 1 && isPickupChoice(data)) return { date: data.date, time: data.time }
  } catch { /* Storage is optional. Never fall back to a different owner. */ }
}

export function writePickup(owner: CartOwner, choice: PickupChoice) {
  if (!isPickupChoice(choice)) return
  const { date, time } = choice
  try { sessionStorage.setItem(key(owner), JSON.stringify({ version: 1, date, time })) }
  catch { /* Keep the selection in the mounted view. */ }
}

export function clearCompletedPickup(owner: CartOwner, completed: PickupChoice) {
  const current = readPickup(owner)
  if (current && current.date === completed.date && current.time === completed.time) {
    try { sessionStorage.removeItem(key(owner)) } catch { /* The receipt remains authoritative. */ }
  }
}
