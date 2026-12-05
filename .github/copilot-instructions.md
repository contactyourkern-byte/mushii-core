# MUSHII instructions for AI coding agents

## Mission and current scope

MUSHII is an original, private-chat-first personal assistant. Read these files before changing behavior:

1. `README.md`
2. `docs/architecture.md`
3. `docs/security.md`
4. `docs/roadmap.md`
5. `docs/development-workflow.md`
6. `docs/legacy-feature-reference.md` when adding or prioritizing commands and product features

Use the legacy MUSHII BOT and SILVA MD BOT repositories as product references for command names, aliases, help/menu conventions and user workflows. Verify the actual source behavior, adapt it to MUSHII CORE's architecture and current owner decisions, and document what is intentionally excluded. Do not copy monolithic handlers, plugin bundles or transport-specific code.

Do not copy a complete WhatsApp bot repository or import unexplained command bundles. Keep MUSHII's own application logic independent from the selected transport library.

Initial product scope is private WhatsApp messaging, Status features, media tools, MUSHII AI, Life OS, a permission-aware automation engine and a dashboard. The product is not designed around groups. Content creation is deferred.

## GitHub-first development

- Treat the GitHub repository as the source of truth.
- Work on a focused feature branch and submit a pull request to `main`.
- Do not commit directly to `main`, force-push, or merge a pull request unless the repository owner explicitly asks.
- Do not treat uncommitted Termux-only changes as completed implementation.
- Use Termux for target-device validation after the corresponding GitHub change is reviewed and available.
- Keep each pull request focused. Explain changed behavior, test results, security impact and anything not verified.

## Architecture rules

- Keep `src/core` transport-agnostic.
- Put third-party protocol code behind a dedicated adapter under `src/adapters/`.
- Keep product behavior under feature modules and use internal event contracts.
- Keep credentials and persistence behind storage interfaces.
- Do not let the public Session Portal frontend own WhatsApp sockets or authentication state.
- Prefer small dependency-light modules and Node.js built-ins when they are sufficient.

## Mandatory security gates

- WhatsApp stays disabled by default.
- Do not start a WhatsApp socket, request a QR/pairing code, send a WhatsApp message, or create/modify a real auth session as part of coding-agent work.
- Do not enable pairing until the adapter, private auth storage, persistence, revoke/disconnect path, expiry, abuse controls and security tests are implemented and reviewed.
- Never put `.env`, owner tokens, WhatsApp credentials, Signal keys, session exports, phone numbers, message content or personal data in Git, test snapshots, logs, issues, pull requests or browser storage.
- Never return long-lived WhatsApp credentials to the Session Portal browser.
- Keep the product private-chat-first. Do not add group automation unless the owner explicitly changes product scope.
- Respect privacy controls and platform rules. Do not implement bypasses for View Once or disappearing messages.
- Do not claim that a live deployment, pairing flow or device test succeeded unless it was actually verified.

## Runtime and quality

- Supported Node.js baseline: 22.9.0 or newer.
- npm runtime scripts load an optional local `.env` using Node's `--env-file-if-exists` flag.
- Never commit a real `.env`; keep `.env.example` limited to safe placeholders.
- Inspect package install scripts before approving or executing them.
- Add tests for every new behavior and regression.
- Tests must not need a live WhatsApp account, real owner secret or external personal data.
- Run `npm test`, `npm run check` and the runtime smoke test before requesting review.
- Keep CI least-privilege and do not add secrets to GitHub Actions unless a task requires them and the owner approves.

## Reporting

In the pull request summary, list:
- what changed and why;
- files and interfaces affected;
- tests and CI checks actually completed;
- remaining risks, external setup and unverified assumptions.

When information is missing, inspect the repository and preserve safe disabled behavior instead of inventing an implementation.
