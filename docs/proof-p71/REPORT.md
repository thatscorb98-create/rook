# Piece 71 - Bot marketplace and shared teams (phone 1.66.0 / desktop 0.50.0)

Backup branch before any Piece 71 change: `backup-before-p71-marketplace` (local and remote `refs/heads/backup-before-p71-marketplace`) at `deb27ae8b7df1fc80c726a896b3999b34086e526`, which is the Piece 70 release state on `main`.

## What was built

- **Share a bot:** every bot page has `Share bot`. It writes one portable `.rookpack` file with the bot's name, purpose, colour, prompt, skills, allowed tools, model choice and routine list. Secrets, memory, chat history, files and Vault entries are never included: the pack has only those eight bot keys. If a key, token or password-shaped string is in the prompt, a skill name/when-to-use/steps or the team handoff, the pack is refused before any save dialog opens, the field is named (for example `skill "Leaky notes" steps` or `prompt`), and no file is written.
- **Import with a preview card:** `Import pack` opens a `.rookpack`, old `.rookbot` or `.json` file and shows a preview card with the bot name (or team name and handoff), purpose, tools it will get and skills (plus routines when present), with `Add` and `Cancel`. Nothing is saved or run until `Add`. A name clash gets `Rook 2`, then `Rook 3`; the preview shows the name that will be added. `Cancel` adds nothing. Old `.rookbot` packs and packs with missing fields import with safe defaults (no skills, no routines, no model, blank prompt, all tools allowed unless old `denyTools` is present).
- **Built-in gallery:** eight real ready bots ship with Rook: Researcher, Writer, Money tracker, Lead finder, Meeting notes, Code helper, Errand runner, Trip planner. Each card shows its purpose line, real tool names (all from the app's tool list) and its skills; `Add` creates the bot with those tools and skills in one tap. No reviews, ratings or fake counts exist in the gallery.
- **Share a team:** pick 2 to 6 bots, enter the team name and how they hand off work, then save one `.rookpack` team file. The import preview is one card showing the team name, handoff line and every bot with its purpose, tools, skills and routines; `Add` creates all bots, skills and routines at once.
- **Marketplace row:** desktop Bots hub and Settings area and the phone Bots screen and Settings screen have a `Marketplace` entry. It shows the gallery, `Shared by me` (real saved pack records with file name and date) and `Added by me` (real added/imported bots and teams with source and date), plus team share and import.
- **Abliterated mode:** Marketplace is off. The phone Settings card is disabled and says so, the phone Marketplace screen and desktop Marketplace show only `Marketplace: off` with `Abliterated mode never saves or imports packs. Nothing is read or written.`, and no pack is read, saved or imported. Desktop memory reads return no bots in Abliterated and the proof confirmed bot count and pack files were unchanged.
- **Same pack format on phone and desktop:** `rook-pack` version 1, kind `bot` or `team`, implemented in `desktop/src/lib/marketplace.js` and `app/.../Marketplace.kt`. `allowedTools` is the portable representation; on import it maps back to the existing per-bot deny list. Packs never contain `denyVault`, `denyApps`, facts, messages, library items or Vault entries. Desktop stores imported routine definitions in `memory.json` (`routines` array, old files default to `[]`) and exports them again; the phone adds them to its existing routines table (`Routine`/`MemoryDb`). Desktop has no routine scheduler of its own, so imported routines are kept and exported on desktop while the phone runs them.
- **Share link:** Rook has no share-link service for bot/team packs. No link API was invented. Export writes a file and import reads a file, and the app and this report say plainly that **the pack file is the handoff**. Text in the app notes this on the Marketplace lead and in the saved-pack message.

## Files changed for Piece 71

- Added: `desktop/src/lib/marketplace.js`, `desktop/test/piece71.test.js`, `app/src/main/java/com/corbin/pocketagent/Marketplace.kt`, `app/src/main/java/com/corbin/pocketagent/MarketplaceActivity.kt`, `app/src/test/java/com/corbin/pocketagent/Piece71Test.kt`, `docs/proof-p71/{REPORT.md,desktop-result.json,drive_desktop.js}` and 21 PNGs in `docs/proof-p71/shots/`.
- Modified: `CHANGELOG.md`, `app/build.gradle.kts`, `app/src/main/java/com/corbin/pocketagent/{BotScreens,OptionsActivity,ReleaseNotes,SettingsActivity}.kt`, `app/src/main/res/layout/activity_settings.xml`, `app/src/test/java/com/corbin/pocketagent/{Piece62Test,Piece66Test,Piece67Test,Piece69Test}.kt`, `desktop/package.json`, `desktop/package-lock.json`, `desktop/src/lib/{memory,nav,whats-new}.js`, `desktop/src/main/{main,preload}.js`, `desktop/src/renderer/{app,index.html,styles.css}`, `desktop/test/{models-center,own-email}.test.js`.
- The legacy Piece 48 `.rookbot` export/import (`BotTemplates`) is kept, and the old `Import bot` buttons now open the Marketplace preview flow so no import runs before `Add`.

## Unit tests

- Desktop focused: `cd desktop && node --test test/piece71.test.js` -> 9/9 pass.
- Desktop full: `cd desktop && npm test` -> **451 tests, 448 pass, 0 fail, 3 skipped**.
- Phone focused: `gradle -p app testDebugUnitTest --tests 'com.corbin.pocketagent.Piece71Test' --offline --no-daemon` -> `Piece71Test` 9/9 pass (BUILD SUCCESSFUL).
- Phone full: `gradle -p app testDebugUnitTest --offline --no-daemon` -> **676 tests in 80 classes, 0 failures, 0 errors, 0 skipped** (BUILD SUCCESSFUL in 3m 36s).

New tests cover the requested paths on both platforms: bot pack round trip (name, purpose, colour, prompt, skills, allowed tools, model, routines), pack contains no secrets/memory/chat/files/Vault, secret refusal in prompt and skill text naming the exact field, no file written on refusal, name clash (`Rook 2`/`Rook 3`), old `.rookbot` pack missing fields and new pack missing optional fields, preview adds nothing, team pack 2 to 6 bots validation and one-card preview/add-all, gallery eight bots with real tools/skills and no fake counts, Marketplace store records, Abliterated off and no writes, phone UI wiring and version/notes.

## Real desktop UI proof (Electron + Xvfb)

Environment: Electron built from a copied app (`/tmp/p71_proof_app`, proof-only patches: `safeStorage.setUsePlainTextEncryption(true)` because Xvfb Linux has no keyring, deterministic proof-only save/open dialog overrides to `/tmp/p71_proof_packs`, and `proof:resizeWindow` IPC for exact window content sizes), Xvfb `:99`, isolated app data `/tmp/p71_config` and home `/tmp/p71_home`, fontconfig at `/tmp/p70_fonts.conf`. No chat model or network service was called for the marketplace screens.

Seed data in the isolated profile: Rook (primary), Scout (teal, real skills and a routine), Writer (amber, one skill), Keybot (safe prompt, key-shaped string inside a skill so the refused screenshot never displays the secret itself).

Driver: `docs/proof-p71/drive_desktop.js` (run from the repo root while Electron is on CDP port 9597). It produced `docs/proof-p71/desktop-result.json` with 21 checks, all true.

What the driver exercised through the real UI:

1. **Share:** opened Scout's bot page and clicked `Share bot`. The page showed `Saved Scout.rookpack. No share link service is built in Rook, so the pack file is the handoff. No keys, no memory, no chats, no files and no Vault entries are in this pack.` The driver read the saved `/tmp/p71_proof_packs/Scout.rookpack` and checked format `rook-pack`, kind `bot`, name/purpose/colour/prompt/model, 2 skills, 1 routine, real allowed tools with `gmail_send` excluded, and no secret/memory/Vault fields. Screenshots: `share-1280x800.png`, `share-640x800.png`, `share-390x844.png`.
2. **Refused key:** opened Keybot's bot page and clicked `Share bot`. The page showed `Not saved: the skill "Leaky notes" steps contains a key, token or password-shaped string (API key). Remove it and try again.` The driver confirmed `Keybot.rookpack` does not exist and the error line does not echo the key. Screenshots: `refused-key-1280x800.png`, `refused-key-640x800.png`, `refused-key-390x844.png`.
3. **Preview card:** opened Marketplace, used `Import pack` with `Scout.rookpack`. The preview card showed `Preview bot: Scout 2`, purpose `Finds real local leads`, `Tools: All except: gmail_send, send_sms, stripe_refund`, `Skills: Qualify a lead, Lead list`, `Routines: Morning lead scan`, `Nothing is added until you tap Add.`, and `Add` / `Cancel`. `Cancel` left the bot count unchanged at 4. Screenshots: `preview-1280x800.png`, `preview-640x800.png`, `preview-390x844.png`.
4. **Gallery:** Marketplace's Gallery showed all 8 ready bots with purpose, tools and skills. Tapping `Add` on Researcher created `Researcher` and recorded it in Added by me. Screenshots: `gallery-1280x800.png`, `gallery-640x800.png`, `gallery-390x844.png`.
5. **Team pack:** filled `Local Reach crew` and the handoff line, picked Scout and Writer (2 of 6), and saved `Local-Reach-crew.rookpack`; read the file and checked kind `team`, team name, handoff, 2 bots, skills and routines. The team import preview was one card showing `Preview team pack: Local Reach crew`, the handoff, `Scout 2` with skills/routines and `Writer 2` with its skill, plus `Add`/`Cancel`; `Add` created both bots at once. Screenshots: `team-share-{1280x800,640x800,390x844}.png` and `team-pack-{1280x800,640x800,390x844}.png`.
6. **Shared by me / Added by me:** real records showed `Scout.rookpack`, `Local-Reach-crew.rookpack`, `Researcher` and `Local Reach crew`.
7. **Abliterated:** switched to Abliterated and opened Marketplace; only `Marketplace: off` with `Abliterated mode never saves or imports packs. Nothing is read or written.` was shown. Bot count on disk and pack files were unchanged. Screenshots: `abliterated-{1280x800,640x800,390x844}.png`.

All 21 screenshots were checked for exact PNG dimensions 1280x800, 640x800 and 390x844.

## What is not verified

- No share-link service exists in Rook, so links could not be built or opened; the file is the handoff and no link API was invented.
- Phone UI was not run on a device or emulator. Phone layout, Marketplace screen, share/import flow and Settings/Bots entries are verified by compilation and JVM unit tests only; no phone screenshots were taken. The real proof screenshots are desktop Electron at the three required sizes.
- Desktop has no routine scheduler, so imported routine definitions are stored and exported there but only the phone runs them. A pack made on desktop and opened on phone was checked at the schema/parsing level on both platforms, not physically transferred between a running phone and desktop instance.
- Desktop proof ran in Xvfb with proof-only dialog and resize hooks; native Windows/macOS save/open dialogs were not clicked. Real Windows builds come from the desktop CI workflow.
- The fake key in the proof seed was only used to exercise the scanner; it is not a real credential, and the refused screenshot shows the field name without echoing the key.

## Release artifacts

CI builds from `main`: `android.yml` (phone tag `v1.66.0`, asset `pocket-agent.apk`, run 52332137365) and `desktop.yml` (tag `desktop-v0.50.0`, assets `Rook-Setup-0.50.0.exe` and `Rook-0.50.0-win.zip`, run 52332137088). Both hosted builds succeeded on commit `34afdda5821a3c1449b7b5a410c76a362f97d60a` (Piece 71 marketplace and shared teams). Sizes and sha256 below were read from the completed GitHub release assets and checked again by downloading all three assets in the report workflow.

- Phone `pocket-agent.apk` (v1.66.0, versionCode 91): 5,926,377 bytes, sha256 `d81738f577f79f070e0fbc173fe160327e54c76ecd9bad74b0a1c0f60d622898` (release tag `v1.66.0`, commit `34afdda5821a3c1449b7b5a410c76a362f97d60a`).
- Desktop `Rook-Setup-0.50.0.exe`: 88,197,001 bytes, sha256 `cc4e4e7c76e7f39aeca066f195e559defdf46604b90117ca192d526546228940` (release tag `desktop-v0.50.0`, commit `34afdda5821a3c1449b7b5a410c76a362f97d60a`).
- Desktop `Rook-0.50.0-win.zip`: 122,120,069 bytes, sha256 `f0c4b582290624af905784a324de98f60d0075b3ef40f0540d6d0be6d520098f` (release tag `desktop-v0.50.0`, commit `34afdda5821a3c1449b7b5a410c76a362f97d60a`).

Both hosted workflow runs include the desktop and phone unit test steps and the desktop release guard self-test. The phone APK and both Windows assets above were attached by CI to their releases.
