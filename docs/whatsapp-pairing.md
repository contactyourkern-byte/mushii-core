# Owner-controlled WhatsApp pairing on the local device

## Scope

The `whatsapp:pair` command starts a local Baileys 7.0.2 transport using the encrypted auth vault. On the first run it creates auth credentials only after the owner invokes the command, requests a temporary pairing code, and waits for WhatsApp to confirm the linked device. When a registered auth vault already exists, the same command reconnects instead of requesting a second pairing.

The pairing code is printed only to the local terminal. It is never returned by the public Session Portal, stored in browser storage, sent to a chat, or included in application logs.

This is currently a **transport-only connection**. Private command replies, Status viewing/reactions, call handling, AI and Life OS feature composition are still separate stages.

## Prepare the private environment

The host must have a dedicated 32-byte AES-256 auth encryption key. Generate it locally:

```sh
openssl rand -base64 32
```

Keep the resulting value private in the local `.env` file, with restrictive permissions:

```dotenv
MUSHII_AUTH_ENCRYPTION_KEY=YOUR_PRIVATE_BASE64_KEY
WHATSAPP_AUTH_DIR=./data/auth
MUSHII_OWNER_NUMBER=
```

Replace the placeholder locally. The owner number may be left empty to enter it interactively when pairing. If configured, it must contain the country code and digits only, without `+`, spaces or punctuation.

Protect `.env`:

```sh
chmod 600 .env
```

Never commit the key, send it in chat, or share the pairing code. Do not take screenshots that reveal either value.

## Start or reconnect

Run:

```sh
npm run whatsapp:pair
```

On first pairing, enter the owner's WhatsApp number when prompted. When the temporary code appears, open WhatsApp on the phone:

1. Open **Linked devices**.
2. Choose **Link a device**.
3. Choose **Link with phone number instead**.
4. Enter the code displayed in the local Termux terminal.

Keep the Termux process running. The command waits for the connection to open and then keeps the socket alive. A later run detects the registered encrypted session and reconnects without asking for a new code.

Press `Ctrl+C` to close the socket cleanly. This does not call WhatsApp logout and does not delete the encrypted session. A normal device unlink/revocation must be handled as a separate explicit session-reset operation; do not delete the auth directory as a troubleshooting shortcut.

## Safety behavior

- The default application remains `WHATSAPP_ENABLED=false`; the pairing command is a separate, explicit local action.
- A missing/invalid key, corrupt vault or wrong key fails closed.
- Existing registered credentials cannot be overwritten by the pairing flow.
- An existing unregistered auth state is reused rather than replaced.
- Pairing is only accepted for a direct phone number in digits-only international format.
- The pairing code is requested through the pinned Baileys 7.0.2 socket API immediately after the socket is created; the phone number is validated before the socket is opened.
- The socket persists credential updates and Signal keys through the encrypted auth store.
- A pairing code or connection failure is reported without printing raw auth data.
- There is no automatic reconnect loop yet. If the socket closes, inspect the safe terminal error and restart the command after correcting the cause.
- The public Session Portal is not involved. Do not expose the local Termux port or pairing code to the internet.

## What success means

A successful local connection is confirmed only when the terminal prints:

`🌱 MUSHII: WhatsApp connection established. Encrypted auth state saved locally.`

This proves the Baileys socket reached its open state and that credential/key persistence is wired to the encrypted store. It does not mean the private command runtime, auto-view Status, call blocking or other automations are already active.

After a successful connection, verify the saved vault remains private and restart the command once to check session restoration. Only after those device checks pass should the next feature be enabled.
