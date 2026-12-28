# Piece 55 proof: readable tool steps, markdown tables and file cards

Date: 2026-12-27
Backup branch: `backup-before-p55-step-display` at `005846e5939974b9481e58c19caa6d2156ef11d7`.
Versions: phone **1.48.0** (versionCode **73**); desktop **0.32.0**, tag `desktop-v0.32.0`.

## What changed

### Tool steps read as one plain English line

- `desktop/src/lib/steps.js` and `app/src/main/java/com/corbin/pocketagent/StepRules.kt` build the same plain lines on both apps:
  - `web_search` → `Searching the web for small auto repair shops in Cleveland`
  - `open_url` → `Opening <site name>`
  - `make_file` → `Writing the file cleveland-auto-shops-dossier.md`
  - commands → `Running <what it does>`
  - helper calls → `Asking Helper 2 to check the websites`
  - other known tools use a small name map; an unknown tool gets `Working on <tool>` and never raw JSON by default.
- Each step has a `Show command` control. It expands the raw JSON/args as plain copyable text in a `<pre>` box and collapses again. The state is per step and starts collapsed after a reload.
- Thinking is a short italic line above the step line, with no raw thinking JSON.
- A failed step shows the plain line plus a short reason in red, and keeps `Show command`.
- Desktop removes the live streamed raw JSON bubble when a plain step starts. Desktop `agent.js` now sends the full `rawResult` so `Show raw` shows all of the JSON text.
- Phone adds `Show command` / `Show raw` controls in `item_step.xml`, `rawResult` on `UiItem.Step`, and sanitized thinking.

### Files and tables look like something

- **File cards:** `desktop/src/lib/filecard.js`, desktop renderer `addFileCard`, and phone `MediaFiles` / chat cards show file name, type, size and an `Open` button. The file body is not pasted into chat. Desktop main `main.js` adds real byte sizes; phone removes markdown/text preview bodies from the card.
- **Markdown view:** new `desktop/src/lib/markdown.js` and phone `MarkdownUi.kt` render headings, spacing, lists, quotes, code, and tables. Tables have column headers and readable cell wrapping. `Show raw` / `Show formatted` switches between the formatted view and the exact source.
- **Markdown reply tables:** render as real tables in the chat card, with headers kept and long cells wrapping. On narrow screens the table sits inside a horizontal scroll wrapper and never leaves the card (phone uses `HorizontalScrollView` inside the card).
- **JSON tool output:** shows a short plain summary line with `Show raw` for the full text, both in steps and in results.
- **Too-big files:** files over 256 KB (`FileViewerRules.MAX_FORMAT_BYTES`, `FileCard.MAX_FORMAT_BYTES`) stay a card and say in plain words that they are too big to format, with download/open still available.
- File viewer on desktop is wider and has `Show raw`; phone file viewer gained the formatted markdown path with `Show raw`, Copy all and Share.

### Versions and notes

- Phone `versionCode` 72 → **73**, `versionName` 1.47.0 → **1.48.0**.
- Desktop `package.json` 0.31.0 → **0.32.0** (minor +1).
- Added release notes in `CHANGELOG.md`, `ReleaseNotes.kt`, `desktop/src/lib/whats-new.js`; updated desktop version tests `models-center.test.js` and `own-email.test.js`.

## Tests

Desktop full suite (`cd desktop && npm test`):

- **302 tests, 299 pass, 3 skipped, 0 fail.**
- New `desktop/test/piece55.test.js`: **6 tests, 6 pass**. It proves:
  1. Each named tool gets its plain line, and an unknown tool still gets a plain line.
  2. Raw JSON is not in the default view; `Show command` expands it and `thinking` is separate.
  3. A failing step shows its plain line, a short reason in red, and keeps `Show command`.
  4. A markdown table renders as a table with headers; the raw source text still matches exactly.
  5. JSON tool output gives a short summary with `Show raw`.
  6. File cards work for text and non-text files (markdown, image, too-big file).
- Updated expectations in `steps.test.js`, `lrw.test.js` and `stuck-run.test.js`.

Phone full suite (`gradle testDebugUnitTest --no-daemon --console=plain`):

- **536 tests in 61 classes, 0 failures, 0 errors, 0 skipped.**
- New `Piece55Test`: **6 tests, 6 pass**, with the same six proofs. Updated `Piece26Test` and `Piece27Test` step wording expectations.

Electron GUI proof (`docs/proof-p55/gui-results.json`):

- **17 checks, 0 failed.** Real Electron window on Xvfb, real renderer, IPC and file viewer, driven with synthetic `handleEvent` calls and a real proof workspace in `/tmp/p55home` (no sample data ships).
- Checks cover: streamed raw JSON bubble appears then is removed when the step starts; step default view is one plain line with short thinking above; raw JSON is absent from the default view; `Show command` starts collapsed, expands and collapses; named tools get plain lines; failed step shows red reason and keeps `Show command`; JSON result summary with `Show raw`; file cards for markdown and image files; markdown reply table headers, no raw pipes or `#`, wrapping at 1280 and 640; formatted markdown viewer; `Show raw` restores exact source; viewer table stays inside the viewer at 640.
- Main screenshots: `run-1280x800.png`, `run-640x800.png`, `file-cards-1280x800.png`, `file-cards-640x800.png`, `viewer-1280x800.png`, `viewer-640x800.png`. All were viewed personally.

## What the screenshots showed and what was fixed

- **First screenshots were covered by the new "What's new in Rook 0.32.0" card.** The probe now closes What's New before capturing. No app defect.
- **Final assistant reply after steps showed two action rows:** `Copy` / `Share` twice, then `Copy` / `Share` / `Retry` below. The handler created the final bubble with default actions and then added final actions again. Fixed in `desktop/src/renderer/app.js`: remove the old action row before adding the final one. The 640 screenshots now show one action row.
- **Proof image was a 1×1 transparent PNG**, so the image card looked like a huge empty box. Replaced the proof fixture with a real 640×360 PNG; the card now shows the image preview, file name, `Image · 3.8 KB` and `Open` cleanly. No app CSS bug for normal image files.
- **VM fonts showed boxes in earlier pieces.** P55 screenshots use TeX Gyre fonts through a temporary `fontconfig` file; all text is readable in the final images.
- **What the final screenshots show:** step rows read as short plain lines with italic thinking above, green check marks, and one red failed step with its reason. `Show command` is a small link on each step; one expanded command shows plain JSON in a bordered box. The markdown file card has an icon, name, type/size and `Open`; the image card shows a preview and `Open`. The reply heading, paragraph, real table and bullet list read cleanly at both widths; at 640 the table columns wrap inside the card with no horizontal page overflow. The markdown viewer shows formatted heading, spacing, table and list with `Show raw` and `Close`; at 640 it wraps inside the modal.

## Still unverified

- **Phone UI was not run on a device or emulator.** Phone code compiled and passed 536 unit tests; the Android layouts (`item_step.xml`, `item_agent.xml`, `MarkdownUi.kt`, `FileViewerActivity`) were not looked at on screen. In particular, phone sideways scroll inside a narrow table card and the phone file card should be checked on a real phone.
- **Electron GUI proof used synthetic `handleEvent` calls**, not a live model/tool run. It exercised the real renderer DOM, IPC and file viewer, but not real Tavily/Gemini output or a real 10-shop run.
- **Windows installer was not run on Windows**; CI builds the Windows installer/zip on `windows-latest`.
- **Too-big markdown formatting UI** is covered by unit tests, not by a screenshot.
- The 640 table in the proof wraps without needing sideways scroll; the horizontal-scroll wrapper was confirmed present (`overflowX: auto`, no page overflow), but an actual scroll gesture was not tested in Electron or on Android.

## CI, commits and release artifacts

- Backup branch `backup-before-p55-step-display` created before edits.
- Main source commit: `d0f74dd` (`Piece 55 plain tool steps, markdown tables and file cards v1.48.0 desktop 0.32.0`), pushed through temporary workflow `tmp-p55.yml`; the temporary workflow was removed in `28be44a` (`[skip ci] remove tmp p55 workflow`).
- Desktop CI: run `52193447217` on `28be44a` completed **success** (unit tests, live image smoke, installer/zip build, release guard). Release `desktop-v0.32.0`:
  - `Rook-Setup-0.32.0.exe` — 88,057,763 bytes — sha256 `9ee666e679f67a42e3ea701d5658bef6cd4f56f725286748238fa1a8f078cb4b`
  - `Rook-0.32.0-win.zip` — 121,945,615 bytes — sha256 `a1779c9a3b2735299bc61a3367cfc8fbce86e60bb275888e6e892207e0d57696`
- Android CI: run `52193447214` on `28be44a` completed **success** (536 unit tests, release APK build, release attach). Release `v1.48.0`:
  - `pocket-agent.apk` — 5,486,909 bytes — sha256 `bdb95b3ce1f863d1bf01d5bad88065328e4e89c9b3d61b1bba438238589417b5`
- All three assets were downloaded and their sha256 values were recomputed locally; they match GitHub release digests.

## Next LRW pieces

- Next: **weekly money review**, then **monthly client report**.
- They are **not truly independent**: both read the same LRW workspace events, metrics and money data, and both add summary views into the same LRW flow and shared code. Send them **one at a time**, weekly money review first.
