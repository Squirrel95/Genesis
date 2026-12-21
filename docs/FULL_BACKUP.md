# Genesis Full Backup (engineering foundation)

**Status:** built and tested off-device. Not yet tested on a phone. Not released.

## Why
Before any migration (including the proposed native Kotlin/Compose/Room move), every piece of data on the phone needs a lossless copy that can be checked and put back. Two gaps existed in v0.9.4:

1. **EXPORT JSON BACKUP did not save a file on Android.** It used `<a download>` with a blob URL, which Android WebView ignores because `MainActivity` has no download handler. Only the text box was filled.
2. **The JSON backup was partial.** It held the main records and settings but not custom artwork (IndexedDB `squirrel-genesis-artwork`), dino photos (`genesis.dino.photo.*`) or the older `genesis.v2.*` / `genesis.v3.*` data.

## What changed
- `assets/genesis-full-backup.js`: creates, checks and restores a full backup.
  - Every localStorage key, value kept as the exact original string.
  - Every IndexedDB database, store, index and record. Images are stored byte-for-byte as base64 with their type (and file name where the browser keeps it).
  - SHA-256 of the data section, checked before any restore.
- `assets/genesis-full-backup-ui.js`: Settings > Local data and backup gets **FULL BACKUP (EVERYTHING)**, **RESTORE FULL BACKUP** and **UNDO LAST RESTORE** (shown only after a restore).
- `MainActivity.java`: a `GenesisNative` bridge that opens Android's own save dialog (`ACTION_CREATE_DOCUMENT`, no storage permission needed) and writes the file off the UI thread. The existing **EXPORT JSON BACKUP** button now uses it too.
- No change to app id, signing, version, artwork or existing data formats.

## Restore rules
- The file must pass its format and checksum check, or nothing is written.
- A safety copy of the current phone data is saved first (IndexedDB `genesis-restore-safety`, never included in backups). **UNDO LAST RESTORE** puts it back.
- Restore adds and overwrites. It never deletes keys, stores or records that are not in the backup.
- If phone storage fills up part way, localStorage is rolled back.

## File format (version 1)
```json
{ "format": "Squirrel Studios Genesis full backup", "version": 1,
  "createdAt": "ISO time", "source": { "app": "Genesis", "appVersion": "0.9.4-command-core" },
  "counts": { "localStorageKeys": 0, "databases": 0, "stores": 0, "records": 0, "blobs": 0, "blobBytes": 0 },
  "sha256": "hex of JSON.stringify(payload)",
  "payload": { "localStorage": { "key": "exact string" },
               "indexedDB": [ { "name": "", "version": 1, "stores": [ { "name": "", "keyPath": null, "autoIncrement": false,
                 "indexes": [], "records": [ { "key": "<encoded>", "value": "<encoded>" } ] } ] } ] } }
```
Encoded values are plain JSON, with tagged objects (`{"$t":"blob",...}`, `date`, `ab`, `ta`, `map`, `set`, ...) for types JSON cannot hold. This file is also the planned input for a native Room import.

## Tests
`node tests/check-full-backup.js` (13 checks, also run in CI by `.github/workflows/full-backup-ci.yml`): SHA-256 against Node's, every value type, backup-only-reads, byte-for-byte round trip of keys and images, the app can still open the restored artwork database, no deletes, undo returns the exact prior state, refused files write nothing, storage-full rollback, schema upgrade, and no database created on a fresh install.

The same 13 checks also pass against the `fake-indexeddb` spec implementation (`GENESIS_REAL_IDB=1`, not a project dependency). A jsdom run of the real `index.html` confirmed the buttons render, a backup saves through the bridge, and a restore runs from the screen.

## Not tested yet
- On a real phone: the Android save dialog, very large backups (many images), and restoring onto a fresh install.
- Real SDK compile happens in CI; locally `MainActivity` was type-checked against API stubs only.

## Phone test (debug APK from CI)
1. Install the debug APK on a test phone or alongside nothing important (debug and release are signed differently, so it cannot update the installed release).
2. Add a project, a note, an artwork image and a dino photo.
3. Settings > FULL BACKUP (EVERYTHING) > save to Downloads or Drive. Check the status line counts.
4. Clear app data, open Genesis, Settings > RESTORE FULL BACKUP > pick the file > CONFIRM RESTORE.
5. Check everything came back, including the images. Then try UNDO LAST RESTORE.
