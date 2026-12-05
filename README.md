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

The repository contains the WhatsApp adapter, encrypted auth store and browser-based Session Portal. The intended initial host is the owner's Android phone running Termux; real-device pairing and runtime integration still require configuration and verification. Automated tests do not create a WhatsApp session.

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

The default `npm start` application remains WhatsApp-disabled. The separate `npm run portal` service runs the owner-authenticated pairing API and WhatsApp adapter. On Termux, it listens on `127.0.0.1:8787` by default and stores the encrypted auth vault under `~/.local/share/mushii/auth`. Configure private owner and encryption secrets in `.env`. Keep Termux running and protected from Android battery optimization. This host is not independent 24/7 cloud infrastructure: shutting down the phone, losing network access, or Android killing Termux will stop MUSHII.

## Session Portal

The owner-facing browser portal lives in [`session-portal/`](session-portal/). Its private API, WhatsApp pairing manager and encrypted auth integration live in [`src/session-portal/`](src/session-portal/).

**WhatsApp pairing is performed in the browser portal, not by typing a pairing command in Termux.** GitHub Pages hosts the static frontend. The portal calls `http://127.0.0.1:8787` on the same Android phone, while Termux owns the WhatsApp socket and encrypted auth vault. Open the GitHub Pages portal in the browser on that same phone; a browser on a different device cannot reach the phone's loopback API.

See [Termux hosting](docs/termux-hosting.md), [API and security notes](docs/session-portal-api.md), [WhatsApp pairing](docs/whatsapp-pairing.md) and the optional [cloud deployment guide](docs/cloud-session-portal-deployment.md).


## Security

- Never commit `.env`, WhatsApp auth folders, session exports, API keys, tokens or personal data.
- Treat WhatsApp authentication state as a password: keep it in Termux's private encrypted auth directory and back up its encryption key securely.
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
