# Piece 85 — Channels proof report

Date: 2026-12-29
Code commit on `main`: `f5574559a53e03c2560e4d58db1369266b8d325f` (Piece 85: channels with own chats, memory, about text and quick switch).
Backup branch before edits: `backup-before-p85-channels` at `ad1f1e042f6b2dd014bc64e96214433dd1870556`.

## What channels do

A channel is a named place for one subject. Each channel has its own chats, memory file, and standing "about this channel" text. The channel name in the top bar opens the channel list; typing in the command palette also shows channel rows, recent channels first. Phone and desktop use the same rules: active channel is remembered, new channels start empty, and the UI says plainly what bots can see.

Visibility line shown in both apps:

> In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden.

Abliterated mode turns channels off: no channel memory is read or written, the channel list shows "Channels off", and the store is left untouched.

## Migration

Existing chats move into the default "Main" channel with their ids and history kept.

- Desktop: real old `memory.json` at schema 18 migrated to schema 19 in `desktop/test/piece85.test.js`; ids and history preserved and rows assigned to Main.
- Phone: SQLite schema 37 adds `channel_id` columns and creates Main (id 1), assigning old rows to Main. This upgrade path is covered by a source-assertion test in `Piece85Test.kt`; a real on-device upgrade from an older installed build was not run.

## Memory fence proof (same bot, two channels)

Both platforms prove the same bot (`Rook`, id 1) holds one fact in each channel and only recalls the active channel's fact:

- `Court case`: "Court fact: the hearing is on Tuesday at 9:30."
- `Finances`: "Finances fact: the savings account ends in 4411."
- `Main`: "Main fact: release notes live in CHANGELOG.md."

Real proof scripts and screenshots are in this folder:

- Desktop: `docs/proof-p85/desktop_proof.js` -> `desktop-result.json`, 8 screenshots in `docs/proof-p85/shots/` at 1280x800. Real Electron app; UI opened, switched, and read back through the real renderer and IPC. Layout problems: 0. Memory screens show only the active channel's fact; palette jumps to a channel; Abliterated sheet shows "Channels off" with 0 facts.
- Phone: `docs/proof-p85/run_phone_proof.py` -> `phone/phone-result.json`, 8 screenshots in `docs/proof-p85/phone/shots/` from the release APK on an Android API 35 emulator at 1072x2321 density 440 (about 389.8 x 844 dp). Real taps drove the UI; overflow checks empty and channel rows at least 58.5 dp high; no overlaps. Palette channel order was `Finances, Court case, Main` (recent first). Both Memory screens showed only their channel's fact.

Both proof runs seeded facts into the real store after the app created its schema. No live provider or model call was made.

## Automated tests

- Android: `gradle :app:testDebugUnitTest` -> BUILD SUCCESSFUL, 790 tests completed, 0 failed (local final log `/tmp/p85_android_full4.log`). `Piece85Test.kt` has 6 tests: rules/palette, same-bot two-channel fence, new channel empty/about, Abliterated off, phone schema-37 migration source guard, palette recents. An independent CI run of the full unit suite on the same commit also exited 0.
- Desktop: `cd desktop && npm test` -> 568 tests, 565 pass, 0 fail, 3 skipped. `desktop/test/piece85.test.js` has 4 tests: rules/palette, real old memory.json schema 18->19 migration preserving ids/history, real memory fence two channels, Abliterated.
- Fixed while testing: in-memory session mapping dropped `channelId`; MemoryActivity was not channel-scoped; command palette pinned Main above recents.

## Known gaps (real, not hidden)

- Sync still carries only the Main/global sync fields; channel-scoped sync is not implemented.
- Group chats, teams, approvals, Vault, files, run queue, triggers, and LRW remain global, not channel-isolated.
- Phone Abliterated channel-off UI was not screenshotted: the local release proof build had no built-in model key, so the Abliterated toggle was unavailable. Phone Abliterated rules/service are unit-tested; desktop Abliterated UI is proven by screenshot.
- Phone SQLite migration has the source-guard test only; real upgrade on a device from an older installed version was not run. Desktop JSON migration has a real test.
- No live provider/model calls were made; memory fence was proven with real stores and UI plus unit tests.

## Release builds

Phone `v1.81.0` (versionName `1.81.0`, versionCode `106`), workflow run `52580610890` success:
https://github.com/thatscorb98-create/rook/releases/tag/v1.81.0

- `pocket-agent.apk` — 6,219,001 bytes — sha256 `775022af8b8960b3c40fa1677b91e997fe9f2affd711a21ef442a7d1aef162e2`
- URL: https://github.com/thatscorb98-create/rook/releases/download/v1.81.0/pocket-agent.apk

Desktop `desktop-v0.65.0`, workflow run `52579231996` success:
https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.65.0

- `Rook-Setup-0.65.0.exe` — 88,292,702 bytes — sha256 `64acdf188ee5175d8c9f1e8978ba3636fe814a16fed699fe44b17c7000657577`
- `Rook-0.65.0-win.zip` — 122,240,776 bytes — sha256 `8e183bbcaa1b2f43734409225aa6f26eb4c89e6e45c5d01de90ece34bf469eda`
- URLs: https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.65.0/Rook-Setup-0.65.0.exe and https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.65.0/Rook-0.65.0-win.zip

Release note: the first Android CI attempt on `f557455` failed at `Run unit tests`; job log detail was not retrievable here. A rerun of the same commit succeeded, and an independent CI debug run of the full unit suite on the same commit passed (exit 0). No test or code was skipped or weakened. The temporary debug workflow and its output file were removed from `main`.

## What Corbin should do

1. Install `pocket-agent.apk` on the phone (version 1.81.0, build 106) and `Rook-Setup-0.65.0.exe` on Windows.
2. Open the channel name in the top bar, create a channel, and read the visibility line.
3. Add a fact in Memory for one channel, switch to another, and confirm the first fact does not appear. Use the command palette to jump back to a channel.
4. Try the same flow with Abliterated mode on (phone proof build lacked the model key; desktop proof shows the expected "Channels off" state).
5. If upgrading from an older phone build, confirm old chats appear under Main.
