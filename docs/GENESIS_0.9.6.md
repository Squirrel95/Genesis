# Genesis 0.9.6 "ARK Library" (test build, versionCode 22)

Built on 0.9.5 Full Backup (`docs/FULL_BACKUP.md`). Same app id and signing key, so it installs as an update over v0.9.4 and 0.9.5.

## What's new
1. **Full ARK library is back.** The 0.9 rebuild showed only a small starter reference, even though the audited 0.8.7 ARK data was still in the APK. The ARK page now has:
   - **Maps:** 10 ASA map workspaces, each with its own notes. Ragnarok has its guides and references. Other maps say "no sourced records yet" rather than inventing facts.
   - **Reference:** all 96 source-backed Ragnarok entries in 4 packs (Overview 17, Exploration 24, Taming 27, Bosses/Tek/Resources 28), with search, a category filter and pages of 50. Each entry shows whether it comes from publisher or community documentation, and its source sits behind an optional "Source" section.
   - **Guides:** 7 offline guides read inside the app: Bison, Griffin, Wyverns, Nunatak, caves, resources and map orientation.
   - **My ARK notes:** starter facts plus your own ARK notes, using the same form as before.
   - Android Back goes up one level inside the library.
2. **Genesis 0.8 game notes recovered.** 0.8.x saved game and map notes under `genesis.gameNotes.v1`. 0.9 never read that key, so those notes were still on the phone but hidden. They now show on each game card and ARK map as "EARLIER NOTES FROM GENESIS 0.8", with a COPY button. That key is only read, never changed.
3. **Every game module has its own notes.** Before, Creature Notes, Taming, Mods and the other modules all shared one note box, so saving one overwrote the others. Each module now has its own note, and the old single note shows under the new GENERAL button, so nothing saved before is hidden.
4. **Automatic safety snapshots.** About once a week, a few seconds after Genesis opens, a full backup is kept on the phone (newest 2). Settings lists them with SAVE TO FILE and RESTORE. Home shows how long ago a backup file was last saved (LAST BACKUP FILE: NEVER, TODAY or N DAYS AGO). Snapshots are never included inside other backups.
5. **Dino tracker backup saves a real file.** Before, it only copied text to a box.

## Not changed
App id, signing key, artwork, the gunmetal/RGB design, and existing data formats. New controls use the existing `metal`, `pane` and `tag` styles, and need Taz's visual approval.

## Tests
- All 7 repo test files pass. On v0.9.4, only 4 of 7 passed. The three ARK tests were written for the 0.8.7 screen. They now check the same guarantees on the new library: 96 facts, 7 guides, 10 maps, scoping per map, preserved legacy notes, Back.
- New: `check-auto-backup-and-notes.js` (6), plus `check-full-backup.js` (13). Both also pass on the fake-indexeddb spec implementation.
- A jsdom run of the real index.html exercised the ARK library, per-module notes, copying a 0.8 note, an automatic snapshot, saving it to a file and the restore offer, with no page errors.
- Not tested on a phone yet.
