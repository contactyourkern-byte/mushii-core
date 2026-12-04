# MUSHII Session Portal — backend contract

## Purpose

The public GitHub Pages site is a static owner interface. It must not hold WhatsApp authentication state and cannot create sessions by itself. The private backend is the only component allowed to communicate with the WhatsApp library or read/write auth storage.

## Trust boundaries

1. GitHub Pages: public HTML, CSS and JavaScript only.
2. Browser: displays a temporary pairing challenge after owner authorization; no long-lived auth material.
3. Private MUSHII backend: owns the WhatsApp socket, pairing lifecycle and private auth storage.
4. Auth storage: local ignored directory for the initial Termux deployment; later evaluate encrypted persistent storage.

## Proposed API

All endpoints are HTTPS when remotely exposed, require owner authentication, validate Origin and use rate limits. Backend responses containing pairing material must use `Cache-Control: no-store` and `Pragma: no-cache`. Do not put credentials in URLs or logs.

### Health

`GET /api/v1/health`

Returns only service health and whether pairing is enabled. It must not reveal account identifiers or secret material.

### Create pairing attempt

`POST /api/v1/pairing-attempts`

Request: `{ "phoneNumber": "2507XXXXXXXX" }`

Requirements:
- Authenticate the owner before accepting the request.
- Validate an international phone number.
- Permit one active pairing attempt at a time for the initial single-owner release.
- Apply rate limiting and an abuse-resistant cooldown.
- Create a unique attempt ID and an expiry controlled by the backend.
- Return only the short-lived pairing code or QR challenge plus the attempt ID and expiry.
- Never return the long-lived WhatsApp credentials or Signal keys.

### Check pairing status

`GET /api/v1/pairing-attempts/{attemptId}`

Returns a small state such as `pending`, `linked`, `expired`, `cancelled` or `failed`. Do not return auth material.

### Cancel pairing attempt

`DELETE /api/v1/pairing-attempts/{attemptId}`

Invalidates the pending attempt and closes any temporary pairing state.

## Authentication plan

The first implementation is single-owner. Use a high-entropy owner secret configured only in the private backend environment. The browser must never persist it in localStorage, sessionStorage, URL parameters or source code. Prefer a short-lived backend session with HttpOnly, Secure, SameSite cookies after the authentication design is reviewed.

CORS is not authentication. Only an exact expected website origin may be allowed, and every state-changing API request must independently authenticate the owner.

## Storage rules

- Save the full auth state and Signal keys together in the private backend's auth directory.
- Keep that directory out of Git and backups that are not encrypted.
- Never serialize auth files into a public "SESSION_ID" string.
- Never write auth state to GitHub, GitHub Pages, browser storage, analytics or logs.
- Provide an owner-controlled disconnect/revoke action in a later phase.

## Implementation sequence

1. Complete the static portal and GitHub Pages deployment.
2. Build the private pairing backend inside MUSHII CORE.
3. Test backend pairing locally in Termux with mocked lifecycle tests.
4. Add owner authentication and request throttling.
5. Connect the frontend to the backend only after the security tests pass.
6. Pair the owner's WhatsApp only after explicit operator action.

The public portal should remain useful and safe even while the backend is offline.
