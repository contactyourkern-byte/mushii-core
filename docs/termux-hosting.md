# Termux hosting (initial deployment)

## Hosting model

The initial MUSHII host is the owner's Android phone running Node.js in Termux.

- GitHub stores the source code and GitHub Pages serves the public static Session Portal.
- Termux runs the private Session Portal API and owns the WhatsApp socket.
- The API binds to `127.0.0.1:8787` by default. It is not exposed to the public internet.
- The encrypted WhatsApp auth vault defaults to `~/.local/share/mushii/auth`.
- The pairing page must be opened in a browser on the same Android phone that runs Termux. It calls `http://127.0.0.1:8787`.
- Pairing remains browser-only. Do not request or paste a pairing code in the Termux shell.

A browser on a different phone or computer cannot reach this phone's loopback address. Remote browser pairing would require a separately reviewed HTTPS tunnel; do not bind the API to `0.0.0.0` or expose port 8787 publicly as a workaround.

## Requirements

- Termux installed from a supported source.
- Node.js 22.9.0 or newer (Node.js 24 is preferred for this repository).
- Git and npm.
- The same Android device for Termux and the browser-based Session Portal.
- A stable internet connection and access to power for long-running sessions.

## Private configuration

Copy `.env.example` to `.env` and set:

| Variable | Termux value |
| --- | --- |
| `MUSHII_API_HOST` | `127.0.0.1` |
| `PORT` | `8787` |
| `MUSHII_API_PORT` | `8787` |
| `MUSHII_PORTAL_ORIGIN` | `https://contactyourkern-byte.github.io` |
| `WHATSAPP_AUTH_DIR` | Leave blank to use `~/.local/share/mushii/auth`, or set a private absolute path |
| `MUSHII_OWNER_TOKEN` | Unique random base64url secret, at least 32 characters |
| `MUSHII_AUTH_ENCRYPTION_KEY` | Canonical base64 encoding of exactly 32 random bytes |

Never commit `.env`, the auth directory, the owner token, or the encryption key. Keep a secure offline backup of the encryption key; losing it makes the encrypted auth vault unreadable.

## Pairing flow

1. Start the Termux-hosted Session Portal API after configuring the private environment.
2. Open `https://contactyourkern-byte.github.io/mushii-core/` in the browser on the same Android phone.
3. Allow the browser's local/loopback network-access prompt for the portal if it appears.
4. Enter the private owner token and WhatsApp number on the web page.
5. Read the temporary code in the browser and enter it in WhatsApp's Linked devices flow.

The owner token stays in browser memory only. WhatsApp credentials and Signal keys remain encrypted in Termux private storage.

## Keeping Termux running

Android is not a dedicated server. For longer sessions:

- Keep the phone powered and connected to the internet.
- Exempt Termux from Android battery optimization/background restrictions where the device allows it.
- Use Termux's wake lock when appropriate; it helps prevent CPU sleep but increases battery consumption.
- Do not force-stop Termux, clear its app data, or uninstall it while the WhatsApp session is stored there.

This reduces interruptions but does not guarantee 100% uptime. A reboot, depleted battery, lost connectivity, Android process termination, or a WhatsApp disconnect can interrupt MUSHII.

## Current implementation boundary

The Session Portal API and encrypted pairing manager exist, but the WhatsApp adapter is not yet wired into the general MUSHII application runtime. Running the portal service alone can support the pairing/reconnection layer; it does **not** mean private-chat commands, media automation, Status automation, AI auto-reply, or Life OS are complete. These features must be integrated, tested on the owner's device, and supervised before production use.
