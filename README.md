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

The repository currently contains the first runtime foundation. WhatsApp connectivity is **not implemented yet**. The first milestone is a reliable, testable core before connecting any account.

## Requirements

- Node.js 22 or newer
- npm
- Git

## Local setup

```sh
git clone https://github.com/contactyourkern-byte/mushii-core.git
cd mushii-core
cp .env.example .env
npm install
npm test
npm start
```

The starter runtime does not connect to WhatsApp or perform background automation yet.

## Security

- Never commit `.env`, WhatsApp auth folders, session exports, API keys, tokens or personal data.
- Treat WhatsApp authentication state as a password: keep it local or in a trusted secret store.
- Use the least privilege required for each integration.
- Automated actions must be configurable, rate-limited, logged safely and easy to disable.
- Do not use automation to bypass privacy controls or access content a user is not authorized to access.

See [SECURITY.md](SECURITY.md) and [docs/security.md](docs/security.md).

## Session portal

The static owner-facing pairing portal lives in [`session-portal/`](session-portal/). It is a frontend preview only; it does not generate or store WhatsApp sessions. The private pairing backend and owner authentication must be completed before QR/pairing can be enabled. See [the security-focused API contract](docs/session-portal-api.md).

## Architecture and roadmap

- [Architecture](docs/architecture.md)
- [Development roadmap](docs/roadmap.md)
- [Contributing](CONTRIBUTING.md)

## License

No open-source license has been selected yet. Until one is added, the source is publicly visible but standard copyright restrictions still apply.
