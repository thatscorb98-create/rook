# Piece 38 proof — reliable model fallback, provider health and Models screen (phone v1.37.0)

- Release tag: `v1.37.0` (phone versionName `1.37.0`, versionCode `56`). Desktop left at `0.17.0` (no desktop change).
- Final APK: `pocket-agent.apk`, **5,289,461 bytes**, sha256 **`1962039b7ee509022c35fcb313f34b716ea1796dd061c4080ef1a2b64d467bd5`**.
- Backup branch: `backup-before-p38-models` at `11cd785db1f09e5e1390e57fea1f9e4cb7950a50` (before piece 38).
- Code commit: `f675c98009bb542e02c6de7e2902644287f00bed` ("Piece 38: bounded model failover, provider health and Models screen").
- Final Android CI run: **`52020121617`** — success (full unit suite passed and release APK built/attached to `v1.37.0`). The APK was downloaded from the release, installed over v1.36.0 with `adb install -r` (data kept), and the emulator reports versionName `1.37.0`, versionCode `56`.
- Focused local run passed `Piece38Test` and the updated `Piece26Test` before the build. The local full unit command was not repeated after the focused pass because it exceeds the 5-minute command cap here; the full suite result is from CI run `52020121617`.
- Emulator: `emulator-5554`, logical 390x844 (override 780x1688 at density 320), API 35. Screenshots are in `docs/proof-p38/`.
- No provider stub was used for the live proof. All three providers were real built-in endpoints. The real outage was present on the emulator: Gemini returned HTTP 429 quota errors and NVIDIA returned HTTP 429 "Too Many Requests" at the time of the proof.

## What passed live on the final APK

1. **Real 429 outage on two providers, turn still finished on the third.**
   - Sent in Normal chat: `Say good morning to thex team in six words.`
   - `logcat -s FixerModel` showed real calls: Gemini HTTP **429** (attempt 1, 726 ms), Gemini HTTP **429** (attempt 2, 182 ms), NVIDIA HTTP **429** (attempt 1, 817 ms), NVIDIA HTTP **429** (attempt 2, 119 ms), then Kitani HTTP **200** (1954 ms) and `using provider=kitani`.
   - The chat showed the two plain step lines **`Gemini is busy, trying another model`** and **`NVIDIA is busy, trying another model`**, then the answer `Good morning team, Scout says hello.` No user action was needed and the turn did not fail. Screenshot: `01_real_429_turn_fallback.png`.
2. **Models screen with real status.**
   - Settings has a new **Models** row (`02_settings_models_row.png`), opening the Models screen.
   - After the turn above, the screen showed real data: `Next try order: Kitani → Gemini → NVIDIA` (both quota-failed providers in cooldown went last, none removed); Gemini **Out of quota**, last answer never, average latency —, failed today 2, cooling down 4 min left; NVIDIA **Out of quota**, last answer never, average latency —, failed today 2, cooling down 4 min left; Kitani **Working**, last answer 1 min ago, average latency 2.0 s, failed today 0. Above the recent list was a real chat entry: `22:53:12 Kitani · Chat · 2.0 s · answered`. Screenshot: `03_models_screen_before_test.png`.
3. **Real Test models run.**
   - Tapped **Test models**. `logcat` showed one small real prompt to each provider: Gemini HTTP **429** 642 ms, NVIDIA HTTP **429** 780 ms, Kitani HTTP **200** 1369 ms.
   - The screen showed `Test: Failed: busy or rate limited. It is out of quota or rate limited. Try again later.` for Gemini and NVIDIA (failed today 3 each, cooling down 5 min left) and `Test: Answered in 1.4 s` for Kitani (last answer just now, average latency 1.7 s, failed today 0). Screenshot: `04_models_test_results.png`.
4. **Recent calls list with real entries.**
   - The Recent calls section showed the last calls newest first with time, provider, purpose, latency and outcome, and no prompt text or keys: `22:55:03 Kitani · Test models · 1.4 s · answered`, `22:55:01 NVIDIA · Test models · 781 ms · busy or rate limited`, `22:55:00 Gemini · Test models · 645 ms · busy or rate limited`, then the earlier chat attempts (`22:53:12 Kitani Chat 2.0 s answered`, `22:53:10 NVIDIA Chat 165 ms busy or rate limited`, and the other Gemini/NVIDIA retry entries). Eight entries existed in total and all eight were shown. Screenshot: `05_recent_calls_list.png`.
5. **Abliterated shows `Models: off` and records nothing on the Normal side.**
   - Switched to Abliterated; Settings shows the Models row as **`Models: off`** (`06_abliterated_settings_models_off.png`). Tapping it opens the dark-red Models screen with **`Models: off`** and the plain note that Abliterated uses its own model only and no model health, tests or recent calls are recorded there (`07_abliterated_models_off.png`).
   - Sent `Reply with the single word pong.` in Abliterated. `logcat` showed only `provider=kitani ... http=200 ms=1369` and the answer was `pong` (`08_abliterated_chat_own_model.png`); no normal provider was called.
   - Returned to Normal and opened Models again (`09_normal_models_after_abliterated_unchanged.png`): Kitani still showed last answer `2 min ago` (not just now), average latency still 1.7 s, failed today still 0, and the top recent call was still `22:55:03 Kitani · Test models · 1.4 s · answered`. The Abliterated call added nothing to Normal health or recent calls.

## Passed only in unit tests

`app/src/test/java/com/corbin/pocketagent/Piece38Test.kt` (7 tests) and updated `Piece26Test.kt` passed locally and in CI run `52020121617`:
- **Retry order and single retry:** Gemini 429 is tried twice, then NVIDIA answers the same turn; one switch line `Gemini is busy, trying another model`; plain answer returned.
- **All providers fail:** each provider is tried exactly twice (Gemini, Gemini, NVIDIA, NVIDIA, Kitani, Kitani), two switch lines, and the result is one plain line starting `No model could answer right now.` and ending `Wait a minute and try again.` with no HTTP code, JSON or `Model call failed`.
- **Cooldown ordering:** providers in cooldown go last and are never removed (Gemini+NVIDIA cooling → Kitani, Gemini, NVIDIA; only Gemini cooling → NVIDIA, Kitani, Gemini; all cooling → full three-provider chain); a healthy chosen provider stays first; a cooling chosen provider goes last.
- **Health record rules:** not checked → out of quota after a 429 → cooldown starts after two failures in a row (5 minutes); failed-today resets on a new day; success clears streak and cooldown and sets Working; average latency is computed from successes; busy (503) shows Busy; plain test error line has no raw code.
- **No loop across tool steps plus long-chain fallback:** Gemini is remembered as failed after its first try (only 2 attempts total across the turn), NVIDIA handles two tool steps, then when NVIDIA fails at the step-budget final call (`finalNow`) the final answer still falls back to Kitani.
- **Slow provider timeout:** with a short test timeout, a hanging Gemini call is cancelled once, uses its provider budget, and NVIDIA answers immediately with the plain switch line. This timeout case used a controlled slow test double because the real providers did not hang during live proof; no live provider was stubbed.
- **Abliterated isolation:** with only its own endpoint and `ModelTracking.ABLITERATED`, only Kitani is called (twice, no other provider), no switch line, plain final line; usage tracking is off for Abliterated and Normal/Abliterated use different health preference files.

## Unverified or not done, and why

- **A real hard timeout was not produced live.** Gemini and NVIDIA returned real 429s in under a second and Kitani answered in about 2 s, so no real call reached the 45 s per-provider budget. The timeout path is covered by the unit test above. A fast retryable failure (429/5xx/empty/connection) retries the same provider once; a timeout consumes that provider's whole 45 s budget, so the next provider starts instead of waiting a second 45 s on the same slow provider.
- **Cooldown expiry after 5 minutes** was not waited out live. Live showed the reordered chain while cooldown was active and the countdown; expiry/reset after a later success is covered by health-rule unit tests.
- **All-providers-fail final chat line** was not produced live because Kitani was working; it is covered by unit tests (`turnFailsOnlyWhenAllProvidersFailWithOnePlainLine`, `everyModelFailsEndsWithOnePlainLineAndNoRawDump`). The raw `Model call failed: ...` path in the group screen was replaced with the plain line; that specific catch path was not triggered live because the group turn path returned normally.
- **Multi-step tool chain fallback (`finalNow`)** was unit-tested, not live: the live turn was a single final answer.
- **Abliterated's own cooldown record file** was not read directly on the emulator. Live verified the dark-red `Models: off` screens, the Abliterated Kitani-only call, and that Normal health/recent calls did not change after an Abliterated call; the separate preference file and tracking flag are unit-tested.
- **Direct non-Agent model callers** that keep their existing direct paths (Automation compare, DeviceTools vision/document summarize, image prompt check) were not moved onto the new health/recent recording and are not shown in Models; chat, groups, jobs, routines, triggers, laptop runs, helpers and Test models use the shared call path. These direct paths were not live-exercised this piece.
- **Desktop left at 0.17.0.** No desktop Models screen or health record was added because there is no Electron runtime here to verify a desktop change safely.
- **Model wording:** the Test models failure line for quota reads `Failed: busy or rate limited. It is out of quota or rate limited. Try again later.` It is plain and has no raw code, but the wording repeats "rate limited"; left as-is rather than rebuild the release for cosmetic text.
