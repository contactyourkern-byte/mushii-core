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

The repository contains the WhatsApp adapter, encrypted auth store and a cloud-hosted Session Portal pairing implementation. Live cloud deployment and real-device pairing still require configuration and verification; automated tests do not create a WhatsApp session.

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

The default `npm start` application remains WhatsApp-disabled. The separate `npm run portal` service is the cloud pairing backend and must be deployed with a persistent `/data` volume, HTTPS ingress and private owner/encryption secrets. Do not run the portal pairing backend in Termux.

## Session Portal

The owner-facing browser portal lives in [`session-portal/`](session-portal/). Its private API, WhatsApp pairing manager and encrypted auth integration live in [`src/session-portal/`](src/session-portal/).

**WhatsApp pairing is performed in the browser portal, not in Termux.** GitHub Pages hosts the static frontend; a separate cloud container owns the WhatsApp socket and writes the encrypted auth vault to a persistent private volume. Configure the public backend URL in `session-portal/config.js` after deploying the private API.

See [Cloud Session Portal deployment](docs/cloud-session-portal-deployment.md), [API and security notes](docs/session-portal-api.md) and [WhatsApp pairing](docs/whatsapp-pairing.md).


## Security

- Never commit `.env`, WhatsApp auth folders, session exports, API keys, tokens or personal data.
- Treat WhatsApp authentication state as a password: keep it in the private encrypted cloud vault and back up its encryption key securely.
- Use the least privilege required for each integration.
- Automated actions must be configurable, rate-limited, logged safely and easy to disable.
- Do not use automation to bypass privacy controls or access content a user is not authorized to access.

See [`SECURITY.md`](SECURITY.md) and [`docs/security.md`](docs/security.md).

## Architecture and roadmap

- [Architecture](docs/architecture.md)
- [Development roadmap](docs/roadmap.md)
- [GitHub-first development workflow](docs/development-workflow.md)
- [Legacy MUSHII and Silva feature reference](docs/legacy-feature-reference.md)
- [Contributing](CONTRIBUTING.md)

## License

No open-source license has been selected yet. Until one is added, the source is publicly visible but standard copyright restrictions still apply.
