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

No WhatsApp library is selected in this initial commit. We will evaluate compatibility, maintenance, licensing, platform terms, Android/Termux behavior and event coverage before adding an adapter. The connection must support private messages and Status events reliably; library selection is a deliberate engineering decision, not a copied dependency list.

## Current implementation

The first commit supplies configuration parsing, a small asynchronous event bus, structured safe logging, application lifecycle and tests. No WhatsApp connection, Status automation, downloader, AI provider or dashboard is active yet.
