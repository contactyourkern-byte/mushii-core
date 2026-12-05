# WhatsApp auth encryption key management

## Purpose

MUSHII's encrypted WhatsApp auth vault requires a dedicated 32-byte AES-256 key. This key encrypts the vault at rest. It is not the WhatsApp session itself, not the owner token and not a pairing code.

The config loader reads the key from `MUSHII_AUTH_ENCRYPTION_KEY` and validates that it is canonical base64 representing exactly 32 bytes. The value is exposed as a non-enumerable, read-only `config.whatsappAuthEncryptionKey` property so ordinary object spreading and JSON serialization do not include it.

When `WHATSAPP_ENABLED=true`, configuration refuses to load unless the key is present and valid. WhatsApp still cannot start until the full secure pairing and application lifecycle are implemented; providing an encryption key alone does not enable pairing.

## Generate the key privately

Generate a cryptographically random value on the machine that will host MUSHII:

```sh
openssl rand -base64 32
```

The output should be a 44-character base64 string (including trailing padding). Do not generate or paste a real key into a public issue, pull request, repository file, screenshot or chat.

Add the value to the host's private `.env` file:

```dotenv
WHATSAPP_ENABLED=false
WHATSAPP_AUTH_DIR=./data/auth
MUSHII_AUTH_ENCRYPTION_KEY=YOUR_PRIVATE_BASE64_KEY
```

Replace the example placeholder locally. Protect the file:

```sh
chmod 600 .env
```

The example file in Git contains an empty setting only. The real value must never be committed.

## Storage and backup

- Keep the encryption key separate from the encrypted auth vault.
- Back up both only through a trusted, private backup process, and do not place them in the same unprotected archive.
- Losing the key makes the encrypted vault unrecoverable.
- A new key cannot decrypt an existing vault. Key rotation requires a deliberate decrypt-and-re-encrypt migration with a recoverable backup.
- Do not print the key, include it in log metadata, or return it from an API.
- Do not place it in browser storage, GitHub Pages, a public session string or a WhatsApp pairing code.

## Runtime safety

- `WHATSAPP_ENABLED=false` remains the default.
- A missing key is permitted only while WhatsApp remains disabled.
- An empty, malformed, non-canonical, URL-safe-base64 or wrong-sized key is rejected.
- An enabled WhatsApp configuration without a valid key is rejected before the application starts.
- Even with a valid key, the current application continues to refuse WhatsApp startup until pairing lifecycle wiring is implemented and reviewed.

## Rotation procedure (not automated yet)

The project does not currently provide a key rotation command. Do not replace the key in `.env` while an existing encrypted vault is in use. A future rotation tool must validate a backup, decrypt the old vault, re-encrypt the complete credentials and Signal key state with a new random key, atomically replace the vault, and verify it can be read before discarding the protected backup.
