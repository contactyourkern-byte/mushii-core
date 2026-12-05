# MUSHII Session Portal — backend API

## Purpose and trust boundaries

The public GitHub Pages site is a static interface. It cannot securely generate a WhatsApp session by itself.

1. **GitHub Pages** serves public HTML, CSS and JavaScript only.
2. **Browser** may display a temporary pairing challenge after owner authorization. It must never store long-lived WhatsApp credentials.
3. **Private MUSHII backend** will own the WhatsApp socket, pairing lifecycle and auth storage.
4. **Private auth storage** must keep WhatsApp credentials and Signal keys together, outside Git and public hosting.

The intended GitHub Pages URL is:

\`https://contactyourkern-byte.github.io/mushii-core/\`

The Pages workflow deploys the static `session-portal/` directory when matching changes reach `main`. Its post-deployment smoke test checks the HTML, JavaScript, CSS and logo. The repository's Pages settings must still select GitHub Actions, and the live URL has not yet been verified from this workflow.

Its allowed browser Origin is:

\`https://contactyourkern-byte.github.io\`

The Origin value has no repository path or trailing slash.

## Current implementation status

The API scaffold is in \`src/session-portal/\` and is intentionally separate from the WhatsApp connection.

| Endpoint | Current behavior |
| --- | --- |
| \`GET /api/v1/health\` | Public health response; explicitly reports pairing disabled |
| \`POST /api/v1/pairing-attempts\` | Requires owner auth, validates JSON and phone format, then returns \`503 PAIRING_NOT_READY\` |
| \`GET /api/v1/pairing-attempts/{attemptId}\` | Requires owner auth; returns not found because no pairing lifecycle exists yet |
| \`DELETE /api/v1/pairing-attempts/{attemptId}\` | Requires owner auth; returns not found because no pairing lifecycle exists yet |

**No WhatsApp socket is started, no pairing code is generated, and no session is written to disk by this scaffold.** This is deliberate until the WhatsApp adapter and auth-storage lifecycle are implemented and tested.

## Running locally

The API requires a private owner token and the exact portal Origin.

- \`MUSHII_API_HOST\` defaults to \`127.0.0.1\`, so the service is not exposed to the network by default.
- \`MUSHII_API_PORT\` defaults to \`8787\`.
- \`MUSHII_PORTAL_ORIGIN\` must be the exact HTTPS Origin shown above (localhost HTTP is allowed for local development).
- \`MUSHII_OWNER_TOKEN\` must be a unique secret containing at least 32 characters.

Run the API with \`npm run portal\` after configuring the private \`.env\` file. Do not put the owner token in GitHub, frontend source, a URL, screenshots or chat messages.

The static website and this local API are not automatically connected. A browser on another device cannot reach a Termux localhost server. A secure public API deployment or private network tunnel must be designed before connecting the public page. Do not expose the Termux port directly to the internet.

## Security controls in the scaffold

- Exact-Origin CORS allowlist; CORS is not treated as authentication.
- Bearer owner token checked with constant-time comparison after a length check.
- Owner token is read only by the private backend process.
- Global in-memory request limit and a tighter pairing-request limit.
- Small JSON body limit and strict content type.
- HTTPS required for non-local portal Origins.
- JSON responses use \`Cache-Control: no-store\` and \`Pragma: no-cache\`.
- Security response headers are set; request bodies, phone numbers and secrets are not logged.
- The backend binds to loopback by default.

The current rate limiter is process-local, not a distributed abuse-control system. This scaffold is not yet approved for public production exposure.

## Authentication handling for the future frontend

The first version is single-owner. The backend uses \`MUSHII_OWNER_TOKEN\` from its private environment. When the frontend authentication UI is added, the user-entered token must stay in JavaScript memory only and be sent in the Authorization header over HTTPS. Do not persist it in localStorage, sessionStorage, URLs, cookies without a reviewed design, analytics or page source. Reloading the page should require owner authentication again.

CORS must allow only the exact portal Origin, and every private endpoint must authenticate independently.

## Pairing lifecycle requirements

Before enabling \`POST /api/v1/pairing-attempts\`, implement and test:

- One active pairing attempt at a time for the initial single-owner release.
- Strong phone validation and normalized international number format.
- Attempt IDs generated with cryptographically secure randomness.
- Short pairing-code lifetime and server-side expiry.
- Owner authentication, rate limits and cooldowns.
- Only temporary pairing material may be returned to the browser.
- Pairing status and cancellation must operate on server-owned state.
- Full auth state and Signal keys must be written atomically to a private auth directory.
- Disconnect/revoke must invalidate the session and securely close the socket.
- No auth files, serialized session exports or Signal keys may be returned to the browser.

Never serialize auth files into a public \`SESSION_ID\` string.

## Implementation sequence

1. [x] Build the public static GitHub Pages frontend and deployment workflow.
2. [ ] Configure GitHub Pages to use GitHub Actions and pass the live deployment smoke test.
3. [x] Add a private API scaffold with owner authentication and security tests.
4. [ ] Run the API tests on Termux.
5. [ ] Decide and secure the backend hosting/network path.
6. [ ] Implement the WhatsApp adapter and pairing lifecycle.
7. [ ] Add browser owner-auth UI and connect it to the private API.
8. [ ] Test pairing, persistence, restore, revoke and failure handling.
9. [ ] Pair the owner's WhatsApp only after explicit operator action.

Keep the public portal safe and informative while the backend is offline or pairing is disabled.
