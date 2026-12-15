import {
  createReservationNotificationHandler, createRuntimeReservationRepository,
  createRuntimeEmailDeliveryRepository, createRuntimeEmailDeliveryRetryClaimRepository,
} from '../../appwrite-functions/reservation-notification/src/main.js'

export function createInbox(db, fixture, context, now) {
  const mail = []
  const insert = db.createDocument
  // Model the unique email_deliveries.eventKey index in checkoutDb.
  db.createDocument = args => {
    if (args.collectionId === 'email_deliveries' &&
        db.all(args.collectionId).some(row => row.eventKey === args.data.eventKey)) {
      throw Object.assign(Error('duplicate'), { code: 409, type: 'document_already_exists' })
    }
    return insert(args)
  }
  const local = factory => args => factory({ ...args, createDatabases: () => db })
  const notify = createReservationNotificationHandler({
    env: { ...fixture, APPWRITE_FUNCTION_API_ENDPOINT: 'https://appwrite.test.invalid/v1',
      REVIEW_ADMIN_USER_IDS: 'admin-a', RESEND_FROM_EMAIL: 'pickup@example.invalid',
      RESEND_TO_EMAILS: 'operator@example.invalid', RESEND_API_KEY: 'fixture' },
    now,
    createReservationRepository: local(createRuntimeReservationRepository),
    createLedgerRepository: local(createRuntimeEmailDeliveryRepository),
    createRetryClaimRepository: local(createRuntimeEmailDeliveryRetryClaimRepository),
    createTransport: () => ({ async send({ template, subject, text, html, sourceId }) {
      const number = db.all('reservations').find(row => row.$id === sourceId)?.reservationNumber
      mail.push({ sourceId, template, subject: number ? subject.replace(number, '[order]') : subject,
        payId: /PayID/i.test(text + html) })
      return { kind: 'accepted', providerMessageId: 'mock-' + mail.length }
    } }),
  })
  const invoke = (bodyJson, headers) => notify(context({ bodyJson, headers: { ...headers, 'x-appwrite-key': 'fixture' } }))
  const deliver = (collection, row) => invoke(structuredClone(row), {
    'x-appwrite-trigger': 'event',
    'x-appwrite-event': 'databases.cake-db.collections.' + collection + '.documents.' + row.$id + '.create',
  })
  let tail = Promise.resolve()
  return {
    mail,
    manual: body => invoke(body, { 'x-appwrite-user-id': 'admin-a' }),
    flush(transferId) {
      // Simulate document-create events only after the transaction is committed.
      const result = tail.then(async () => {
        for (const notice of db.all('au_checkout_outbox')) {
          if (notice.status === 'pending') await deliver('au_checkout_outbox', notice)
        }
        const transfer = transferId && db.all('reservations').find(row => row.$id === transferId)
        if (transfer && !transfer.checkoutMethod) await deliver('reservations', transfer)
      })
      tail = result.catch(() => {})
      return result
    },
  }
}
