# Piece 74 - chat organization (phone + desktop)

Backup branch before work: `backup-before-p74-chat-org`, made at Piece 73 main `fe9ed721330c2227e9f24b76cc60803c7a400f8b` (local and GitHub).

Release: phone `1.70.0` / versionCode `95`, desktop `0.54.0`.

## What changed (files)

Pure rules shared by window/main/tests:
- `desktop/src/lib/chat-org.js` (new): title suggestion, day grouping, find offsets/count/wrap, unread totals, section/pin/hide/order, live bot states, time labels.
- `app/src/main/java/com/corbin/pocketagent/ChatOrg.kt` (new): mirror rules, `ChatSession`, `BotSection`, `FindMatch`, `LiveState`.

Phone:
- `app/src/main/java/com/corbin/pocketagent/Bots.kt`: bot fields `section`, `pinned`, `hidden`, `order`.
- `app/src/main/java/com/corbin/pocketagent/Memory.kt`: session backend defaults, `InMemoryBackend` sessions/messages, `MemoryService` `activeSessionId`, new/open/rename/pin/hide/delete session methods; delete removes only session messages, facts/tasks stay.
- `app/src/main/java/com/corbin/pocketagent/MemoryDb.kt`: DB version 28, `chat_sessions` table, `bot_messages.session_id`, bot org columns, migration from old messages into one session per bot, session CRUD and `setBotOrg`.
- `app/src/main/java/com/corbin/pocketagent/MainActivity.kt`: starts a real session in Normal only, session picks on bot switch, New chat creates a fresh session while bot memory stays, title from session with long-press rename, sidebar sections/pin/live line/unread badge, Chats dialog grouped Today/Yesterday/This week/Older with long-press rename/pin/hide/delete (delete says memory stays), Find in chat dialog with count/next/up and real matches.
- `app/src/main/java/com/corbin/pocketagent/ChatAdapter.kt`: real find highlights on user/agent bubble text.
- `app/src/main/java/com/corbin/pocketagent/BotScreens.kt`: live state line, unread count, section chips, Pin/Hide/Show, Up/Down, Hidden group.
- `app/src/test/java/com/corbin/pocketagent/Piece74Test.kt` (new): 8 unit tests.
- Version/notes/tests: `app/build.gradle.kts`, `ReleaseNotes.kt`, `CHANGELOG.md`, version assertions in old Piece tests.

Desktop:
- `desktop/src/lib/memory.js`: schema 10, sessions, bot sections, migration, session-scoped messages, unread increments for messages outside the active session, delete keeps bot facts/tasks.
- `desktop/src/main/main.js`: session-aware chat load/save, `mainSessionId`, IPC for chats list/new/open/rename/pin/hide/delete/mark-read and bot org/move.
- `desktop/src/main/preload.js`: new bridge methods and `chatOrgRules`.
- `desktop/src/renderer/index.html`, `desktop/src/renderer/styles-p74.css` (new), `desktop/src/renderer/app.js`: header Chats/Find/New, chats panel grouped with rows/avatar/title/last line/time/unread/pin/menu, rename/delete dialogs, find bar with real marks/count/up/down for main chat and bot chat, sidebar sections/pin/hide/order/live states/unread total, modal helpers.
- `desktop/test/chat-org.test.js` (new): 9 tests.
- Version/notes/tests: `desktop/package.json`, `desktop/package-lock.json`, `desktop/src/lib/whats-new.js`, `CHANGELOG.md`, existing version/schema assertions updated.

Proof:
- `docs/proof-p74/run_proof.js` (new), `docs/proof-p74/desktop-result.json`, `docs/proof-p74/shots/*.png` (30 screenshots), this report.

## Tests

Desktop (`cd desktop && npm test`):
- **477 tests, 474 pass, 0 fail, 3 skipped** (existing skipped tests). New `chat-org.test.js` 9/9 pass; memory and old version/schema tests updated and pass.

Phone (`gradle -p app testDebugUnitTest --offline --no-daemon`):
- **700 tests, 83 test classes, 0 failures, BUILD SUCCESSFUL** (full suite). New `Piece74Test` 8/8 pass: title suggestion, grouping Today/Yesterday/This week/Older with pinned first, find offsets/count/wrap, sections pin/hide/order, unread totals, live states, delete keeps bot memory, Abliterated writes no sessions/messages.
- Existing version/database assertions updated to versionCode 95 / 1.70.0 / DB VERSION 28.

## Desktop visual proof (real Electron + Xvfb)

`docs/proof-p74/shots/` has 30 real PNGs at **390x844, 640x800 and 1280x800** (10 screens x 3 sizes):
`chats-list`, `renamed-chat`, `find-chat`, `bots-sections`, `bots-hidden`, `live-states`, `live-working`, `live-waiting`, `live-idle`, `abliterated`.

Checks recorded in `desktop-result.json`:
- Chats groups seen: Today, Yesterday, This week, Older; 5 chat rows with avatars, titles, last lines, times, unread counts, pinned marker.
- Renamed chat header showed `Denver bike shops`.
- Find showed `1/4` and 4 real highlighted `mark.find-mark` matches in the bot chat.
- Sidebar sections seen: Daily, Work; 2 pinned markers; hidden bot revealed after Show hidden.
- Live states on real app data/rules: Rook Working (real local model call held open while screenshotting), Writer Waiting for you (waiting approval), Errand runner Idle; detail line for each state verified.
- Abliterated showed dark red and Bots off card; `memory.json` bytes unchanged across mode switch and blocked bot open (`abliteratedWritesNothing: true`), body class `mode-abliterated`.
- 390x844 overlap scan: **0 layout problems**.
- I opened and checked the 390x844 PNGs visually for chats-list, renamed-chat, find-chat, bots-sections, bots-hidden, live-states, live-working, live-waiting, abliterated, live-idle. 640x800 and 1280x800 were size-checked (PNG dimensions) but not all inspected by eye.

Notes: proof seeds bots/sessions/messages/approval in a temporary config memory.json and uses a local model endpoint that holds the response open to produce the Working state. No network model call.

## Release

Build runs:
- Android build **52370339608** - success; release `v1.70.0` -> `pocket-agent.apk`, **6,013,957 bytes**, sha256 `4c3bfc081a131d0f9740cd329e5e836314b13f4f614f6007b5d36acdda64dbb2` (GitHub asset digest).
- Desktop build **52370341287** - success; release `desktop-v0.54.0`:
  - `Rook-Setup-0.54.0.exe`, **88,230,814 bytes**, sha256 `6ad63549e4e01201df77d878dc42b59560caefd294b2d538ce3b947f3a6009a2`.
  - `Rook-0.54.0-win.zip`, **122,161,238 bytes**, sha256 `b7a5f7f8d82e7f073e56bbebb5381853db6a47bf20807ede171df40b66ea203c`.

Release commit on main: `c1f9a981` (temp workflow and its removal are separate commits `96383c51` and `ac28bf18`).

## Still unverified / weaknesses

- Phone UI was compiled and unit-tested; no emulator/device was available in this VM, so the phone screens (side menu sections, chats dialog, find dialog, Bots section chips) were **not visually run** here. Phone visual proof is unverified.
- Desktop 640x800 and 1280x800 screenshots were size-checked but only the 390x844 set was visually inspected by eye.
- Desktop live Working state in proof used a held local model response (real app busy state); Waiting used a seeded waiting approval. Not a live provider call.
- Phone unread currently increments on assistant save and clears when a session is opened; it does not distinguish foreground active chat during the same turn beyond the open/load clear.
- Bot section order uses fixed default order Daily, Work, Team, Bots; custom section names created on desktop are carried in data but the phone sidebar order list is the default plus discovered names from bots.
- Desktop `find` only highlights `.bubble-text` bubbles (not markdown-rendered agent bubbles that use the markdown view).
