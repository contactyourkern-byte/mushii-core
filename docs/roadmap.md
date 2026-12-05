# MUSHII roadmap

This is a staged plan, not a claim that the features are already live. A checked item means the implementation or tests exist; cloud deployment and real-device validation are tracked separately.

## Milestone 0 — Foundation
- [x] New independent repository
- [x] Project documentation and security baseline
- [x] Node.js runtime skeleton
- [x] Configuration, event bus, logger and lifecycle tests
- [x] Build the static Session Portal frontend
- [x] Define the private pairing backend security contract
- [x] Add the owner-authenticated Session Portal API
- [x] Add encrypted WhatsApp auth persistence
- [x] Add a cloud container and persistent-volume deployment path
- [x] Add browser owner authentication, pairing challenge UI and status polling
- [ ] Merge and verify the browser pairing implementation (PR #19)
- [ ] Deploy the private API with HTTPS and persistent storage
- [ ] Configure the API URL in the GitHub Pages frontend
- [ ] Verify the deployed portal from a browser

## Milestone 1 — WhatsApp Core
- [x] Implement the Baileys adapter and mock-based transport tests
- [x] Implement the cloud pairing manager and auth-vault lifecycle tests
- [ ] Pair the owner's WhatsApp from the browser portal
- [ ] Verify reconnect and encrypted-vault restore on cloud restart
- [ ] Receive and send private messages
- [ ] Test on a dedicated account before enabling automations

## Milestone 2 — Status
- [ ] Receive Status events in the live cloud service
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
- [ ] Session-provider threat model and secure revocation workflow
- [ ] Multi-instance coordination only after distributed session ownership is designed

Content creation is deferred until a later product decision.
