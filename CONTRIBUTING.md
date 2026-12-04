# Contributing to MUSHII

MUSHII is being developed as an independent application. Do not copy complete bot repositories or import unexplained bundles of commands.

## Development principles

- Keep transport, business logic, integrations and storage separated.
- Prefer small modules with clear interfaces.
- Add tests for behavior and regression fixes.
- Never include secrets, session files or private user data in commits.
- Explain new dependencies and why the built-in Node.js APIs are insufficient.
- Document platform limitations and permissions honestly.

## Before submitting

```sh
npm test
npm run check
```
