# Piece 69 proof report - video generation

Date: 2026-12-28. Baseline `ff0c2fa`; backup branch `backup-before-p69-video` was cut from `main` first (local and remote). Phone 1.62.0 (versionCode 87), desktop 0.46.0.

## What changed

- **Shared rules and wording (same words on desktop and phone)**
  - Fresh `desktop/src/lib/video.js` and phone `app/src/main/java/com/corbin/pocketagent/Video.kt` hold the same rules: `no video provider set up`, `making the clip now, this takes a minute`, `the clip is ready`, `the clip failed`, `this video provider key has no video access`, `Abliterated mode: video is off and no video provider is called`.
  - Providers: Google Gemini / Veo (`predictLongRunning` long-running operation, model `veo-2.0-generate-001`, 5-8 seconds, 16:9 720p, poll operation then download file URI with `x-goog-api-key`) and OpenAI-compatible video (Sora shape: `POST {base}/videos` with `model`, `prompt`, `seconds`, `size`; poll `GET {base}/videos/{id}`; download `GET {base}/videos/{id}/content`; seconds rounded to documented 4/8/12, size 1280x720, default base `https://api.openai.com/v1`, default model `sora-2`). Real request/response shapes only; no invented endpoints or fake clips.
  - Limits and cost shown before starting: max length per provider, one clip at a time per bot by default (adjustable 1-5), provider cost line when reported (`Cost: not reported by provider` otherwise). Refusal status/text (401/403/no video access/permission) maps to the plain refusal line. Video returns only from bytes that pass the MP4/WebM signature check; anything else fails honestly and saves nothing.
  - Abliterated mode blocks before any provider call and never reads/writes video settings or clips.
- **Desktop**
  - `desktop/src/lib/video.js`: request builders, response parsers, encrypted `VideoSettingsStore` (`video-settings.json` via `safeStorage`, key never in `memory.json`), `VideoService` with durable `RunQueue` rows (kind `video`, submit then poll, real statuses queued/running/done/failed, one-line error, downloads real bytes, saves with `files.saveVideoBytes`, records Library item kind `video` with prompt, length, provider, size, bytes, mime, date).
  - `run-queue.js`: `kind` and `video` metadata; `recoverOnStart` leaves active video jobs queued/running so polling resumes after restart. `memory.js`: schema 7 -> 8 for the new run queue fields. `files.js`: `saveVideoBytes` in Rook's folder. `library.js`: `VIDEO` kind. `tools.js`, `steps.js`, `prompt.js`, `bot-permissions.js`: `make_video` tool with prompt/source picture, real step/result wording.
  - `main/main.js`, `preload.js`: video settings and job IPC, 3 s polling timer, Library handlers, video data/open/share handlers; `renderer/app.js`, `index.html`, `styles.css`: chat video card (prompt, size, length, status, Rook-voice line, progress; finished inline player with Save to Library, Share, Open), Settings `Video` section (provider buttons, key, base URL, model, per-bot limit, limits/cost lines, save/remove), Library inline video with play, share, delete, upload/download existing actions.
- **Phone**
  - `Video.kt`: same rules, builders/parsers (`VideoRules.parseSubmitResponse/parsePollResponse` pure helpers for tests), encrypted settings in `vault_meta` via `VaultCipher` (key never in shared memory), `VideoService` using the Piece 62 run queue and `VideoPollWorker` durable worker (network constraint, resumes active jobs); real statuses and one-line errors, saves real video bytes and records Library item kind `video`. Abliterated blocks before any provider call.
  - `MemoryDb.kt`: user_version 25 -> 26 adds `run_queue.kind` and `run_queue.video_json` plus video queue methods. `RunQueue.kt`: `RunRecord` kind/video fields, `VideoRunStore`, worker `videoStart` callback. `FileStore.kt`: `saveVideoBytes`. `Bots.kt`: `LibraryRules.VIDEO`. `Tools.kt`, `Agent.kt`, `StepRules.kt`, `HonestActions.kt`, `BotPermissions.kt`: `make_video` tool and source picture path.
  - `Session.kt`, `ChatAdapter.kt`, `item_video_card.xml`: chat video card with prompt, size, length, progress line, finished inline player and Save to Library / Share / Open (Open Video Settings when missing key). `MainActivity.kt`: video helpers, callbacks, polling runnable, ToolRunner injection in chat/workflow/bot sites. `SettingsActivity.kt`: programmatic `Video` section. `BotScreens.kt`: Library video open/share/delete and filter.
- **Release notes and versions**
  - `app/build.gradle.kts`: versionCode 87, versionName 1.62.0. `desktop/package.json` / `desktop/package-lock.json`: 0.46.0. `CHANGELOG.md`, `ReleaseNotes.kt`, `desktop/src/lib/whats-new.js` have the 1.62.0 / 0.46.0 notes. Existing version and Library chip test expectations updated.
  - Storage bumps: phone DB `user_version` 25 -> 26 (new run queue video columns) and desktop `memory.json` schema 7 -> 8 (new run queue video fields). Provider keys are not in either shared store; they stay encrypted in `vault_meta` (phone) and `video-settings.json` (desktop).

## Unit tests

- Desktop: `cd desktop && npm test` -> **423 tests, 420 pass, 0 fail, 3 skipped** (includes `desktop/test/piece69.test.js`: settings encryption, documented Gemini and OpenAI submit/poll shapes including failure/refusal/missing key, real byte signature check, one-clip cap, durable run queue skipping active video rows on restart, Library metadata, Abliterated block, `make_video` tool and step wording).
- Phone: `gradle -p app testDebugUnitTest --offline` -> **651 tests, 0 fail, 0 errors, 0 skipped** (includes `Piece69Test.kt`: same wording/rules, documented Gemini `predictLongRunning` and OpenAI `/videos` JSON shapes including failure/refusal, byte checks, missing-key and callback `make_video` tool, DB version 26 and video columns, UI wiring strings, 1.62.0 notes/version). Android SQLite migration and real WebView/video playback were not run on a device/emulator; source and compile only.

## Real Electron proof

Environment: Electron built from a copied app (`/tmp/p69_proof_app`, proof-only patches: `ROOK_SCRIPT_MODEL_BASE` scripted model endpoint, `safeStorage.setUsePlainTextEncryption(true)` because Xvfb Linux has no keyring, `proof:resize` IPC for exact screenshot sizes, `FONTCONFIG_FILE=/tmp/p67_fonts.conf`, Xvfb `:99` with `-xkbdir`), isolated app data `/tmp/p69_config` and docs `/tmp/p69_home/Rook`. Scripted local chat model only: `docs/proof-p69/scripted-model.js` on `127.0.0.1:9586`. Local fake video provider: `docs/proof-p69/mock-video-server.js` on `127.0.0.1:9588`, speaking the documented OpenAI-compatible `/videos` submit/poll/content shape and serving a small real MP4 made locally with ffmpeg (`/tmp/p69_clip.mp4`, 4,464 bytes); it does not generate video. Driver: `docs/proof-p69/drive_desktop.js`; raw result `/tmp/p69_desktop_result.json`.

**No live video provider was called. No real AI-generated clip was made in this proof; the clip bytes are a small local ffmpeg test clip served by the fake provider.**

- **Missing key (Normal):** sent `make me a 5 second video of a neon highway at night` with no video key. Card shows prompt, 5 seconds, max/cost lines, `no video provider set up` and a visible `Open Video Settings` button; clicking it opened view `settings` (video settings card present).
- **Settings > Video:** chose `OpenAI-compatible video (Sora shape)`, entered a synthetic `test-key`, base `http://127.0.0.1:9588/v1`, model `sora-2`, saved. `video-settings.json` exists, has no plaintext key, `memory.json` has no provider key.
- **Progress and finished clip:** second request created durable job row, card showed `queued`/`running` with `making the clip now, this takes a minute`, provider polls `POST /v1/videos`, repeated `GET /v1/videos/video_1`, then `GET /v1/videos/video_1/content`. Finished card shows `done`, prompt, `4 seconds · 1280x720 · OpenAI-compatible video (Sora shape)`, `Max 12 seconds · 1 clip at a time per bot · Cost: 0.50 USD`, `the clip is ready`, inline `<video>` (0:00 / 0:05, real controls) and `Save to Library`, `Share`, `Open`.
- **Library:** `memory.json` schema 8, one Library item kind `video`, title `a neon highway at night`, ref `clip-3-openai.mp4`, preview `4 seconds · 1280x720 · OpenAI-compatible video (Sora shape) · 4.4 KB`, bytes 4464, mime `video/mp4`; real file `/tmp/p69_home/Rook/clip-3-openai.mp4` exists. Library UI shows `VIDEO` entry with date/time, `Video · Rook`, `4.4 KB · video/mp4`, prompt, metadata line, inline video player (`Play`, `Open`, `Share`, `Pin`, `Rename`, `Delete`).
- **Failure path:** provider returned documented failed status with multi-line error; card shows `failed` and one line `The provider rejected that prompt: policy violation Try different words.`
- **Refusal path:** changed key to synthetic `bad-key`; provider returned HTTP 403 `This API key has no video access.`; card shows `refused` and `this video provider key has no video access`.
- **Abliterated mode:** chat card shows `Abliterated mode: video is off and no video provider is called`; Library shows `Library is off in Abliterated mode. Nothing is recorded and nothing is listed.` No provider submit happen for the Abliterated turn (last recorded provider request was the prior refusal submit).
- **Screenshots:** 24 PNGs in `docs/proof-p69/shots/` (8 states x 3 sizes: `missing-key-card`, `progress-card`, `finished-clip`, `library-entry`, `failed-card`, `refused-card`, `abliterated-card`, `abliterated-library`, each at 1280x800, 640x800 and 390x844). Key shots were viewed: missing-key 390x844 shows card and `Open Video Settings`; progress 1280x800 shows queued card and Rook-voice line; finished clip 390x844 shows `<video>` with 0:00 / 0:05 and all three buttons; Library 390x844 shows the video entry and player; Abliterated 390x844 shows the plain off line.

## Unverified

- No live Gemini/Veo or OpenAI/Sora request was made; both platforms were tested against documented JSON shapes and the desktop proof used only the local fake OpenAI-shape server.
- Electron proof used the proof-only plaintext `safeStorage` fallback on keyring-less Xvfb Linux; OS-keyring-backed encryption of `video-settings.json` was not exercised in this environment (same limitation as prior Vault/payment proofs).
- The phone video settings encryption (Android Keystore/VaultCipher), SQLite 25 -> 26 migration, VideoPollWorker durable polling and inline video playback were not run on a device/emulator; only compile, unit tests and source checks. Phone UI screens were not visually captured.
- `turn that picture into a video` source-picture submission is unit-tested at the tool/rules level; no image-to-video live provider upload was tested.

## Release artifacts

CI builds from `main`: `android.yml` (phone tag `v1.62.0`, asset `pocket-agent.apk`) and `desktop.yml` (tag `desktop-v0.46.0`, assets `Rook-Setup-0.46.0.exe` and `Rook-0.46.0-win.zip`). Artifact sizes and sha256 from the completed CI runs (both hosted builds, commit `9ff85558`).

- Phone `pocket-agent.apk` (v1.62.0, versionCode 87): 5,824,205 bytes, sha256 `e926935a75836b3bc7f703959cb324ea7246c68f1e9dff63c561fb1d03786754` (release tag `v1.62.0`, commit `9ff85558`).
- Desktop `Rook-Setup-0.46.0.exe`: 88,171,202 bytes, sha256 `1a7f41d53b90b4ac129dc77475f017e3685cc2f1588c8cc55a47066c85bf4312` (release tag `desktop-v0.46.0`, commit `9ff85558`).
- Desktop `Rook-0.46.0-win.zip`: 122,086,303 bytes, sha256 `267920e8c08680e5792f0bd01684a6ce19072d3373dea6a0446808ebcd6f6ca6` (release tag `desktop-v0.46.0`, commit `9ff85558`).

