# Contributing to MUSHII

MUSHII is being developed as an independent application. Do not copy complete bot repositories or import unexplained bundles of commands.

## Development principles

- Keep transport, business logic, integrations and storage separated.
- Prefer small modules with clear interfaces.
- Add tests for behavior and regression fixes.
- Never include secrets, session files or private user data in commits.
- Explain new dependencies and why the built-in Node.js APIs are insufficient.
- Document platform limitations and permissions honestly.
- Keep WhatsApp disabled until the adapter, auth storage and pairing lifecycle are implemented and reviewed.

## GitHub-first workflow

GitHub is the source of truth. Implement tracked source, tests and documentation on a feature branch and submit a pull request to `main`. Do not treat uncommitted Termux-only changes as completed project work.

Use Termux for target-device checks after the relevant GitHub changes are available: dependency installation, tests, runtime compatibility and eventual WhatsApp integration testing. If a Termux-only fix becomes necessary, move it to a GitHub branch and review it through a pull request.

For AI-assisted changes, read [`.github/copilot-instructions.md`](.github/copilot-instructions.md) before editing. Agents must follow the same security gates and review process as human contributors.

## Before submitting

```sh
npm test
npm run check
```

A pull request should explain the behavior changed, tests run, security implications and any remaining unverified assumptions.
