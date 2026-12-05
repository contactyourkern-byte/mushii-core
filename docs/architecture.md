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
- The owner-initiated pairing method is called only by the private Session Portal service. The browser never owns the socket or auth state; it submits an authenticated request to the API.

The event bus receives plain normalized values, not raw Baileys message objects. Message content is available to the internal private-message handler when needed, but bodies, phone numbers, credentials, tokens and pairing material must never be logged.

## Session Portal deployment boundary

GitHub Pages serves only the static Session Portal. The initial host is the owner's Android phone running Node.js in Termux. The Session Portal API binds to `127.0.0.1:8787`, so it is not exposed to the public internet; the browser page must be opened on the same Android phone and calls the loopback API. The encrypted AES-256-GCM auth vault defaults to `~/.local/share/mushii/auth`. The initial service is single-owner and single-instance because active pairing attempts and rate limits are process-local.

The browser holds the owner token in memory only and receives only a temporary pairing code plus non-secret connection status. Long-lived credentials and Signal keys never leave the Termux vault. Pairing remains browser-only: no pairing code is requested or entered in the Termux shell. A browser on another device cannot reach the phone's loopback API; remote browser access would require a separately reviewed HTTPS tunnel.

Termux hosting is not independent cloud uptime. The phone must remain powered, connected to the internet, and allowed to keep Termux running. Android battery management or process termination can interrupt the bot. `termux-wake-lock` helps keep the CPU awake but increases battery use.

## Current implementation

The repository includes configuration parsing, an asynchronous event bus, structured safe logging, private command primitives, the WhatsApp adapter, encrypted auth persistence and a browser-based Session Portal API with a pairing manager. The Termux hosting path is being prepared for same-device browser pairing. The WhatsApp adapter is not yet wired into the general MUSHII application runtime; live private messaging, Status automation, media handling, AI and Life OS must be integrated and tested before the bot is production-ready.
