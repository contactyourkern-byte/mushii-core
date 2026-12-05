# Private reminder delivery bridge

## Responsibility

`ReminderDelivery` consumes the normalized `lifeos.reminder-due` event and sends a reminder through an injected `sendText(jid, text)` function. It keeps reminder scheduling and storage independent from the WhatsApp adapter.

## Required startup order

Register the delivery listener before starting the scheduler. The scheduler may immediately fire records that became overdue while MUSHII was stopped.

```js
const delivery = new ReminderDelivery({
  eventBus,
  sendText: (jid, text) => whatsappAdapter.sendText(jid, text)
});

delivery.start();
await reminderService.start();
```

The example is an integration contract, not an active application startup path. `ReminderDelivery` does not create a WhatsApp socket, load credentials, pair an account or start itself.

## Event contract

The event payload must contain a UUID `id`, direct private `ownerJid` and `chatJid` values (`@s.whatsapp.net` or `@lid`), reminder text of 1–500 characters, and valid integer `createdAt`/`dueAt` timestamps.

Group, Status, broadcast, newsletter and other non-private JIDs fail closed before sending. The destination is the stored `chatJid`; ownership is validated separately and is not inferred from untrusted text.

## Retry and duplicate behavior

- A successful send returns `delivered` and records the reminder ID in a bounded process-local deduplication cache.
- A duplicate already delivered in this process returns `duplicate` without sending again.
- A concurrent duplicate returns `in-flight` while the first send is pending.
- A send failure throws a generic `Reminder delivery failed` error. The original transport error is not exposed. The event bus rejects, allowing `ReminderService` to retain the reminder and schedule its retry.
- Failed deliveries are not added to the completed cache, so the scheduler can retry them.

The cache is in memory only. If a process crashes after WhatsApp accepts a message but before the reminder store deletes its record, the reminder may be sent again after restart. This is at-least-once delivery, not exactly-once delivery. A durable outbox/idempotency store is future work.

## Current validation boundary

The bridge and tests use an injected fake sender. The tests verify private destination enforcement, safe failures, retryability, concurrent duplicates, bounded messages and listener lifecycle. The bridge is not yet wired into `MushiiApplication`; live auth, pairing, connection management and device validation remain separate work.
