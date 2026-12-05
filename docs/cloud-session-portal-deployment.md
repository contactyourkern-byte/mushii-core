# Cloud-hosted MUSHII Session Portal

## Architecture

Pairing is initiated in the browser at:

`https://contactyourkern-byte.github.io/mushii-core/`

GitHub Pages serves only the static frontend. It does not run the WhatsApp socket and never receives the long-lived WhatsApp auth vault.

A separate private Node.js service runs `src/session-portal/index.js` in a cloud container. That service:

- authenticates the owner with a private Bearer token;
- creates the temporary Baileys pairing code after an owner-authorized browser request;
- keeps the WhatsApp socket alive after the code is issued;
- encrypts credentials and Signal keys with AES-256-GCM;
- writes the encrypted vault to a persistent private volume mounted at `/data/auth`;
- exposes only temporary pairing material and non-secret connection status to the authenticated portal.

**No pairing command is run in Termux.** The local Termux pairing CLI is not part of this deployment flow.

## Required cloud host

Choose a container host that supports all of the following:

1. A continuously running Node.js 24 container with outbound WebSocket/HTTPS access.
2. A persistent disk or volume mounted at `/data`.
3. A stable public HTTPS origin for the API.
4. Private environment variables/secrets.
5. A single running instance for this initial version. Pairing attempt state and rate limits are currently process-local, so horizontal scaling is not supported.

GitHub Pages cannot host this backend. A static website host without a persistent server process and volume is not sufficient.

## Required environment variables

Configure these in the cloud host's private environment/secret settings. Do not put real values in GitHub, the website, source files or chat.

| Variable | Required value |
| --- | --- |
| `MUSHII_API_HOST` | `0.0.0.0` |
| `PORT` | The port supplied by the platform; use `8787` when fixed ports are required |
| `MUSHII_PORTAL_ORIGIN` | `https://contactyourkern-byte.github.io` |
| `MUSHII_OWNER_TOKEN` | A unique random secret of at least 32 characters; use a base64url value |
| `MUSHII_AUTH_ENCRYPTION_KEY` | A canonical base64-encoded random 32-byte key |
| `WHATSAPP_AUTH_DIR` | `/data/auth` |

Generate the two secrets inside the host's secret generator, or on a trusted administrative machine using Node.js:

```sh
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64"))'
```

Use the first output for `MUSHII_OWNER_TOKEN` and the second for `MUSHII_AUTH_ENCRYPTION_KEY`. Store a secure offline backup of the encryption key. If that key is lost or changed, the existing encrypted WhatsApp vault cannot be decrypted.

Attach a persistent volume at `/data`. Do not use an ephemeral container filesystem for `/data/auth`. Keep a single backend instance until a distributed attempt lock and shared session ownership are designed.

## Container deployment

The repository includes a Dockerfile and `docker-compose.yml`. On a trusted cloud VM with Docker and a TLS reverse proxy:

1. Clone the repository on the cloud host.
2. Configure the required private environment variables in the host's secret manager or private `.env` file.
3. Start the service with `docker compose up -d --build`.
4. Route a public HTTPS hostname to the container's port `8787`.
5. Mount the persistent volume used by Docker Compose and restrict access to the host.
6. Check `https://YOUR_API_HOST/api/v1/health`. It should report `pairing.enabled: true` and `pairing.status: "ready"`.

The API must be reachable over HTTPS from the GitHub Pages origin. Do not expose the backend over plain HTTP to the public internet.

## Connect GitHub Pages to the backend

After the cloud service has a working public HTTPS URL, set the public value in `session-portal/config.js`:

```js
window.MUSHII_PORTAL_CONFIG = Object.freeze({
  apiBaseUrl: "https://YOUR_API_HOST"
});
```

This URL is public configuration, not a secret. Commit the URL only after the API is deployed with HTTPS and its exact CORS origin is configured. The Pages workflow will then publish the updated portal frontend.

## Browser pairing flow

1. Open the GitHub Pages Session Portal.
2. Enter the private owner token. The page keeps it in JavaScript memory only; locking or reloading clears it.
3. Enter the WhatsApp number in international digits-only format.
4. The portal sends the owner-authorized request to the private cloud API.
5. The API displays the temporary pairing code in the browser.
6. On the phone, open WhatsApp → Linked devices → Link a device → Link with phone number instead, then enter the displayed code.
7. The portal polls the private API until it reports that the socket is connected. The code is removed from the page after successful linking.
8. On later backend restarts, the service loads the encrypted vault and reconnects the registered account.

## Security and operational boundaries

- The owner token is not placed in URL parameters, localStorage, sessionStorage, cookies or GitHub Pages source.
- The pairing code is returned only to an authenticated request over HTTPS and is not written to logs.
- The phone number is not included in API responses or application logs.
- WhatsApp credentials and Signal keys never leave the backend's encrypted vault.
- The encryption key and owner token must never be committed or included in issue comments.
- The public health endpoint reveals only whether the service is ready and a non-secret session state.
- The first release supports one owner and one WhatsApp session. It is not a multi-user session hosting platform.
- Session revocation, export and multi-device management are not enabled by this initial portal pairing implementation.
- Back up the encryption key separately from the encrypted auth volume. Protect both.
- The Session Portal does not send a welcome message yet. That is a separate post-connection feature and must be added only after connection and owner identity are verified.
