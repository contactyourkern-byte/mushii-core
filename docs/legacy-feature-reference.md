# Legacy feature reference inventory

This document records product behavior and command ideas found in the owner's existing MUSHII BOT and SILVA MD BOT repositories. It is a reference map, not an instruction to copy legacy code or port every command.

## Source repositories inspected

- [MUSHII BOT](https://github.com/contactyourkern-byte/mushii-bot) — current default branch `main`.
- [SILVA MD BOT](https://github.com/contactyourkern-byte/silva-md-bot) — current default branch `main`.

At the time of inspection, MUSHII BOT contains 230 JavaScript plugin files and SILVA MD BOT contains 229. Their plugin filename sets have 229 files in common; `plugins/away.js` is present in MUSHII BOT and absent in SILVA MD BOT. This shows that the two projects share a broad command/plugin foundation, while MUSHII contains at least one distinct private-away feature.

Their current READMEs and source files are not identical product specifications. Confirm behavior from implementation and tests before treating a listed feature as complete.

## Feature families present in the references

### 1. Command discovery and help

MUSHII BOT exposes `.menu`, `.help` and `.commands`, with a compact entertainment menu and examples. Its command handler supports aliases, command-specific help and command suggestions for mistyped names.

SILVA MD BOT has a larger categorized menu. Its current menu source defines categories for Downloaders; Music & Audio; AI & Intelligence; Search & Info; Media & Stickers; Group Management; Welcome & Events; Protection; Fun & Entertainment; Text & Dev Tools; Leveling & Analytics; Channels; Games; Finance & Crypto; Education; Productivity; Health & Fitness; Lend & Sub-bot; Stalk & Lookup; Bot Info; Owner & Sudo; Advanced Utilities; Universal Downloader; Silva Agent; Developers; and Warning Management. It supports numbered category pages such as `.menu 3`, plus `.help <command>` and `<command> help`.

MUSHII CORE should provide a clean menu, category navigation, aliases, accurate usage examples and useful unknown-command suggestions. Only categories that exist in MUSHII CORE should appear in its menu.

### 2. Private-chat assistant and owner controls

MUSHII BOT has a private away/auto-reply feature exposed by `.away on` and `.away off`, plus owner AFK/back controls. Its `lib/auto-reply.js` contains a legacy cooldown policy. That old timing and quota must not be copied blindly; implement the product's currently approved per-contact cooldown and private-chat rules instead.

SILVA MD BOT includes an AI-agent command family (`.silva`, `.assistant`, `.ask`, `.autopilot`, `.agent2`, `.copilot`) with chat memory and a local tool router. The agent's explicit local actions consult plugin permissions before invoking commands.

For MUSHII CORE, AI must remain a private-chat feature with owner controls, opt-out/mute support, safe context handling and clear usage limits. Do not let an AI agent bypass command permissions.

### 3. Status features

Both references include runtime commands for automatic Status viewing and reactions, including `.autoview`, `.autolike`, `.autoreact`, `.autostatus` and `.statusconfig`. MUSHII BOT also has a separate Status manager with status saving and optional reply behavior. SILVA MD BOT groups Status-related controls and saver commands in its menu.

MUSHII CORE should model view, reaction and save as separate user-controlled capabilities. Keep them disabled until explicitly configured, provide status commands to inspect and change settings, avoid duplicate processing, and validate all protocol behavior against the pinned Baileys 7 API before connecting an account. Do not assume old gifted-baileys calls are compatible with Baileys 7.

### 4. Media and downloads

The references include YouTube play/audio/video, a universal public-media downloader, social-media adapters, sticker tools, format converters, OCR, transcription, text-to-speech and upload helpers. The MUSHII README currently documents `.play`, `.ytmp3`, `.ytmp4` and `.download`. The shared universal-downloader plugin calls an external downloader service, so that service is a separate dependency to assess rather than an owned MUSHII capability.

MUSHII CORE should add media features incrementally with public/authorized-source restrictions, download size/time limits, file-type validation, temporary-file cleanup and provider failure handling. Do not promise support for a site merely because a legacy plugin filename exists.

### 5. Personal productivity and Life OS candidates

The references include reminders (`.remind`, `.rremind`, `.myreminders`, `.stopremind`), notes, bookmarks, schedules, countdowns, gratitude journaling, flashcards and health/fitness helpers. Some legacy implementations are group-centric or keep state in simple local files; inspect and redesign them before use.

For MUSHII CORE, prioritize genuinely personal private-chat workflows: reminders, agenda, tasks, routines, notes, bookmarks and Life OS status. Persist data with explicit ownership, timezone handling, recurrence rules and safe backup/restore. A group expense tracker is not automatically suitable for a private-first product.

### 6. Utilities, games and information

The references include calculator, translation, weather, Wikipedia/search, QR, text formatting, encoding, time, currency, games, quizzes, jokes, riddles, trivia and educational helpers. These are candidates for an incremental utility catalog, not a requirement to recreate every plugin.

## Explicit exclusions for MUSHII CORE

The project remains private-chat-first and is not designed around group automation. Do not add group management, group moderation, group welcome, bulk tagging, group analytics or group-only billing/expense flows.

Do not reproduce privacy-invasive or unsafe legacy behaviors, including View Once bypass/reveal, bulk unsolicited messaging, arbitrary shell/code execution, credential/session exposure, or unrestricted scraping of private people data. Owner-only operations require explicit permission checks and safe allow-lists.

Do not add auto-joining, broadcast-to-all, mass DM or newsletter/channel automation as default product features.

## Implementation rules

1. Use the legacy repositories to identify the user's expected command names, aliases, examples and useful workflows.
2. Rebuild behavior inside MUSHII CORE's modular interfaces. Do not copy the old monolithic handler, plugin loader or Baileys-specific transport code into core.
3. Recheck privacy, permissions, persistence, dependencies and external providers for every feature.
4. Add tests for both the expected workflow and its disabled/unauthorized/error cases.
5. Keep the menu and documentation synchronized with features that are implemented, not merely planned.
6. Use the current repository security rules and the user's latest product decisions whenever they differ from legacy defaults.
