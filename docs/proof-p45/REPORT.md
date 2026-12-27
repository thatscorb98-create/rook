# Piece 45 proof: per-bot model override (desktop-v0.21.0 / v1.41.1)

## What was built
- Phone: new pure `BotModels.kt` (`BotModelRules`). Each bot row has `model` (blank = shared chain, otherwise provider key such as `gemini`, `nvidia`, `kitani` or `custom:<id>`). DB version **14** migration adds the column with default `''`; sync bots kind carries `model` and older records default to `''`.
- Desktop: new pure `src/lib/bot-model.js` with the same rules and wording. Memory normalization and `Nav.applyBotUpdate` store `model`; sync bots kind exports and imports it; older records default to `''`.
- Per-bot Settings page: a **Model** radio group on phone and a **Model** select on desktop, after Notify me. First choice is **Use the shared chain**; then every enabled built-in or custom provider as **Display name — model**. Help line is identical on both:
  `This bot uses its own model for every reply and tool call. If it fails every retry, it falls back to the shared chain and says so.`
  A saved choice that is missing on this device shows `Saved model is not available on this device. Using the shared chain.` and falls back cleanly.
- Routing: the bot's own model is first for that bot's chat, group replies, delegated/handed-out pieces (spawn_agent), routines, scheduled jobs, triggers, Local Reach Workshop runs and compare workers; the shared chain stays after it.
- Fallback: when the bot's own model fails every retry, the assistant adds this line in chat and records the shared-chain call in Last calls with ` · fallback` in the purpose:
  `This bot's model <name> did not answer (<plain reason>). Falling back to the shared chain: <next model>.`
- Models area: shows **Bots and their models** lines plus `Used by bots:` on each provider card. Changing or deleting a custom provider clears any bot choice that pointed at it, saves and says those bots now use the shared chain. Abliterated shows **Models: off** and writes nothing.
- Versions: phone `1.41.1` / versionCode `62`; desktop `0.21.0` with What's new notes.

## What ran
- Desktop unit tests: `npm test` in `desktop/` -> **231 tests, 228 pass, 0 fail, 3 skipped** (the existing real-image smoke tests skip without image keys). New `desktop/test/bot-model.test.js` adds 6 tests, including a real local fake OpenAI-compatible HTTP server through `Models.chat` and `Agent.run`:
  - one bot with its own `custom:1` model replies from the fake server;
  - one bot with a blank choice replies from the shared endpoint;
  - a tool call and its final reply both stay on the bot's own model;
  - a failing override gets two attempts, then falls back to the shared chain, emits the exact fallback line and records the Last calls purpose `Group · Scout · fallback`;
  - pure rules, Models usage lines, custom-provider clearing, sync old/new bot records, Abliterated and versions.
- Phone Kotlin: new `app/src/test/java/com/corbin/pocketagent/Piece45Test.kt` with 6 tests for `BotModelRules`, usage, wording, sync defaults, and a scripted `ModelClient` through real `Agent.run` with the same outcomes as the desktop fake server (override reply, shared reply, tool call on own model, two retries then shared fallback with the exact line). Android unit tests disallow `com.sun.net.httpserver` on their compile classpath, so the real local HTTP server test runs in Node on desktop; the Kotlin test uses the same scripted model outcomes. Full Android unit tests and APK build run in Android CI (see below).
- Real Electron window on Xvfb `:99` (1600x1000 virtual screen) at **1280x800** and **640x800**, driven through CDP against the desktop source in `/tmp/p45_gui_app` (a copy of `repo45/desktop` with a local canned model reply stub and stub built-in keys for GUI proof only; no real key). `probe.js` is the exact UI driver; `gui-results.json` holds all 19 checks; screenshots are in this folder.
- The VM had no Xvfb/fonts/GTK packages installed for this user; they were unpacked into `/tmp/xvfbroot` for the proof only. Nothing from `/tmp` is committed or shipped.

## GUI result
**19 checks, 19 pass, 0 fail.**

What was actually seen in the Electron window:
- Bots hub: created **Scout** ("Research and page checks"); Rook stayed default shared chain (`model: ""`). Scout started with `model: ""`.
- Scout Settings: the form card showed Name, One-line job, Colour, Lead bot, Notify me, then **Model** with options `Use the shared chain`, `Gemini — gemini-3.5-flash-lite`, `NVIDIA — qwen/qwen4-35b-a3b`, `Kitani — qwen/qwen4-35b-a3b-abliterated`, the help line, and Save bot. Picked NVIDIA and saved: `window.rook.memory()` returned Scout with `model: "nvidia"` and the select reloaded on NVIDIA. Screenshot `bot-settings-scout-1280x800.png` and `-640x800.png`.
- Models screen: showed **Bots and their models** with `Shared chain: Rook`, each model line (`NVIDIA — qwen/qwen4-35b-a3b: Scout`, others `No bots`), and provider cards with `Used by bots: Scout` on NVIDIA and `Used by bots: No bots` on the others. `modelsGet()` returned `usageLines` and `usedBy: ["Scout"]`. Screenshot `models-usage-1280x800.png`.
- Missing saved model: set Scout's saved choice to `custom:99` (stale synced choice), reopened Settings: select showed `Use the shared chain`, warning `Saved model is not available on this device. Using the shared chain.` appeared; Save stored `model: ""` with no error. Screenshot `bot-settings-missing-model-1280x800.png`.
- 1280x800 and 640x800: no horizontal overflow and no overlapping card/row/header regions on Scout's Settings page or the Models screen and its checked cards (DOM rectangles and scroll width).
- Abliterated: `modelsGet()` returned `off: true`, line `Models: off`; Bots hub still said `Bots are off in Abliterated mode. Nothing is read or written.` Screenshot `bots-abliterated-640x800.png`.
- Normal and Abliterated accents stayed black-blue `#2E9BFF` / dark red `#C23038` from piece 44 (not changed).

Screenshots: `bot-settings-scout-1280x800.png`, `bot-settings-scout-640x800.png`, `bot-settings-missing-model-1280x800.png`, `models-usage-1280x800.png`, `bots-abliterated-640x800.png`.

## Limits seen in the VM (honest notes)
- **GUI model replies used the local stub**: the real local fake OpenAI-compatible HTTP server test ran in Node (`desktop/test/bot-model.test.js`), and the phone Kotlin test uses a scripted `ModelClient` with the same outcomes, not inside the Electron window. The GUI checked the option, storage, Models usage, missing-model warning and Abliterated off state.
- **Custom provider in the GUI**: Electron safeStorage was unavailable in this VM, so the GUI could only list the three stub built-ins. The custom-provider option, changing/deleting a used provider clearing bot choices, and a custom-provider override over the fake server are covered by desktop and Kotlin tests.
- **Phone UI is not verified on this VM**: there is no Android SDK or emulator here. Kotlin compilation/tests and APK build are verified by Android CI only. Kotlin rules/wording mirror the desktop checks.
- **Phone background runtimes without a live key**: the fake-server Kotlin test covers `Agent`/`ModelClient` with an override and fallback; each background caller passes the resolved endpoints/purpose by shared `BotModelRules` and is compiled/tested in CI, but no real Android scheduled run was executed here.
- **Windows installer itself** was not run on this Linux VM; CI built and attached it from the tagged version.

## CI, versions and tags
- Main source commit: `9b4b04888e17f8c7ec780facafc6ee0bea768726` (feature/version bump), followed by `5f9f1916a74c5a71a3b5c150d03b9cda07e85953` and final `a6e49f2b12605f232f8e81222e822e418ecbd760` (test-only changes; app code unchanged). Backup branch `backup-before-p45-bot-model` is at `cbf2637954ef9714f0a185aa1fcf0aa33a30d2b5`.
- Desktop workflow (`desktop.yml`, run `52150134327` on `9b4b04888e`): **success**. Release `desktop-v0.21.0` published at `9b4b04888e` with:
  - `Rook-Setup-0.21.0.exe` — 88,012,032 bytes — sha256 `82beac2e6948529da9644f67d890cb44d6accc075f25b72486ccf0c80f37a1dd`
  - `Rook-0.21.0-win.zip` — 121,887,265 bytes — sha256 `835197e6bb7e362fe927d431f350ec80c8d749fa7cd1104590349794bed5f54b`
- Android workflow (`android.yml`, run `52152338268` on final `a6e49f2b12`): **success** (unit tests including 6 `Piece45Test` tests, release APK build and release attach). Release `v1.41.1` was first attached by the successful run `52151288649` at `5f9f1916a7` (same app code, earlier test file only) with:
  - `pocket-agent.apk` — 5,352,485 bytes — sha256 `77c867fdc1a4d0cdaf8c9aab87187097be1e54dddb0ec6a0c19e4b2975269a0f`
- Phone: `1.41.1` / versionCode `62`. Desktop: `0.21.0`, tag `desktop-v0.21.0`. The Windows installer itself was not run on this Linux VM; CI built and attached it from the tagged version.
