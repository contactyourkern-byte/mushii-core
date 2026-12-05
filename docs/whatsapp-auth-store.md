# Encrypted WhatsApp auth store

## Scope

`EncryptedWhatsAppAuthStore` is a local, file-backed persistence adapter for the Baileys 7.0.2 authentication state. It stores both parts of the auth state together:

- `creds`: registration and account credentials.
- `keys`: the complete pinned-v7 Signal key map, including pre-keys, sessions, sender keys, app-state keys and LID-related entries.

The store uses AES-256-GCM authenticated encryption with a fresh 12-byte nonce for every vault write. The encryption key is supplied by the caller and is never stored in the vault. Buffer and Uint8Array values use Baileys' `BufferJSON` serialization, and app-state sync keys are restored to Baileys protobuf objects when read.

The vault is written as one encrypted file using a temporary file, file sync and atomic rename. The containing directory is restricted to mode `0700`; the vault file is restricted to `0600`. In-process writes are serialized to prevent overlapping credential and Signal-key updates from overwriting one another.

## Key setup

Generate a dedicated 32-byte key locally:

```sh
openssl rand -base64 32
```

Provide the resulting base64 value to the constructor as `encryptionKey`. For a local deployment it may be held in a private `.env` file as `MUSHII_AUTH_ENCRYPTION_KEY`; keep that file owner-readable only (for example, `chmod 600 .env`). Never commit the real value or paste it into logs, chat messages or screenshots.

The expected vault directory defaults in MUSHII configuration to `./data/auth`, which is already ignored by Git. Keep a protected backup of the encryption key separately from any backup of the encrypted vault. Losing the key makes the vault unrecoverable. Changing the key without a deliberate decrypt-and-re-encrypt migration also makes the vault unreadable.

## API

```js
import { EncryptedWhatsAppAuthStore } from "../src/adapters/whatsapp/encrypted-auth-store.js";

const authStore = new EncryptedWhatsAppAuthStore({
  directory: "./data/auth",
  encryptionKey: process.env.MUSHII_AUTH_ENCRYPTION_KEY
});

const authState = await authStore.load();
if (!authState) {
  throw new Error("No existing WhatsApp auth state. Pairing has not been initialized.");
}

// Inject authState through the existing WhatsApp adapter/socket boundary.
```

`load()` returns `null` when no vault exists. It does not call Baileys `initAuthCreds()`, create a session, request a QR code or start a socket. A caller must explicitly choose when to create a new identity by calling `initialize(credentials)`; the store itself does not generate credentials or initiate pairing.

The returned `keys` object implements Baileys `SignalKeyStore.get()`, `set()` and `clear()`. A `null` value in `set()` deletes the corresponding key. Every successful mutation is durably written before the operation resolves. `saveCredentials(credentials, update)` merges the provided credential snapshot and update while preserving the live credentials object reference held by the adapter.

## Security and operational limits

- A missing vault is not treated as permission to create a new account. A wrong key, corrupt ciphertext or unsupported vault format fails closed.
- The store rejects non-regular vault files and symbolic links at the vault path. Signal key IDs that collide with JavaScript object-prototype properties are rejected before they can enter the key maps. The store does not write auth material to logs.
- The key is held in process memory while the store exists. Host access and process environment access must also be protected.
- The current implementation serializes writes only within one Node.js process. Do not run multiple MUSHII instances against the same vault. Cross-process locking and multi-instance storage are not implemented.
- The whole vault is encrypted and atomically rewritten for each successful update. This is an initial single-user local store, not a high-throughput database backend.
- Key rotation, managed secret storage, backup/restore tooling and crash-recovery drills remain separate work.
- The store is not yet wired into the application lifecycle or pairing portal. No WhatsApp pairing, QR flow or live connection is enabled by this change.

## Validation

The test suite covers all Signal key types exposed by the pinned Baileys 7.0.2 API, byte serialization, credential updates, concurrent in-process writes, key deletion, file permissions, ciphertext privacy, wrong-key handling and corrupted-vault rejection.
