# Security policy

## Reporting a vulnerability

Please do not publish credentials, session data, personal information or an unpatched exploitable vulnerability in a public issue. Contact the repository owner privately through GitHub.

## Secret handling

- Never commit `.env`, WhatsApp authentication state, session strings, access tokens, API keys or database credentials.
- Never paste a live WhatsApp session into issues, pull requests, screenshots or chat logs.
- Revoke/rotate any credential that may have been exposed.
- Keep authentication state in a private local directory or a dedicated secret store.

## Automation safety

Automation must have explicit configuration, least-privilege permissions, rate limits, safe logs and a global stop switch. Respect user privacy, platform rules and contact preferences.
