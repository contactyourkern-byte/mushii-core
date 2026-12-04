# MUSHII roadmap

This is a staged plan, not a claim that the features are already implemented.

## Milestone 0 — Foundation
- [x] New independent repository
- [x] Project documentation and security baseline
- [x] Node.js runtime skeleton
- [x] Configuration, event bus, logger and lifecycle tests
- [ ] Review and polish the foundation on Termux
- [x] Build the public Session Portal frontend preview
- [x] Define the private pairing backend security contract
- [ ] Enable GitHub Pages and verify portal deployment

## Milestone 1 — WhatsApp Core
- [ ] Evaluate and select a maintained WhatsApp connectivity adapter
- [ ] Build the owner-authenticated pairing backend before any account connection
- [ ] Pair and persist authentication state securely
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
- [ ] Independent session-provider research and threat model
- [ ] Optional cloud deployment for reliable always-on operation

Content creation is deferred until a later product decision.
