# Private personal notes

MUSHII CORE's personal notes feature follows the verified `.addnote` workflow in the owner's MUSHII BOT and SILVA MD BOT repositories. It keeps personal notes private while excluding the legacy group/admin note features and cross-user note overview.

## Commands

| Command | Alias | Purpose |
| --- | --- | --- |
| `.addnote <title> | <content>` | `.savenote` | Save a new personal note |
| `.getnote <title>` | — | Read one saved note |
| `.notes` | `.getnotes` | List your saved note titles |
| `.updatenote <title> | <new content>` | `.editnote` | Update an existing note |
| `.delnote <title>` | `.deletenote` | Delete one note |
| `.delallnotes confirm` | — | Delete all of your notes after confirmation |

Example:

```text
.addnote shopping list | Milk, bread, eggs
.notes
.getnote shopping list
.updatenote shopping list | Milk, bread, eggs, coffee
.delnote shopping list
.delallnotes confirm
```

Titles are normalized to lowercase with spaces replaced by underscores, following the legacy MUSHII/SILVA convention. Titles are limited to 40 normalized characters. Note content is limited to 10,000 characters, and each sender can store up to 100 notes. New notes reject duplicate titles; use `.updatenote` to change an existing note.

## Private storage

Notes are stored under the Git-ignored `data/private/notes/` directory, one JSON file per owner. The filename is the SHA-256 hash of the direct sender JID; the raw JID is not used as a filename or stored in the JSON content. The directory is created with mode `0700` and files with mode `0600`. Writes use a temporary file followed by an atomic rename.

Corrupt or unsupported note storage fails closed; it is never silently replaced with an empty notes collection. The store exposes only per-owner methods and the feature does not provide a global user-note listing.

File permissions reduce access by other local users, but the JSON data is **not encrypted**. Protect the device account and local storage. Do not upload private note files to GitHub or bug reports.

## Product boundary

The feature rejects group, Status, broadcast and newsletter destinations. Group notes, admin notes, `.allnotes`, note sharing, cloud sync and cross-user management are intentionally excluded.

The store and command factory are independent of Baileys and WhatsApp transport. They are covered by unit tests, but are not yet wired to the live private-chat message path. The commands are therefore not yet active on a connected WhatsApp account.