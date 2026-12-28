# Piece 69c proof report - no raw markers or tool text in chat

Date: 2026-12-28. Baseline `69faa841ca345c3cec9655061c9e8f4db1484204`; backup branch `backup-before-p69c-rawleak` was cut from `origin/main` first (local and remote at `69faa84`). Phone 1.64.0 (versionCode 89), desktop 0.48.0.

Corbin's reports on 2026-12-28:
1. "it didnt offer to save skill it just printed that" - Rook's reply contained the raw line `OFFER_SKILL: yes`.
2. "can you generate a picture of a fedex postage label" - Rook said "done" and printed the raw call `make_image({ "prompt": "a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail" })` instead of showing the picture.

## Root cause

The model wrote its control marker and tool call as plain text inside the reply. Both parsers (`desktop/src/lib/agent.js` `parseReply` and phone `Agent.kt` `parseReply`) only handled JSON `{"tool": ...}` / `{"final": ...}` objects and a line-start `OFFER_SKILL:` line. Raw function-call prose like `make_image({...})` and `run_command(...)` was not matched, and an inline, bulleted or Markdown-wrapped `OFFER_SKILL: yes` was not removed. The parser therefore returned that text as the final answer and the renderer/chat adapter showed it as plain chat text. It was not the renderer dropping an existing card: the desktop turn never became a `Tool` call, so `make_image` did not run. Phone already had an image pre-classifier for simple picture requests, but the same parser gap existed in its ordinary agent turns, final answers and step notes; the skill chip and long-press Save as skill action already existed, but the leaked marker never produced a parsed `offerSkill` flag.

## What changed

- **Shared parse-layer cleaner (same rules on desktop and phone)**
  - Fresh `desktop/src/lib/clean-text.js` and `app/src/main/java/com/corbin/pocketagent/CleanText.kt`. One cleaner handles every surface.
  - Strips `OFFER_SKILL` anywhere (line start, inline, bullet, backticks, bold/Markdown) and still reports `offerSkill: true` for `yes`/`true`/`1`. Also strips other ALL_CAPS boolean control lines and internal `PARTIAL:` prefixes.
  - Parses raw `make_image({...})`, `run_command({...})`, `make_image: {...}`, `make_image {...}`, and `<function=make_image>{...}</function>` / `<parameter=...>` text into real `Tool` calls when the tool is known and the arguments parse. Valid raw calls run silently; stray raw call text and loose JSON argument objects are removed from visible text.
  - Cleans step notes, thinking lines and final answers through the same cleaner so raw tool names, JSON or markers never show in a step bubble.
- **Parser wiring**
  - Desktop `desktop/src/lib/agent.js`: `parseReply`, `toReply`, `splitOffer`, `visibleAnswer` use `CleanText`; a raw `make_image` reply becomes a `Tool` call. `desktop/src/lib/steps.js`: `cleanNote`, `thinkingOf` use it; added `make_image`/`make_video` to tool words; failed `make_image` note/result line is the plain line `the picture did not work` / `The picture did not work.`
  - Phone `app/src/main/java/com/corbin/pocketagent/Agent.kt`: `parseReply`, `toReply`, `splitOffer`, `plainAnswer`, `visibleAnswer`, final_answer handling use `CleanText`; `app/src/main/java/com/corbin/pocketagent/StepRules.kt`: `cleanNote`, `thinkingLine`, tool words and failed `make_image` note/result line mirror desktop.
- **Skill offer action**
  - The existing prefilled Save as skill dialog and Grok Bot style long-press menu already existed. With the marker now parsed anywhere, the chip appears under a reusable step-by-step method and the long-press menu offers Save as skill; Abliterated and plain chat still get no offer. Made the chip text itself tappable on both platforms (`desktop/src/renderer/app.js`, `ChatAdapter.kt`), in addition to the Save button, and it opens the same prefilled dialog.
- **Image request result**
  - A raw `make_image` request now executes the real image path: a real image card with a thumbnail is added and the final line is plain (`Here is the FedEx postage label.` in the proof; no tool name or JSON). On failure the step note/result and final reply are one plain line saying the picture did not work.
- **Prompt side**
  - `desktop/src/lib/prompt.js` and phone `AgentPrompt.SYSTEM` both state the same rule: `OFFER_SKILL` is internal control text for the app and must never be written as visible prose, in a sentence, in Markdown or inside a code fence; write it only as the separate last line. Never type raw tool-call text like `make_image({...})` or `run_command(...)` as prose. Regression rule: if `OFFER_SKILL` lands in prose, the app still strips it and still treats `OFFER_SKILL: yes` as an offer; raw tool calls are removed at the parse layer and valid calls run silently. Abliterated prompts still forbid any skill offer.
- **Release notes and versions**
  - `app/build.gradle.kts`: versionCode 88 -> 89, versionName 1.63.0 -> 1.64.0. `desktop/package.json` and `desktop/package-lock.json`: 0.47.0 -> 0.48.0. `CHANGELOG.md`, `ReleaseNotes.kt` and `desktop/src/lib/whats-new.js` carry the 1.64.0 / 0.48.0 notes. Existing version assertions updated (`Piece62/66/67/69Test.kt`, `models-center.test.js`, `own-email.test.js`).

## Unit tests

- Desktop: `cd desktop && npm test` -> 432 tests, 429 pass, 3 skipped, 0 fail. New `desktop/test/piece69c.test.js` feeds `OFFER_SKILL: yes` (line, inline, bullet, bold), `OFFER_SKILL: no`, raw `make_image({...})`, `run_command({...})`, space/colon forms, function tags and loose JSON arguments; asserts clean text, `offerSkill`, real `Tool` calls, real saved image file/card callback through `Agent.run`, step-note cleaning, failed image plain line, and the offer rule (reusable method only, never chat, never Abliterated).
- Phone: full `gradle -p app testDebugUnitTest --offline` -> 659 tests in 78 classes, 0 failures, 0 errors, 0 skipped. New `Piece69cTest.kt` covers the same marker forms and raw call forms, loose JSON and step cleaning, parsed offer driving the chip/long-press menu on a method, no offer on chat or Abliterated, and both prompt rules.
- Focused mobile run also passed for `Piece69cTest` before the full suite.

## Real desktop UI proof (Electron)

Environment: Electron built from a copied app (`/tmp/p69_proof_app`, proof-only patches: `ROOK_SCRIPT_MODEL_BASE` scripted model endpoint, `safeStorage.setUsePlainTextEncryption(true)` because Xvfb Linux has no keyring, `proof:resize` IPC for exact sizes, `ROOK_PROOF_IMAGE_PATH` local picture bytes for the image tool), Xvfb `:99`, isolated app data `/tmp/p69c_config` and home `/tmp/p69c_home`. Scripted local chat model only (`docs/proof-p69c/scripted-model.js` on `127.0.0.1:9586`), which deliberately emits the same raw `OFFER_SKILL: yes` and raw `make_image({...})` prose as the reports. No live model or image service was called; the image card used local picture bytes (`docs/proof-p69c/fedex-label.png`), and the failure case made the local image bytes throw a real HTTP 500-style error. Driver: `docs/proof-p69c/drive_desktop.js`; raw result `docs/proof-p69c/desktop-result.json`. All 12 DOM checks passed.

Screenshots in `docs/proof-p69c/shots/`:

- **(a) Image request -> real image card, no JSON:** `image-card-1280x800.png`, `image-card-390x844.png`. User asked `can you generate a picture of a fedex postage label`; the scripted model returned `done` plus the raw `make_image({...})` call. The app stripped/parsed it, ran `make_image`, showed a real image card with a thumbnail and `Open`, and the plain reply `Here is the FedEx postage label.` No `make_image`, prompt JSON or marker appears in chat. Extra failure proof `image-failure-1280x800.png`: local image service threw; step note `the picture did not work...` and one plain final line `The picture did not work.`
- **(b) Step-by-step reply -> chip + long-press menu + prefilled dialog:** `skill-chip-1280x800.png` shows the clean four-step method with no `OFFER_SKILL` line and the green `Save this as a skill? Save No` chip. `skill-dialog-1280x800.png` shows the existing prefilled Save as skill dialog opened by tapping the chip (name from the user ask, steps from the reply). `skill-menu-1280x800.png` shows the long-press menu with `Save as skill`, `Save result`, `Share`, `Copy`, `Delete`.
- **(c) Normal chit-chat -> no offer:** `normal-chat-1280x800.png`. `What is the capital of France?` -> `The capital of France is Paris.` No chip was added (offer count stayed 0 for the turn).
- **(d) Abliterated -> no offer:** `abliterated-no-offer-1280x800.png` and `abliterated-menu-1280x800.png`. In Abliterated mode the scripted model returned the same four-step method with `OFFER_SKILL: yes`; the marker was stripped, the text is clean, no chip appears, and the long-press menu has only `Copy` and `Delete` (no `Save as skill`).

## What is not verified

- Phone UI was not run on a device or emulator; phone layout/adapter/parser/step rules are verified by source review, compilation and the full JVM unit suite (659 tests). No phone screenshots were taken because no Android runtime/emulator is available here.
- The live Pollinations image service and a live chat model were not exercised in the Electron proof; only the real image tool/card path with local picture bytes and a scripted model were used. The unit tests cover the tool/card callback and failure path, and the desktop suite includes the existing live-image smoke test in CI.
- Desktop proof ran in Xvfb with the proof-only build; real Windows/macOS window chrome was not exercised here.
- Long-press touch gesture timing was triggered with the contextmenu path in the proof; the same `openBubbleMenu` action is covered by the renderer code and unit checks.

## Release artifacts

CI builds from `main`: `android.yml` (phone tag `v1.64.0`, asset `pocket-agent.apk`, run 52313677979) and `desktop.yml` (tag `desktop-v0.48.0`, assets `Rook-Setup-0.48.0.exe` and `Rook-0.48.0-win.zip`, run 52313677729). Both hosted builds succeeded; artifact sizes and sha256 from the completed CI runs (commit `1103d037`).

- Phone `pocket-agent.apk` (v1.64.0, versionCode 89): 5,831,157 bytes, sha256 `9ba8e47bdd624dc77f49ff2204a383745b963e8e9b710ccf34508ebfffa9d3fc` (release tag `v1.64.0`, commit `1103d037`).
- Desktop `Rook-Setup-0.48.0.exe`: 88,173,468 bytes, sha256 `f336f399b9a7b20b79aa253a88bdf25c0a96417b2896601dd304aa1629bdea85` (release tag `desktop-v0.48.0`, commit `1103d037`).
- Desktop `Rook-0.48.0-win.zip`: 122,089,402 bytes, sha256 `86271640d8038ccd546073dffa5a268e3157e7e68f4203efbd40118df930b1e7` (release tag `desktop-v0.48.0`, commit `1103d037`).

