# Piece 83 report: real handoff jobs between phone and desktop

Date: 2026-12-29. Versions: phone 1.79.0 (versionCode 104), desktop 0.63.0.

## What changed

- Added a real handoff queue item with its own id, target machine, exact request and sanitized settings, queued time, and states `queued`, `taken`, `running`, `done`, `failed`, `expired` and cancelled.
- Handoffs travel through the existing encrypted sync channel as kind `handoffs` (`store/handoffs.json.enc`). There is no new server or account. Claim is an atomic compare-and-swap on the remote file sha, so only one runner can take an item.
- Phone: new `handoffs` table, DB version 36, `run_queue.handoff_id`, migration moves old waiting jobs for another machine to local. Live handoff card shows machine, queued time, progress, final answer, file paths, Cancel, and Retry here / Retry there after expiry. Fixed a sync bug that re-delivered a finished card on every poll.
- Desktop: schema version 18 with `handoffs`; services, sync mirror, run card and IPC expose the same states. Runner writes real files locally and reports its real path; a missing key is reported plainly without sending keys.
- Files stay real: each file records the machine that made it. A file tagged with another machine is rejected. No API key or password is stored in a handoff.
- CI: generic `phone-proof.yml` now runs only on `workflow_dispatch`; it no longer auto-runs on every push. Added `phone-proof-p83.yml` and `desktop-proof-p83.yml`.

## Files

Phone: `Handoffs.kt`, `Sync.kt`, `MemoryDb.kt`, `RunQueue.kt`, `MainActivity.kt`, `ChatAdapter.kt`, `Session.kt`, `item_step.xml`, `build.gradle`, `Piece83Test.kt`.

Desktop: `src/lib/handoffs.js`, `src/lib/handoff-service.js`, sync/service/memory/run-queue/machines/main/preload/renderer/styles, `package.json`, `test/piece83.test.js`.

Proof and docs: `docs/proof-p83/{mock_server.py,desktop_peer.js,run_phone_proof.py,emulator_script.sh,check_proof.py}`, `docs/proof-p83/REPORT.md`, result JSON/logs/screenshots, `.github/workflows/{phone-proof-p83.yml,desktop-proof-p83.yml,phone-proof.yml}`, `CHANGELOG.md`.

## Test counts

- Phone unit suite (`:app:testDebugUnitTest`): 91 XML result files, 776 tests, 0 failures, 0 errors, 0 skipped. After the final handoff delivery fix, focused `Piece83Test` passed (9 tests).
- Desktop `npm test`: 558 tests, 555 passed, 0 failed, 3 skipped.
- GitHub Actions: Android build success, Desktop build success, Phone proof P83 success, Desktop proof P83 success on the final code.

## Real two-instance proof

Both proof workflows succeeded on commit `8a2d516`:

- Desktop proof P83: run `52549549470`, artifact `desktop-proof-p83` (`18157046766`).
- Phone proof P83: run `52549549054`, artifact `phone-proof-p83`.
- Independent check: `python3 docs/proof-p83/check_proof.py` → `PIECE 83 PROOF OK`.

What ran: a real Android 15 (API 35) emulator with phone APK 1.79.0 and a real Electron desktop app 0.63.0 on Ubuntu. Both used the existing sync code over a local mock GitHub-contents API and a local scripted model. No cloud model or external GitHub call was used.

Proof pair in this folder (desktop run):

- Handoff id `h-phone-4f3f9474-1798557540637-0af971`, target Corbin laptop.
- Phone queued: `2026-12-29T15:19:00.637Z` (`1798557540637`).
- Desktop taken: `2026-12-29T15:19:01.781Z` (`1798557541781`).
- Phone saw running: `2026-12-29T15:19:14.251Z` (`1798557554251`).
- Desktop done: `2026-12-29T15:19:22.300Z` (`1798557562300`).
- Phone saw done: `2026-12-29T15:19:22.320Z` (`1798557562320`); final card read at `15:19:26.984Z`.
- Real desktop file: `/tmp/p83_desktop_proof/home/Rook/handoff-proof.txt`, content `Made on the laptop by the handoff job.`
- Final answer on phone: `Saved handoff-proof.txt on Corbin laptop.\n\nFile on Corbin laptop: /tmp/p83_desktop_proof/home/Rook/handoff-proof.txt`.
- Desktop card includes `Taken from This phone.`, `On Corbin laptop`, the final answer and the real path.
- Layout checks: `layoutProblems: []` on desktop at 390x844 and 1280x800. Phone screenshots are 1080x2340.

Log state lines (real timestamps):

- Phone: queued `15:19:00.581` (epoch `1798557540637`), running `15:19:14.938` (state at `1798557554251`), done `15:19:22.170` (state at `1798557562320`).
- Desktop: taken/running `15:19:01.781` (`1798557541781`), done `15:19:22.300` (`1798557562300`).

## Confirmed on screen

- Phone Machines list: This phone 1.79.0 and Corbin laptop 0.63.0, both reachable.
- Phone chat waiting screenshot: exact full prompt, `On Corbin laptop · Queued at 3:19 PM`, working label and Cancel.
- Phone progress screenshot: `On Corbin laptop · working` with Cancel.
- Phone done screenshot: one final card for the job with the final answer and the real desktop path.
- Desktop screenshots: card shows `Taken from This phone.`, `On Corbin laptop`, running progress, `Done`, final answer and real desktop path at 390x844 and 1280x800.

## Unit-tested only

Expiry at 30 minutes with both Retry options, cancel from either side once and both cards agreeing, two-device race with exactly one taker, off-target item stays queued with time, missing key message, settings sanitization and no key travel, files never claimed on another machine, and DB/schema migration of old waiting jobs to local.

## Still unverified

- Real GitHub sync over the internet between two physical consumer devices; the proof used the local mock GitHub-contents API.
- A real cloud model key on the runner; the proof used a local scripted model.
- The packaged Windows installer and zip on a real Windows PC; desktop proof ran Electron 0.63.0 on Ubuntu CI.

## Releases and hashes

- Phone release `v1.79.0`: https://github.com/thatscorb98-create/rook/releases/tag/v1.79.0
  - `pocket-agent.apk`, size 6,185,421, sha256 `94fcec6532b6070d900d644fd629a73fbd9e2463a1b9da2f8bc7e685a9f87ab4`
  - https://github.com/thatscorb98-create/rook/releases/download/v1.79.0/pocket-agent.apk
- Desktop release `desktop-v0.63.0`: https://github.com/thatscorb98-create/rook/releases/tag/desktop-v0.63.0
  - `Rook-Setup-0.63.0.exe`, size 88,282,387, sha256 `bb57e090c393fbc119e833ffce3e1c081193e96ae50a18781c0cb352ede21bc6`
  - https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.63.0/Rook-Setup-0.63.0.exe
  - `Rook-0.63.0-win.zip`, size 122,228,867, sha256 `aa413d2ba9ec8cf828c17d824a3d6777b97326874ced843fc8e055e78b229d53`
  - https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.63.0/Rook-0.63.0-win.zip
- Backup branch `backup-before-p83-transport` at `ddfc2498666f74afbc3f9bfd56d91e0b1b348e7a`.

## Needs from Corbin

1. Install `pocket-agent.apk` on the real Android phone and the desktop 0.63.0 build on the real Windows laptop.
2. Sign in both to the same sync repo and try one real phone-to-laptop job with the laptop open.
3. Report any wording or layout issue on the real phone and laptop; the proof ran on an emulator and Ubuntu Electron.
