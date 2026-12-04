# MUSHII Session Portal

This directory contains the public static frontend for MUSHII's pairing portal.

## Current state

This is a UI preview only. It does not create pairing codes, start WhatsApp connections, receive sessions, or store account credentials. The form deliberately does not send the phone number anywhere.

## Security model

- GitHub Pages serves only static files. It is not the pairing backend.
- Pairing will be started by a private, owner-authenticated MUSHII backend.
- The backend stores the complete WhatsApp auth state (credentials and Signal keys) on its private storage.
- The frontend may display a short-lived QR or pairing code after owner authentication, but never receives or exports long-lived auth keys.
- Do not add browser localStorage/sessionStorage persistence for session secrets.
- Do not add any session secret, API key, phone number, QR payload or auth file to this repository.

See [the API contract](../docs/session-portal-api.md) before implementing a backend.
