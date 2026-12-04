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

The initial transport candidate is the official WhiskeySockets Baileys package, pinned exactly to 7.0.2 behind an internal adapter. Its 7.0.2 release on 2026-12-04 is a security release; do not use older 7.0.0/7.0.1 builds. The upstream install guide requires Node.js 20 or later, and MUSHII targets Node.js 22 or later. Version 7 introduced breaking changes, so all third-party calls must remain inside the adapter. We will install-test on Termux before implementing login or creating any authentication state. The adapter must support private messages and Status events reliably; the exact event contract will be validated against the pinned package before features depend on it. This is an infrastructure dependency, not copied bot application code.

## Current implementation

The first commit supplies configuration parsing, a small asynchronous event bus, structured safe logging, application lifecycle and tests. No WhatsApp connection, Status automation, downloader, AI provider or dashboard is active yet.
