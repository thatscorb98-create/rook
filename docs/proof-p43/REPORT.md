# Piece 43 proof: desktop group chats, group sync, Library auto-record (desktop-v0.19.0)

## What ran
- Desktop unit tests: `npm test` in `desktop/` -> 216 tests, 213 pass, 0 fail, 3 skipped (the existing real-image smoke tests skip without image keys).
- New `desktop/test/groups.test.js`: 12 tests covering group rules, routing, 3-answer cap, handoff loop guard, 60 s timeout handling, team check, exact phone check-in wording, phone fixture group pull, last-write-wins, tombstones, no message body or password export, Abliterated off, Library auto-record for file/image/result/page, and wiring.
- Phone Kotlin test `Piece43Test.kt`: 6 tests for the phone group rules/wording, check-in wording, sync kind `groups`, reserved `settings-checkin` record, and `updatedAt` watermark. Android CI runs the Kotlin tests and builds the v1.40.1 / versionCode 60 APK.
- Real Electron window on Xvfb `:99` at 1280x800 and 640x800, driven through CDP against the desktop source in `repo43`, with a local canned model reply stub (no network model keys in the VM). Screenshots and `gui-results.json` are in this folder. `probe.js` is the exact UI driver.

## GUI result
29 checks, 29 pass, 0 fail:
- Opened Groups, created "Release desk" with Rook, Scout, Ledger in the group form, everyone-answers on.
- Opened the group chat automatically; header showed names, lead Rook, everyone answers.
- Sent a plain message; three bot bubbles appeared in order Rook, Scout, Ledger, each with its own name and colour, and no fourth bot.
- Sent `@Scout only please check`; only Scout answered.
- Rules tab showed the Lead check-in card with the phone wording; saved enabled 09:15 for Release desk; the card showed the scheduled next line; Run check-in now opened the group chat with the exact opener `Rook check-in: please share your status and one next step.` and the two state lines.
- Checked Groups, group chat, group form and Rules at 1280x800 and 640x800: no horizontal overflow and no overlapping layout regions.
- Abliterated showed `Groups: off` in dark red (`--accent-top #C23038`) and Rules showed `Rules: off` with no check-in card. No pink colours in the stylesheet.

## Not verified here
- Real network model replies inside the GUI: the VM has no model keys/network model access, so the GUI used canned local replies. The same prompt, routing, timeout, memory and UI path ran.
- Phone UI on an Android device/emulator: no Java/Android SDK in this VM. Android CI is the build/test check; phone group UI is unchanged except sync hooks and the new updated_at column.
- The built Windows installer itself was not run in this Linux VM; it is built by the desktop workflow from the tagged version.

## Versions and tags
- Desktop 0.19.0 -> tag `desktop-v0.19.0`, assets `Rook-Setup-0.19.0.exe` and `Rook-0.19.0-win.zip`.
- Phone 1.40.1 / versionCode 60 -> tag `v1.40.1`, asset APK from the Android workflow.
