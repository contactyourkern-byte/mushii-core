# WhatsApp transport decision

## Initial candidate: WhiskeySockets Baileys 7.0.2

Package: `@whiskeysockets/baileys`  
Pinned version: `7.0.2`  
License: MIT  
Upstream: https://github.com/WhiskeySockets/Baileys  
Installation guide: https://github.com/WhiskeySockets/docs/blob/main/installation.mdx  
Release: https://github.com/WhiskeySockets/Baileys/releases/tag/v7.0.2

Decision date: 2026-12-04.

## Why this version

- Upstream marks 7.0.2 as a security release and asks users to upgrade.
- It fixes multiple security advisories, including high-severity issues around certificate validation, retry receipts and malformed media/stanzas.
- The upstream installation guide requires Node.js 20 or newer; MUSHII's baseline is Node.js 22 or newer.
- The version is pinned exactly. Do not use a floating range for the initial integration.
- Version 7 includes breaking changes. Keep all library-specific calls behind `src/adapters/whatsapp`.

## What this does not mean

- It does not mean the WhatsApp integration has been tested on this Android/Termux device yet.
- It does not mean MUSHII is connected to an account.
- It does not make MUSHII an official WhatsApp product.
- It does not guarantee that every Status operation is available or reliable.

## Safety and platform use

The upstream project warns against spam, stalkerware, bulk and automated messaging use, and asks users to comply with WhatsApp's terms. MUSHII will be private-chat-first, permission-aware, rate-limited and designed to avoid unsolicited bulk messaging.

## Next validation steps

1. Install the exact pinned package on the target Termux environment.
2. Verify package import and runtime compatibility without logging in.
3. Inspect the v7 auth and event APIs.
4. Implement a minimal adapter and mock-based tests.
5. Only then begin QR/pairing and private-message send/receive testing with the operator's explicit action.
