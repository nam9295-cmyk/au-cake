// Run from the repository root with Node 24. No checkout or files written.
// Compare the audit baseline to the working tree, excluding bundling and React.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { rolldown } from 'rolldown'

const baseline = '6b13e944d04adfec4df3b10506ce416d9a9feb31'
const now = new Date('2026-12-12T12:00:00+11:00')
const lines = [{ offerId: 'pave-cake', quantity: 1, size: '6in' }]
const policy = { preordersEnabled: true }
const api = './appwrite-functions/reservation-api/src'
const source = (rev, file) => rev
  ? execFileSync('git', ['show', rev + ':' + file], { encoding: 'utf8' })
  : readFileSync(file, 'utf8')

// Count calls in a separate in-memory bundle so timers never include instrumentation.
async function loadCalendar(rev, instrument) {
  const entry = 'pickup-benchmark.mjs'
  const bundle = await rolldown({
    input: entry,
    platform: 'node',
    plugins: [{
      name: 'pickup-snapshot',
      resolveId(id) { if (id === entry) return id },
      load(id) {
        if (id === entry) return `
          export { getBookingCalendarMonthDays } from './src/lib/class-utils.ts'
          export { renewalPickupSlots${rev ? '' : ', hasRenewalPickupSlot'} } from '${api}/au-renewal-pickup.js'
          ${instrument ? "export { counts } from '" + api + "/reservation-input-policy.js'" : ''}
        `
        const file = relative(process.cwd(), id)
        const code = source(rev, file)
        if (!instrument || !file.endsWith('/reservation-input-policy.js')) return code
        return `
          export const counts = { slots: 0, formatters: 0 }
          function createFormatter(...args) {
            counts.formatters++
            return new Intl.DateTimeFormat(...args)
          }
        ` + code
          .replace('function zonedTimestamp(dateValue, timeValue) {', '$&\n  counts.slots++')
          .replaceAll('new Intl.DateTimeFormat(', 'createFormatter(')
      },
    }],
  })
  try {
    const { output } = await bundle.generate({ format: 'esm' })
    return await import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'))
  } finally {
    await bundle.close()
  }
}

function grid(api) {
  const month = '2026-12', min = '2026-12-12'
  if (!api.hasRenewalPickupSlot) {
    return api.getBookingCalendarMonthDays(month, min, false).map(day => {
      // Before M-01 the external callback ran even on statically disabled days.
      const unavailable = api.renewalPickupSlots(lines, day.isoDate, now, policy).length === 0
      return day.disabled || unavailable
    })
  }
  return api.getBookingCalendarMonthDays(month, min, false, {
    isDateDisabled: date => !api.hasRenewalPickupSlot(lines, date, now, policy),
  }).map(day => day.disabled)
}

async function measure(rev) {
  const api = await loadCalendar(rev, false)
  const disabled = grid(api)
  assert.equal(disabled.length, 42)
  const ms = []
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    const result = grid(api)
    ms.push(performance.now() - start)
    assert.deepEqual(result, disabled)
  }
  const counted = await loadCalendar(rev, true)
  grid(counted)
  const cold = { ...counted.counts }
  assert.deepEqual(grid(counted), disabled)
  const slots = counted.counts.slots - cold.slots
  const formatters = counted.counts.formatters - cold.formatters
  assert.ok(slots > 0 && cold.formatters > 0)
  console.log(rev || 'working tree', {
    ms, medianMs: ms.toSorted((a, b) => a - b)[2], slots, formatters, cold,
  })
  return disabled
}

console.log(process.version, 'Sydney 2026-12-12 noon, 42 cells, one Pavé cake')
const before = await measure(baseline)
assert.deepEqual(await measure(null), before)
console.log('Identical enabled dates:', before.filter(disabled => !disabled).length)
