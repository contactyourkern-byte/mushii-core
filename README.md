![MUSHII sprout logo](assets/mushii-logo.svg)

# 🌱 MUSHII CORE

An original, modular foundation for MUSHII: a private-first WhatsApp assistant with Status automation, media tools, Life OS and a permission-aware automation engine.

> **Build from first principles.** MUSHII's application code and architecture are developed independently. We may rely on maintained libraries for infrastructure, but we do not copy another bot repository.

## Initial product scope

- **WhatsApp Core** — connection adapter, private messaging and event handling.
- **Status** — configurable Status viewing and reactions, subject to supported protocol capabilities and platform rules.
- **Media** — downloads and conversions for supported sources and permitted content.
- **MUSHII AI** — private-chat assistance with explicit controls.
- **Life OS** — agenda, reminders, routines and personal planning.
- **Automation** — scheduled and event-driven tasks with permissions, limits and activity logs.
- **Dashboard** — configuration, health and operational visibility.

Content creation is intentionally outside the initial release scope.

## Project status

The repository contains the first runtime foundation, an isolated Session Portal API scaffold and an independently tested AES-256-GCM encrypted Baileys auth-store component. WhatsApp connectivity and pairing are **not implemented yet**. The auth store is not wired to application startup, and no WhatsApp session has been created.

## Requirements

- Node.js 22.9.0 or newer
- npm
- Git

## Local setup

```sh
git clone https://github.com/contactyourkern-byte/mushii-core.git
cd mushii-core
cp .env.example .env
npm ci
npm test
npm start
```

The `start`, `dev` and `portal` npm commands load `.env` automatically when it exists, using Node.js built-in environment-file support. Values already exported in the process environment take precedence over values in `.env`.

The starter runtime does not connect to WhatsApp or perform background automation. If `WHATSAPP_ENABLED=true` is set before the WhatsApp adapter and secure auth storage are implemented, startup fails closed instead of implying a connection is active.

## Session Portal

The public owner-facing frontend preview lives in [`session-portal/`](session-portal/). Its private API scaffold lives in [`src/session-portal/`](src/session-portal/).

The API can be started separately with `npm run portal` after configuring the private `.env` values. It binds to localhost by default, requires a strong owner token, checks the exact portal Origin and reports pairing as disabled. It does not generate fake codes or store WhatsApp credentials.

The static frontend is not connected to the private API. A secure hosting/network path and the full WhatsApp pairing lifecycle must be implemented before pairing is enabled. Read [the Session Portal API and security notes](docs/session-portal-api.md).

## Security

- Never commit `.env`, WhatsApp auth folders, session exports, API keys, tokens or personal data.
- Treat WhatsApp authentication state as a password: the encrypted auth vault and its separately held 32-byte encryption key must both be protected; never commit either.
- Use the least privilege required for each integration.
- Automated actions must be configurable, rate-limited, logged safely and easy to disable.
- Do not use automation to bypass privacy controls or access content a user is not authorized to access.

See [`SECURITY.md`](SECURITY.md) and [`docs/security.md`](docs/security.md).

## Architecture and roadmap

- [Architecture](docs/architecture.md)
- [Encrypted WhatsApp auth store](docs/whatsapp-auth-store.md)
- [Development roadmap](docs/roadmap.md)
- [GitHub-first development workflow](docs/development-workflow.md)
- [Legacy MUSHII and Silva feature reference](docs/legacy-feature-reference.md)
- [Contributing](CONTRIBUTING.md)

## License

No open-source license has been selected yet. Until one is added, the source is publicly visible but standard copyright restrictions still apply.
