# Private command runtime

## Purpose

The private command runtime connects MUSHII's transport-neutral command engine to an injected text sender. It turns command outcomes into bounded, readable private-chat replies without putting WhatsApp-specific sending logic inside feature commands.

## Event flow

1. The WhatsApp adapter normalizes an inbound message and emits `whatsapp.private-message`.
2. `PrivateCommandResponder` accepts only inbound private events whose chat and sender JIDs are direct PN (`@s.whatsapp.net`) or LID (`@lid`) addresses.
3. `PrivateChatCommandEngine` parses the prefix, checks command access and runs the selected command.
4. The responder formats the result and passes the destination JID and text to the injected `sendText` function.

Groups, Status, newsletters, broadcast destinations, outgoing/self messages and malformed JIDs are rejected before command execution. The responder is not a group command runtime.

## Construction

Create the registry and command engine first. Register the enabled command definitions, then inject the transport's private text sender:

```js
const commandEngine = new PrivateChatCommandEngine({ eventBus, registry });
const responder = new PrivateCommandResponder({
  eventBus,
  commandEngine,
  sendText: (jid, text) => whatsappAdapter.sendText(jid, text)
});

responder.start();
```

The responder does not create a socket, load credentials, pair an account or start itself. The application must explicitly construct and start it after a real transport is available. Its `sendText` dependency is intentionally injectable so tests can use a fake sender.

## Reply formatting and safeguards

- Command results can return a string or an object with a `text` field. Structured help and menu results are rendered as readable text.
- Unknown commands can show registry suggestions. Unauthorized commands receive a generic permission response.
- Command-handler and transport errors are not copied into chat replies or logs with secrets.
- Replies default to a maximum of 4,096 Unicode characters.
- Inbound message IDs are deduplicated per chat using a bounded in-memory cache (2,000 completed IDs by default). Concurrent duplicate deliveries are blocked.
- `start()` and `stop()` are idempotent and manage one event subscription.

The deduplication cache is process-local and resets on restart. A failed send is reported as `delivery-failed`; the same message ID is still treated as processed to prevent accidental command re-execution. A durable outbox/retry policy is separate future work.

## Life OS integration

Life OS reminders, notes and later personal features should register command definitions in the same `CommandRegistry`. They then use this responder automatically; their storage and business logic do not need a WhatsApp dependency. Only register features that are enabled for the running application.

## Current activation status

This module is covered by fake-event and fake-sender tests. It is not wired into `MushiiApplication` or the WhatsApp startup path. Live WhatsApp pairing, secure auth storage, application composition and device validation are still separate gates. Running the default application does not create a session or connect an account.
