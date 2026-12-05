# MUSHII roadmap

This is a staged plan, not a claim that the features are already implemented. A checked item means the described work exists; live deployment and device validation are checked only after they have actually been verified.

## Milestone 0 — Foundation
- [x] New independent repository
- [x] Project documentation and security baseline
- [x] Node.js runtime skeleton
- [x] Configuration, event bus, logger and lifecycle tests
- [x] Build the static Session Portal frontend preview
- [x] Define the private pairing backend security contract
- [x] Add an isolated private API scaffold with owner authentication and tests
- [x] Run the initial test suite on Termux (16/16 passed on 2026-12-04, before the current runtime-hardening changes)
- [x] Merge and verify the GitHub-first runtime-hardening changes (merged on 2026-12-04)
- [ ] Re-run foundation checks on Termux after those changes are merged
- [ ] Configure GitHub Pages and verify the live portal from a browser
- [ ] Choose and secure the private API hosting/network route

## Milestone 0.5 — Feature lifecycle
- [x] Add sequential feature startup, reverse-order shutdown and startup rollback
- [x] Serialize concurrent application start/stop requests
- [ ] Compose Notes, reminder delivery, reminder scheduler and private command runtime into the default application after the feature PRs are reviewed and integrated

## Milestone 1 — WhatsApp Core
- [x] Implement and test the mock-based WhatsApp adapter (PR #3; fake-socket tests only, no live connection)
- [ ] Build the complete pairing lifecycle before any account connection
- [ ] Persist WhatsApp credentials and Signal keys securely
- [ ] Receive and send private messages
- [ ] Reconnect safely and expose connection health
- [ ] Test on a dedicated account before enabling automations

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
- [ ] Agenda, reminders, routines and timezone handling
- [ ] Optional Gmail and Drive integrations with least privilege

## Milestone 5 — Control and infrastructure
- [ ] Local dashboard with authentication
- [ ] Backup and restore for non-public user data
- [ ] Independent session-provider threat model
- [ ] Optional cloud deployment for reliable always-on operation

Content creation is deferred until a later product decision.
