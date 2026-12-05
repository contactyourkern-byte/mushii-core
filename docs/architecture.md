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
  dashboard/       Local control and health endpoints
```

## Boundaries

- **Core** owns lifecycle, event contracts, permissions and automation orchestration.
- **Adapters** translate third-party APIs/protocols into internal events and actions.
- **Features** contain MUSHII-specific behavior; they must not depend directly on a particular transport library.
- **Storage** owns persistence and must never write credentials to the public repository.
- **Dashboard** exposes only authenticated, intentionally selected controls.

## Event flow

An adapter receives an external event, validates and normalizes it, then emits an internal event. A feature evaluates its rules and permissions. The automation layer checks whether the action is enabled, authorized and within configured limits before execution. Outcomes are logged without secrets.

## WhatsApp integration decision

The initial transport is the WhiskeySockets Baileys package, pinned exactly to 7.0.2 behind an internal adapter. Version 7 introduced breaking changes, so Baileys imports, protocol types and event payloads must remain inside `src/adapters/whatsapp/`. MUSHII targets Node.js 22.9.0 or newer. This is an infrastructure dependency, not copied bot application code.

The adapter is tested with injected socket and auth-store dependencies. Its auth-store contract must load an existing state containing `creds` and `keys`, and persist credential updates. It does not create an auth directory or generate initial credentials. The upstream `useMultiFileAuthState` helper is not used as a production store.

## WhatsApp adapter contract

The adapter is deliberately not wired into application startup yet.

- Constructing it has no socket or storage side effects. An explicit `start()` loads an existing auth state and only then invokes the injected socket factory.
- `connection.update` becomes `whatsapp.connection` events with normalized open/closed state.
- Only `messages.upsert` batches of type `notify` are considered for inbound processing.
- Direct PN JIDs (`@s.whatsapp.net`) and LID JIDs (`@lid`) may become `whatsapp.private-message` events when `fromMe` is false.
- `status@broadcast` is routed to the distinct `whatsapp.status` event. Group, newsletter, broadcast and self-sent messages do not become private-message events.
- `sendText()` accepts only direct PN/LID destinations. `stop()` closes the transport without account logout or auth deletion.
- The owner-initiated pairing method is called only by the private cloud Session Portal service. The browser never owns the socket or auth state.

The event bus receives plain normalized values, not raw Baileys message objects. Message content is available to the internal private-message handler when needed, but bodies, phone numbers, credentials, tokens and pairing material must never be logged.

## Session Portal deployment boundary

GitHub Pages serves only static assets. The cloud API runs as a separate long-lived Node.js service and composes the Baileys adapter with the AES-256-GCM auth store. The auth directory must be mounted on persistent private storage. The initial deployment is single-owner and single-instance because active pairing attempts and rate limits are process-local.

The browser holds the owner token in memory only and receives only a temporary pairing code plus non-secret connection status. Long-lived credentials and Signal keys never leave the backend vault. Pairing is not performed from Termux.

## Current implementation

The repository includes configuration parsing, an asynchronous event bus, structured safe logging, private command primitives, the WhatsApp adapter, encrypted auth persistence and a browser-based Session Portal API with a cloud pairing manager. Live WhatsApp pairing remains disabled until the private cloud backend is deployed with its required secrets and persistent volume, and then verified with the owner's device. Status automation, call blocking, AI and Life OS activation are separate follow-up stages.
