# WhatsApp pairing through MUSHII Session Portal

## Pairing location

WhatsApp pairing is performed from the public owner portal in a browser:

`https://contactyourkern-byte.github.io/mushii-core/`

**Do not run WhatsApp pairing from Termux.** The local `whatsapp:pair` CLI has been removed from the project scripts. The cloud API owns the Baileys socket and the encrypted auth vault.

## Required infrastructure

GitHub Pages serves only the static frontend. The private cloud API must run as a continuously available Node.js 24 service with a persistent volume mounted at `/data`. It requires:

- `MUSHII_AUTH_ENCRYPTION_KEY`: canonical base64 representation of a random 32-byte AES-256 key.
- `MUSHII_OWNER_TOKEN`: private owner Bearer token, at least 32 characters.
- `MUSHII_PORTAL_ORIGIN=https://contactyourkern-byte.github.io`.
- `WHATSAPP_AUTH_DIR=/data/auth`.
- A stable HTTPS API hostname and one active backend instance.

Follow [Cloud Session Portal deployment](cloud-session-portal-deployment.md) before enabling the browser pairing UI.

## Browser pairing

1. Open the GitHub Pages portal.
2. Enter the private owner token. It remains in browser memory only and is cleared when the portal is locked or reloaded.
3. Enter the WhatsApp number with country code, digits only.
4. The private API requests a temporary pairing code and returns it to the authenticated browser over HTTPS.
5. On the phone, open WhatsApp → Linked devices → Link a device → Link with phone number instead, and enter the code displayed by the portal.
6. Keep the page open until it reports that the WhatsApp connection is established.

The temporary code is not written to GitHub or application logs. The browser never receives the long-lived auth credentials or Signal keys.

## Session persistence

The backend stores the complete Baileys auth state inside the AES-256-GCM encrypted vault on its private persistent volume. A backend restart loads that vault and reconnects the registered session. Back up the encryption key separately and securely; without it the vault cannot be decrypted.

The portal currently supports one owner and one WhatsApp session. Session export, remote logout/revocation and multiple accounts are not enabled by this release.

## Current feature boundary

Successful pairing confirms only that the WhatsApp transport is connected and the encrypted auth state is persisted. It does not automatically enable private command replies, Status viewing, call blocking, AI, Life OS or a welcome message. Those will be enabled incrementally after live cloud connection and restore tests.
