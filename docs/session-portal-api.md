# MUSHII Session Portal — backend API

## Purpose and trust boundaries

The Session Portal uses two separate hosting components:

1. **GitHub Pages** serves the public HTML, CSS and JavaScript at `https://contactyourkern-byte.github.io/mushii-core/`.
2. **Browser** collects the owner's private token and WhatsApp number. The token stays in JavaScript memory only. The browser may display a temporary pairing code, but never stores long-lived WhatsApp credentials.
3. **Private cloud MUSHII backend** owns the Baileys socket and the pairing lifecycle.
4. **Persistent private volume** stores the AES-256-GCM encrypted auth vault outside GitHub Pages and the public repository.

**WhatsApp pairing is done through the browser portal, not Termux.** The backend must be deployed separately because GitHub Pages cannot run a persistent Node.js socket process.

Allowed browser Origin:

`https://contactyourkern-byte.github.io`

The Origin has no repository path or trailing slash.

## API endpoints

| Endpoint | Authentication | Behavior |
| --- | --- | --- |
| `GET /api/v1/health` | Public | Reports backend readiness and non-secret session state |
| `GET /api/v1/session` | Owner Bearer token | Returns `unpaired`, `connecting`, `connected` or `disconnected` state |
| `POST /api/v1/pairing-attempts` | Owner Bearer token | Validates phone number and starts an owner-approved pairing request; returns temporary code |
| `GET /api/v1/pairing-attempts/{attemptId}` | Owner Bearer token | Returns attempt status and temporary code while the link is pending |
| `DELETE /api/v1/pairing-attempts/{attemptId}` | Owner Bearer token | Cancels a pending attempt and closes the socket without deleting the encrypted vault |

The pairing manager enforces one active attempt at a time. It reuses a previously initialized, unregistered auth vault rather than replacing it. A registered session is reconnected by the cloud backend at service startup and cannot be overwritten by another pairing attempt.

## Runtime configuration

The private cloud service requires:

- `MUSHII_OWNER_TOKEN`: unique private token with at least 32 characters.
- `MUSHII_AUTH_ENCRYPTION_KEY`: canonical base64-encoded 32-byte AES-256 key.
- `MUSHII_PORTAL_ORIGIN`: exact HTTPS origin shown above.
- `WHATSAPP_AUTH_DIR`: persistent volume path, recommended `/data/auth`.
- `PORT` or `MUSHII_API_PORT`: HTTP listener port supplied by the host.

The service binds to `0.0.0.0` inside its container. Public access must be HTTPS via the cloud host's TLS ingress or reverse proxy.

See [Cloud Session Portal deployment](cloud-session-portal-deployment.md) for the Docker image, volume and secret setup.

## Browser authentication

The frontend sends the owner token only in the `Authorization: Bearer` header over HTTPS. The token is not persisted in localStorage, sessionStorage, URLs, cookies or analytics. Locking or reloading the page clears it. Every private endpoint authenticates independently.

CORS allows only the exact portal Origin. CORS is not used as authentication.

## Auth-vault lifecycle

The backend uses `EncryptedWhatsAppAuthStore` with AES-256-GCM. Credentials and all supported Signal key categories are stored together and atomically updated on the private persistent volume. The browser receives neither the auth vault nor an exportable session string.

Back up the encryption key separately from the encrypted volume. Losing the key makes the vault unrecoverable. Do not change the key while an existing vault remains in use.

## Current limits

- One owner, one WhatsApp account and one backend instance.
- Pairing attempts and request rate limits are process-local.
- No multi-user session hosting, session export, remote revoke UI or distributed lock.
- The portal does not yet send a welcome message.
- Connecting WhatsApp does not automatically enable private commands, Status automation, call blocking, AI or Life OS.

Only report a connected session after the backend adapter receives the Baileys connection-open event and encrypted credential/key persistence is active.
