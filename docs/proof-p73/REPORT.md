# Piece 73 - messenger look pass

Goal: decide if Rook can replace Grok Bot for Corbin. Same repo, phone and desktop. Backup branch `backup-before-p73-look2` points at `88c5267b3a74194c95baf0c30d7206c14bb75989` on GitHub and exists locally at `ff0c2fa`.

## What changed

- `desktop/src/renderer/styles-p73.css` (new, loaded after `styles.css`):
  - Calmer messenger surface with the same colours: Normal black-blue, Abliterated dark red, no pink. Layered soft shadows and lifted cards, buttons, chips, image cards and dialogs.
  - Chat bubbles with sender avatars, quiet timestamps (CSS `data-time`, so DOM text stays clean), rounded tails, clear busy state (animated dot + breathing header avatar + Working on it... status), jump-to-latest pill button, rounded shadowed composer, rounded attachments.
  - Start screen becomes one calm card with one clear action per suggestion row at 390px.
  - Bots sidebar becomes a contact list: round avatars, grouped headings, search pill, active marker, unread dot for working bots.
  - Bot options get a sticky section chip row (Model, Apps, Skills, Routines, Memory, Permissions, Vault, Advanced), one-line section descriptions, and all chips wrap inside 390px.
  - Dark form controls in cards (no white browser boxes), larger tap targets, compact top chrome: at 390px the tabs scroll in one row instead of a three-row wall.
- `desktop/src/renderer/index.html`: adds `styles-p73.css`, `jumpBottomBtn`.
- `desktop/src/renderer/app.js`:
  - `quietTime`, `msgAvatar`, avatars and `data-time` on user/agent bubbles and bot chat rows; saved chat timestamps from `m.at`.
  - `updateJumpBottom`, `scrollToBottom`, scroll listener and button wiring; `setBusy` toggles `is-busy` and header status.
  - Bots hub: `botsUi.query`, search input, Lead/Bots/Paused groups, working unread dot, no-match line.
  - Bot settings: `botSectionHead`, 8 section chips, Model/Routines/Advanced/Permissions/Apps/Vault/Memory/Skills headings with plain help, Routines shortcut card to Automations.
- Phone (mirrors the same rules, smaller targeted changes):
  - `Ui.kt`: round gradient send button with elevation; `NewScreens.kt`: cards lifted with mode-coloured shadow and 20dp radius.
  - `MainActivity.kt` + `activity_main.xml`: rounded gradient composer with elevation, hidden terminal prompt, `jumpLatestButton` that appears when scrolled up and hides at bottom, list scroll listener, safe keyboard adjust kept from manifest.
  - `ChatAdapter.kt`, `Session.kt`, `ChatDays.kt`, `item_agent.xml`, `item_user.xml`: sender avatars, quiet timestamps for restored saved messages (`at`), lifted bubbles and larger corners.
  - `OptionsActivity.kt`: bot settings section chip row plus section headings with one-line descriptions; routined shortcut to Automations; lifted rows.
  - `BotScreens.kt`: bot search box and grouped list (Lead, Bots, Paused, Archived).
- Version/release notes: phone `1.69.0` / versionCode `94`, desktop `0.53.0`, `CHANGELOG.md`, `ReleaseNotes.kt`, `whats-new.js`, `package.json`, `package-lock.json`. Existing version assertions in `Piece72Test.kt`, `models-center.test.js` and `own-email.test.js` updated to the new release.

## Before screenshots - problems seen

Real Electron run, 390x844 and 1280x800. Before PNGs: `docs/proof-p73/before/` (32 files).

- Start: three-row tab wall ate ~95px at 390; welcome text sat on bare background with dead space and flat chips; composer looked like a terminal box with a sharp 2px radius and monospace text.
- Chat: bubbles had no sender avatars and no timestamps; progress notes were thin and quiet; reply actions looked cramped; composer clashed with the message bubbles; no jump-to-bottom control; no clear working state beyond small text.
- Image card / file card: image preview sat in a flat 12px box; file cards had little depth; skill chip looked like plain text.
- Bot list / side menu (Bots): sidebar had no search and no grouping, avatars were rounded squares not contacts, active state was a flat fill.
- Options: one long stack of cards with no section order, no descriptions of what each area is for, inputs white boxes, lots of undifferentiated vertical scroll.
- Marketplace / Teams / Team run: cards were flat; team tables and history were dense; buttons small and flat.
- Approvals / Vault / Library: plain card lists with weak hierarchy; library chips were tiny.
- Settings / About: white default browser inputs on dark cards; long dense paragraphs; dead spacing between cards.
- What's new: card floated under the header without depth separation.

## After screenshots - what changed on each

After PNGs: `docs/proof-p73/after/` (32 files), `docs/proof-p73/desktop-result-after.json`.

- Start: one lifted card, 4 suggestion rows at 390, rounded shadowed composer, one-row tab strip, soft background glow. Abliterated shows dark red surfaces with the same shapes.
- Chat: sender avatars (RO for Rook, You for user), timestamps in bubble corner, lifted bubbles with tails, working progress note with accent bar and pulsing dot, file/image cards with rounded corners + shadow + real image preview, skill chip as pill with Save/No, jump-to-latest button visible when scrolled up, composer fixed at bottom with shadow and safe area.
- Bots: contact list with search pill, Lead/Bots/Paused groups, round avatars, active accent bar, unread dot, lifted detail card and clear Open chat action.
- Options: section chips all visible at 390 in two rows, Model/Apps/Skills/Routines/Memory/Permissions/Vault/Advanced sections with one-line plain descriptions, dark form controls, sticky chip row, one-tap jumps.
- Marketplace / Teams / Team run / Approvals / Vault / Library / Settings / About: lifted cards, dark inputs, clearer headings, larger actions, deeper shadows; same palette.
- What's new: lifted modal card with dimmed backdrop, fits 390x844.

## Automated checks

- Desktop full suite: `cd desktop && npm test` -> 468 tests, 465 pass, 0 fail, 3 skipped (same three platform skips as before).
- Phone full suite: `gradle -p app testDebugUnitTest --offline --no-daemon` -> 82 test classes, 692 tests, 0 failures, 0 errors, 0 skipped (final run result: BUILD SUCCESSFUL, 82 classes, 692 tests, 0 failures, 0 errors, 0 skipped).
- Real Electron proof: `P73_PHASE=before node docs/proof-p73/run_proof.js` and `P73_PHASE=after node docs/proof-p73/run_proof.js` in Xvfb `:99`. Proof-only patches in copied app: plaintext safeStorage, resize IPC, deterministic save dir, docs dir override for sample image, local scripted model on 127.0.0.1:9628. After run: 32 exact PNGs at 390x844 and 1280x800, **0 layout problems** at 390x844 (checks page overflow and overlap of cards/buttons/inputs/composer). Screens: start, chat, image-card, skill-chip, bots, options, marketplace, teams, team-run, approvals, vault, library, settings, about, whats-new, abliterated-settings.
- Phone build APK / gradle assemble: not run in this VM after Piece 73 (tests compiled debug Kotlin + resources, which validates layouts and code compile). Phone emulator screenshots: not captured, VM has no working AVD/KVM setup.

## What still looks weak

- Phone screenshots are not visual proof: no emulator run here. The Android layouts compile and all phone unit tests pass, but real-device rendering of new avatars/timestamps and options chip row was not seen.
- Desktop start screen still has large empty space below the welcome card at 1280x800; it is calm but could use a recent chat or quick action block later.
- Chat `day-sep` label and some secondary settings copy stay small/uppercase; hierarchy is better but not fully iMessage-simple.
- Team run table at 390px is still dense; it wraps inside its card but is the least chat-like screen in the app.
- The Bots contact list uses the job line as the last line rather than a real last-message preview; unread dot only shows for working/waiting, not for unread history.
- Light mode desktop uses the same dark tokens as before; no separate light theme was requested for desktop, and phone palette tokens were kept unchanged.
- Options section chips are jump links on one long scroll page, not separate sub-pages; this keeps everything one tap away but the page is still long for a bot with many permissions.
- Approvals inbox and Vault screenshots show empty states in the proof because no live approvals/vault items were seeded; their card styling is covered by the shared rules but a populated visual pass is still worth a look.

## Release

Both releases were built by GitHub Actions on `thatscorb98-create/rook` from the Piece 73 commit.

- Phone release `v1.69.0`: `pocket-agent.apk`, **5,988,921 bytes**, sha256 `c1084795f795b1f5d29019cda6606a8692282e5172d1924a1e32f3d09215918a`. Android build run `52359491631` success (unit tests step success, release APK built, attached to release).
- Desktop release `desktop-v0.53.0`: `Rook-Setup-0.53.0.exe`, **88,217,576 bytes**, sha256 `061c9ea3ec29a80259563f2741ab3dfd1f39380aa6a182eb7756bde4778c8fa0`; `Rook-0.53.0-win.zip`, **122,146,620 bytes**, sha256 `268769e745d088ee371688685ba6500c2584a2d77934ed20d1da22fdc7b1b92f`. Desktop build run `52359496527` success.
- Temp apply workflow removed from main. Extra Android runs triggered by workflow-only commits were cancelled.

## Still unverified

- Phone UI was not viewed on a real device or emulator. Phone tests compile and pass, including the changed layouts/resources, and the release APK was built and downloaded, but visual rules at 390x844 on Android are not screenshot-proven here.
- Native Windows installer/zip and Android release APK were built in CI; they were downloaded, size-checked, unzip-checked (APK) and hashed in this VM, but not installed or launched on real Windows/Android hardware.
