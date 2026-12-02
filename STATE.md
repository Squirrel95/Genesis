# Genesis state — 2026-12-02
- Base: rebuild/approved-genesis-nov20 (0.9.4 source). Installed GameVault 0.11 is newer and not represented by this repository.
- Feature branch: native GameVault reader (Kotlin/Compose). Existing source screens unchanged. Temporary second launcher entry in same app for isolated testing.
- Imports existing 0.11 APK database or JSON via Android document picker; does not install or execute it. Stores a private atomic copy, retains original records and source identifiers.
- Local inspection of 0.11: 1,432 records, 8 games, 147 guide records, unique record IDs. No new facts added.
- Native UI implements lazy list, background search, chronological action text, inline importance highlights, archive filtering and collapsed references.
- Not a replacement for 0.11: existing saved progress, newer ShiftTrack assets, other 0.11 changes and original signing identity have not been reconciled.
- Build and unit tests: awaiting GitHub CI result. No release approved.
