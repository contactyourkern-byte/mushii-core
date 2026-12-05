# MUSHII roadmap

This is a staged plan, not a claim that features are live. A checked item means the component or test exists in the repository after the feature pull requests are integrated. It does not mean WhatsApp has been paired, a live deployment verified or automations enabled.

## Milestone 0 — Foundation

- [x] New independent repository and project documentation
- [x] Node.js runtime skeleton, configuration, event bus and structured logger
- [x] Default startup/shutdown lifecycle and application tests
- [x] Session Portal static frontend and private API scaffold
- [x] Private owner authentication, exact-Origin checks, bounded requests and API security tests
- [x] Automatic JavaScript syntax checker covering source, tests, Portal and scripts
- [ ] Configure GitHub Pages to use GitHub Actions and verify the live portal URL
- [ ] Choose and secure the private API hosting/network path
- [ ] Re-run the complete post-integration foundation suite on Termux

## Milestone 0.5 — Private chat and Life OS modules

- [x] Persistent private reminders with owner isolation and bounded scheduling
- [x] Private personal notes with per-owner storage and safe file permissions
- [x] Private command parser, registry, engine and reply responder
- [x] Private reminder delivery bridge with retry propagation and duplicate protection
- [x] Managed feature lifecycle with startup rollback, reverse-order shutdown and concurrency guards
- [ ] Compose Notes, reminder delivery, reminder scheduler and private command runtime into the default application
- [ ] Add the agenda/task planner and routine service after core integration

The feature modules are intentionally separable. They are not considered active in the default runtime until the application factory explicitly composes and starts them.

## Milestone 1 — WhatsApp Core

- [x] Implement and test the mock-based Baileys 7.0.2 adapter (fake-socket tests only; no live connection)
- [x] Implement encrypted local persistence for credentials and the pinned Baileys Signal key types
- [x] Validate the required 32-byte auth-encryption key before WhatsApp may be enabled
- [ ] Wire the encrypted auth store into a complete owner-controlled pairing lifecycle
- [ ] Implement short-lived pairing challenges, owner authentication, expiry, cancellation and revoke
- [ ] Persist/restore credentials and Signal keys through restart/failure tests
- [ ] Receive and send private messages on a dedicated test account
- [ ] Reconnect safely and expose connection health
- [ ] Complete dedicated-account validation before enabling automations

A valid encryption key does not enable pairing. The current application remains fail-closed until the pairing lifecycle is implemented and reviewed.

## Milestone 2 — Status

- [ ] Receive Status events
- [ ] Configurable automatic viewing
- [ ] Explicit reaction rules, cooldowns and opt-outs
- [ ] Status media handling where supported and permitted

## Milestone 3 — Automation and AI

- [ ] Permission-aware automation registry
- [ ] Scheduler, per-feature switches and global stop
- [ ] Private-chat AI provider interface and usage limits
- [ ] Activity history and safe error reporting

## Milestone 4 — Media and Life OS

- [ ] Supported media source adapters and bounded downloads
- [ ] Agenda, task planner and routines
- [ ] Optional Gmail and Drive integrations with least privilege
- [ ] Reliable backup/restore for non-public Life OS data

## Milestone 5 — Control and infrastructure

- [ ] Local dashboard with authentication
- [ ] Independent session-provider threat model
- [ ] Optional cloud deployment for reliable always-on operation
- [ ] Operational monitoring and restore drills

Content creation is deferred until a later product decision.
