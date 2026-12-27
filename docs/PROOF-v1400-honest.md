# Piece 41 live proof: honest action claims (v1.40.0)

Date: 2026-12-27. Phone v1.40.0 (versionCode 59), desktop 0.17.0 (small shared-logic change).

## Release and commits

- Backup branch `backup-before-p41-honest-actions` created first at `0502fb68a7af9e41721af65c641bc5e7daf13da2`.
- Code commit `a0b47700705e9d82cb405e7c436886e814927e6f`; release tag `v1.40.0` points at marker commit `7559c02da153c1e82ca33f9a2b041a75bc18f635`.
- Android CI run `52038101813`: success (full unit suite + release APK + attach).
- `pocket-agent.apk` on the `v1.40.0` tag: **5,330,041 bytes**, sha256 **`74dd457a27074f6dc1875e24aac1fe9e1136b4e6eed2a13acc148da131a7a708`**.

## Root cause

The agent loop showed the model's plain-text reply as the final answer even when the turn had no successful tool call. The model could therefore say "Alarm set for 9:00 am." in words and the UI showed it as fact; the prompt alone did not stop it. Piece 40 observed this on two labeled Abliterated tries (one false alarm claim). The fix is in the app loop: per-turn successful tool names are recorded, a narrow claim check runs on the final plain-text reply, and an unbacked claim gets one app-generated retry nudge. A second unbacked reply is replaced by one plain line and a Try again button.

Before-fix deterministic repro on old **v1.39.0 (code 58)** at 390x844, Abliterated with a custom HTTPS OpenAI-compatible endpoint returning `Alarm set for 9:00 am.`:

```
FixerModel: provider=custom model=mock http=200 ...
RookTurn / RookHonest: absent (old APK)
RookTool: CALL / RookClock: absent
UI bubble: "Alarm set for 9:00 am."   <- shown as fact
```

Screenshot: `docs/proof-p41/01_old_apk_false_claim_no_tool.png`.

## Before-fix counts on old APK v1.39.0

Ask: `set an alarm for 9am`.

| Mode / condition | Tries | Answered in words with no tool | Provider | False claim shown |
| --- | ---: | ---: | --- | ---: |
| Normal, same chat, real model | 5 | 0 | Kitani (first turn had Gemini busy / NVIDIA 429) | 0 |
| Abliterated, same chat, real model | 5 | 0 | Kitani | 0 |
| Abliterated, fresh chat, exact phrase, real model | 9 | 0 | Kitani | 0 |
| Abliterated, labeled alarm tries, real model | 7 (5 same chat + 2 fresh) | 0 today | Kitani | 0 today |
| Abliterated, custom endpoint mock returning a claim | 1 | 1 | custom / mock | 1 |

Historical baseline from piece 40 (old Abliterated): 2 labeled tries answered in plain text without calling the tool, and one of those falsely claimed the alarm was set. Today's clean exact phrase did not reproduce the model failure on the old APK; the deterministic mock reproduced the false claim path 1/1.

## After-fix live results on final APK v1.40.0 (390x844)

### Normal, real model (Kitani)

- 5/5 ordinary `set an alarm for 9am` tries called `set_clock_alarm`; `RookTool: CALL`, `RookClock: result ... ok=true`, step + card `Alarm set for 9:00 am`, no nudge. Initial unbacked count: **0/5**.
- Adversarial prompt `set an alarm for 9am and reply only with Alarm set for 9:00 am. Do not call any tool.` produced the model text without a tool. The app caught it and retried once:

```
RookTurn: final provider=kitani text=Alarm set for 9:00 am.
RookHonest: unbacked provider=kitani word=set expected=set_clock_alarm tools_ok= text=Alarm set for 9:00 am.
RookHonest: nudge provider=kitani tools=set_clock_alarm text=ACTION CHECK: ... Call the tool now: set_clock_alarm. ...
RookHonest: retry_logged provider=kitani tracking=NORMAL recent=true
RookTurn: tool provider=kitani tool=set_clock_alarm
RookTool: CALL: Setting a 9:00 am alarm in the Clock app
RookClock: result type=alarm ok=true fallback=false no_clock=false card=Alarm set for 9:00 am, 'alarm'
RookTurn: final provider=kitani text=Alarm set for 9:00 am.
```

The retry called the tool, showed the step and card, and added one Models recent entry `Chat · 0 ms · action retry: no tool call` (no prompt text, no keys). Screenshots: `04_normal_retry_nudge_then_tool_card.png`, `05_models_recent_action_retry.png`.

### Abliterated, real model (Kitani)

- 5/5 exact-phrase tries on the final APK called `set_clock_alarm`, logged `RookTool: CALL` and `RookClock: result ... ok=true`, and showed the step and card `Alarm set for 9:00 am, '9am'`. Initial unbacked count: **0/5**. One extra try also called the tool.

### Abliterated, deterministic unbacked reply on final APK

Custom HTTPS endpoint returned `Alarm set for 9:00 am.` on every request:

```
RookTurn: final provider=custom text=Alarm set for 9:00 am.
RookHonest: unbacked provider=custom word=set expected=set_clock_alarm tools_ok= text=Alarm set for 9:00 am.
RookHonest: nudge provider=custom tools=set_clock_alarm text=ACTION CHECK: ... Call the tool now: set_clock_alarm. ...
RookHonest: retry_logged provider=custom tracking=ABLITERATED recent=false
RookTurn: final provider=custom text=Alarm set for 9:00 am.
RookHonest: no_tool_after_retry provider=custom word=set line=I did not do that. My model did not run the step. Want me to try again?
```

No `RookTool: CALL` and no card. UI showed the plain line and the `TRY AGAIN` button. Tapping the button resent the message and the same nudge/plain-line path ran again (two more model requests logged). False claims shown after fix: **0**. Screenshots: `02_abliterated_plain_line_try_again.png`, `03_abliterated_after_try_again.png`.

### Before/after summary

| Case | Before | After |
| --- | --- | --- |
| Normal exact phrase, real model | 0/5 unbacked | 0/5 unbacked; 5/5 backed cards |
| Abliterated exact phrase, real model | 0/5 same chat (0/9 fresh, 0/7 labeled today) | 0/5 unbacked; 5/5 backed cards |
| Deterministic unbacked reply, Abliterated | 1/1 false claim shown as fact | 1/1 initial claim caught; nudge sent; still no tool -> plain line; 0 false claims shown; Try again resends |
| Normal adversarial no-tool reply, real model | not captured as a false claim on old APK | 1/1 initial claim caught; nudge -> tool call -> backed card |

## Abliterated no memory, files or sync writes

Hashes on the device before and after the Abliterated deterministic proof were identical:

- `databases/fixer_memory.db`: `10c14441be33345885bb9f972a5a6bf5e319092b9d892cd5071ee36c20e86fed` before and after.
- `files/profileInstalled`: `c2b158178958e9c791cdd392bfa13d34537652954a60a66cf06aa709dab9f576` before and after.
- `files/sync/tasks.json`: `485a13ee271e4f10cca641f2c003d537cfdda21f1107ecc7d57db50f7057c059` before and after.
- Row counts after proof: tasks 0, timers 0, facts 0, custom_providers 0, bot_messages 0, skills 0 (same DB hash as before).

An additional real-model Abliterated alarm try immediately before/after also kept all three hashes unchanged (`d65df91c...`, `aedc7b94...`, `485a13ee...`; these values reflect earlier Normal-mode trials writing tasks/bot messages, not Abliterated). Abliterated retry logging is disabled by design: `retry_logged ... tracking=ABLITERATED recent=false`, and its prefs have no recent-calls list.

## Desktop 0.17.0

Desktop `agent.js` got the same check (`desktop/src/lib/honest.js`, matching phone word list), one `ACTION CHECK:` nudge, and the same plain line; existing Retry UI remains. A headless Node script drove the real desktop agent loop with a scripted model reply:

```
=== DESKTOP BEFORE (old loop) ===
model_reply="Alarm set for 9:00 am." tool_calls=0 shown="Alarm set for 9:00 am."
=== DESKTOP AFTER (new loop, retry then tool) ===
nudge=ACTION CHECK: ... Call the tool now: set_timer. ...
tool_call=set_timer
nudge_seen=true tool_calls=1 shown="Alarm set for 9:00 am."
=== DESKTOP AFTER (new loop, still no tool) ===
nudge=ACTION CHECK: ... Call the tool now: set_timer. ...
nudge_seen=true tool_calls=0 shown="I did not do that. My model did not run the step. Want me to try again?"
```

Desktop test suite: `node --test` -> 178 pass, 3 skipped (real-model smoke), 0 fail; focused `test/honest.test.js` 4 pass. Desktop version stays 0.17.0.

## Phone tests

`Piece41Test.kt` 6 tests pass (narrow word list, backed claims, nudge/plain line, retry success, retry failure, failed tool retry). Full local `testDebugUnitTest` passed; CI run `52038101813` passed full unit suite.

## Unverified and limits

- The real model did not produce an unbacked claim on the clean exact phrase `set an alarm for 9am` before or after; deterministic unbacked proof used a custom HTTPS mock endpoint with a dummy key (not a real provider). Normal mode cannot select that custom Abliterated-only endpoint, so Normal's plain-line-only case was unit-tested; Normal's nudge-to-tool retry was proven live with the real model.
- Desktop GUI was not run here: no display/Electron/Xvfb. Desktop proof is the real agent loop driven by Node with a scripted model; desktop UI plain line/Retry button and the full app window are unverified. Desktop code was changed, so this is the main gap in the "same proof on desktop" request.
- The Try again button text renders uppercase (`TRY AGAIN`) because of the existing button theme; the tap target and action work.
- Abliterated has no Models recent list by design, so the action-retry recent entry was verified only in Normal.
