# Piece 39 proof — add your own OpenAI-compatible model provider (phone v1.38.0)

- Release tag: `v1.38.0` (phone versionName `1.38.0`, versionCode `57`). Desktop left untouched at `0.17.0`.
- Final APK: `pocket-agent.apk`, **5,304,365 bytes**, sha256 **`1805a72b4189f265761c0b99e99b81a83f0153f576a10e469ee2efa9ce774b6a`**.
- Release URL: <https://github.com/thatscorb98-create/rook/releases/download/v1.38.0/pocket-agent.apk>
- Backup branch: `backup-before-p39-providers` at `df49c8aa8b6c6503e438340f8ec34441a6b290bc` (before piece 39).
- Code commit: `39b4218da61f90c8d4bbde0185ef5d662b932fa2` ("Piece 39: encrypted custom model providers and Models add flow").
- Marker commit: `0e1a77b90e44d0f6db07663e9612758e6fd7d272` (temporary `.p39-marker` to trigger the release build; removed by the docs cleanup commit).
- Final Android CI run: **`52023808054`** — success (full unit suite passed, release APK built and attached to `v1.38.0`). The release APK was downloaded, installed over the previous version with data kept, and the emulator reports versionName `1.38.0`, versionCode `57`.
- Emulator: `emulator-5554`, logical 390x844 (override 780x1688 at density 320), API 35. Screenshots are in `docs/proof-p39/`.
- **Live provider endpoint was local, not a third-party provider.** No free third-party provider key was reachable in this workspace, so the live proof used a real local OpenAI-compatible HTTPS stub server on the host (`https://10.0.2.2:8443/v1`, model `local-proof-model`, local dummy key `sk-local-proof-9f3a2c7d`). The stub only answers `POST /v1/chat/completions` with `stream:false` and returns a fixed answer. **No real third-party provider was added.** To let the emulator app reach the host HTTPS stub, the stub's test CA was mounted into the emulator's own system CA store (emulator-only; no app trust/security setting changed) and the stub was stopped after proof.

## What passed live on the final APK

1. **Add provider form and real Test.**
   - Models screen has **Add provider** (`01_models_with_add_provider.png`). The form has only Name, Base URL (https only), Model name and API key (`02_add_provider_form_empty.png`).
   - Filled `Local proof provider`, `https://10.0.2.2:8443/v1`, `local-proof-model`, and the local proof key. Tapped **Test**.
   - The form showed **`Answered in 0.5 s`**. `logcat -s FixerModel` showed `provider=custom:draft model=local-proof-model http=200 ms=539 request=POST /v1/chat/completions ... stream=false`, with no key. The stub request log showed `{"path": "/v1/chat/completions", "model": "local-proof-model", "stream": false, "auth_present": true}`. Screenshot: `03_add_provider_test_answered.png`.
2. **Save, masked key and default chain position.**
   - Tapped **Save**. Models showed `Next try order: Gemini → NVIDIA → Kitani → Local proof provider` (`04_custom_provider_saved_card.png`).
   - The custom card showed `Custom provider`, model, base URL, `Key: ••••2c7d`, last answer, average latency, failed today and controls `Turn off`, `Up`, `Down`, `Edit`, `Delete`.
3. **Reorder to the top.**
   - Tapped **Up** three times. Models showed `Local proof provider → Gemini → NVIDIA → Kitani`, with the custom card first. Screenshot: `05_custom_provider_reordered_to_top.png`.
4. **Real chat turn answered through the custom provider.**
   - Sent in Normal chat: `Say one short sentence about this proof.`
   - The chat answer was **`This answer came from the local proof provider.`** `logcat -s FixerModel` showed `provider=custom:1 model=local-proof-model http=200 ms=521 request=POST /v1/chat/completions ... stream=false` and `using provider=custom:1 model=local-proof-model`. The stub log recorded the same path, model, `stream:false` and `auth_present:true`. Screenshot: `06_chat_answered_by_custom_provider.png`.
5. **Status dot and recent calls update like built-ins.**
   - Models showed the custom card with green dot and **Working**, `Last answer: just now`, `Average latency: 525 ms`, `Failed today: 0`, key still masked (`07_custom_provider_working_dot.png`).
   - Recent calls showed `23:28:18  Local proof provider` / `Chat · 525 ms · answered` at the top, with no prompt text and no key (`08_recent_calls_custom_provider.png`).
6. **Key encryption at rest and zero key hits.**
   - Pulled `/data/data/com.corbin.pocketagent/databases/fixer_memory.db` while the provider was saved. The `custom_providers` row held `key_enc` with length 68 and prefix `IhkDY8Iymd` (ciphertext only, not the key); DB `user_version` = 12.
   - Grep for `sk-local-proof-9f3a2c7d`: DB bytes **0 hits**, app data directory **0 hits**, `logcat -d` **0 hits**.
7. **Delete and chain back to built-ins.**
   - Tapped **Delete**; confirm dialog read `Delete Local proof provider?` / `Rook stops using this provider and its saved key. Past recent calls stay in the list.` Tapped **DELETE**.
   - Models showed `Next try order: Gemini → NVIDIA → Kitani` and no custom card; the past recent entry stayed in the list as stated in the dialog (`09_custom_provider_deleted_chain_builtins.png`).
   - After delete, the DB had `0` rows in `custom_providers`; grep for the key was again **0 hits** in DB, app data and logcat.
   - The next Normal turn tried only built-ins: Gemini HTTP 429 (2 attempts), NVIDIA HTTP 429 (2 attempts), then Kitani HTTP 200 (`using provider=kitani`), with switch lines for Gemini and NVIDIA. That turn then entered a Kitani tool step and did not finish within the wait window; a later clean final chat answer after delete was not captured, so no final-answer claim is made here.
8. **Abliterated unchanged.**
   - Switched to Abliterated and opened Models: dark-red screen showing **`Models: off`** and `Abliterated mode uses its own model only. No model health, tests or recent calls are recorded here.` No Add provider button, no custom card. Screenshot: `10_abliterated_models_off.png`.
   - Desktop was not changed and remains `0.17.0`.

## Passed only in unit tests

`app/src/test/java/com/corbin/pocketagent/Piece39Test.kt` (5 tests) passed locally and in CI run `52023808054`, along with the full unit suite:
- **URL handling:** base ending in `/v1` appends `/chat/completions`; base without `/v1` keeps the typed URL and only appends `/chat/completions`; https-only validation.
- **Key encryption at rest:** key is encrypted before storage, decrypts for use, is masked for display, and can be replaced; plaintext key is absent from stored values.
- **Chain order:** default order is Gemini → NVIDIA → Kitani → custom; custom can be moved ahead of built-ins; saved order is honored; disable and delete remove the custom provider from the effective chain and default order falls back to built-ins.
- **Custom retry, cooldown and health:** custom endpoint uses the same call path, gets one retry, records success/failure health and cooldown, and orders behind healthy providers while cooling; provider key keeps its own health identity.
- **Abliterated isolation:** Abliterated normal endpoints contain only its own built-in endpoint even when a custom provider exists; custom providers are never in the Abliterated list.

## Unverified or not done, and why

- **No real third-party provider was added or tested live.** No free third-party key was reachable here. The live proof used the local HTTPS OpenAI-compatible stub described above, so real provider TLS, auth headers, model ids, rate-limit bodies and provider-specific error text were not exercised live.
- **Abliterated live chat with an existing custom provider was not exercised.** The custom provider was deleted before switching to Abliterated; the Abliterated `Models: off` screen was proven live, and endpoint isolation is covered by unit tests.
- **Test models with a custom provider** was not tapped live; the add-form **Test** was proven live and the unit suite covers the shared test/call path. The built-in **Test models** behavior was proven in piece 38 and was not changed here.
- **Disable toggle, Edit/replace key and Delete cancel** UI actions were not each clicked live; disable/delete/replace behavior is unit-tested and the delete flow was clicked live.
- **45 s timeout and 5-minute cooldown expiry** for custom providers were not produced live; they are unit-tested with controlled doubles/times. Live showed the instant retry/fallback and health/status updates.
- **Clean final chat answer after delete** was not captured because the built-in Kitani call returned HTTP 200 but chose a tool step and the turn did not finish; the return to built-ins is proven by the Models chain summary, the built-in-only log calls and the empty custom table.
- **Desktop left at 0.17.0.** No desktop custom-provider UI or storage was added; there is no Electron runtime here to verify a desktop change safely.
