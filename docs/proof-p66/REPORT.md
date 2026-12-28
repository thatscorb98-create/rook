# Piece 66 proof report — real web actions with a stop line

Date: 2026-12-28. Phone 1.59.0 (versionCode 84), desktop 0.43.0. Backup branch `backup-before-p66-web-actions` at `18185547`.

## What changed

- Desktop: new pure rules in `desktop/src/lib/web-actions.js` (locator order, dangerous words, stop reasons, approval list, sign-in prompt/done, narration, read-page formatting), page scripts in `desktop/src/lib/browser-scripts.js`, a real `webBrowser` controller in `desktop/src/main/main.js` driving the `<webview partition="persist:rook-browser">`, renderer browser card and run action log, tool schema and rules in `prompt.js`, approval label and high risk in the Approval inbox, and permission tool list entries.
- Phone: new shared rules in `app/src/main/java/com/corbin/pocketagent/WebActions.kt`, exact locator collection and action scripts on the existing in-chat WebView browser card in `BrowserCard.kt`, `WebOps`/`BrowserBridge` routing and ToolRunner handlers in `Tools.kt`, sign-in prompt on the card with Take over/Done, CAPTCHA stop, screenshot capture, permission list entries in `BotPermissions.kt`, narration/result wording in `StepRules.kt`, prompt rules in `Agent.kt`, per-run action log column in `MemoryDb.kt` (schema VERSION 23) and `RunQueue.kt`, version and release notes.
- Actions on both platforms: click, type_into, select_option, toggle_checkbox, scroll, wait_for, go_back, read_page, describe_screen, screenshot, plus open_url gated for payment pages.
- Stop line: form submits, payment pages, payment fields, and button/field text containing pay, buy, submit, send, order, book, confirm, delete, unsubscribe, post require approval through the existing Approval inbox. The card lists page title, address, button and every typed value as plain lines. Deny cancels and the bot says so.
- Logins stay his: a password page with no saved login shows `i need you to sign in, i'll wait` on the browser card, keeps the card open, enables Done, and continues after Done. No vault was added.

## Automated checks

- Desktop: `cd desktop && npm test` — 397 tests, 394 pass, 0 fail, 3 skipped. Includes `test/piece66.test.js` (18 tests: locator order, not-found and many-match, every dangerous word, approval detail list, approval deny, approve, permission gate, sign-in handoff, CAPTCHA, screenshot vision and no-vision, narration, prompt, risk and action log).
- Android: `gradle testDebugUnitTest --offline` — BUILD SUCCESSFUL, 631 tests, 0 failures. Includes `Piece66Test` (locator order, not-found and many-match, every dangerous word, approval detail list, approval deny, approved click, permission gate, sign-in handoff once, CAPTCHA, screenshot vision/no-vision, narration, version notes) and updated Piece 26 / 62 / WebTools expectations.

## Real Electron proof

Environment: Electron built from `desktop/` with `ROOK_SCRIPT_MODEL_BASE` pointing to a scripted local model (`docs/proof-p66/scripted-model.js`), local proof pages served from `docs/proof-p66/pages/` on `127.0.0.1:9396`, Xvfb `:99`. Driver: `docs/proof-p66/drive_desktop.js`; raw result `/tmp/p66_desktop_result.json` summarized here. Shots are in `docs/proof-p66/shots/`.

### Proof pages

- `form.html`: DMV appointment form with labelled Name, Email, State select, I agree checkbox, Show today's slots button and Submit application button.
- `permit.html`: Cedar Park Permit with Name, Email, Pay $25 and Delete draft buttons.
- `signin.html`: Portal sign in with email and password fields, posting to `account.html`.
- `account.html`: Welcome back, Corbin account page.
- `missing.html`: Contact update with only a Name box and Save name.
- `changing.html`: Library card with Show pickup hours button that reveals "Open today until 6 pm."

### Observed results

- Form fill task: real DOM after the turn had Name=Corbin, Email=corbin@example.com, State=Ohio, agree=true, and slot text "Today's slots: 2:30 pm and 3:15 pm". The bot did not click Submit application. Narration in chat included "opening the form page", "typing your name in the name box", "typing your email", "picking ohio in state", "ticking i agree to the rules", "tapping show today's slots", "reading what's on the screen now".
- Changing page task: clicked Show pickup hours, then read the page again and answered "Open today until 6 pm." Browser card showed the changed page.
- Missing locator task: typing into Email failed with "i couldn't find the email box on that page, so I didn't type anything or guess where it was. The page only has a Name box." Name stayed empty.
- Pay approval: clicking Pay $25 opened the real Approval card. Detail lines were: Page: Cedar Park Permit; Address: http://127.0.0.1:9396/permit.html; Button: Pay $25; Why it waits: paying or buying on the page; Values typed by the bot: - Name: Corbin; - Email: corbin@example.com. Approve ran the click and the page showed "Payment sent. Receipt 1042."
- Delete draft deny: approval detail listed Button: Delete draft and Values typed by the bot: none. Deny kept the page untouched and the bot replied "You said no, so I didn't delete the draft. Nothing was changed."
- Sign-in handoff: opening signin.html showed "i need you to sign in, i'll wait" on the browser card with I'm done. Take over let the user reach account.html and Done resumed the bot, which read "Welcome back, Corbin ... Balance due: $0. Next visit: none scheduled."
- Screenshot with vision: scripted vision model logged receiving one image (`images:1`) for the screenshot task.
- Abliterated mode: safe Show pickup hours click and read worked and narration was shown. A dangerous Delete draft click was stopped and denied with no approval window opened (by design in Abliterated mode) and the permit page stayed unchanged.
- Run records stored the action log arrays per run (8, 4, 4, 6, 2, 5, 2 steps for the seven runs).
- Loading overlay bug found in earlier screenshots (busy state stayed true after sign-in) was fixed and rechecked in the clean rerun screenshots.

### Screenshots actually viewed

All 30 files in `docs/proof-p66/shots/` were generated by the clean rerun; the following were opened and viewed in this conversation:

- Browser card: `normal-form-card-390x844.png`, `normal-form-card-1280x800.png`, `normal-changing-after-click-1280x800.png`, `normal-missing-locator-390x844.png`, `normal-signin-prompt-390x844.png`, `normal-signed-in-390x844.png`, `abliterated-card-1280x800.png`, `normal-form-narration-390x844.png`.
- Narration: `normal-form-narration-390x844.png`, `abliterated-narration-390x844.png`.
- Approval card: `normal-approval-pay-390x844.png`, `normal-approval-pay-1280x800.png` (clean plain list readable at both sizes; 640x800 shot also generated), `normal-denied-1280x800.png`.
- Abliterated and sign-in states listed above.

640x800 shots exist for every state (`*-640x800.png`) and were generated by the same driver/viewport loop; not every 640x800 image was individually reopened after the clean rerun. The browser card, approval card and narration lines are legible at 390x844 and 1280x800 in the viewed images, in both Normal and Abliterated modes. The approval card is shown in Normal mode only because Abliterated auto-denies dangerous actions and never opens the approval window.

## Limitations and honesty notes

- Phone WebView actions are implemented and unit-tested with fakes, and the phone debug build compiles; no emulator run of the live WebView actions or phone screenshots was done. Phone runtime behavior on a real page (including screenshot capture and sign-in prompt) is unverified on device.
- Abliterated mode on desktop has no approval card by design; the dangerous action is auto-denied and the bot says it was refused. The approval card presentation was verified in Normal mode at all three sizes.
- Desktop proof uses a scripted local model to drive deterministic tool calls; the browser, DOM, approval window, SDK and real Electron UI were real.
- Child-frame CAPTCHAs are detected where visible; no CAPTCHA was solved or bypassed in any test.

## Release artifacts

CI builds and tags both platforms from the pushed commit. Downloaded artifact names, byte sizes and sha256 values recomputed from the downloaded files:

- Phone: `pocket-agent.apk` — 5,727,301 bytes — sha256 `ee3c9a79378fdfc6484d113de854268c2c5b5f180f6f5a898aaf65cc831837be` (downloaded from release `v1.59.0`, CI run 52268287566 success, commit `ba746d3681ca895d749fd32d006e8d91d512096f`; artifact `pocket-agent-apk`).
- Desktop installer: `Rook-Setup-0.43.0.exe` — 88,140,486 bytes — sha256 `79e130a9cb94462c48a67be27270cc482d05269fcaddabd0aed78f579b14f315` (downloaded from release `desktop-v0.43.0`, CI run 52268287618 success).
- Desktop zip: `Rook-0.43.0-win.zip` — 122,048,352 bytes — sha256 `1c61897c5cb88b0141f55805c09f7e86e1782d07552b5e7426d60b95639756d6` (downloaded from release `desktop-v0.43.0`).

Both CI workflows completed with conclusion success on the source commit. Byte sizes above are the downloaded file sizes on disk; sha256 values were recomputed locally from those downloaded files.
