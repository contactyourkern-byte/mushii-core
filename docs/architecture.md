# MUSHII architecture

## Design goal

Keep MUSHII's own application logic independent from any single WhatsApp library or hosting environment. Core modules must be testable without a live WhatsApp account.

## Planned layers

```
src/
  config/          Environment parsing and validation
  core/            Lifecycle, logging, events and automation primitives
  adapters/        WhatsApp, AI, media and external service connectors
  features/        Status, private chat, media and Life OS use cases
  storage/         Settings, tasks and persistence interfaces
  dashboard/       Authenticated local control and health endpoints
```

## Boundaries

- **Core** owns lifecycle, event contracts, permissions and automation orchestration.
- **Adapters** translate third-party APIs/protocols into internal events and actions.
- **Features** contain MUSHII-specific behavior; they must not depend directly on a particular transport library.
- **Storage** owns persistence and must never write credentials to the public repository.
- **Dashboard** exposes only authenticated, intentionally selected controls.

## Event flow

An adapter receives an external event, validates and normalizes it, then emits an internal event. A feature evaluates its rules and permissions. The automation layer checks whether the action is enabled, authorized and within configured limits before execution. Outcomes are logged without secrets.

## Application and feature lifecycle

`MushiiApplication` accepts a synchronous feature factory and constructs a `FeatureRuntime` against its own event bus, logger and config. The factory creates modules without starting external work. The runtime starts features sequentially, rolls back partial startup and stops features in reverse order.

Lifecycle guarantees:

- Calls to application `start()` and `stop()` are serialized.
- Repeated starts while running and repeated stops while stopped are safe.
- A failed startup stops the failing feature and all features started earlier, in reverse order.
- A failed cleanup does not prevent later cleanup operations from being attempted.
- Cleanup and rollback errors are reported with `AggregateError`.
- Incomplete cleanup marks the runtime faulted and blocks in-process restart because the previous resource state is unknown.
- A clean stop allows a new start.

The intended Life OS order is reminder delivery first, reminder scheduler second and private commands after their dependencies. That order makes a delivery listener available before an overdue reminder can fire during scheduler startup. Shutdown naturally reverses that dependency order. The concrete features remain separately testable modules; they are only activated when an explicit application feature factory composes them.

See [the managed feature lifecycle notes](feature-lifecycle.md).

## WhatsApp transport decision

The initial transport is the WhiskeySockets Baileys package, pinned exactly to 7.0.2 behind an internal adapter. Version 7 introduced breaking changes, so Baileys imports, protocol types and event payloads must remain inside `src/adapters/whatsapp/`. MUSHII targets Node.js 22.9.0 or newer. This is an infrastructure dependency, not copied bot application code.

The adapter is tested with injected socket and auth-store dependencies. Constructing it has no socket or storage side effects. An explicit `start()` loads an existing auth state containing `creds` and `keys`, then invokes the injected socket factory. It does not create credentials or generate a pairing code by itself.

## Encrypted WhatsApp auth storage

The local auth-store component persists the complete Baileys 7.0.2 auth state: registration credentials and every Signal key category in the pinned API. It uses AES-256-GCM authenticated encryption, a fresh 12-byte nonce per vault write, Baileys `BufferJSON` serialization, atomic file replacement and serialized in-process writes.

- The vault directory is restricted to mode `0700`; the encrypted file is restricted to `0600`.
- The 32-byte encryption key is supplied separately through the private `MUSHII_AUTH_ENCRYPTION_KEY` environment variable.
- Missing auth state does not cause credentials to be generated. Initialization is an explicit caller action.
- Wrong keys, corrupted ciphertext, unsupported vault versions and unsafe Signal key IDs fail closed.
- The store does not implement cross-process locking, managed secret storage or key rotation yet. Do not run multiple MUSHII processes against one vault.
- The key is never sent to the browser or Session Portal and must not appear in logs or public repository content.

Configuration validates canonical base64 for exactly 32 bytes and refuses `WHATSAPP_ENABLED=true` without a valid key. The key is kept on a non-enumerable, read-only config property to reduce accidental exposure through ordinary config serialization.

See [auth-store implementation notes](whatsapp-auth-store.md) and [auth-key management](whatsapp-auth-key-management.md).

## WhatsApp adapter contract

- `connection.update` becomes `whatsapp.connection` events with normalized open/closed state.
- Only `messages.upsert` batches of type `notify` are considered for inbound processing.
- Direct PN JIDs (`@s.whatsapp.net`) and LID JIDs (`@lid`) may become `whatsapp.private-message` events when `fromMe` is false.
- `status@broadcast` is routed to the distinct `whatsapp.status` event. Group, newsletter, broadcast and self-sent messages do not become private-message events.
- `sendText()` accepts only direct PN/LID destinations. `stop()` closes the transport without account logout or auth deletion.
- No reconnect loop, pairing method or QR handling is enabled yet.

The event bus receives normalized values, not raw Baileys message objects. Message bodies, phone numbers, credentials, tokens and pairing material must never be logged.

## Current implementation boundaries

The repository has a mock-tested WhatsApp adapter and isolated encrypted auth-storage component, but they are not connected to a live WhatsApp account. The Session Portal is a static public frontend plus a private API scaffold; the browser is not connected to the API. Pairing and live connectivity remain disabled until the backend hosting/network path, pairing lifecycle, restore/revoke behavior and dedicated-account tests are complete.

Private Life OS modules and the private command runtime are composed through the feature lifecycle only when an explicit factory is supplied. The default runtime remains safe and does not start them automatically. Status automation, media downloads, AI provider, production dashboard and always-on deployment remain future work.
