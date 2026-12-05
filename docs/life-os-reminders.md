# Private one-time reminders

MUSHII CORE's first Life OS reminder module is based on the personal reminder workflows in the legacy MUSHII BOT and SILVA MD BOT repositories. It keeps the familiar command names but replaces the old in-memory timer approach with a private persistent store.

## Commands

| Command | Aliases | Purpose |
| --- | --- | --- |
| `.remind <time> <message>` | `.remindme`, `.reminder` | Create a one-time reminder |
| `.myreminders` | `.reminders`, `.listreminders` | List the sender's own active reminders |
| `.stopremind <id>` | `.cancelreminder`, `.stopreminder` | Cancel one of the sender's own reminders |

Accepted relative times are `30s`, `10m`, `2h` and `1d`. The lower bound is five seconds and the upper bound is seven days. Reminder text is limited to 500 characters and the store allows at most 20 active reminders per private sender.

An ID is shown as its first eight characters for convenience. The cancellation service matches that prefix only within the caller's records; it returns an ambiguity result instead of cancelling when more than one record matches.

## Storage and privacy

The default store path is `data/private/reminders.json`, which is ignored by Git. The containing directory is created with mode `0700` and the data file with mode `0600`; writes use a temporary file followed by an atomic rename. Corrupt or unsupported storage fails closed and is not silently reset.

The JSON file contains reminder text and private JIDs. File permissions reduce access by other local users, but they are **not encryption**. Keep the device account and local storage protected; do not upload this file to GitHub or attach it to bug reports.

The store and service reject group, broadcast, newsletter and Status JIDs. Each record is scoped to its private sender, and cancellation cannot delete another sender's reminder. The feature does not send unsolicited or bulk messages.

## Scheduling contract

Start the `ReminderService` explicitly to restore pending reminders from disk. When a reminder becomes due, it emits `lifeos.reminder-due` with a normalized record. A delivery integration must subscribe to that event and send only to the record's original private chat.

If there is no delivery listener, or a listener fails, the reminder remains stored and is retried after the configured retry interval. This is at-least-once delivery: a process crash after a successful send but before the record is deleted can result in a duplicate after restart. A future outbound delivery adapter should use the reminder ID as an idempotency key wherever the transport permits.

Stopping the service clears in-memory timers but does not delete pending records. Starting it again restores them.

## Current implementation boundary

The parser, JSON store, scheduler and command definitions are implemented and unit-tested without a live WhatsApp account. The command factory is a feature module; application startup and the WhatsApp transport do not yet wire it to real inbound/outbound messages. Therefore these commands are not yet active in a live WhatsApp chat and no delivery is claimed until that integration is completed.

Recurring schedules such as `.rremind daily ...` and `.rremind weekly ...` are intentionally deferred. They need explicit calendar/timezone and daylight-saving semantics rather than reusing a one-shot delay.
