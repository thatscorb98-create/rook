# Piece 47 proof: Approval Inbox across bots (desktop-v0.23.0 / v1.41.3)

## What was built
- Phone: new `app/src/main/java/com/corbin/pocketagent/ApprovalInbox.kt` with `ApprovalInboxRules` (title, empty line `Nothing is waiting on you.`, off line `Approvals: off`, risk labels `Low risk` / `Medium risk` / `High risk`, the six action words and order, snooze times 15 min / 1 hour / next local 09:00, history lines), `ApprovalInboxController` and `ApprovalInboxActivity`. `ApprovalRecord` now carries `botId`, `botName`, `chat`, `risk` and `snoozeUntil`; `ApprovalStore` adds full insert, snooze, due waiting and history entries (defaults keep old test fakes compiling); `ApprovalRequest` carries bot/chat provenance. `ToolRunner` tags every request with `memory.permissionBot()` and its `chatLabel` (Chat, Group chat, Handed-out task, Helper bot, Scheduled job, Routine, Trigger, Local Reach Workshop). `ApprovalGate` saves provenance and risk, writes history, and never overwrites an inbox snooze/dismiss/decision. `ApprovalInboxActivity` lists every waiting item with what, where, detail, `Bot:`, `Chat:`, `Asked:` and risk, plus Approve, Deny, Snooze 15 min, Snooze 1 hour, Snooze Tomorrow, Dismiss and kept History. Approve/Deny resolve the live `ApprovalRegistry` waiter (so the original gate runs or stops the action) or replay a restored approval through `ToolRunner` with `replayApproved`; Dismiss cancels the live gate; Snoozed rows promote back to waiting when due.
- Phone reachability and badges: Approvals hub row `Approval Inbox` (target `approval_inbox`) plus existing Approval cards, Auto Review rules and Run log rows kept; side menu row, chat top-bar approvals icon with count badge, hub card and hub row badges; chat approval card heading `Approval needed · N waiting`. `MainActivity` sets `ApprovalBridge.registry` and reconciles card status on resume. Restored chat cards are limited to the active bot; the inbox still shows every bot. Abliterated shows `Approvals: off` with the body line and no stored rows; existing transient chat Approve still works.
- Phone data: DB version **16**. Migration from versions 6–15 adds `bot_id`, `bot_name`, `chat`, `risk`, `snooze_until` to `approvals`, creates `approval_history`, and copies old `approved`/`denied` rows into history. Fresh installs create the full tables. Approvals and history sync inside the existing `rules` kind using `recordKind: "approval"` / `"approval_history"`; `SyncRules.KINDS` stays the same 10 kinds ending in `groups`, and old clients ignore the extra records safely.
- Desktop: new pure `desktop/src/lib/approval-inbox.js` with the same rules, words and order (`ApprovalInboxRules`), `ApprovalInboxStore` and `ApprovalInboxService`. `memory.json` adds `approvals` and `approvalHistory` arrays with normalization and `nextIds` counters. `main.js` routes `askApproval` through the service, so the approval modal and the Approval Inbox act on the same live Promise; adds `rook:inboxGet`, `rook:inboxApprove`, `rook:inboxDeny`, `rook:inboxSnooze`, `rook:inboxDismiss`. Call sites pass bot/chat context: Rook Chat, Group chat (the replying bot), Workflow, Local Reach Workshop and the default. The approval card window shows a `N waiting` badge. Renderer adds the `approvals` view, hub row `Approval Inbox` with count, Approvals tab count, chat top-bar `Approvals · N waiting` button when something waits, empty state and history; Auto Review rules and run log stay where they were. Abliterated view shows `Approvals: off`.
- Desktop data: approvals and history sync inside the existing `rules` kind (`recordKind`) with no new sync kind, and old rules parsing skips them.
- Versions: phone `1.41.3` / versionCode `64`; desktop `0.23.0`; offline What's new notes added for both. `docs/GROK-ALTERNATIVES.md` item 3 marked done and section 12 added.

## What was tested and passed
- Desktop Node tests: `cd desktop && npm test` -> **244 tests, 241 pass, 0 fail, 3 skipped** (the existing real-image smoke tests skip without image keys). New `desktop/test/approval-inbox.test.js` adds **8 tests**, all pass:
  1. approve from the inbox resolves the live ask and runs the effect; leaves waiting; history gets `Approved` with bot and time;
  2. deny from the inbox stops the live effect; history gets `Denied`;
  3. snooze 15 min leaves waiting and history, stays hidden before expiry and returns to waiting after expiry; later approve runs the effect;
  4. dismiss cancels the live ask and stays in history after the waiting card is gone, including after reload from disk;
  5. Abliterated state is `off: true` with `Approvals: off`, ask returns false, no rows or history written;
  6. exact words, risk labels, action order, empty state, badge suffix, tomorrow 09:00 snooze and formatting match phone; nav hub row and tab mapping;
  7. empty state values and live `onChange` updates;
  8. sync compatibility: approvals/history ride in `rules`, no new sync kind, old kinds unchanged, and a DesktopMirror apply lands them on the other side.
- Phone Kotlin tests: full `gradle testDebugUnitTest --no-daemon` locally -> **BUILD SUCCESSFUL, 53 test classes, 478 tests, 0 fail, 0 errors, 0 skipped**. New `app/src/test/java/com/corbin/pocketagent/Piece47Test.kt` adds **7 tests**, all pass:
  1. approve from the inbox drives the real `ApprovalGate` and `ApprovalRegistry` waiter: action runs once, record approved, history has bot/chat/action;
  2. deny from the inbox stops the gate: action never runs, result starts `Denied: cancelled`, record and history denied;
  3. snooze 15 min removes the item from waiting, keeps Snoozed history, returns it after expiry, and the returned item can be approved to run the action;
  4. dismiss cancels the real gate, never runs the action, status dismissed, waiting empty, history has dismissed with bot;
  5. Abliterated inbox is off with `Approvals: off`, writes nothing, while the existing chat card path with a transient id still approves and runs the action;
  6. words/order/risk labels/badge suffix/tomorrow 09:00, `SyncRules.KINDS` still 10 ending in `groups`, and the Approvals hub mapping;
  7. gate stores bot/chat/risk provenance and history, and a denied decision is not overwritten.
- Existing regression groups rerun locally: `FeaturesV160Test`, `FeaturesV170Test`, `Piece44Test`, `DelegationTest`, `Piece43Test` all pass (old fake `ApprovalStore` implementations still compile and pass through default methods).
- Desktop GUI proof on this VM (Electron on Xvfb, real desktop window, renderer, IPC, `askApproval` service and `memory.json`; proof-only home config, safeStorage stub and proof driver hooks in a temporary app copy, not committed): **20 of 20 checks passed**, results in `docs/proof-p47/gui-results.json` and driver `docs/proof-p47/probe.js`:
  - Approvals hub row shows `Approval Inbox · 2 waiting`; chat top bar shows `Approvals · 2 waiting`; Approvals tab shows `Approvals · 2 waiting`.
  - Inbox lists Scout/Scout chat (Medium risk) and Rook/Chat (High risk) with asked time; headings `Approval Inbox`, `Waiting on you · 2 waiting`; buttons in exact order Approve, Deny, Snooze 15 min, Snooze 1 hour, Snooze Tomorrow, Dismiss.
  - Approve from the inbox ran the real ask effect (`ran=1, last=true`), removed the row and added `Approved · Bot: Scout · Chat: Scout chat`.
  - Deny from the inbox stopped the real ask (`ran=2, last=false`), removed the row and added `Denied · Bot: Rook · Chat: Chat`.
  - Empty state showed exactly `Nothing is waiting on you.`
  - Snooze 15 min removed the row, kept `Snoozed until ...` history and returned it after proof expiry (`waitingCount` 1 again).
  - Dismiss cancelled the live ask (`ran=3, last=false`) and kept `Dismissed` history.
  - 1280x800 and 640x800: no horizontal overflow on the inbox (DOM rectangles and scroll width); screenshots checked.
  - Chat approval card window opened and showed `Rook needs your approval` with `1 waiting` badge; Deny on the card recorded `Denied` history for `Open Calculator`.
  - Abliterated inbox showed heading `Approvals`, `Approvals: off` and `Abliterated mode: approvals list is off. The Approve button in chat still works.`; top-bar button hidden and tab text `Approvals`.
- Screenshots: `hub-approvals-badge-1280x800.png`, `inbox-waiting-1280x800.png`, `inbox-after-approve-1280x800.png`, `inbox-empty-history-1280x800.png`, `inbox-snoozed-1280x800.png`, `inbox-snooze-returned-1280x800.png`, `inbox-dismissed-history-1280x800.png`, `inbox-narrow-640x800.png`, `inbox-abliterated-1280x800.png`, `approval-card-badge-640x540.png`.

## Limits seen in the VM (honest notes)
- **Phone UI is not verified on a device here**: there is no Android emulator run in this session. Kotlin compilation and all 478 unit tests passed locally; the phone Approval Inbox screen, top-bar badge, chat card heading and hub badges were not viewed on a phone screen.
- **Phone SQLite migration was not run against an old database file here**: DB version 16 migration and the copy of old decided rows compiled and all JVM tests passed, but SQLite `onUpgrade` from version 15 was not executed on a device or emulator. CI compiles and runs the same JVM tests, not instrumentation.
- **Desktop GUI proof used proof hooks**: the real desktop window, renderer, IPC, service, promise resolution, persistence and window badge were used, but the temporary proof copy stubbed safeStorage (VM keyring unavailable), skipped the modal for list checks and used a proof-only snooze expiry helper to move `snoozeUntil` into the past. Real-time 15 min / 1 hour / tomorrow expiry is covered by the Node and Kotlin tests; the desktop modal was opened and checked separately.
- **Phone approve path across live background jobs was proven at the gate level**: Kotlin tests drive a real `ApprovalGate` + `ApprovalRegistry` waiter, and chat/group/job/routine/trigger/workflow runners share the same gate and tagging code, but no real Android scheduled job or group reply was executed on a device here.
- **Windows installer was not run on this Linux VM**; CI built and attached it from the tagged version.
- **Desktop sync compatibility was tested desktop-to-desktop via `DesktopMirror`**; the phone's `SyncDbMirror` export/apply code for approval records compiled and kept `SyncRules.KINDS` unchanged, but a real phone/laptop sync round trip was not run here.

## CI, versions and tags
- Backup branch `backup-before-p47-approval-inbox` was created first at main `477fc4c4073f86b32cb6eaf6a4981503d1373e78`.
- Phone: `1.41.3` / versionCode `64`. Desktop: `0.23.0`, tag `desktop-v0.23.0`.
- Main source/proof commit: `69535f659f4121b03af4a64ce6dda3d0fc2fa63f` (pushed through a temporary workflow that deleted itself in the same commit; `94412b24a356e2250f42173fd3ce8153f561e1a4` is the temporary workflow commit before it).
- Desktop workflow (`desktop.yml`, run `52163588717` on `69535f6`): **success**. Release `desktop-v0.23.0` (target `69535f6`) has:
  - `Rook-Setup-0.23.0.exe` — 88,020,718 bytes — sha256 `433d200b032f752aed95fb45e5369cf843e6531363720c2d003f39c20e75726b`
  - `Rook-0.23.0-win.zip` — 121,899,224 bytes — sha256 `c8f954e2db5c41a2eff9849905b61c2ccd0eb6e6cba55f9aa7231348065bd659`
- Android workflow (`android.yml`, run `52163588531` on `69535f6`): **success** (unit tests, release APK build and release attach). Release `v1.41.3` (target `69535f6`) has:
  - `pocket-agent.apk` — 5,385,293 bytes — sha256 `0b64ef6296d5b77a2ce0966c12884c911d4c2dfc00b39315dfa71df12c19bc63`
- A build that GitHub started on the temporary workflow commit `94412b2` before the code push was cancelled (`52163476781`) so it could not write the old version; the Android and Desktop workflows were then dispatched on final main `69535f6` and both succeeded.
