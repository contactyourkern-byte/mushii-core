# Security design

## Sensitive data

Treat WhatsApp authentication state, provider tokens and API keys as account credentials. Keep them outside version control in ignored local directories or secret stores. Never place secrets in source code, test fixtures, logs, screenshots or issue reports.

## Required controls before integrations ship

- Explicit feature and action permissions.
- Separate owner-only controls from normal user commands.
- Rate limits and cooldowns for automated actions.
- A global automation kill switch and per-feature switches.
- Safe logging with credential redaction.
- Input validation, bounded downloads and resource limits.
- Clear handling of disconnects, revocation and credential rotation.
- Tests proving disabled automation does not execute.

## WhatsApp auth encryption key

The WhatsApp auth vault requires a dedicated 32-byte AES-256 key from the private `MUSHII_AUTH_ENCRYPTION_KEY` environment variable. The config loader validates canonical base64 encoding and keeps the value non-enumerable so ordinary config serialization does not expose it. `WHATSAPP_ENABLED=true` is rejected unless the key is present and valid. The key must remain separate from the encrypted vault, outside Git and public frontend code. See [WhatsApp auth key management](whatsapp-auth-key-management.md).

## Privacy

The initial product is private-chat-first and is not designed around group automation. Do not bypass View Once, disappearing-message or other privacy protections. Only process media and data that the operator is authorized to access.
