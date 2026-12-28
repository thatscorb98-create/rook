# Piece 72 - real team admin (phone 1.68.0 / desktop 0.52.0)

Backup branch before any Piece 72 change: `backup-before-p72-team-admin` (local and remote `refs/heads/backup-before-p72-team-admin`) at the Piece 71b release state `74e3a571d0dd326b68f589039b0ff112803b162a` on `main`.

## What changed

- **Teams screen on phone and desktop.** New dedicated screens list every saved team with its name, lead badge, every bot with its role, each bot's model and app limit, run rules summary and last runs. Create a team from 2 to 6 existing bots, rename it, add a bot, remove a bot, change the lead and delete the team. The delete confirm card says plainly: "This removes the team, its run history and its thread. The bots themselves are not deleted — their chats, memory and settings stay."
- **Lead bot.** Each team has one lead. The lead takes the task first, breaks the goal into steps and hands steps to the other bots. The lead is shown on the screen and can be changed from the Lead bot picker.
- **Team rules.** Set on the team screen: model per bot, apps each bot may touch, step limit per run (1 to 8), and send / pay / delete switches that always need an approval card. The rules apply only to team runs through a runtime copy of each bot; the saved bot settings do not change. Approval cards reuse the Piece 70 Approval Inbox, and model/app limits apply to the real run.
- **Team run.** One goal opens one thread. The lead posts its short plan, each bot posts a short first-person progress line, the lead posts one final answer, then a short "Who did what" table appears. A failed bot gets one retry, then is skipped with a plain line, and the final answer ends with "What the team could not do". History keeps the last runs per team with goal, result, who did what and tokens/cost only when known (otherwise "not known").
- **Team sharing.** `.rookpack` team files keep the old format and now also carry optional `team.settings` with the lead name and rules keyed by bot name. Old packs still import. Secrets in settings are refused with the same secret scan; Abliterated mode keeps Teams off and writes nothing.
- **Data.** Phone SQLite `user_version` 27 adds `teams`, `team_runs`, `team_messages`. Desktop `memory.json` schema 9 adds `teams`, `teamRuns`, `teamMessages`.

## Files changed

- Added phone: `app/src/main/java/com/corbin/pocketagent/Teams.kt`, `TeamsActivity.kt`, `TeamChatActivity.kt`, `app/src/test/java/com/corbin/pocketagent/Piece72Test.kt`.
- Modified phone: `app/build.gradle.kts` (1.68.0 / versionCode 93), `MemoryDb.kt`, `Marketplace.kt`, `MarketplaceActivity.kt`, `Tools.kt`, `Approvals.kt`, `Nav.kt`, `OptionsActivity.kt`, `BotScreens.kt`, `ReleaseNotes.kt`, tests `Piece62Test.kt`, `Piece66Test.kt`, `Piece67Test.kt`, `Piece69Test.kt`, `Piece71Test.kt`.
- Added desktop: `desktop/src/lib/teams.js`, `desktop/test/piece72.test.js`.
- Modified desktop: `desktop/src/lib/memory.js`, `nav.js`, `marketplace.js`, `tools.js`, `whats-new.js`, `desktop/src/main/main.js`, `preload.js`, `desktop/src/renderer/index.html`, `app.js`, `styles.css`, `desktop/package.json` (0.52.0), `desktop/package-lock.json`, tests `memory.test.js`, `models-center.test.js`, `own-email.test.js`, `piece62.test.js`, `piece68.test.js`.
- Docs: `CHANGELOG.md`, `docs/proof-p72/run_proof.js`, `docs/proof-p72/desktop-result.json`, 39 PNGs in `docs/proof-p72/shots/`, this report.

## Unit tests

- Phone focused `Piece72Test`: 9/9 pass (lead selection, team validation 2 to 6 bots, step limit, approval requirement and model/app overlay, failed bot retry then skip, secrets refused in team files, Abliterated off and writes nothing, wiring).
- Phone full `gradle -p app testDebugUnitTest --offline --no-daemon`: **692 tests in 82 classes, 0 failures, 0 errors, 0 skipped, BUILD SUCCESSFUL**.
- Desktop focused `node --test test/piece72.test.js`: 9/9 pass (lead selection and change, validation, step limit, approvals and overlay, bot failure path, plan failure retry, secrets/import/old packs, Abliterated, wiring).
- Desktop full `cd desktop && npm test`: **468 tests, 465 pass, 0 fail, 3 skipped**.

## Real desktop UI proof (Electron + Xvfb)

Environment: real Electron (`desktop/node_modules/electron`) in Xvfb `:99`, isolated config `/tmp/p72_proof/config` and home, fontconfig `/tmp/p70_fonts.conf`. Proof-only patches in the copied app: plaintext safeStorage for Xvfb, exact resize IPC, deterministic save/open dialogs to `/tmp/p72_proof/packs`, and a local scripted OpenAI-compatible model on `127.0.0.1:9618` (`ROOK_PROOF_MODEL_BASE`). No live model or external network service was called. Driver: `docs/proof-p72/run_proof.js`. Result: `docs/proof-p72/desktop-result.json` with **14 checks, all true**, **39 exact-size PNGs** (13 screens x 390x844, 640x800, 1280x800) and **0 layout problems** at 390x844.

Screens and checks:

- `teams`: empty Teams screen. `create`: New team form with three bots picked. `team-screen`: saved team card with name, Lead: Rook, roles, model/app lines and rules summary.
- `rules`: rules card with model per bot (`Scout` gemini, `Writer` nvidia), app checkboxes, step limit 3 and all three approval switches ticked. Saved summary reads "up to 3 steps per run · Approval cards: send, pay, delete".
- `lead-change`: lead changed to Writer, badge, lead line and "(lead)" marker updated.
- `add-bot`: Add bot row with Errand runner selected. `remove-bot`: removed with plain message "Removed Errand runner from Local Reach crew. The bot was kept." and the bot still exists in memory.
- `export`: exported `Local-Reach-crew.rookpack` with lead Writer and rules (step limit 3, apps) in `team.settings`; message shows the pack name, no link line and no-secrets line. `import`: import preview shows "Lead: Writer · Step limit: 3" and bots, then Import team completed.
- `run-success`: one goal, lead plan line, three first-person progress lines, one final answer and the Who did what table with 3 done rows. `failed-bot`: Writer fails twice, line "Writer failed on ... Retrying once.", then "Skipped Writer after one retry", final answer with "What the team could not do" and a skipped row in the table.
- `history`: Last runs shows both runs with goal, result, who did what and "Tokens: not known · Cost: not known".
- `delete-confirm`: confirm card says plainly that the bots themselves are not deleted.

## What is not verified

- Phone UI was not run on a device or emulator in this round. Phone screens and the team chat are covered by JVM unit tests and source wiring checks only; no phone screenshots are included. The desktop Electron proof at the three requested sizes is the real UI proof.
- The Electron proof used a local scripted model, not a live model provider. Real approval cards from a team run were not clicked in the UI; approval requirement and reuse of the Approval Inbox are covered by unit tests on both platforms and the rules screen proof.
- The Windows installer itself was not run on this Linux proof machine. CI builds the real installer and portable zip.

## Release artifacts

CI builds from `main`: `android.yml` (phone tag `v1.68.0`, asset `pocket-agent.apk`, run 52353064285, success) and `desktop.yml` (tag `desktop-v0.52.0`, assets `Rook-Setup-0.52.0.exe` and `Rook-0.52.0-win.zip`, run 52353060203, success), both on commit `bc6f806b57b8423a91c6dcb8be345d1ee45277f5` (Piece 72 applied on top of the Piece 71b release state). Sizes and sha256 below were read from the completed GitHub release assets downloaded and hashed again here.

- Phone `pocket-agent.apk` (v1.68.0, versionCode 93): 5,985,329 bytes, sha256 `d60d01dd9da53caccfa884e2ff333fef4f24f5794a585c8833c0abcef395cf5f` (release tag `v1.68.0`).
- Desktop `Rook-Setup-0.52.0.exe`: 88,213,973 bytes, sha256 `435c3eeb465f20dd05ef5209fe8fd24f0c56fdd26c7cd6eee91a86fe695288e9` (release tag `desktop-v0.52.0`).
- Desktop `Rook-0.52.0-win.zip`: 122,141,174 bytes, sha256 `c9eda659074d33290c1265ef2cc6de6ed1b29e9c2959d83fd8ae19f9dfc9ecf8` (release tag `desktop-v0.52.0`).

Both hosted workflow runs include the desktop and phone unit test steps and the desktop release guard self-test. The temporary apply workflow was removed after release.