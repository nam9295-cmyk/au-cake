import { isManualOrderDocument, readManualOrder, manualOrderSummary } from './manual-order.js'
import { renewalLineSummary, isRenewalContract } from './au-renewal.js'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { formatCakeSizeLabel, isValidDateValue, parseStoredOrderLines } from './business.js'
import { getChocolateProduct } from './chocolate-products.js'

const customCakeStatuses = { requested: 'Requested', quoted: 'Quoted', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' }

export function parseCustomCakeDesignNote(note) {
  if (typeof note !== 'string' || note.length > 1000) throw new Error('INVALID_CUSTOM_CAKE_CALENDAR_SNAPSHOT')
  const prefix = /^\[Flavour: ([^\]\r\n]{1,64})\](?:\r?\n|$)/.exec(note)
  if (!prefix || prefix[1].trim() !== prefix[1]) return { flavour: null, designRequest: note }
  return { flavour: prefix[1], designRequest: note.slice(prefix[0].length).replace(/^\r?\n/, '') }
}

const CALENDAR_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60

function base64Url(value) {
  return Buffer.from(value).toString('base64url')
}

function signature(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function secureTextEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  if (leftBuffer.length !== rightBuffer.length) return false
  return timingSafeEqual(leftBuffer, rightBuffer)
}

export function createCalendarToken(secret, now = new Date()) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('CALENDAR_TOKEN_SECRET_INVALID')
  const payload = base64Url(JSON.stringify({
    scope: 'calendar:read',
    exp: Math.floor(now.getTime() / 1000) + CALENDAR_TOKEN_TTL_SECONDS,
  }))
  return `${payload}.${signature(payload, secret)}`
}

export function verifyCalendarToken(token, secret, now = new Date()) {
  if (typeof token !== 'string' || typeof secret !== 'string' || secret.length < 32) return false
  const parts = token.split('.')
  if (parts.length !== 2 || !secureTextEqual(parts[1], signature(parts[0], secret))) return false
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    return payload.scope === 'calendar:read'
      && Number.isInteger(payload.exp)
      && payload.exp >= Math.floor(now.getTime() / 1000)
  } catch {
    return false
  }
}

function cakeLineLabel(document, lines = []) {
  if (isRenewalContract(document?.policyVersion)) return renewalLineSummary(document, { lines })
  const chocolate = getChocolateProduct(document.productId)
  if (chocolate) return `${chocolate.name} · ${chocolate.saleUnit} ×${document.quantity}`
  if (document.productId === 'smore-stick') {
    const quantity = Number.isSafeInteger(document.quantity) && document.quantity >= 1 ? document.quantity : 1
    return `S'more Stick ×${quantity}`
  }
  const labels = {
    'pave-cake': 'Pave cake',
    'vanilla-fresh-cream-cake': 'vanilla fresh cream cake',
    'buttercream-cake': 'Buttercream Cake',
    'fresh-strawberry-vanilla-cream-cake': 'Fresh Strawberry Vanilla Cream Cake',
    'fresh-strawberry-chocolate-cream-cake': 'Fresh Strawberry Chocolate Cream Cake',
    'pound-cake': 'Signature Gâteau au Chocolat',
    'cupcake-half-dozen': 'Chocolate Cupcakes',
    'cupcake-dozen': 'Cupcakes',
    'choco-basque-cheesecake': "Chocolatier's Basque Cheesecake",
    'pave-choco-basque-cheesecake': 'Pave chocolate on top',
    'eiffel-tower-basque-cheesecake': 'Cake finishing with Eiffel Tower',
    'brownie-cheesecake': 'Brownie Cheesecake',
    'pave-brownie-cheesecake': 'Brownie Cheesecake · Pave chocolate on top',
    'eiffel-tower-brownie-cheesecake': 'Brownie Cheesecake · Eiffel Tower finish',
    'fresh-lemon-cupcakes-4': 'Lemon Cake · 4 pieces',
    'fresh-lemon-cupcakes-6': 'Lemon Cake · 6 pieces',
    'fresh-lemon-cupcakes-8': 'Lemon Cake · 8 pieces',
    'fresh-lemon-cupcakes-12': 'Lemon Cake · 12 pieces',
    'fresh-lemon-cupcakes-16': 'Lemon Cake · 16 pieces',
  }
  const finishLabels = {
    'extra-chocolate': 'Extra chocolate',
    'vanilla-cream': 'Vanilla cream',
  }
  const chocolateLabels = { dark: 'Dark chocolate', milk: 'Milk chocolate' }
  const label = labels[document.productId] || 'Cake'
  const options = []
  if (['pave-cake', 'vanilla-fresh-cream-cake', 'buttercream-cake', 'fresh-strawberry-vanilla-cream-cake', 'fresh-strawberry-chocolate-cream-cake'].includes(document.productId)) {
    options.push(formatCakeSizeLabel(document.cakeSize))
    if (document.productId === 'pave-cake' && chocolateLabels[document.chocolateType]) options.push(chocolateLabels[document.chocolateType])
  } else if (['choco-basque-cheesecake', 'pave-choco-basque-cheesecake', 'eiffel-tower-basque-cheesecake', 'brownie-cheesecake', 'pave-brownie-cheesecake', 'eiffel-tower-brownie-cheesecake'].includes(document.productId)) {
    options.push(formatCakeSizeLabel('15cm'))
  } else if (document.productId?.startsWith('fresh-lemon-cupcakes-')) {
    const packSize = Number(document.productId.split('-').at(-1))
    const rawChocolateCount = Number(document.chocolateIcingCount || 0)
    const chocolateCount = Number.isInteger(rawChocolateCount)
      ? Math.min(packSize, Math.max(0, rawChocolateCount))
      : 0
    options.push(`Finishing: Fresh lemon zest icing ${packSize - chocolateCount} / Dark couverture chocolate ${chocolateCount}`)
  } else if (document.productId === 'cupcake-half-dozen' || document.productId === 'cupcake-dozen') {
    if (['basic', 'vanilla-fresh-cream', 'chocolate-buttercream'].includes(document.cupcakeFinish)) {
      const packSize = document.productId === 'cupcake-half-dozen' ? 6 : 12
      const finishLabels = {
        basic: 'Basic',
        'vanilla-fresh-cream': 'Vanilla Fresh Cream',
        'chocolate-buttercream': 'Chocolate Buttercream',
      }
      options.push(`Pack: ${packSize === 6 ? 'Half Dozen' : 'Dozen'} · ${packSize} cupcakes`)
      options.push(`Finish: ${finishLabels[document.cupcakeFinish]}`)
    } else {
    const rawVanilla = Number(document.vanillaCreamCount || 0)
    const rawParty = Number(document.partyDecorationCount || 0)
    const vanilla = Number.isInteger(rawVanilla) ? Math.min(12, Math.max(0, rawVanilla)) : 0
    const party = Number.isInteger(rawParty) ? Math.min(12 - vanilla, Math.max(0, rawParty)) : 0
    options.push(`Finishing: Basic ${12 - vanilla - party} / Vanilla cream ${vanilla} / Party decoration ${party}`)
    }
  } else if (finishLabels[document.poundAddon]) {
    options.push(finishLabels[document.poundAddon])
  } else {
    options.push('Basic finish')
  }
  const count = Math.max(1, Number(document.quantity) || 1)
  return `${label}${options.length ? ` · ${options.join(' · ')}` : ''} ×${count}`
}

function cakeLabel(document, strict) {
  if (isManualOrderDocument(document)) return manualOrderSummary(readManualOrder(document))
  try {
    const stored = parseStoredOrderLines(document)
    if (strict && !stored && [document.orderLineCount, document.orderItemCount, document.discountBasisCents].some(value => value != null)) {
      throw new Error('INVALID_STORED_ORDER')
    }
    const lines = stored?.lines || [document]
    return lines.map((line, index) => `${lines.length > 1 && isRenewalContract(line?.policyVersion) ? `${index + 1}. ` : ''}${cakeLineLabel(line, lines)}`).join(' / ')
  } catch (caught) {
    if (!strict && caught?.code === 'INVALID_STORED_ORDER') return cakeLineLabel(document)
    throw caught
  }
}

function cakeStatus(status) {
  const labels = {
    예약신청: 'Requested',
    예약확정: 'Confirmed',
    픽업완료: 'Completed',
    취소: 'Cancelled',
  }
  return Object.hasOwn(labels, status) ? labels[status] : 'Requested'
}

export function sanitizeCakeCalendarEvent(document, { strict = false } = {}) {
  return {
    id: `cake:${document.$id}`,
    kind: 'cake',
    date: document.pickupDate,
    time: document.pickupTime,
    label: cakeLabel(document, strict),
    status: cakeStatus(document.status),
    isCancelled: document.status === '취소',
  }
}

export function sanitizeCustomCakeCalendarEvent(snapshot) {
  const statuses = customCakeStatuses
  const cake = Array.isArray(snapshot?.lines) ? snapshot.lines.find(line => line?.kind === 'custom-cake') : null
  const sizes = cake?.tier === 'single' ? ['6in', '8in', '10in'] : cake?.tier === 'double' ? ['4in+6in', '6in+8in', '8in+10in'] : []
  if (snapshot?.contractVersion !== 'custom-cake.v1'
    || typeof snapshot.requestNumber !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(snapshot.requestNumber)
    || typeof snapshot.pickup?.pickupDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.pickup.pickupDate)
    || typeof snapshot.pickup?.pickupTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(snapshot.pickup.pickupTime)
    || !Object.hasOwn(statuses, snapshot.status) || !cake || !sizes.includes(cake.size)
    || !Number.isSafeInteger(cake.quantity) || cake.quantity < 1 || cake.quantity > 5) throw new Error('INVALID_CUSTOM_CAKE_CALENDAR_SNAPSHOT')
  const tier = cake.tier === 'single' ? 'Single' : 'Double'
  const { flavour } = parseCustomCakeDesignNote(cake.designNote || '')
  return {
    id: `custom-cake:${snapshot.requestNumber}`,
    kind: 'cake',
    date: snapshot.pickup.pickupDate,
    time: snapshot.pickup.pickupTime,
    label: `Custom Cake · ${tier} ${cake.size}${flavour ? ` · ${flavour}` : ''} ×${cake.quantity}`,
    customCake: { tier: cake.tier, size: cake.size, quantity: cake.quantity, flavour },
    status: statuses[snapshot.status],
    isCancelled: snapshot.status === 'cancelled',
  }
}

function safeClassPricing(document) {
  const totalPriceCents = Number.isInteger(document.totalPriceCents)
    ? document.totalPriceCents
    : Math.round((Number(document.totalPrice) || 0) * 100)
  return {
    subtotalCents: Number.isInteger(document.subtotalCents) ? document.subtotalCents : totalPriceCents,
    discountPercent: Number.isInteger(document.discountPercent) ? document.discountPercent : 0,
    discountCents: Number.isInteger(document.discountCents) ? document.discountCents : 0,
    totalPriceCents,
  }
}

export function sanitizeClassCalendarEvent(document) {
  if ((document.status && !['Requested', 'Confirmed', 'Completed', 'Cancelled'].includes(document.status))
    || (document.coursePlan && !['basic', 'advanced', 'basic-advanced-package'].includes(document.coursePlan))) {
    throw new Error('INVALID_CALENDAR_CLASS')
  }
  return {
    id: `class:${document.$id}`,
    kind: 'class',
    date: document.classDate,
    time: document.classTime,
    label: document.classType === 'cupcake-chocolate-class'
      ? 'Basic Cupcakes & Chocolate Class'
      : document.classType === 'advanced-2-tier-cake-class'
        ? 'Advanced 2-Tier Cake Class'
        : 'Basic Cake Class',
    coursePlan: typeof document.coursePlan === 'string' ? document.coursePlan : 'basic',
    durationMinutes: Number.isInteger(document.durationMinutes) ? document.durationMinutes : 120,
    extensionMinutes: document.extensionMinutes === 30 ? 30 : 0,
    ...safeClassPricing(document),
    status: document.status || 'Requested',
    isCancelled: document.status === 'Cancelled',
  }
}

export function sanitizeClassCalendarEvents(document) {
  const primary = sanitizeClassCalendarEvent(document)
  if (!document.advancedClassDate && !document.advancedClassTime && document.coursePlan !== 'basic-advanced-package') return [primary]
  return [primary, {
    id: `class:${document.$id}:advanced`,
    kind: 'class',
    date: document.advancedClassDate,
    time: document.advancedClassTime,
    label: 'Advanced 2-Tier Cake Class',
    coursePlan: 'basic-advanced-package',
    durationMinutes: Number.isInteger(document.advancedDurationMinutes) ? document.advancedDurationMinutes : 120,
    extensionMinutes: document.advancedExtensionMinutes === 30 ? 30 : 0,
    ...safeClassPricing(document),
    status: document.status || 'Requested',
    isCancelled: document.status === 'Cancelled',
  }]
}

// Queries can overlap for package classes. Count each unreadable booking once,
// and expose only a count, never a raw document, error, or failed booking ID.
export function projectCalendarMonth(month, cakes, classes, customCakeRows) {
  const events = []
  let reviewCount = 0
  function collect(rows, project) {
    for (const row of rows) {
      try {
        const entries = project(row)
        if (entries.some(event => !isValidDateValue(event.date)
          || typeof event.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time))) {
          throw new Error('INVALID_CALENDAR_APPOINTMENT')
        }
        for (const event of entries) if (event.date.startsWith(month + '-')) events.push(event)
      } catch {
        reviewCount++
      }
    }
  }
  const seenClasses = new Set()
  collect(cakes, row => {
    if (typeof row?.$id !== 'string' || !row.$id || typeof row.productId !== 'string' || !row.productId
      || (row.status && !['예약신청', '예약확정', '픽업완료', '취소'].includes(row.status))
      || (row.quantity != null && (!Number.isSafeInteger(row.quantity) || row.quantity < 1))) throw new Error('INVALID_CALENDAR_CAKE')
    return [sanitizeCakeCalendarEvent(row, { strict: true })]
  })
  collect(classes, row => {
    if (typeof row?.$id !== 'string' || !row.$id) throw new Error('INVALID_CALENDAR_CLASS')
    if (seenClasses.has(row.$id)) return []
    seenClasses.add(row.$id)
    return sanitizeClassCalendarEvents(row)
  })
  collect(customCakeRows, row => {
    const version = row?.value?.request?.contractVersion
    if (version === 'cake-order.v2') return []
    if (version !== 'custom-cake.v1') throw new Error('INVALID_CUSTOM_CAKE_CALENDAR_SNAPSHOT')
    const snapshot = row.value.lookupResponse
    if (isValidDateValue(snapshot?.pickup?.pickupDate) && !snapshot.pickup.pickupDate.startsWith(month + '-')) return []
    return [sanitizeCustomCakeCalendarEvent(snapshot)]
  })
  events.sort((left, right) => `${left.date} ${left.time} ${left.kind}`.localeCompare(`${right.date} ${right.time} ${right.kind}`))
  return { month, events, ...(reviewCount ? { reviewCount } : {}) }
}

/** Explicit production projection. Never return or spread a stored request. */
export function sanitizeCustomCakeProductionDetail(snapshot) {
  const { request, lookupResponse: lookup } = snapshot || {}
  if (request?.contractVersion !== 'custom-cake.v1' || !Array.isArray(request.lines)) throw new Error('INVALID_CUSTOM_CAKE_CALENDAR_SNAPSHOT')
  const event = sanitizeCustomCakeCalendarEvent(lookup)
  const lines = request.lines.filter(line => line.kind === 'custom-cake').map(line => {
    sanitizeCustomCakeCalendarEvent({ ...lookup, lines: [line] })
    if (!['none', 'customer', 'shop'].includes(line.figurineSource)) throw new Error('INVALID_CUSTOM_CAKE_CALENDAR_SNAPSHOT')
    return { tier: line.tier, size: line.size, quantity: line.quantity, ...parseCustomCakeDesignNote(line.designNote), figurineSource: line.figurineSource }
  })
  if (!lines.length || (request.requestNote !== undefined && (typeof request.requestNote !== 'string' || request.requestNote.length > 1000))) throw new Error('INVALID_CUSTOM_CAKE_CALENDAR_SNAPSHOT')
  return { id: event.id, pickupDate: event.date, pickupTime: event.time, status: event.status, lines, additionalRequest: request.requestNote ?? '' }
}
